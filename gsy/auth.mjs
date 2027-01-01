import { Buffer } from 'node:buffer';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';

// Fixed hosts only. One database, one deployment, no cross-origin requests.
export function publicOrigin(env) {
  return env.PUBLIC_HOST === 'stroke.thedynamiclinker.com'
    ? 'https://stroke.thedynamiclinker.com' : 'https://gostrokeyourself.com';
}
const COOKIE = '__Host-gsy';
const lifetime = 90 * 86400;
const windowSeconds = 15 * 60;
const maxBody = 16384;
const now = () => Math.floor(Date.now() / 1000);
const digest = text => createHash('sha256').update(text).digest('hex');
const sql = (db, statement, ...values) => db.prepare(statement).bind(...values);

function reply(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: {
    'Cache-Control': 'private, no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  } });
}
const fail = (error, status, headers) => reply({ error }, status, headers);
const cookie = token => ({
  'Set-Cookie': `${COOKIE}=${token}; Path=/; Max-Age=${token ? lifetime : 0}; HttpOnly; Secure; SameSite=Lax`
});

// No alternate hosts, CORS or cross-site mutations. GET fetches may omit Origin.
function trusted(request, env) {
  const ORIGIN = publicOrigin(env);
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  return new URL(request.url).origin === ORIGIN &&
    (!site || site === 'same-origin' || site === 'none') &&
    (origin === ORIGIN || (origin === null && request.method === 'GET'));
}

function sessionHash(request) {
  const found = (request.headers.get('Cookie') || '').split(';').map(s => s.trim())
    .filter(pair => pair.startsWith(COOKIE + '='));
  if (found.length !== 1) return '';
  const token = found[0].slice(COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? digest(token) : '';
}

export async function currentUser(request, env) {
  if (!trusted(request, env)) return null;
  const key = sessionHash(request);
  if (!key) return null;
  return sql(env.DB, `SELECT u.id, u.email FROM users u JOIN auth_sessions s ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`, key, now()).first();
}

// Use the OWASP 16 MiB scrypt profile, within Workers' memory budget. Keep its
// parameters in the record so a future release can migrate hashes at sign-in.
const profile = 'scrypt$16384$8$5';
function derive(password, salt) {
  return new Promise((resolve, reject) => {
    scrypt(Buffer.from(password, 'utf8'), salt, 32, { N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 },
      (error, result) => error ? reject(error) : resolve(result));
  });
}
async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return [profile, salt.toString('hex'), hash.toString('hex')].join('$');
}
async function matches(password, encoded) {
  // Do the same expensive work for an unknown email or a malformed record.
  const parts = /^scrypt\$16384\$8\$5\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(encoded || '');
  const salt = parts ? Buffer.from(parts[1], 'hex') : randomBytes(16);
  const expected = parts ? Buffer.from(parts[2], 'hex') : Buffer.alloc(32);
  return timingSafeEqual(await derive(password, salt), expected) && !!parts;
}

function emailAddress(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254) return null;
  const [local, domain, extra] = email.split('@');
  if (!local || !domain || extra !== undefined || local.length > 64 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) ||
      local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || !/[a-z]/.test(labels.at(-1)) ||
      !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return email;
}

function validPassword(value) {
  // Never trim, normalize or truncate a password, even when it is one space.
  return typeof value === 'string' && value.length > 0 &&
    !/[\ud800-\udfff]/u.test(value) && Buffer.byteLength(value, 'utf8') <= 1024;
}

async function readBody(request) {
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json' || !request.body || Number(request.headers.get('Content-Length')) > maxBody) return null;
  try {
    const reader = request.body.getReader();
    const data = new Uint8Array(maxBody);
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > maxBody) {
        await reader.cancel();
        return null;
      }
      data.set(value, size);
      size += value.length;
    }
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, size)));
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

// Each UPSERT is atomic across isolates. Do the network check first, so one
// client cannot keep creating new counters by changing email addresses.
async function throttle(db, subject, limit) {
  const time = now();
  const row = await sql(db, `INSERT INTO auth_limits (subject, attempts, expires_at)
    VALUES (?, 1, ?)
    ON CONFLICT(subject) DO UPDATE SET
      attempts = CASE WHEN expires_at <= ? THEN 1 ELSE attempts + 1 END,
      expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
    RETURNING attempts, expires_at`, digest(subject), time + windowSeconds, time, time).first();
  if (row.attempts > limit) {
    return fail('rate_limited', 429, { 'Retry-After': String(Math.max(1, row.expires_at - time)) });
  }
}
function network(request) {
  // CF sets this header at the edge. Do not trust client-supplied X-Forwarded-For.
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!ip.includes(':')) return ip;
  const [prefix, suffix] = ip.toLowerCase().split('::');
  const head = prefix ? prefix.split(':') : [];
  const tail = suffix ? suffix.split(':') : [];
  return [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail].slice(0, 4).join(':');
}

