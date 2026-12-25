/* Offline photo preparation. Coordinates describe the four *edges* of the
   chosen rectangle in the original frame. No smoothing of indexed regions. */
;(function(){
  'use strict';
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const frame=()=>[[0,0],[1,0],[1,1],[0,1]];
  const modes=['color','pencil','pattern'];
  const rotate=q=>q.map((_,i)=>{const [x,y]=q[(i+3)%4];return [1-y,x]});
  const turnBack=(x,y,n)=>n===0?[x,y]:n===1?[y,1-x]:n===2?[1-x,1-y]:[1-y,x];
  // Strictly convex clockwise polygon (the y axis points down). The area
  // floor avoids singular or nearly collapsed corners while dragging.
  function valid(q){
    if(!Array.isArray(q)||q.length!==4||q.some(p=>!Array.isArray(p)||p.length!==2||
      p.some(n=>!Number.isFinite(n)||n<0||n>1)))return false;
    return q.every(([x,y],i)=>{
      const [u,v]=q[(i+1)%4],[s,t]=q[(i+2)%4];
      return (u-x)*(t-y)-(v-y)*(s-x)>.0003 && Math.hypot(u-x,v-y)>.016;
    });
  }
  // Inverse sampling from a unit square into the photograph. Keeping the
  // quarter-turn in the matrix avoids a second full-resolution canvas.
  function plan(w,h,corners=frame(),n=0,limit=1800){
    if(!valid(corners))throw Error('Place the four dots around a larger patch of the drawing.');
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||
       !Number.isInteger(n)||n<0||n>3||!Number.isFinite(limit)||limit<1)
      throw Error('Choose a photo with usable dimensions.');
    const points=corners.map(([x,y])=>turnBack(x,y,n));
    const [[a,b],[c,d],[e,f],[g,k]]=points;
    const A=c-e,B=g-e,C=a-c+e-g,D=d-f,E=k-f,F=b-d+f-k;
    const den=A*E-D*B, u=(C*E-F*B)/den, v=(A*F-D*C)/den;
    const side=i=>{const [x,y]=points[i],[s,t]=points[(i+1)%4];return Math.hypot((s-x)*w,(t-y)*h)};
    const width=(side(0)+side(2))/2, height=(side(1)+side(3))/2;
    const scale=Math.min(1,Math.min(3000,Math.floor(limit))/Math.max(width,height));
    const W=Math.max(1,Math.round(width*scale)),H=Math.max(1,Math.round(height*scale));
    return {w:W,h:H,srcW:w,srcH:h,
      xx:w*(c-a+u*c)/W,xy:w*(g-a+v*g)/H,xc:w*a,
      yx:h*(d-b+u*d)/W,yy:h*(k-b+v*k)/H,yc:h*b,
      zx:u/W,zy:v/H};
  }
  function resample(src,p,out=new Uint8ClampedArray(p.w*p.h*4)){
    const {w,h,srcW:W,srcH:H,xx,xy,xc,yx,yy,yc,zx,zy}=p;
    if(src.length!==4*W*H||out.length!==4*w*h)throw Error('Check the size of the photo.');
    for(let y=0,i=0;y<h;y++){
      const x0=xx*.5+(y+.5)*xy+xc,y0=yx*.5+(y+.5)*yy+yc,z0=1+zx*.5+(y+.5)*zy;
      for(let x=0;x<w;x++,i+=4){
        const inv=1/(z0+x*zx);
        const sx=clamp((x0+x*xx)*inv-.5,0,W-1),sy=clamp((y0+x*yx)*inv-.5,0,H-1);
        const left=sx|0,top=sy|0,dx=sx-left,dy=sy-top;
        const a=(top*W+left)*4,b=a+(left<W-1?4:0),line=top<H-1?4*W:0;
        for(let c=0;c<4;c++)out[i+c]=(1-dy)*(src[a+c]*(1-dx)+src[b+c]*dx)+
          dy*(src[line+a+c]*(1-dx)+src[line+b+c]*dx);
      }
    }
    return out;
  }
  // Estimate illumination with a coarse map of near-white quantiles. Permit
  // gentle changes across a sheet but don't brighten a large black motif to
  // white. Fabric mode applies one bounded multiplier to all RGB channels.
  function clean(data,w,h,mode='color'){
    if(!modes.includes(mode)||data.length!==w*h*4)throw Error('Check the photo settings.');
    if(mode==='color')return data;
    const pencil=mode==='pencil', span=pencil?22:9;
    const nx=clamp(Math.round(w*span/Math.max(w,h)),1,w),ny=clamp(Math.round(h*span/Math.max(w,h)),1,h);
    const bg=new Float32Array(nx*ny), hist=new Uint32Array(256);
    const lum=i=>(54*data[i]+183*data[i+1]+19*data[i+2]+128)>>8;
    let peak=0;
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      const a=Math.floor(x*w/nx),b=Math.floor((x+1)*w/nx),c=Math.floor(y*h/ny),d=Math.floor((y+1)*h/ny);
      hist.fill(0);
      for(let j=c;j<d;j++)for(let i=a;i<b;i++)hist[lum(4*(j*w+i))]++;
      let left=Math.ceil(.08*(b-a)*(d-c)),t=255;
      while(t>0&&(left-=hist[t])>0)t--;
      bg[y*nx+x]=t;peak=Math.max(peak,t);
    }
    const sorted=bg.slice().sort();
    const target=sorted[Math.floor(.88*sorted.length)];
    for(let j=0;j<ny*nx;j++)bg[j]=Math.max(bg[j],peak*.44,
      j>=nx?bg[j-nx]-14:0,j%nx?bg[j-1]-14:0);
    for(let j=bg.length-1;j>=0;j--)bg[j]=Math.max(bg[j],
      j<bg.length-nx?bg[j+nx]-14:0,j%nx<nx-1?bg[j+1]-14:0);
    const row=new Float32Array(nx),xindex=new Uint8Array(w),fraction=new Float32Array(w);
    for(let x=0;x<w;x++){
      const u=clamp((x+.5)*nx/w-.5,0,nx-1);xindex[x]=u|0;fraction[x]=u-xindex[x];
    }
    for(let y=0,i=0;y<h;y++){
      const v=clamp((y+.5)*ny/h-.5,0,ny-1),j=v|0,a=j*nx,b=Math.min(j+1,ny-1)*nx;
      for(let x=0;x<nx;x++)row[x]=bg[a+x]+(v-j)*(bg[b+x]-bg[a+x]);
      for(let x=0;x<w;x++,i+=4){
        const u=xindex[x],white=row[u]+fraction[x]*(row[Math.min(u+1,nx-1)]-row[u]);
        if(pencil){
          const mark=Math.max(0,1-lum(i)/Math.max(60,white));
          data[i]=data[i+1]=data[i+2]=255-Math.max(0,mark-.02)*400;
        }else{
          const gain=clamp((target+16)/(white+16),.88,1.24);
          for(let ch=0;ch<3;ch++)data[i+ch]*=gain;
        }
      }
    }
    return data;
  }

  function render(src,q,n,mode,limit){
    const {width:w,height:h}=src, p=plan(w,h,q,n,limit);
    const dest=document.createElement('canvas');dest.width=p.w;dest.height=p.h;
    const g=dest.getContext('2d',{willReadFrequently:true});
    const full=q.every(([x,y],i)=>x===+(i===1||i===2)&&y===+(i>=2));
    if(full){
      g.fillStyle='#fff';g.fillRect(0,0,p.w,p.h);
      g.save();g.imageSmoothingQuality='high';
      g.translate(p.w/2,p.h/2);g.rotate(n*Math.PI/2);
      const W=n%2?p.h:p.w,H=n%2?p.w:p.h;
      g.drawImage(src,-W/2,-H/2,W,H);g.restore();
      if(mode==='color')return dest;
    }
    const pixels=full?g.getImageData(0,0,p.w,p.h):g.createImageData(p.w,p.h);
    if(!full){
      const data=src.getContext('2d').getImageData(0,0,w,h).data;
      for(let i=0;i<data.length;i+=4)if(data[i+3]!==255){
        const a=data[i+3]/255;
        for(let c=0;c<3;c++)data[i+c]=255-(255-data[i+c])*a;
        data[i+3]=255;
      }
      resample(data,p,pixels.data);
    }
    clean(pixels.data,p.w,p.h,mode);g.putImageData(pixels,0,0);return dest;
  }

  function mount(container,src,options={}){
    let n=[0,1,2,3].includes(options.turn)?options.turn:0;
    let q=valid(options.corners)?options.corners.map(p=>p.slice()):frame();
    let mode=modes.includes(options.mode)?options.mode:'color',editing=false,drag=null;
    const box=document.createElement('div');box.className='prepare-photo';
    const labels=['Artwork','Pencil','Fabric'];
    const names=['top left','top right','bottom right','bottom left'];
    box.innerHTML='<div class="ph-modes" role="group" aria-label="Photo treatment">'+modes.map((m,i)=>
      '<button type="button" data-photo="'+m+'">'+labels[i]+'</button>').join('')+'</div>'+
      '<p class="ph-hint"></p><div class="ph-frame"><div class="ph-layer">'+
      '<canvas aria-label="Corrected photo preview"></canvas>'+
      names.map((s,i)=>'<button type="button" class="ph-dot" data-corner="'+i+'" aria-label="Move '+s+' corner"></button>').join('')+
      '</div></div><div class="ph-tools"><button type="button" data-photo="crop">Adjust corners</button>'+
      '<button type="button" data-photo="rotate">Rotate 90°</button><button type="button" data-photo="reset">Reset</button></div>';
    container.replaceChildren(box);
    const el=k=>box.querySelector(k),canvas=el('canvas'),layer=el('.ph-layer');
    const dots=Array.from(box.querySelectorAll('.ph-dot')),crop=el('[data-photo="crop"]');
    const read=(limit=1800)=>render(src,q,n,mode,limit);
    let base;
    function overlay(){
      const {width:w,height:h}=canvas,ctx=canvas.getContext('2d');
      ctx.drawImage(base,0,0,w,h);
      if(!editing)return;
      ctx.beginPath();ctx.rect(0,0,w,h);
      for(let i=0;i<4;i++){
        const [a,b]=q[i],dot=dots[i];
        dot.style.left=(a*100)+'%';dot.style.top=(b*100)+'%';
        if(!i)ctx.moveTo(a*w,b*h);else ctx.lineTo(a*w,b*h);
      }
      ctx.closePath();ctx.fillStyle='rgba(9,29,45,.52)';ctx.fill('evenodd');
      ctx.strokeStyle='#18564c';ctx.lineWidth=Math.max(w,h)/115;ctx.stroke();
      ctx.strokeStyle='#fff7d1';ctx.lineWidth=Math.max(w,h)/270;ctx.stroke();
    }
    function paint(){
      drag=null;
      const w=src.width,h=src.height;
      // A reduced preview keeps the handle response independent of source size.
      const scale=Math.min(1,900/Math.max(w,h));
      const reduced=document.createElement('canvas');
      reduced.width=Math.max(1,Math.round(w*scale));reduced.height=Math.max(1,Math.round(h*scale));
      const c=reduced.getContext('2d',{willReadFrequently:true});
      c.imageSmoothingQuality='high';c.drawImage(src,0,0,reduced.width,reduced.height);
      base=editing?render(reduced,frame(),n,'color',900):render(reduced,q,n,mode,900);
      canvas.width=base.width;canvas.height=base.height;
      layer.style.width='min(100%, '+(base.width/base.height*36)+'vh)';
      for(const b of dots)b.hidden=!editing;
      for(const m of modes){
        const b=el('[data-photo="'+m+'"]');
        b.classList.toggle('on',mode===m);b.setAttribute('aria-pressed',String(mode===m));
      }
      const tips={color:'Keep the original colors. Use this for clean artwork or a generated image.',
        pencil:'Lighten the paper and strengthen faint strokes. Keep shadows outside the corners.',
        pattern:'Reduce uneven lighting. Frame one flat repeat, avoiding seams and folds.'};
      el('.ph-hint').textContent=editing?'Drag each dot to a corner of the paper or pattern. Preview to straighten the shape.':tips[mode];
      crop.textContent=editing?'Preview':'Adjust corners';crop.classList.toggle('primary',editing);
      crop.setAttribute('aria-pressed',String(editing));
      overlay();
    }
    function move(i,x,y){
      const next=q.slice();
      next[i]=[clamp(x,0,1),clamp(y,0,1)];
      if(valid(next)){q=next;overlay()}
    }
    for(const [i,dot] of dots.entries()){
      dot.onpointerdown=e=>{
        if(!editing||drag)return;
        const r=layer.getBoundingClientRect();
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,point:q[i],w:r.width,h:r.height};
        dot.setPointerCapture(e.pointerId);e.preventDefault();
      };
      dot.onpointermove=e=>{
        if(!drag||e.pointerId!==drag.id)return;
        move(i,drag.point[0]+(e.clientX-drag.x)/drag.w,drag.point[1]+(e.clientY-drag.y)/drag.h);
      };
      dot.onpointerup=dot.onpointercancel=dot.onlostpointercapture=e=>{
        if(drag&&e.pointerId===drag.id)drag=null;
      };
      dot.onkeydown=e=>{
        const step=({ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]})[e.key];
        if(!step)return;
        e.preventDefault();move(i,q[i][0]+step[0]*.005,q[i][1]+step[1]*.005);
      };
    }
    box.onclick=e=>{
      const k=e.target.dataset.photo;if(!k)return;
      if(k==='crop')editing=!editing;
      else if(k==='rotate'){q=rotate(q);n=(n+1)%4}
      else if(k==='reset'){q=frame();n=0;editing=false}
      else if(modes.includes(k)){mode=k;editing=false}
      paint();
    };
    paint();
    return {read,mode:()=>mode,state:()=>({turn:n,corners:q.map(p=>p.slice()),mode}),
      destroy:()=>{box.remove();base=drag=null}};
  }
  const Photo={plan,valid,rotate,frame,resample,clean,mount};
  if(typeof module!=='undefined'&&module.exports)module.exports=Photo;
  if(typeof window!=='undefined')window.Photo=Photo;
})();
