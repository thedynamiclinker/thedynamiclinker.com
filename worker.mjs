const home = "thedynamiclinker.com";

const orgs = new Map([
  ["we", "the-book-of-we.org"],
  ["ew", "the-book-of-we.org"],
  ["us", "the-book-of-us.org"],
  ["su", "the-book-of-us.org"],
  ["ed", "new-human-school.org"],
  ["school", "new-human-school.org"],
  ["de", "new-human-shell.org"],
  ["shell", "new-human-shell.org"],
]);

const gateways = new Map([
  ["nhs", "/new/"],
  ["new", "/new/"],
  ["old", "/old/"],
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === home) {
      const asset = await env.ASSETS.fetch(request);
      return asset.status === 404 ? fetch(request) : asset;
    }
    if (!url.hostname.endsWith("." + home)) {
      return new Response("Not found", { status: 404 });
    }
    const label = url.hostname.slice(0, -home.length - 1);
    const org = orgs.get(label);
    if (org) {
      url.protocol = "https:";
      url.hostname = org;
      url.port = "";
      return Response.redirect(url, 308);
    }
    const gateway = gateways.get(label);
    if (!gateway) return new Response("Not found", { status: 404 });
    if (url.pathname === "/") url.pathname = gateway;
    return env.ASSETS.fetch(new Request(url, request));
  },
};
