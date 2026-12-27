// CHROME_PATH=/path/to/chrome node tests/history-tabs.cjs
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {openRecorder, recording, capture, saved, checkFile} = require('./original.cjs');

async function checkTabs(page, history) {
  const tabs = [page.locator('#studioTab'), page.locator('#takes')];
  for (const [index, tab] of tabs.entries()) {
    assert.match(await tab.innerText(), index ? /History/i : /Studio/i);
    assert.equal(await tab.getAttribute('aria-pressed'), String(index === Number(history)));
  }
  assert.equal(await page.locator('#takeSearch').isVisible(), history);
  assert.equal(await page.getByRole('heading', {name:/^History/}).isVisible(), history);
  assert.equal(await page.locator('#record').isVisible(), !history);
  const overflow = await page.evaluate(() => {
    const nodes = [document.documentElement,
      ...document.querySelectorAll('#studioTab,#takes,#takeHistory,.tk-filters,.take-item,.tk-actions,.tk-edit')];
    return nodes.filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1)
      .map(n => [n.id || n.className, n.clientWidth, n.scrollWidth]);
  });
  assert.deepEqual(overflow, []);
}

async function exercise(browser, viewport) {
  const page = await browser.newPage({viewport, isMobile:true, hasTouch:true});
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const search = page.locator('#takeSearch');
  const rows = page.locator('#takeList .take-item');
  const names = () => rows.locator('.take-title').allTextContents();
  try {
    const rate = await openRecorder(page);
    await checkTabs(page, false);
    const entry = await page.locator('#takes').boundingBox();
    assert.ok(entry && entry.y >= 0 && entry.y + entry.height <= viewport.height,
      'History should be visible without scrolling even before the first recording');
    await page.tap('#takes');
    await checkTabs(page, true);
    assert.equal(await rows.count(), 0);
    await page.tap('#studioTab');
    await checkTabs(page, false);

    const music = recording(rate, 1, [60, 64, 67, 69, 71]);
    await page.tap('#record');
    assert.ok(await page.locator('#takes').isDisabled(), 'Switching workspaces while capturing should be disabled');
    await capture(page, music);
    const first = await saved(page, 'Take 1');
    await page.tap('#record');
    await capture(page, recording(rate, 1, [72, 71, 69]));
    await saved(page, 'Take 2');
    assert.equal(await page.innerText('#historyCount'), '2');
    await page.tap('#takes');
    await checkTabs(page, true);
    assert.deepEqual(await names(), ['Take 2', 'Take 1']);
    await search.fill('C E G');
    assert.deepEqual(await names(), ['Take 1']);
    await rows.locator('.take-star').tap();
    await page.tap('#starsFilter');
    await rows.locator('.take-project').tap();
    await page.tap('#projectsFilter');
    await checkTabs(page, true);
    assert.deepEqual(await names(), ['Take 1']);

    // Visiting a score should leave the list ready to pick up where we left off.
    await rows.locator('.take-score').tap();
    await checkTabs(page, false);
    assert.equal(await page.textContent('#kind'), first.title);
    await checkFile(page, first, music);
    await page.tap('#takes');
    await checkTabs(page, true);
    assert.equal(await search.inputValue(), 'C E G');
    assert.equal(await page.getAttribute('#projectsFilter', 'aria-pressed'), 'true');
    assert.deepEqual(await names(), [first.title]);
    assert.equal(await rows.locator('.take-star').getAttribute('aria-pressed'), 'true');
    assert.ok(await rows.locator('.take-versions').isVisible());
    await page.tap('#studioTab');
    await checkTabs(page, false);
    assert.equal(await page.textContent('#kind'), first.title);
    await page.tap('#allTakes');
    assert.equal(await search.inputValue(), '');
    assert.equal(await page.getAttribute('#allFilter', 'aria-pressed'), 'true');
    assert.deepEqual(await names(), ['Take 2', 'Take 1']);
    assert.deepEqual(errors, []);
    console.log('History navigation, project creation and search state passed at', viewport.width, 'px.');
  } catch (error) {
    console.error(viewport, errors, await page.locator('body').innerText().catch(() => ''));
    throw error;
  } finally {
    await page.close();
  }
}

async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try {
    await exercise(browser, {width:320, height:568});
    await exercise(browser, {width:768, height:1024});
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
