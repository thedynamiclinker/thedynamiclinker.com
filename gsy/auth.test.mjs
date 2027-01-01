import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { auth, currentUser } from './auth.mjs';

const host = 'https://gostrokeyourself.com';
const user = { email: 'Pat.Example+abc@EXAMPLE.org ', password: 'a' };
const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(schema);
  sql.exec(schema);
  const DB = {
    prepare(query) {
      const stmt = sql.prepare(query);
      return { bind(...args) { return {
        first() { return stmt.get(...args) ?? null; },
        run() { const { changes } = stmt.run(...args); return { meta: { changes } }; }
      }; } };
    },
    batch(statements) {
      sql.exec('BEGIN');
      try {
        const result = statements.map(s => s.run());
        sql.exec('COMMIT');
        return result;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    }
  };
  const env = { DB };
  const send = async (action, data, options) => {
    const response = await auth(request(action, data, options), env);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    return {
      status: response.status, body: await response.json(), headers: response.headers,
      cookie: response.headers.get('set-cookie')?.split(';')[0]
    };
  };
  return { sql, env, send };
}

function request(action, data, { method = action === 'me' ? 'GET' : 'POST', origin = host,
  url = host, cookie, ip = '192.0.2.1', headers = {} } = {}) {
  return new Request(url + '/api/account/' + action, {
    method,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'CF-Connecting-IP': ip,
      ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: typeof data === 'string' ? data : JSON.stringify(data)
  });
}

test('register, restore and revoke an opaque session across requests', async t => {
  const { sql, env, send } = fixture(t);
  const result = await send('register', { ...user, notes: 'unwanted', weak: true });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { user: { id: result.body.user.id, email: 'pat.example+abc@example.org' } });
  assert.match(result.body.user.id, /^[a-f0-9-]{36}$/);
  assert.match(result.headers.get('Set-Cookie'), /^__Host-gsy=[a-f0-9]{64}; Path=\/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax$/);
  const row = sql.prepare('SELECT * FROM users').get();
  assert.deepEqual(Object.keys(row).sort(), ['created_at', 'email', 'id', 'password_hash']);
  assert.match(row.password_hash, /^scrypt\$16384\$8\$5\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  const token = result.cookie.split('=')[1];
  assert.equal(sql.prepare('SELECT token_hash FROM auth_sessions').get().token_hash,
    createHash('sha256').update(token).digest('hex'));
  const cookie = 'other=cookie; ' + result.cookie;
  assert.deepEqual((await send('me', undefined, { cookie, origin: null })).body, result.body);
  const billingRequest = new Request(host + '/api/billing/checkout', { method: 'POST', headers: { Cookie: cookie, Origin: host } });
  assert.deepEqual({ ...await currentUser(billingRequest, env) }, result.body.user);
  for (const value of ['', 'bad', cookie + '; ' + result.cookie, '__Host-gsy=' + '0'.repeat(64)]) {
    assert.deepEqual((await send('me', undefined, { cookie: value })).body, { user: null });
  }
  const out = await send('logout', undefined, { cookie });
  assert.equal(out.status, 200);
  assert.deepEqual(out.body, { user: null });
  assert.match(out.headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal(await currentUser(billingRequest, env), null);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get().n, 0);
});

test('login hides unknown addresses, salts differ and duplicate registration is harmless', async t => {
  const { sql, send } = fixture(t);
  const original = await send('register', user);
  const dup = await send('register', { email: original.body.user.email, password: 'different' }, { cookie: original.cookie });
  assert.equal(dup.status, 409);
  assert.deepEqual(dup.body, { error: 'registration_failed' });
  assert.equal(dup.cookie, undefined);
  assert.deepEqual((await send('me', undefined, { cookie: original.cookie })).body, original.body);
  for (const data of [{ ...user, password: 'different' }, { ...user, email: 'no@example.org' }]) {
    const denied = await send('login', data);
    assert.equal(denied.status, 401);
    assert.deepEqual(denied.body, { error: 'invalid_credentials' });
    assert.equal(denied.cookie, undefined);
  }
  const login = await send('login', user, { cookie: original.cookie });
  assert.deepEqual(login.body, original.body);
  assert.notEqual(login.cookie, original.cookie);
  assert.deepEqual((await send('me', undefined, { cookie: original.cookie })).body, { user: null });
  await send('register', { ...user, email: 'other@example.org' });
  const rows = sql.prepare('SELECT password_hash FROM users').all();
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].password_hash, rows[1].password_hash);
  sql.exec('UPDATE auth_sessions SET expires_at = 1');
  assert.deepEqual((await send('me', undefined, { cookie: login.cookie })).body, { user: null });
});

