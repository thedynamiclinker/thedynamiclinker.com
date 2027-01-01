// Change the release tag for each shared app release. Cache only this app's public assets.
const prefix='go-stroke-yourself-v', name=prefix+'1.2.1';
const files=['./','index.html','app.js','account.js','account.css','data.js','style.css','manifest.webmanifest','atkinson.woff2','bold.woff2','anton.woff2','carlin.jpg','icon-180.png','icon-192.png','icon-512.png','icon-1024.png'];
if(['stroke.thedynamiclinker.com','gostrokeyourself.com'].includes(new URL(self.registration.scope).hostname))files.push('strength.js');
const allowed=new Set(files.map(path=>new URL(path,self.registration.scope).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(name);
  await cache.addAll([...allowed].filter(url=>!url.endsWith('index.html')).map(url=>new Request(url,{cache:'reload'})));
  // Retire the first release as soon as the replacement is fully cached.
  if(await caches.has(prefix+'1.0.0')) await self.skipWaiting();
})()));
self.addEventListener('message',event=>{if(event.data==='activate')event.waitUntil(self.skipWaiting())});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(key=>key.startsWith(prefix)&&key!==name).map(key=>caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  url.search='';url.hash='';
  if(!allowed.has(url.href))return;
  if(url.pathname.endsWith('/index.html'))url.pathname=url.pathname.slice(0,-10);
  event.respondWith(caches.open(name).then(async cache=>(await cache.match(url.href))||fetch(event.request)));
});
