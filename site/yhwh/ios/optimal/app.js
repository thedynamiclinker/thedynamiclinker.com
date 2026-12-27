'use strict';
(()=>{
const $=id=>document.getElementById(id),body=$('body'),panel=$('panel'),mask=$('mask'),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
 fmt=n=>n===Infinity?'Unbound':n.toLocaleString('en-US'),round=n=>Math.round(n*100)/100,
 sw=c=>'<i class="chip" style="background:'+c+'"></i>',mod=Fabric.mod,clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const icons={undo:'M9 5 3 11l6 6 M4 11h10q7 0 7 9',redo:'M15 5l6 6-6 6 M20 11H10q-7 0-7 9',save:'M4 3h13l4 4v14H3V3h1M8 3v6h8V3M7 21v-8h10v8',
 more:'M5 11v2M12 11v2M19 11v2',x:'M5 5l14 14M5 19 19 5',out:'M4 12h16',in:'M4 12h16M12 4v16',
 tile:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 Design:'M3 5h18v14H3zM3 16l6-6 4 4 3-3 5 5M16 8h.1',Draw:'m4 15-1 6 6-1L21 8l-5-5z M12 7l5 5',
 Weave:'M5 2v8m0 4v8M12 2v3m0 4v6m0 4v3M19 2v8m0 4v8M2 5h7m6 0h7M2 12h1m4 0h10m4 0h1M2 19h7m6 0h7',
 Inspect:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6M7 10h6M10 7v6',
 Export:'M3 14v6h18v-6M12 3v13m-6-6 6 6 6-6',open:'M2 18V4h7l3 3h8v3M2 20l3-9h17l-3 9z',
 pan:'M3 12h18M12 3v18M6 9l-3 3 3 3M18 9l3 3-3 3M9 6l3-3 3 3M9 18l3 3 3-3',
 share:'M12 15V2m-5 5 5-5 5 5M5 10H3v11h18V10h-2'};
const icon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(k==='more'?3.6:1.8)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[k]+'"/></svg>';
document.querySelectorAll('button.icon').forEach(b=>{b.innerHTML=icon(b.id);b.setAttribute('aria-label',b.title)});
const tabs=['Design','Draw','Weave','Inspect','Export'];
const btn=(key,label,cls='')=>'<button class="'+cls+'" data-act="'+key+'">'+label+'</button>',num=(key,label,v,step='any')=>'<label>'+label+'<input type="number" inputmode="'+(step===1?'numeric':'decimal')+'" step="'+step+'" id="'+key+'" value="'+v+'"></label>',
field=(key,label,v='')=>'<label>'+label+'<input id="'+key+'" maxlength="512" value="'+esc(v)+'"></label>',
sel=(key,label,list,val)=>'<label>'+label+'<select id="'+key+'">'+list.map(([x,l])=>'<option value="'+x+'" '+(String(x)===String(val)?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>',
slider=(id,label,min,max,v)=>'<label>'+label+' <output id="o'+id+'">'+v+'</output><input type="range" min="'+min+'" max="'+max+'" value="'+v+'" id="'+id+'"></label>',
row=(a,b)=>'<div class="row">'+a+b+'</div>',spread=(...a)=>'<div class="spread">'+a.join('')+'</div>',grid=(...a)=>'<div class="grid">'+a.join('')+'</div>',
hint=s=>'<p>'+s+'</p>',title=s=>'<h2>'+s+'</h2>',kicker=s=>'<div class="kicker">'+s+'</div>',block=s=>'<section class="block">'+s+'</section>',
line=(t,n,b)=>'<div class="line"><div class="desc">'+esc(t)+hint(esc(n))+'</div>'+b+'</div>';
const nav=document.querySelector('nav');nav.innerHTML=tabs.map(t=>btn(t,icon(t)+t)).join('');
let p,plan,tab='Design',mode='art',back=false,tool='Pen',ink=2,size=13,manual=false,undo=[],redo=[],stroke,saveTimer,msgTimer,draftDirty=false,sheetExit=null;
const main=document.querySelector('main');
const workspace=[document.querySelector('header'),main,nav];
let sheetTrigger=null;
const surface=new Fabric.Surface($('view'),pointer);
// Keep extensions separate from the saved textile. Route their design edits
// through the same validation, history and autosave as the hand controls.
const extensions=LoomAgent.install({
  current:()=>({p,plan}),
  edit:(patch,view)=>{
   apply({...p,...patch});
   if(view){back=false;manual=false;if(tab==='Draw')changeTab('Weave',view);else{mode=view;updateMode()}}
  },
  act, changeTab, message, review:sample=>walkthrough(null,false,false,sample)
});
function message(s){$('toast').textContent=String(s);$('toast').hidden=false;clearTimeout(msgTimer);msgTimer=setTimeout(()=>$('toast').hidden=true,3700)}
function fail(e){console.error(e);message(e.message||String(e))}
window.addEventListener('error',e=>message(e.message||'Could not complete that action.'));
window.addEventListener('unhandledrejection',e=>fail(e.reason));
async function busy(s,fn){
 if(!$('busy').hidden)return;
 $('busy').hidden=false;$('busy').firstElementChild.textContent=s;
 try{await new Promise(r=>setTimeout(r,36));return await fn()}catch(e){fail(e)}finally{$('busy').hidden=true}
}
function hide(){
 if(sheetExit)sheetExit();sheetExit=null;
 if(mask.hidden)return;
 mask.hidden=true;body.replaceChildren();$('actions').replaceChildren();
 workspace.forEach(el=>el.inert=false);
 if(sheetTrigger?.isConnected)sheetTrigger.focus({preventScroll:true});
 sheetTrigger=null;
}
function modal(label,html,apply,ok='Apply',cancel='Cancel'){
 const trigger=mask.hidden?document.activeElement:sheetTrigger;
 hide();sheetTrigger=trigger;$('sheettitle').textContent=label;body.innerHTML=html;
 if(apply){
   $('actions').innerHTML=btn('close',cancel)+'<button class="primary" id="accept">'+ok+'</button>';
   $('accept').onclick=async()=>{try{if(await apply()!==false)hide()}catch(e){fail(e)}};
 }
 mask.hidden=false;body.scrollTop=0;$('x').focus({preventScroll:true});
 workspace.forEach(el=>el.inert=true);
}
$('x').onclick=hide;mask.addEventListener('click',e=>{if(e.target===mask)hide()});
mask.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();hide()}});
function confirmDo(label,note,fn){
 modal(label,hint(esc(note)),()=>{hide();fn();return false},'Continue');
}
function onHistory(){
 $('undo').disabled=!undo.length;$('redo').disabled=!redo.length;
 $('doc').textContent=p.name;$('brand').setAttribute('aria-label','Optimal · '+p.name+' · Open projects and help');
}
function trim(stack){
 let n=0,last=p.art.a;
 for(let i=stack.length-1;i>=0;i--){
  const a=stack[i].art.a;if(a!==last)n+=a.length;last=a;
  if(n>36000000||i<stack.length-25){stack.splice(0,i+1);break}
 }
}
function flush(){if(!draftDirty||!p)return;clearTimeout(saveTimer);try{IO.setDraft(p);draftDirty=false}catch(e){fail(e)}}
function saveSoon(){draftDirty=true;clearTimeout(saveTimer);saveTimer=setTimeout(flush,1250)}
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
function apply(q,record=true,scroll=false,autosave=true){
 const result=Project.compile(q);
 if(p&&record){undo.push(p);redo=[]}
 p=q;plan=result;trim(undo);trim(redo);ink=Math.min(ink,p.art.palette.length-1);
 onHistory();refresh(scroll);if(autosave)saveSoon();
}
function history(backward){
 const from=backward?undo:redo,to=backward?redo:undo;if(!from.length)return;
 const q=from.pop();to.push(p);apply(q,false)
}
$('undo').onclick=()=>history(true);$('redo').onclick=()=>history(false);
function loadProject(q,autosave=true){
 Project.validate(q);hide();tab='Design';mode='art';back=manual=false;surface.home();surface.at={x:.2886,y:.3514};surface.showGrid=false;
 ink=q.art.palette.length-1;apply(q,!!p,true,autosave)
}
function focus(x,y,zoom=0){
 surface.at={x:mod(x,1),y:mod(y,1)};
 if(zoom)surface.magnify(zoom,true);surface.request();readout();
}
function pixel(pt,a){return {x:Math.floor(mod(pt.x,1)*a.w),y:Math.floor(mod(pt.y,1)*a.h)}}
function readout(){
 const {nx,ny}=p;
 let x=Math.floor(surface.at.x*nx),y=Math.floor(surface.at.y*ny),i=y*nx+x;
 if($('read')){
   $('read').innerHTML='<div class="stats">End '+fmt(x+1)+'<br>Pick '+fmt(ny-y)+'</div><b>'+((plan.up[i]!==+back)?'Warp':'Weft')+' on top</b>'+hint('Region '+(plan.zone[i]+1)+' · '+esc(p.bindings[plan.zone[i]].name));
   const lens=$('lens');Fabric.threads(lens,p,plan,back,mode==='lift',(back?nx-1-x:x)-8,y-4,17,9);
   const g=lens.getContext('2d'),a=lens.width/17,b=lens.height/9;
   g.strokeStyle='#081a24';g.lineWidth=5;g.strokeRect(8*a,4*b,a,b);g.strokeStyle='#7af4cc';g.lineWidth=3;g.strokeRect(8*a,4*b,a,b)
 }
 const artwork=mode==='art';
 $('count-kind').textContent=artwork?'Image size':(back?'Back':'Front')+' · Weave grid';
 $('count-size').textContent=artwork?p.art.w+' × '+p.art.h+' px':nx+' ends × '+ny+' picks';
 $('counter').setAttribute('aria-label',$('count-kind').textContent+', '+$('count-size').textContent+'. Explain these numbers');
 $('floating').textContent=manual?'Tap to flip a crossing':tab==='Draw'&&tool!=='Move'?tool+' · '+(tool==='Pen'||tool==='Line'?size+' px':'region '+(ink+1)):surface.showGrid?'Repeat boundaries':'';
}
function updateMode(){
 if(mode==='art')back=false;
 surface.pan=!(tab==='Draw'&&tool!=='Move');surface.cross=tab==='Inspect'&&!manual;
 surface.set(p,plan,mode,back);
 document.querySelectorAll('[data-mode]').forEach(b=>{
   const active=b.dataset.mode===mode;
   b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active));
 });
 LoomControls.clear();$('backface').textContent=back?'See front':'See back';$('backface').classList.toggle('on',back);
 $('backface').title=back?'Show the front of the cloth':'Show the back of the cloth';
 $('tile').classList.toggle('on',!!surface.showGrid);readout();LoomControls.render()
}
function changeTab(t,m,side=back){
 tab=t;manual=false;
 back=side;
 mode=m||(t==='Draw'||t==='Design'?'art':t==='Inspect'?'cloth':t==='Export'?'art':'cloth');
 if(t!=='Inspect'&&t!=='Draw')surface.home();
 if(t==='Draw')tool='Pen';
 refresh(true);
}
function refresh(reset=false){
 const browse=tab!=='Draw'&&tab!=='Inspect';
 const scroll=(main.classList.contains('browse')?main:panel).scrollTop;
 const optionsOpen=!reset&&$('design-options')?.open;
 main.classList.toggle('browse',browse);
 surface.setInteractive(!browse);
 $('view').setAttribute('aria-label',browse?'Pattern preview':tab==='Draw'?'Pattern drawing area':'Pattern inspector');
 nav.querySelectorAll('button').forEach(b=>{
   const active=b.dataset.act===tab;
   b.classList.toggle('on',active);
   if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 });
 panel.innerHTML=({Design:designPanel,Draw:drawPanel,Weave:weavePanel,Inspect:inspectPanel,Export:exportPanel})[tab]();
 updateMode();extensions.mount(panel,tab);
 if(optionsOpen&&$('design-options'))$('design-options').open=true;
 (browse?main:panel).scrollTop=reset?0:scroll
}
$('modes').onclick=e=>{
 const m=e.target.closest('button')?.dataset.mode;if(!m||!p)return;
 if(m==='lift'&&mode!==m)surface.magnify(Math.max(16,surface.zoom),true);
 if(m==='art'&&mode==='lift')surface.home();
 if(m!=='lift')manual=false;
 if(tab==='Draw'&&m!=='art')changeTab('Inspect',m);
 else{mode=m;refresh()}
};
$('backface').onclick=()=>{if(mode==='art'){mode='cloth';if(tab==='Draw')tab='Inspect'}back=!back;refresh()};
$('counter').onclick=()=>{if(p)explainSize()};
$('explore').onclick=()=>{changeTab('Inspect',mode,back);nav.querySelector('[aria-current]').focus({preventScroll:true})};
$('fit').onclick=()=>{surface.showGrid=false;surface.home();updateMode()};
$('out').onclick=()=>surface.magnify(surface.zoom/2);
$('in').onclick=()=>surface.magnify(surface.zoom*2);
$('tile').onclick=()=>{surface.showGrid=!surface.showGrid;surface.home(surface.showGrid?.5:1);updateMode()};
let guideBack=null;
function walkthrough(file=null,camera=false,directory=false,sample=null){
 return busy(file?'Opening your picture…':'Opening the wrap guide…',()=>Guide.start({
   project:p,modal,hide,busy,fail,message,loadProject,btn,esc,
   onExit:fn=>{sheetExit=fn},setBack:fn=>{guideBack=fn}
 },file,camera,directory,sample))
}
for(const id of ['camera','pick'])$(id).onchange=e=>{
 const f=e.target.files[0];e.target.value='';if(f)walkthrough(f,id==='camera')
};
window.addEventListener('loom-image',e=>{
 const receive=()=>$('busy').hidden?walkthrough(e.detail):setTimeout(receive,150);
 receive()
});
window.loomBack=()=>{if(guideBack)return guideBack();if(!mask.hidden){hide();return true}if(tab!=='Design'){changeTab('Design');return true}flush();return false};
window.addEventListener('loom-export',e=>{if(e.detail.status==='saved')message('Saved '+e.detail.name);if(e.detail.status==='error')message('Export failed. Try another folder.')});
function designPanel(){
 return row('<h1>'+esc(p.name)+'</h1>',btn('details','Project details','link'))+
  hint(esc(p.product)+' · '+p.width+' × '+p.length+' cm finished')+
  btn('hello','<span><b>Make a wrap, step by step</b><small>Use this pattern or your own picture, then make a sample for a mill.</small></span><span aria-hidden="true">→</span>','hello')+
  spread(btn('open',icon('open')+' Open image'),btn('layout',icon('tile')+' Arrange repeat'))+
  btn('help','Find a tool','tool-help link')+
  '<details id="design-options"><summary>Samples and settings</summary>'+
  btn('poms','<img src="midnight-poms.png" width="44" height="44" alt=""> Midnight Poms','full')+
  spread(btn('ice','Ice Plum'),btn('angora','Angora Rabbit'))+
  spread(btn('study','Line study'),btn('new','Blank tile'))+
  block(row(title('Mill settings'),btn('spec','Set sizes','link'))+
    hint(esc(p.fiber)+' · '+p.gsm+' g/m² · '+round(p.nx*10/p.mmW)+' ends/cm · '+round(p.ny*10/p.mmH)+' picks/cm')+
    hint(p.art.palette.length+' color regions · '+round(p.mmW/10)+' × '+round(p.mmH/10)+' cm per tile'))+'</details>'
}
function swatches(){
 return '<div class="swatches">'+p.art.palette.map((c,i)=>btn('ink:'+i,'',i===ink?'chosen':'').replace('<button','<button title="Region '+(i+1)+'" aria-label="Region '+(i+1)+'" style="background:'+c+'"')).join('')+(p.art.palette.length<8?btn('add','+','link'):'')+'</div>'
}
function drawPanel(){
 return row(title('Edit artwork'),btn('palette','Edit region '+(ink+1),'link'))+swatches()+
 '<div class="tools">'+['Pen','Line','Fill','Pick','Move'].map(t=>btn('tool:'+t,t,t===tool?'on':'')).join('')+'</div>'+
 (['Pen','Line'].includes(tool)?slider('brush','Brush width · px',1,Math.max(80,Math.ceil(p.art.w/10)),size):hint(({Fill:'Tap to fill the connected region, across joins too.',Pick:'Tap a color to make it the active region.',Move:'Drag to pan. Pinch to zoom with any tool.'})[tool]))+
 spread(btn('layout','Layout'),btn('clean','Clean specks'),btn('flipart','Transform'))+
 hint('Strokes wrap across the edges. Swatch colors label regions. Set the yarn colors under Weave.')
}
function bindingList(){
 return p.art.palette.map((c,i)=>{
   const b=p.bindings[i];
   return '<div class="line">'+sw(c)+'<div class="desc">'+(i+1)+' · '+round(plan.counts[i]*100/plan.up.length)+'%</div>'+
   '<select aria-label="Region '+(i+1)+' binding" data-region="'+i+'">'+
    (!Engine.presets.some(q=>q.bits===b.bits)?'<option value="-1" selected>Custom</option>':'')+
    Engine.presets.map((q,j)=>'<option value="'+j+'" '+(q.bits===b.bits?'selected':'')+'>'+esc(q.name)+'</option>').join('')+
    '</select>'+btn('bind:'+i,'Edit')+'</div>';
 }).join('')
}
function checks(){
 const flags=[];
 if(!Number.isFinite(plan.worst.len))flags.push('At least one thread never binds. Correct the draft before sampling.');
 else if(plan.worst.len>p.maxFloat)flags.push('Longest float '+plan.worst.len+' exceeds your limit of '+p.maxFloat+'.');
 if(p.bindings.some((b,i)=>plan.counts[i]&&(p.nx%b.size||p.ny%b.size)))flags.push('A binding restarts out of phase at a repeat edge.');
 const dropped=p.art.palette.map((_,i)=>!plan.counts[i]&&p.art.a.includes(i)?i+1:null).filter(Boolean);
 if(dropped.length)flags.push('No crossings survived for region '+dropped.join(', ')+'. Enlarge details or increase density.');
 return flags
}
function quality(){
 let flags=checks();
 return '<div class="notice '+(flags.length?'warning':'')+'">'+(flags.length?flags.join('<br>'):'Longest float '+plan.worst.len+' · within your limit of '+p.maxFloat+' on both faces, including joins.')+'</div>'
}
function weavePanel(){
 return row(title('Assign weaves'),btn('spec','Change thread grid','link'))+
  hint('Choose how the two yarns cross in each color of your artwork. The percentage is the share of the grid covered by that color.')+bindingList()+
  row('<h3>Yarn colors</h3>',btn('yarn',sw(p.warp)+' Warp '+sw(p.weft)+' Weft','link'))+
  quality()+spread(btn('auto','Match bindings'),btn('Inspect','Inspect draft','primary'))+
  hint('Each region selects a binding. The cloth view simulates two yarns. Yarn count, luster and finishing affect the real sample.')
}
function inspectPanel(){
 let n=Object.keys(p.overrides).length;
 return row(title('Thread inspector'),btn('manual',manual?'Done editing':'Flip lifts',manual?'on':'link'))+
 '<div class="lens"><canvas id="lens" width="408" height="270"></canvas><div id="read"></div></div>'+
 hint(manual?'Tap a crossing to change which thread lies on top. Undo restores it.':'Tap the pattern to see which yarn is on top. An end is one lengthwise thread. A pick is one pass of the crosswise yarn.')+
 quality()+spread(btn('jump','Longest float'),btn('goto','Go to thread'))+
 '<details><summary>How long are the floats?</summary>'+
 hint('A float is the stretch of yarn between crossings where it changes sides. This check includes the join between tiles.')+
 '<table class="run-table"><caption>Longest runs in crossings · front lift plan</caption><thead><tr><th>Direction</th><th>White</th><th>Black</th></tr></thead><tbody>'+
 plan.runs.map((pair,i)=>'<tr><th scope="row">'+(i?'Lengthwise':'Across')+'</th><td>'+fmt(pair[0])+'</td><td>'+fmt(pair[1])+'</td></tr>').join('')+'</tbody></table>'+
 hint('Black puts the lengthwise yarn on top. White puts the crosswise yarn on top. '+fmt(plan.lifted)+' warp lifts · '+n+' hand edits.')+'</details>'+
 (n?btn('clearEdits','Clear manual lifts','full'):'')+btn('spec','Set repeat and float limit','full')
}
function exportPanel(){
 const rows=[...(AdaCad.supported(plan)?[['ada','AdaCAD project','Edit the full Jacquard lift plan in AdaCAD']]:[]),['optimal','Optimal project','Reopen all regions, weaves and manual edits'],['tif','Indexed TIFF','Full artwork with one index per region'],['zones','Thread TIFF','One region per thread crossing'],['bmp','Weave BMP','1 bit per crossing, black lifts warp'],['svg','SVG outlines','Vector regions for design editing'],['png','Artwork PNG','Flat repeat for approval'],['cloth','Cloth PNG','Front simulation at the target aspect ratio'],['yard','WOVNS Morris PNG','1 yard · artwork proof only, uploaded colors remap']];
 return row(title('Mill package'),btn('details','Edit brief','link'))+
 btn('hello','Wrap guide · Prepare a mill sample →','hello')+btn('factories','Find a mill','full')+
 hint('Single-layer Jacquard · '+esc(p.product)+' · '+p.width+' × '+p.length+' cm. Includes an English / 中文 sample brief, weave files and previews.')+
 quality()+spread(btn('download:zip','Save ZIP','primary'),btn('share:zip',icon('share')+' Share ZIP','deep'))+
 hint('For quotation and sample review. The mill must confirm yarns, harness, selvedges and controller format. No infant use until the finished product has been evaluated and tested.')+
 block(title('Individual exports')+rows.map(([key,t,s])=>line(t,s,btn('download:'+key,'Save')+btn('share:'+key,icon('share')).replace('<button','<button aria-label="Share '+esc(t)+'"'))).join(''))+
 hint('A very complex SVG may be omitted. The indexed TIFF preserves the full pattern. All exported files use the front face.')
}


