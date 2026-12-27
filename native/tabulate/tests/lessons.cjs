// Short guided lessons. Only the microphone input is simulated.
const assert=require('assert/strict'),path=require('path'),{pathToFileURL}=require('url');
const {chromium}=require('playwright');
const url=pathToFileURL(path.resolve(__dirname,'../web/index.html')).href;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const p=await browser.newPage({viewport:{width:320,height:568},hasTouch:true,isMobile:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(12000);
 const c=id=>p.click('#'+id), next=()=>c('tourNext'), act=()=>c('tourAction');
 const target=id=>p.waitForSelector(id+'.tourTarget');
 const tile=id=>p.click('[data-lesson="'+id+'"]');
 const learn=async (id,own=true)=>{
   await tile(id);await c(own?'lessonOwn':'startDemo');await p.waitForSelector('#tour');
 };
 const first=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes[0]);
 const shoot=async name=>{
   if(process.env.PICTURES)await p.screenshot({path:process.env.PICTURES+'/lessons-'+name+'.png'});
 };
 async function melody(pitches){
   const rate=16000, pcm=Buffer.alloc(rate*2*(pitches.length+1));
   pitches.forEach((midi,j)=>{
    const hz=440*Math.pow(2,(midi-69)/12);
    for(let i=0;i<rate/2;i++){
     const t=i/rate,phase=2*Math.PI*hz*t;
     pcm.writeInt16LE(Math.round(9000*Math.min(1,t*40,(.5-t)*40)*(Math.sin(phase)+.3*Math.sin(2*phase))),2*(i+rate/8+j*rate));
    }
   });
   await p.waitForFunction(()=>window.command==='start');
   await p.evaluate(data=>{window.tabulateInput('start',16000);window.tabulateInput('pcm',data);},pcm.toString('base64'));
   await p.waitForFunction(()=>document.querySelector('#tourAction').textContent==='Stop');
   await act();await p.waitForFunction(()=>window.command==='stop');
   await p.evaluate(()=>window.tabulateInput('stop',''));
 }
 async function project(layer){
   await learn(layer?'layer':'splice',false);
   await target('#tracks');const original=(await first()).id;
   const saved=()=>p.evaluate(id=>JSON.parse(localStorage.getItem('tabulate.v1')).takes.find(t=>t.id===id).arrangement,original);
   await act();
   if(layer){await target('#mixAdd');await act();}
   else{
    await target('.tl-current .tl-stage');await p.waitForFunction(()=>{const n=document.querySelector('.tl-media');return Array.from(n.getContext('2d').getImageData(0,0,n.width,n.height).data).some((v,i)=>i%4===3 && v>150 && Math.floor(i/4/n.width)<n.height*.3);});await shoot('passage');
    await act();await target('#mixReplace');await act();
   }
   await target('#mixExample');await act();
   await target('#mixAfter');await shoot('preview');await act();
   await target('#mixApply');await act();
   if(layer){
     await target('#mixScore');await act();await target('#mixStaff');await shoot('score');
     assert.ok((await saved()).tracks.length>1);
   }else{
     await target('#mixRegion');
     assert.ok((await saved()).tracks[0].clips.length>1);
   }
   await next();await p.waitForSelector('.lessonGrid');
 }
 try{
  await p.addInitScript(()=>{window.TabulateAndroid={postMessage:value=>{window.command=value;}};});
  await p.goto(url);await c('tutorials');
  assert.equal(await p.locator('.lessonTile svg').count(),10);
  await shoot('phone');await p.setViewportSize({width:768,height:1024});await shoot('tablet');
  await p.setViewportSize({width:320,height:568});
  await learn('record');await target('#record');await act();await melody([60,64,67,72]);
  await target('#play');const take=await first();assert.ok(take.notes.length>=3);
  await next();await target('#fix');await act();await target('#body > label select');await next();
  await learn('edit');await target('#tone0');await act();
  await p.getByLabel(/^Pitch/).selectOption('61');await target('#body .primary');await act();
  await target('#play');assert.equal((await first()).notes[0].midi,61);
  await next();await next();
  await learn('sing');await act();await target('#body .primary');await act();await melody([64,67,69]);
  await p.waitForSelector('#body .primary');await shoot('sing');await p.click('#body .primary');
  await target('#play');assert.ok((await first()).guides.length);
  await next();await next();await next();
  await learn('read');await act();await p.waitForSelector('[data-clef-value]');
  await next();await act();await target('#score');await next();await act();await target('#tab');await next();
  await learn('sound');await act();await p.click('[data-instrument=piano]');await next();await next();
  await learn('save');await act();await target('#historyContent .take-star');await next();await act();await next();
  await learn('clean');await next();await act();await target('#renderAudio');await next();await act();await target('#body .request');await next();
  await learn('parts');await act();await target('#partSetup');await act();await target('#partCount');await next();await next();
  await project(false);await project(true);
  await c('fullTour');assert.ok(await p.isVisible('#startDemo'));
  assert.deepEqual(errors,[]);
  console.log('All ten short tutorials handled the real controls. Tested voice input, editing, a splice, and two tracks.');
 }catch(e){console.error(e,errors,(await p.innerText('body')).slice(-650));await shoot('failure');process.exitCode=1;}
 finally{await browser.close();}
})();
