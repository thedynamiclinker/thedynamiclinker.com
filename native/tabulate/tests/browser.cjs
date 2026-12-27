// CHROME_PATH=/path/to/chrome node tests/browser.cjs
// Requires Playwright and Chromium. No hardware, network services or saved takes.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const web = path.join(__dirname, '..', 'web');
const mime = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.svg':'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json' };

function serve(req, res) {
  const file = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  const type = mime[path.extname(file)];
  if (!type || !/^[a-zA-Z0-9.-]+$/.test(file)) return res.writeHead(404).end();
  fs.readFile(path.join(web, file), (err, data) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type':type }).end(data);
  });
}

// The same six isolated open strings go through Chromium's microphone and its
// file picker. Pad both ends so capture starts reliably and never loops mid-take.
function openStrings() {
  const rate = 48000;
  const wav = Buffer.alloc(44 + 2 * rate * 7);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(2 * rate, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  [82.4069, 110, 146.832, 195.998, 246.942, 329.628].forEach((hz, index) => {
    const onset = Math.round((0.45 + 0.43 * index) * rate);
    for (let i = 0; i < 0.32 * rate; i++) {
      const t = i / rate, phase = 2 * Math.PI * hz * t;
      const envelope = Math.min(1, t * 200, (0.32 - t) * 80) * Math.exp(-3 * t);
      const sample = envelope * (Math.sin(phase) + 0.3 * Math.sin(phase * 2));
      wav.writeInt16LE(Math.round(sample * 13000), 44 + 2 * (onset + i));
    }
  });
  return wav;
}

async function fits(page) {
  const overflow = await page.evaluate(() => {
    const nodes = [document.documentElement, ...document.querySelectorAll('#tab, #panel')];
    return nodes.filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1)
      .map(n => [n.id || 'page', n.scrollWidth, n.clientWidth]);
  });
  assert.deepEqual(overflow, [], 'Mobile view should fit horizontally');
}

async function checkTab(page) {
  const notes = await page.locator('#tab .note').allTextContents();
  assert.deepEqual(notes, Array(6).fill('0'));
  await page.locator('#share').click();
  const field = page.locator('#panel textarea').first();
  await field.waitFor({state:'visible'});
  const lines = (await field.inputValue()).split('\n').filter(line => /^[eBGDAE]\|/.test(line));
  const expected = [...'eBGDAE'].map((label, row) =>
    label + '|' + '---'.repeat(5 - row) + '-0-' + '---'.repeat(row) + '|');
  assert.deepEqual(lines, expected, 'Each zero belongs to its own string, lowest to highest');
  await fits(page);
  await page.locator('#close').click();
}

async function exercise(origin, wav, allow) {
  const browser = await chromium.launch({
    executablePath:process.env.CHROME_PATH || '/usr/bin/chromium',
    args:['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + wav,
      '--use-fake-ui-for-media-stream' + (allow ? '' : '=deny')]
  });
  let page;
  const errors = [];
  try {
    page = await browser.newPage({ isMobile:true, hasTouch:true, viewport:{width:375, height:812} });
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin);
    await page.locator("#guitarMode").click();
    await page.locator('#tab .note').first().waitFor();
    assert.match(await page.locator('#kind').textContent(), /example/i);
    for (const [width, height] of [[320,568], [768,1024], [390,844]]) {
      await page.setViewportSize({width, height});
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await fits(page);
    }
    if (allow) {
      await page.locator('#record').click();
      await page.locator('#record').filter({hasText:/stop/i}).waitFor();
      // Audio sources are clocked in real time. The final pluck ends at 2.92 s.
      await page.waitForTimeout(3700);
      await page.locator('#record').click();
    } else {
      const chooser = page.waitForEvent('filechooser');
      await page.locator('#import').click();
      await (await chooser).setFiles(wav);
    }
    await page.locator('#kind').filter({hasText:/^Take 1$/i}).waitFor();
    await page.locator('#record').filter({hasText:/record/i}).waitFor();
    await page.locator('#play:enabled').waitFor();
    await checkTab(page);
    await fits(page);
    if (!allow) {
      await page.locator('#play').click();
      await page.locator('#tab .note.playing').first().waitFor();
      await page.locator('#play').click();
      await page.locator('#tab .note.playing').first().waitFor({state:'hidden'});
      await page.locator('#record').click();
      await page.locator('#status.error').waitFor();
      assert.match(await page.locator('#status').textContent(), /microphone|permission|mic access/i);
      assert.equal(await page.locator('#kind').textContent(), 'Take 1');
      await checkTab(page);
    }
    assert.deepEqual(errors, []);
    console.log(allow ? 'PASS Chromium microphone → E2 A2 D3 G3 B3 E4 → six-string tab'
      : 'PASS WAV import, layout, playback, ASCII share, denied microphone preserves Take 1');
  } catch (error) {
    if (page) console.error(await page.locator('body').innerText({timeout:1000}).catch(() => ''), errors);
    throw error;
  } finally {
    await browser.close();
  }
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabulate-browser-'));
  const server = http.createServer(serve);
  try {
    const wav = path.join(dir, 'open-strings.wav');
    fs.writeFileSync(wav, openStrings());
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    await exercise(origin, wav, false);
    await exercise(origin, wav, true);
  } finally {
    server.close();
    fs.rmSync(dir, {recursive:true, force:true});
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
