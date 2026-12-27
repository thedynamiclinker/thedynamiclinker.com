// The demo must really transcribe and filter the audio, with no prewritten score.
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
 await p.goto(url); await shoot('start');
 await p.click('#demo');await p.click('#startDemo');await p.locator('#tourNext').waitFor();
 await p.locator('#original[data-saved=yes]').waitFor();
 const take=await first();
 console.log('Moonlight demo',take.notes.length,'notes',take.audioLength.toFixed(2),'seconds');
 assert.ok(take.notes.length>20 && take.audioLength>40 && take.audioLength<41);
 await shoot('demo');await p.click('.lessonAction');
 await p.waitForFunction(()=>document.querySelector('#seek').value>20);
 await p.click('#original');await p.click('#tourNext');await p.click('.lessonAction');
 assert.equal(await p.innerText('#playLabel'),'Stop');
 await p.click('#play');
 for(let i=0;i<2;i++)await p.click('#tourNext');
 await p.click('.lessonAction');
 await p.getByLabel(/^Pitch/).selectOption(String(take.notes[0].midi+1));
 await button('Save changes').click();
 assert.equal((await first()).notes[0].midi,take.notes[0].midi+1);
 for(let i=0;i<3;i++)await p.click('#tourNext');
 await p.click('.lessonAction');await shoot('beforefix');
 await p.click('#renderAudio');
 await p.locator('#saveWav').waitFor({timeout:50000});
 await shoot('fixed');
 await p.click('#beforeAudio');await p.waitForTimeout(210);await p.click('#afterAudio');
 assert.equal(await p.innerText('#afterAudio'),'Stop');await p.click('#afterAudio');
 const file=p.waitForEvent('download');await p.click('#saveWav');
 const out=fs.readFileSync(await (await file).path());
 assert.equal(out.subarray(0,4).toString(),'RIFF');
 const rate=out.readUInt32LE(24);assert.equal(out.readUInt16LE(22),1);
 assert.equal(out.length-8,out.readUInt32LE(4));
 assert.ok(out.length>rate*40*2);
 if(process.env.PICTURES)fs.writeFileSync(process.env.PICTURES+'/result.wav',out);
 const energy=await p.evaluate(async()=>{
  const ac=new AudioContext(), take=JSON.parse(localStorage.getItem('tabulate.v1')).takes[0];
  const clip=await ac.decodeAudioData(await Originals.read(take.audioId));
  const data=clip.getChannelData(0);const energy=(a,b)=>data.slice(a*ac.sampleRate,b*ac.sampleRate).reduce((s,x)=>s+x*x,0);
  return [energy(21.6,23.6),energy(1.1,6)];
 });
 function db(a,b,n){let v=0;for(let i=Math.round(a*rate);i<Math.round(b*rate);i++)v+=(out.readInt16LE(44+2*i)/32768)**2;return 10*Math.log10(v/energy[n]);}
 const talk=db(21.6,23.6,0), keys=db(1.1,6,1);
 console.log('RMS change in speech-heavy and piano sections (dB)',talk,keys);
 assert.ok(talk<keys-3 && keys>-6);
 await p.click('#close');await p.click('#tourNext');
 await p.click('.lessonAction');await p.click('#planRequest');
 const prompt=await p.locator('textarea[aria-label="Review request"]').inputValue();
 assert.ok(prompt.includes('talking') && prompt.includes('durationSeconds'));
 const plan={gain:1,noise:0.75,piano:true,pitch:true,timing:false,from:0,to:null,edits:[{note:2,midi:62}]};
 await p.fill('#planReply',JSON.stringify({...plan,gain:500}));await button('Preview audio plan').click();
 await p.locator('#body .danger').first().waitFor();
 await p.fill('#planReply',JSON.stringify(plan));await button('Preview audio plan').click();
 assert.equal(await p.inputValue('#mix-noise'),'0.75');
 assert.equal((await first()).notes[1].midi,take.notes[1].midi);
 await button('Apply edits to score').click();
 assert.equal((await first()).notes[1].midi,62);
 assert.equal((await first()).audioId,take.audioId);
 await p.click('#endTour');
 await p.click('#settings');await p.selectOption('#guideLanguage','en-zh');await p.click('#close');
 await p.setViewportSize({width:320,height:660});await shoot('small');
 await p.click('#studio');await shoot('smallstudio');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 console.log('Passed interactive demo, original, guided score edit, real WAV repair and bounded ChatGPT edit plan.');
 } catch(e){console.error(e,errors,(await p.locator('body').innerText()).slice(-650)); await shoot('failure');process.exitCode=1;}
 finally{await browser.close();}
})()
