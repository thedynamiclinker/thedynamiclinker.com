// CHROME_PATH=/path/to/chrome node tests/duet-browser.cjs
// Runs the bundled page offline. Only the hardware-facing bridge is mocked.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const {mix} = require('./duet.cjs');
const rate = 48000;
const voice = [64,62,60,59], guitar = [43,45,48,50,53,55,57,52], replacement = [55,59];

function sungPhrase(pitches) {
  const samples = new Float32Array(rate * (pitches.length * 0.6 + 0.2));
  pitches.forEach((midi, index) => {
    const start = Math.round(rate * (0.1 + index * 0.6));
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    for (let i=0; i<rate/2; i++) {
      const t=i/rate, angle=2*Math.PI*freq*t;
      const envelope= Math.min(1,t/0.025,(0.5-t)/0.03);
      samples[start+i]=envelope*0.27*(Math.sin(angle)+0.3*Math.sin(2*angle));
    }
  });
  return samples;
}

async function capture(page, samples) {
  assert.equal(await page.evaluate(() => window.commands.at(-1)), 'start');
  const bytes=Buffer.alloc(samples.length*2);
  samples.forEach((x,i)=>bytes.writeInt16LE(Math.round(32767*Math.max(-1,Math.min(1,x))),2*i));
  const blocks=[];
  for (let i=0;i<bytes.length;i+=4096) blocks.push(bytes.subarray(i,i+4096).toString('base64'));
  await page.evaluate(({rate,blocks})=>{
    window.tabulateInput('start',rate);
    for (const block of blocks) window.tabulateInput('pcm',block);
  },{rate,blocks});
  assert.equal(await page.locator('#recLabel').textContent(),'Stop');
  await page.locator('#record').click();
  assert.equal(await page.evaluate(()=>window.commands.at(-1)),'stop');
  await page.evaluate(()=>window.tabulateInput('stop',''));
}