function pointer(stage,pt){
 if(!p)return;
 if(stage==='tap'){
   focus(pt.x,pt.y);
   if(manual&&tab==='Inspect'&&mode==='lift'){
     const {x,y}=pixel(pt,{w:p.nx,h:p.ny}),k=y*p.nx+x,overrides={...p.overrides};
     if(k in overrides)delete overrides[k];else overrides[k]=1-plan.up[k];
     if(Object.keys(overrides).length>150000)return message('Manual edit limit reached.');
     apply({...p,overrides});return;
   }
   return
 }
 if(stage==='cancel'){stroke=null;surface.invalidate();surface.request();return}
 if(tab!=='Draw'||surface.pan)return;
 const {art}=p,{w,h}=art;
 if(stage==='start'){
   const {x,y}=pixel(pt,art),pos=y*w+x;
   if(tool==='Pick'){ink=art.a[pos];tool='Pen';refresh();return}
   if(tool==='Fill'){
     if(art.a[pos]===ink)return;
     const next={...art,a:art.a.slice()},a=next.a,z=a[pos];
     const q=new Uint32Array(a.length);let n=1;q[0]=pos;a[pos]=ink;
     function add(k){if(a[k]===z){q[n++]=k;a[k]=ink}}
     for(let j=0;j<n;j++){let k=q[j];add(k%w?k-1:k+w-1);add(k%w===w-1?k-w+1:k+1);add(k<w?k+a.length-w:k-w);add(k>=a.length-w?k+w-a.length:k+w)}
     stroke={fill:true,art:next};surface.img=Fabric.map(next);surface.request();return
   }
   if(!surface.img)surface.img=Fabric.map(art);
   stroke={art:{...art,a:art.a.slice()},prev:pt,start:pt};
 }
 if(!stroke)return;
 if(!stroke.fill){
   if(tool==='Line'&&stage==='move'){
     const g=surface.geo(),ctx=surface.c.getContext('2d'),cx=surface.c.width/g.w;
     surface.draw();ctx.save();ctx.strokeStyle=art.palette[ink];ctx.lineCap='round';ctx.lineWidth=Math.max(1,size*g.W*cx/w);ctx.beginPath();
     ctx.moveTo((stroke.start.x-g.x)*g.W*cx,(stroke.start.y-g.y)*g.H*cx);ctx.lineTo((pt.x-g.x)*g.W*cx,(pt.y-g.y)*g.H*cx);ctx.stroke();ctx.restore();return
   }
   const ctx=surface.img.getContext('2d'),r=Math.min(Math.floor(size/2),Math.floor(Math.min(w,h)/2)),a=stroke.art.a;
   ctx.fillStyle=art.palette[ink];
   const x0=Math.floor(stroke.prev.x*w),y0=Math.floor(stroke.prev.y*h),dx=Math.floor(pt.x*w)-x0,dy=Math.floor(pt.y*h)-y0;
   const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/Math.max(1,r*.4)));
   for(let j=0;j<=Math.min(steps,30000);j++){
     let x=Math.round(x0+dx*j/steps),y=Math.round(y0+dy*j/steps);
     for(let t=-r;t<=r;t++){
       const span=Math.floor(Math.sqrt(r*r-t*t)),u=mod(x-span,w),v=mod(y+t,h),len=Math.min(w,2*span+1),right=Math.min(w,u+len);
       a.fill(ink,v*w+u,v*w+right);ctx.fillRect(u,v,right-u,1);
       if(u+len>w){a.fill(ink,v*w,v*w+u+len-w);ctx.fillRect(0,v,u+len-w,1)}
     }
   }
   stroke.prev=pt;surface.request();
 }
 if(stage==='end'){let q=stroke.art;stroke=null;apply({...p,art:q})}
}

