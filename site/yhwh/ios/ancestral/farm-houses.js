/* Walkable cutaway floors. Coordinates in art pixels, measured at a person's feet.
   Bake the architecture once on entry. Only small effects need per-frame work.
   The same plan places the furniture and its solid footprint. */
'use strict';
window.FarmHouses=(()=>{
  const ink='#472736',wood='#85412d',cedar='#b96734',honey='#e89b48',gold='#ffcf72',linen='#fff1c7';
  const shade='rgba(65,25,52,.23)',blue='#315271',aqua='#46aaa5',mint='#8ddfaa';
  const planks=['#db8e4e','#e69b55','#e39754','#e9a361'];
  const rose=['#773652','#bb4865','#ea7490','#ffafb4'];
  const teal=['#244459','#286e7a','#3f9d96','#8bdabc'];
  const violet=['#473261','#73529a','#a684cb','#d8c7fb'];
  const sizes={rabbit:[720,336],upstairs:[864,296]};
  const labels={rabbit:'Yayayay House',upstairs:'Upstairs'};
  const point=(x,y)=>({x,y});
  const box=(x,y,w,h)=>({x,y,w,h});
  const noise=(x,y)=>FarmArt.noise(x,y);
  // Share the illustrated sprites with the walls and close-up viewer.
  const insets={
    parents:[
      ['paint',228,17,8,11],
      ['hands',237,32,8,11],
      ['dollhouse',553,79,35,25],
      ['advent',483,114,16,25],
      ['flower',447,147,18,27],
      ['mom',596,117,16,16],
      ['harry',531,236,15,7],
      ['carving',550,283,22,26]
    ],
    'parents-loft':[
      ['books-top',14,36,54,10],['books-base',14,49,54,9],
      ['tv-dvd',174,25,9,8],['tv-discs',174,43,9,8],['tv-ps2',192,47,21,5],
      ['left-games',238,15,38,43],['right-games',332,15,38,43],
      ['chest',292,27,22,16],['sail',375,31,19,24],['wave',12,86,44,19],
      ['barn',63,69,28,23],['posters',374,110,16,15]
    ]
  };
  function paintInsets(d,items,view){
    const {a:scale,e:left,f:top}=view;
    for(const item of items){
      const [name,x,y,w,h]=item;
      if(x*scale+left>=d.canvas.width||(x+w)*scale+left<=0||
         y*scale+top>=d.canvas.height||(y+h)*scale+top<=0)continue;
      d.drawImage(FarmLoftArt.get(name,scale-1),x,y,w,h);
    }
  }
  // For objects without a matching close-up, refine stepped outlines on
  // the original pixel grid. Borrow colours only from connected edges.
  // Keep flat tiles flat and isolated pixels (handles, lights) intact.
  function refine(plan,n){
    const w=plan.width,h=plan.height,stride=w*n;
    const art=document.createElement('canvas');art.width=stride;art.height=h*n;
    const pen=art.getContext('2d');
    const src=new Uint32Array(plan.getContext('2d').getImageData(0,0,w,h).data.buffer);
    const pixels=pen.createImageData(stride,h*n),dst=new Uint32Array(pixels.data.buffer);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x,k=(y*stride+x)*n,m=src[i];
      const t=y?src[i-w]:m,b=y+1<h?src[i+w]:m;
      const l=x?src[i-1]:m,r=x+1<w?src[i+1]:m;
      const edge=t!==b&&l!==r;
      const tl=edge&&t===l,tr=edge&&t===r,bl=edge&&b===l,br=edge&&b===r;
      const last=k+stride*(n-1);
      dst[k]=tl?t:m;dst[k+n-1]=tr?t:m;
      dst[last]=bl?b:m;dst[last+n-1]=br?b:m;
      if(n===3){
        dst[k+stride+1]=m;
        dst[k+1]=(tl&&m!==src[i-w+1]||tr&&m!==src[i-w-1])?t:m;
        dst[last+1]=(bl&&m!==src[i+w+1]||br&&m!==src[i+w-1])?b:m;
        dst[k+stride]=(tl&&m!==src[i+w-1]||bl&&m!==src[i-w-1])?l:m;
        dst[k+stride+2]=(tr&&m!==src[i+w+1]||br&&m!==src[i-w+1])?r:m;
      }
    }
    pen.putImageData(pixels,0,0);
    return art;
  }
  function make(id,time){
    if(FarmWilmingtonVisit.atHouse(id)&&FarmWilmingtonVisit.visiting(time))time=FarmWilmingtonVisit.local(time);
    const [w,h]=sizes[id]||FarmWilmington.sizes[id],name=labels[id]||FarmWilmington.labels[id],bounds={x:8,y:36,w:w-16,h:h-48};
    // Breakfast overlaps the last 15 minutes of Luna's bedtime. Let Ramya
    // sleep in without switching the TV or the bedside lamps back on.
    const watching=time.bedtime&&!time.sleep&&!time.breakfast&&!time.lightsOut;
    const lampsOff=time.bedtime||time.sleep||time.breakfast;
    const blocks=[],targets=[],spots={},seats=[],zones=[],motion=[],fronts=[];
    const actions=new Map();
    function use(key,clock){
      const action=actions.get(key);
      if(!action)return false;
      action(clock);
      return true;
    }
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d'),p=FarmArt.brush(ctx),{rect:r,ellipse:e,poly:f}=p;
    function block(key,x,y,w,h){blocks.push({key,x,y,w,h});}
    // Keep the lower half of a walker behind a tall piece of furniture
    // without redrawing the whole room when the player moves.
    function front(x,y,w,h){fronts.push({x,y,w,h});}
    function area(name,x,y,w,h){zones.push({name,x,y,w,h});}
    function roomAt(x,y){
      return zones.find(z=>x>=z.x&&x<z.x+z.w&&y>=z.y&&y<z.y+z.h)?.name||name;
    }
    function portal(key,x,y,label,to,dir,ax,ay,hitbox){
      targets.push({kind:'portal',id:key,x,y,label,to,dir,arrival:point(ax,ay),hitbox});
    }
    function look(key,x,y,label,text,hitbox){
      targets.push({kind:'look',id:key,x,y,label,text,hitbox});
    }
    function frame(x,y,w,h,fill,edge=ink){
      r(x,y,w,h,edge);r(x+1,y+1,w-2,h-2,fill);
    }
    function beam(x,y,w,h){
      frame(x,y,w,h,wood);r(x+1,y+1,w-2,1,honey);
      if(h>w)r(x+1,y+1,1,h-2,cedar);
    }
    function wall(x,y,w,h){
      block('wall',x,y,w,h);r(x+2,y+1,w,h+3,shade);beam(x,y-4,w,h+4);
      if(w>h)for(let i=x+2;i<x+w-5;i+=16)r(i,y-2,5,1,cedar);
      else for(let i=y;i<y+h-5;i+=16)r(x+1,i,2,1,ink);
    }
    function threshold(x,y,w=32){
      r(x-w/2,y-2,w,7,wood);r(x-w/2,y-1,w,4,honey);r(x-w/2,y-1,w,1,gold);
      for(let i=x-w/2;i<=x+w/2;i+=w){beam(i-3,y-7,6,12);r(i-2,y-5,4,2,honey);}
    }
    function woodFloor(x,y,w,h){
      r(x,y,w,h,'#af603c');
      for(let j=0;j<h;j+=8){
        r(x,y+j,w,Math.min(h-j,7),planks[(j>>3)%4]);r(x,y+j,w,1,'#f6b76e');
        for(let i=(j%16?10:30);i<w-2;i+=40){
          r(x+i,y+j,1,Math.min(h-j,7),'#b56b41');r(x+i+1,y+j,1,Math.min(h-j,7),'#f3b46a');
          if(i+15>=w||j+6>=h)continue;
          const n=noise(i,j);r(x+i+5,y+j+2+n%4,6+n%5,1,'#d6874c');
          if(n%2)r(x+i+8,y+j+2,3,1,'#f5b26e');
        }
      }
    }
    function paper(x,w,color='#efb568',stripe='#da9858'){
      r(x,4,w,32,color);
      for(let i=x+2;i<x+w-3;i+=6){
        r(i,8,1,23,stripe);r(i+2,14,1,2,stripe);r(i+2,26,1,2,stripe);
      }
      beam(x,31,w,5);r(x,36,w,3,shade);
    }
    function tile(x,y,w,h,colors){
      r(x,y,w,h,colors[0]);
      for(let j=1;j<h;j+=10)for(let i=1;i<w;i+=10){
        r(x+i,y+j,Math.min(w-i,9),Math.min(h-j,9),colors[1+((i+j)%20===2?1:0)]);
        r(x+i,y+j,Math.min(w-i,9),1,'#ffffff44');
      }
    }
    function windowAt(x,curtain=teal){
      frame(x-15,9,31,21,'#e89648');r(x-13,11,27,17,time.night?'#334179':'#61bde2');
      r(x-13,19,27,9,time.night?'#414f8d':'#a1e1ed');
      for(let i=-12;i<12;i+=4){
        const n=noise(i,x)%5;
        r(x+i,23+n,4,5-n,time.night?'#283452':'#68ad59');
        r(x+i,22+n,3,2,time.night?'#3e5083':'#93d765');
        r(x+i,12+n,2,1,time.night?'#f9edbf':'#dbfcfa');
      }
      r(x,11,1,17,gold);r(x-12,18,24,1,gold);
      for(const off of [-16,11]){
        frame(x+off,8,7,22,curtain[1],curtain[0]);
        r(x+off+1,9,2,19,curtain[2]);r(x+off+4,9,1,19,curtain[2]);
        r(x+off,20,7,2,gold);r(x+off,8,7,1,curtain[3]);
      }
      r(x-18,7,37,2,wood);r(x-17,7,34,1,gold);
      frame(x-17,28,35,4,honey);r(x-16,29,31,1,gold);
    }
    function picture(x,y,pink=false){
      frame(x-10,y,21,16,honey);r(x-8,y+2,17,12,pink?'#654484':'#489cb7');
      e(x+3,y+6,3,3,'#ffdf82');
      f([[x-8,y+11],[x-4,y+5],[x+2,y+11],[x+7,y+8],[x+9,y+14],[x-8,y+14]],pink?'#d57ba8':'#427b58');
      r(x-8,y+12,17,2,pink?'#98b3de':'#80b655');
    }
    function rug(x,y,w,h,colors=teal){
      const [rim,main,body,shine]=colors;
      r(x+1,y+1,w,h+1,shade);
      for(let i=1;i<w;i+=3){r(x+i,y-2,1,2,linen);r(x+i,y+h,1,2,linen);}
      frame(x,y,w,h,body,rim);frame(x+2,y+2,w-4,h-4,main,shine);
      for(let i=5;i<w-4;i+=6)for(const j of [4,h-6])r(x+i,y+j,2,2,body);
      for(let j=8;j<h-7;j+=6)for(let i=6+(j%4);i<w-5;i+=8)r(x+i,y+j,2,1,body);
      const cx=x+(w>>1),cy=y+(h>>1);
      for(let n=0;n<Math.floor(w/2)-8;n+=18)for(const k of n?[n,-n]:[0]){
        const a=cx+k;
        f([[a-7,cy],[a,cy-7],[a+7,cy],[a,cy+7]],shine);
        f([[a-5,cy],[a,cy-5],[a+5,cy],[a,cy+5]],rim);
        r(a-2,cy-1,3,3,gold);
      }
    }
    function shadow(x,y,w,h){r(x+2,y+1,w+1,h+2,shade);}
    function prop(key,x,y,w,h,saveKey){
      const c=FarmArt.stamp(key);
      if(window.FarmMaterials?.stamp(key,x,y,c,saveKey)===false)return;
      if(w)block(key,x-(w>>1),y-h,w,h);
      e(x,y,Math.floor(c.width*.45),2,shade);
      ctx.drawImage(c,x-(c.width>>1),y-c.height+1);
    }
    function phone(x,y){
      prop('phone',x,y,18,11);
      targets.push({kind:'phone',id:'phone',x,y:y+6,label:'House phone',hitbox:box(x-12,y-22,24,24)});
    }
    function planter(x,y){
      prop('pot',x,y,12,6);
      for(const [dx,dy] of [[1,-20],[5,-17],[-4,-16]]){
        e(x+dx,y+dy,2,2,'#d33c60');r(x+dx-1,y+dy-1,2,2,'#ff8a80');r(x+dx,y+dy,1,1,gold);
      }
    }
    function mats(x,y){
      r(x-18,y-7,36,13,wood);frame(x-17,y-7,34,11,'#b95639','#f9ba67');
      for(let dx=-13;dx<14;dx+=4)r(x+dx,y-3,2,2,gold);
    }
    function exit(x,label='Homestead lane'){
      const y=h-12;
      mats(x,y-5);r(x-15,y,30,11,ink);r(x-14,y+1,28,3,honey);r(x-14,y+5,28,3,cedar);
      f([[x-4,y-10],[x+4,y-10],[x,y-6]],linen);
      portal('exit',x,y-4,label,'outside','down',x,y-21,box(x-18,y-13,36,24));
    }
    function stairs(x,y,to,up,key='stairs',label=up?'Upstairs':'Downstairs'){
      block('stairs',x-22,y-39,44,37);
      front(x-22,y,44,44);
      shadow(x-22,y-35,44,35);r(x-22,y-44,44,43,ink);
      for(let i=0;i<9;i++){
        const yy=y-39+i*4;
        r(x-17,yy,34,4,up?wood:'#63332f');r(x-17,yy,34,2,up?honey:cedar);
        r(x-17,yy,34,1,up?gold:honey);r(x-9,yy,18,3,up?'#a63b46':'#773555');
        r(x-8,yy,16,1,up?'#ee8067':'#bb5264');
      }
      for(const j of [-22,16]){
        beam(x+j,y-47,6,46);for(let i=0;i<3;i++)frame(x+j-1,y-49+19*i,8,6,honey);
      }
      frame(x-6,y-36,13,12,blue);r(x,y-34,1,8,linen);
      for(let i=0;i<4;i++){
        const yy=y+(up?-34+i:-27-i);r(x-i,yy,1,1,linen);r(x+i,yy,1,1,linen);
      }
      portal(key,x,y+3,label,to,'up',x,y+14,box(x-23,y-49,46,50));
    }
    function gardenDoor(x){
      frame(x-20,5,41,31,wood);
      for(const i of [-17,1]){
        frame(x+i,8,16,26,aqua);r(x+i+2,10,12,16,time.night?'#303958':'#8fdfee');
        for(let j=0;j<12;j++)r(x+i+2+j,20+noise(i,j)%4,1,6-noise(i,j)%4,time.night?'#29615e':'#64b444');
        r(x+i+7,10,2,16,teal[0]);r(x+i+2,17,12,1,teal[0]);r(x+i+2,28,12,3,teal[1]);
        r(x+(i<0?-4:3),24,2,2,gold);
      }
      mats(x,44);f([[x-4,45],[x+4,45],[x,41]],linen);
      portal('yard',x,43,'Backyard','yard','up',x,60,box(x-20,5,41,45));
    }
    function books(x,y,n){
      const spines=['#db5e47','#e59539','#7965a7','#387979','#579645','#ce4556','#57b3a3','#657cc0'];
      block('bookcase',x,y-13,30*n,14);shadow(x,y-9,n*30,10);
      front(x,y,n*30,40);
      for(let k=x;k<x+30*n;k+=30){
        frame(k,y-38,30,39,wood);r(k+2,y-36,26,34,'#462635');
        for(let j=0;j<3;j++){
          const foot=y-4-j*11;
          for(let i=k+3;i<k+27;){
            const a=noise(i,foot),h=5+a%5,w=2+a%3;
            r(i,foot-h,w-1,h,spines[a%8]);r(i,foot-h,w-1,1,'#ffe39991');
            r(i,foot-3,w-1,1,gold);i+=w;
          }
          r(k+1,foot,28,2,cedar);r(k+1,foot,28,1,honey);
        }
        r(k+1,y-38,28,1,honey);frame(k-1,y-40,32,4,cedar);r(k,y-39,29,1,gold);
      }
    }
    // Two gilt spines and a face-out terrier. Stand on the near side of the
    // furniture, independently of the small rectangle the jackets occupy.
    function dynasty(x,y,tx,ty,hitbox){
      const home=id==='rabbit',pine='#133d34',brass='#e8bc65',cream='#fff8df';
      for(const [dx,dy,col] of [[1,22,'#2e486d'],[-1,19,'#983c46']]){
        frame(x+dx,y+dy,17,5,col);
        r(x+dx+2,y+dy+1,14,2,linen);r(x+dx+2,y+dy+2,14,1,'#daae7b');
        r(x+dx+3,y+dy+3,4,1,brass);
      }
      frame(x,y,17,20,pine);r(x+1,y+1,1,18,'#45846d');
      frame(x+3,y+1,13,18,pine,brass);
      r(x+6,y+3,7,1,cream);r(x+5,y+5,9,1,brass);
      const patch=home?'#ce763b':'#65372d';
      r(x+6,y+8,7,6,cream);r(x+7,y+14,5,1,cream);
      for(const u of [4,11]){
        r(x+u,y+8,4,2,patch);r(x+(u===4?4:13),y+9,2,3,patch);
      }
      r(x+(home?10:6),y+9,3,3,patch);
      for(const u of [7,11])r(x+u,y+10,1,2,'#251d26');
      r(x+8,y+12,3,1,ink);r(x+9,y+13,1,1,ink);
      r(x+7,y+15,5,1,rose[2]);r(x+9,y+16,1,1,brass);
      targets.push({kind:'look',id:'history-dog',verb:'Read',label:'history.dog · The Russell Dynasty',x:tx,y:ty,hitbox});
    }
    function counter(x,y,w,h=19){
      shadow(x,y-8,w,8);block('counter',x,y-12,w,13);frame(x,y-h,w,h,wood);
      for(let i=x+2;i<x+w-5;i+=14){
        const end=Math.min(13,x+w-i-1);
        frame(i,y-12,end,10,cedar,'#693436');r(i+1,y-11,end-2,1,honey);r(i+2,y-9,2,1,gold);
      }
      frame(x-1,y-h,w+2,h-10,linen);r(x,y-13,w,2,'#d59972');
    }
    function steam(x,y,height){
      // Staggered wisps curl sideways and fade as they rise.
      motion.push(({rect:r},clock)=>{
        for(let i=0;i<3;i++){
          const t=(clock*.56+i/3)%1,a=x+3*(i-1)+Math.sin(t*8+i)*1.6,b=y-t*height;
          const color=t<.48?'#fffbe4d0':t<.76?'#fffae295':'#fffbe451';
          r(a,b,1,3,color);r(a+1,b-1,1,2,color);
        }
      });
    }
    function rabbitKitchen(){
      const cream='#fff9e5',oak='#b87542',panel='#8b4c2b',black='#282532',chrome='#b3c4bf';
      function oakDoor(x,y,w,h){
        frame(x,y,w,h,oak,panel);frame(x+2,y+2,w-4,h-4,'#b36537','#da9454');
        r(x+1,y+1,w-2,1,'#efb36b');r(x+3,y+3,1,h-6,'#a65c33');r(x+w-3,y+(h>>1),2,2,chrome);
      }
      function granite(x,y,w,h){
        frame(x,y,w,h,'#ecd2a8',panel);
        for(let i=0;i<w*h/6;i++)r(x+1+noise(i,y)%(w-2),y+1+noise(i,x)%(h-2),1,1,i%3?'#c09870':cream);
        r(x+1,y+1,w-2,1,cream);
      }
      function pendant(x,y){
        e(x,y-11,3,1,'#766461');r(x,y-11,1,11,black);e(x,y+2,7,7,'#ffeca535');
        frame(x-3,y,7,8,cream,'#b29c89');r(x-2,y+5,5,2,linen);r(x-3,y,7,1,chrome);
      }
      // Corner windows and five frosted shades over the breakfast table.
      tile(8,36,109,170,['#ac8062','#d3ad83','#c69b75']);
      paper(8,109,'#f5dfbe','#efd4ae');
      for(const x of [13,41])windowBlinds(x,8,27,26);
      windowBlinds(8,38,9,35);gardenDoor(95);
      if(!time.night)f([[16,35],[68,35],[87,59],[36,59]],'#fffac453');
      for(let y=7;y<25;y+=3)frame(50,y,3,4,'#85634f');
      r(51,24,1,13,ink);r(37,32,29,1,ink);e(51,34,3,2,ink);r(49,33,3,1,honey);
      for(let i=-2;i<=2;i++){
        const a=51+i*7,b=23+Math.abs(i)*2;
        r(a,b,1,33-b,ink);frame(a-3,b-3,7,7,cream,wood);r(a-2,b+1,5,2,linen);r(a-1,b+4,3,1,ink);
      }
      dining(51,84);
      if(!time.breakfast)look('table',51,106,'Pull up a chair','',box(18,50,67,41));

      // Full-height oven stack at the playroom end of the sink wall.
      block('counter',8,110,24,92);shadow(8,111,24,89);
      oakDoor(8,104,12,15);oakDoor(20,104,12,15);
      granite(8,118,24,11);
      frame(9,122,22,13,black);r(11,124,18,1,chrome);r(13,127,14,1,'#49404a');
      windowBlinds(9,133,21,15);granite(8,145,24,16);
      frame(11,147,18,8,chrome,blue);r(13,149,14,4,'#6b9195');
      r(20,141,2,9,blue);r(16,141,5,2,chrome);r(16,142,2,3,blue);
      for(const x of [8,20])oakDoor(x,158,12,14);
      for(const y of [172,184]){
        frame(8,y,24,12,black,panel);r(10,y+3,19,1,chrome);
        frame(11,y+5,17,6,'#41404a',ink);r(12,y+6,4,1,'#756875');r(25,y+1,3,1,mint);
      }
      oakDoor(8,196,24,7);
      for(let i=0;i<3;i++){
        const x=13+i*5;r(x,115,4,6,[rose[2],honey,aqua][i]);r(x,114,4,2,wood);r(x,118,3,1,linen);
      }
      // An inset oak shelf and four copper and enamel pots on their hooks.
      frame(94,124,23,14,panel);beam(94,124,23,4);r(95,128,21,9,'#e2c098');
      for(let i=0;i<4;i++){
        const x=97+5*i;
        r(x,127,1,6,ink);e(x,133,2,2,ink);e(x,133,2,1,i%2?cedar:teal[1]);r(x-1,132,2,1,honey);
      }
      // The jade fridge door still holds the family's magnetic drawings.
      block('fridge',95,155,21,22);shadow(95,157,20,19);front(94,149,23,25);
      frame(95,137,21,40,teal[2]);r(96,138,17,36,'#a7d8b6');
      r(97,139,2,33,'#d4ecae');r(95,151,21,2,teal[0]);
      r(111,144,2,5,blue);r(111,155,2,11,blue);
      frame(98,140,12,10,'#489cb7',linen);r(103,139,2,2,rose[1]);e(106,143,1,1,gold);
      f([[99,147],[102,143],[105,146],[108,144],[109,149],[99,149]],'#538547');r(99,148,10,1,mint);
      look('fridge',105,189,'Refrigerator','',box(94,136,23,42));

      // The island runs front to back. Both aisles stay open to the dining nook.
      shadow(53,128,23,48);block('counter',53,129,24,49);
      oakDoor(53,166,12,12);oakDoor(65,166,12,12);granite(52,124,26,44);
      frame(55,135,20,19,black,chrome);
      for(const x of [60,69])for(const y of [140,148]){
        e(x,y,4,3,'#777078');e(x,y,3,2,black);r(x-4,y,9,1,'#56505a');r(x,y-3,1,7,ink);
      }
      const k=time.breakfast?69:63;
      frame(k-3,132,7,6,ink);e(k,139,5,4,'#ab4336');r(k-4,137,7,2,'#f99c50');
      r(k-2,134,5,2,ink);r(k-6,137,3,2,ink);steam(k-5,136,9);
      if(time.breakfast){
        e(63,151,7,2,'#ff8c39');r(67,149,9,2,wood);r(67,149,8,1,honey);
        e(63,149,7,4,ink);e(63,148,6,3,'#505366');e(63,148,5,2,'#fff5d8');
        for(const x of [61,65]){e(x,148,1,1,'#f19621');r(x,147,1,1,gold);}
        steam(63,145,15);
        motion.push(({rect:r},clock)=>{
          for(let i=0;i<4;i++)r(58+i*3,152,2,1+((i+Math.floor(clock*4))%2),'#ffda56');
        });
      }
      plate(70,159);r(71,157,3,2,'#ed8443');frame(54,155,10,6,honey,cedar);
      for(let i=0;i<4;i++)r(55+i*2,156,2,3,i%2?'#589448':'#ea6538');
      pendant(57,120);pendant(71,117);
      look('kitchen',64,191,'Kitchen','The kettle is warm. A few bright slices of fruit are waiting on the counter.',box(51,123,28,56));
    }
    function plate(x,y){
      e(x,y,6,3,'#916050');e(x,y-1,6,3,linen);e(x,y-1,4,2,'#d49668');e(x,y-1,3,2,'#ffefac');
    }
    function breakfast(x,y){
      // A short stack with melting butter, four plates and fresh juice.
      plate(x,y-16);
      for(let i=0;i<3;i++){
        const b=y-18-i*2;
        e(x,b,6,2,'#873524');e(x,b-1,6,2,i===2?'#f4b653':'#ce722e');
      }
      r(x-1,y-24,4,2,'#fff197');r(x-4,y-22,2,4,'#ae5028');
      steam(x,y-27,11);
      for(const dir of [-1,1]){
        const a=x+18*dir;
        for(const b of [y-23,y-14]){
          e(a-2,b,2,2,'#fffef2');r(a-2,b-1,2,2,'#ff9f18');
          r(a+1,b-2,4,4,wood);r(a+1,b-2,3,3,'#f6a335');
          r(a-8,b-2,1,5,linen);r(a-9,b-2,3,2,linen);
        }
        frame(x+dir*27-2,y-24,5,7,'#f88d27',wood);r(x+dir*27-1,y-23,3,2,linen);
      }
      // Luna's heart-shaped strawberry slice.
      r(x+16,y-16,2,2,'#d43546');r(x+19,y-16,2,2,'#d43546');
      r(x+17,y-15,3,2,'#d43546');r(x+18,y-13,1,1,'#c33449');
      r(x+17,y-17,2,1,'#4a832e');r(x+17,y-15,1,1,rose[3]);
      look('breakfast',x,y+21,'Luna’s breakfast','The pancakes are still steaming. Mei saved Luna the little strawberry shaped like a heart.',box(x-33,y-29,66,29));
    }
    function dining(x,y){
      rug(x-43,y-30,86,52,rose);block('dining',x-33,y-28,66,42);
      // The two movable dining chairs retain their original damage keys.
      for(const dx of [-18,18]){
        const key=id==='rabbit'?'rabbit:chair:'+(71+dx)+':169':undefined;
        prop('chair',x+dx,y-12,0,0,key);
      }
      shadow(x-30,y-19,60,19);
      for(const dx of [-26,21])beam(x+dx,y-9,5,13);
      frame(x-32,y-26,65,21,cedar);r(x-30,y-25,61,16,honey);r(x-30,y-25,61,2,gold);
      r(x-6,y-26,13,22,teal[1]);r(x-5,y-25,11,16,teal[2]);r(x-4,y-11,9,1,linen);
      for(const dx of [-18,18])for(const dy of [-13,-22])plate(x+dx,y+dy);
      if(time.breakfast)breakfast(x,y);
      else{
        e(x,y-19,5,4,'#d66a3e');r(x-2,y-29,4,10,'#5b9043');
        for(let i=-1;i<=1;i++)e(x+i*5,y-30+3*Math.abs(i),3,3,i?rose[2]:gold);
      }
      for(const dx of [-18,18]){frame(x+dx-9,y-5,19,16,wood);frame(x+dx-7,y-3,15,9,teal[2]);r(x+dx-6,y-2,13,2,teal[3]);}
    }
    function couch(x,y,w,colors=teal){
      const [dark,mid,light,bright]=colors;
      block('sofa',x,y-12,w,13);shadow(x,y-10,w,11);
      front(x+2,y,w-4,25);
      frame(x+2,y-25,w-4,25,mid,ink);r(x+3,y-24,w-6,2,bright);
      for(let i=0;i<3;i++){
        const a=x+3+i*((w-6)/3);
        frame(a,y-22,(w-6)/3,13,light,dark);r(a+2,y-21,(w-6)/3-4,1,bright);
        frame(a,y-10,(w-6)/3,8,light,dark);r(a+2,y-9,(w-6)/3-4,2,bright);
      }
      for(const a of [x,x+w-7]){
        frame(a,y-16,7,15,mid);r(a+1,y-15,5,3,bright);r(a+1,y-12,2,9,light);
      }
      frame(x+9,y-16,10,9,'#db7350',rose[0]);r(x+11,y-14,6,2,gold);
    }
    function lamp(x,y,lampOn){
      frame(x-8,y-12,17,13,cedar);block('nightstand',x-8,y-10,17,11);
      r(x-7,y-11,15,4,honey);r(x-5,y-6,11,1,wood);r(x-1,y-4,3,1,gold);
      e(x,y-10,4,2,blue);r(x-1,y-20,3,10,wood);
      f([[x-6,y-15],[x-4,y-23],[x+5,y-23],[x+7,y-15]],ink);
      f([[x-5,y-16],[x-3,y-22],[x+4,y-22],[x+6,y-16]],lampOn?'#ffe393':'#d7947b');
      if(lampOn){e(x,y-18,13,12,'#ffcb5626');r(x-2,y-21,3,5,'#fffdb6');}
    }
    function bed(x,foot,w,colors,count=1,posts=false){
      const l=x-w/2,t=foot-47;
      const [dark,mid,light,bright]=colors;
      block('bed',l,t+1,w,47);shadow(l,t+9,w,39);
      frame(l,t-8,w,55,cedar);frame(l+2,t-6,w-4,18,honey,wood);
      for(let j=4;j<w-3;j+=5){r(l+j,t-5,2,16,cedar);r(l+j,t-5,1,14,gold);}
      frame(l-1,t-10,w+2,5,cedar);r(l,t-9,w,1,gold);
      frame(l+1,t+2,w-2,41,linen,wood);
      const dx=Math.floor((w-8)/count);
      for(let j=0;j<count;j++){
        const a=l+4+j*dx;
        frame(a,t+4,dx-1,10,'#fff2da','#dc957e');r(a+1,t+5,dx-3,2,'#fffdf1');r(a+2,t+12,dx-5,1,'#edbfa6');
      }
      frame(l+2,t+17,w-4,26,light,dark);
      for(let i=4;i<w-8;i+=6)for(let j=22;j<38;j+=6){
        r(l+i,t+j,5,5,(i+j)%12===2?mid:bright);
        if((i+j)%12===2)r(l+i+1,t+j+1,3,2,light);
      }
      r(l+2,t+16,w-4,5,dark);r(l+3,t+16,w-6,3,bright);r(l+4,t+16,w-8,1,linen);
      frame(l,t+40,w,6,wood);r(l+1,t+41,w-2,2,honey);
      for(const xx of [l,l+w-5]){
        frame(xx,t+37,5,12,wood);r(xx+1,t+38,2,8,honey);r(xx+1,t+38,3,2,gold);
      }
      if(posts){
        for(const xx of [l,l+w-4]){
          frame(xx,t-22,4,67,'#f1b760');e(xx+2,t-23,3,3,gold);
          r(xx+1,t-18,1,58,linen);
        }
        frame(l-3,t-20,w+6,7,mid,dark);
        for(let i=0;i<4;i++){
          const a=l+7+i*14;e(a,t-14,7,5,dark);e(a,t-15,7,5,light);r(a-3,t-14,5,2,bright);
          r(a-1,t-10,2,3,gold);
        }
        r(l-1,t-19,w+2,1,linen);
        for(const [a,k] of [[l+3,1],[l+w-4,-1]]){
          f([[a,t-13],[a+9*k,t-12],[a+3*k,t+7],[a+7*k,t+35],[a,t+36]],mid);
          r(a,t-10,2,42,bright);r(a-(k<0?4:0),t+6,5,2,gold);
        }
      }
    }
    function spot(role,x,y,ay){spots[role]={x,y,approach:point(x,ay)};}
    function tv(x,y,w,cartoon=false,bedroom=false){
      const top=y-36,l=x-w/2;
      frame(l+3,y-10,w-6,10,'#3e3145');r(l+5,y-9,w-10,1,'#75545e');
      frame(l,top,w,29,'#1c1830','#130e20');r(l+1,top+1,w-2,1,'#63526d');r(x-1,y-9,3,1,aqua);
      block('television',l,y-11,w,12);
      const off=()=>{r(l+3,top+3,w-6,22,'#273052');f([[l+4,top+4],[x+1,top+4],[x-12,top+23],[l+4,top+23]],'#35405c');};
      off();
      motion.push((p,clock)=>{
        const {rect:r,ellipse:e,poly:f}=p,beat=Math.floor(clock*3),show=window.FarmOutings;
        const adult=!cartoon&&show?.adultShow(time);
        const on=cartoon?(time.cartoons||cartoon.manual):id==='rabbit'&&(adult?.on??watching);
        if(!on)return;
        if(bedroom&&lampsOff){
          const glow=['#8beaff','#ebf7ff','#cdacff','#a8e6fa'][adult.channel];
          e(292,65,56,34,glow+'20');e(292,69,40,28,glow+'18');
          f([[323,118],[255,60],[330,50],[366,117]],glow+'16');
        }
        e(x,top+14,w/2+9,23,'#8fcbff19');
        if(!cartoon)return show?.drawTV(p,l+3,top+3,adult.channel,clock);
        const c=cartoon.manual?cartoon.channel:show?.kidsChannel(time)||0;
        const cx=x+Math.round(Math.sin(clock*.9)*5),cy=top+15+(beat%2);
        const screen=(color,ground)=>{r(l+3,top+3,w-6,22,color);if(ground)r(l+3,top+20,w-6,5,ground);};
        function animal(px,py,color,ears){
          for(const dx of [-3,3])e(px+dx,py-5,2,ears?5:2,color);
          e(px,py,5,5,color);r(px-2,py-1,1,2,ink);r(px+2,py-1,1,2,ink);r(px-1,py+2,3,1,ink);r(px-3,py+4,7,4,'#c9a260');
        }
        if(c===7){
          screen('#2a215a');for(let i=0;i<17;i++){const sx=l+4+noise(i,1)%(w-8),sy=top+4+Math.floor(clock*4+noise(i,2)%20)%20;r(sx,sy,1,1,linen);}
          e(x+17,top+11,5,5,'#e9855f');f([[cx-5,cy+5],[cx,cy-8],[cx+5,cy+5]],rose[2]);e(cx,cy,3,4,linen);r(cx-1,cy-1,2,2,blue);
        }else if(c<=1){
          screen(c===1?'#92bfd6':'#7cc8da',c===1?'#dde6eb':'#589e66');
          for(let i=0;i<7;i++){const sx=l+5+i*9,ht=5+noise(i,c)%9;r(sx,top+20-ht,7,ht,'#56738c');r(sx+2,top+22-ht,2,2,'#e9c67b');}
          animal(cx-7,cy,'#dfae83',true);animal(cx+7,cy+1,'#846b97',false);
        }else if(c===2){
          screen('#33264e','#433449');e(x+12,top+8,5,5,'#f8de93');
          for(const a of [-14,0,14]){r(x+a-3,top+14,7,7,'#79527d');f([[x+a-5,top+14],[x+a,top+8],[x+a+5,top+14]],'#aa88b3');}
          e(cx,cy+2,5,4,'#e48b39');r(cx-1,cy-3,2,2,'#68a06a');r(cx-2,cy+1,1,1,ink);r(cx+2,cy+1,1,1,ink);
        }else if(c===3){
          screen('#6cae68','#347d52');for(const a of [-13,0,13]){r(x+a,top+6,1,15,'#397340');e(x+a,top+8,5,3,'#aad56e');}
          for(const a of [-8,6]){for(let k=-4;k<=4;k+=4)e(cx+a+k,cy,3,3,a<0?'#c9954d':'#72bfc4');r(cx+a+3,cy-5,1,4,ink);}
        }else if(c===4||c===5){
          screen('#86c7ea','#8ab961');r(x-20,top+6,17,11,'#e1ae75');f([[x-23,top+6],[x-12,top+1],[x,top+6]],'#a96774');
          e(x+16,top+21,7,2,'#5c9cc4');animal(cx-6,cy,c===4?'#df9eac':'#a6b8ce',false);animal(cx+7,cy+1,c===4?'#bf91a6':'#b99a78',false);
        }else if(c===6){
          screen('#f1d5a3');for(let i=0;i<4;i++){const a=x-16+i*10,h=3+Math.round(Math.abs(Math.sin(clock*3+i))*7);e(a,top+20-h,4,4,[rose[2],teal[2],gold,violet[2]][i]);r(a-1,top+19-h,2,1,ink);}
        }
      });
    }
    function carpet(x,y,w,h){
      r(x,y,w,h,'#edd5b5');r(x,y,w,2,'#d7b38f');
      for(let i=0;i<w*h/45;i++){
        const a=noise(x,i),b=noise(i,y);
        r(x+a%(w-3),y+3+b%(h-4),2,1,a%3?'#e6cba9':'#ffedce');
      }
    }
    function windowBlinds(x,y,w,h){
      const cream='#fff9e5';
      frame(x,y,w,h,cream,'#996c53');
      r(x+2,y+2,w-4,h-4,time.night?'#344574':'#a4dbed');
      for(let i=2;i<w-3;i+=3){
        const a=h-6-noise(i,x)%5;
        r(x+i,y+a,Math.min(3,w-i-2),h-a-2,time.night?'#305464':'#8fb96e');
      }
      for(let j=3;j<h-2;j+=3)r(x+2,y+j,w-4,1,'#fffdf2ac');
      r(x+2,y+h-9,w-4,2,cream);r(x-1,y+h-1,w+2,2,cream);
    }
    function livingRoom(){
      paper(117,95,'#ffedce','#f8e1bf');
      carpet(117,36,95,115);carpet(117,150,148,58);rug(158,150,35,55);
      for(let i=0;i<3;i++){
        const x=125+i*28;
        windowBlinds(x,10,24,27);
        if(!time.night)f([[x,39],[x+23,39],[x+42,83],[x+18,83]],'#fffde75c');
      }
      // A continuous L, with the return tucked against the pass-through.
      const cream=['#98634a','#c88f65','#edc59b','#fff3cd'];
      couch(127,68,54,cream);
      block('sofa',127,68,17,30);
      frame(127,60,17,38,cream[1]);
      for(const y of [61,76]){frame(130,y,14,15,cream[2],cream[0]);r(131,y+1,12,2,cream[3]);}
      frame(127,89,18,9,cream[1]);r(128,90,16,3,cream[3]);r(128,59,2,29,cream[3]);
      look('couch',161,85,'Make room on the sofa','',box(126,43,56,26));
      for(const [x,y] of [[143,129],[171,138]]){
        block('armchair',x-11,y-11,22,13);e(x+2,y,12,4,shade);
        e(x,y-10,12,11,ink);e(x,y-10,11,10,cream[1]);e(x,y-12,11,8,cream[3]);
        e(x,y-13,8,6,cream[0]);e(x,y-10,8,5,cream[2]);e(x,y-5,10,5,cream[1]);
        e(x,y-7,9,4,cream[2]);e(x,y-9,7,2,cream[3]);
      }
      // Limestone chimney, brick arch and the wooden shelf of little bottles.
      block('fireplace',184,118,28,23);
      frame(185,91,27,48,'#aa7151');
      for(let j=0;j<10;j++)for(let i=0;i<4;i++){
        const x=186+6*i+(j%2),y=92+j*4;
        r(x,y,6,4,['#ca9564','#dfb37c','#ce9e71','#edc68a'][noise(i,j)%4]);r(x+1,y,4,1,'#ffe2a6');
      }
      beam(182,89,32,4);beam(182,105,32,5);
      for(const [x,c] of [[188,teal[0]],[194,rose[0]],[204,wood],[209,ink]]){
        r(x,99,2,6,c);r(x,97,1,2,c);r(x,101,2,2,linen);
      }
      e(198,106,3,3,wood);e(198,106,2,2,gold);r(198,105,1,2,ink);
      e(198,124,11,10,'#9c4c37');e(198,124,9,8,'#e38a58');
      frame(188,121,21,15,'#a9533b');frame(190,122,17,13,'#302736');
      for(const x of [192,196,200])r(x,132,4,2,cedar);
      if(time.night)for(const [x,h] of [[193,5],[197,8],[201,4]]){
        f([[x-2,133],[x+1,133-h],[x+3,133]],'#fc6831');r(x,131,2,2,gold);
      }
      frame(182,135,31,6,'#ae664c');for(let x=183;x<212;x+=4)r(x,136,3,2,'#e69a6b');
      // A low TV alcove on the other side of the hearth.
      frame(194,149,48,38,'#c99c78',wood);tv(218,186,46);
      beam(194,181,48,5);r(234,177,3,4,cedar);r(235,171,2,6,'#428055');r(233,173,5,2,'#7baa58');
      look('living-tv',218,195,'Living room TV','Choose something to watch together.',box(195,150,46,36));
      // Five dark blades hanging over the window bank.
      const {line}=FarmPlacesArt.kit(canvas);
      for(const [x,y] of [[149,15],[162,10],[178,16],[174,26],[153,25]]){
        line(163,18,x,y,ink,3);line(163,18,x,y,wood,1);
      }
      e(164,20,5,4,ink);e(164,22,4,2,linen);r(163,24,1,5,wood);
      // Dining pass-through and the little wooden rabbit sitting on its sill.
      wall(117,9,6,96);wall(117,144,6,33);
      frame(111,61,15,28,'#cb9972',wood);r(112,63,13,23,'#ffedc8');r(113,64,11,21,'#ba845b');
      beam(108,86,20,4);e(118,84,6,2,ink);e(118,81,4,4,wood);
      e(118,76,4,3,ink);e(118,76,3,3,cedar);
      for(const x of [113,122]){e(x,79,1,5,wood);r(x,78,1,4,honey);}
      r(117,77,2,1,ink);r(116,75,1,1,ink);r(120,75,1,1,ink);r(117,81,2,2,honey);
      area('Living room',117,0,95,150);area('Living room',117,150,148,58);
    }
    function rabbit(){
      rabbitKitchen();livingRoom();
      area('Dining room',0,0,117,107);area('Kitchen',0,107,117,104);
      // The former dining room opens into both the kitchen and the foyer.
      wall(8,206,35,5);wall(73,206,77,5);threshold(58,206,30);
      phone(251,174);planter(132,154);planter(355,209);
      rug(164,218,34,61);
      // Broad carpet, wooden blocks and an uncluttered space to play.
      frame(11,214,139,106,'#eeb989','#ac6448');
      frame(14,217,133,100,'#f6d6a5','#ffedb4');
      for(let i=0;i<150;i++)r(17+noise(i,1)%125,221+noise(i,2)%90,2,1,'#ebc294');
      for(const [x,y,col] of [[38,240,aqua],[46,240,honey],[42,233,rose[2]],[68,250,teal[2]],[105,300,rose[2]],[113,300,gold]]){
        frame(x,y,7,7,col,wood);r(x+1,y+1,5,1,linen);
      }
      prop('basket',27,303,15,9);e(80,238,6,6,rose[1]);r(75,235,10,3,gold);r(77,234,3,2,linen);
      area('Playroom',0,211,151,122);
      // Leave the full west edge open so the table is in sight on entry.
      carpet(202,215,171,108);
      for(const x of [260,287,314])windowBlinds(x,302,27,21);
      if(!time.night)f([[260,302],[341,302],[311,254],[231,254]],'#fff9d249');
      books(248,259,4);rug(260,266,76,34,violet);prop('chair',351,301,19,12);
      prop('basket',242,312,15,9);look('library',294,266,'Bookcases','Four shelves deep, from picture books to physics. A bookmark pokes out of a favorite story.',box(247,219,91,41));
      frame(339,223,28,34,'#462635',wood);
      dynasty(344,228,353,266,box(338,219,31,41));
      FarmFoosball.install(id,FarmPlacesArt.kit(canvas),targets,blocks);
      area('Library',202,215,174,114);
      stairs(304,206,'upstairs',true);
      // Reach the bedroom through the opening beside the stone fireplace.
      paper(217,159,'#8ec8ab','#60ae91');windowAt(241);windowAt(350);
      picture(292,10,true);rug(245,60,92,66,violet);
      bed(292,89,76,violet,3);lamp(242,62,!lampsOff);lamp(343,62,!lampsOff);
      FarmNight.receiver({frame,block,look,box,r,e,motion});
      if(time.breakfast)spots.mei={x:86,y:154,face:'left',cooking:true};
      else spot('mei',270,65,97);
      spot('jason',292,65,97);spot('ramya',314,65,97);
      // Hit the quilt to get in, leaving the pillows free to tap each person.
      targets.push({kind:'bed',id:'king',x:292,y:97,label:'King bed',hitbox:box(254,67,76,24)});
      tv(346,136,46,false,true);planter(230,125);prop('basket',363,77,14,9);
      look('master-tv',316,123,'Bedroom TV','Choose something to watch together.',box(323,100,46,36));
      if(lampsOff){
        r(217,8,159,136,time.sleep?'#181344a8':time.breakfast?'#4029575c':'#1b1a558e');
      }
      wall(212,9,6,51);wall(212,94,6,56);wall(212,145,164,6);
      r(212,60,6,34,honey);r(213,60,2,34,gold);
      for(const y of [58,94])beam(210,y-4,10,6);
      area('Master bedroom',213,0,164,150);
      const tools={time,ink,wood,cedar,honey,gold,linen,shade,blue,aqua,mint,rose,teal,violet,
        r,e,f,block,front,area,look,frame,beam,wall,threshold,woodFloor,paper,tile,windowAt,rug,
        planter,prop,motion,actions,box,noise,targets};
      FarmSuite.draw(tools);
      FarmGarage.draw(tools);
      exit(186);
      FarmHearth.rearrange(time);
      look('doorbell',211,294,'Front step','',box(203,288,23,28));
      look('papers',246,294,'Things left around','',box(227,287,29,29));
      frame(15,246,31,18,wood);r(17,248,27,11,honey);
      for(let i=0;i<3;i++){r(19+i*7,243,5,13,[rose[1],teal[2],blue][i]);r(20+i*7,241,3,5,linen);}
      block('workbench',15,255,31,9);
      look('lab',54,259,'Daddy’s laboratory','',box(14,235,35,31));
      look('ideas',241,77,'Nightstand notebook','',box(239,41,15,22));
      look('years',295,101,'A photograph','',box(278,8,28,20));
      return [[234,198],[155,103],[89,268],[190,248],[38,110],[272,303],[40,152],[132,272],[322,286],[183,76],[93,193],[32,277]];
    }
    function bathroom(x,w,mermaid){
      const edge=mermaid?'#4a758f':'#9a7289',ice=mermaid?'#aff4e6':'#ffddd3',wash=mermaid?'#85dfd8':'#e1baca';
      tile(x,36,w,104,[edge,ice,wash]);paper(x,w,wash,edge);
      const a=x+23,b=x+w-15;
      if(mermaid){
        // Scalloped tile and a tiny mermaid mosaic.
        for(let j=0;j<4;j++)for(let i=x+4+(j%2)*4;i<x+w-3;i+=8){
          e(i,27-j*6,4,4,edge);e(i,26-j*6,4,4,j%2?aqua:teal[3]);
        }
        frame(a-14,8,29,24,blue);r(a-12,10,25,20,'#3787b7');
        e(a+3,15,5,5,rose[1]);e(a+2,15,3,3,linen);e(a+7,19,4,3,rose[2]);
        r(a,14,1,1,ink);r(a+1,18,3,5,gold);r(a,19,5,2,violet[2]);
        e(a,24,5,2,mint);r(a-6,23,4,2,mint);
        f([[a-5,24],[a-10,20],[a-7,20],[a-5,22],[a-5,18],[a-3,19]],mint);
        for(const i of [-10,8,-7,10])r(a+i,23+i%6,1,2,linen);
      }else picture(a,12,true);
      e(b,20,9,11,edge);e(b,20,8,10,linen);e(b,20,7,9,'#81c7de');
      for(let i=0;i<7;i++)r(b-5+i,22-i,2,1,'#e5ffff');
      if(!mermaid){
        look('kin-mirror',b-3,66,'Change player','',box(b-12,7,24,44));
        motion.push((p,t)=>{
          const x=b+4,y=14;
          if(Math.sin(t*2)<.72)return;
          p.rect(x-2,y,5,1,'#fff6ad');p.rect(x,y-2,1,5,'#fff');
        });
      }
      counter(b-11,51,22);e(b,36,8,3,edge);e(b,35,7,2,'#dbf6fe');r(b-1,30,2,5,blue);
      block('tub',a-17,38,35,20);shadow(a-16,46,33,12);
      frame(a-17,39,35,18,'#b1cce3',edge);r(a-15,44,31,9,'#fefcf4');
      for(const i of [-14,12])r(a+i,57,3,2,blue);
      frame(a-19,34,39,12,linen,blue);r(a-16,36,33,7,'#77c7e2');r(a-15,37,31,1,'#5295d2');
      for(let i=0;i<12;i++)e(a-14+noise(i,x)%28,38+noise(x,i)%5,2,2,'#e3f8ff');
      r(a-16,31,2,8,blue);r(a-15,31,5,2,blue);
      rug(x+16,86,w-32,30,mermaid?teal:rose);
      if(mermaid)look('mermaid',a,67,'Mermaid bath','A mermaid swims across the tiles. Pearl-colored bubbles bob in the tub.',box(a-19,8,39,51));
    }
    function guest(){
      paper(8,149,'#f2ce91','#da9163');windowAt(81,rose);
      for(const x of [42,120]){
        r(x,8,1,15,ink);frame(x-4,14,9,14,gold);
        e(x,21,8,6,rose[0]);e(x,20,7,6,'#d03739');e(x,20,4,6,'#fa5535');
        r(x-6,20,13,1,gold);r(x-1,27,3,6,'#d03739');r(x-1,30,3,1,gold);
      }
      // A low floor mattress, folded brocade throw and a tea tray.
      shadow(41,48,42,51);block('mattress',40,47,42,52);
      frame(40,45,42,54,'#d98d6d',wood);frame(40,43,42,53,linen,wood);
      frame(48,46,26,10,'#ffffdc','#e9ab7f');r(50,54,22,1,'#ffc78f');
      frame(41,63,40,32,rose[1],rose[0]);r(42,64,38,4,rose[3]);
      for(let j=0;j<3;j++)for(let i=0;i<3;i++){
        const a=48+13*i,b=74+7*j;
        f([[a-3,b],[a,b-3],[a+3,b],[a,b+3]],gold);r(a-1,b-1,2,2,rose[0]);
      }
      planter(111,51);beam(95,74,32,14);block('tea tray',95,76,32,12);
      e(109,76,5,4,linen);r(105,71,9,2,blue);r(108,69,3,2,gold);r(102,74,4,2,linen);
      for(const i of [98,119]){frame(i,78,5,5,linen);r(i+1,79,3,1,wood);}
      if(time.nap){
        spots.mei={x:61,y:70,approach:point(61,106),nap:true};
        // Warm strips of afternoon light fall through the window onto the quilt.
        r(8,8,149,118,'#fb924521');
        for(const x of [68,82]){
          f([[x,31],[x+11,31],[x-4,66],[x-20,66]],'#fff0a23a');
          f([[x-5,70],[x-21,70],[x-32,91],[x-12,91]],'#ffe2a62c');
        }
        for(const x of [42,120])e(x,20,14,12,'#ffba412e');
        steam(109,68,9);
      }
      look('tea',110,96,'Tea tray','A porcelain teapot and two little cups sit beneath the red lanterns.',box(95,69,32,19));
    }
    function office(){
      paper(559,146,'#aac1a1','#87a385');windowAt(585);windowAt(670);picture(626,10);
      for(const x of [595,665]){
        counter(x-25,61,50);
        frame(x-11,30,23,15,'#25314e');r(x-9,32,19,11,'#66c3e9');r(x-8,34,14,8,'#eeeade');
        for(let i=0;i<3;i++)r(x-7,35+i*2,8+i,1,'#6c95ba');
        frame(x-12,44,25,5,'#9daab9');r(x-10,45,21,2,'#454b5e');r(x-2,47,4,1,linen);
        frame(x+16,39,5,8,rose[2]);r(x+20,41,3,4,wood);
        look('desk-'+x,x,68,'Laptop','A laptop hums quietly on the desk. The room through the right-hand door is a little louder.',box(x-25,30,50,32));
      }
      rug(586,104,88,45,teal);planter(576,132);planter(686,197);
    }
    function cinema(){
      r(711,4,145,206,'#171527');r(711,8,145,26,'#0c0c17');r(711,32,145,2,'#354054');
      for(let y=36;y<210;y+=5)for(let x=714+y%10;x<854;x+=9)r(x,y,2,1,'#28273d');
      for(const x of [725,830]){
        frame(x,17,12,28,'#090714','#32304b');
        for(const y of [23,37]){e(x+6,y,4,4,'#403d58');e(x+6,y,2,2,'#151529');}
      }
      const channel={manual:false,channel:0},bunny=time.cartoons?FarmOutings.kidsTitle(time):'The TV is off. It usually comes on some afternoons.';
      tv(784,49,72,channel);look('cartoons',784,59,'Cartoons',bunny,box(748,13,72,36));
      f([[750,48],[817,48],[840,135],[726,135]],'#778aff16');
      // Rear view of a child-sized police SUV, nose toward the screen.
      const x=784;
      block('interceptor',769,78,31,36);e(x,111,20,5,'#080816');
      for(const a of [767,795])for(const y of [80,104])frame(a,y,6,10,'#111223','#070811');
      frame(770,73,29,38,'#34394b','#080614');r(772,74,25,2,'#5e6a8d');
      frame(772,78,25,11,'#8bbaeb','#161123');r(774,80,21,8,'#445c77');
      r(776,81,6,1,linen);r(778,82,3,1,linen);
      for(const a of [767,798])frame(a,81,4,4,'#505669');
      frame(773,86,23,11,'#202338');r(776,87,17,6,'#454a67');
      frame(775,87,19,5,'#ffffff');r(776,88,7,3,'#fa364e');r(786,88,7,3,'#3978ef');
      frame(772,94,25,8,'#384e69','#100e22');r(774,95,21,1,'#779dbf');
      r(771,101,27,8,'#141324');
      for(const a of [771,795]){r(a,102,3,4,'#ff342f');r(a,103,3,1,'#ffcc70');}
      // Tiny POLICE lettering across the tailgate.
      const police=['##. .#. #.. # .## ###','#.# #.# #.. # #.. #..','##. #.# #.. # #.. ##.','#.. #.# #.. # #.. #..','#.. .#. ### # .## ###'];
      police.forEach((line,j)=>[...line].forEach((v,i)=>{if(v==='#')r(774+i,102+j,1,1,linen);}));
      r(771,108,27,2,'#5d627a');frame(780,108,9,4,linen);
      let lightsAt=-Infinity;
      actions.set('car',clock=>{
        // A single slow swell of light. Another press can change channels
        // without making the light bar strobe.
        if(clock-lightsAt>3)lightsAt=clock;
        channel.manual=true;channel.channel=(channel.channel+1)%8;
        targets.find(t=>t.id==='cartoons').text='A tiny cartoon is playing.';
      });
      motion.push(({ellipse:e,rect:r},clock)=>{
        const age=clock-lightsAt;
        if(age<0||age>=3)return;
        const swell=Math.sin(age*Math.PI/3)**2;
        for(const dir of [-1,1]){
          const a=x+dir*5,rgb=dir===1?'80,178,255':'255,68,68';
          e(a+dir*12,89,21,14,'rgba('+rgb+','+swell*.23+')');
          e(a,89,10,8,'rgba('+rgb+','+swell*.47+')');
          r(a-3,88,7,2,'rgba(255,250,226,'+swell+')');
        }
      });
      const tx=734,ty=99;
      e(tx,ty+4,15,7,'#0c0b16');e(tx,ty,15,7,'#8d9ba9');e(tx,ty-1,12,5,'#363745');
      for(const dx of [-10,10]){r(tx+dx,ty+4,2,7,'#7b8392');r(tx+dx-2,ty+11,5,1,'#141326');}
      for(let i=0;i<8;i++)r(tx-11+i*3,ty-1,1,1,'#687180');
      spots.cinemaLuna={x:784,y:119,face:'up',fixed:true,cinema:true};
      if(time.countdown&&time.cartoons)spots.mei={x:816,y:125,face:'left',fixed:true};
      spots.trampoline={x:734,y:104};
      look('trampoline',734,112,'Little trampoline','Luna bounces a few times, giggles, then returns to her little police car.',box(719,88,30,23));
      look('car',784,121,'Police car','Luna’s little Ford Explorer Police Interceptor has the best view in Daddy Black Car Room.',box(767,73,35,42));
      prop('table',784,151,33,14);couch(751,194,66,violet);
    }
    function nursery(){
      area('Luna’s room',0,132,160,152);
      // The nursery has its own back wall below the guest room.
      block('wall',8,132,149,36);
      ctx.save();ctx.translate(0,132);
      paper(8,149,'#f7c0c0','#dc8fa4');windowAt(108,rose);
      ctx.restore();
      rug(37,197,74,62,rose);bed(61,218,34,rose);lamp(30,188,true);spot('luna',61,198,225);
      spots.morningLuna={x:61,y:241,face:'down',fixed:true};
      books(106,198,1);prop('basket',127,226,16,8);
      for(let j=0;j<9;j++){
        const x=17+8*j,y=143+Math.round(Math.sin(j*.4)*5);
        r(x,y,8,1,rose[0]);f([[x,y],[x+7,y],[x+3,y+7]],[aqua,rose[1],gold][j%3]);
      }
      block('bear',20,237,20,12);e(30,248,11,3,shade);
      e(30,242,11,8,wood);e(30,242,10,7,'#b56b3d');e(30,242,6,6,'#ffcc85');
      for(const x of [24,36]){e(x,225,4,4,wood);e(x,225,3,3,rose[3]);}
      e(30,231,10,9,wood);e(30,231,9,8,'#d08a49');e(30,234,5,3,'#ffcc85');r(29,232,3,2,ink);
      for(const x of [26,34]){
        r(x,229,2,2,ink);e(x,246,4,4,wood);e(x,246,3,3,'#ffcc85');e(x,239,3,2,rose[1]);
      }
      r(29,238,3,3,rose[2]);
      e(99,234,9,4,rose[0]);r(92,227,15,7,rose[2]);e(99,230,3,3,linen);
      r(90,222,19,3,'#bd3a43');
      for(const x of [90,104])r(x,224,5,3,rose[1]);
      look('toy',99,249,'Yay Yay Yay House','',box(86,217,27,22));
      look('capsule',114,206,'Something between the pages','',box(104,164,33,36));
      look('bear',35,255,'Teddy bear','A soft bear keeps watch over Luna’s picture books.',box(19,221,23,30));
      if(time.bedtime){
        r(8,140,149,144,'#28225a60');
        e(30,170,18,16,'#ffac5329');e(30,170,12,10,'#ffd1733b');
      }
    }
    function upstairs(){
      // One threshold off the landing. The mermaid bath is straight
      // ahead, the two left bedrooms share a hall, and the princess
      // room opens on the right, with its own door to the en suite.
      wall(8,130,149,6);
      wall(157,8,6,82);wall(157,126,6,52);wall(157,214,6,70);
      wall(233,8,6,142);wall(347,8,6,142);
      wall(475,8,6,64);wall(475,109,6,41);
      wall(553,8,6,212);wall(705,8,6,105);wall(705,155,6,65);
      for(const [x,y] of [[160,108],[160,196],[478,90]]){
        r(x-3,y-18,6,36,wood);r(x-2,y-18,4,36,honey);r(x-2,y-18,1,36,gold);
        for(const j of [y-18,y+18])beam(x-5,j-3,10,6);
      }
      for(const [l,end,door,y] of [[236,350,273,144],[350,478,413,144],
        [160,556,273,214],[556,708,632,214],[708,856,820,214]]){
        wall(l,y,door-l-16,6);wall(door+16,y,end-door-16,6);threshold(door,y);
      }
      wall(478,144,78,6);
      rug(176,68,44,112);picture(198,12);
      rug(327,167,182,30,violet);
      rug(177,236,78,30);rug(382,236,213,30,rose);rug(677,236,104,30,violet);
      stairs(318,259,'rabbit',false);
      // The turn for Luna is inside the doorway. The TV arrow stays
      // outside it on the landing, visible from the staircase.
      const {text}=FarmPlacesArt.kit(canvas);
      for(const [x,y,label,dir] of [[244,140,'LUNA',-1],[365,210,'TV',1]]){
        const w=label.length*4;
        frame(x-w/2-4,y,w+8,11,wood);r(x-w/2-3,y+1,w+6,1,honey);
        text(x,y+3,label,linen);
        const a=x+dir*(w/2+4);
        f([[a,y],[a+dir*7,y+5],[a,y+11]],ink);
        f([[a,y+2],[a+dir*5,y+5],[a,y+9]],gold);
      }
      guest();area(time.nap?'Mei’s cozy guest room':'Mei’s guest room',0,0,160,132);
      nursery();
      bathroom(239,108,true);bathroom(481,72,false);
      area('Mermaid bathroom',236,0,114,147);area('En suite',478,0,78,147);
      area('Princess room',350,0,128,147);
      paper(353,122,'#f2a6c2','#ce6eb2');windowAt(453,rose);
      rug(376,65,74,63,violet);bed(410,89,56,rose,2,true);lamp(367,67,true);lamp(451,67,true);
      look('queen',412,99,'Queen canopy bed','Gold tassels and a rose canopy over a freshly made queen bed.',box(379,16,62,76));
      office();area('Office',555,0,152,217);
      cinema();area('Daddy’s bunker · Theater',707,0,149,217);
      return [[81,239],[101,111],[400,114],[607,95],[235,186],[633,175],[752,134],[482,252]];
    }
    function fishTank(x,y){
      counter(x,y,56,18);frame(x-1,y-45,58,32,teal[0]);
      r(x+1,y-43,54,27,'#2288af');r(x+1,y-42,54,6,'#42b4c8');
      r(x+1,y-41,54,1,'#9ceaff');r(x+1,y-24,54,8,'#226f99');
      r(x+2,y-40,2,21,'#97d9d7');r(x+53,y-41,1,24,'#9fece8');
      for(let i=0;i<17;i++)e(x+4+3*i,y-18-noise(x,i)%2,2,1,[honey,gold,linen][i%3]);
      for(const j of [8,13,39,46,49]){
        const top=y-22-j%13;r(x+j,top,1,y-18-top,'#67bd65');
        for(let i=top;i<y-18;i+=2)r(x+j+(i%4<2?-2:0),i,3,1,'#97df61');
      }
      frame(x-2,y-47,60,5,blue);r(x,y-46,50,1,'#7091ad');
      let fedAt=-Infinity;
      actions.set('aquarium',clock=>{if(clock-fedAt>5)fedAt=clock;});
      motion.push(({rect:r,ellipse:e},clock)=>{
        for(let i=0;i<3;i++){
          const t=clock*.8+i*2,age=clock-fedAt,bite=1.6+i*.7;
          const dx=x+27+Math.sin(t)*16,dy=y-35+i*5+Math.sin(t*3);
          const flakeX=x+16+i*11+Math.round(2*Math.sin(2*Math.min(age,bite)+i));
          const flakeY=y-40+Math.round(Math.min(age,bite)*4);
          // Chase one drifting flake per fish, then join the swim loop
          // smoothly wherever it is now.
          const mix=age<0?0:Math.max(0,Math.min(1,age/bite,(bite+2-age)/2));
          const dir=(mix>.1?flakeX-dx:Math.cos(t))>0?1:-1;
          const a=Math.round(dx+(flakeX-dir*3-dx)*mix),b=Math.round(dy+(flakeY-dy)*mix);
          if(age>=0&&age<bite){r(flakeX,flakeY,2,2,'#fa7047');r(flakeX,flakeY,2,1,linen);}
          if(age>=bite&&age<bite+.65){
            const s=flakeY-Math.round((age-bite)*16);
            r(flakeX,s,2,2,'#dcfffd');r(flakeX+2,s+3,1,1,'#dcfffd');
          }
          const color=[gold,'#ff753d','#ff94a6'][i];
          e(a,b,4,2,color);r(a-dir*5,b-2,2,5,color);r(a+dir*2,b-1,1,1,ink);r(a-1,b-2,1,4,linen);
          r(x+14+i%2,y-21-Math.floor(clock*7+i*6)%18,1,2,'#b9fffb');
        }
      });
      look('aquarium',x+28,y+7,'Fish tank','Three little fish weave through the plants. A stream of bubbles rises beside them.',box(x-2,y-47,60,47));
    }
    function christmasTree(x,y){
      block('tree',x-19,y-10,40,12);e(x,y,23,4,shade);
      beam(x-4,y-21,8,22);
      for(let i=3;i>=0;i--){
        const t=y-54+i*9,s=10+i*4;
        f([[x,t],[x+s,t+19],[x+s-3,t+21],[x,t+24],[x-s,t+20]],'#154937');
        f([[x,t],[x+s-1,t+17],[x,t+21],[x-s,t+18]],'#26844d');
        f([[x,t+1],[x-2,t+18],[x-s+2,t+16]],'#54ad4c');
        for(let j=-s+4;j<s-3;j++)
          r(x+j,t+17-Math.round(4*(j/s)**2),1,1,gold);
      }
      e(x,y-53,9,8,'#ffdb6640');
      for(let i=0;i<5;i++){
        const a=i*Math.PI*.4;
        f([[x,y-53],[x+Math.sin(a)*8,y-53-Math.cos(a)*8],[x+Math.sin(a+2.51)*6,y-53-Math.cos(a+2.51)*6]],'#ffd93d');
      }
      e(x,y-53,2,2,linen);
      for(const j of [-19,-9,7]){
        const size=j===7?12:10;
        frame(x+j,y-size,size,size,j===-9?'#6097b1':'#d14551');
        r(x+j+4,y-size,2,size-1,gold);r(x+j,y-size+3,size,1,gold);r(x+j+3,y-size-1,5,2,gold);
      }
      motion.push(({rect:r,ellipse:e},clock)=>{
        for(let i=0;i<19;i++){
          const row=i%4,a=x+noise(i,0)%(row*7+9)-row*3-5,b=y-40+row*9-i%3;
          const color=[gold,'#ff5571','#77ddff','#ff9871'][i%4];
          e(a,b,2,2,color);r(a,b-1,1,1,linen);
          if((i+Math.floor(clock*2))%4===0){r(a-2,b,5,1,'#fffeaa');r(a,b-2,1,5,linen);}
        }
      });
      look('tree',x,y+9,'Christmas tree','The lights blink in the glass ornaments. Three presents are tucked under the branches.',box(x-22,y-60,44,61));
    }
    r(0,0,w,h,'#1e2638');
    woodFloor(8,36,w-16,h-48);paper(8,w-16);
    beam(2,3,w-4,5);beam(2,h-12,w-4,7);
    beam(1,4,7,h-8);beam(w-8,4,7,h-8);
    const places=sizes[id]?{rabbit,upstairs}[id]():FarmWilmington.draw({
      id,time,w,h,canvas,r,e,f,ink,wood,cedar,honey,gold,linen,shade,blue,aqua,mint,rose,teal,violet,
      block,front,area,look,frame,beam,wall,threshold,tile,windowAt,picture,rug,planter,prop,motion,
      box,noise,targets,portal,mats,stairs,exit,phone,books,counter,steam,dining,couch,paper,
      lamp,bed,spot,tv,bathroom,fishTank,christmasTree,dynasty
    });
    for(const [x,y] of places)seats.push(point(x,y));
    const spawn=(targets.find(t=>t.id==='exit')||targets.find(t=>t.kind==='portal')).arrival;
    // Raised objects such as the dollhouse already obscure a walker
    // behind them. Their details belong to that same depth-sorted pass.
    const background=[];
    for(const item of insets[id]||[]){
      const [,x,y,w,h]=item;
      const face=fronts.find(b=>x>=b.x&&x+w<=b.x+b.w&&y>=b.y-b.h&&y+h<=b.y);
      if(face)(face.details??=[]).push(item);
      else background.push(item);
    }
    const levels=[null,canvas],inside=insets[id]||id==='parents-up';
    function paint(d,p,clock,time,sprites){
      const view=inside&&d.getTransform?.();
      const n=view?.a===2||view?.a===3?view.a:1;
      const detailed=n>1&&insets[id];
      const art=levels[n]??=refine(canvas,n);
      d.drawImage(art,0,0,w,h);
      if(detailed)paintInsets(d,background,view);
      for(const draw of motion)draw(p,clock);
      if(id==='parents'){
        FarmHouseScreens.paint(d,'tv',550,141,39,22);
        FarmHouseScreens.paint(d,'tablet',531,220,18,12);
      }
      if(id==='parents'||id==='parents-up')window.FarmCall?.paintHome(p,id,clock,time);
      if(id==='rabbit'||id==='upstairs')FarmHearth.decorate(p,id,time,clock);
      for(const {x,y,w,h,details} of fronts){
        sprites.push({y,draw:()=>{
          d.drawImage(art,x*n,(y-h)*n,w*n,h*n,x,y-h,w,h);
          if(detailed&&details)paintInsets(d,details,view);
        }});
      }
    }
    return {name,w,h,bounds,blocks,targets,spots,seats,spawn,paint,roomAt,use};
  }
  return {make};
})();
