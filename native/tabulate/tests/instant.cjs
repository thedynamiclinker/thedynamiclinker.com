// Record with the app in its default mode. A user tapping a table should not
// have to choose the right staff or decide how to transfer a file.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {openRecorder,capture,saved,checkFile}=require('./original.cjs');
function taps(rate){
 const n=Math.round(4.04*rate),w=Buffer.alloc(44+2*n);
 w.write('RIFF');w.writeUInt32LE(w.length-8,4);w.write('WAVEfmt ',8);w.writeUInt32LE(16,16);
 w.writeUInt16LE(1,20);w.writeUInt16LE(1,22);w.writeUInt32LE(rate,24);w.writeUInt32LE(2*rate,28);
 w.writeUInt16LE(2,32);w.writeUInt16LE(16,34);w.write('data',36);w.writeUInt32LE(2*n,40);
 for(const [i,t] of [.17,.41,.6,1.21,1.55,1.82,2.44,2.83,3.21,3.54].entries()){
   for(let j=0;j<rate*.14;j++){
     const x=j/rate,y=Math.exp(-60*x)*(Math.sin(2*Math.PI*141*x)+.32*Math.sin(2*Math.PI*451*x));
     w.writeInt16LE(Math.round((i%2?8500:16300)*y),44+2*(Math.round(rate*t)+j));
   }
 }
 return w;
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const dir=process.env.FIX_SESSION;
 const run=async online=>{
  const p=await browser.newPage({viewport:{width:online?390:320,height:online?820:660},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(12000);let errors=[];
  p.on('pageerror',e=>errors.push(e));p.on('popup',()=>errors.push('unexpected window'));
  const shot=async name=>{if(dir)await p.screenshot({path:path.join(dir,(online?'agent':'offline')+'-'+name+'.png')});};
  const tap=id=>p.tap('#'+id);
  if(online)await p.addInitScript(()=>{
    window.calls=[];
    window.TabulatePlan={command(type,str){
     const data=JSON.parse(str);calls.push({type,data});
     if(type==='review')return;
     const detail={type,requestId:data.requestId,selected:1,accounts:[{}, {connected:true,email:'test'}],
       textModels:type==='textModels'?[{slug:'test',display:'Test account'}]:[]};
     setTimeout(()=>dispatchEvent(new CustomEvent('plan-result',{detail})),15);
    }};
  });
  try{
   const rate=await openRecorder(p);const wav=taps(rate);
   if(!online){await tap('settings');await p.selectOption('#guideLanguage','en-zh');await tap('close');}
   await tap('record');await capture(p,wav);await p.waitForSelector('#original[data-saved=yes]');
   const state=()=>p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
   const source=(await state())[0];assert.equal(source.mode,'sheet');await shot('ready');
   await tap('ask');await p.fill('.request','Make my tabs sounds like a hi-hat.');await shot('input');
   await tap('planRequest');
   if(online){
     await p.waitForFunction(()=>calls.some(c=>c.type==='review'));
     const calls=await p.evaluate(()=>window.calls);assert.deepEqual(calls.map(c=>c.type),['status','textModels','review']);
     const d=calls[2].data;assert.equal(d.account,1);
     const req=JSON.parse(d.input);assert.equal(req.notes.length,10);assert.equal(req.part,'rhythm');
     let reply='{"piano":false,"timing":false,"pitch":false,"edits":[],"drum":"hat","gain":1,"noise":0,"mix":1}';
     if(dir){
       fs.writeFileSync(path.join(dir,'original.wav'),wav);
       fs.writeFileSync(path.join(dir,'outgoing.txt'),d.instructions+'\n\n'+d.input);
       await shot('working');
       const dest=path.join(dir,'incoming.json');
       for(let i=0;i<165 && !fs.existsSync(dest);i++)await p.waitForTimeout(500);
       reply=fs.readFileSync(dest,'utf8');
     }
     await p.evaluate(detail=>dispatchEvent(new CustomEvent('plan-result',{detail})),{type:'review',requestId:d.requestId,result:reply});
   }
   await p.waitForSelector('#fixResult');await shot('finished');
   assert.equal((await state()).length,2);
   const item=(await state())[0];assert.equal(item.mode,'percussion');assert.equal(item.notes.length,10);
   assert.equal(item.sourceTake,source.id);assert.match(item.title,/Hi-hat/);
   assert.doesNotMatch(await p.textContent('#body'),/paste|json|schema|\\\{|another app/i);
   assert.ok(await p.evaluate(()=>document.querySelector('#panel').scrollWidth<=document.querySelector('#panel').clientWidth+1));
   if(online)assert.doesNotMatch(await p.innerText('#body'),/Edited on this device/);
   await tap('afterAudio');await p.waitForFunction(()=>window.lastBuffer && document.querySelector('#previewScore .playing'));await tap('afterAudio');
   const edited=Buffer.from(await p.evaluate(async id=>{
     const w=new Uint8Array(await Originals.read(id));let s='';
     for(let j=0;j<w.length;j+=4096)s+=String.fromCharCode(...w.subarray(j,j+4096));
     return btoa(s);
   },item.audioId),'base64');
   assert.equal(edited.subarray(0,4).toString(),'RIFF');assert.notDeepEqual(edited,wav);
   if(dir&&online)fs.writeFileSync(path.join(dir,'output.wav'),edited);
   await tap('openEdit');await p.waitForSelector('#shade',{state:'hidden'});
   await p.waitForFunction(id=>document.querySelector('#original').dataset.saved==='yes' && JSON.parse(localStorage['tabulate.v1']).takes[0].id===id,item.id);
   await p.reload();await p.waitForSelector('#original[data-saved=yes]');
   await checkFile(p,item,edited);await checkFile(p,source,wav);
   assert.deepEqual(await p.evaluate(()=>commands),[]);
   assert.deepEqual(errors,[]);
   console.log(online?'Account':'Local','4.04 seconds / default sheet → 10 hats, no external action, separate WAV, playback, history and reload.');
  }catch(e){console.error(await p.innerText('#body'),errors);throw e;}
  finally{await p.close();}
 };
 try{await run(true);await run(false);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
