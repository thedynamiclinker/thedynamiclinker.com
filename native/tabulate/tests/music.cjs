'use strict';
const assert = require('node:assert/strict');
const Music = require('../web/music.js');
const notes = (midis, step = 0.5) => midis.map((midi, i) =>
  ({midi, start: 0.173 + i * step, duration: 0.8 * step}));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b);

assert.deepEqual(Music.suggest([]), {root:0, scale:'major', bpm:120});
assert.deepEqual(Music.fix([], {grid:16, pitch:true}), []);
assert.deepEqual(Music.suggest(notes([60,64,67,72])), {root:0, scale:'major', bpm:120});
assert.deepEqual(Music.suggest(notes([57,60,64,69], 0.6)), {root:9, scale:'minor', bpm:100});
const riff = notes([40,43,45,47,50,52,47,40], 0.25);
const jitter = [0,0.012,-0.016,0.009,0.006,-0.019,0.016,0];
riff.forEach((n, i) => { n.start += jitter[i]; });
const idea = Music.suggest(riff);
assert.equal(idea.root, 4);
assert.equal(idea.scale, 'minorPentatonic');
assert.ok(Math.abs(idea.bpm - 120) <= 2);
for (const bpm of [60,75,80,90,100,110,120,130,150]) {
  assert.equal(Music.suggest(notes([55,57,59,62,64,66,67], 60/bpm)).bpm, bpm);
}

const source = [{midi:61, start:0.11, duration:0.22, s:1, f:2, meta:{tag:'A'}}];
const copy = Music.fix(source, {pitch:false, grid:0});
assert.deepEqual(copy, source);
copy[0].meta.tag = 'B';
assert.equal(source[0].meta.tag, 'A');
const corrected = Music.fix(source, {root:0, scale:'major', pitch:true, grid:0});
assert.equal(corrected[0].midi, 60);
assert.ok(!('f' in corrected[0]) && !('s' in corrected[0]));
assert.equal(source[0].midi, 61);
assert.equal(source[0].f, 2);

for (const [scale, def] of Object.entries(Music.scales)) {
  assert.equal(def.steps[0], 0);
  assert.equal(new Set(def.steps).size, def.steps.length);
  for (let root=0; root<12; root++) {
    const played = notes(def.steps.concat(12).map(step => 48 + root + step));
    const guess = Music.suggest(played);
    assert.equal(guess.scale, scale);
    if (scale !== 'chromatic') assert.equal(guess.root, root);
    const src = notes(Array.from({length:57}, (_, i) => i + 34));
    const options = {pitch:true, grid:0, root, scale};
    const out = Music.fix(src, options);
    const valid = src.map(n => n.midi).filter(m => m>=36 && m<=88 && def.steps.includes((m-root)%12));
    out.forEach((n, i) => {
      assert.ok(valid.includes(n.midi));
      const dist = valid.map(m => Math.abs(m-src[i].midi));
      assert.equal(Math.abs(n.midi-src[i].midi), Math.min(...dist));
      assert.equal(n.start, src[i].start);
      assert.equal(n.duration, src[i].duration);
    });
    assert.deepEqual(Music.fix(out, options), out);
  }
}
assert.equal(Music.fix(notes([40]), {pitch:true, minMidi:40, root:0, scale:'minor'})[0].midi, 41);

const phrase = [
  {midi:40,start:0.11,duration:0.22},
  {midi:41,start:0.62,duration:0.26},
  {midi:43,start:1.35,duration:0.05},
  {midi:45,start:1.42,duration:0.35}
];
const snap = Music.fix(phrase, {bpm:120, grid:8});
[0.11,0.61,1.36,1.61].forEach((t,i) => near(snap[i].start, t));
snap.forEach(n => near(n.duration, 0.25));
for (const grid of [8,16]) {
  for (const bpm of [40,60,95,120,175,220]) {
    const opts = {grid,bpm};
    const unit = 240 / (bpm * grid);
    const out = Music.fix(phrase, opts);
    assert.equal(out.length, phrase.length);
    assert.deepEqual(Music.fix(out, opts), out);
    out.forEach((n,i) => {
      const units = (n.start - phrase[0].start) / unit;
      near(units, Math.round(units));
      near(n.duration / unit, Math.round(n.duration / unit));
      assert.ok(n.duration > 0);
      if (i) assert.ok(n.start >= out[i-1].start + out[i-1].duration - 1e-9);
      assert.equal(n.midi, phrase[i].midi);
    });
  }
}
console.log('Passed key and tempo estimates, nearest tones in every key and scale, independent previews, rests and grid collisions.');
