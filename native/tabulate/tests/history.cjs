// CHROME_PATH=/path/to/chrome node tests/history.cjs
// Two separate PCM takes, browser-backed storage, note and project history.
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {openRecorder, recording, capture, saved, checkFile, playOriginal} = require('./original.cjs');
const Tab = require('../web/tab.js');

const midi = notes => notes.map(note => note.midi);
const readTakes = page => page.evaluate(() => JSON.parse(localStorage.getItem('tabulate.v1')).takes);
async function checkPreview(row, pitches) {
  const label = await row.locator('.take-notes').textContent();
  assert.deepEqual(label.match(/[A-G]♯?\d/g), pitches.slice(0, 5).map(Tab.name), 'Preview the first five notes only');
}

async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const page = await browser.newPage({viewport:{width:360, height:780}, isMobile:true, hasTouch:true});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    const rate = await openRecorder(page);
    const firstPitches = [60, 62, 64, 65, 67, 69, 71], secondPitches = [67, 65, 64, 62, 60, 59, 57];
    const firstWav = recording(rate, 1, firstPitches), secondWav = recording(rate, 1, secondPitches);
    await page.tap('#record');
    await capture(page, firstWav);
    const first = await saved(page, 'Take 1');
    await page.tap('#record');
    await capture(page, secondWav);
    const second = await saved(page, 'Take 2');
    assert.deepEqual(midi(first.notes), firstPitches);
    assert.deepEqual(midi(second.notes), secondPitches);
    assert.notEqual(first.audioId, second.audioId);

    const recent = page.locator('#recent');
    const list = page.locator('#takeList');
    const row = list.locator('.take-item[data-take="' + first.id + '"]');
    const titles = () => list.locator('.take-title').allTextContents();
    await recent.locator('.take-title').first().waitFor();
    assert.equal(await recent.locator('.take-title').first().textContent(), 'Take 2');
    await checkPreview(recent.locator('.take-score').first(), secondPitches);

    // The older row's original must play even while the newer score is active.
    await page.tap('#takes');
    assert.deepEqual(await titles(), ['Take 2', 'Take 1']);
    await page.fill('#takeSearch', 'C D E F G');
    assert.deepEqual(await titles(), ['Take 1']);
    await page.fill('#takeSearch', 'tAkE 1');
    assert.deepEqual(await titles(), ['Take 1']);
    await checkPreview(row, firstPitches);
    await playOriginal(page, firstWav, row.locator('.take-original'));
    assert.equal(await page.textContent('#kind'), 'Take 1');
    await page.tap('#original');

    await page.tap('#allTakes');
    await row.locator('.take-play').tap();
    await page.locator('#score .tone.playing').first().waitFor();
    assert.notEqual(await page.getAttribute('#original', 'aria-pressed'), 'true');
    await page.tap('#play');
    await page.tap('#allTakes');
    await row.locator('.take-star').tap();
    assert.equal(await row.locator('.take-star').getAttribute('aria-pressed'), 'true');
    await page.tap('#starsFilter');
    assert.deepEqual(await titles(), ['Take 1']);
    await page.tap('#allFilter');
    await page.fill('#takeSearch', 'Take 1');
    const title = 'Evening guitar';
    await row.locator('.take-rename').tap();
    await page.fill('#takeName', title);
    await page.tap('#saveTakeName');
    assert.equal(await row.locator('.take-title').textContent(), title);
    await row.locator('.take-project').tap();
    await page.tap('#projectsFilter');
    assert.deepEqual(await titles(), [title]);
    await row.locator('.take-score').tap();
    assert.equal(await page.textContent('#kind'), title);

    // Edit only one pitch. The older score and source recording remain intact.
    await page.locator('#tone0 rect[fill="transparent"]').first().tap();
    await page.getByLabel(/^Pitch/).selectOption('61');
    await page.locator('#panel').getByRole('button', {name:'Save changes'}).tap();
    await page.reload();
    const edited = [61, ...firstPitches.slice(1)];
    const takes = await readTakes(page);
    assert.equal(takes.length, 2);
    const project = takes.find(take => take.id === first.id);
    assert.equal(project.title, title);
    assert.equal(project.star, true);
    assert.equal(project.project, true);
    assert.equal(project.audioId, first.audioId);
    assert.equal(await recent.locator('.take-star').first().getAttribute('aria-pressed'), 'true');
    assert.equal(await recent.locator('.take-title').first().textContent(), title);
    assert.deepEqual(midi(project.notes), edited);
    assert.deepEqual(project.raw, first.raw);
    assert.deepEqual(project.revisions[0].notes, first.notes);
    await checkFile(page, project, firstWav);

    await page.tap('#takes');
    await page.tap('#projectsFilter');
    await page.fill('#takeSearch', 'GUITAR');
    assert.deepEqual(await titles(), [title]);
    await checkPreview(row, edited);
    await row.locator('.take-versions').tap();
    const revision = page.locator('.take-version[data-version="0"]');
    await checkPreview(revision, firstPitches);
    await revision.locator('.take-restore').tap();
    assert.equal(await page.getAttribute('#studioTab','aria-pressed'),'true');
    assert.deepEqual(midi((await readTakes(page)).find(take=>take.id===first.id).notes), firstPitches);
    await page.reload();
    const after = await readTakes(page);
    const original = after.find(take => take.id === first.id);
    assert.deepEqual(original.notes, first.notes);
    assert.deepEqual(midi(original.revisions[0].notes), edited, 'Restoring should itself be reversible');
    assert.equal(original.audioId, first.audioId);
    assert.equal(original.title, title);
    assert.equal(original.star, true);
    assert.equal(original.project, true);
    assert.deepEqual(after.find(take => take.id === second.id).notes, second.notes);
    await checkFile(page, original, firstWav);
    await checkFile(page, second, secondWav);
    assert.deepEqual(errors, []);
    console.log('Passed recent takes, previews, search, original playback, star, rename, project edit and reversible restore.');
  } catch (error) {
    console.error(await page.locator('body').innerText({timeout:1000}).catch(() => ''), errors);
    throw error;
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
