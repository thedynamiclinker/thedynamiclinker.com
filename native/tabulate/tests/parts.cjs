// Real file input, browser storage, full score, hints, history and sharing.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {openRecorder,checkFile}=require('./original.cjs');
const {synth,lines}=require('./poly.cjs');
function wave(rate){
  const [samples]=synth(rate,lines,false);
  const wav=Buffer.alloc(44+samples.length*2);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
  samples.forEach((v,i)=>wav.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(v*32768))),44+2*i));
  return wav;
}
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 const p=await browser.newPage({viewport:{width:320,height:640},hasTouch:true,isMobile:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
 const data=()=>p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
 const tap=id=>p.tap('#'+id);
 const picture=name=>process.env.PICTURES?p.screenshot({path:process.env.PICTURES+'/'+name+'.png'}):null;
 try{
  const rate=await openRecorder(p), wav=wave(rate);
  await tap('mixed');await p.setInputFiles('#file',{name:'quartet.wav',mimeType:'audio/wav',buffer:wav});
  await p.waitForSelector('#original[data-saved=yes]');
  const first=(await data())[0];
  assert.deepEqual(Object.values(first.parts).map(part=>part.notes.map(n=>n.midi)),lines.map(l=>l.notes));
  assert.equal(await p.innerText('#fourthPart'),'Part 4');
  await checkFile(p,first,wav);
  await tap('thirdPart');assert.equal(await p.locator('#score .tone').count(),5);await tap('bothPart');
  await tap('original');await p.waitForFunction(()=>document.querySelectorAll('#score .tone.playing').length===4);
  await tap('original');await tap('recheck');await p.selectOption('#partCount','3');
  await p.fill('#hint0','flute');await p.fill('#hint1','violin');await p.fill('#hint2','bass');
  await picture('hints');await tap('retryParts');
  await p.waitForFunction(()=>JSON.parse(localStorage['tabulate.v1']).takes.length===2);
  const [second,old]=await data();assert.deepEqual(old.parts,first.parts);assert.equal(second.audioId,first.audioId);
  assert.deepEqual(Object.values(second.parts).map(t=>t.instrument),['flute','violin','bass']);
  await tap('bothPart');await p.locator('#parts').evaluate(e=>e.scrollIntoView());await picture('trio');
  await tap('share');await p.getByRole('button',{name:'Export MusicXML',exact:true}).tap();
  const labels=await p.evaluate(()=>Array.from(new DOMParser().parseFromString(commands.find(x=>x.startsWith('xml:')).slice(4),'application/xml').querySelectorAll('part-name'),e=>e.textContent));
  assert.deepEqual(labels,['Flute','Violin','Bass']);await tap('close');
  await tap('takes');await p.fill('#takeSearch','violin');
  assert.equal(await p.locator('#takeList .take-item').count(),1);
  await p.tap('#take-2 .take-project');await p.tap('#take-2 .take-score');
  await p.locator('#third0 rect[fill="transparent"]').first().tap();
  await p.getByLabel(/^Pitch/).selectOption('49');
  await p.locator('#panel').getByRole('button',{name:'Save changes'}).tap();
  const edited=(await data())[0];assert.equal(edited.parts.third.notes[0].midi,49);
  assert.deepEqual(edited.parts.voice,second.parts.voice);
  await tap('takes');await p.tap('#take-2 .take-versions');await p.tap('.take-version[data-version="0"] .take-restore');
  assert.deepEqual((await data())[0].parts,second.parts);
  await tap('takes');await p.fill('#takeSearch','');await p.tap('#take-1 .take-delete');
  await p.getByRole('button',{name:'Delete take',exact:true}).tap();
  await p.reload();await checkFile(p,second,wav);
  const fragment=await p.evaluate(()=> '#parts.100.'+Parts.encode(JSON.parse(localStorage['tabulate.v1']).takes[0]));
  await p.evaluate(()=>localStorage.setItem('tabulate.language','en-zh'));
  await p.reload();await p.evaluate(hash=>location.hash=hash,fragment);
  await p.waitForFunction(()=>document.querySelector('#kind').textContent.includes('Shared'));
  assert.match(await p.innerText('#thirdPart'),/贝斯/);
  await tap('partSetup');await picture('hints-zh');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await tap('close');
  await tap('partSetup');await p.selectOption('#partCount','2');
  await p.fill('#hint0','Glass & wind');await p.fill('#hint1','瓷碗');await tap('applyParts');
  assert.ok((await p.innerText('#partPlan')).includes('Glass & wind + 瓷碗'));
  await tap('partSetup');assert.equal(await p.inputValue('#hint0'),'Glass & wind');
  await tap('resetParts');assert.equal(await p.inputValue('#hint0'),'');await tap('close');
  assert.deepEqual(errors,[]);
  console.log('Auto quartet, saved audio retry to hinted trio, playback, MusicXML, revisions, shared source deletion and bilingual links passed.');
 }catch(err){console.error(await p.locator('body').innerText().catch(()=>''),errors);throw err;}
 finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
