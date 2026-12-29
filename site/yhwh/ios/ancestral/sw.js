// Scope every cache entry to this copy of the installed homestead.
const scope = self.registration.scope;
const prefix = 'ancestral-home:' + new URL(scope).pathname + ':';
const cacheName = prefix + '4c8ac70235257d93fc0a';
// The static host redirects index.html to its directory. Precache the final
// navigation URL so the offline browser receives a non-redirected response.
const files = new Set(["abc-english.js", "abc-mandarin.js", "app.js", "apple-touch-icon.png", "art/agent.png", "art/avatar0.png", "art/avatar1.png", "art/avatar10.png", "art/avatar11.png", "art/avatar12.png", "art/avatar13.png", "art/avatar14.png", "art/avatar15.png", "art/avatar2.png", "art/avatar3.png", "art/avatar4.png", "art/avatar5.png", "art/avatar6.png", "art/avatar7.png", "art/avatar8.png", "art/avatar9.png", "art/book.png", "art/coin.png", "art/gear.png", "art/github.png", "art/githublabel.png", "art/green-grain.png", "art/heart-empty.png", "art/heart-full.png", "art/heart-harvest.png", "art/heart-shared.png", "art/home.png", "art/homestead.png", "art/howse.png", "art/icon0.png", "art/icon1.png", "art/icon10.png", "art/icon11.png", "art/icon2.png", "art/icon3.png", "art/icon4.png", "art/icon5.png", "art/icon6.png", "art/icon7.png", "art/icon8.png", "art/icon9.png", "art/kin.png", "art/lock.png", "art/london-visitors.png", "art/megastore.png", "art/message.png", "art/paper-grain.png", "art/pet-angora.png", "art/pet-black.png", "art/pet-dutch.png", "art/pet-golden-retriever.png", "art/pet-holland-lop.png", "art/pet-jack-russell.png", "art/pet-orange-tabby.png", "art/pet-pomeranian.png", "art/pet-walk.png", "art/pet-white.png", "art/seed.png", "art/task.png", "art/we-abc.png", "art/we-babel.png", "art/we-bricks.png", "art/we-creation.png", "art/we-flood.png", "art/we-genesis.png", "art/we-math.png", "art/we-one.png", "art/we-samuel.png", "art/we-sea.png", "art/we-shell.png", "art/we-sources.png", "art/we-sudocode.png", "art/we-terror.png", "art/we-two.png", "art/we-zero-and-one.png", "art/wood-grain.png", "browser-bridge.js", "fonts/Ancestral-Han.woff", "fonts/Ancestral-Practice.woff", "fonts/Ancestral-Telugu.woff", "fonts/Jersey10-Regular.ttf", "fonts/OFL-Ancestral-Scripts.txt", "fonts/OFL.txt", "handoff.css", "homestead.css", "homestead.js", "icon-192.png", "icon-512.png", "index.html", "manifest.webmanifest"].map(path => path === 'index.html' ? scope : new URL(path, scope).href));
const integrity = {"abc-english.js": "sha256-cm8DMawHEGkcRxWvxI4ny/VLGB8aSWWyEuJZvEhBmxo=", "abc-mandarin.js": "sha256-TQ62zSJFRrbUfNEgqD1Pz/oI0noX8KJ/K1f+6QgeFIo=", "app.js": "sha256-Us8/BFWtDkpS7RqfoMJr0efFG+wnHnqov6YJ0sF7ons=", "browser-bridge.js": "sha256-fbc6+zuVzOf38tRgGte7wtw3YM7iaSC3UZdf5Kt9BR4=", "handoff.css": "sha256-1V6i8zl5Z1Deb/tyVG10PdYupkqMxzNRQe/W8IaYwPw=", "homestead.css": "sha256-e/JG9Zxw3K0LV0oqNtKQCaA5GND+c9E5LHt27yAgsn8=", "homestead.js": "sha256-rZuSxwazn+kpk9flq23kKYYsWoiQK2IaJRX0kcfc1mE="};
const indexPath = new URL('index.html', scope).pathname;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const previous = self.registration.active && await caches.match(scope);
    const cache = await caches.open(cacheName);
    await cache.addAll([...files].map(url => new Request(url, {cache:'reload', credentials:'omit',
      integrity:integrity[url.slice(scope.length)] || ''})));
    const page = await cache.match(scope);
    if (!page || !(await page.text()).includes('<meta name="ancestral-build" content="4c8ac70235257d93fc0a">')) {
      await caches.delete(cacheName);
      throw Error('The page and scripts belong to different releases.');
    }
    // Older pages cannot apply a waiting worker on reload. Hand off once,
    // without navigating any open game. Future builds wait for the page.
    if (previous && !(await previous.text()).includes('<meta name="ancestral-build"'))
      await self.skipWaiting();
  })());
});
// Keep the current release alive through a conversation or unsent draft.
// A player can switch to the staged copy without closing the Home Screen app.
self.addEventListener('message', event => {
  if (event.data === 'ancestral-apply' && event.source?.url.startsWith(scope))
    event.waitUntil(self.skipWaiting());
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

// No text from the household is sent to a notification provider or lock screen.
self.addEventListener('push',event=>event.waitUntil((async()=>{
  const mail=!!await (await caches.open('ancestral-mail-push')).match(new URL('./mail-bell',scope).href);
  await self.registration.showNotification('Ancestral',{
    body:mail?'You have new mail.':'Someone rang the bell at home.',tag:mail?'mail':'porch',icon:new URL('icon-192.png',scope).href
  });
})()));
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const list=await self.clients.matchAll({type:'window'});
    const home=list.find(c=>c.url.startsWith(scope));
    const mail=event.notification.tag==='mail';
    if(!home)return self.clients.openWindow(scope+(mail?'#mail':'#letters'));
    await home.focus();home.postMessage(mail?'mail-open':'porch-open');
  })());
});
