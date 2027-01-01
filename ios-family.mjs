// The invite is a bearer capability. Resolve only known release filenames.
const route = /^\/yhwh\/ios\/family\/([0-9a-f]{32}\/(?:releases\.json|(?:wobot|ytdl|tabulate|touchris-2|ancestral|bts-house|bts-ideas|go-stroke-yourself|dos-loom|yhwh-mobile|yhwh-journal|yhwh-helth|yhwh-health|yhwh-weather|yhwh-cloud|we-board|nostalgia|optimal)\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/(?:manifest\.plist|app\.ipa)))$/;
const types = {
  "releases.json": "application/json; charset=utf-8",
  "manifest.plist": "text/xml; charset=utf-8",
  "app.ipa": "application/octet-stream",
};

export async function familyRelease(request, bucket) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  const key = route.exec(new URL(request.url).pathname)?.[1];
  if (!key || key.includes("..") || !bucket) {
    return new Response(null, { status: 404, headers });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    headers.set("Allow", "GET, HEAD");
    return new Response(null, { status: 405, headers });
  }
  const file = key.slice(key.lastIndexOf("/") + 1);
  const isPackage = file === "app.ipa";
  // If-Range permits returning the complete representation.
  const range = isPackage && request.headers.has("Range") &&
    !request.headers.has("If-Range") ? request.headers : undefined;
  let object;
  try {
    object = request.method === "HEAD"
      ? await bucket.head(key)
      : await bucket.get(key, { range });
  } catch (error) {
    // R2 rejects a byte range starting past the end of an existing object.
    if (!range || !String(error.message).endsWith("(10039)")) throw error;
    const info = await bucket.head(key);
    if (!info) return new Response(null, { status: 404, headers });
    headers.set("Content-Range", `bytes */${info.size}`);
    return new Response(null, { status: 416, headers });
  }
  if (!object) return new Response(null, { status: 404, headers });
  headers.set("Content-Type", types[file]);
  headers.set("Content-Length", String(object.size));
  if (isPackage) headers.set("Accept-Ranges", "bytes");
  if (object.httpEtag) headers.set("ETag", object.httpEtag);
  const served = object.range;
  if (range && served && Number.isInteger(served.offset) && served.length > 0) {
    const end = served.offset + served.length - 1;
    headers.set("Content-Range", `bytes ${served.offset}-${end}/${object.size}`);
    headers.set("Content-Length", String(served.length));
    return new Response(object.body, { status: 206, headers });
  }
  return new Response(request.method === "HEAD" ? null : object.body, { headers });
}
