// Cloudflare stores fixed 10 MiB blocks. Serve the original file, including
// its audio track, in a single response. No player-side assembly or remux.
const block = 10 * 1024 * 1024;
const base = "/ancestral/tubes/v2/";
const films = new Map([
  [base + "Chandelier-Reanimated.webm", [27514848, "video/webm", "3c7bde6ae94da1efa24acae20b1549584bbd66edcae7da82cfd4bd7be6033456"]],
  [base + "Take-Me-to-Church-Reanimated.mp4", [17110847, "video/mp4", "48f0c5fed9228d6d0c9cb643728d3cf550903dc63a13ebee1143db1f52771446"]]
]);

export async function tubeDownload(request, assets, path) {
  const film = films.get(path);
  if (!film) return new Response(null, {status: 404});
  if (!["GET", "HEAD"].includes(request.method))
    return new Response(null, {status: 405, headers: {Allow: "GET, HEAD"}});

  const [size, type, digest] = film;
  const etag = '"' + digest + '"';
  const headers = new Headers({
    "Content-Type": type, "Accept-Ranges": "bytes", "ETag": etag,
    "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=31536000, immutable, no-transform"
  });
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get("Range") || "");
  const validator = request.headers.get("If-Range");
  let start = 0, end = size - 1, status = 200;
  if (request.method === "GET" && range && (range[1] || range[2]) && (!validator || validator === etag)) {
    const [, first, last] = range;
    start = first ? Number(first) : Math.max(0, size - Number(last));
    if (first && last) end = Math.min(end, Number(last));
    if (start > end)
      return new Response(null, {status: 416, headers: {"Content-Range": "bytes */" + size}});
    status = 206;
    headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
  }
  const length = end - start + 1;
  headers.set("Content-Length", String(length));
  if (request.method === "HEAD") return new Response(null, {headers});

  // Fetch only the blocks that overlap this request. Stream whole blocks
  // directly, trimming the boundary blocks for seeks or resumed downloads.
  const pieces = [];
  for (let i = Math.floor(start / block); i <= Math.floor(end / block); ++i) {
    const offset = i * block;
    const url = new URL(path + ".part" + i, request.url);
    const part = await assets.fetch(new Request(url, {headers: {"Accept-Encoding": "identity"}}));
    if (part.status !== 200) return new Response(null, {status: 503});
    pieces.push({part, offset});
  }
  const {readable, writable} = new FixedLengthStream(length);
  async function send() {
    for (const {part, offset} of pieces) {
      const lo = Math.max(0, start - offset);
      const hi = Math.min(block, end + 1 - offset);
      if (!lo && hi === Math.min(block, size - offset)) {
        await part.body.pipeTo(writable, {preventClose: true});
      } else {
        const data = new Uint8Array(await part.arrayBuffer(), lo, hi - lo);
        const writer = writable.getWriter();
        try { await writer.write(data); } finally { writer.releaseLock(); }
      }
    }
    await writable.close();
  }
  send().catch(() => writable.abort().catch(() => {}));
  return new Response(readable, {status, headers});
}
