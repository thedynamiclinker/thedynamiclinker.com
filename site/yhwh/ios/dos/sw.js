"use strict";
const cacheId = "dos-web-e795fad4e3da8db1bb1d";
const resources = ["app.webmanifest", "drive.zip", "icon-180.png", "icon-192.png", "icon-512.png", "index.html", "mount.json", "runtime/checkpoints.js", "runtime/host.css", "runtime/host.js", "runtime/index.html", "runtime/runtime.js", "runtime/storage.js", "runtime/vendor/LICENSE", "runtime/vendor/LICENSE-browser-pack", "runtime/vendor/LICENSE-core-js", "runtime/vendor/NOTICE.txt", "runtime/vendor/emulators.js", "runtime/vendor/wdosbox.js", "runtime/vendor/wdosbox.wasm"];
const scope = self.registration.scope;
const urls = new Set(resources.map(file => new URL(file, scope).href));
self.addEventListener("install", event => {
    event.waitUntil(caches.open(cacheId).then(cache => cache.addAll(
        [...urls].map(url => new Request(url, {cache:"reload"}))
    )));
});
self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        for (const id of await caches.keys()) {
            if (id.startsWith("dos-web-") && id !== cacheId) await caches.delete(id);
        }
        await self.clients.claim();
    })());
});
self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;
    const url = new URL(event.request.url); url.search = "";
    if (url.href === scope) url.pathname += "index.html";
    if (url.href === new URL("runtime/", scope).href) url.pathname += "index.html";
    if (!urls.has(url.href)) return;
    event.respondWith((async () => {
        const saved = await (await caches.open(cacheId)).match(url.href);
        if (!saved) return fetch(event.request);
        // Static hosts may canonicalize index.html to its directory. Safari
        // can use a cached document for offline navigation without following that redirect.
        if (saved.redirected && event.request.mode === "navigate") {
            const headers = new Headers(saved.headers);
            headers.delete("content-encoding"); headers.delete("content-length");
            return new Response(saved.body, {status:saved.status, headers});
        }
        return saved;
    })());
});
