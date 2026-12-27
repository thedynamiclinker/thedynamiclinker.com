// CHROME_PATH=/path/to/chrome node tests/selection.cjs
// Real mouse and touch gestures in Chromium. Only the microphone bridge is mocked.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const Tab = require('../web/tab.js');
const url = pathToFileURL(path.resolve(__dirname, '../web/index.html')).href;
const voice = [64,67,69,67,65,62,60,64];
const guitar = [48,52,45,52,41,43,48,52];
const notes = pitches => Tab.fit(pitches.map((midi,i) => ({midi,start:0.6*i,duration:0.6})));
const duet = url + '#both.100.' + Tab.encode(notes(voice)) + '~' + Tab.encode(notes(guitar));

// Feed a short sung phrase with space between pitches into the normal recorder.
async function sing(page, pitches) {
  const rate = 16000;
  const pcm = Buffer.alloc(2 * rate * (pitches.length + 1));
  pitches.forEach((midi,j) => {
    const hz = 440 * 2 ** ((midi - 69) / 12);
    for (let i=0; i<rate/2; i++) {
      const t = i/rate, phase = 2*Math.PI*hz*t;
      const sample = 9000 * Math.min(1,t*40,(0.5-t)*40) * (Math.sin(phase)+0.3*Math.sin(2*phase));
      pcm.writeInt16LE(Math.round(sample), 2 * (i + rate/8 + j*rate));
    }
  });
  await page.getByRole('button',{name:/Start singing/}).click();
  assert.equal(await page.evaluate(()=>window.command), 'start');
  await page.evaluate(({rate,data})=>{
    window.tabulateInput('start', rate);
    window.tabulateInput('pcm', data);
  },{rate,data:pcm.toString('base64')});
  await page.click('#record');
  assert.equal(await page.evaluate(()=>window.command), 'stop');
  await page.evaluate(()=>window.tabulateInput('stop',''));
  await page.getByLabel(/^Octave/).selectOption({label:'As sung'});
  await page.getByLabel(/^Rhythm/).selectOption({label:'Keep original timing'});
  await page.getByRole('button',{name:/Apply replacement/}).click();
}

async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const page = await browser.newPage({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
  const cdp = await page.context().newCDPSession(page);
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  const selected = () => page.locator('.phrase-selected').evaluateAll(els=>els.map(el=>el.id));
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
  async function close() {
    await page.click('#close');
    assert.deepEqual(await selected(),[]);
  }
  async function drag(prefix, start, end, finger=false, cancel=false) {
    const container = prefix === 'n' ? '#tab' : '#score';
    await page.locator(container).evaluate(el=>el.scrollIntoView({block:'center'}));
    async function center(i) {
      const selector = '#' + prefix + i + (prefix==='n' ? '' : ' rect[fill="transparent"]');
      const b = await page.locator(selector).first().boundingBox();
      return {x:b.x+b.width/2, y:b.y+b.height/2};
    }
    const a = await center(start), b = await center(end);
    if (finger) {
      await touch('touchStart',a);
      for (let i=1; i<=6; i++) {
        await touch('touchMove',{x:a.x+(b.x-a.x)*i/6,y:a.y+(b.y-a.y)*i/6});
      }
    } else {
      await page.mouse.move(a.x,a.y);
      await page.mouse.down();
      await page.mouse.move(b.x,b.y,{steps:7});
    }
    const first = Math.min(start,end), count = Math.abs(end-start)+1;
    const expected = Array.from({length:count},(_,j)=>prefix+(first+j));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
    assert.deepEqual(await selected(),expected,'Highlight the inclusive range in the selected part');
    assert.equal(await page.locator('#panel').isVisible(),false);
    if (finger) await touch(cancel?'touchCancel':'touchEnd');
    else {
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
    }
    if (cancel) {
      assert.deepEqual(await selected(),[]);
      assert.equal(await page.locator('#panel').isVisible(),false);
      return;
    }
    await page.locator('#replaceCount').waitFor();
    assert.equal(await page.innerText('#panelTitle'),'Sing a replacement');
    assert.equal(await page.inputValue('#replaceCount'),String(count));
    assert.equal(await page.getByRole('button',{name:/Start singing/}).isVisible(),true);
  }
  try {
    await page.addInitScript(()=>{ window.TabulateAndroid={postMessage:value=>{window.command=value;}}; });
    await page.goto(url);
    await drag('tone',1,4);
    await close();
    await drag('tone',5,3,true);
    await close();
    await drag('tone',0,3,false,true);
    await page.locator('#tone2 rect[fill="transparent"]').first().tap();
    assert.match(await page.innerText('#panelTitle'),/^Note 3\b/);
    await close();
    await page.locator('#tone3').press('Enter');
    assert.match(await page.innerText('#panelTitle'),/^Note 4\b/);
    await close();
    await page.click('#guitarMode');
    await drag('n',5,1);
    await close();
    await drag('n',1,3,true,true);
    await drag('n',2,5,true);
    await close();
    await page.tap('#n0');
    assert.match(await page.innerText('#panelTitle'),/^Note 1\b/);
    await close();

    // The wrapped voice line crosses an intervening guitar staff.
    await page.goto(duet);
    await page.locator('#voice0').waitFor();
    await drag('voice',2,5);
    await close();
    await page.click('#bothPart');
    await drag('guitar',2,1,true);
    const replacement = [55,59];
    await sing(page,replacement);
    const takes = await page.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes);
    assert.equal(takes.length,1);
    const parts = takes[0].parts;
    const midi = ns => ns.map(n=>n.midi);
    assert.deepEqual(midi(parts.voice.notes),voice);
    assert.deepEqual(midi(parts.guitar.raw),guitar);
    assert.deepEqual(midi(parts.guitar.notes),[guitar[0],...replacement,...guitar.slice(3)]);
    const times = ns => ns.map(n=>[n.start,n.duration]);
    assert.deepEqual(times(parts.guitar.notes),times(parts.guitar.raw));
    assert.deepEqual(errors,[]);
    console.log('Passed mouse and touch ranges, cancellation, tap and keyboard edits, wrapped duet and sung guitar replacement.');
  } catch (error) {
    console.error({errors,selection:await selected(),panel:await page.innerText('#panel')});
    throw error;
  } finally {
    await browser.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
