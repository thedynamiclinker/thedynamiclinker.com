// Scope every cache entry to this copy of the installed homestead.
const scope = self.registration.scope;
const prefix = 'ancestral-home:' + new URL(scope).pathname + ':';
const cacheName = prefix + '47d196a93c049bc17c90';
// The static host redirects index.html to its directory. Precache the final
// navigation URL so the offline browser receives a non-redirected response.
const files = new Set(["app.js", "apple-touch-icon.png", "art/agent.png", "art/avatar0.png", "art/avatar1.png", "art/avatar10.png", "art/avatar11.png", "art/avatar12.png", "art/avatar13.png", "art/avatar14.png", "art/avatar15.png", "art/avatar2.png", "art/avatar3.png", "art/avatar4.png", "art/avatar5.png", "art/avatar6.png", "art/avatar7.png", "art/avatar8.png", "art/avatar9.png", "art/book.png", "art/coin.png", "art/gear.png", "art/github.png", "art/githublabel.png", "art/green-grain.png", "art/heart-empty.png", "art/heart-full.png", "art/heart-harvest.png", "art/heart-shared.png", "art/home.png", "art/homestead.png", "art/howse.png", "art/kin.png", "art/lock.png", "art/megastore.png", "art/message.png", "art/paper-grain.png", "art/pet-angora.png", "art/pet-black.png", "art/pet-dutch.png", "art/pet-golden-retriever.png", "art/pet-holland-lop.png", "art/pet-jack-russell.png", "art/pet-orange-tabby.png", "art/pet-pomeranian.png", "art/pet-walk.png", "art/pet-white.png", "art/seed.png", "art/task.png", "art/wood-grain.png", "avatar.js", "bedtime-alerts.js", "browser-bridge.js", "family-agent.js", "family-changes.js", "family-controls.js", "farm-afternoon.js", "farm-annex-art.js", "farm-annex.css", "farm-annex.js", "farm-art.js", "farm-atlas-art.js", "farm-atlas.css", "farm-atlas.js", "farm-book-art.js", "farm-book-school.js", "farm-book-worlds.js", "farm-books.css", "farm-books.js", "farm-bottle-art.js", "farm-bottle-islands.js", "farm-bottle-pilots.js", "farm-bottle-post.js", "farm-briar-art.js", "farm-briar-stories.js", "farm-briar.css", "farm-briar.js", "farm-call-art.js", "farm-call-clock.js", "farm-call.js", "farm-campus-art.js", "farm-campus-physics.js", "farm-campus.css", "farm-campus.js", "farm-career.css", "farm-career.js", "farm-chapters-art.js", "farm-chapters-sea.js", "farm-chapters-voyages.js", "farm-chapters.js", "farm-child-world.js", "farm-child.css", "farm-child.js", "farm-circles.js", "farm-coast-art.js", "farm-coast-stops.js", "farm-coast.css", "farm-coast.js", "farm-company.js", "farm-correspondence.js", "farm-day.js", "farm-desk-mail.js", "farm-desk-work.js", "farm-desk.css", "farm-desk.js", "farm-devices.js", "farm-duet.js", "farm-elsewhere.css", "farm-elsewhere.js", "farm-escondido-art.js", "farm-escondido.css", "farm-escondido.js", "farm-exchange-art.js", "farm-exchange-floor.js", "farm-exchange.css", "farm-exchange.js", "farm-experiments.js", "farm-folds-art.js", "farm-folds.css", "farm-folds.js", "farm-friends.css", "farm-friends.js", "farm-game.css", "farm-game.js", "farm-garage.js", "farm-grandma.js", "farm-habits.js", "farm-hearth.js", "farm-home.css", "farm-home.js", "farm-hours-art.js", "farm-hours-days.js", "farm-hours.css", "farm-hours.js", "farm-houses.js", "farm-inventions.js", "farm-jing-art.js", "farm-jing.js", "farm-keepsakes.js", "farm-keys.js", "farm-laptop.js", "farm-later-art.js", "farm-later.css", "farm-later.js", "farm-letterbox.js", "farm-life.css", "farm-life.js", "farm-lines.js", "farm-lulu.js", "farm-mark.js", "farm-neighbors-art.js", "farm-neighbors.css", "farm-neighbors.js", "farm-night.css", "farm-night.js", "farm-on-time-art.js", "farm-on-time-text.js", "farm-on-time.css", "farm-on-time.js", "farm-optimal-art.js", "farm-optimal.css", "farm-optimal.js", "farm-outings.js", "farm-pictures.js", "farm-places-album.js", "farm-places-art.js", "farm-places-lessons.js", "farm-portraits.js", "farm-reach-art.js", "farm-reach-labs.js", "farm-reach-town.js", "farm-reach.css", "farm-reach.js", "farm-regulars.js", "farm-row-art.js", "farm-row-days.js", "farm-row-night.js", "farm-row-print.js", "farm-row-show.js", "farm-row.js", "farm-score.js", "farm-seasons.js", "farm-seminar.js", "farm-sprites.js", "farm-suite.js", "farm-town.js", "farm-tv.js", "farm-voice-history.js", "farm-voice-spec.js", "farm-voice.js", "farm-window-art.js", "farm-window-story.js", "farm-window.js", "farm-years.js", "handoff.css", "icon-192.png", "icon-512.png", "index.html", "journal.css", "manifest.webmanifest", "messaging.js", "pet-profile.js", "pets.js", "style.css", "workshop.css", "workshop.js"].map(path => path === 'index.html' ? scope : new URL(path, scope).href));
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