async function issueSession(request, db, user, hash, change) {
  const token = randomBytes(32).toString('hex');
  const key = digest(token);
  const old = sessionHash(request);
  const time = now();
  // D1 commits a batch as one transaction. Matching the hash guards against a
  // stale login racing a password change or a failed conditional account write.
  const statements = [
    sql(db, `INSERT INTO auth_sessions (token_hash, user_id, expires_at)
      SELECT ?, id, ? FROM users WHERE id = ? AND password_hash = ?`, key, time + lifetime, user.id, hash),
    sql(db, `DELETE FROM auth_sessions WHERE token_hash = ?
      AND EXISTS (SELECT 1 FROM auth_sessions WHERE token_hash = ?)`, old, key)
  ];
  if (change?.kind === 'register') {
    statements.unshift(sql(db, `INSERT INTO users (id, email, password_hash, created_at)
      VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING`, user.id, user.email, hash, time));
  } else if (change?.kind === 'password') {
    statements.unshift(sql(db, `UPDATE users SET password_hash = ?
      WHERE id = ? AND password_hash = ? AND EXISTS (
        SELECT 1 FROM auth_sessions WHERE token_hash = ? AND user_id = ? AND expires_at > ?)`,
      hash, user.id, change.previous, old, user.id, time));
    statements.push(sql(db, `DELETE FROM auth_sessions WHERE user_id = ? AND token_hash <> ?
      AND EXISTS (SELECT 1 FROM auth_sessions WHERE token_hash = ?)`, user.id, key, key));
  }
  const results = await db.batch(statements);
  if (results[0].meta.changes !== 1) {
    return change?.kind === 'register' ? fail('registration_failed', 409) : fail('invalid_credentials', 401);
  }
  return reply({ user: { id: user.id, email: user.email } }, 200, cookie(token));
}

async function handle(request, env) {
  const action = /^\/api\/account\/(me|register|login|password|logout)$/.exec(new URL(request.url).pathname)?.[1];
  if (!action) return fail('not_found', 404);
  const method = action === 'me' ? 'GET' : 'POST';
  if (request.method !== method) return fail('method_not_allowed', 405, { Allow: method });
  if (!trusted(request, env)) return fail('forbidden', 403);
  if (action === 'me') return reply({ user: await currentUser(request, env) });
  const db = env.DB;
  if (action === 'logout') {
    const key = sessionHash(request);
    if (key) await sql(db, 'DELETE FROM auth_sessions WHERE token_hash = ?', key).run();
    return reply({ user: null }, 200, cookie(''));
  }
  const body = await readBody(request);
  if (!body) return fail('invalid_request', 400);
  const changing = action === 'password';
  const signedIn = changing ? await currentUser(request, env) : null;
  if (changing && !signedIn) return fail('sign_in_required', 401);
  const email = changing ? signedIn.email : emailAddress(body.email);
  if (!email) return fail('invalid_email', 400);
  if (!validPassword(body.password) || (changing && !validPassword(body.newPassword))) {
    return fail('invalid_password', 400);
  }
  const blocked = await throttle(db, 'ip:' + network(request), 40) ||
    await throttle(db, 'email:' + email, 10);
  if (blocked) return blocked;

  // Bound the work per attempt, even after long periods of inactivity.
  await db.batch([
    sql(db, 'DELETE FROM auth_limits WHERE subject IN (SELECT subject FROM auth_limits WHERE expires_at <= ? LIMIT 32)', now()),
    sql(db, 'DELETE FROM auth_sessions WHERE token_hash IN (SELECT token_hash FROM auth_sessions WHERE expires_at <= ? LIMIT 32)', now())
  ]);
  if (action === 'register') {
    return issueSession(request, db, { id: randomUUID(), email }, await hashPassword(body.password), { kind: 'register' });
  }
  const account = await sql(db, 'SELECT id, email, password_hash FROM users WHERE email = ?', email).first();
  if (!await matches(body.password, account?.password_hash) || (changing && account.id !== signedIn.id)) {
    return fail('invalid_credentials', 401);
  }
  if (changing) {
    return issueSession(request, db, account, await hashPassword(body.newPassword),
      { kind: 'password', previous: account.password_hash });
  }
  return issueSession(request, db, account, account.password_hash);
}

export async function auth(request, env) {
  try {
    return await handle(request, env);
  } catch {
    // D1 and crypto exceptions may contain sensitive details.
    return fail('unavailable', 503);
  }
}
