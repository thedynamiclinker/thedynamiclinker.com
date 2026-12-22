// Only storefront requests cross the link to the press. Never proxy admin,
// provider downloads, webhooks, browser cookies or authorization headers.
export async function bookRequest(request) {
  const path = new URL(request.url).pathname.slice("/api/books/".length);
  const read = request.method === "GET" && /^(catalog|[a-f0-9]{64})$/.test(path);
  const write = request.method === "POST" && /^(start|[a-f0-9]{64}\/(quote|checkout|support))$/.test(path);
  const error = (status, message) => Response.json({error: message}, {status});
  if (!read && !write) return error(404, "Unknown order request.");
  const headers = new Headers();
  if (write) {
    const origin = request.headers.get("Origin");
    if (!["https://ld0.org", "https://thedynamiclinker.com"].includes(origin))
      return error(403, "Open ld0.org to order.");
    if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json")
      return error(415, "Send JSON.");
    if (Number(request.headers.get("Content-Length")) > 16384)
      return error(413, "Request too large.");
    headers.set("Content-Type", "application/json");
    headers.set("Origin", origin);
  }
  const result = await fetch("https://history.dog/api/order/ld/" + path, {
    method: request.method, headers, body: request.body, redirect: "manual"
  });
  if (!result.headers.get("Content-Type")?.startsWith("application/json")) {
    await result.body?.cancel();
    return error(502, "The press is temporarily unavailable.");
  }
  return result;
}
