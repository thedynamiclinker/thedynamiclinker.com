// CHROME_PATH=/path/to/chrome node tests/guide.cjs
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const Tab = require('../web/tab.js');

async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const page = await browser.newPage({viewport:{width:320,height:640},isMobile:true,hasTouch:true});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  const explain = name=>page.tap('[data-guide="'+name+'"]');
  const closeCard = ()=>page.tap('#guideClose');
  async function fits() {
    const overflow = await page.evaluate(()=>{
      const nodes = [document.documentElement,...document.querySelectorAll('#panel,.g-card,.g-nav button,.inputs,.controls')];
      return nodes.filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1).map(n=>[n.id||n.tagName,n.clientWidth,n.scrollWidth]);
    });
    assert.deepEqual(overflow,[]);
  }
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    assert.equal(await page.evaluate(()=>Guide.term('Key')),'Key');
    await fits();
    await explain('Guitar tab');
    assert.match(await page.innerText('#guideOverlay'),/open string/i);
    await closeCard();
    assert.equal(await page.getAttribute('#sheetMode','aria-pressed'),'true');
    await page.tap('#settings');
    await page.selectOption('#guideLanguage','en-zh');
    await page.getByText('显示所有休止符').waitFor();
    await fits();
    await page.tap('#close');
    await page.reload();
    assert.equal(await page.evaluate(()=>Guide.term('Key')),'Key / 调');
    assert.match(await page.innerText('#guitarMode'),/吉他六线谱/);
    assert.match(await page.innerText('#meta'),/四四拍/);
    for (const [width,height] of [[768,1024],[390,844],[320,640]]) {
      await page.setViewportSize({width,height});
      await fits();
    }
    await page.tap('#takes');
    await explain('History');
    assert.match(await page.innerText('#guideOverlay'),/Opening notes/);
    await closeCard();
    await page.tap('#studioTab');
    assert.equal(await page.locator('#instrument').count(),0);
    await page.tap('#fix');
    const key = page.locator('.two select').first();
    const scale = page.locator('.two select').last();
    await key.selectOption('7');
    await scale.selectOption('mixolydian');
    assert.match(await scale.locator('option:checked').innerText(),/Mixolydian \/ 混合利底亚调式/);
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.two label+label option')].every(o=>o.text.includes(' / '))));
    await fits();
    await explain('Scale');
    assert.match(await page.innerText('#guideOverlay'),/G Mixolydian/);
    assert.match(await page.innerText('#guideOverlay'),/G\s+A\s+B\s+C\s+D\s+E\s+F\s+G/);
    await page.tap('#guidePlay');
    assert.match(await page.innerText('#guidePlay'),/Stop/);
    await fits();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#guideOverlay').count(),0);
    assert.equal(await scale.inputValue(),'mixolydian');
    assert.equal(await key.inputValue(),'7');
    assert.ok(await page.isChecked('#body .choice input'));
    await explain('Move off-key notes to the scale');
    await closeCard();
    assert.ok(await page.isChecked('#body .choice input'),'Information buttons must not toggle checkboxes.');
    await page.tap('#close');
    await page.tap('#guitarMode');
    await explain('Standard tuning');
    assert.match(await page.innerText('#guideOverlay'),/E2, A2/);
    await closeCard();
    await page.tap('#n1');
    await explain('String and fret');
    await closeCard();
    await page.getByLabel(/^Pitch/).first().selectOption('61');
    assert.equal(await page.locator('[data-guide="String and fret"]').count(),1);
    await fits();
    await page.tap('#close');
    await page.tap('#settings');
    await page.selectOption('#guideLanguage','en');
    await page.tap('#close');
    assert.equal(await page.locator('.g-zh').count(),0);
    // Two missed beats, an empty bar, a delayed entrance and an eighth rest.
    const notes=Tab.fit([[0,.5],[1.5,.125],[4.5,.25],[5,.25]].map(([start,duration])=>({midi:64,start,duration})));
    await page.goto(page.url()+'#sheet.120.'+Tab.encode(notes));
    await page.getByText('4 notes',{exact:true}).waitFor();
    const rests=page.locator('#score .rest');
    const preview=page.locator('#restPreview .rest');
    const heads=()=>page.locator('#score .tone').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
    const before=await heads();
    assert.equal(before.length,4);
    assert.equal(await rests.count(),0);
    await page.tap('#settings');
    assert.equal(await page.isChecked('#showAllRests'),false);
    assert.equal(await preview.count(),0);
    await page.tap('#showAllRests');
    assert.equal(await preview.filter({visible:true}).count(),2);
    assert.equal(await rests.count(),8);
    await page.tap('#close');
    assert.equal(await rests.filter({visible:true}).count(),8);
    assert.deepEqual(await heads(),before);
    await page.reload();
    assert.equal(await rests.filter({visible:true}).count(),8);
    await page.tap('#settings');
    assert.equal(await page.isChecked('#showAllRests'),true);
    await page.tap('#showAllRests');
    assert.equal(await preview.count(),0);
    assert.equal(await rests.count(),0);
    await page.tap('#close');
    await page.reload();
    assert.equal(await rests.count(),0);
    // Previously, a bar with only eighth rests looked identical in both modes.
    const eighths=Tab.fit([0,.5,1,1.5].map(start=>({midi:67,start,duration:start===1.5 ? .5 : .25})));
    await page.goto(page.url().split('#')[0]+'#sheet.120.'+Tab.encode(eighths));
    await page.locator('#tone3[aria-label*="G4"]').waitFor();
    assert.equal(await rests.count(),0);
    await page.tap('#settings');
    await page.getByText('Show all rests',{exact:true}).tap();
    assert.equal(await rests.filter({visible:true}).count(),3);
    await page.tap('#showAllRests');
    assert.equal(await rests.count(),0);
    await page.tap('#close');
    assert.deepEqual(errors,[]);
    console.log('Passed local bilingual preferences, display widths, scale playback, help, and unchanged editor controls.');
  } catch(e) {
    console.error({errors,body:await page.innerText('body')});
    throw e;
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
