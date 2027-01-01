// Cloudflare stores fixed 10 MiB blocks. Serve the original file, including
// its audio track, in a single response. No player-side assembly or remux.
const block = 10 * 1024 * 1024;
const base = "/ancestral/tubes/v2/";
const films = new Map([
  ["/ancestral/tubes/v20/Milk-and-Honey-Yahweh-V4.mp4", [71629066, "video/mp4", "fecb0c37eddd79c37752e0a8cc434717008d5debcc0e791b11f43eaec9afc9a4"]],
  ["/ancestral/tubes/v19/Milk-and-Honey-Yahweh-V3.mp4", [67519339, "video/mp4", "b30f97e161268ea7cf1c78580412012a683107519d5ceb1d28075ffbeb0f1e3c"]],
  ["/ancestral/tubes/v16/I-Drink-Your-Milkshake-YHWH-V2.mp4", [107619378, "video/mp4", "318a83ec841c45f30b2bc52fbebfab5c35eda8be408d9d2c3087e6ade912c0a4"]],
  ["/ancestral/tubes/v18/My-Eyes-V2.mp4", [161135484, "video/mp4", "f6c70b1169a4b548fd973d4620991a73edebff47d41bd2e4ff2a2c212aba161e"]],
  ["/ancestral/tubes/v15/Milk-and-Honey-Yahweh-V2.mp4", [67516261, "video/mp4", "dbc6b966ac57c53f45fcb8051409a632b4f9bf84d939e625a8089008f143bf29"]],
  ["/ancestral/tubes/v15/100-Years-Yahweh-V2.mp4", [69774593, "video/mp4", "33c1a7cfdd67933a42d670620fa5ffd9bf635d6f837e860e0326da8f80e6ed9e"]],
  ["/ancestral/tubes/v14/My-Eyes.mp4", [147043447, "video/mp4", "a32c6ee5815da74ca9041708b26ca050bbfadcd48206e5ae0964d52f28aa59bd"]],
  ["/ancestral/tubes/v12/Take-Me-to-Church-Yahweh-V3.mp4", [120706889, "video/mp4", "d095bb4eb716620f3a686595648b4974d800306619a2feeac2ee3176cc970f60"]],
  ["/ancestral/tubes/v12/Chandelier-Yahweh-V3.mp4", [245724426, "video/mp4", "231cf6e3e37ab00b9efab356be83120db5f452c0dbf72b6aab7a49e581be002e"]],
  ["/ancestral/tubes/v11/Elastic-Heart-YHWH-Abraham-V2.mp4", [302155075, "video/mp4", "1932b85236438b25156cd2131e9d82571f3d1d41bd4cf0448d4414f422cd05ad"]],
  ["/ancestral/tubes/v10/I-Drink-Your-Milkshake-YHWH.mp4", [55746533, "video/mp4", "c4413a652071794411095e2fa628d60948dcf6286301476570048276a325fa68"]],
  ["/ancestral/tubes/v9/From-Gods-Perspective-YHWH.mp4", [204210610, "video/mp4", "e850a0b6d4f049ebd0b8bb839623a686b58c84e4eb895016dcb96f8ecf743bbe"]],
  ["/ancestral/tubes/v8/Elastic-Heart-Yahweh.mp4", [178990560, "video/mp4", "2823d38c0352be579f74c58742383ac59e7edca73b83212b04b0b5a0bc800c79"]],
  ["/ancestral/tubes/v7/100-Years-Yahweh.mp4", [59380169, "video/mp4", "271e9c185f939a71f6ad4255e06dc9fcc1f6003c79a36ccd46bba650eca70eda"]],
  ["/ancestral/tubes/v7/Milk-and-Honey-Yahweh.mp4", [58205859, "video/mp4", "c3f0c0c7e7041a4c27954f01028d1f8d227a00230dc5706964ca3e82ea47cb88"]],
  ["/ancestral/tubes/v6/Bound-2-Yahweh.mp4", [187858481, "video/mp4", "cc9f8e966b7551d58cd7d6748f3f97f61d9781cb0df6cec2c21f908bf2552cf0"]],
  ["/ancestral/tubes/v5/Chandelier-Yahweh-V2.mp4", [247832995, "video/mp4", "5ae49441ec45f9aaeceec161e5f8b13a0fb8a129843f155a5724bfe7594f8380"]],
  ["/ancestral/tubes/v5/Take-Me-to-Church-Yahweh-V2.mp4", [115424940, "video/mp4", "59531ad0f2f5b358a4a25f7f872b3b448330422e3ca7d9bc697e737a1e0d2065"]],
  ["/ancestral/tubes/v4/Take-Me-to-Church-Yahweh.mp4", [50870485, "video/mp4", "82938902d9b0c3564592dab27c183fcf1ea9c04424eba62febef6861f6b7bb90"]],
  ["/ancestral/tubes/v4/Chandelier-Yahweh.mp4", [193535684, "video/mp4", "27a92bb800b18796a7c5d930d7eba17338a1823293f154f7b2812ff87f0e0feb"]],
  ["/ancestral/tubes/v3/Chandelier-Starlight.mp4", [135676341, "video/mp4", "768abedd73966098bfce64ce4474e7341a1e1baa741288c6e6891583c28f1617"]],
  [base + "Chandelier-Reanimated.webm", [27514848, "video/webm", "3c7bde6ae94da1efa24acae20b1549584bbd66edcae7da82cfd4bd7be6033456"]],
  [base + "Take-Me-to-Church-Reanimated.mp4", [17110847, "video/mp4", "48f0c5fed9228d6d0c9cb643728d3cf550903dc63a13ebee1143db1f52771446"]]
]);

