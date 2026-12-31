// Scope every cache entry to this copy of the installed homestead.
const scope = self.registration.scope;
const prefix = 'ancestral-home:' + new URL(scope).pathname + ':';
const cacheName = prefix + '9fc627d4e37a94c2928d';
// The static host redirects index.html to its directory. Precache the final
// navigation URL so the offline browser receives a non-redirected response.
const files = new Set(["abc-celebrate.js", "abc-directions.js", "abc-english.js", "abc-everly.js", "abc-family-voice.js", "abc-mandarin.js", "abc-pup-voice.js", "ancestral-checkpoint.json", "app.js", "apple-touch-icon.png", "art/abc-friends.webp", "art/abc-hop.webp", "art/abc-icons.webp", "art/abc-meadow.webp", "art/abc-pig.webp", "art/abc-wave.webp", "art/abc-words.webp", "art/abc-yard.webp", "art/agent.png", "art/avatar0.png", "art/avatar1.png", "art/avatar10.png", "art/avatar11.png", "art/avatar12.png", "art/avatar13.png", "art/avatar14.png", "art/avatar15.png", "art/avatar2.png", "art/avatar3.png", "art/avatar4.png", "art/avatar5.png", "art/avatar6.png", "art/avatar7.png", "art/avatar8.png", "art/avatar9.png", "art/book.png", "art/coin.png", "art/eric-blue.png", "art/eric-paris.png", "art/eric-trip-0.png", "art/eric-trip-1.png", "art/eric-trip-2.png", "art/eric-trip-3.png", "art/gear.png", "art/github.png", "art/githublabel.png", "art/green-grain.png", "art/heart-empty.png", "art/heart-full.png", "art/heart-harvest.png", "art/heart-shared.png", "art/home.png", "art/homestead.png", "art/howse.png", "art/icon0.png", "art/icon1.png", "art/icon10.png", "art/icon11.png", "art/icon2.png", "art/icon3.png", "art/icon4.png", "art/icon5.png", "art/icon6.png", "art/icon7.png", "art/icon8.png", "art/icon9.png", "art/kin.png", "art/lock.png", "art/london-visitors.png", "art/manila-folder-304554.webp", "art/manila-folder-304556.webp", "art/manila-folder-304557.webp", "art/manila-folder-304558.webp", "art/manila-folder-304559.webp", "art/manila-folder-304560.webp", "art/manila-folder-304561.webp", "art/manila-folder-304562.webp", "art/megastore.png", "art/message.png", "art/paper-grain.png", "art/pet-angora.png", "art/pet-black.png", "art/pet-dutch.png", "art/pet-golden-retriever.png", "art/pet-holland-lop.png", "art/pet-jack-russell.png", "art/pet-orange-tabby.png", "art/pet-pomeranian.png", "art/pet-walk.png", "art/pet-white.png", "art/pup-baby.webp", "art/pup-blue-pup.webp", "art/pup-blue.webp", "art/pup-collie.webp", "art/pup-cow.webp", "art/pup-dachshund.webp", "art/pup-dalmatian.webp", "art/pup-duck.webp", "art/pup-floppy.webp", "art/pup-kelpie.webp", "art/pup-labrador.webp", "art/pup-lamb.webp", "art/pup-pig.webp", "art/pup-pointy.webp", "art/pup-pomeranian.webp", "art/pup-poodle.webp", "art/pup-red-pup.webp", "art/pup-red.webp", "art/pup-sheep.webp", "art/pup-terrier.webp", "art/puppy-love-304546.webp", "art/puppy-love-304547.webp", "art/puppy-love-304548.webp", "art/puppy-love-304550.webp", "art/puppy-love-304551.webp", "art/puppy-love-304552.webp", "art/puppy-love-304553.webp", "art/scarborough/advent.webp", "art/scarborough/aquarium.webp", "art/scarborough/babe.webp", "art/scarborough/banner.webp", "art/scarborough/barn.webp", "art/scarborough/books.webp", "art/scarborough/brain.webp", "art/scarborough/branches.webp", "art/scarborough/butler.webp", "art/scarborough/cabinet.webp", "art/scarborough/carts.webp", "art/scarborough/carving.webp", "art/scarborough/chaise.webp", "art/scarborough/chest.webp", "art/scarborough/classics.webp", "art/scarborough/coffee.webp", "art/scarborough/corner.webp", "art/scarborough/dance.webp", "art/scarborough/dollhouse.webp", "art/scarborough/door.webp", "art/scarborough/doorway.webp", "art/scarborough/dormer.webp", "art/scarborough/down.webp", "art/scarborough/dvds.webp", "art/scarborough/early.webp", "art/scarborough/flower.webp", "art/scarborough/fly-guy.webp", "art/scarborough/fort.webp", "art/scarborough/garage.webp", "art/scarborough/globe.webp", "art/scarborough/hall.webp", "art/scarborough/hands.webp", "art/scarborough/harry.webp", "art/scarborough/hay.webp", "art/scarborough/heart.webp", "art/scarborough/imac.webp", "art/scarborough/inside.webp", "art/scarborough/island.webp", "art/scarborough/lamp.webp", "art/scarborough/landing.webp", "art/scarborough/left.webp", "art/scarborough/leftcap.webp", "art/scarborough/living.webp", "art/scarborough/lower.webp", "art/scarborough/mom.webp", "art/scarborough/moon.webp", "art/scarborough/movie.webp", "art/scarborough/notes.webp", "art/scarborough/one.webp", "art/scarborough/ornaments.webp", "art/scarborough/oven.webp", "art/scarborough/paint.webp", "art/scarborough/pantry.webp", "art/scarborough/peppa.webp", "art/scarborough/pigs.webp", "art/scarborough/play.webp", "art/scarborough/ps2.webp", "art/scarborough/rack.webp", "art/scarborough/retron.webp", "art/scarborough/right.webp", "art/scarborough/room.webp", "art/scarborough/rug.webp", "art/scarborough/runner.webp", "art/scarborough/score.webp", "art/scarborough/screens.webp", "art/scarborough/series.webp", "art/scarborough/sheet.webp", "art/scarborough/side-table.webp", "art/scarborough/sink.webp", "art/scarborough/snacks.webp", "art/scarborough/snes.webp", "art/scarborough/sofa-blue.webp", "art/scarborough/sofa.webp", "art/scarborough/stable.webp", "art/scarborough/step.webp", "art/scarborough/steps.webp", "art/scarborough/stocking.webp", "art/scarborough/stools.webp", "art/scarborough/sunroom.webp", "art/scarborough/table.webp", "art/scarborough/tent.webp", "art/scarborough/tins.webp", "art/scarborough/tower.webp", "art/scarborough/towers.webp", "art/scarborough/tree.webp", "art/scarborough/tv.webp", "art/scarborough/up.webp", "art/scarborough/upper.webp", "art/scarborough/vac.webp", "art/scarborough/videos.webp", "art/scarborough/volcano.webp", "art/scarborough/wall.webp", "art/scarborough/waltz.webp", "art/scarborough/wave.webp", "art/scarborough/whale.webp", "art/seed.png", "art/side-b-caller.webp", "art/side-b-heavens.webp", "art/side-b-regent.webp", "art/sunrise-alive.webp", "art/sunrise-eclipse.webp", "art/sweeper.png", "art/task.png", "art/we-abc.png", "art/we-babel.png", "art/we-bricks.png", "art/we-creation.png", "art/we-flood.png", "art/we-genesis.png", "art/we-math.png", "art/we-one.png", "art/we-samuel.png", "art/we-sea.png", "art/we-shell.png", "art/we-sources.png", "art/we-sudocode.png", "art/we-terror.png", "art/we-two.png", "art/we-zero-and-one.png", "art/wood-grain.png", "browser-bridge.js", "fonts/Ancestral-Alphabet.woff", "fonts/Ancestral-Han.woff", "fonts/Ancestral-Hebrew.woff", "fonts/Ancestral-Mixed.woff", "fonts/Ancestral-Phoenician.woff", "fonts/Ancestral-Practice.woff", "fonts/Ancestral-Telugu.woff", "fonts/Ancestral-Traditional.woff", "fonts/Jersey10-Regular.ttf", "fonts/Nunito-Bold.woff", "fonts/OFL-Ancestral-Scripts.txt", "fonts/OFL-Nunito.txt", "fonts/OFL.txt", "fonts/side-b-ntn.woff", "handoff.css", "homestead.css", "homestead.js", "icon-192.png", "icon-512.png", "index.html", "manifest.webmanifest", "six-music/ayla.opus", "six-music/battle.opus", "six-music/boss.opus", "six-music/castle.opus", "six-music/cathedral.opus", "six-music/corridors.opus", "six-music/endtime.opus", "six-music/faraway.opus", "six-music/forest.opus", "six-music/friends.opus", "six-music/frog.opus", "six-music/green.opus", "six-music/guardian.opus", "six-music/hymn-of-the-fayth.opus", "six-music/lair.opus", "six-music/last.opus", "six-music/lavos.opus", "six-music/lucca-remastered.opus", "six-music/lucca.opus", "six-music/magus.opus", "six-music/main.opus", "six-music/marle.opus", "six-music/mountain.opus", "six-music/night.opus", "six-music/omen.opus", "six-music/one-winged-angel.opus", "six-music/peaceful.opus", "six-music/peter-gunn.opus", "six-music/presentiment.opus", "six-music/revolution.opus", "six-music/robo.opus", "six-music/ruined.opus", "six-music/schala.opus", "six-music/sealed.opus", "six-music/silent.opus", "six-music/trial.opus", "six-music/undersea.opus", "six-music/wind.opus", "six-music/zeal.opus"].map(path => path === 'index.html' ? scope : new URL(path, scope).href));
const integrity = {"abc-celebrate.js": "sha256-vJqmJEarvi6ldGRbv0WPsxGWNtXgY3DkiSXvIEtDMqw=", "abc-directions.js": "sha256-igDLs+CvBT/1tZoU+jm3trQcE35faR5vq8xi/g3tZ/k=", "abc-english.js": "sha256-cm8DMawHEGkcRxWvxI4ny/VLGB8aSWWyEuJZvEhBmxo=", "abc-everly.js": "sha256-KHRh61G1Gh23u059/jZjvOtaVJlj9uj+eHagTBkceCs=", "abc-family-voice.js": "sha256-6jJbmyquYerhyd6el7Gzksp+CWCJR5WTc5ILFvIM1vY=", "abc-mandarin.js": "sha256-TQ62zSJFRrbUfNEgqD1Pz/oI0noX8KJ/K1f+6QgeFIo=", "abc-pup-voice.js": "sha256-7yZQGn+6hL7FwK+mC/cyxUoJYB4+yPJsO7Wn5DOTpII=", "app.js": "sha256-Zm/+nR235ebqJJHfQiaoJuNg296XOX1g1wn05NiP7Hc=", "browser-bridge.js": "sha256-WvinEbrZymfMjn7VSAlP4EjJHj6cl6cEIYS+Vd1gxDo=", "handoff.css": "sha256-1V6i8zl5Z1Deb/tyVG10PdYupkqMxzNRQe/W8IaYwPw=", "homestead.css": "sha256-Zh6H8ZT0ZN2c3G9HGJoHYoQYcB4H0r4DhFCJlDHSjG0=", "homestead.js": "sha256-FLUq7NKgTZ66Mt3T+wY/JFi1l/0MslhNC5B9JQnQP8Y="};
const indexPath = new URL('index.html', scope).pathname;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const previous = self.registration.active && await caches.match(scope);
    const cache = await caches.open(cacheName);
    await cache.addAll([...files].map(url => new Request(url, {cache:'reload', credentials:'omit',
      integrity:integrity[url.slice(scope.length)] || ''})));
    const page = await cache.match(scope);
    if (!page || !(await page.text()).includes('<meta name="ancestral-build" content="9fc627d4e37a94c2928d">')) {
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

// A push is only a wake-up. Ask the same origin for this subscription's
// invitation using its scoped, revocable read key. Never show a sender's
// name or a household message on the lock screen.
const gameMarker=new URL('./foosball-bell',scope).href;
const gameReceipt=new URL('./foosball-last',scope).href;
const inviteId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
const gameCache=()=>caches.open('ancestral-foosball-push');
const icon=new URL('icon-192.png',scope).href;
async function foosballAlert(){
  const cache=await gameCache(),marker=await cache.match(gameMarker);
  if(!marker)return false;
  const {id,family,key}=await marker.json();
  if(!inviteId(id)||typeof family!=='boolean'||typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))return false;
  const response=await fetch(new URL('./api/together',scope).href,{
    method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id,family,key,op:'foosball-alert'})
  });
  if(!response.ok)return false;
  const {alert}=await response.json();
  if(!inviteId(alert?.id)||!['invite','cancel'].includes(alert.kind))return false;
  const kind=alert.kind,value=kind+':'+alert.id;
  const latest=await cache.match(gameMarker);
  if(!latest||(await latest.json()).key!==key)return false;
  // Other bells can share this endpoint. Don't announce an old game again.
  if(await (await cache.match(gameReceipt))?.text()===value)return false;
  let body;
  if(alert.game==='tilt'){
    body=kind==='invite'?'You’ve been invited to dance at Tilt.':'That Tilt dance invitation ended. Maybe next time.';
  }else if(alert.game==='abc'){
    body=kind==='invite'?'You’ve been invited to play ABC House.':'That ABC House invitation ended. Maybe next time.';
  }else{
    body=kind==='invite'?'You’ve been invited to play foosball.':'Sorry, they walked away. Maybe next time.';
  }
  await self.registration.showNotification('Ancestral',{
    body,tag:'foosball',renotify:true,icon,data:{id:alert.id,kind}
  });
  await cache.put(gameReceipt,new Response(value));
  return true;
}
async function wake(){
  try{if(await foosballAlert())return;}catch{}
  const mail=!!await (await caches.open('ancestral-mail-push')).match(new URL('./mail-bell',scope).href);
  await self.registration.showNotification('Ancestral',{
    body:mail?'You have new mail.':'Someone rang the bell at home.',tag:mail?'mail':'porch',icon
  });
}
// Serialize checks so a delayed invitation response cannot overwrite a cancellation.
let pending=Promise.resolve();
self.addEventListener('push',event=>{
  pending=pending.then(wake,wake);
  event.waitUntil(pending);
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const list=await self.clients.matchAll({type:'window'});
    const home=list.find(c=>c.url.startsWith(scope));
    if(event.notification.tag==='foosball'){
      const {id,kind}=event.notification.data||{};
      const cache=await gameCache();
      const open=kind==='invite'&&inviteId(id)&&await cache.match(gameMarker)&&
        await (await cache.match(gameReceipt))?.text()==='invite:'+id;
      if(!home)return self.clients.openWindow(scope+(open?'#foosball='+id:''));
      await home.focus();
      if(open)home.postMessage({type:'foosball-open',id});
      return;
    }
    const mail=event.notification.tag==='mail';
    if(!home)return self.clients.openWindow(scope+(mail?'#mail':'#letters'));
    await home.focus();home.postMessage(mail?'mail-open':'porch-open');
  })());
});
