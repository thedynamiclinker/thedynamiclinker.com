// Test the Studio save contract independently of any model or account.
'use strict';
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const {openRecorder,recording,capture,checkFile}=require('./original.cjs');
const Tab=require('../web/tab.js'),Music=require('../web/music.js');

// Legacy frets, C2..D-sharp 2, and new low E1..B1 notes cannot alias.
const scale=Tab.fit(Array.from({length:61},(_,i)=>({start:i/10,duration:.1,midi:i+28})));
assert.deepEqual(Tab.decode(Tab.encode(scale)),scale);
const frets=Array.from({length:8},(_,i)=>({start:i/10,duration:.1,s:5,f:i+17,midi:i+57}));
assert.deepEqual(Tab.decode(Tab.encode(frets)),frets);
assert.throws(()=>Tab.decode(Buffer.from([162,0,0,0,10]).toString('base64url')));
const bassScale=scale.slice(0,8);
assert.deepEqual(Music.fix(bassScale,{pitch:true,scale:'chromatic',minMidi:28}),bassScale);
assert.equal(Music.fix(bassScale,{pitch:true,scale:'chromatic'})[0].midi,36);

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const p=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:360,height:760}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(9000);
 const tap=id=>p.tap('#'+id);
 const state=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')));
 try{
  const rate=await openRecorder(p),input=recording(rate,1,[]);
  await tap('record');await capture(p,input);
  await p.waitForSelector('#original[data-saved=yes]');
  const original=(await state()).takes[0];
  assert.equal(original.notes.length,0);
  assert.equal(original.mode,'sheet');
  await p.evaluate(()=>{
   Studio.open=config=>{window.current=config;config.dialog('Test save');};
   window.copySound=async function(name,pitches){
    const ac=current.audio(),t=current.take;
    const clip=await ac.decodeAudioData(await Originals.read(t.audioId));
    const hits=t.notes.length?t.notes:[.09,.45,.87,1.23].map(start=>({midi:60,start,duration:.1}));
    const params={drum:name,pitches,mix:1,percussion:true,hits};
    const out=await DrumFix.render(ac,clip,hits,params);
    const bytes=new Uint8Array(Studio.wave(out,false));
    const item=await current.saveCopy(out,params,name==='hat'?'Hi-hat':'Bass guitar');
    const stored=new Uint8Array(await Originals.read(item.audioId));
    if(bytes.length!==stored.length || !bytes.every((x,i)=>x===stored[i]))throw Error('Saved PCM differs');
    if(!out.getChannelData(0).some(v=>Math.abs(v)>.01))throw Error('Silent output');
    window.copy=item;
   };
  });
  await tap('ask');
  await p.evaluate(()=>copySound('hat',[]));
  const [hat,old]=(await state()).takes;
  assert.deepEqual(old,original);assert.equal(hat.title,'Take 1 · Hi-hat');
  assert.equal(hat.mode,'percussion');assert.equal(hat.notes.length,4);
  assert.notEqual(hat.audioId,old.audioId);
  assert.equal(await p.textContent('#historyCount'),'2');
  assert.equal(await p.textContent('#kind'),original.title);
  await checkFile(p,original,input);
  await p.evaluate(()=>current.openCopy(copy));
  assert.equal(await p.isVisible('#shade'),false);
  assert.equal(await p.textContent('#kind'),hat.title);
  await tap('ask');await p.evaluate(()=>copySound('bass',[28,35,40]));
  const before=await state(),bass=before.takes[0];
  assert.equal(bass.mode,'sheet');assert.equal(bass.instrument,'bass');
  assert.deepEqual(bass.notes.map(n=>n.midi),[28,35,40,28]);
  assert.deepEqual(bass.notes.map(n=>n.start),hat.notes.map(n=>n.start));
  assert.deepEqual(bass.raw,bass.notes);assert.deepEqual(before.takes.slice(1),[hat,old]);

  // Force aborts before and after writing the separate audio store.
  for(const failure of ['cancel','metadata','audio']){
   const result=await p.evaluate(async failure=>{
    const prepare=Originals.prepare,save=Originals.save,put=Storage.prototype.setItem;
    const buffer=current.audio().createBuffer(1,5000,44100);
    let id,canceled=false,reason;
    Originals.prepare=(t,data)=>{prepare(t,data);id=t.audioId;};
    Originals.save=async key=>{
     if(failure==='audio')throw Error('Test write failure');
     await save(key);
     if(failure==='cancel')canceled=true;
    };
    Storage.prototype.setItem=function(k,v){
     if(failure==='metadata' && k==='tabulate.v1')throw Error('Test quota');
     return put.call(this,k,v);
    };
    try{await current.saveCopy(buffer,{cancelled:()=>canceled},'Failure');}
    catch(e){reason=e.name;}
    finally{Originals.prepare=prepare;Originals.save=save;Storage.prototype.setItem=put;}
    return [reason,!!id,!!await Originals.read(id)];
   },failure);
   assert.deepEqual(result,[failure==='cancel'?'AbortError':'Error',true,false]);
   assert.deepEqual(await state(),before);
  }
  await p.evaluate(()=>current.openCopy(copy));
  await tap('ask');
  const retuned=await p.evaluate(async()=>{
   const t=current.take,ac=current.audio(),notes=JSON.parse(JSON.stringify(t.notes));
   notes[1].midi=37;notes[1].start+=.01;notes[1].duration-=.01;
   const opts={notes,pitch:true,timing:true,noise:0,gain:1,from:0,to:t.audioLength};
   const clip=await ac.decodeAudioData(await Originals.read(t.audioId));
   const out=await Repair.render(ac,clip,t.raw,notes,opts);
   return current.saveCopy(out,opts,'Tuned');
  });
  assert.deepEqual(retuned.notes,retuned.raw);
  assert.equal(retuned.notes[1].midi,37);
  assert.equal(retuned.notes[1].start,bass.notes[1].start+.01);
  assert.deepEqual((await state()).takes.slice(1),before.takes);
  await p.reload();await p.waitForSelector('#original[data-saved=yes]');
  assert.equal(await p.textContent('#kind'),retuned.title);
  await checkFile(p,original,input);await tap('original');await p.waitForFunction(()=>!!window.lastBuffer);
  assert.deepEqual(errors,[]);
  console.log('Smart edit WAVs survive reopen. Empty-score taps, bass links, corrected pitch and timing, cancellation and storage failures passed.');
 }catch(e){console.error(e,errors,(await p.innerText('body')).slice(-550));process.exitCode=1;}
 finally{await browser.close();}
})();
