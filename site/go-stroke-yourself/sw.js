// Change the release tag for each shared app release. Cache only this app's public assets.
const prefix='go-stroke-yourself-v', name=prefix+'1.3.7';
const files=['./','index.html','app.js','account.js','account.css','data.js','style.css','manifest.webmanifest','atkinson.woff2','bold.woff2','anton.woff2','carlin.jpg','icon-180.png','icon-192.png','icon-512.png','icon-1024.png'];
if(['stroke.thedynamiclinker.com','gostrokeyourself.com'].includes(new URL(self.registration.scope).hostname))files.push('strength.js');
// Keep full recordings in Cache Storage. A player may ask for only a few bytes.
const recordings=[];
for(const part of ['home','revue','strokeaholics','stage','shirt','off','on','cane',
      'menu','links','theology1','theology2','ward','telephone','help','talk1','talk2','talk3','circle','book',...Array.from({length:30},(_,i)=>'j'+i)]){
  recordings.push('him-'+part+'.mp3');
}
const allowed=new Set([...files,...recordings].map(path=>new URL(path,self.registration.scope).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(name);
  await cache.addAll(files.filter(url=>!url.endsWith('index.html')).map(url=>new Request(new URL(url,self.registration.scope),{cache:'reload'})));
  // A missing recording must never prevent the reader itself from updating.
  // Fetch a few at a time and keep the device voice available for cache misses.
  for(let i=0;i<recordings.length;i+=6){
    await Promise.allSettled(recordings.slice(i,i+6).map(path=>
      cache.add(new Request(new URL(path,self.registration.scope),{cache:'reload'}))));
  }
  // Retire the first release as soon as the replacement is fully cached.
  if(await caches.has(prefix+'1.0.0')) await self.skipWaiting();
})()));
self.addEventListener('message',event=>{if(event.data==='activate')event.waitUntil(self.skipWaiting())});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(key=>key.startsWith(prefix)&&key!==name).map(key=>caches.delete(key)));
  await self.clients.claim();
})()));
async function cachedResponse(request,url){
  const cache=await caches.open(name);
  const response=await cache.match(url.href);
  if(!response)return fetch(request);
  const range=request.headers.get('Range');
  if(!range||!url.pathname.endsWith('.mp3'))return response;
  const parts=/^bytes=(\d*)-(\d*)$/i.exec(range);
  if(!parts||(!parts[1]&&!parts[2]))return response;
  const buffer=await response.arrayBuffer(),size=buffer.byteLength;
  const from=parts[1]?Number(parts[1]):Math.max(0,size-Number(parts[2]));
  const to=parts[1]&&parts[2]?Math.min(Number(parts[2]),size-1):size-1;
  if(from>to)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  return new Response(buffer.slice(from,to+1),{status:206,headers:{
    'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':String(to-from+1),
    'Content-Range':'bytes '+from+'-'+to+'/'+size
  }});
}
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  url.search='';url.hash='';
  if(!allowed.has(url.href))return;
  if(url.pathname.endsWith('/index.html'))url.pathname=url.pathname.slice(0,-10);
  event.respondWith(cachedResponse(event.request,url));
});
