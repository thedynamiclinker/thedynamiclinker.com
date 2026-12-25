'use strict';
const Fabric=(()=>{
 const rgb=c=>c.slice(1).match(/../g).map(v=>parseInt(v,16)),mod=(v,m)=>((v%m)+m)%m;
 function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
 function put(ctx,w,h,fn){
   const f=ctx.createImageData(w,h);fn(f.data);ctx.putImageData(f,0,0);
 }
 function map(art){
   const {a,w,h}=art,c=canvas(w,h),pal=art.palette.map(rgb);
   put(c.getContext('2d'),w,h,d=>{
    for(let i=0,j=0;i<a.length;i++){let color=pal[a[i]];d[j++]=color[0];d[j++]=color[1];d[j++]=color[2];d[j++]=255}
   });
   return c;
 }
 function swatch(p,plan,back=false,lift=false){
   const {nx:w,ny:h,up}=plan,c=canvas(w,h),warp=rgb(p.warp),weft=rgb(p.weft);
   const cols=Array.from({length:26},(_,k)=>{
     let q=(back?25-k:k)/25;
     // Emphasize the dominant face while showing the actual 5 by 5 mix.
     q=q*q/(q*q+(1-q)*(1-q));
     return warp.map((v,j)=>Math.round(v*q+weft[j]*(1-q)));
   });
   const rows=new Uint8Array(up.length);
   if(!lift)for(let y=0;y<h;y++)for(let x=0,t=y*w;x<w;x++){
     rows[t+x]=up[t+(x+w-2)%w]+up[t+(x+w-1)%w]+up[t+x]+up[t+(x+1)%w]+up[t+(x+2)%w];
   }
   put(c.getContext('2d'),w,h,d=>{
     for(let y=0;y<h;y++)for(let x=0;x<w;x++){
       const i=y*w+x,j=4*(y*w+(back?w-1-x:x)),on=up[i]!==+back;
       if(lift)d[j]=d[j+1]=d[j+2]=on?12:255;
       else{
         const n=rows[i]+rows[((y+h-1)%h)*w+x]+rows[((y+h-2)%h)*w+x]+rows[((y+1)%h)*w+x]+rows[((y+2)%h)*w+x];
         for(let k=0;k<3;k++)d[j+k]=.81*cols[n][k]+.19*(on?warp:weft)[k];
       }
       d[j+3]=255;
     }
   });
   return c;
 }
 function threads(c,p,plan,back,lift,x0,y0,spanX,spanY){
   const {nx,ny,up}=plan,ctx=c.getContext('2d'),w=c.width,h=c.height,warp=rgb(p.warp),weft=rgb(p.weft);
   const get=(x,y)=>up[mod(y,ny)*nx+mod(back?nx-1-x:x,nx)]!==+back;
   const glow=v=>.52+.62*Math.sqrt(Math.max(0,4*v*(1-v)))+.062*Math.sin(6.28*v)+.03*Math.cos(39*v);
   let xx=Array.from({length:w},(_,x)=>{let u=x0+(x+.5)*spanX/w,t=Math.floor(u);return [t,u-t,glow(u-t)]});
   put(ctx,w,h,d=>{
     let k=0;
     for(let y=0;y<h;y++){
       const v=y0+(y+.5)*spanY/h,j=Math.floor(v),b=v-j,fy=glow(b);
       for(let x=0;x<w;x++){
         const [i,a,fx]=xx[x],isWarp=get(i,j);
         if(lift){let tone=(a<.036||b<.036)?(isWarp?64:190):isWarp?12:255;d[k++]=tone;d[k++]=tone;d[k++]=tone}
         else{
           const t=isWarp?b:a,first=isWarp?get(i,j-1):!get(i-1,j),last=isWarp?get(i,j+1):!get(i+1,j);
           const q=(isWarp?fx:fy)*(1-(first?0:.48*(1-t)**5)-(last?0:.48*t**5)),col=isWarp?warp:weft;
           d[k++]=q*col[0];d[k++]=q*col[1];d[k++]=q*col[2];
         }
         d[k++]=255;
       }
     }
   })
 }
 function scale(src,w,h){const c=canvas(w,h),g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(src,0,0,w,h);return c}
 function preview(p,plan){
   const r=p.mmW/p.mmH,w=Math.max(1,Math.round(1200*Math.min(1,r))),h=Math.max(1,Math.round(1200*Math.min(1,1/r)));
   return scale(swatch(p,plan),w,h);
 }
 // All geometry and touch positions are expressed in repeat coordinates.
 class Surface{
   constructor(c,handle){
     this.c=c;this.handler=handle;this.cx=.5;this.cy=.5;this.zoom=1;this.back=false;this.mode='art';this.pending=false;
     this.at={x:.2886,y:.3514};this.points=new Map();this.pan=true;
     for(const ev of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'])c.addEventListener(ev,e=>this.pointer(e));
     this.observer=new ResizeObserver(()=>this.request());this.observer.observe(c);
   }
   setInteractive(enabled){
     if(this.interactive===enabled)return;
     this.interactive=enabled;
     if(this.drag==='paint')this.handler('cancel');
     for(const id of this.points.keys())if(this.c.hasPointerCapture(id))this.c.releasePointerCapture(id);
     this.points.clear();this.drag=null;this.tapped=false;
   }
   invalidate(){this.img=null}
   request(){if(this.pending)return;this.pending=true;requestAnimationFrame(()=>{this.pending=false;if(this.p)this.draw()})}
   set(p,plan,mode,back){
     if(this.mode!==mode||this.back!==back||this.plan!==plan||this.p!==p)this.invalidate();
     if(back!==this.back)this.cx=1-this.cx;
     this.p=p;this.plan=plan;this.mode=mode;this.back=back;this.request()
   }
   geo(){
     const w=this.c.clientWidth,h=this.c.clientHeight;
     let aspect=Math.min(18,Math.max(1/18,this.p.mmW/this.p.mmH)),W=Math.min(w,h*aspect)*this.zoom,H=W/aspect;
     return {w,h,W,H,x:this.cx-w/(2*W),y:this.cy-h/(2*H)};
   }
   draw(){
     let {w,h,W,H,x,y}=this.geo();if(w<2||h<2)return;
     const c=this.c,dpr=Math.min(2,devicePixelRatio||1,1400/Math.max(w,h));
     let cw=Math.round(w*dpr),ch=Math.round(h*dpr);if(c.width!==cw)c.width=cw;if(c.height!==ch)c.height=ch;
     const g=c.getContext('2d'),lift=this.mode==='lift',fine=this.mode!=='art'&&Math.min(W/this.plan.nx,H/this.plan.ny)>(lift?4:2.5);
     if(fine)threads(c,this.p,this.plan,this.back,lift,x*this.plan.nx,y*this.plan.ny,w/W*this.plan.nx,h/H*this.plan.ny);
     else{
       if(!this.img)this.img=this.mode==='art'?map(this.p.art):swatch(this.p,this.plan,this.back,lift);
       g.imageSmoothingEnabled=!lift&&W<this.img.width;g.imageSmoothingQuality='medium';
       for(let j=Math.floor(y);j<Math.ceil(y+h/H);j++)for(let i=Math.floor(x);i<Math.ceil(x+w/W);i++){
         let a=Math.round((i-x)*W*cw/w),b=Math.round((j-y)*H*ch/h);
         let u=Math.round((i+1-x)*W*cw/w),v=Math.round((j+1-y)*H*ch/h);
         if(u>a&&v>b)g.drawImage(this.img,a,b,u-a,v-b);
       }
     }
     if(this.showGrid){
       g.save();g.strokeStyle='#ffffffcf';g.lineWidth=dpr*1.1;g.setLineDash([5*dpr,4*dpr]);g.beginPath();
       for(let j=Math.ceil(y);j<=y+h/H;j++){let v=(j-y)*H*ch/h;g.moveTo(0,v);g.lineTo(cw,v)}
       for(let i=Math.ceil(x);i<=x+w/W;i++){let u=(i-x)*W*cw/w;g.moveTo(u,0);g.lineTo(u,ch)}
       g.stroke();g.restore();
     }
     const mark=document.getElementById('mark');
     let a=this.back?1-this.at.x:this.at.x,b=this.at.y;a+=Math.round(this.cx-a);b+=Math.round(this.cy-b);
     mark.style.left=(a-x)*W+'px';mark.style.top=(b-y)*H+'px';mark.style.display=this.cross?'grid':'none';
     document.getElementById('fit').textContent=(+this.zoom.toFixed(1))+'×';
   }
   magnify(z,center=false){
    this.zoom=Math.min(160,Math.max(.5,z));
    if(center){this.cx=this.back?1-this.at.x:this.at.x;this.cy=this.at.y}
    this.request()
   }
   home(z=1){this.cx=.5;this.cy=.5;this.magnify(z)}
   coord(p){const g=this.geo(),x=g.x+p.x/g.W,y=g.y+p.y/g.H;return {x:this.back?1-x:x,y}}
   pointer(e){
    if(!this.interactive||!this.p)return;e.preventDefault();
    const c=this.c,r=c.getBoundingClientRect(),a={x:e.clientX-r.left,y:e.clientY-r.top},id=e.pointerId,pts=this.points;
    const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    if(e.type==='pointerdown'){
      c.setPointerCapture(id);pts.set(id,a);this.tapped=false;
      if(pts.size===1){this.start=a;this.tapped=true;this.drag=this.pan?'pan':'paint';if(this.drag==='paint')this.handler('start',this.coord(a))}
      else{
        if(this.drag==='paint')this.handler('cancel');
        this.drag='pinch';
      }
      return;
    }
    if(!pts.has(id))return;
    let last=pts.get(id);
    if(e.type!=='pointermove'){
      if(this.drag==='paint')this.handler(e.type==='pointerup'?'end':'cancel',this.coord(a));
      if(this.drag==='pan'&&this.tapped&&e.type==='pointerup')this.handler('tap',this.coord(a));
      pts.delete(id);this.drag=pts.size?'pan':null;this.tapped=false;return
    }
    if(dist(a,this.start)>4)this.tapped=false;
    let g=this.geo();
    if(pts.size===2){
      const b=Array.from(pts.entries()).find(([k])=>k!==id)[1];
      const ux=g.x+(last.x+b.x)/(2*g.W),uy=g.y+(last.y+b.y)/(2*g.H);
      this.magnify(this.zoom*dist(a,b)/Math.max(1,dist(last,b)));
      const n=this.geo();
      this.cx=ux-((a.x+b.x)/2-g.w/2)/n.W;this.cy=uy-((a.y+b.y)/2-g.h/2)/n.H;
    }else if(this.drag==='pan'&&!this.tapped){
      this.cx-=(a.x-last.x)/g.W;this.cy-=(a.y-last.y)/g.H;
    }else if(this.drag==='paint')this.handler('move',this.coord(a));
    pts.set(id,a);this.request()
   }
 }
 return {canvas,scale,map,swatch,threads,preview,Surface,mod}
})();