export async function tubeDownload(request, assets, path) {
  const film = films.get(path);
  if (!film) return new Response(null, {status: 404});
  // Only registered, immutable Creator films support embedded playback and saving.
  const creator = /^\/ancestral\/tubes\/v(?:[4-9]|[1-9]\d+)\//.test(path);
  const access = creator ? {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, ETag"
  } : {};
  if (creator && request.method === "OPTIONS") {
    return new Response(null, {status: 204, headers: {
      ...access, "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, If-Range", "Access-Control-Max-Age": "86400"
    }});
  }
  if (!["GET", "HEAD"].includes(request.method))
    return new Response(null, {status: 405, headers: {Allow: creator ? "GET, HEAD, OPTIONS" : "GET, HEAD"}});

  const [size, type, digest] = film;
  const etag = '"' + digest + '"';
  const headers = new Headers({
    ...access,
    "Content-Type": type, "Accept-Ranges": "bytes", "ETag": etag,
    "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=31536000, immutable, no-transform"
  });
  // Browsers can ignore the download attribute on cross-origin links from ancestral.run.
  if (creator && new URL(request.url).searchParams.get("download") === "1")
    headers.set("Content-Disposition", 'attachment; filename="' + path.split("/").pop() + '"');
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get("Range") || "");
  const validator = request.headers.get("If-Range");
  let start = 0, end = size - 1, status = 200;
  if (request.method === "GET" && range && (range[1] || range[2]) && (!validator || validator === etag)) {
    const [, first, last] = range;
    start = first ? Number(first) : Math.max(0, size - Number(last));
    if (first && last) end = Math.min(end, Number(last));
    if (start > end)
      return new Response(null, {status: 416, headers: {...access, "Content-Range": "bytes */" + size}});
    status = 206;
    headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
  }
  const length = end - start + 1;
  headers.set("Content-Length", String(length));
  if (request.method === "HEAD") return new Response(null, {headers});

  // Fetch only the blocks that overlap this request. Stream whole blocks
  // directly, trimming the boundary blocks for seeks or resumed downloads.
  // Keep only one asset response in flight. The HD films span more
  // blocks than a Worker can keep open at once.
  const firstBlock = Math.floor(start / block);
  const lastBlock = Math.floor(end / block);
  function fetchBlock(i) {
    const url = new URL(path + ".part" + i, request.url);
    return assets.fetch(new Request(url, {headers: {"Accept-Encoding": "identity"}}));
  }
  const firstPart = await fetchBlock(firstBlock);
  if (firstPart.status !== 200) return new Response(null, {status: 503});
  const {readable, writable} = new FixedLengthStream(length);
  async function send() {
    for (let i = firstBlock; i <= lastBlock; ++i) {
      const part = i === firstBlock ? firstPart : await fetchBlock(i);
      if (part.status !== 200) throw new Error("Missing video block");
      const offset = i * block;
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
