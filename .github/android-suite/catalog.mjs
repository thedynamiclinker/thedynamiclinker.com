import releases from "./updates.json";
import checkpoints from "./checkpoints.json";
import catalog from "./index.html";
const path = "/yhwh/android/mobile/";
export default {
  fetch(request) {
    const url = new URL(request.url);
    const json = url.pathname === path + "updates.json" ? releases :
      url.pathname === path + "checkpoints.json" ? checkpoints : null;
    if (!json && url.pathname !== path && url.pathname !== path + "index.html") {
      return new Response(null, { status: 404 });
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    return new Response(request.method === "HEAD" ? null : json ? JSON.stringify(json) : catalog, {
      headers: {
        "Content-Type": json ? "application/json; charset=utf-8" : "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
};
