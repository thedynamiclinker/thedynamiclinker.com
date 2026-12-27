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
  });
  await tap('ask');
  const before=await state();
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
    try{await current.saveCopy({buffer,bytes:Studio.wave(buffer,false)},()=>!canceled);}
    catch(e){reason=e.name;}
    finally{Originals.prepare=prepare;Originals.save=save;Storage.prototype.setItem=put;}
    return [reason,!!id,!!await Originals.read(id)];
   },failure);
   assert.deepEqual(result,[failure==='cancel'?'AbortError':'Error',true,false]);
   assert.deepEqual(await state(),before);
  }
  await checkFile(p,original,input);
  assert.deepEqual(errors,[]);
  console.log('Tested empty score, cancellation, metadata rollback and audio write failure.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
