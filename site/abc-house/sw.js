'use strict';
importScripts('/abc-house/catalog.js');
const {base,home,bts,latest,sha}=ABCBundle;
const id=new URL(self.location.href).searchParams.get('set');
const prefix=bts?'bts-house-offline-':'abc-house-offline-';
// Change this revision when changing the launcher itself. Each COO asset
// update already changes the snapshot id independently of the shell.
const cacheName=prefix+(bts?'7-':'8-')+id;
const shared=['/abc-house/shell.css','/abc-house/catalog.js','/abc-house/start.js'];
const shell=shared.concat(['','manifest.webmanifest','icon.svg','icon-180.png',
                            'icon-192.png','icon-512.png'].map(file=>home+file));
async function install(){
  const snapshot=await latest();
  if(snapshot.id!==id){
    // A launcher already installed before the writing decks sees the two
    // new abc-* files but omits their fonts from its snapshot hash. Accept
    // only that precise older view. Still cache and verify all four files.
    const legacy={...snapshot.files};
    const matches=async()=>await sha(new TextEncoder().encode(JSON.stringify(legacy)))===id;
    // Before revision 7 the launcher only included ABC files and fonts.
    delete legacy['lutube/parent-voices.js'];
    if(!await matches()){
      delete legacy['fonts/Ancestral-World.woff'];
      delete legacy['fonts/Ancestral-Proto.woff'];
      if(!await matches())throw Error('Newer publication in progress');
    }
  }
  const cache=await caches.open(cacheName);
  const todo=Object.keys(snapshot.files);
  const count=todo.length;
  await Promise.all(shell.map(async file=>{
    const r=await fetch(file,{cache:'reload',redirect:'error'});
    if(!r.ok)throw Error('Launcher incomplete');
    await cache.put(file,r);
  }));
  let completed=0;
  async function download(){
    while(todo.length){
      const name=todo.pop(),path=base+name;
      const response=await fetch(path,{cache:'reload',redirect:'error'});
      if(!response.ok||await sha(await response.clone().arrayBuffer())!==snapshot.files[name])
        throw Error('Incomplete release at '+name);
      await cache.put(path,response);
      if(++completed%5===0){
        const pages=await clients.matchAll({includeUncontrolled:true,type:'window'});
        for(const page of pages)if(page.url.startsWith(self.registration.scope))
          page.postMessage({kind:'abc-install',done:completed,count});
      }
    }
  }
  await Promise.all(Array.from({length:8},download));
  await cache.put(home+'snapshot.json',new Response(JSON.stringify(snapshot),{headers:{'Content-Type':'application/json'}}));
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
  // A browser can re-run installation after a worker script edit. Never
  // overwrite or delete a sealed snapshot already used by an open window.
  if(await caches.match(home+'snapshot.json',{cacheName}))return;
  try{await install();}
  catch(error){await caches.delete(cacheName);throw error;}
})()));
// Only the landing screen can request early activation, and only if this
// window is the only ABC House client. Otherwise wait for all games to close.
if(!bts)self.addEventListener('message',e=>{
  const scope=self.registration.scope;
  if(e.data?.kind!=='abc-apply'||!e.source?.url?.startsWith(scope)||!e.ports[0])return;
  e.waitUntil((async()=>{
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    if(windows.some(w=>w.url.startsWith(scope)&&w.id!==e.source.id)){
      e.ports[0].postMessage('busy');return;
    }
    await self.skipWaiting();
    e.ports[0].postMessage('applying');
  })());
});
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  await clients.claim();
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin)return;
  const track = /^\/bts-house\/score\/v1\/([0-5])\.mp3$/.exec(url.pathname);
  if (bts && track) return event.respondWith(btsAudio(event.request, track[1]));
  let path=url.pathname;
  if(path===home+'index.html')path=home;
  if(!path.startsWith(base)&&!path.startsWith(home)&&!shared.includes(path))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const hit=await cache.match(path);
    if(hit)return hit;
    // Never fill holes in a pinned snapshot with newer files.
    if(path.startsWith(base)&&path!==base+'coo-release.json')return Response.error();
    return fetch(req);
  })());
});

// Cache complete recordings on demand, independently of the installed game.
// WebKit probes with short byte ranges even when the network is offline.
const btsHashes = [
  '38lhGNldUJhuw5yFzJ6lUow50YzPBZgy2+HAzQH3cl0=',
  'MDBk3kV7OMYuG7AJ22lD1+lLSHiKajcvS2hhT7pUTcI=',
  '2vh/XhS9OQ3KwMV7of0oIBpD16DxAkBaK1Ko869uyQc=',
  'ACDbfMFwF48ofJdVBoiT6i/v1KcwApv3Wv2ZgxCdH48=',
  '4QQxRPZPQi3e4oxsLdQiblXhsqfzkamxBbTp7OUyDoM=',
  'raV+26BPa+4YYX07zFxqcdXsekqkt6e+hAkpRAONymY='
];
const btsPending = new Map();
async function btsFile(url, i) {
  const cache = await caches.open('bts-house-score-v1').catch(() => null);
  const hit = await cache?.match(url);
  if (hit) return hit.blob();
  const res = await fetch(url, {integrity:'sha256-' + btsHashes[i], credentials:'omit', redirect:'error'});
  if (res.status !== 200) throw Error('Recording unavailable');
  const blob = await res.blob();
  if (cache) await cache.put(url, new Response(blob)).catch(() => {});
  return blob;
}
async function btsAudio(req, i) {
  const url = new URL(req.url);
  url.search = '';
  if (!btsPending.has(i))
    btsPending.set(i, btsFile(url.href, i).finally(() => btsPending.delete(i)));
  const file = await btsPending.get(i);
  const headers = {'Content-Type':'audio/mpeg', 'Accept-Ranges':'bytes', 'Content-Length':String(file.size)};
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('Range') || '');
  if (!r || (!r[1] && !r[2])) return new Response(file, {headers});
  const start = r[1] ? +r[1] : Math.max(0, file.size - Number(r[2]));
  const end = r[1] && r[2] ? Math.min(Number(r[2]), file.size - 1) : file.size - 1;
  if (start > end) return new Response(null, {status:416, headers:{'Content-Range':'bytes */' + file.size}});
  headers['Content-Length'] = String(end - start + 1);
  headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + file.size;
  return new Response(file.slice(start, end + 1), {status:206, headers});
}
