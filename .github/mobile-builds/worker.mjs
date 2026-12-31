import { createRemoteJWKSet, jwtVerify } from "jose";

const issuer = "https://token.actions.githubusercontent.com";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));
const prefix = "/api/mobile-builds/";
// Only redistributable build outputs. No source archives, signing keys or family profiles.
const routes = new Map([
  ["helth.apk", ["new-human-shell/yhwh-helth", "1516209664", 35, "master", "360067922"]],
  ["helth.ipa", ["new-human-shell/yhwh-helth", "1516209664", 80, "master", "360067922"]],
  ["nostalgia.zip", ["notarealdeveloper/nostalgia", "1489565628", 10]],
  ["nostalgia.ipa", ["notarealdeveloper/nostalgia", "1489565628", 80]],
  ["loom.apk", ["notarealdeveloper/loom", "1510636875", 80]],
  ["loom.ipa", ["notarealdeveloper/loom", "1510636875", 80]],
]);

function headers({customMetadata: m, size}) {
  return {
    "Content-Type": "application/octet-stream", "Cache-Control": "no-store",
    "Content-Disposition": "attachment", "X-Content-Type-Options": "nosniff",
    "Content-Length": String(size), ETag: '"sha256-' + m.digest + '"',
    "X-Source-Sha": m.sha, "X-Source-Number": m.number, "X-Source-Run": m.run
  };
}

export async function upload(request, bucket, key, verify = jwtVerify) {
  const [repo, id, limit, branch = "master", ownerID = "28633680"] = routes.get(key);
  const h = request.headers;
  const size = Number(h.get("Content-Length"));
  if (!request.body || !(size > 0 && size <= limit * 1024 ** 2)) return new Response(null, {status:413});
  const sha = h.get("X-Source-Sha"), number = h.get("X-Source-Number");
  const run = h.get("X-Source-Run"), digest = h.get("X-Content-Sha256");
  if (!/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{64}$/.test(digest) ||
      ![run, number].every(value => /^[1-9][0-9]{0,14}$/.test(value))) return new Response(null, {status:400});
  const ref = "refs/heads/" + branch;
  try {
    const token = /^Bearer (\S+)$/.exec(h.get("Authorization"))[1];
    const audience = [new URL(request.url).origin + prefix + key, sha, number, run, digest].join(":");
    const {payload} = await verify(token, keys, {
      issuer, audience, algorithms: ["RS256"], maxTokenAge: "5m", requiredClaims: ["exp", "iat"]
    });
    const subject = "repo:" + repo.split("/")[0] + "@" + ownerID + "/" + repo.split("/")[1] + "@" + id + ":ref:" + ref;
    if (payload.repository !== repo || payload.repository_id !== id || payload.ref !== ref ||
        !["workflow_run","push","workflow_dispatch"].includes(payload.event_name) ||
        payload.workflow_ref !== repo + "/.github/workflows/ld-downloads.yml@" + ref ||
        payload.sub !== subject) return new Response(null, {status:403});
  } catch {
    return new Response(null, {status:401});
  }
  const current = await bucket.head(key);
  if (current && Number(current.customMetadata.number) >= Number(number)) {
    if (current.customMetadata.digest === digest) return new Response("Already staged");
    return new Response("Older or inconsistent build", {status:409});
  }
  // R2 checks SHA-256 while streaming the body. Never overwrite a concurrent promotion.
  const result = await bucket.put(key, request.body, {
    sha256: digest, customMetadata: {sha, number, run, digest},
    onlyIf: current ? {etagMatches: current.etag} : {etagDoesNotMatch: "*"}
  });
  return new Response(null, {status:result ? 201 : 409});
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const key = path.slice(prefix.length);
    if (!path.startsWith(prefix) || !routes.has(key)) return new Response(null, {status:404});
    if (request.method === "PUT") return upload(request, env.BUILDS, key);
    if (!["HEAD","GET"].includes(request.method)) return new Response(null, {status:405});
    const object = request.method === "HEAD" ? await env.BUILDS.head(key) : await env.BUILDS.get(key);
    if (!object) return new Response(null, {status:404, headers:{"Cache-Control":"no-store"}});
    return new Response(object.body || null, {headers:headers(object)});
  }
};