test('password change requires the old password and a session, invalidates all prior sessions', async t => {
  const { sql, send } = fixture(t);
  const first = await send('register', user);
  const second = await send('login', user);
  const data = { password: user.password, newPassword: ' 🍎 ' };
  assert.equal((await send('password', data)).status, 401);
  const options = { cookie: first.cookie };
  assert.equal((await send('password', { ...data, password: 'bad' }, options)).status, 401);
  assert.equal((await send('password', { ...data, newPassword: '' }, options)).status, 400);
  const changed = await send('password', data, options);
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.body, first.body);
  assert.notEqual(changed.cookie, first.cookie);
  for (const cookie of [first.cookie, second.cookie]) {
    assert.deepEqual((await send('me', undefined, { cookie })).body, { user: null });
  }
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get().n, 1);
  assert.deepEqual((await send('me', undefined, { cookie: changed.cookie })).body, first.body);
  assert.equal((await send('login', user)).status, 401);
  assert.equal((await send('login', { ...user, password: data.newPassword.trim() })).status, 401);
  assert.deepEqual((await send('login', { ...user, password: data.newPassword })).body, first.body);
});

test('rejects foreign origins, methods, invalid JSON, malformed addresses and oversized bodies', async t => {
  const { sql, send } = fixture(t);
  for (const options of [{ origin: null }, { origin: 'null' }, { origin: 'https://www.gostrokeyourself.com' },
    { url: 'https://elsewhere.example', origin: 'https://elsewhere.example' }, { headers: { 'Sec-Fetch-Site': 'cross-site' } }]) {
    assert.equal((await send('register', user, options)).status, 403);
    assert.equal((await send('logout', undefined, options)).status, 403);
  }
  assert.equal((await send('login', undefined, { method: 'GET' })).status, 405);
  assert.equal((await send('me', user, { method: 'POST' })).status, 405);
  assert.equal((await send('admin', user)).status, 404);
  assert.equal((await send('register', user, { headers: { 'Content-Type': 'text/plain' } })).status, 400);
  for (const data of ['', 'null', '[]', '{broken', 'x'.repeat(20000)]) {
    assert.equal((await send('register', data)).status, 400);
  }
  for (const email of ['a@@x.com', 'a..b@x.com', 'A Name <a@x.com>', 'a@localhost', '@x.com', 'a@x-.com', 'a@x.123', 'x'.repeat(65) + '@x.com', 2]) {
    assert.deepEqual((await send('register', { ...user, email })).body, { error: 'invalid_email' });
  }
  for (const password of ['', 0, null, '😃'.repeat(257), '\ud800']) {
    assert.deepEqual((await send('register', { ...user, password })).body, { error: 'invalid_password' });
  }
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  for (const [index, password] of [' ', '😃'.repeat(256)].entries()) {
    assert.equal((await send('register', { email: index + '@x.org', password })).status, 200);
  }
});

test('attempt counters apply by network and normalized email, expire, and contain no addresses', async t => {
  const { sql, send } = fixture(t);
  await send('register', user, { ip: '2001:db8::1' });
  const rows = sql.prepare('SELECT * FROM auth_limits').all();
  assert.equal(rows.length, 2);
  for (const counter of rows) assert.match(counter.subject, /^[a-f0-9]{64}$/);
  sql.exec('UPDATE auth_limits SET attempts=10');
  const denied = await send('login', { ...user, email: user.email.trim().toLowerCase() }, { ip: '192.0.2.44' });
  assert.equal(denied.status, 429);
  assert.ok(Number(denied.headers.get('Retry-After')) > 0);
  sql.exec('UPDATE auth_limits SET attempts=40');
  const blocked = await send('register', { ...user, email: 'new@example.org' }, { ip: '2001:db8::42' });
  assert.equal(blocked.status, 429);
  sql.exec('UPDATE auth_limits SET expires_at=1');
  assert.equal((await send('login', user)).status, 200);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM auth_limits').get().n, 2);
});

test('database failures roll back registration without leaking details', async t => {
  const { sql, send } = fixture(t);
  sql.exec("CREATE TRIGGER simulated BEFORE INSERT ON auth_sessions BEGIN SELECT RAISE(ABORT, 'sensitive error'); END");
  const response = await send('register', user);
  assert.equal(response.status, 503);
  assert.deepEqual(response.body, { error: 'unavailable' });
  assert.equal(response.cookie, undefined);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});
