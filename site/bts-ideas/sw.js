const prefix='bts-ideas-v1-',cacheName=prefix+'361bc79fa216cb';
const paths=['./','./index.html','./app.css','./app.js','./manifest.webmanifest','./icon.svg','./icon-180.png','./icon-192.png','./icon-512.png'];
const local=new Set(paths.map(x=>new URL(x,self.registration.scope).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 await cache.addAll(paths.map(p=>new Request(p,{cache:'reload'})));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==cacheName).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);url.search='';url.hash='';
 if(event.request.method==='GET'&&local.has(url.href))
   event.respondWith(caches.open(cacheName).then(async c=>(await c.match(url.href))||fetch(event.request)));
});
