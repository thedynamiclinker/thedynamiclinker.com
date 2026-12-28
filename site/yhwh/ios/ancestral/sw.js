// Scope every cache entry to this copy of the installed homestead.
const scope = self.registration.scope;
const prefix = 'ancestral-home:' + new URL(scope).pathname + ':';
const cacheName = prefix + 'ffbab18d2e5d2f947cc6';
// The static host redirects index.html to its directory. Precache the final
// navigation URL so the offline browser receives a non-redirected response.
const files = new Set(["app.js", "apple-touch-icon.png", "art/agent.png", "art/avatar0.png", "art/avatar1.png", "art/avatar10.png", "art/avatar11.png", "art/avatar12.png", "art/avatar13.png", "art/avatar14.png", "art/avatar15.png", "art/avatar2.png", "art/avatar3.png", "art/avatar4.png", "art/avatar5.png", "art/avatar6.png", "art/avatar7.png", "art/avatar8.png", "art/avatar9.png", "art/book.png", "art/coin.png", "art/gear.png", "art/github.png", "art/githublabel.png", "art/green-grain.png", "art/heart-empty.png", "art/heart-full.png", "art/heart-harvest.png", "art/heart-shared.png", "art/home.png", "art/homestead.png", "art/howse.png", "art/kin.png", "art/lock.png", "art/megastore.png", "art/message.png", "art/paper-grain.png", "art/pet-angora.png", "art/pet-black.png", "art/pet-dutch.png", "art/pet-golden-retriever.png", "art/pet-holland-lop.png", "art/pet-jack-russell.png", "art/pet-orange-tabby.png", "art/pet-pomeranian.png", "art/pet-walk.png", "art/pet-white.png", "art/seed.png", "art/task.png", "art/wood-grain.png", "avatar.js", "bedtime-alerts.js", "browser-bridge.js", "family-agent.js", "family-changes.js", "family-controls.js", "farm-art.js", "farm-career.css", "farm-career.js", "farm-day.js", "farm-friends.css", "farm-friends.js", "farm-game.css", "farm-game.js", "farm-garage.js", "farm-home.css", "farm-home.js", "farm-houses.js", "farm-keys.js", "farm-laptop.js", "farm-lines.js", "farm-night.css", "farm-night.js", "farm-outings.js", "farm-portraits.js", "farm-sprites.js", "farm-suite.js", "farm-town.js", "farm-tv.js", "farm-voice-history.js", "farm-voice-spec.js", "farm-voice.js", "handoff.css", "icon-192.png", "icon-512.png", "index.html", "journal.css", "manifest.webmanifest", "messaging.js", "pet-profile.js", "pets.js", "style.css", "workshop.css", "workshop.js"].map(path => path === 'index.html' ? scope : new URL(path, scope).href));
const indexPath = new URL('index.html', scope).pathname;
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
  if (event.request.mode === 'navigate' && url.origin === self.location.origin &&
      (url.pathname === new URL(scope).pathname || url.pathname === indexPath)) url.href = scope;
  if (!files.has(url.href)) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(url.href)) || fetch(event.request)));
});
