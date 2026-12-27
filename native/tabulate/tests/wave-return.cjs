// The renderer can return a finished performance without a score or a sound design.
const assert=require('assert/strict');
const {chromium}=require('playwright');
const {openRecorder,capture,recording,saved,checkFile}=require('./original.cjs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const p=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:375,height:810}});
 const tap=id=>p.tap('#'+id),errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
 try{
  const rate=await openRecorder(p),before=recording(rate,1,[60,63,62]),after=recording(rate,1,[72,75,74,71,72]);
  await tap('record');await capture(p,before);
  const source=await saved(p,'Take 1');
  await tap('ask');
  const words='Make this sound like a teaspoon orchestra and add two notes.';
  await p.fill('.request',words);
  await tap('fixSettings');await p.tap('#fixPrefs .fixLog summary');await tap('fixRemote');
  await p.fill('#fixUrl','https://audio.example.org/edit');await tap('finishedAudio');await tap('planRequest');
  await p.waitForFunction(()=>commands.some(c=>c.startsWith('agentAudio:')));
  const msg=await p.evaluate(()=>{
    const text=JSON.parse(commands.find(c=>c.startsWith('agentAudio:')).slice(11)).text;
    for(let k=0;k<50;k++){tabulateInput('audioReady','');if(commands.at(-1)==='audio:finish')break;}
    return text;
  });
  assert.equal(msg,words);
  await p.evaluate(s=>tabulateInput('audioPlan',s),'data:audio/wav;base64,'+after.toString('base64'));
  await p.waitForSelector('#fixResult');
  const [result,prev]=await p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
  assert.equal(prev.id,source.id);assert.equal(result.sourceTake,source.id);
  assert.deepEqual(result.notes.map(n=>n.midi),[72,75,74,71,72]);
  await checkFile(p,result,after);await checkFile(p,source,before);
  assert.deepEqual(errors,[]);
  console.log('Finished WAV, plain instructions, automatic transcription, independent length and identical saved samples passed.');
 }catch(e){console.error(await p.innerText('#body').catch(()=>''));throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
