'use strict';
function setupGuide(root,options={}){
 const $=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)];
 const picks=all('.pick'),filters=all('[data-filter]'),toggle=$('#toggle'),q=$('#q');
 const key='bts-ideas.saved.v1.'+(options.playerKey||'local');
 let saved=new Set(),active='All',last=null;
 try{saved=new Set(JSON.parse(localStorage.getItem(key)||'[]'))}catch{}
 const corpus=picks.map(p=>p.textContent.toLowerCase());
 function count(){
   const n=picks.filter(p=>!p.hidden);
   $('#count').textContent=n.length+(n.length===1?' IDEA':' IDEAS');
   toggle.hidden=!n.length;
   toggle.textContent=n.every(p=>p.open)?'Close all':'Open all';
   $('#empty').hidden=!!n.length;
   $('#empty').textContent=active==='Saved'&&!saved.size?'Open an idea and tap ☆ Save idea to put it here.':'Nothing matched. Try a different search or category.';
   $('#short').textContent=(saved.size?'★ Saved · '+saved.size:'☆ Saved');
 }
 function filter(f){
   active=f;
   filters.forEach(b=>b.setAttribute('aria-pressed',b.dataset.filter===f));
   const words=q.value.toLowerCase().split(/\s+/).filter(Boolean);
   picks.forEach((p,i)=>{
     const matches=f==='All'||p.dataset.cat===f||(f==='Low effort'&&p.dataset.cost==='Low')||(f==='Saved'&&saved.has(String(i+1)));
     p.hidden=!matches||!words.every(w=>corpus[i].includes(w));
   });
   count();
 }
 for(const b of all('[data-save]')){
   const id=b.dataset.save;
   function paint(){b.setAttribute('aria-pressed',saved.has(id));b.textContent=saved.has(id)?'★ Saved':'☆ Save idea'}
   b.onclick=()=>{
     if(saved.has(id))saved.delete(id);else saved.add(id);
     paint();filter(active);
     try{localStorage.setItem(key,JSON.stringify([...saved]))}catch{b.textContent='Only saved for this visit'}
   };paint();
 }
 q.oninput=()=>filter(active);
 filters.forEach(b=>b.onclick=()=>filter(b.dataset.filter));
 picks.forEach(p=>p.ontoggle=()=>{if(p.open)last=p;count()});
 toggle.onclick=()=>{const open=toggle.textContent==='Open all';picks.filter(p=>!p.hidden).forEach(p=>p.open=open);count()};
 function browse(f){q.value='';filter(f);$('#index').scrollIntoView({block:'start'})}
 $('#browse').onclick=()=>browse('All');$('#short').onclick=()=>browse('Saved');
 function jump(id){
   const p=picks.find(p=>p.id===id.slice(1));if(!p)return;
   if(p.hidden){q.value='';filter('All')}
   p.open=true;last=p;p.scrollIntoView({block:'start'});
 }
 for(const a of all('a')){
   const url=a.getAttribute('href');
   if(url.startsWith('#'))a.onclick=ev=>{ev.preventDefault();if(url==='#top')$('#top').scrollIntoView();else jump(url)};
   else if(options.openURL)a.onclick=ev=>{ev.preventDefault();options.openURL(url)};
 }
 if(!options.openURL&&location.hash)jump(location.hash);
 const svg=$('.puzzle svg'),corners=all('.sq');let done=new Set(),drag=false;
function redraw(){
 const r=corners.map((c,i)=>done.has(i)?18:0),[a,b,c,d]=r
 $('#shape').setAttribute('d',done.size===4?'M176 77 A32 20 0 1 1 175.99 77 Z':'M'+(144+a)+' 78 H'+(209-b)+' Q209 78 209 '+(78+b)+' V'+(115-c)+' Q209 115 '+(209-c)+' 115 H'+(144+d)+' Q144 115 144 '+(115-d)+' V'+(78+a)+' Q144 78 '+(144+a)+' 78 Z')
 corners.forEach((s,i)=>{s.classList.toggle('hit',done.has(i));s.setAttribute('aria-pressed',done.has(i));s.classList.toggle('finished',done.size===4)})
 $('#answer').textContent=done.size===4?'사랑  ·  love':'사람  ·  person'
 $('#guide').textContent=done.size===4?'You rounded ㅁ into ㅇ. That’s RM’s wordplay.':done.size?'Corners left to round · '+(4-done.size):'Tap or rub the four green corners of ㅁ.'
}
function hit(i){done.add(i);redraw()}
corners.forEach((s,i)=>{s.onclick=()=>hit(i);s.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();hit(i)}}})
function touch(e){let p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());corners.forEach((n,i)=>{let k=n.firstChild;if(Math.hypot(p.x-k.cx.baseVal.value,p.y-k.cy.baseVal.value)<18)hit(i)})}
svg.onpointerdown=e=>{drag=true;svg.setPointerCapture(e.pointerId);touch(e)};svg.onpointermove=e=>{if(drag)touch(e)};svg.onpointerup=svg.onpointercancel=()=>drag=false;
$('#reset').onclick=()=>{done.clear();redraw()};

 count();
 function back(){
   if($('#installPanel')&&!$('#installPanel').hidden){$('#dismiss').click();return true}
   const open=picks.filter(p=>p.open&&!p.hidden);
   if(open.length){
     const p=open.includes(last)?last:open[0];open.forEach(p=>p.open=false);p.scrollIntoView({block:'nearest'});return true;
   }
   if(q.value||active!=='All'){browse('All');return true}
   const section=$('.section[open]');if(section){section.open=false;section.scrollIntoView({block:'nearest'});return true}
   return false;
 }
 return {back,destroy:()=>{if(root.host)root.replaceChildren()}};
}
const guide=setupGuide(document);
window.btsIdeasBack=guide.back;
if(location.protocol==='https:'&&!new URLSearchParams(location.search).has('native')){
  const panel=document.querySelector('#installPanel'),open=document.querySelector('#install'),add=document.querySelector('#pwa');
  function panelOpen(on){open.setAttribute('aria-expanded',on);panel.hidden=!on}
  open.hidden=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  open.onclick=()=>panelOpen(panel.hidden);document.querySelector('#dismiss').onclick=()=>panelOpen(false);
  if(/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1){
    document.querySelector('#android').hidden=true;
  }
  window.addEventListener('beforeinstallprompt',e=>{
    e.preventDefault();add.hidden=false;
    add.onclick=async()=>{add.hidden=true;await e.prompt()};
  });
  window.addEventListener('appinstalled',()=>{open.hidden=true;panelOpen(false)});
  if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
