'use strict';
const IO=(()=>{
 const string=s=>new TextEncoder().encode(s);
 const png=c=>new Promise((res,rej)=>c.toBlob(b=>b?b.arrayBuffer().then(buf=>res(new Uint8Array(buf))).catch(rej):rej(Error('Could not render PNG.')),'image/png'));
 function slug(p){return p.name.trim().replace(/[^\p{L}\p{N}_.-]+/gu,'-').slice(0,50).replace(/^[.-]+|[.-]+$/g,'')||'Optimal'}
 function output(name,mime,bytes,share=false,quote=null){
   if(window.Native){
     if(!Native.begin(name,mime,share?'share':'save'))throw Error('Finish the open file request and try again.');
     try{
       const n=96*1024;
       for(let i=0;i<bytes.length;i+=n)
         if(!Native.append(Project.to64(bytes.subarray(i,i+n))))throw Error('Could not write this file. Check storage space or try a smaller repeat.');
       if(!(quote?.assist ? Native.finishAssist(quote.assist) : quote ? Native.finishQuote(quote.to,quote.subject,quote.message) : Native.finish()))throw Error('Could not complete the file.');
     }catch(e){Native.cancel();throw e}
   }else{
     let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:mime}));
     a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
   }
 }
 const formats={
   ada:['.ada','application/octet-stream'],yard:['-Morris-1yd.png','image/png'],optimal:['.optimal','application/octet-stream'],tif:['-repeat.tif','image/tiff'],zones:['-zones.tif','image/tiff'],bmp:['-lift.bmp','image/bmp'],
   svg:['-repeat.svg','image/svg+xml'],png:['-repeat.png','image/png'],cloth:['-cloth.png','image/png'],zip:['-mill.zip','application/zip']
 };
 async function save(type,p,plan,share=false){
   let [ext,mime]=formats[type],data;
   const {art,nx,ny,mmW,mmH}=p;
   const repeat=()=>png(Fabric.map(art)),cloth=()=>png(Fabric.preview(p,plan));
   switch(type){
     case 'ada':data=string(AdaCad.make(p,plan));break;
     case 'yard':data=Yard.make(p);break;
     case 'optimal':data=Project.encode(p);break;
     case 'bmp':data=plan.bytes;break;
     case 'tif':data=Engine.indexed(art,art.palette,mmW,mmH);break;
     case 'zones':data=Engine.indexed({a:plan.zone,w:nx,h:ny},art.palette,mmW,mmH);break;
     case 'svg':data=string(Engine.svg(art,art.palette,mmW,mmH));break;
     case 'png':data=await repeat();break;
     case 'cloth':data=await cloth();break;
     case 'zip':data=Pack.make(p,plan,await cloth(),await repeat());break;
   }
   output(slug(p)+ext,mime,data,share)
 }
 function setDraft(p){
   if(window.Native&&!Native.saveDraft(Project.to64(Project.encode(p))))throw Error('Could not save the draft. Save a project copy now.')
 }
 function draft(){const s=window.Native?.loadDraft();return s?Project.decode(Project.from64(s)):null}
 async function ice(){
   const r=await fetch('ice.tif');if(!r.ok)throw Error('Ice Plum could not be loaded.');
   return Project.newProject(Engine.tiff(new Uint8Array(await r.arrayBuffer())),'Ice Plum');
 }
 async function picture(file){
   let src=typeof file==='string'?file:URL.createObjectURL(file);
   try{
    const i=new Image();i.src=src;await i.decode();
    if(!i.naturalWidth||!i.naturalHeight||i.naturalWidth*i.naturalHeight>64000000)throw Error('Crop the image to under 64 megapixels.');
    const f=Math.min(1,2400/Math.max(i.naturalWidth,i.naturalHeight));
    return Fabric.scale(i,Math.max(1,Math.round(i.naturalWidth*f)),Math.max(1,Math.round(i.naturalHeight*f)));
   }finally{if(src.startsWith('blob:'))URL.revokeObjectURL(src)}
 }
 async function midnightPoms(){
   const tile=await picture('midnight-poms.png');
   const pixels=tile.getContext('2d').getImageData(0,0,tile.width,tile.height);
   const motif=Trace.convert(pixels,{mode:'color',colors:4,clean:0});
   // Four sets of nine small dogs in the standard 35 cm wrap repeat.
   const art=Trace.layout(motif,{w:2*motif.w,h:2*motif.h,columns:2,rows:2});
   const p=Project.newProject(art,'Midnight Poms');
   p.warp=art.palette[0];p.warpSpec='Deep spruce';
   p.weft=art.palette[3];p.weftSpec='Warm cream';
   p.notes='Keep the 36 small Pomeranians per 35 cm square. Please check the eyes, pale muzzles and stars on a woven swatch. The four artwork colors mark weave regions for two yarns.';
   return p;
 }
 async function angora(){
   const tile=await picture('optimal-angora-repeat.png');
   const pixels=tile.getContext('2d').getImageData(0,0,tile.width,tile.height);
   const art=Trace.convert(pixels,{mode:'color',colors:8,clean:0});
   const p=Project.newProject(art,'Angora Rabbit');
   p.mmH=p.mmW*art.h/art.w;
   p.ny=5*Math.round(p.ny*art.h/art.w/5);
   // Keep the middle shade on the same five-end diagonal as the other four.
   // Two rows use 3/5 lifts, three use 2/5, so the binding points line up at joins.
   p.bindings[2]={name:'Mixed 2/5 and 3/5',size:5,bits:'11000'+'10011'+'01100'+'11001'+'00110'};
   p.warp=art.palette[0];p.warpSpec='Midnight navy';
   p.weft=art.palette[art.palette.length-1];p.weftSpec='Warm ivory';
   return p;
 }
 async function open(file){
   if(file.size>64*1024*1024)throw Error('Open a file smaller than 64 MB.');
   let h=new Uint8Array(await file.slice(0,32).arrayBuffer()),name=file.name.replace(/\.[^.]+$/,'').slice(0,120)||'My design';
   const sig=String.fromCharCode(...h);
   const get=async()=>new Uint8Array(await file.arrayBuffer());
   if(sig.startsWith('OPTIMAL')||/\.optimal$/i.test(file.name))return Project.decode(await get());
   if(sig.startsWith('II*')||sig.startsWith('MM\x00*')||/\.tiff?$/i.test(file.name)){
     const art=Engine.tiff(await get());
     if(art.palette.length>8)throw Error('Use a TIFF with eight or fewer indexed colors, or import a PNG for color reduction.');
     const p=Project.newProject(art,name);
     if(/zones/i.test(name)&&art.w>=10&&art.h>=10){p.nx=art.w;p.ny=art.h}
     return p;
   }
   if(sig.startsWith('BM')&&h[28]===1){
     const {up,nx,ny}=Engine.readBmp(await get());
     const p=Project.newProject({a:up,w:nx,h:ny,palette:['#E7C977','#193354']},name);p.nx=nx;p.ny=ny;
     // Each pixel of an existing plan is already an individual crossing.
     p.bindings=[{size:1,bits:'0',name:'Weft up'},{size:1,bits:'1',name:'Warp up'}];
     return p;
   }
   try{return {image:await picture(file),name}}
   catch(e){throw Error('Use a photo, PNG, JPEG, WebP, SVG, an indexed TIFF, a 1-bit weave BMP or a saved .optimal project.')}
 }
 return {save,open,picture,draft,setDraft,ice,angora,midnightPoms,output,png};
})();
