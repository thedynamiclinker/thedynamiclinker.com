'use strict';
const assert = require('node:assert/strict');
const PianoTracker = require('../web/keyboard.js');

// Jitter the attacks, leave the top notes ringing across one another, and
// sustain the bass independently. No clean onset markers reach the tracker.
function fixture(rate, keys, bass, spacing, octaves, stereo, harmonics) {
  const upper = Array.from({length: 9}, () => keys).flat();
  const left = new Float32Array(Math.ceil(rate * (upper.length * spacing + .7)));
  const right = stereo ? new Float32Array(left.length) : null;
  function strike(channel, key, when, duration, decay, gain) {
    const frequency = 2 * Math.PI * 440 * 2 ** ((key - 69) / 12);
    const at = Math.round(when * rate);
    for (let i = 0; i < duration * rate && at+i < channel.length; i++) {
      const t = i / rate;
      const envelope = Math.min(1, t/.014, (duration-t)/.036) * Math.exp(-decay*t);
      for (let h = 1; h <= harmonics.length; h++)
        channel[at+i] += envelope * gain * harmonics[h-1] * Math.sin(t*frequency*h);
    }
  }
  const starts = upper.map((m,i) => .09 + i*spacing + .012*Math.sin(.74*i));
  upper.forEach((key,i) => strike(left, key, starts[i], 2.8*spacing, 2.25, .095));
  const group = 3 * keys.length;
  bass.forEach((key,i) => {
    strike(right || left, key, starts[i*group], group*spacing, .5, .076);
    if (octaves) strike(right || left, key+12, starts[i*group], group*spacing, .5, .076);
  });
  let seed = 3;
  for (let j=0; j<left.length; j++)
    left[j] += .001 * ((seed = seed*16807 % 2147483647) / 2147483647 - .5);
  const tracker = new PianoTracker(rate);
  for (let i=0; i<left.length; i+=1381) {
    tracker.push(left.subarray(i,i+1381), right?.subarray(i,i+1381));
    if (i===1381*20) tracker.finish(); // preview, then keep recording
  }
  const result = tracker.finish();
  assert.deepEqual(tracker.finish(), result);
  if (!bass.length) {
    assert.equal(result.confident, false, 'A solo line must keep its existing tracker');
    return;
  }
  assert.equal(result.confident, true);
  assert.deepEqual(result.upper.map(n=>n.midi), upper);
  assert.deepEqual(result.lower.map(n=>n.midi), bass);
  result.upper.forEach((n,i) => {
    assert.ok(Math.abs(n.start - starts[i]) < .10);
    assert.ok(n.duration > .10 && (!i || result.upper[i-1].start+result.upper[i-1].duration <= n.start+1e-6));
  });
  result.lower.forEach((n,i) => {
    assert.deepEqual(n.chord, octaves ? [bass[i]+12] : undefined);
    assert.ok(Math.abs(n.start - starts[i*group]) < .10);
    assert.ok(n.duration > .72*spacing*group && n.duration < spacing*group+.30);
  });
}

const rich = [1,.38,.25,.15,.10,.06];
fixture(16000, [56,61,64], [37,35,33], .36, true, false, rich);
fixture(44100, [63,68,71], [44,42,40], .36, true, true, rich);
fixture(48000, [61,66,69], [42,40,38], .36, true, false, rich);
fixture(22050, [62,64,67,69], [40,38,36], .25, false, false, rich);
fixture(16000, [59,64,67], [40,38,36], .53, false, false, [1]);
fixture(16000, [40,43,47], [], .36, false, false, rich);
fixture(16000, [35,39,43], [], .36, false, false, [1,.8,.6,.42,.33]);
fixture(16000, [60,61,62,64], [], .36, false, false, rich);
const silence = new PianoTracker(8000);
silence.push(new Float32Array(32000));
assert.deepEqual(silence.finish(), {upper:[],lower:[],confident:false});
console.log('Piano tracker separated overlapping attacks and bass, rejected single lines and silence.');
