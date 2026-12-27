// Timeline gestures, waveform clipping and a score-only track in the real dialog skin.
const {chromium}=require('playwright'), path=require('path'),assert=require('assert/strict');
const {pathToFileURL}=require('url');
const web=name=>path.resolve(__dirname,'../web',name);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const p=await browser.newPage({viewport:{width:320,height:568},hasTouch:true,isMobile:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(6000);
 const shoot=async name=>{if(process.env.PICTURES)await p.screenshot({path:process.env.PICTURES+'/timeline-'+name+'.png'});};
 try{
  await p.goto(pathToFileURL(web('index.html')).href);
  await p.evaluate(()=>{
   document.querySelector('#shade').hidden=false;
   document.querySelector('#panelTitle').textContent='Project tracks';
   window.calls=[];window.peaks=[];
   window.ProjectMix={wave:async(ctx,id,bins)=>{
    peaks.push([id,bins]);
    if(id==='bad')throw new Error('file absent');
    return Array.from({length:bins},(_,i)=>i<bins/2?0.1:Math.abs(Math.sin(i/17)*Math.cos(i/9)));
   }};
   window.arr={sources:[{audioId:'take',audioLength:20}],tracks:[
     {name:'Piano',style:'recording',clips:[{audioId:'take',start:0,duration:20}]},
     {name:'Violin',style:'strings',notes:Array.from({length:26},(_,i)=>({start:0.5*i,midi:50+Math.round(10*Math.sin(i/3)),duration:.39}))},
     {name:'Drums',mode:'percussion',mute:true,notes:Array.from({length:40},(_,i)=>({start:0.5*i,duration:.1}))}
   ]};
   window.tl=Timeline.create(document.querySelector('#body'),arr,{index:0,from:6,to:11,
     audio:()=>null,change:(...args)=>calls.push(args)});
  });
  await p.waitForSelector('.tl-media');await shoot('small');
  assert.deepEqual(await p.evaluate(()=>peaks),[['take',512]]);
  // Pixels well above the center line should contain peaks only in the
  // louder second half. The synthetic melody has dots in both halves.
  const painted=()=>p.evaluate(()=>Array.from(document.querySelectorAll('.tl-media')).map(n=>{
    const bits=n.getContext('2d').getImageData(0,0,n.width,n.height).data;
    const count=[0,0];
    for(let y=0;y<n.height*.3;y++)for(let x=0;x<n.width;x++){
      if(Math.abs(x-n.width/2)>4 && bits[(y*n.width+x)*4+3]>150)count[+(x>=n.width/2)]++;
    }
    return count;
  }));
  const ink=await painted();
  assert.equal(ink[0][0],0);assert.ok(ink[0][1]>10 && ink[1][0]>10);
  const widthOK=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector('#panel').scrollWidth<=document.querySelector('#panel').clientWidth);
  assert.ok(await widthOK());
  const lane=p.locator('.tl-stage').nth(1),box=await lane.boundingBox(),y=box.y+box.height/2;
  await p.touchscreen.tap(box.x+box.width/2,y);
  const last=()=>p.evaluate(()=>calls[calls.length-1]);
  let [i,a,b]=await last();assert.equal(i,1);assert.equal(a,b);assert.ok(Math.abs(a-10)<.15);
  await p.mouse.move(box.x+.7*box.width,y);await p.mouse.down();
  await p.mouse.move(box.x+.2*box.width,y,{steps:8});await p.mouse.up();
  [i,a,b]=await last();assert.equal(i,1);assert.ok(Math.abs(a-4)<.15 && Math.abs(b-14)<.15);
  const cdp=await p.context().newCDPSession(p);
  const touch=(type,at)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:at?[{x:box.x+box.width*at,y}]:[]});
  await touch('touchStart',.2);await touch('touchMove',.4);await touch('touchEnd');
  [i,a,b]=await last();assert.equal(i,1);assert.ok(Math.abs(a-8)<.15 && Math.abs(b-14)<.15);
  await touch('touchStart',.1);await touch('touchMove',.3);await touch('touchCancel');
  assert.deepEqual(await last(),[i,a,b]);
  await p.click('.tl-all');assert.deepEqual(await last(),[1,0,12.89]);
  await p.fill('.tl-start','1.25');await p.press('.tl-start','Enter');
  await p.fill('.tl-end','5.5');await p.press('.tl-end','Enter');
  assert.deepEqual(await last(),[1,1.25,5.5]);
  await p.locator('.tl-track').first().click();
  assert.deepEqual(await last(),[0,1.25,5.5]);
  await p.locator('.tl-zoom').last().click();
  assert.equal(await p.isVisible('.tl-pan'),true);
  await p.evaluate(()=>tl.cursor(17));
  assert.ok(await p.evaluate(()=>+document.querySelector('.tl-pan').value>0));
  assert.equal(await p.locator('.tl-playhead:visible').count(),4);
  await shoot('zoom');await p.evaluate(()=>tl.cursor(null));
  assert.equal(await p.locator('.tl-playhead:visible').count(),0);
  await p.click('.tl-scale');assert.equal(await p.isVisible('.tl-pan'),false);
  await p.setViewportSize({width:768,height:1024});
  await p.evaluate(()=>{
    arr.tracks[0].clips=[{audioId:'take',start:0,offset:10,sourceDuration:10,duration:12},{audioId:'bad',start:15,duration:5}];
    tl.set(2,15,20);
  });
  await p.waitForSelector('.tl-warning:visible');
  assert.ok((await painted())[0][0]>10,'A trim should offset the visible source waveform');
  assert.equal(await p.inputValue('.tl-start'),'15');
  assert.deepEqual(await last(),[0,1.25,5.5]);
  assert.ok(await widthOK());await shoot('tablet');
  await p.evaluate(()=>{tl.destroy();tl.cursor(1);tl.destroy();});
  assert.equal(await p.locator('.timeline').count(),0);
  assert.deepEqual(errors,[]);console.log('Passed timeline, touch, reverse drag, fields, zoom, pan follow and teardown.');
 }catch(e){console.error(e,errors);await shoot('failure');process.exitCode=1;}
 finally{await browser.close();}
})();
