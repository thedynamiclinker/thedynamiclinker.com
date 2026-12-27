var cacheName = 'tabulate-1.7.1-v1';
importScripts('./banks.js');
var assets = ['./banks.js','./sampler.js','./instruments.js','./phrase.js','./','./index.html','./originals.js','./selection.js','./selection.css','./terms.js','./demo-audio.js','./repair.js','./browser-audio.js','./smart.js','./quickfix.js','./sound.js','./drumfix.js','./studio.js','./follow.js','./follow.css','./studio.css','./tour.js','./guide.js','./guide.css','./history.js','./history.css','./ensemble.js','./performance.js','./performance.css','./app.js','./duet.js','./parts.js','./parts.css','./coach.css','./cuts.js','./mix.js','./timeline.js','./timeline.css','./project.js','./project.css','./account.js','./tab.js','./music.js','./score.js','./pitch.js','./tab.css','./apple-touch-icon.png','./pick.svg','./icon.png','./app.webmanifest'];
Object.keys(SampleBanks).forEach(function(name){assets.push('./samples/'+SampleBanks[name].file+'.js');});
self.addEventListener('install',function(event){
  event.waitUntil(caches.open(cacheName).then(function(cache){return cache.addAll(assets.map(function(url){return new Request(url,{cache:'reload'});}))}).then(function(){return self.skipWaiting()}));
});
self.addEventListener('activate',function(event){
  event.waitUntil(caches.keys().then(function(names){
    return Promise.all(names.filter(function(n){return /^tabulate-/.test(n) && n!==cacheName}).map(function(n){return caches.delete(n)}));
  }).then(function(){return self.clients.claim()}));
});
self.addEventListener('fetch',function(event){
  var req=event.request;
  if (req.method!=='GET' || req.url.indexOf(self.registration.scope)!==0) return;
  event.respondWith(caches.open(cacheName).then(function(c){
    return c.match(req,{ignoreSearch:true}).then(function(hit){return hit || fetch(req)});
  }));
});
