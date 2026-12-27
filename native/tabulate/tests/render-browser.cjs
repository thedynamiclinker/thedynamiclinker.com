'use strict';
// Exercise the browser-only HTTPS app with intercepted OpenAI HTTP responses.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {recording, checkFile} = require('./original.cjs');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || undefined});
  const page = await browser.newPage({
    isMobile: true, hasTouch: true, viewport: {width: 375, height: 795}, serviceWorkers: 'block'
  });
  page.setDefaultTimeout(12000);
  const calls = [], errors = [], uploads = [], responses = [];
  try {
    const rate = await page.evaluate(async () => {
      const context = new AudioContext();
      const rate = context.sampleRate;
      await context.close();
      return rate;
    });
    const original = recording(rate, 1, [60, 63, 65]);
    const target = recording(rate, 1, [70, 74, 73, 74]);
    const alternate = recording(rate, 1, [65, 64, 66, 65, 64]);
    const key = 'sk-' + 'x'.repeat(24);
    page.on('pageerror', e => errors.push(e));
    page.on('popup', () => errors.push('Unexpected popup'));
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === 'https://test.example.org') {
        const file = url.pathname.slice(1) || 'index.html';
        if (!/^[a-zA-Z0-9._-]+$/.test(file)) return route.abort();
        const local = path.join(__dirname, '../web', file);
        if (!fs.existsSync(local)) return route.fulfill({status: 404});
        return route.fulfill({path: local});
      }
      if (url.origin !== 'https://api.openai.com') return route.abort();
      const op = request.method() + ' ' + url.pathname.slice(3);
      calls.push(op);
      let body = {};
      if (op === 'POST /containers') body = {id: 'cntr_room'};
      if (op === 'POST /containers/cntr_room/files') {
        uploads.push(request.postDataBuffer().toString());
        body = {id: 'cfile_in', container_id: 'cntr_room'};
      }
      if (op === 'POST /responses') {
        responses.push(request.postDataJSON());
        body = {status: 'completed'};
      }
      if (op === 'GET /containers/cntr_room/files') {
        body = {data: [{id: 'cfile_out', container_id: 'cntr_room', path: '/mnt/data/edited.wav', source: 'assistant'}]};
      }
      if (op === 'GET /containers/cntr_room/files/cfile_out/content') {
        body = responses.length === 1 ? target : alternate;
      }
      return route.fulfill({
        headers: {'Access-Control-Allow-Origin': '*'},
        contentType: Buffer.isBuffer(body) ? 'audio/wav' : 'application/json',
        body: Buffer.isBuffer(body) ? body : JSON.stringify(body)
      });
    });
    await page.goto('https://test.example.org/');
    await page.setInputFiles('#file', {name: 'source.wav', mimeType: 'audio/wav', buffer: original});
    await page.waitForSelector('#original[data-saved=yes]');
    await page.tap('#ask');
    await page.fill('.request', 'Turn this into birdsong.');
    await page.tap('#connectFile');
    await page.fill('#audioKey', key);
    await page.tap('#connectAudio');
    await page.waitForSelector('#forgetAudio:visible');
    await page.tap('#fixSettings');
    assert.equal(await page.inputValue('#fixEffort'), 'max');
    await page.tap('#planRequest');
    await page.waitForSelector('#fixResult');
    const history = () => page.evaluate(() => JSON.parse(localStorage['tabulate.v1']).takes);
    let takes = await history();
    assert.equal(takes.length, 2);
    assert.ok(uploads[0].includes(original.toString('base64')) && !uploads[0].includes('data:audio'));
    assert.equal(responses[0].tools[0].container, 'cntr_room');
    assert.equal(JSON.parse(responses[0].input).instructions, 'Turn this into birdsong.');
    assert.equal(responses[0].reasoning.effort, 'max');
    await checkFile(page, takes[0], target);
    await checkFile(page, takes[1], original);

    await page.tap('#close');
    await page.tap('#ask');
    await page.waitForSelector('#fixEffort:visible');
    await page.selectOption('#fixEffort', 'medium');
    await page.fill('.request', 'Now make a cuckoo clock.');
    await page.tap('#planRequest');
    await page.waitForSelector('#fixResult');
    takes = await history();
    assert.equal(takes.length, 3);
    assert.equal(responses[1].reasoning.effort, 'medium');
    assert.equal(JSON.parse(responses[1].input).instructions, 'Now make a cuckoo clock.');
    await checkFile(page, takes[0], alternate);
    const sequence = [
      'POST /containers', 'POST /containers/cntr_room/files', 'POST /responses',
      'GET /containers/cntr_room/files', 'GET /containers/cntr_room/files/cfile_out/content',
      'DELETE /containers/cntr_room'
    ];
    assert.deepEqual(calls, [...sequence, ...sequence]);
    assert.ok(!(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).includes(key));
    await page.reload();
    assert.equal((await page.evaluate(() => BrowserAudio.command('status'))).apiConnected, false);
    assert.deepEqual(errors, []);
    console.log('Mobile HTTPS Smart fix with mock API: original, two returned WAVs, Max and Medium, cleanup, tab-only key.');
  } catch (error) {
    console.error(calls, errors);
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
