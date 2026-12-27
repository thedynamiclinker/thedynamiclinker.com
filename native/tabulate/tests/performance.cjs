// End-to-end playback, layering, export and reload on a phone-sized screen.
'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {recording} = require('./original.cjs');
const latest = p => p.evaluate(() => JSON.parse(localStorage.getItem('tabulate.v1')).takes[0]);

async function run(){
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const p = await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
  const errors = [];
  p.on('pageerror',e => errors.push(e.message));
  p.setDefaultTimeout(9000);
  async function picture(name){
    if(process.env.PICTURES)await p.screenshot({path:path.join(process.env.PICTURES,name+'.png'),fullPage:true});
  }
  try{
    await p.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    const wav = recording(44100,2,[60,64,67,69,67]);
    await p.locator('#file').setInputFiles({name:'song.wav',mimeType:'audio/wav',buffer:wav});
    await p.locator('#original[data-saved="yes"]').waitFor();
    const original = await latest(p);
    assert.equal(original.notes.length,5);
    await picture('take');
    await p.tap('#instrument');
    await picture('picker');
    await p.tap('[data-instrument=jazz]');
    await p.locator('#score .tone.playing').first().waitFor();
    assert.equal(await p.textContent('#playLabel'),'Stop');
    await p.tap('#play');
    assert.equal((await latest(p)).style,'jazz');
    await p.tap('#instrument');
    await p.getByRole('button',{name:'Make project to add instruments'}).tap();
    await p.selectOption('#layerSound','piano');
    await picture('layers');
    await p.tap('#addInstrument');
    await p.locator('#score .tone.playing').first().waitFor();
    await p.tap('#play');
    const project = await latest(p);
    assert.ok(project.project && project.revisions.length);
    assert.equal(project.layers[0].style,'piano');
    assert.deepEqual(project.notes,original.notes);
    assert.equal(project.audioId,original.audioId);
    await p.tap('#share');
    const file = p.waitForEvent('download');
    await p.tap('#scoreWav');
    const download = await file;
    const out = await fs.readFile(await download.path());
    assert.equal(out.toString('ascii',0,4),'RIFF');
    assert.equal(out.toString('ascii',8,12),'WAVE');
    assert.equal(out.readUInt16LE(22),2);
    assert.equal(out.readUInt32LE(24),44100);
    assert.ok(out.length>2*44100*4);
    let peak=0,stereo=0;
    for(let i=44;i<out.length;i+=4) {
      const left=out.readInt16LE(i),right=out.readInt16LE(i+2);
      peak=Math.max(peak,Math.abs(left),Math.abs(right));
      if(left!==right)stereo++;
    }
    assert.ok(peak>1000 && peak<32767 && stereo>1000);
    await p.reload();
    await p.locator('#recent .take-title').first().tap();
    assert.equal(await p.textContent('#soundName'),'Swing trio');
    await p.tap('#instruments');
    await p.locator('.partRow button').first().tap();
    assert.ok((await latest(p)).layers[0].mute);
    await p.locator('.partRow .danger').tap();
    const removed = await latest(p);
    assert.equal(removed.layers.length,0);
    assert.deepEqual(removed.notes, original.notes);
    assert.equal(removed.audioId,original.audioId);
    assert.deepEqual(errors,[]);
    console.log('Layered playback, highlighting, stereo WAV export, reload and part controls passed',out.length,peak);
  } catch(e) {
    console.error(errors,await p.locator('#status').textContent(),await p.locator('#body').innerText());
    throw e;
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
