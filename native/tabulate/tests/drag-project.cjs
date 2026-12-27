// Project gestures on the actual mobile app UI, including a real touch pointer.
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openRecorder,recording,capture,saved,checkFile}=require('./original.cjs');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[];
 page.setDefaultTimeout(7000);
 page.on('pageerror',e=>errors.push(e.message));
 const read=()=>page.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
 const owner=async()=> (await read()).find(t=>t.id===3);
 const tracks=async()=> (await owner()).arrangement.tracks;
 const shot=async name=>{if(process.env.PICTURES)await page.screenshot({path:process.env.PICTURES+'/drag-'+name+'.png'});};
 const at=async (s,f=.5)=>{
   const r=await page.locator(s).boundingBox();
   assert.ok(r,'Missing '+s);
   return {x:r.x+r.width*f,y:r.y+r.height/2};
 };
 const id=async()=> (await read()).map(t=>t.id);
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
 async function drag(kind,src,dst,x,end,photo){
   const a=await at(src);
   if(kind==='mouse'){
    await page.mouse.move(a.x,a.y);await page.mouse.down();
    await page.mouse.move(a.x-8,a.y-10);
   }else{
    await touch('touchStart',a);await touch('touchMove',{x:a.x-8,y:a.y-10});
   }
   await page.waitForSelector('.tk-ghost');
   const b=await at(dst,x);
   if(kind==='mouse')await page.mouse.move(b.x,b.y,{steps:6});
   else await touch('touchMove',b);
   if(photo)await shot(photo);
   if(kind==='mouse'){
    if(end==='cancel')await page.keyboard.press('Escape');
    await page.mouse.up();
   }else await touch(end==='cancel'?'touchCancel':'touchEnd');
   await page.locator('.tk-ghost').waitFor({state:'detached'});
   assert.equal(await page.locator('.tk-landing, .mixLanding, .tk-dock, .tk-lifted').count(),0);
 }
 try{
   const rate=await openRecorder(page), wavs=[],sources=[];
   for(let i=1;i<=4;i++){
     const wav=recording(rate,1,[60+i,64+i,65+i]);
     await page.tap('#record');await capture(page,wav);
     sources[i]=await saved(page,'Take '+i);wavs[i]=wav;
   }
   await page.tap('#takes');
   const grip='#take-4 .take-layer';
   await drag('touch',grip,'#take-3',.5,'cancel');
   assert.ok(!(await owner()).project);
   await drag('touch',grip,'#take-3',.5,'drop','history');
   await page.waitForSelector('.tl-row[data-track="1"]');
   assert.deepEqual((await tracks()).map(t=>t.clips[0].audioId),[sources[3].audioId,sources[4].audioId]);
   assert.equal((await owner()).revisions.length,1);
   // Wait for the project dialog to finish laying out after the touch drop.
   await page.waitForFunction(()=>document.querySelector('.mixReport').textContent.includes('Saved'));
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   await page.locator('#mixUndo').tap();await page.locator('.tl-row').nth(1).waitFor({state:'detached'});assert.equal((await tracks()).length,1);
   await page.locator('#mixRedo').tap();await page.locator('.tl-row').nth(1).waitFor();assert.equal((await tracks()).length,2);
   // Page through the shelf, then layer a third take.
   const clip=n=>'.mixClip[data-clip="'+n+'"]';
   await page.tap('#mixFind');await page.fill('.mixFind','Take 1');
   assert.equal(await page.locator('.mixClip').count(),1);
   assert.ok(await page.isVisible(clip(1)));
   await page.tap('#mixFind');await page.tap('#mixNext');
   await drag('mouse',clip(1),'#mixAdd',.5,'cancel');
   assert.equal((await tracks()).length,2);
   await drag('mouse',clip(1),'#mixAdd',.5,'drop','add');
   assert.equal((await tracks()).length,3);
   assert.equal((await tracks())[2].clips[0].audioId,sources[1].audioId);
   assert.deepEqual(await id(),[3,4,2,1]);
   // Dropping over existing audio must offer a preview first.
   const lane='.tl-row[data-track="0"] .tl-stage';
   await page.tap('.tl-row[data-track="0"] .tl-track');
   for(const [field,x] of [['.tl-start','.25'],['.tl-end','1.25']]){
     await page.fill(field,x);await page.press(field,'Enter');
   }
   await drag('touch',clip(2),lane,.4,'drop','replace');
   assert.equal(await page.inputValue('#mixMode'),'fit');
   assert.equal((await tracks())[0].clips.length,1);
   await page.tap('#mixApply');
   const patch=(await tracks())[0].clips[1];
   assert.equal(patch.audioId,sources[2].audioId);
   assert.ok(Math.abs(patch.start-.25)<.002 && Math.abs(patch.duration-1)<.002);
   await page.tap('#mixUndo');
   assert.equal((await tracks())[0].clips.length,1);
   // A zoomed point outside the selection is an insert at the displayed time.
   await page.tap('.tl-row[data-track="0"] .tl-track');
   await page.press('.tl-track >> nth=0','Home');
   await page.locator('.tl-zoom').last().tap();
   await drag('mouse',clip(2),lane,.7,'drop');
   assert.equal(await page.inputValue('#mixMode'),'insert');
   await page.tap('#mixApply');
   const insert=(await tracks())[0].clips[1];
   assert.ok(Math.abs(insert.start-.7)<.03);
   await page.tap('#mixUndo');
   await page.tap('#close');await page.tap('#takes');
   await page.tap('#take-4 .take-star');await page.tap('#starsFilter');
   // A project hidden by filters can still receive a dropped take.
   assert.equal(await page.locator('#take-3').count(),0);
   await drag('mouse',grip,'.tk-destination[data-take="3"]',.5,'drop','dock');
   assert.equal((await tracks()).length,4);
   await page.tap('#mixUndo');await page.tap('#close');await page.tap('#takes');
   // No drag required for keyboard or single-tap input.
   await page.press(grip,'Enter');
   await page.fill('.tk-find','Take 3');
   await page.press('.tk-pick','Enter');
   assert.equal((await tracks()).length,4);
   await page.tap('#mixUndo');await page.press(clip(2),'Enter');
   await page.press('#mixLayer','Enter');
   assert.equal((await tracks()).length,4);
   await page.tap('#close');
   await page.setViewportSize({width:320,height:568});
   await page.reload();await page.tap('#takes');await page.tap('#take-3 .take-mix');
   await page.waitForSelector('.tl-row[data-track="3"]');
   assert.equal((await tracks())[3].clips[0].audioId,sources[2].audioId);
   assert.ok(await page.locator('#panel').evaluate(node=>node.scrollWidth<=node.clientWidth+1));
   for(let i=1;i<=4;i++)await checkFile(page,sources[i],wavs[i]);
   assert.deepEqual(errors,[]);
   console.log('History and project drag, touch, keyboard, cancel, filtered drops, zoomed splice, undo and original WAVs passed.');
 }catch(e){
   console.error(e,errors,await page.innerText('#body').catch(()=>''));
   await shot('failed');process.exitCode=1;
 }finally{await browser.close();}
})();