function details(){
 modal('Sample brief',grid(field('name','Design name',p.name),field('product','Product',p.product))+
   sel('preset','Apply product defaults',[['keep','Keep my measurements'],['wrap','Baby wrap'],['scarf','Scarf'],['fabric','Fabric sample'],['throw','Throw blanket']],'keep')+
   grid(num('width','Finished width · cm',p.width),num('length','Finished length · cm',p.length),num('gsm','Weight · g/m²',p.gsm),field('fiber','Fiber blend',p.fiber))+
   '<label>Sampling and finishing notes<textarea id="notes" rows="4" maxlength="65536">'+esc(p.notes)+'</textarea></label>'+
   hint('These are quotation targets. Set repeat dimensions and thread counts separately under Weave.'),()=>{
   const q={...p};for(let k of ['width','length','gsm'])q[k]=+$(k).value;
   for(let k of ['name','product','fiber','notes'])q[k]=$(k).value.trim();
   if(!q.name||!q.product||!q.fiber)throw Error('Enter a name, product and fiber.');
   apply(q)
 });
 $('preset').onchange=e=>{
   const b=({wrap:['Baby wrap',70,460,250],scarf:['Scarf',35,180,160],fabric:['Fabric sample',70,70,220],throw:['Throw blanket',140,180,360]})[e.target.value];
   if(b)['product','width','length','gsm'].forEach((k,i)=>$(k).value=b[i])
 }
}
function spec(){
 const n=Object.keys(p.overrides).length;
 modal('Repeat & density',
   grid(num('mmW','Repeat width · mm',p.mmW),num('mmH','Repeat height · mm',p.mmH),num('nx','Ends across',p.nx,1),num('ny','Picks along',p.ny,1))+
   '<div id="actual" class="notice"></div>'+
   '<details><summary>Calculate the grid from mill density</summary>'+grid(num('ep','Ends per cm',round(p.nx*10/p.mmW)),num('pp','Picks per cm',round(p.ny*10/p.mmH)))+btn('calc','Use these densities','full')+'</details>'+
   num('maxFloat','Flag floats longer than this many threads',p.maxFloat,1)+hint('Use only the hook count allocated to the repeat. Up to 12 million crossings. Verify the effective density with the mill after finishing.')+
   (n?'<div class="notice warning">Changing thread counts clears '+n+' manual lift edits. You can undo this.</div>':''),()=>{
    const q={...p};for(const k of ['mmW','mmH','nx','ny','maxFloat'])q[k]=+$(k).value;
    if(q.nx!==p.nx||q.ny!==p.ny)q.overrides={};
    apply(q);surface.home()
   },'Rebuild');
 const update=()=>{$('actual').textContent=round(+$('nx').value*10/+$('mmW').value)+' ends/cm · '+round(+$('ny').value*10/+$('mmH').value)+' picks/cm · '+round(p.width*10/+$('mmW').value)+' repeats across'};
 for(const k of ['mmW','mmH','nx','ny'])$(k).oninput=update;
 document.querySelector('[data-act=calc]').onclick=()=>{for(const [a,b,c] of [['nx','mmW','ep'],['ny','mmH','pp']])$(a).value=Math.round(+$(b).value*+$(c).value/10);update()};update()
}
function yarn(){
 const color=(k,l)=>'<label>'+l+'<input id="'+k+'" type="color" value="'+p[k]+'"></label>';
 modal('Yarns',grid(color('warp','Warp · vertical'),color('weft','Weft · horizontal'),field('warpSpec','Warp color & count',p.warpSpec),field('weftSpec','Weft color & count',p.weftSpec))+
  hint('Choose display colors and describe real yarns, count or mill references. The cloth preview approximates interlacing. Confirm color and drape on a woven strike-off.'),()=>{
   const q={...p};for(let k of ['warp','weft','warpSpec','weftSpec'])q[k]=$(k).value;mode='cloth';apply(q);
  })
}
function custom(i){
 let b={...p.bindings[i]};
 modal('Binding · region '+(i+1),
   field('bindingName','Name',b.name)+grid(num('dim','Square size · 1–16',b.size,1),btn('invert','Invert lifts'))+
   '<div id="binding"></div>'+hint('Black lifts warp. Tap cells to change them. End 1 is at left and pick 1 is at the bottom.'),()=>{
    b.name=$('bindingName').value.trim()||'Custom';
    const bindings=p.bindings.slice();bindings[i]=b;apply({...p,bindings})
   });
 function draw(){
  const g=$('binding');g.innerHTML='';g.style.gridTemplateColumns='repeat('+b.size+',1fr)';
  for(let y=b.size-1;y>=0;y--)for(let x=0;x<b.size;x++){
   const k=y*b.size+x,t=document.createElement('button');
   t.className=b.bits[k]==='1'?'on':'';t.setAttribute('aria-label','End '+(x+1)+' pick '+(y+1));
   t.onclick=()=>{const bits=b.bits.split('');bits[k]=bits[k]==='1'?'0':'1';b.bits=bits.join('');$('bindingName').value='Custom '+b.size+' × '+b.size;draw()};g.append(t)
  }
 }
 $('dim').onchange=()=>{
   const n=clamp(Math.round(+$('dim').value),1,16);$('dim').value=n;
   b={size:n,bits:Array.from({length:n*n},(_,k)=>b.bits[(Math.floor(k/n)%b.size)*b.size+k%n%b.size]).join('')};
   $('bindingName').value='Custom '+n+' × '+n;draw()
 };
 document.querySelector('[data-act=invert]').onclick=()=>{b.bits=b.bits.replace(/[01]/g,k=>k==='1'?'0':'1');$('bindingName').value='Custom '+b.size+' × '+b.size;draw()};draw()
}
function palette(){
 modal('Region '+(ink+1),'<label>Artwork color<input id="col" type="color" value="'+p.art.palette[ink]+'"></label>'+
 hint('Color changes here affect the artwork. The weave assigned to a region controls which yarn is visible.')+
 sel('merge','Merge this region into',[[-1,'Keep separate'],...p.art.palette.map((c,i)=>[i,(i+1)+' · '+c]).filter(([i])=>i!==ink)],-1),()=>{
   const z=+$('merge').value;let art={...p.art,palette:p.art.palette.slice()},bindings=p.bindings.slice();
   if(z<0)art.palette[ink]=$('col').value;
   else{
    art=Trace.replace(art,ink,z);for(let i=0;i<art.a.length;i++)if(art.a[i]>ink)art.a[i]--;
    bindings.splice(ink,1);art.palette.splice(ink,1);ink=z>ink?z-1:z
   }
   apply({...p,art,bindings})
 })
}
function transform(){
 const {a,w,h}=p.art;
 modal('Transform tile',spread(btn('flipX','Mirror left / right'),btn('flipY','Mirror top / bottom'))+spread(btn('cw','Rotate 90°'),btn('half','Rotate 180°'))+hint('This moves the artwork within the existing physical repeat. Review dimensions after rotating a rectangle.'));
 for(const k of ['flipX','flipY','cw','half'])document.querySelector('[data-act='+k+']').onclick=()=>{
   const b=new Uint8Array(a.length);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)b[k==='cw'?x*h+h-1-y:k==='flipX'?y*w+w-1-x:k==='flipY'?(h-y-1)*w+x:a.length-1-y*w-x]=a[y*w+x];
   apply({...p,art:{a:b,w:k==='cw'?h:w,h:k==='cw'?w:h,palette:p.art.palette},overrides:{}});hide()
 }
}
function renderLayout(src=null){
 const fromFile=!!src,drawing=src?.study,fromArt=src?.art,old=p;
 let lastArt,timeout,angle=0,rev=false,contrast=false,source=false;
 const val=id=>$(id).value,n=id=>+val(id);
 const controls=fromFile&&!fromArt;
 const layoutOptions=[['tile','Full tile'],['motif','Spaced motifs'],['stagger','Staggered rows'],['mirror','Mirrored edges']];
 modal(fromFile?'Prepare artwork':'Repeat layout',
  '<canvas id="sample" width="600" height="460"></canvas>'+
  (controls?row(btn('src','See input','link'),btn('turn','Rotate 90°','link')+btn('reflect','Mirror','link')):'')+
  (fromFile?field('importName','Design name',src.name):'')+
  (controls?grid(sel('conv','Separation',[['color','Reduce colors'],['ink','Ink on paper'],['tone','Three tones']],drawing?'ink':'color'),sel('count','Regions',[2,3,4,5,6,7,8].map(n=>[n,n]),3))+
  '<div id="thresholds">'+slider('faint','Ignore below',2,160,33)+slider('solid','Solid from',4,254,125)+'</div>'+
  grid(sel('noise','Remove specks',[[0,'Off'],[1,'1 pixel'],[2,'Up to 4 px'],[3,'Up to 12 px']],1),btn('neg','Invert input'))+
  '<details><summary>Crop image</summary>'+['Left','Right','Top','Bottom'].map(s=>slider(s,'Trim '+s.toLowerCase()+' · %',0,48,0)).join('')+'</details>':'')+
  grid(sel('layoutType','Arrangement',layoutOptions,drawing?'stagger':'tile'),sel('res','Tile long edge',fromFile?[[900,'900 px'],[1600,'1,600 px'],[2400,'2,400 px'],[3000,'3,000 px']]:[[0,'Keep size'],[1600,'1,600 px'],[2400,'2,400 px'],[3000,'3,000 px']],fromFile?2400:0))+
  grid(num('cols','Columns',drawing?2:1,1),num('rows','Rows',drawing?2:1,1))+
  '<div id="padding">'+slider('scale','Motif scale · %',10,100,88)+'<label>Background region<select id="bg"></select></label></div>'+
  '<details><summary>Shift the repeat origin</summary>'+slider('shiftX','Horizontal · %',-50,50,0)+slider('shiftY','Vertical · %',-50,50,0)+'</details>'+
  hint('Mirroring joins opposite edges. Staggered rows round up to an even count. Full tile stretches to the physical repeat. Check joins in tiled view.')+
  (Object.keys(p.overrides).length?'<div class="notice warning">Changing the layout clears manual lifts. Undo restores them.</div>':''),
  ()=>{
   let art=get(true);let q=fromFile?Project.newProject(art,val('importName').trim()||'My design'):{...old,art,overrides:{}};
   if(fromFile){
    for(let k of ['width','length','product','fiber','gsm','mmW','mmH','nx','ny','warp','weft','warpSpec','weftSpec','maxFloat'])q[k]=old[k];
    loadProject(q)
   }else{apply(q);surface.home();if(tab!=='Draw')changeTab('Design')}
  },fromFile?'Use design':'Apply layout');
 function raster(limit){
   const img=src.image,rotated=angle%2;
   const iw=rotated?img.height:img.width,ih=rotated?img.width:img.height;
   const a=n('Left')/100,b=n('Top')/100,u=1-a-n('Right')/100,v=1-b-n('Bottom')/100;
   let f=Math.min(1,limit/Math.max(iw*u,ih*v)),w=Math.max(1,Math.round(iw*u*f)),h=Math.max(1,Math.round(ih*v*f));
   let c=Fabric.canvas(w,h),g=c.getContext('2d',{willReadFrequently:true});
   g.fillStyle='#fff';g.fillRect(0,0,w,h);g.scale(f,f);g.translate(iw*(.5-a),ih*(.5-b));if(rev)g.scale(-1,1);g.rotate(angle*Math.PI/2);g.drawImage(img,-img.width/2,-img.height/2);
   return c
 }
 function get(final){
   let art=fromArt||old.art;
   if(controls){
     let c=raster(final?1800:640);
     art=Trace.convert(c.getContext('2d').getImageData(0,0,c.width,c.height),{mode:val('conv'),colors:n('count'),faint:n('faint'),solid:n('solid'),clean:n('noise'),invert:contrast})
   }
   const b=$('bg'),prior=b.value;
   if(b.options.length!==art.palette.length){
     b.innerHTML=art.palette.map((c,i)=>'<option value="'+i+'">'+(i+1)+' · '+esc(c)+'</option>').join('');
     b.value=prior&&+prior<art.palette.length?prior:String(art.a[0])
   }else Array.from(b.options).forEach((o,i)=>o.textContent=(i+1)+' · '+art.palette[i]);
   const size=final?n('res'):600,aspect=old.mmW/old.mmH;
   const w=size?Math.max(1,Math.round(size*Math.min(aspect,1))):art.w,h=size?Math.max(1,Math.round(size*Math.min(1/aspect,1))):art.h;
   return Trace.layout(art,{w,h,mmW:old.mmW,mmH:old.mmH,columns:clamp(n('cols'),1,32),rows:clamp(n('rows'),1,32),scale:n('scale'),layout:val('layoutType'),offsetX:n('shiftX'),offsetY:n('shiftY'),bg:n('bg')});
 }
 function paint(){
   if(controls){$('thresholds').hidden=val('conv')==='color';$('count').disabled=val('conv')!=='color'}
   $('padding').hidden=!['motif','stagger'].includes(val('layoutType'));
   let c=$('sample'),g=c.getContext('2d');
   const img=source?raster(600):Fabric.map(get(false));
   let f=Math.min(c.width/img.width,c.height/img.height);
   g.fillStyle='#eae9e3';g.fillRect(0,0,c.width,c.height);g.drawImage(img,(c.width-img.width*f)/2,(c.height-img.height*f)/2,img.width*f,img.height*f)
 }
 for(const el of body.querySelectorAll('input,select'))el.oninput=()=>{
   if(controls&&el.id==='conv'){let tone=val('conv')==='tone';$('faint').value=tone?85:33;$('solid').value=tone?170:125}
   if(controls&&n('solid')<=n('faint')){if(el.id==='solid')$('faint').value=n('solid')-1;else $('solid').value=n('faint')+1}
   for(const o of body.querySelectorAll('output'))o.value=val(o.id.slice(1));
   clearTimeout(timeout);timeout=setTimeout(paint,100)
 };
 if(controls)for(const k of ['src','turn','reflect','neg']){
   const el=body.querySelector('[data-act='+k+']');el.onclick=()=>{
     if(k==='src'){source=!source;el.textContent=source?'See repeat':'See input'}
     if(k==='turn')angle=(angle+1)%4;if(k==='reflect')rev=!rev;
     if(k==='neg'){contrast=!contrast;el.classList.toggle('on',contrast)}paint()
   }
 }
 sheetExit=()=>clearTimeout(timeout);paint()
}


