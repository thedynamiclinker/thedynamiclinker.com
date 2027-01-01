import {createRemoteJWKSet, jwtVerify, importPKCS8, SignJWT} from 'jose';

const issuer = 'https://token.actions.githubusercontent.com';
const jwks = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'));
const repo = 'thedynamiclinker/thedynamiclinker.com';
const ref = 'refs/heads/master';
const route = 'https://thedynamiclinker.com/api/coo-publish/';
const pattern = /^[0-9a-f]{32}\/(?:releases\.json|(?:wobot|ytdl|tabulate|touchris-2|ancestral|bts-house|bts-ideas|go-stroke-yourself|dos-loom|yhwh-mobile|yhwh-helth|yhwh-health|yhwh-weather|yhwh-cloud|we-board|nostalgia|optimal)\/([1-9]\d*-r[1-9]\d*)\/(?:manifest\.plist|app\.ipa))$/;
const digest = /^[a-f0-9]{64}$/;
const reply = status => new Response(null, {status, headers: {'Cache-Control':'no-store'}});
async function hash(input) {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
                    b => b.toString(16).padStart(2, '0')).join('');
}

// Keep the team key in Cloudflare. Only the hosted family signing job
// can request a short-lived App Store Connect token.
async function appleToken(env) {
  const read = async value => (typeof value === 'string' ? value : await value?.get())?.trim();
  const issuer = await read(env.COO_APPLE_ISSUER_ID);
  const kid = await read(env.COO_APPLE_KEY_ID);
  const pem = await read(env.COO_APPLE_P8);
  if (!issuer && !kid && !pem) return reply(204);
  if (!issuer || !kid || !pem) return reply(503);
  try {
    const key = await importPKCS8(pem, 'ES256');
    const now = Math.floor(Date.now()/1000);
    const jwt = await new SignJWT({}).setProtectedHeader({alg:'ES256', kid, typ:'JWT'})
      .setIssuer(issuer).setAudience('appstoreconnect-v1').setIssuedAt(now - 5)
      .setExpirationTime(now + 300).sign(key);
    return new Response(jwt, {headers: {'Cache-Control':'no-store'}});
  } catch { return reply(503); }
}

// Accept one specific object and body per GitHub OIDC token. There is no
// download, listing or arbitrary delete endpoint on this Worker.
export async function put(req, bucket, verify = jwtVerify, env = {}) {
  const probe = req.url === route + 'probe';
  const apple = req.url === route + 'apple';
  if (!probe && !apple && req.url !== route + 'item') return reply(404);
  if (req.method !== 'PUT') return reply(405);
  const h = req.headers;
  const token = /^Bearer (\S+)$/.exec(h.get('Authorization'))?.[1];
  if (!token) return reply(401);
  const key = h.get('X-Object-Key') || '';
  const match = pattern.exec(key);
  const sha = h.get('X-Content-Sha256');
  const previous = h.get('X-Previous-Sha256');
  const length = Number(h.get('Content-Length'));
  if (!probe && !apple && (!match || !digest.test(sha) || !(previous === 'new' || digest.test(previous))
      || !req.body || !(length > 0 && length <= (key.endsWith('.ipa') ? 100 * 1024 ** 2 : 65536)))) return reply(400);
  const audience = probe || apple ? req.url : [req.url, await hash(key), sha, previous].join(':');
  try {
    const {payload:p} = await verify(token, jwks, {
      issuer, audience, algorithms:['RS256'], maxTokenAge:'5m', requiredClaims:['exp','iat','sub']
    });
    const checks = {repository: repo, repository_id: '1483459560', repository_owner_id: '177429317',
      ref, runner_environment: 'github-hosted', workflow_ref: repo + '/.github/workflows/coo-family.yml@' + ref};
    for (const [claim, expected] of Object.entries(checks)) {
      if (p[claim] !== expected) return new Response(null,{status:403, headers:{'X-COO-Check':claim}});
    }
    if (!['push','schedule','workflow_dispatch'].includes(p.event_name)) return reply(403);
    if (!probe && (p.environment !== 'coo-ios' ||
        (!apple && match[1] && match[1] !== p.run_id + '-r' + p.run_attempt))) return reply(403);
  } catch { return reply(401); }
  if (apple) return appleToken(env).catch(() => reply(503));
  if (probe) {
    // A test object is unique to this short-lived JWT. Only that same token
    // can remove it. Exercise the public read path from outside Cloudflare.
    const name = (await hash(token)).slice(0,32) + '/releases.json';
    const data = '{"apps":{}}';
    try {
      if (h.get('X-Probe') === 'finish') {
        const stored = await bucket.head(name);
        if (stored?.customMetadata?.purpose !== 'coo-delivery-test') return reply(409);
        await bucket.delete(name);
        return reply(204);
      }
      const created = await bucket.put(name, data, {
        onlyIf:{etagDoesNotMatch:'*'}, customMetadata:{purpose:'coo-delivery-test'}, sha256:await hash(data)
      });
      return reply(created ? 201 : 409);
    } catch {
      return new Response(null, {status:500, headers:{'X-COO-Check':'storage'}});
    }
  }
  const onlyIf = {etagDoesNotMatch:'*'};
  if (previous !== 'new') {
    if (match[1]) return reply(409);
    const current = await bucket.get(key);
    if (!current || await hash(await current.arrayBuffer()) !== previous) return reply(409);
    delete onlyIf.etagDoesNotMatch;
    onlyIf.etagMatches = current.etag;
  }
  const result = await bucket.put(key, req.body, {onlyIf, sha256:sha});
  return reply(result ? 201 : 409);
}

export default {fetch: (request, env) => put(request, env.FAMILY_IOS, jwtVerify, env)};
