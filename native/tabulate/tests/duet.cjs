'use strict';
var assert = require('assert');
var Duet = require('../web/duet');
var seed = 1234;
function noise() {
  seed = seed * 16807 % 2147483647;
  return seed / 2147483647 * 2 - 1;
}
function mix(rate, voice, guitar, ratio, pan) {
  pan = pan || 0;
  ratio = ratio || 1;
  var n = Math.round(rate * (0.12 + guitar.length * 0.32));
  var left = new Float32Array(n), right = pan ? new Float32Array(n) : null;
  var phase = 0;
  for (var i = 0; i < n; i++) {
    var t = i / rate - 0.12;
    if (t < 0) continue;
    var gi = Math.floor(t / 0.32), vi = Math.floor(t / 0.64), elapsed = t - gi * 0.32;
    var gv = guitar[gi], vv = voice[vi];
    var g = 2 * Math.PI * 440 * Math.pow(2, (gv - 69) / 12) * elapsed;
    var pick = 0.17 * Math.exp(-4.6 * elapsed) * (Math.sin(g) + 0.81 * Math.sin(2 * g) +
      0.56 * Math.sin(3 * g) + 0.28 * Math.sin(4 * g) + 0.27 * Math.sin(5 * g) +
      noise() * Math.exp(-175 * elapsed));
    var vib = 0.37 * Math.sin(2 * Math.PI * 5.3 * t);
    phase += 2 * Math.PI * 440 / rate * Math.pow(2, (vv + vib - 69) / 12);
    var sung = ratio * 0.1 * (1 + 0.15 * Math.sin(9 * t)) * (Math.sin(phase) +
      0.5 * Math.sin(2 * phase) + 0.39 * Math.sin(3 * phase));
    left[i] = pick + sung * (1 - pan) + noise() * 0.004;
    if (right) right[i] = sung + pick * (1 - pan) + noise() * 0.004;
  }
  return [left, right];
}
function track(rate, streams) {
  var v = [], g = [], count = 0;
  var d = new Duet(rate, function (e) { v.push(e); }, function (e) { g.push(e); }, function (a, b) {
    count++;
    assert(isFinite(a.hz) && isFinite(b.hz) && isFinite(a.rms));
  });
  for (var i = 0; i < streams[0].length; i += 811) {
    d.push(streams[0].subarray(i, i + 811), streams[1] && streams[1].subarray(i, i + 811));
  }
  d.finish();
  d.finish();
  assert(count > 0);
  return [v, g];
}
var count = 0, delays = [];
function check(rate, voice, guitar, ratio, pan) {
  var notes = track(rate, mix(rate, voice, guitar, ratio, pan));
  var v = notes[0].map(function (e) { return e.midi; });
  var g = notes[1].map(function (e) { return e.midi; });
  assert.deepStrictEqual(v, voice);
  assert.deepStrictEqual(g, guitar);
  notes.forEach(function (line, index) {
    line.forEach(function (event, i) {
      assert(event.duration > 0 && event.start >= 0);
      var delta = Math.abs(event.start - (0.12 + i * (index ? 0.32 : 0.64)));
      // A new voice exactly on a guitar harmonic can be hidden until
      // the next pluck. Count these timing misses separately.
      if (delta > 0.08) delays.push(delta);
      count++;
    });
  });
}
module.exports.mix = mix;
if (require.main === module) {
  var lead = [60, 64, 65, 67, 69], plucked = [40, 43, 45, 47, 48, 50, 52, 55, 53, 52];
  [0.5, 1, 2].forEach(function (ratio) {
    check(44100, lead, plucked, ratio, 0);
  });
  check(48000, [64, 62, 60, 59], [43, 45, 48, 50, 53, 55, 57, 52], 1, 0);
  check(16000, [57, 59, 62, 60], [40, 47, 63, 65, 67, 69, 57, 53], 1, 0.97);
  check(48000, [52, 55, 57, 59], [40, 43, 55, 65, 45, 60, 52, 64], 1, 1);
  check(44100, [60, 63, 67, 65], [40, 40, 45, 45, 50, 50, 48, 48], 1, 0);
  var hiss = new Float32Array(44100);
  for (var k = 0; k < hiss.length; k++) hiss[k] = noise() * 0.1;
  assert.deepStrictEqual(track(44100, [hiss]), [[], []]);
  assert(delays.length <= 3 && Math.max.apply(null, delays) < 0.35);
  console.log('Duet matched ' + count + ' pitches in 7 synthesized mixes, ' +
    (count - delays.length) + ' onsets within 80 ms. Also passed noise-only input.');
}
