// The same pitches must be playable after changing, saving and exporting a clef.
'use strict';
const {chromium}=require('playwright'), path=require('node:path'), fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const {recording}=require('./original.cjs');
async function main(){
  const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const p=await b.newPage({viewport:{width:375,height:740},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8500);
  const shot=async name=>{if(process.env.PICTURES)await p.screenshot({path:path.join(process.env.PICTURES,name+'.png')});};
  const latest=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes[0]);
  const choose=which=>p.tap('[data-clef-value="'+which+'"]');
  const kinds=()=>p.locator('#score .clef-choice').evaluateAll(nodes=>Array.from(new Set(nodes.map(n=>n.dataset.clef))));
  try{
    await p.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    await p.locator('#file').setInputFiles({name:'melody.wav',mimeType:'audio/wav',buffer:recording(44100,1,[60,64,67,69,67,72])});
    await p.locator('#original[data-saved=yes]').waitFor();
    const original=await latest();
    assert.ok(original.notes.length===6);
    assert.equal(await p.innerText('#ask'),'Smart fix');
    assert.doesNotMatch(await p.innerText('main'),/GPT/i);
    await p.locator('#score .clef-choice').first().tap();
    await p.locator('.clefOption').first().waitFor();
    await shot('pickClef');
    await choose('bass');assert.deepEqual(await kinds(),['bass']);
    assert.equal((await latest()).clefs.solo,'bass');
    await p.reload();assert.deepEqual(await kinds(),['bass']);
    await p.tap('#share');let event=p.waitForEvent('download');
    await p.getByRole('button',{name:'Export MusicXML'}).tap();const f=await event;
    const xml=await fs.readFile(await f.path(),'utf8');assert.match(xml,/<sign>F<\/sign>/);
    assert.match(xml,/<step>C<\/step>.*?<octave>4<\/octave>/s);
    await p.tap('#close');await p.tap('#clefMenu');
    await choose('treble');assert.deepEqual(await kinds(),['treble']);
    await p.tap('#original');await p.waitForSelector('#tone0 .current-beat');await shot('liveNote');await p.tap('#followStop');
    await p.locator('#score .clef-choice').first().press('Enter');
    await choose('auto');assert.equal((await latest()).clefs.solo,'auto');
    assert.deepEqual((await latest()).notes,original.notes);
    assert.equal((await latest()).audioId,original.audioId);
    await p.tap('#settings');await p.selectOption('#guideLanguage','en-zh');await p.tap('#close');
    await p.setViewportSize({width:320,height:568});await p.tap('#clefMenu');
    await p.waitForSelector('.clefOption .g-zh');
    assert.match(await p.innerText('#panel'),/高音谱号/);
    await shot('clefDual');
    assert.ok(await p.evaluate(()=>document.querySelector('#panel').scrollWidth<=document.querySelector('#panel').clientWidth+1));
    await p.tap('#close');await p.tap('#ask');assert.equal(await p.locator('.request').isVisible(),true);
    assert.deepEqual(errors,[]);
    console.log('Clef tap, keyboard, Auto, pitches, audio, persistent choice, MusicXML, bilingual menu and Smart fix passed.');
  }catch(e){console.error(errors,await p.locator('body').innerText().catch(()=>''));throw e;}
  finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
