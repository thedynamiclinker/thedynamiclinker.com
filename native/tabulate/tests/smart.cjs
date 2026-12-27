// Capture, edit and export a realistic table rhythm. In CI the service and
// mobile upload confirmation are simulated. No user files or accounts are required.
'use strict';
const fs=require('fs'),path=require('path'),{chromium}=require('playwright');
const assert=require('node:assert/strict'),{openRecorder,capture,checkFile}=require('./original.cjs');
function rhythm(rate){
 const b=Buffer.alloc(44+2*Math.round(rate*5.88));
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
 b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);
 b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);
 for(let i=0;i<12;i++){
  const start=Math.round((.08+i*.477+(i%3)*.007)*rate);
  for(let j=0;j<rate*.2;j++){
   const t=j/rate, value=(i%2?.2:.56)*(.8*Math.sin(2*Math.PI*147*t)*Math.exp(-37*t)+.24*Math.sin(2*Math.PI*386*t)*Math.exp(-72*t));
   b.writeInt16LE(Math.round(value*32768),44+2*(start+j));
  }
 }
 return b;
}
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 const p=await b.newPage({viewport:{width:360,height:766},isMobile:true,hasTouch:true});
 p.setDefaultTimeout(10000);
 const errors=[];p.on('pageerror',e=>errors.push(e.stack));
 const tap=id=>p.tap('#'+id);
 const photo=async name=>{if(process.env.PICTURES)await p.screenshot({path:path.join(process.env.PICTURES,name+'.png')});};
 const ready=()=>p.waitForFunction(()=>document.querySelector('#planRequest')?.textContent==='Submit'&&!document.querySelector('#planRequest').disabled);
 try{
  await p.addInitScript(()=>{
    window.receipts=[];
    window.TabulatePlan={command(type,str){
      const d=JSON.parse(str);receipts.push({type,d});
      const data={type,requestId:d.requestId,accounts:[{email:'test',connected:true}],selected:0,
        textModels:[{slug:'test-one',display:'First model'},{slug:'test-two',display:'Second model'}]};
      if(type==='review')return;
      setTimeout(()=>dispatchEvent(new CustomEvent('plan-result',{detail:data})),5);
    }};
  });
  const rate=await openRecorder(p), original=rhythm(rate);
  await tap('rhythmMode');await tap('record');await capture(p,original);
  await p.waitForSelector('#original[data-saved=yes]');
  const item=await p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes[0]);
  assert.equal(item.notes.length,12);
  await tap('ask');await ready();
  await p.fill('.request','Make my tabs sounds like a hi-hat.');await photo('fix-before');
  assert.equal(await p.locator('#fixModel').isVisible(),false);
  await tap('fixSettings');await p.selectOption('#fixModel','test-two');await tap('fixSettings');
  assert.equal(await p.locator('#fixAttach,#fixPaste,#planReply,#fixRoute').count(),0);
  assert.doesNotMatch(await p.innerText('#body'),/share recording|another app|JSON|paste|copy instructions/i);
  await tap('planRequest');
  await p.waitForFunction(()=>receipts.some(r=>r.type==='review'));
  const pending=await p.evaluate(()=>receipts);
  assert.deepEqual(pending.map(r=>r.type),['status','review']);
  const data=pending[1].d, req=JSON.parse(data.input);
  assert.equal(data.model,'test-two');assert.equal(req.notes.length,12);
  assert.equal(req.part,'rhythm');assert.equal(req.notes[0].length,2);
  assert.ok(!data.input.includes(item.audioId) && data.input.length<1000);
  const folder=process.env.MANUAL_PLAN;
  let result={drum:'hat',mix:1,noise:0,gain:1,piano:false,pitch:false,timing:false,from:0,to:null,edits:[],description:'Play a closed hi-hat at each tap.'};
  if(folder){
    fs.writeFileSync(path.join(folder,'edit-request.txt'),data.instructions+'\n\n'+data.input);
    fs.writeFileSync(path.join(folder,'taps.wav'),original);
    for(let i=0;i<150 && !fs.existsSync(path.join(folder,'edit-reply.json'));i++)await p.waitForTimeout(500);
    result=JSON.parse(fs.readFileSync(path.join(folder,'edit-reply.json'),'utf8'));
  }
  await p.evaluate(({data,result})=>dispatchEvent(new CustomEvent('plan-result',{detail:{requestId:data.requestId,type:'review',result:JSON.stringify(result)}})),{data,result});
  await p.waitForSelector('#fixResult');assert.match(await p.innerText('#fixResult'),/Hi-hat/);
  assert.equal(await p.locator('#renderAudio,#mix-drum').count(),0);
  const takes=()=>p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
  const [copy,source]=await takes();assert.equal(source.audioId,item.audioId);
  assert.equal(copy.mode,'percussion');assert.equal(copy.notes.length,12);assert.notEqual(copy.audioId,source.audioId);
  assert.equal(copy.extension,'wav');
  assert.deepEqual(copy.notes.map(n=>n.start),source.notes.map(n=>n.start));
  assert.equal(await p.evaluate(()=>commands.some(c=>/^(shareAudio|agentAudio|audio:open)/.test(c))),false);
  await photo('fix-after');await p.click('#fixActivity > summary');await photo('fix-log');
  const activity=await p.innerText('#fixActivity');
  assert.match(activity,/No file uploaded/);assert.match(activity,/Saved/);assert.doesNotMatch(activity,/JSON|schema|\{|drum:|\[\[/);
  await p.click('#fixActivity > summary');await p.click('#afterAudio');
  await p.waitForFunction(()=>document.querySelector('#previewScore .playing')?.getBoundingClientRect().width>0);await p.click('#afterAudio');
  const samples=await p.evaluate(()=>Array.from(lastBuffer.getChannelData(0).slice(0,lastBuffer.sampleRate*.5)));
  const ratio=samples.reduce((s,v,i)=>s+(v-(samples[i-1]||0))**2,0)/samples.reduce((s,v)=>s+v*v,0);
  assert.ok(ratio>.1);
  await checkFile(p,item,original);
  if(folder){
    const raw=await p.evaluate(()=>{
      const bytes=new Uint8Array(Studio.wave(lastBuffer,false));let text='';
      for(let i=0;i<bytes.length;i+=4096)text+=String.fromCharCode(...bytes.subarray(i,i+4096));
      return btoa(text);
    });
    fs.writeFileSync(path.join(folder,'hats.wav'),Buffer.from(raw,'base64'));
  }
  await tap('openEdit');await p.waitForSelector('#original[data-saved=yes]');
  await p.reload();await p.waitForSelector('#original[data-saved=yes]');
  await p.tap('#takes');await p.tap('#take-'+source.id+' .take-score');await tap('ask');await ready();
  assert.equal(await p.inputValue('#fixModel'),'test-two');
  await p.fill('.request','Turn the beat into a bass guitar.');
  await tap('fixSettings');await p.click('#fixPrefs .fixLog summary');await tap('fixRemote');
  await p.fill('#fixUrl','https://audio.example.org/edit');await p.fill('#fixToken','example-token');
  await photo('fix-attach');await tap('planRequest');
  await p.waitForFunction(()=>commands.some(c=>c.startsWith('agentAudio:')));
  const transfer=await p.evaluate(()=>{
    const start=commands.find(c=>c.startsWith('agentAudio:'));
    let raw='';
    for(let i=0;i<30;i++){
      tabulateInput('audioReady','');const c=commands.at(-1);
      if(c==='audio:finish')break;
      raw+=atob(c.slice(11));
    }
    return {header:JSON.parse(start.slice(11)),raw:btoa(raw)};
  });
  assert.equal(transfer.header.token,'example-token');assert.match(transfer.header.text,/bass guitar/);
  assert.deepEqual(Buffer.from(transfer.raw,'base64'),original);
  await p.evaluate(r=>tabulateInput('audioPlan',JSON.stringify(r)),{...result,drum:'bass',pitches:[40,43,45],description:'Use a three-note bass pattern.'});
  await p.waitForSelector('#fixResult');assert.match(await p.innerText('#fixResult'),/Bass guitar/);
  await p.click('#fixActivity>summary');assert.match(await p.innerText('#fixActivity'),/Uploaded · Take 1/);
  assert.ok(!JSON.stringify(await p.evaluate(()=>Object.entries(localStorage))).includes('example-token'));
  await tap('close');await tap('ask');await ready();
  await p.fill('.request','Make this sound like a hi-hat');await tap('planRequest');
  await p.waitForFunction(()=>receipts.at(-1).type==='review');
  await p.evaluate(()=>dispatchEvent(new CustomEvent('plan-result',{detail:{requestId:receipts.at(-1).d.requestId,type:'review',result:'{"drum":"original"}'}})));
  await p.waitForSelector('#fixResult');assert.match(await p.innerText('#fixResult'),/Hi-hat/);
  assert.match(await p.innerText('#body'),/Edited on this device/);
  assert.doesNotMatch(await p.innerText('#body'),/JSON|paste|\{/i);
  assert.deepEqual(errors,[]);
  console.log('12 taps → one Submit → hi-hat WAV in History. Source, fallback, playback, uploads, bass and human-readable Activity passed.');
 }catch(e){console.error(e,errors,await p.locator('#body').innerText().catch(()=>''));process.exitCode=1;}
 finally{await b.close();}
})();