async function readTake(page) {
  const takes=await page.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes);
  assert.equal(takes.length,1,'A replacement must not create another take');
  return takes[0];
}
const midi=notes=>notes.map(n=>n.midi);
async function run() {
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:375,height:770},hasTouch:true});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(4500);
  const button=name=>page.locator('#panel').getByRole('button',{name});
  try {
    await page.addInitScript(()=>{
      window.commands=[];
      window.TabulateAndroid={postMessage:msg=>window.commands.push(msg)};
    });
    await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    await page.locator('#mixed').click();
    await page.tap('#partSetup');
    await page.selectOption('#partCount','2');
    await page.selectOption('#hint0','voice');
    await page.selectOption('#hint1','guitar');
    await page.tap('#applyParts');
    assert.equal(await page.locator('#mixed').getAttribute('aria-pressed'),'true');
    await page.locator('#record').click();
    await capture(page,mix(rate,voice,guitar,1,0)[0]);
    assert.equal(await page.locator('#bothPart').getAttribute('aria-pressed'),'true');
    assert.ok(await page.locator('#voice0').isVisible());
    assert.ok(await page.locator('#guitar0').isVisible());
    const original=await readTake(page);
    assert.deepEqual(midi(original.parts.voice.notes),voice);
    assert.deepEqual(midi(original.parts.guitar.notes),guitar);
    assert.deepEqual(original.parts.guitar.notes,original.parts.guitar.raw);

    await page.locator('#share').click();
    await button(/^Export MusicXML$/).click();
    const exported=await page.evaluate(()=>{
      const payload=window.commands.find(msg=>msg.startsWith('xml:'));
      if (!payload) throw new Error('MusicXML did not reach the device bridge');
      const doc=new DOMParser().parseFromString(payload.slice(4),'application/xml');
      if (doc.querySelector('parsererror')) throw new Error('Malformed MusicXML');
      return Array.from(doc.querySelectorAll('part'),part=>{
        const name=doc.querySelector('score-part[id="'+part.id+'"] part-name').textContent;
        const notes=Array.from(part.querySelectorAll('note')).filter(n=>n.querySelector('pitch')&&!n.querySelector('tie[type="stop"]'));
        const pitches=notes.map(n=>12*(1+Number(n.querySelector('octave').textContent))+
          ({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[n.querySelector('step').textContent]+Number(n.querySelector('alter')?.textContent||0));
        return {name,pitches};
      });
    });
    assert.deepEqual(exported,[{name:'Voice',pitches:voice},{name:'Guitar',pitches:guitar}]);
    await page.evaluate(()=>window.tabulateInput('saved','Exported'));
    await page.locator('#guitar0 rect').first().tap();
    await button(/Sing replacement/).click();
    await page.locator('#replaceCount').selectOption('2');
    await button(/Start singing/).click();
    await capture(page,sungPhrase(replacement));
    // A guitar passage may default to the octave nearest the existing part.
    // Deliberately select the recorded octave and keep the exact guitar rhythm.
    await page.getByLabel(/^Octave/).selectOption({label:'As sung'});
    await page.getByLabel(/^Rhythm/).selectOption({label:'Keep original timing'});
    await button(/Hear replacement/).click();
    assert.deepEqual((await readTake(page)).parts,original.parts,'Preview should leave both tracks untouched');
    await button(/Apply replacement/).click();
    const edited=await readTake(page);
    assert.equal(edited.id,original.id);
    assert.deepEqual(edited.parts.voice,original.parts.voice);
    assert.deepEqual(edited.parts.guitar.raw,original.parts.guitar.raw);
    assert.deepEqual(midi(edited.parts.guitar.notes),replacement.concat(guitar.slice(2)));
    const timing=notes=>notes.map(n=>[n.start,n.duration]);
    assert.deepEqual(timing(edited.parts.guitar.notes),timing(original.parts.guitar.notes));
    await page.reload();
    assert.deepEqual((await readTake(page)).parts,edited.parts);
    await page.locator('#guitarPart').click();
    await page.locator('#fix').click();
    await button(/^Restore original$/).click();
    const restored=await readTake(page);
    assert.deepEqual(restored.parts,original.parts);
    assert.equal(restored.bpm,original.bpm);
    await page.locator('#bothPart').click();
    assert.equal(await page.locator('#score .tone').count(),voice.length+guitar.length);
    await page.locator('#score .clef-choice[data-part="voice"]').first().tap();
    await page.tap('[data-clef-value="bass"]');
    await page.tap('#clefMenu');
    await button(/^Guitar$/).tap();
    await page.tap('[data-clef-value="treble"]');
    assert.equal(await page.getAttribute('#bothPart','aria-pressed'),'true');
    const reengraved=await readTake(page);
    assert.deepEqual(reengraved.clefs,{voice:'bass',guitar:'treble'});
    assert.deepEqual(reengraved.parts,restored.parts);
    // After editing at the bottom, Original can sit halfway under the sticky
    // Studio bar. Put it fully in view before sending a physical touch.
    await page.locator('#original').evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.tap('#original');
    assert.equal(await page.getAttribute('#original','aria-pressed'),'true');
    await page.waitForFunction(()=>document.querySelector('#score .tone.playing[data-part="voice"]') &&
      document.querySelector('#score .tone.playing[data-part="guitar"]'));
    await page.tap('#followStop');
    await page.tap('#guitarPart');
    assert.deepEqual(await page.locator('#score .clef-choice').evaluateAll(xs=>Array.from(new Set(xs.map(x=>x.dataset.clef)))),['treble']);
    assert.deepEqual(errors,[]);
    console.log('Passed mono duet, two-part MusicXML, sung edit preview and apply, reload and original restoration.');
  } catch (error) {
    console.error({errors,status:await page.locator('#status').textContent(),
      dialog:await page.isVisible('#panel')?await page.locator('#panel').innerText():null});
    throw error;
  } finally {
    await browser.close();
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
