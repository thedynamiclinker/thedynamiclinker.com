import releases from "./updates.json";
import catalog from "./index.html";
const path = "/yhwh/android/mobile/";
const updatePath = /^\/yhwh\/android\/mobile\/update\/(abc-house|lutube)\/([1-9]\d{0,9})$/;

// The browser handles downloads for both launchers. Only the installed build
// travels in the link. The catalog, not the caller, chooses the signed APK.
function update(request, slug, installed) {
  const [name, id] = slug === "lutube" ? ["LuTube", "org.ld0.lutube"] : ["ABC House", "org.ld0.abchouse"];
  const rows = releases.additionalApps.filter(app => app.packageName === id);
  const app = rows[0];
  const headers = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
  };
  if (rows.length !== 1 || app.url !== "https://ld0.org/yhwh/android/" + slug + ".apk" ||
      !Number.isSafeInteger(app.versionCode) || app.versionCode < 1 || !/^\d+\.\d+\.\d+$/.test(app.versionName)) {
    return new Response(request.method === "HEAD" ? null : "We couldn’t check for updates. Please try again later.",
      {status: 503, headers});
  }
  if (installed < app.versionCode) {
    return new Response(null, {status: 302, headers: {...headers, Location: app.url}});
  }
  const title = installed === app.versionCode ? name + " " + app.versionName + " is up to date" :
    "Your version of " + name + " is newer";
  const page = `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title}</title><style>
    body{margin:0;min-height:100svh;display:grid;place-items:center;background:#f4f3ff;color:#272052;font:1.1rem/1.45 system-ui,sans-serif}
    main{padding:1.5rem;text-align:center}h1{font-size:1.55rem;line-height:1.2}
    a{display:inline-block;padding:.8rem 1.2rem;border-radius:1rem;background:#4a3bc3;color:white;text-decoration:none;font-weight:600}
    </style><main><h1>${title}</h1><p>Use Back to return to ${name}.</p><a href="">Check again</a></main></html>`;
  return new Response(request.method === "HEAD" ? null : page, {
    headers: {...headers, "Content-Type":"text/html; charset=utf-8", "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'"},
  });
}
export default {
  fetch(request) {
    const url = new URL(request.url);
    const json = url.pathname === path + "updates.json" ? releases : null;
    const check = updatePath.exec(url.pathname);
    if (!check && !json && url.pathname !== path && url.pathname !== path + "index.html") {
      return new Response(null, { status: 404 });
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    if (check) return update(request, check[1], Number(check[2]));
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
