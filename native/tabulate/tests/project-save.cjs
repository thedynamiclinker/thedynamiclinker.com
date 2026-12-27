// Project files must be durable before commit and remain reachable through Undo.
const assert=require('assert/strict'),{chromium}=require('playwright');
const {openRecorder,recording,saved,checkFile}=require('./original.cjs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
 const click=id=>p.click('#'+id);
 const takes=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes);
 const state=async()=> (await takes()).find(t=>t.id===1).arrangement;
 const upload=(id,buffer)=>p.setInputFiles('#'+id,{name:'instrument.wav',mimeType:'audio/wav',buffer});
 try{
  const rate=await openRecorder(p);
  const a=recording(rate,1,[60,62,64,65]), b=recording(rate,1,[65,67,69]);
  await upload('file',a);const original=await saved(p,'Take 1');
  await click('tracks');await click('mixAdd');
  // Delay the write so the UI cannot offer a clip that exists only in memory.
  await p.evaluate(()=>{
    const save=Originals.save;
    Originals.save=id=>new Promise(resolve=>{
      window.finishWrite=()=>{Originals.save=save;resolve(save(id));};
    });
  });
  await upload('mixFile',b);
  await p.waitForSelector('#panelTitle:text("Saving recording")');
  assert.equal(await p.isVisible('#mixApply'),false);
  await p.evaluate(()=>finishWrite());await click('mixApply');
  const patch=(await takes()).find(t=>t.id===2);
  await checkFile(p,patch,b);
  await click('mixEdit');await click('mixCopy');await click('mixUndo');
  assert.equal((await state()).tracks.length,1);
  await p.click('.tl-all');await click('mixEdit');await click('mixPaste');await click('mixApply');
  const pasted=await state();
  assert.equal(pasted.tracks[0].clips[0].audioId,patch.audioId);
  assert.ok(pasted.sources.some(s=>s.audioId===patch.audioId));
  const refs=await p.evaluate(()=>ProjectDesk.references({arrangement:{tracks:[{clips:[{audioId:'current'}]}]},
    revisions:[{arrangement:{tracks:[{clips:[{audioId:'old'}]}]}}]}));
  assert.deepEqual(refs.sort(),['current','old']);
  // Inject quota failure only after IndexedDB has accepted a tuned recording.
  await click('mixUndo');await p.click('.tl-all');await click('mixEdit');await click('mixReplace');
  await upload('mixFile',b);await p.selectOption('#mixMode','tune');
  const before=await state();
  await p.evaluate(()=>{
    const prepare=Originals.prepare, put=Storage.prototype.setItem;
    Originals.prepare=(t,bytes)=>{prepare(t,bytes);window.fixedId=t.audioId;};
    Storage.prototype.setItem=function(k,v){
      if(k==='tabulate.v1')throw new DOMException('test quota','QuotaExceededError');
      return put.call(this,k,v);
    };
    window.restoreStorage=()=>{Storage.prototype.setItem=put;Originals.prepare=prepare;};
  });
  await click('mixApply');await p.waitForSelector('.mixReport.danger');
  assert.match(await p.textContent('.mixReport'),/Storage full/);
  assert.ok(await p.evaluate(()=>!!window.fixedId));
  await p.waitForFunction(async()=>!await Originals.read(window.fixedId));
  assert.deepEqual(await state(),before);await checkFile(p,original,a);
  await p.evaluate(()=>restoreStorage());await click('mixBack');await click('mixAdd');
  // Reject a real recording write without disrupting playback of earlier takes.
  await p.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      IDBObjectStore.prototype.put=put;
      this.transaction.abort();
      throw new DOMException('test quota','QuotaExceededError');
    };
  });
  await upload('mixFile',b);await p.waitForSelector('.mixReport.danger');
  assert.match(await p.textContent('.mixReport'),/Could not save/);
  assert.equal(await p.isVisible('#mixApply'),false);
  assert.deepEqual(await state(),before);
  await p.reload();await checkFile(p,original,a);await checkFile(p,patch,b);
  assert.deepEqual(errors,[]);
  console.log('Passed delayed and failed project saves, copy through Undo, and tuned-file cleanup on storage quota failure.');
 }catch(e){console.error(e,errors,(await p.innerText('body')).slice(-600));process.exitCode=1;}
 finally{await browser.close();}
})();
