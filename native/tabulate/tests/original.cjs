// CHROME_PATH=/path/to/chrome node tests/original.cjs
// Run the bundled app with a fake native input, real Web Audio and IndexedDB.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const Tab = require('../web/tab.js');

// Deliberately different harmonics on each side, with leading/trailing silence.
// The imported stereo file must survive the mono analysis path intact.
function recording(rate, channels, pitches) {
  const frames = Math.round(rate * Math.max(2, .2 + .6 * pitches.length));
  const bytes = Buffer.alloc(44 + 2 * channels * frames);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(channels, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(2 * channels * rate, 28);
  bytes.writeUInt16LE(2 * channels, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  pitches.forEach((midi, index) => {
    const hz = 440 * 2 ** ((midi - 69) / 12);
    const onset = Math.round(rate * (.1 + index * .6));
    for (let i = 0; i < rate / 2; i++) {
      const t = i / rate, phase = 2 * Math.PI * hz * t;
      const env = 14000 * Math.min(1, 50 * t, 50 * (.5 - t));
      const offset = 44 + (onset + i) * channels * 2;
      bytes.writeInt16LE(Math.round(env * (Math.sin(phase) + .3 * Math.sin(2 * phase))), offset);
      if (channels === 2) bytes.writeInt16LE(Math.round(env * (.6 * Math.sin(phase) + .1 * Math.cos(3 * phase))), offset + 2);
    }
  });
  return bytes;
}

async function capture(page, wav) {
  const blocks = [];
  for (let i = 44; i < wav.length; i += 4096) blocks.push(wav.subarray(i, i + 4096).toString('base64'));
  assert.equal(await page.evaluate(() => window.commands.at(-1)), 'start');
  await page.evaluate(({rate, blocks}) => {
    window.tabulateInput('start', rate);
    for (const block of blocks) window.tabulateInput('pcm', block);
  }, {rate:wav.readUInt32LE(24), blocks});
  await page.click('#record');
  assert.equal(await page.evaluate(() => window.commands.at(-1)), 'stop');
  await page.evaluate(() => window.tabulateInput('stop', ''));
}

async function saved(page, title) {
  await page.locator('#kind').filter({hasText:title}).waitFor();
  await page.locator('#original[data-saved="yes"]').waitFor();
  const take = await page.evaluate(() => JSON.parse(localStorage.getItem('tabulate.v1')).takes[0]);
  assert.equal(take.title, title);
  assert.ok(take.audioId);
  return take;
}

async function checkFile(page, take, wav) {
  const match = await page.evaluate(async ({id, encoded}) => {
    const bytes = new Uint8Array(await window.Originals.read(id));
    const expected = atob(encoded);
    return bytes.length === expected.length && bytes.every((byte, i) => byte === expected.charCodeAt(i));
  }, {id:take.audioId, encoded:wav.toString('base64')});
  assert.ok(match, 'The persisted WAV should match the input byte for byte');
}

async function playOriginal(page, wav, trigger = page.locator('#original')) {
  await page.evaluate(() => {window.lastBuffer = null;});
  await trigger.click();
  await page.waitForFunction(() => window.lastBuffer && document.querySelector('#original').getAttribute('aria-pressed') === 'true');
  // Compare every sample reaching playback. A synth recreation would have the
  // right pitches but different harmonics, silence and channel balance.
  const result = await page.evaluate(base64 => {
    const sound = window.lastBuffer;
    const input = new DataView(Uint8Array.from(atob(base64), c => c.charCodeAt(0)).buffer);
    const channels = input.getUint16(22, true), frames = input.getUint32(40, true) / (2 * channels);
    if (sound.numberOfChannels !== channels || sound.length !== frames)
      return 'Playback ' + sound.numberOfChannels + 'x' + sound.length + ', expected ' + channels + 'x' + frames;
    for (let c = 0; c < channels; c++) {
      const output = sound.getChannelData(c);
      for (let i = 0; i < frames; i++) {
        const expected = input.getInt16(44 + 2 * (i * channels + c), true);
        if (Math.abs(output[i] * 32768 - expected) > 1) return 'Unexpected sound in channel ' + c + ', frame ' + i;
      }
    }
    return 'OK';
  }, wav.toString('base64'));
  assert.equal(result, 'OK');
}

async function openRecorder(page) {
  await page.addInitScript(() => {
    window.commands = [];
    if (!localStorage.getItem('browserMode')) window.TabulateAndroid = {postMessage:value => window.commands.push(value)};
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.lastBuffer = this.buffer;
      return start.apply(this, args);
    };
  });
  await page.goto(pathToFileURL(path.resolve(__dirname, '../web/index.html')).href);
  return page.evaluate(async () => {
    const audio = new AudioContext();
    await audio.close();
    return audio.sampleRate;
  });
}

async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const page = await browser.newPage({viewport:{width:360,height:760}, isMobile:true, hasTouch:true});
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const button = name => page.locator('#panel').getByRole('button', {name});
  try {
    const rate = await openRecorder(page);
    assert.ok(await page.locator('#original').isHidden(), 'The example has no recording');
    const mic = recording(rate, 1, [60, 62, 64]);
    const stereo = recording(rate, 2, [67, 69, 71]);
    await page.click('#record');
    await capture(page, mic);
    const first = await saved(page, 'Take 1');
    assert.deepEqual(first.notes.map(n => n.midi), [60, 62, 64]);

    // A sung fix should never become the original recording.
    await page.locator('#tone0 rect[fill="transparent"]').first().tap();
    await button(/Sing replacement/).click();
    await button(/Start singing/).click();
    await capture(page, recording(rate, 1, [61]));
    await button(/Apply replacement/).click();
    const edited = await saved(page, 'Take 1');
    assert.equal(edited.audioId, first.audioId);
    assert.deepEqual(edited.notes.map(n => n.midi), [61, 62, 64]);
    await page.click('#share');
    await button(/Save original audio/).click();
    await page.waitForFunction(() => window.commands.at(-1) === 'audio:open:wav');
    const exported = await page.evaluate(() => {
      const blocks = [];
      for (let i = 0; i < 50; i++) {
        const previous = window.commands.length;
        window.tabulateInput('audioReady', '');
        if (window.commands.length !== previous + 1) throw Error('Expected one message per acknowledgement');
        const message = window.commands.at(-1);
        if (message === 'audio:finish') {
          window.tabulateInput('saved', 'Saved audio.');
          return blocks;
        }
        if (!message.startsWith('audio:data:') || message.length > 11 + 65536) throw Error('Invalid audio block');
        blocks.push(message.slice(11));
      }
      throw Error('Audio transfer did not finish');
    });
    assert.ok(exported.length > 1);
    assert.ok(Buffer.concat(exported.map(data => Buffer.from(data, 'base64'))).equals(mic));
    await button(/Share a link/).click();
    const link = await page.evaluate(() => window.commands.at(-1));
    assert.equal(link, 'share:https://ld0.org/yhwh/ios/tabulate/#sheet.' + edited.bpm + '.' + Tab.encode(edited.notes));
    await page.click('#close');
    await page.evaluate(hash => {location.hash = hash;}, link.slice(link.indexOf('#')));
    await page.locator('#kind').filter({hasText:'Shared'}).waitFor();
    assert.ok(await page.locator('#original').isHidden(), 'A shared score must not attach a local recording');
    await page.evaluate(() => {location.hash = '';});
    await page.evaluate(() => localStorage.setItem('browserMode', 'true'));
    await page.reload();
    await checkFile(page, first, mic);
    await playOriginal(page, mic);
    await page.click('#play');
    await page.locator('#score .tone.playing').first().waitFor();
    assert.notEqual(await page.getAttribute('#original', 'aria-pressed'), 'true');
    await playOriginal(page, mic);
    assert.doesNotMatch(await page.innerText('#playLabel'), /stop/i);
    await page.click('#original');
    assert.notEqual(await page.getAttribute('#original', 'aria-pressed'), 'true');

    const chooser = page.waitForEvent('filechooser');
    await page.click('#import');
    await (await chooser).setFiles({name:'live.wav', mimeType:'audio/wav', buffer:stereo});
    const second = await saved(page, 'Take 2');
    assert.notEqual(second.audioId, first.audioId);
    assert.deepEqual(second.notes.map(n => n.midi), [67, 69, 71]);
    await page.reload();
    await checkFile(page, second, stereo);
    await playOriginal(page, stereo);
    // Reproduce the file-origin race with a one-read-old local index.
    // Keep IndexedDB untouched and require the same loaded take and samples.
    await page.addInitScript(stale => {
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function(key) {
        if (this === localStorage && key === 'tabulate.v1' && JSON.parse(read.call(sessionStorage,key)).takes.length === 2) {
          Storage.prototype.getItem = read;
          window.staleRead = true;
          return stale;
        }
        return read.call(this,key);
      };
    }, JSON.stringify({serial:1,takes:[edited]}));
    await page.reload();
    assert.equal(await page.evaluate(() => window.staleRead), true);
    await page.locator('#kind').filter({hasText:'Take 2'}).waitFor();
    await playOriginal(page, stereo);
    await page.click('#share');
    const download = page.waitForEvent('download');
    await button(/Save original audio/).click();
    const file = await download;
    assert.match(file.suggestedFilename(), /\.wav$/);
    assert.ok((await fs.readFile(await file.path())).equals(stereo));
    await page.click('#close');
    await page.click('#takes');
    await page.locator('#historyView').getByRole('button',{name:/^Delete Take 2$/i}).click();
    await button(/^Delete take$/i).click();
    await page.waitForFunction(id => new Promise((resolve, reject) => {
      const req = indexedDB.open('tabulate-audio');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const query = db.transaction('recordings').objectStore('recordings').getAllKeys();
        query.onsuccess = () => resolve(query.result.length === 1 && query.result[0] === id);
        query.onerror = () => reject(query.error);
        db.close();
      };
    }), first.audioId);
    await page.reload();
    await playOriginal(page, mic);
    assert.deepEqual(errors, []);
    console.log('Passed original audio after sung edit, synth switching, stereo import, reload, native and web export, and deletion.');
  } catch (error) {
    console.error(await page.locator('body').innerText({timeout:1000}).catch(() => ''), errors);
    throw error;
  } finally {
    await browser.close();
  }
}
module.exports = {openRecorder, recording, capture, saved, checkFile, playOriginal};
if (require.main === module) run().catch(error => {console.error(error); process.exitCode = 1;});
