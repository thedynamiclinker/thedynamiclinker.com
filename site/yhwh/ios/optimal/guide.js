'use strict';
const Guide=(()=>{
 const links={wrap:'https://en.lennylamb.com/baby-sling-wholesale',ee:'https://www.ee-exclusives.com/faq/',
   wovns:'https://www.wovns.com/newdesign',specs:'https://www.wovns.com/specs',ada:'https://adacad.org/'};
 const $=id=>document.getElementById(id);
 const button=(key,text,cls='')=>`<button data-guide="${key}" class="${cls}">${text}</button>`;
 const pair=(...v)=>`<div class="gpair">${v.join('')}</div>`;
 const link=(k,t)=>button('ref-'+k,t+' ↗','link');
 const heading=(a,b='')=>`<h1>${a}</h1>${b?'<p>'+b+'</p>':''}`;
 const note=t=>`<div class="gnote">${t}</div>`;
 const more=(name,s)=>`<details><summary>${name}</summary>${s}</details>`;
 const dot=c=>`<i class="gsw" style="background:${c}"></i>`;
 const label=(id,text,input)=>`<label for="${id}">${text}${input}</label>`;
 const input=(id,text,v,type='number',extra='')=>label(id,text,`<input id="${id}" type="${type}" value="${v}" ${type==='number'?'step="any" min="0.001" inputmode="decimal"':''} ${extra}>`);
 const select=(id,text,opts,v)=>label(id,text,`<select id="${id}">${Object.entries(opts).map(([k,t])=>`<option value="${k}" ${k===String(v)?'selected':''}>${t}</option>`).join('')}</select>`);
 const figure=(name,caption='',lens=false)=>`<div class="gfigure ${lens?'lens':''}"><canvas id="example" aria-label="${name}"></canvas></div><div class="gcaption" id="gcapt">${caption}</div>`;
 const friendly=n=>n.toLocaleString('en-US',{maximumFractionDigits:3});
 function fit(w,h,side=1000){
   const k=side/Math.max(w,h);
   return [Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k))];
 }
 function preview(d,back=false){
   const {p,m}=d,size=fit(p.mmW,p.mmH);
   if(!p.pocket)return Fabric.scale(Fabric.swatch(p,m,back),...size);
   const a=m.face.slice(),w=m.faceW;
   if(back)for(let i=0;i<a.length;i+=w)a.subarray(i,i+w).reverse();
   return Fabric.scale(Fabric.map({w,h:m.faceH,a,palette:back?[p.warp,p.weft]:[p.weft,p.warp]}),...size);
 }
 function draw(src,joins=false){
   const c=$('example');if(!c)return;
   c.width=src.width;c.height=src.height;
   const g=c.getContext('2d');
   if(!joins)g.drawImage(src,0,0);
   else {
     const w=c.width,h=c.height;
     for(let i=0;i<2;i++)for(let j=0;j<2;j++)g.drawImage(src,i*w/2,j*h/2,w/2,h/2);
     g.strokeStyle='#ffffffaa';g.lineWidth=2;g.setLineDash([7,12]);
     g.beginPath();g.moveTo(w/2,0);g.lineTo(w/2,h);g.moveTo(0,h/2);g.lineTo(w,h/2);g.stroke();
   }
 }
 function border(art){
   const {a,w,h}=art,b=art.palette.map(()=>0);
   for(let x=0;x<w;x++){b[a[x]]++;b[a[w*(h-1)+x]]++}
   for(let y=0;y<h;y++){b[a[y*w]]++;b[a[y*w+w-1]]++}
   return b.indexOf(Math.max(...b));
 }
 function subImage(src,box){
   if(!box)return src;
   const [l,t,r,b]=box,w=src.width,h=src.height,c=document.createElement('canvas');
   c.width=Math.max(1,Math.round((r-l)*w));c.height=Math.max(1,Math.round((b-t)*h));
   c.getContext('2d').drawImage(src,l*w,t*h,(r-l)*w,(b-t)*h,0,0,c.width,c.height);
   return c;
 }

 async function start(api,file,camera,directory=false,sample=null){
   let previous=directory?null:"start";

   const esc=api.esc,body=$('body'),paper=body.closest('article'),foot=$('actions');
   const incoming=file?await IO.open(file):null;
   let page='start',source,original,photo,prepared,photoState,params={},traceKey,traced;
   let lastPocket=null,d,flip=false,joins=false,ink=false,spot=[.35,.4],letters={},zh=false,to='contact@lennylamb.com',assist;
   let suggestion,active=true,preferences={},lastDesign='';
   const names={start:'Wrap guide',photo:'1 of 6 · Prepare',repeat:'2 of 6 · Repeat',weave:'3 of 6 · Weave',
     threads:'4 of 6 · Threads',files:'5 of 6 · Mill files',mail:'6 of 6 · Email',proof:'Artwork proofs',edit:'Open in the editor',factories:'Factory contacts'};
   const pages=Object.keys(names);
   const cleanup=()=>{photo?.destroy();photo=null;assist?.();assist=null};
   function remember(){
     if(page==='mail'&&$('mail-body')){
       to=$('mail-to').value.trim();
       letters[zh]={subject:$('mail-sub').value,message:$('mail-body').value};
     }
   }
   function show(next,keep=false){
     if(!active)return;
     const y=keep?body.scrollTop:0;
     cleanup();page=next;
     const i=pages.indexOf(page);
     $('sheettitle').textContent=names[page];
     const meter=`<div class="gbar" aria-hidden="true">${Array.from({length:6},(_,k)=>`<i class="${k<i-1?'past':k===i-1?'here':''}"></i>`).join('')}</div>`;
     if(page==='factories'){
       Factories.mount(body,foot,back,esc);body.scrollTop=0;return;
     }
     const [content,forward]=views[page]();
     body.innerHTML=(i>0&&i<7?meter:'')+content;
     foot.innerHTML=button('back',page==='start'?'Close':'Back')+(forward?button('next',forward,'primary'):'');
     if(page==='photo'){
       photo=Photo.mount($('prep'),original.image,photoState);
       assist=Assist.mount($('helper'),{read:()=>photo.read(),apply:s=>prepare(s)});
     }
     if(page==='start'){
       const cover=$('example'),ctx=cover.getContext('2d');
       cover.width=840;cover.height=216;
       const src=Fabric.map(api.project.art),w=Math.min(src.width,src.height*840/216),h=w*216/840;
       ctx.drawImage(src,(src.width-w)/2,(src.height-h)/2,w,h,0,0,840,216);
     }
     if(page==='repeat')paintRepeat();
     if(page==='weave')draw(preview(d,flip));
     if(page==='threads')lens();
     if(page==='files')draw(preview(d),true);
     if(page==='proof')draw(Fabric.map(Yard.art(source)));
     body.scrollTop=y;
   }
   function use(q,cameraMode=false){
     suggestion=null;params={};preferences={};original=null;traced=null;traceKey='';prepared=null;
     lastPocket=null;d=null;letters={};lastDesign='';joins=false;ink=false;flip=false;
     if(q.image){
       original=q;photoState={mode:cameraMode?'pencil':'color'};show('photo');
     }else{
       Project.validate(q);source=q;preferences.name=q.name;show('repeat');
     }
   }
   function rebuild(){
     const key=JSON.stringify([params.mode,params.colors,params.faint,params.solid,params.clean]);
     if(!traced||key!==traceKey){
       const c=prepared;
       traced=Trace.convert(c.getContext('2d').getImageData(0,0,c.width,c.height),params);
       traceKey=key;
     }
     const aspect=['tile','mirror'].includes(params.layout)?prepared.width/prepared.height:1;
     const mmW=Math.max(.01,Math.round(350*Math.min(1,aspect)*100)/100);
     const mmH=Math.max(.01,Math.round(350*Math.min(1,1/aspect)*100)/100);
     const [w,h]=fit(mmW,mmH,1600);
     const art=Trace.layout(traced,{...params,w,h,mmW,mmH,bg:border(traced),
       rows:params.layout==='stagger'?2:1,columns:params.layout==='stagger'?2:1});
     source={...Project.newProject(art,preferences.name||original.name),mmW,mmH,
       nx:Math.max(10,Math.round(120*mmW/350)*10),ny:Math.max(10,Math.round(96*mmH/350)*10),...preferences};
     lastPocket=null;d=null;letters={};
   }
   function prepare(s){
     if(!photo)return;
     return api.busy('Separating the drawing into regions…',()=>{
       const state=photo.state(),key=JSON.stringify(state),mode=state.mode;
       if(!s&&key===lastDesign&&prepared){show('repeat');return}
       photoState=state;suggestion=s||null;
       prepared=subImage(photo.read(),s?.crop);
       params={mode:s?.mode||(mode==='pencil'?'ink':'color'),colors:s?.colors||4,
         strength:s?'custom':'normal',faint:s?.faint||25,solid:s?.solid||105,layout:s?.layout||(mode==='pencil'?'motif':'mirror'),clean:1,scale:88};
       preferences={name:s?.name||original.name};
       if(s)Object.assign(preferences,{warp:s.warp,weft:s.weft,warpSpec:s.warp,weftSpec:s.weft});
       traced=null;rebuild();lastDesign=key;joins=false;ink=false;show('repeat');
     });
   }


   function paintRepeat(){
     const {art,mmW,mmH}=source,bg=border(art);
     const variant=ink?{...art,palette:art.palette.map((_,i)=>i===bg?'#fff8e3':'#172f40')}:art;
     draw(Fabric.scale(Fabric.map(variant),...fit(mmW,mmH)),joins);
     $('gcapt').textContent=`${friendly(mmW)} × ${friendly(mmH)} mm per tile · ${joins?'Check the dashed joins':ink?'Outline view':'One tile'}`;
     for(const [key,on] of Object.entries({joins,ink,tile:!joins&&!ink})){
       const b=body.querySelector(`[data-guide="${key}"]`);b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);
     }
   }
   function lens(){
     const {m,p}=d,c=$('example'),x=Math.floor(spot[0]*m.nx),y=Math.floor(spot[1]*m.ny);
     draw(Fabric.scale(Fabric.map(source.art),...fit(p.mmW,p.mmH,680)));
     const g=c.getContext('2d');g.beginPath();g.arc(spot[0]*c.width,spot[1]*c.height,16,0,Math.PI*2);
     g.strokeStyle='white';g.lineWidth=7;g.stroke();g.strokeStyle='black';g.lineWidth=3;g.stroke();
     Fabric.threads($('crossings'),p,m,false,true,x-8,y-5,17,11);
     const ctx=$('crossings').getContext('2d');ctx.strokeStyle='#e97d23';ctx.lineWidth=5;ctx.strokeRect(257,161,30,30);
     $('which').textContent=`End ${x+1} · Pick ${m.ny-y} · ${m.up[y*m.nx+x]?'warp above':'weft above'}`;
     c.onclick=e=>{
       const r=c.getBoundingClientRect();
       spot=[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height].map(v=>Math.max(0,Math.min(.999999,v)));lens();
     };
   }
   function weave(pocket,groups){
     api.busy('Checking each crossing and the repeat edges…',()=>{
       const next=Sample.from(source,pocket,groups);
       if(pocket)lastPocket=next.pocketRegions;
       letters={};d=next;flip=false;show('weave',page==='weave');
     });
   }
   function details(){
     const v={...source,...preferences};
     return input('gtitle','Design name',esc(v.name),'text','maxlength="512"')+
       more('Yarns, size and weight',pair(input('gwarp','Yarn A',v.warp,'color'),input('gweft','Yarn B',v.weft,'color'))+
       pair(input('gw','Width · cm',v.width),input('gl','Length · cm',v.length))+
       input('ggsm','Weight · g/m²',v.gsm)+input('gfiber','Fiber',esc(v.fiber),'text','maxlength="512"')+
       input('gproduct','Product',esc(v.product),'text','maxlength="512"')+
       '<p>For other grid sizes, yarn descriptions or custom weaves, open the editor below.</p>');
   }
   function settings(){
     if(!$('gtitle'))return;
     const v={name:$('gtitle').value.trim()||source.name,width:+$('gw').value,length:+$('gl').value,gsm:+$('ggsm').value,
       fiber:$('gfiber').value.trim()||source.fiber,product:$('gproduct').value.trim()||source.product};
     for(const key of ['warp','weft']){
       const hex=$('g'+key).value.toUpperCase();
       v[key]=hex;v[key+'Spec']=source[key].toUpperCase()===hex?source[key+'Spec']:hex;
     }
     Project.validate({...source,...v});
     if(Object.keys(v).some(k=>source[k]!==v[k])){lastPocket=null;d=null;letters={}}
     preferences=v;source={...source,...v};
   }
   function controls(){
     if(!original)return '';
     const p=params;
     return select('glayout','How should it repeat?',{motif:'One drawing with breathing room',stagger:'Offset rows of drawings',tile:'Straight edges, as drawn',mirror:'Mirror the edges to hide seams'},p.layout)+
       pair(select('gmode','Trace as',{ink:'Pencil',color:'Colors',tone:'Shading'},p.mode),
         p.mode==='color'?select('gcolors','Colors',{2:2,3:3,4:4,5:5,6:6,7:7,8:8},p.colors):
         select('gstrength','Line contrast',{soft:'Pick up faint lines',normal:'Balanced',strong:'Ignore shadows',custom:'Custom'},p.strength||'custom'))+
       more('Fine-tune the tracing',select('gclean','Remove small specks',{0:'Keep all details',1:'Light cleanup',2:'More cleanup'},p.clean)+
       (p.mode==='color'?'':pair(input('gfaint','Faint cutoff',p.faint,'range','min="5" max="90"'),input('gsolid','Solid cutoff',p.solid,'range','min="40" max="220"')))+
       (['stagger','motif'].includes(p.layout)?input('gscale','Drawing size',p.scale,'range','min="28" max="100"'):'')+
       '<p>Use lower cutoffs for a faint drawing. Check the thinnest lines in the preview.</p>')+
       (suggestion?note(esc(suggestion.note)+button('reset-ai','Undo AI settings','gw')):'');
   }
   const changes=()=>d.changes.map(t=>`<p class="gfootnote">${esc(t)}</p>`).join('')+
     d.warnings.map(t=>`<p class="gfail">${esc(t)} Ask the mill to review this point.</p>`).join('');
   const download=(key,a,b)=>`<div class="gstep"><span><b>${a}</b><small>${b}</small></span>${button(key,'Save')}</div>`;


   const views={
     start:()=>[heading('From sketch to woven wrap','Start with your own picture, or follow along with a practice design.')+
       pair(button('camera','Take a photo','primary'),button('pick','Choose image','deep'))+
       pair(button('study','Try a pencil sketch'),button('ice','Try Ice Plum'))+
       button('factories','Factories','gw')+
       figure('A detail of your open design')+button('current','Use current design · '+esc(api.project.name),'gw')+
       `<div class="gpath"><p><strong>1 · The artist</strong> draws a motif. You can photograph a sketch or choose a digital drawing.</p>
        <p><strong>2 · The pattern designer</strong> usually cleans the drawing, joins the edges and decides which threads cross. Optimal drafts those steps. You check them on screen.</p>
        <p><strong>3 · The mill</strong> adapts the draft to its yarns and loom. You’ll leave with a sample request ready to review.</p></div>`+
       button('jump','Skip to the Ice Plum mill files','link gw')+
       `<p class="gfootnote">Use drawings you have permission to reproduce. Your editor stays as it is until you choose to load a design.</p>`,'Try Angora Rabbit'],
     photo:()=>[heading('Keep just the design','Choose Pencil for paper or Fabric for cloth. Crop out the table and straighten the edges.')+
       '<div id="prep"></div><div id="helper"></div>'+pair(button('camera','Retake photo'),button('pick','Change image'))+
       '<p class="gfootnote">You can finish all six steps offline.</p>','Make a repeat'],
     repeat:()=>[heading('Will the edges meet?','A repeat is one tile of the pattern. Tap Joins to see four copies together.')+
       figure('Your repeating artwork')+pair(button('tile','One tile'),button('ink','Outline'),button('joins','Joins'))+
       controls()+details()+
       `<p>Each color marks a region that can get its own weave. You’ll choose which yarn shows on top next.</p>`+
       button('edit','Edit individual lines and colors','gw')+button('project','Save this editable design','gw'),'Choose weave'],
     weave:()=>{
       const {p,m,pocketRegions}=d,a=p.art;
       const face=i=>pocketRegions.includes(i);
       return [heading('Choose a cloth structure')+pair(button('single','Single layer',p.pocket?'':'on'),button('pocket','Pocket weave',p.pocket?'on':''))+
         `<p><b>${p.pocket?'Two layers that trade places.':'One layer of cloth.'}</b> ${p.pocket?'Where the layers swap, the design changes color. The spaces between swaps form pockets.':'Long threads run down the wrap. Crosswise threads pass over and under them to reveal the drawing.'}</p>`+
         figure('Simulated cloth',`${flip?'Back':'Front'} · ${p.pocket?'Layer placement':'Approximate yarn mix'}`)+
         button('flip',flip?'See the front':'See the back','gw')+
         (p.pocket?`<h3>Which layer faces up?</h3><p>${dot(p.warp)} A &nbsp; ${dot(p.weft)} B · Tap a region below to switch it. Keep at least one on each side.</p>
           <div class="gchips">${a.palette.map((c,i)=>m.counts[i]?button('region-'+i,dot(c)+(i+1)+' → '+(face(i)?'A':'B'),face(i)?'on':''):'').join('')}</div>`+
           pair(button('invert','Swap A and B'),button('auto','Reset layers'))+
           '<p class="gfootnote">Ask the mill to check the size of open pockets, layer ties and fabric weight.</p>':
           `<div class="gchips">${a.palette.map(dot).join('')}</div><p>${dot(p.warp)} A runs lengthwise. ${dot(p.weft)} B crosses it. The picture colors above tell Optimal where to change the weave.</p>`)+
         changes(),'Check threads'];
     },
     threads:()=>[heading('See a single crossing','Tap anywhere on the drawing. The box below shows which thread goes on top at that point.')+
       figure('Tap to inspect an area','',true)+
       '<div class="gfigure lens"><canvas width="544" height="352" id="crossings" aria-label="Magnified lift plan"></canvas></div><div id="which" class="gcaption"></div>'+
       `<p><b>${friendly(d.m.up.length)} decisions in one repeat.</b> ${friendly(d.p.nx)} lengthwise threads (ends) × ${friendly(d.p.ny)} passes across (picks). Black lifts the lengthwise thread.</p>`+
       note(`Optimal read the bitmap back and checked every crossing. ${Number.isFinite(d.m.worst.len)?'The longest uninterrupted thread run is '+d.m.worst.len+' crossings.':'A thread stays on the same side through the repeat.'}`)+
       changes()+(d.cad?button('cad','Save editable AdaCAD draft','gw'):'')+
       more('What is a CAD file?',`<p>Computer-aided design software lets you edit the drawing or the thread plan. Open draft.ada in AdaCAD to inspect the pattern. A mill can also import the black-and-white lift chart or work from the indexed artwork.</p>`+link('ada','Open AdaCAD')),'Get mill files'],
     files:()=>[heading('One ZIP for the mill',`<span class="gname">${esc(d.tag)}.zip</span><br>${esc(source.product)} · ${friendly(source.width)} × ${friendly(source.length)} cm · ${d.p.pocket?'Pocket weave':'Single layer'}`)+
       pair(button('zip','Save mill ZIP','deep'),button('quote','Review email','primary'))+
       button('factories','Factories · Copy addresses','gw')+
       figure('Tiled mill preview','Pattern shown across four repeats')+
       '<p>The mill needs to know the picture, the thread plan and the desired finish. Send the whole ZIP so its technician can choose the right input.</p>'+
       changes()+
       (/baby|wrap|背巾/i.test(source.product)?note('Make sure the finished wrap is safe before carrying a baby. We know you will.'): '')+
       '<h3>Inside the ZIP</h3><p><b>START-HERE.txt</b> gives the brief in English and Chinese. The ZIP also includes both face previews, the region map and the dimensions in specs.json.</p>'+
       (d.cad?download('cad','draft.ada','Editable thread plan for AdaCAD'):'')+
       download('bmp','lift.bmp','Black and white, one dot per crossing')+
       download('tif','repeat.tif','Flat, indexed design artwork')+
       (d.bodyRepeats?`<p>body.bmp shows ${d.bodyRepeats} complete repeats across the width before the mill adds edges.</p>`:'')+
       button('proof','Get an artwork-only proof','gw')+button('project','Save editable source · .optimal','gw')+
       '<p class="gfootnote">The .optimal copy keeps the artwork and single-layer settings. Keep the ZIP for your chosen layer assignments.</p>','Review email with ZIP'],
     mail:()=>{
       const q=letters[zh]||Letter.make(d,zh);
       const file='<b>'+esc(d.tag)+'.zip</b>';
       return [heading('Ask for a sample',window.Native?
         `Your email app will open with ${file}. Check the recipient and attachment before sending.`:
         `Save ${file} to Files first. Open the email draft, attach the ZIP yourself and review the recipient before sending.`)+
         (window.Native?'':button('zip','Save mill ZIP','deep gw'))+
         pair(button('english','English',zh?'':'on'),button('chinese','中文',zh?'on':''))+
         button('factories','Factories · Copy addresses','gw')+
         input('mail-to','Mill email · change as needed',esc(to),'email','maxlength="254" autocomplete="off"')+
         `<p class="gfootnote">The suggested address is LennyLamb’s general contact. Ask whether they accept custom work, or enter your own mill.</p>`+
         input('mail-sub','Subject',esc(q.subject),'text','maxlength="250"')+
         `<label>Message<textarea id="mail-body" rows="12" maxlength="5500">${esc(q.message)}</textarea></label>`+
         (window.Native?pair(button('copy','Copy message'),button('zip','Save ZIP')):button('copy','Copy message','gw'))+link('wrap','LennyLamb wholesale')+
         '<p class="gfootnote">If your email app skips a field, paste the message or attach the saved ZIP. Nothing goes out until you send it.</p>',window.Native?'Choose email app':'Open email draft'];
     },
     proof:()=>[heading('Check the picture in cloth','These services weave your artwork using their own materials and structures. Choose a mill sample to test the actual wrap construction.')+
       figure('One yard of Morris artwork')+
       '<h3>WOVNS · Morris</h3><p>Save the 1,600 × 1,059 PNG. Select Morris and upload it at full width for one yard. Review the remapped colors and price first.</p>'+
       pair(button('yard','Save PNG','deep'),link('wovns','Upload page'))+link('specs','Morris specifications')+
       '<h3>EE Exclusives</h3><p>Send this separate ZIP to exclusives@eelabels.nl for a quote on a standard polyester warp. It includes a tile, a 150 cm layout and a sample request.</p>'+
       pair(button('ee','Save EE ZIP','deep'),link('ee','Sample terms')),'Back to mill files'],
     edit:()=>[heading('Refine your artwork',`Open ${esc(source.name)} in place of the current editor design. Save your current work first if you need a separate copy.`)+
       '<p>Use the pen or fill tool, then return to the Wrap guide and choose <b>Use current design</b>. Choose the weave after your changes.</p>'+
       button('keep','Save current work first','gw'),'Open in editor']
   };


   async function exportFile(kind,q=null){
     const out=(ext,mime,data)=>IO.output(d.tag+ext,mime,data,!!q,q);
     if(kind==='project'||kind==='keep')return IO.save('optimal',kind==='keep'?api.project:source);
     if(kind==='cad')return out('.ada','application/octet-stream',new TextEncoder().encode(AdaCad.make(d.p,d.m)));
     if(kind==='bmp')return out('-lift.bmp','image/bmp',d.m.bytes);
     if(kind==='tif')return IO.save('tif',source);
     const name=d.tag.replace(/-(Single|Pocket)$/,'');
     if(kind==='ee')return IO.output(name+'-EE-Artwork.zip','application/zip',EE.make(source));
     if(kind==='yard')return IO.output(name+'-Morris-1yd.png','image/png',Yard.make(source));
     const front=await IO.png(preview(d)),reverse=await IO.png(preview(d,true));
     out('.zip','application/zip',Sample.make(d,front,reverse));
   }
   function back(){
     if(!$('busy').hidden)return true;
     remember();
     if(page==='factories'){if(previous)show(previous);else api.hide()}
     else if(page==='start')api.hide();
     else if(page==='repeat')show(original?'photo':'start');
     else if(page==='proof')show('files');
     else if(page==='edit')show('repeat');
     else show(pages[pages.indexOf(page)-1]);
     return true;
   }
   function go(key){
     remember();
     if(key.startsWith('ref-')){
       const name=key.slice(4);
       if(window.Native)Native.reference(name);else window.open(links[name],'_blank','noopener,noreferrer');
       return;
     }
     if(key.startsWith('region-')){
       const i=+key.slice(7),set=new Set(d.pocketRegions);
       if(set.has(i))set.delete(i);else set.add(i);
       const used=d.m.counts.map((v,k)=>v?k:-1).filter(k=>k>=0);
       // For exactly two colors a single change must swap both layers.
       if(used.length===2)return go('invert');
       return weave(true,[...set]);
     }
     if(key==='back')return back();
     if(page==='repeat'&&!['tile','ink','joins','reset-ai'].includes(key))settings();
     switch(key){
       case 'pick':case 'camera':$(key).click();return;
       case 'factories':previous=page;return show('factories');
       case 'current':return use(api.project);
       case 'ice':return api.busy('Opening Ice Plum…',async()=>use(await IO.ice()));
       case 'study':return api.busy('Opening a drawing…',async()=>use({image:await IO.picture('line.svg'),name:'Plum study'},true));
       case 'jump':return api.busy('Drafting Ice Plum…',async()=>{use(await IO.ice());d=Sample.from(source);show('files')});
       case 'next':
         switch(page){
           case 'start':return api.busy('Opening Angora Rabbit…',async()=>use(await IO.angora()));
           case 'photo':return prepare();
           case 'repeat':return d?show('weave'):weave(false);
           case 'weave':return show('threads');
           case 'threads':case 'proof':return show('files');
           case 'files':return show('mail');
           case 'edit':return api.loadProject(source);
           case 'mail':{
             const q=letters[zh];
             if(to&&!$('mail-to').checkValidity())return api.message('Check the address or clear it to choose in your email app.');
             if(!q.subject.trim()||!q.message.trim())return api.message('Enter a subject and message first.');
             if(!window.Native){
               const recipient=encodeURIComponent(to).replace('%40','@');
               location.href='mailto:'+recipient+'?subject='+encodeURIComponent(q.subject)+'&body='+encodeURIComponent(q.message);
               return;
             }
             return api.busy('Attaching the ZIP…',()=>exportFile('zip',{to,...q}));
           }
         }
         return;
       case 'tile':case 'ink':case 'joins':joins=key==='joins';ink=key==='ink';return paintRepeat();
       case 'reset-ai':lastDesign='';return show('photo');
       case 'single':case 'pocket':if(d.p.pocket!==(key==='pocket'))weave(key==='pocket',lastPocket);return;
       case 'auto':return weave(true);
       case 'invert':return weave(true,source.art.palette.map((_,i)=>i).filter(i=>!d.pocketRegions.includes(i)));
       case 'flip':flip=!flip;return show('weave',true);
       case 'edit':case 'proof':return show(key);
       case 'quote':return show('mail');
       case 'english':case 'chinese':zh=key==='chinese';return show('mail',true);
       case 'copy':$('mail-body').select();return api.message(document.execCommand('copy')?'Message copied.':'Select Copy to use this message.');
       case 'zip':case 'cad':case 'tif':case 'bmp':case 'yard':case 'ee':case 'project':case 'keep':
         return api.busy('Preparing your file…',()=>exportFile(key));
     }
   }
   function change(e){
     if(page!=='repeat'||!original)return;
     const id=e.target.id.slice(1),v=e.target.value;
     if(!['mode','layout','colors','strength','clean','solid','faint','scale'].includes(id))return;
     try{settings()}catch(e){api.fail(e);return}
     const open=e.target.closest('details')!==null;
     params[id]=['mode','layout','strength'].includes(id)?v:+v;
     if(id==='strength'&&v!=='custom')[params.faint,params.solid]=({soft:[10,65],normal:[25,105],strong:[58,165]})[v];
     if(id==='mode'&&v!=='color'){params.strength='custom';params.faint=v==='ink'?25:85;params.solid=v==='ink'?105:170}
     if(id==='faint'||id==='solid'){params.strength='custom';params.solid=Math.max(params.faint+1,params.solid)}
     api.busy('Updating the repeat…',()=>{
       rebuild();show('repeat',true);
       if(open)$('gclean').closest('details').open=true;
     });
   }
   function click(e){
     const b=e.target.closest('[data-guide]');if(!b)return;
     try{go(b.dataset.guide)}catch(err){api.fail(err)}
   }
   api.modal('Wrap guide','');
   paper.classList.add('guide');
   paper.addEventListener('click',click);paper.addEventListener('change',change);
   api.setBack(back);
   api.onExit(()=>{
     active=false;cleanup();paper.classList.remove('guide');paper.removeEventListener('click',click);
     paper.removeEventListener('change',change);api.setBack(null);
   });
   if(sample){
     source=api.project;preferences.name=source.name;d=sample;
     if(d.p.pocket)lastPocket=d.pocketRegions;
     show('weave');
   }else if(incoming)use(incoming,camera);else show(directory?'factories':'start');

 }
 return {start};
})();
