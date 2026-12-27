// Run with node tests/phrase.cjs. Synthesize anonymous mono and stereo takes.
// The tracker receives only an AudioBuffer-like object and progress hooks.
'use strict';
const assert = require('node:assert/strict');
const Phrase = require('../web/phrase.js');
const tau = 2 * Math.PI;
function take(rate, seconds, stereo = false) {
  const length = Math.round(rate * seconds);
  const channels = Array.from({length: stereo ? 2 : 1}, () => new Float32Array(length));
  return {sampleRate: rate, length, duration: length / rate, numberOfChannels: channels.length,
    getChannelData: i => channels[i]};
}

function sing(rate, notes, options = {}) {
  const {step = .27, rest = .026, scoop = 1, vibrato = .26, breath, legato, stereo} = options;
  const audio = take(rate, .1 + step * notes.length, stereo);
  const x = audio.getChannelData(stereo ? 1 : 0);
  let phase = 0, seed = 317;
  const noise = () => 2 * (seed = seed * 16807 % 2147483647) / 2147483647 - 1;
  for (let i = 0; i < x.length; i++) {
    const time = i / rate - .1, n = Math.floor(time / step), t = time - n * step;
    x[i] = .002 * noise();
    if (!notes[n] || t >= step - rest) continue;
    const pitch = notes[n] - scoop * Math.max(0, 1 - t / .055)
      + vibrato * Math.sin(tau * time * 5.5);
    phase += tau * 440 * 2 ** ((pitch - 69) / 12) / rate;
    const gain = (.16 - .018 * (n % 4)) * (legato ? 1 : Math.min(1, t / .023));
    x[i] += breath && t > .25 && t < .285 ? .05 * noise() :
      gain * (Math.sin(phase) + .66 * Math.sin(2 * phase) + .22 * Math.sin(4 * phase));
  }
  return audio;
}

async function check(rate, expected, options) {
  const audio = sing(rate, expected, options);
  let progress = 0;
  const notes = await Phrase.track(audio, {onProgress(fraction) {
    assert(fraction >= progress && fraction <= 1);
    progress = fraction;
  }});
  assert.equal(progress, 1);
  assert.deepEqual(notes.map(n => n.midi), expected.filter(Boolean), rate + ' ' + JSON.stringify(options));
  assert.equal(Math.max(...notes.map(n => n.level)), 1);
  let j = 0, last = 0;
  expected.forEach((pitch, i) => {
    if (!pitch) return;
    const n = notes[j++];
    assert(Math.abs(n.start - (.1 + i * options.step)) < .035, JSON.stringify(n));
    assert(Math.abs(n.duration - (options.step - options.rest)) < .06, JSON.stringify(n));
    assert(n.start >= last - 1e-8 && n.duration > 0 && n.start + n.duration <= audio.duration + 1e-8);
    assert(n.level > 0 && n.level <= 1 && Math.abs(n.cents) <= 20);
    last = n.start + n.duration;
  });
  return notes;
}

(async () => {
  for (const rate of [16000, 44100, 48000]) {
    // Rearticulated identical pitches, separate rests, a soft second channel.
    const repeat = await check(rate, [52, 52, 52, null, 52, 57], {step: .215, rest: 0, stereo: true});
    assert(repeat[0].level > repeat[2].level);
    await check(rate, [40, 45, 43, 47, null, 53, 52, 50], {step: .26, rest: .045});
    await check(rate, [61, 67, 64, 72, 68, 73], {step: .125, rest: .015, scoop: .35, vibrato: .08});
    await check(rate, [60, 62, 63, 70], {step: .32, rest: 0, legato: true, scoop: 0, vibrato: 0});
    await check(rate, [55], {step: 1.3, rest: 0, breath: true, scoop: 2, vibrato: .5});
    const noise = sing(rate, [null, null, null]);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] *= 30;
    assert.deepEqual(await Phrase.track(noise), []);
    assert.deepEqual(await Phrase.track(take(rate, .7)), []);
  }
  await assert.rejects(Phrase.track(take(48000, 1), {cancelled: () => true}), {name: 'AbortError'});
  console.log('Passed monophonic transcription, timing, dynamics, noise and cancellation checks.');
})().catch(error => { console.error(error); process.exitCode = 1; });