function download(type,share=false,reviewed=false){
 if(!p)return;
 if(!reviewed&&['zip','bmp','ada'].includes(type)&&checks().length){
   confirmDo('Review the weave',checks().join(' ')+' Continue only to share a draft for technical review.',()=>download(type,share,true));return
 }
 busy(type==='zip'?'Packing the mill files…':'Preparing file…',()=>IO.save(type,p,plan,share))
}
function startBlank(){
 modal('New repeat',field('newname','Project name','Untitled')+
 grid(num('pixels','Width · pixels',1200,1),num('pixelsH','Height · pixels',1200,1))+
 hint('Start with the three Ice Plum regions and baby wrap defaults. Use Details to change the product.'),()=>{
  const w=+$('pixels').value,h=+$('pixelsH').value;
  if(![w,h].every(v=>Number.isInteger(v)&&v>0&&v<=4096)||w*h>9e6)throw Error('Use a maximum of 4,096 per side and 9 million pixels.');
  loadProject(Project.newProject({a:new Uint8Array(w*h).fill(1),w,h,palette:Engine.palette},$('newname').value.trim()||'Untitled'));
  changeTab('Draw')
 },'Start drawing')
}
function goToThread(){
 modal('Select a crossing',grid(num('ex','End from left',Math.floor(surface.at.x*p.nx)+1,1),num('py','Pick from bottom',p.ny-Math.floor(surface.at.y*p.ny),1))+
 hint('Front coordinates · '+p.nx+' ends × '+p.ny+' picks.'),()=>{
   const x=+$('ex').value,y=+$('py').value;
   if(!Number.isInteger(x)||!Number.isInteger(y)||x<1||y<1||x>p.nx||y>p.ny)throw Error('Choose a crossing inside the repeat.');
   focus((x-.5)/p.nx,(p.ny-y+.5)/p.ny,Math.max(surface.zoom,48))
 },'Go')
}
function menu(){
 modal('Projects and help',btn('hello','Make a wrap, step by step →','hello')+
  line('Factories','Choose contacts and copy their emails',btn('factories','Browse mills'))+
  line('Open file','Artwork, weave or saved project',btn('open','Browse'))+
  line('Save editable copy','Keep pattern, setup and manual changes',btn('download:optimal','Save'))+
  line('Start fresh','Create an empty design',btn('new','New'))+
  line('Ice Plum','Original 35 cm repeat',btn('ice','Open'))+
  line('Angora Rabbit','Angora rabbits, carrots and timothy hay',btn('angora','Open'))+
  line('Midnight Poms','Tiny Pomeranians among stars and flowers',btn('poms','Open'))+
  line('Plum study','Practice with line art',btn('study','Try'))+
  btn('help','Find a tool','full')+
  hint('Save an editable copy to keep this design when you start another.'))
}
function explainSize(){
 const tile=round(p.mmW/10)+' × '+round(p.mmH/10)+' cm';
 modal('Pattern measurements',
  block(title('Image size')+hint('One copy of the artwork is '+fmt(p.art.w)+' pixels wide and '+fmt(p.art.h)+' pixels high. A pixel is one small square of color in the picture.'))+
  block(title('Weave grid')+hint('To weave one copy, the loom uses '+fmt(p.nx)+' lengthwise threads (warp ends) and '+fmt(p.ny)+' passes of crosswise yarn (weft picks). The lift plan shows which yarn is on top at each crossing.'))+
  block(title('Size on the fabric')+hint('Each copy of this pattern covers '+tile+'. The copies tile across the finished '+esc(p.product.toLowerCase())+', which measures '+p.width+' × '+p.length+' cm.'))+
  spread(btn('spec','Edit repeat size'),btn('details','Edit finished size')));
}
function help(){
 modal('Find a tool',
 btn('hello','Make a wrap, step by step →','hello')+
 line('Choose a picture or sample','Open artwork, switch patterns, or set the finished size.',btn('Design','Design'))+
 line('Change the drawing','Paint a line, fill a shape, or pick a color.',btn('Draw','Draw'))+
 line('Preview the woven fabric','Choose yarn colors and how they cross.',btn('Weave','Weave'))+
 line('Look at one crossing','Zoom in to see which thread passes over the other.',btn('Inspect','Inspect'))+
 line('Save or share','Keep an editable copy, download artwork, or prepare a ZIP for a mill.',btn('Export','Export'))+
 line('Manage my tools','Find or switch off a custom tool added to this device.',btn('my-tools','Open tools'))+
 btn('measurements','What do the preview numbers mean?','full')+
 '<details><summary>Sketch-to-sample reference</summary>'+[
 ['1   Start with an image','Choose Open image for photos, generated artwork, line drawings, SVG, 8-bit indexed TIFF, 1-bit BMP or an Optimal project. Export PNG from your image generator for a predictable import. Choose Ink for dark pencil on white paper. Crop shadows or borders. Color mode separates up to eight regions. Tone and Ink use the two sliders to split the drawing into three regions.'],
 ['2   Plan the repeat','Choose Full tile for a seamless design. Mirror when opposite edges do not meet. Use spaced or staggered motifs for isolated objects. Choose Inspect pattern to pan or pinch. The four squares show repeat boundaries. Tap the zoom number to reset. Layout changes move the artwork and clear manual lift edits. Use Undo to restore.'],
 ['3   Retouch','Draw with your finger or a stylus. Pinch with two fingers, or use Move. Pick samples an existing region. The fill tool follows a connected region across repeat edges. Use Edit region to recolor or merge. A project saves the indexed artwork after conversion. Keep the original image for retracing.'],
 ['4   Specify the fabric','Under Design, set Details. Under Weave, enter the repeat dimensions and usable ends and picks from your mill. Assign one binding per region. Match bindings uses five-end structures for the two yarns. Changing binding assignments retains pinned lifts until cleared.'],
 ['5   Inspect','Cloth illustrates the two yarns. Back mirrors the fabric and swaps the visible yarn. Inspect shows the front coordinates. Check floats on both sides and at joins. An unbound thread needs correction. Use Flip lifts at high zoom for individual exceptions.'],
 ['6   Request a woven sample','Save a project to continue later. Share the mill ZIP for quotation. Its English and Chinese brief includes a front simulation, indexed design, region map and binding files, plus the final 1-bit draft. A printer can use the repeat artwork separately. Ask a weaving technician to confirm yarns, shrinkage, density, selvedges, loom layout and machine format.'],
 ['About this draft','Single-layer, one warp and one weft color. Artwork colors label weave regions. The simulation does not predict drape, strength, shrinkage or finished color. This draft has no production controls. Check the finished wrap for safety before carrying a baby.']
 ].map(([a,b])=>block('<h3>'+a+'</h3>'+hint(b))).join('')+'</details>')
}
function act(key){
 let [k,v]=key.split(':');
 if(tabs.includes(k)){hide();changeTab(k);return}
 switch(k){
  case 'close':hide();break;
  case 'open':hide();$('file').click();break;
  case 'study':hide();busy('Opening the drawing…',async()=>renderLayout({name:'Plum study',image:await IO.picture('line.svg'),study:true}));break;
  case 'ice':hide();busy('Restoring Ice Plum…',async()=>loadProject(await IO.ice()));break;
  case 'angora':hide();busy('Opening Angora Rabbit…',async()=>loadProject(await IO.angora()));break;
  case 'poms':hide();busy('Opening Midnight Poms…',async()=>loadProject(await IO.midnightPoms()));break;
  case 'new':startBlank();break;
  case 'help':help();break;
  case 'my-tools':hide();Workshop.openTools();break;
  case 'measurements':explainSize();break;
  case 'factories':walkthrough(null,false,true);break;
  case 'hello':walkthrough();break;
  case 'spec':spec();break;
  case 'yarn':yarn();break;
  case 'details':details();break;
  case 'manual':manual=!manual;if(manual){mode='lift';back=false;surface.magnify(Math.max(64,surface.zoom),true)}refresh();break;
  case 'goto':goToThread();break;
  case 'jump':{const q=plan.worst;mode='lift';back=manual=false;refresh();focus((q.x+.5)/p.nx,(q.y+.5)/p.ny,32);message((q.axis?'Along picks':'Across ends')+' · '+fmt(q.len));break}
  case 'clearEdits':confirmDo('Clear manual lifts?','Return to the weave from your selected bindings.',()=>apply({...p,overrides:{}}));break;
  case 'ink':ink=+v;refresh();break;
  case 'tool':tool=v;refresh();break;
  case 'add':{
    if(p.art.palette.length>=8)return;
    ink=p.art.palette.length;
    const art={...p.art,palette:[...p.art.palette,'#c16943']};apply({...p,art,bindings:[...p.bindings,{...Engine.presets[3]}]});palette();break
  }
  case 'palette':palette();break;
  case 'clean':modal('Remove isolated marks',sel('level','Maximum speck size',[[1,'1 pixel'],[2,'4 pixels'],[3,'12 pixels']],2)+hint('Small isolated details can disappear. Undo restores them.'),()=>apply({...p,art:Trace.cleanup(p.art,+$('level').value)}));break;
  case 'flipart':transform();break;
  case 'layout':renderLayout();break;
  case 'bind':custom(+v);break;
  case 'auto':{
   const lum=c=>[.2126,.7152,.0722].reduce((n,v,i)=>n+v*parseInt(c.slice(1+2*i,3+2*i),16),0);
   const a=lum(p.warp),b=lum(p.weft);
   if(Math.abs(a-b)<4)return message('Choose yarns with more contrast, or assign the bindings yourself.');
   const bindings=p.art.palette.map(c=>{
     const ratio=clamp((lum(c)-b)/(a-b),.2,.8);
     return {...Engine.presets[[2,11,1,0][Math.round(ratio*5)-1]]}
   });
   confirmDo('Match by lightness','Replace binding assignments with the nearest of four shared five-end weaves. Manual lifts will be retained.',()=>{apply({...p,bindings});message('Review the cloth and check for lost contrast.')});break
  }
  case 'share':case 'download':hide();download(v,k==='share');break
 }
}
$('file').onchange=e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 busy('Reading the file…',async()=>{const q=await IO.open(f);if(q.image)renderLayout(q);else loadProject(q)})
};
panel.onchange=e=>{
 const i=e.target.dataset.region;
 if(i!==undefined&&+e.target.value>=0){const bindings=p.bindings.slice();bindings[+i]={...Engine.presets[+e.target.value]};apply({...p,bindings})}
};
panel.oninput=e=>{if(e.target.id==='brush'){$('obrush').value=e.target.value;size=+e.target.value;readout()}};
document.addEventListener('click',e=>{let b=e.target.closest('button[data-act]');if(b&&p)try{act(b.dataset.act)}catch(err){fail(err)}});
$('more').onclick=$('brand').onclick=menu;$('save').onclick=()=>download('optimal');
(async()=>{
 try{
  let initial=null;
  try{initial=IO.draft()}catch(e){message('The saved draft could not be read. Opening the example.')}
  if(!initial&&new URLSearchParams(location.search).get('sample')==='midnight-poms'){
   try{initial=await IO.midnightPoms()}catch(e){message('Midnight Poms could not load. Opening Angora Rabbit instead.')}
  }
  loadProject(initial||await IO.angora(),false)
 }catch(e){
  fail(e);loadProject(Project.newProject({w:600,h:600,a:new Uint8Array(360000).fill(1),palette:Engine.palette},'Untitled'),false);
 }
 window.Native?.imagesReady?.();
})();
})();
