
const cacheName='yhwh-weather-924ae662d140b2f6', files=["./", "./agent/base.css", "./agent/native-agent.js", "./agent/workshop.css", "./agent/workshop.js", "./app.webmanifest", "./feature.html", "./icon-180.png", "./icon-512.png", "./index.html", "./launch.js", "./mountains.svg", "./weather.css", "./weather.js"];
self.addEventListener('install', e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(files)).then(()=>self.skipWaiting())));
self.addEventListener('activate', e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('yhwh-weather-') && k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch', e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=='GET'||!url.href.startsWith(self.registration.scope))return;
  e.respondWith(caches.open(cacheName).then(async c=>(await c.match(e.request))||fetch(e.request)));
});
