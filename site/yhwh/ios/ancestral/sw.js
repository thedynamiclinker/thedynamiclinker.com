// Scope every cache entry to this copy of the installed homestead.
const scope = self.registration.scope;
const prefix = 'ancestral-home:' + new URL(scope).pathname + ':';
const cacheName = prefix + '2beff1f91030c2dc2cc1';
const files = new Set(["app.js", "apple-touch-icon.png", "art/avatar0.png", "art/avatar1.png", "art/avatar10.png", "art/avatar11.png", "art/avatar12.png", "art/avatar13.png", "art/avatar14.png", "art/avatar15.png", "art/avatar2.png", "art/avatar3.png", "art/avatar4.png", "art/avatar5.png", "art/avatar6.png", "art/avatar7.png", "art/avatar8.png", "art/avatar9.png", "art/book.png", "art/coin.png", "art/github.png", "art/githublabel.png", "art/heart-empty.png", "art/heart-full.png", "art/heart-harvest.png", "art/heart-shared.png", "art/home.png", "art/homestead.png", "art/kin.png", "art/lock.png", "art/megastore.png", "art/message.png", "art/seed.png", "art/task.png", "avatar.js", "browser-bridge.js", "family-agent.js", "family-changes.js", "family-controls.js", "farm-art.js", "farm-game.css", "farm-game.js", "farm-home.css", "farm-home.js", "farm-lines.js", "farm-voice-spec.js", "farm-voice.js", "handoff.css", "icon-192.png", "icon-512.png", "index.html", "manifest.webmanifest", "messaging.js", "style.css", "workshop.css", "workshop.js"].map(path => new URL(path, scope).href));
const entry = new URL('index.html', scope).href;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    [...files].map(url => new Request(url, {cache:'reload', credentials:'omit'}))
  )));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.href === scope || (event.request.mode === 'navigate' && url.pathname === new URL(scope).pathname)) url.href = entry;
  if (!files.has(url.href)) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(url.href)) || fetch(event.request)));
});
