'use strict';
importScripts('/abc-house/catalog.js');
const {base,home,bts,latest,sha}=ABCBundle;
const id=new URL(self.location.href).searchParams.get('set');
const prefix=bts?'bts-house-offline-':'abc-house-offline-';
// Change this revision when changing the launcher itself. Each COO asset
// update already changes the snapshot id independently of the shell.
const cacheName=prefix+(bts?'6-':'4-')+id;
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
    delete legacy['fonts/Ancestral-World.woff'];
    delete legacy['fonts/Ancestral-Proto.woff'];
    if(await sha(new TextEncoder().encode(JSON.stringify(legacy)))!==id)
      throw Error('Newer publication in progress');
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
// A waiting update never replaces code while a child has the game open.
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  await clients.claim();
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin)return;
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
