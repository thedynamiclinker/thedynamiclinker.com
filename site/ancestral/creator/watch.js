'use strict';
const player=document.querySelector('video');
const options=[...document.querySelectorAll('nav a')];
function select(autoplay=false){
  const current=new URLSearchParams(location.search).get('film');
  const pick=options.find(a=>new URL(a.href).searchParams.get('film')===current)||
    options.find(a=>a.dataset.film==='Chandelier-Yahweh-V3')||options[0];
  const archive=pick.closest("details");
  if(archive)archive.open=true;
  const version=Number(/-V(\d+)$/.exec(pick.dataset.film)?.[1]||1);
  const title=pick.parentNode.getAttribute('aria-label')+' · V'+version;
  const revision=pick.dataset.revision||version+3;
  const path='../tubes/v'+revision+'/'+pick.dataset.film+'.mp4';
  for(const a of options){
    if(a===pick)a.setAttribute('aria-current','true');
    else a.removeAttribute('aria-current');
  }
  document.title=title+' · Creator';
  document.querySelector('h1').textContent=title;
  document.querySelector('#save').href=path+'?download=1';
  player.poster=pick.querySelector('img').src;
  if(player.getAttribute('src')!==path)player.src=path;
  if(autoplay){
    player.scrollIntoView({block:'nearest'});
    player.play().catch(()=>{});
  }
}
for(const a of options)a.addEventListener('click',event=>{
  if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  if(location.href!==a.href)history.pushState(null,'',a.href);
  select(true);
});
addEventListener('popstate',()=>select());
select();
