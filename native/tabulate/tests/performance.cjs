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
    assert.equal(await p.locator('#instrument,#instruments,[data-instrument]').count(),0);
    await p.tap('#play');
    await p.locator('#score .tone.playing').first().waitFor();
    assert.equal(await p.textContent('#playLabel'),'Stop');
    await p.tap('#play');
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
    assert.ok(peak>1000 && peak<32767 && stereo===0);
    await p.reload();
    assert.deepEqual((await latest(p)).notes,original.notes);
    assert.equal((await latest(p)).audioId,original.audioId);
    assert.deepEqual(errors,[]);
    console.log('Neutral score playback, highlighting, WAV export and reload passed',out.length,peak);
  } catch(e) {
    console.error(errors,await p.locator('#status').textContent(),await p.locator('#body').innerText());
    throw e;
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
