// The demo must really transcribe and attach the audio, with no prewritten score.
const {chromium}=require('playwright'), path=require('path'),{pathToFileURL}=require('url');
const assert=require('assert/strict'),fs=require('fs');
const url=pathToFileURL(path.resolve(__dirname,'../web/index.html')).href;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(12500);
 const shoot=async name=>{if(process.env.PICTURES)await p.screenshot({path:process.env.PICTURES+'/'+name+'.png',fullPage:true});};
 const first=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes[0]);
 const button=name=>p.locator('#panel').getByRole('button',{name});
 try{
 await p.addInitScript(()=>{
   window.TabulatePlan={command(type,raw){
     let data=JSON.parse(raw);
     const reply={type,requestId:data.requestId,apiConnected:true};
     if(type==='apiRender'){
       window.last=data;reply.message='API unavailable for test';
     }
     setTimeout(()=>dispatchEvent(new CustomEvent('plan-result',{detail:reply})),0);
   }};
 });
 await p.goto(url); await shoot('start');
 await p.click('#demo');await p.click('#startDemo');await p.locator('#tourNext').waitFor();
 await p.locator('#original[data-saved=yes]').waitFor();
 const take=await first();
 const line=take.parts.voice.notes;
 console.log('Moonlight demo',line.length,'upper notes',take.audioLength.toFixed(2),'seconds');
 assert.ok(line.length>20 && take.audioLength>40 && take.audioLength<41);
 await shoot('demo');await p.click('.lessonAction');
 await p.waitForFunction(()=>document.querySelector('#seek').value>20);
 await p.click('#original');await p.click('#tourNext');await p.click('.lessonAction');
 assert.equal(await p.innerText('#playLabel'),'Stop');
 await p.click('#play');
 for(let i=0;i<2;i++)await p.click('#tourNext');
 await p.click('.lessonAction');
 await p.getByLabel(/^Pitch/).selectOption(String(line[0].midi+1));
 await button('Save changes').click();
 assert.equal((await first()).parts.voice.notes[0].midi,line[0].midi+1);
 assert.deepEqual((await first()).parts.guitar,take.parts.guitar);
 for(let i=0;i<3;i++)await p.click('#tourNext');
 await p.click('.lessonAction');await shoot('beforefix');
 await p.fill('.request','Please reduce the conversation over the piano.');
 await p.click('#planRequest');
 await p.waitForSelector('.fixStatus.danger');
 assert.equal(await p.evaluate(async()=>{
   const original=await Originals.read(JSON.parse(localStorage['tabulate.v1']).takes[0].audioId);
   const data=atob(window.last.audioUrl.split(',')[1]);
   return window.last.audioUrl.startsWith('data:audio/mpeg;base64,') && original.byteLength===data.length &&
     new Uint8Array(original).every((b,i)=>b===data.charCodeAt(i));
 }),true);
 assert.equal((await first()).audioId,take.audioId);
 await p.click('#close');
 await p.click('#endTour');
 await p.click('#settings');await p.selectOption('#guideLanguage','en-zh');await p.click('#close');
 await p.setViewportSize({width:320,height:660});await shoot('small');
 await p.click('#ask');await shoot('smallstudio');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 console.log('Passed interactive demo, original, guided score edit, unchanged MP3 upload, remote failure retains original.');
 } catch(e){console.error(e,errors,(await p.locator('body').innerText()).slice(-650)); await shoot('failure');process.exitCode=1;}
 finally{await browser.close();}
})()
