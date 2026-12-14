export default {
  async fetch(request, env) {
    const publicUrl = new URL(request.url);
    if (publicUrl.protocol === "http:") {
      publicUrl.protocol = "https:";
      return Response.redirect(publicUrl, 308);
    }

    const hub = new URL(env.HUB_ORIGIN);
    const upstream = new URL(request.url);
    upstream.protocol = hub.protocol;
    upstream.hostname = hub.hostname;
    upstream.port = hub.port;
    const response = await fetch(new Request(upstream, request), { redirect: "manual" });

    const location = response.headers.get("Location");
    if (location && response.status >= 300 && response.status < 400) {
      const destination = new URL(location, upstream);
      if (destination.origin === hub.origin) {
        const headers = new Headers(response.headers);
        headers.set("Location", publicUrl.origin + destination.pathname + destination.search + destination.hash);
        return new Response(response.body, { status: response.status, headers });
      }
      return response;
    }

    if (!response.headers.get("Content-Type")?.startsWith("text/html")) return response;

    return new HTMLRewriter()
      .on(`a[href^="${hub.origin}/"]`, {
        element(link) {
          const href = link.getAttribute("href");
          link.setAttribute("href", publicUrl.origin + href.slice(hub.origin.length));
        },
      })
      .transform(response);
  },
};
