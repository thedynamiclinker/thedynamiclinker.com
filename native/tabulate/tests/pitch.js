// Run with node tests/pitch.js. Build every fixture from audio, without
// passing expected pitches or boundaries into the tracker.
'use strict';
var assert = require('assert');
var Tracker = require('../web/pitch');
var seed = 31023;
function noise() {
  seed = (seed * 16807) % 2147483647;
  return 2 * seed / 2147483647 - 1;
}

function fixture(rate, notes, options) {
  var step = options.step || 0.24;
  var gap = options.gap || 0;
  var samples = new Float32Array(Math.round((notes.length * step + 0.12) * rate));
  var partials = options.partials || [1, 0.7, 0.4, 0.2, 0.1, -0.15, -0.07];
  for (var n = 0; n < notes.length; n++) {
    if (notes[n] === null) continue;
    var freq = 440 * Math.pow(2, (notes[n] - 69 + (options.detune || 0)) / 12);
    var start = Math.round((0.12 + n * step) * rate);
    var phase = noise();
    for (var i = 0; i < (step - gap) * rate; i++) {
      var t = i / rate;
      var signal = 0;
      for (var p = 0; p < partials.length; p++) {
        signal += partials[p] * Math.exp(-(4 + p) * t) *
          Math.sin(2 * Math.PI * (p + 1) * freq * t + phase * p);
      }
      samples[start + i] = Math.min(t * 600, 1) * (options.gain || 0.18) *
        (signal + 0.5 * noise() * Math.exp(-250 * t));
    }
  }
  for (var j = 0; j < samples.length; j++) {
    samples[j] += (options.noise || 0.001) * noise() +
      (options.hum || 0.0008) * Math.sin(j * 2 * Math.PI * 60 / rate);
  }
  return samples;
}
var count = 0;
function check(name, rate, notes, options) {
  var samples = fixture(rate, notes, options);
  var events = [], frames = 0;
  var tracker = new Tracker(rate, function (e) { events.push(e); }, function (f) {
    frames++;
    assert(isFinite(f.hz) && isFinite(f.rms));
    assert.strictEqual(f.hz === 0, f.midi === null);
  });
  var pos = 0, block = options.block || 1024;
  while (pos < samples.length) {
    tracker.push(samples.subarray(pos, pos + block));
    pos += block;
  }
  tracker.finish();
  tracker.finish();
  assert(frames > 0);
  var expected = notes.filter(function (n) { return n !== null; });
  assert.deepStrictEqual(events.map(function (e) { return e.midi; }), expected, name);
  var j = 0, step = options.step || 0.24;
  notes.forEach(function (m, i) {
    if (m === null) return;
    var e = events[j++];
    assert(Math.abs(e.start - (0.12 + step * i)) < 0.05, name + ' onset ' + i);
    assert(Math.abs(e.duration - (step - (options.gap || 0))) < 0.065, name + ' duration ' + i);
    count++;
  });
}
var riff = [40, 43, 45, 45, 47, 48, null, 50, 52, 55, 59, 64, 64, 67, 71, 76];
[8000, 16000, 22050, 44100, 48000, 96000].forEach(function (rate) {
  check('riff ' + rate, rate, riff, {block: 379, noise: 0.012, hum: 0.007});
});
var chromatic = [];
for (var n = 40; n <= 88; n++) chromatic.push(n);
check('chromatic', 48000, chromatic, {gap: 0.07, step: 0.19, detune: -0.18});
check('weak fundamental', 44100, [40, 45, 50, 55, 59, 64], {partials: [0.19, 1, 0.08, 0.36]});
check('quiet notes', 48000, [45, 47, 48, 50, null, 50], {gain: 0.015, noise: 0.002});
check('room noise', 44100, [null, null, null, null], {noise: 0.03, hum: 0.004});
check('sustained', 44100, [40, 64], {step: 0.85});
console.log('Passed ' + count + ' synthetic plucked notes, rests, noise and final flush.');

// Check the actual tuner output as well as the rounded note number.
[8000, 44100, 48000].forEach(function (rate) {
  chromatic.forEach(function (midi) {
    var hz = 440 * Math.pow(2, (midi - 69) / 12);
    var audio = new Float32Array(Math.round(rate * 0.15));
    for (var i = 0; i < audio.length; i++) audio[i] = 0.15 * Math.sin(i * 2 * Math.PI * hz / rate);
    var pitches = [], sum = 0, frames = 0;
    var tracker = new Tracker(rate, function (e) { pitches.push(e.midi); }, function (f) {
      if (f.hz) {
        sum += f.hz;
        frames++;
      }
    });
    tracker.push(audio);
    tracker.finish();
    assert.deepStrictEqual(pitches, [midi]);
    var cents = 1200 * Math.log(sum / frames / hz) / Math.LN2;
    assert(Math.abs(cents) < 5, rate + 'Hz, MIDI ' + midi + ' was off by ' + cents + ' cents');
  });
});
console.log('Passed E2 through E6 tuning at 8, 44.1 and 48 kHz.');

// Voice-like continuous phase, changing vowel harmonics, vibrato,
// a pitch scoop at each attack and a short unvoiced consonant.
function sing(rate, phrase, step, depth) {
  var samples = new Float32Array(Math.round(rate * (0.1 + phrase.length * step)));
  var phase = 0;
  for (var i = 0; i < samples.length; i++) {
    var time = i / rate - 0.1;
    var n = Math.floor(time / step), t = time - step * n;
    if (!phrase[n]) continue;
    var scoop = 1.15 * Math.max(0, 1 - t / 0.065);
    var vibrato = depth * Math.sin(2 * Math.PI * time * 5.8) * Math.min(t / 0.15, 1);
    var hz = 440 * Math.pow(2, (phrase[n] - 69 - scoop + vibrato) / 12);
    phase += 2 * Math.PI * hz / rate;
    var level = 0.18 * Math.min(1, t / 0.024) * (1 - 0.32 * Math.cos(22 * time));
    samples[i] = t > 0.25 && t < 0.285 ? 0.055 * noise() :
      level * (Math.sin(phase) + 0.72 * Math.sin(phase * 2) +
        0.53 * Math.sin(phase * 3) + 0.2 * Math.sin(phase * 5) + 0.055 * noise());
  }
  return samples;
}
function melodyTest(rate, notes, step, depth) {
  var audio = sing(rate, notes, step, depth), events = [];
  var tracker = new Tracker(rate, function (e) { events.push(e); }, null, 'melody');
  for (var i = 0; i < audio.length; i += 457) tracker.push(audio.subarray(i, i + 457));
  tracker.finish();
  assert.deepStrictEqual(events.map(function (e) { return e.midi; }), notes.filter(Boolean));
  var eventIndex = 0;
  notes.forEach(function (n, index) {
    if (!n) return;
    var e = events[eventIndex++];
    assert(Math.abs(e.start - (0.1 + index * step)) < 0.095, 'voice onset ' + index);
    assert(Math.abs(e.duration - step) < 0.11, 'voice duration ' + index);
  });
}
[16000, 44100, 48000].forEach(function (rate) {
  melodyTest(rate, [48, 50, 52, 53, 55, 53, 52, null, 52, 50, 48], 0.46, 0.58);
  melodyTest(rate, [60, 64, 67, 72, 71, 69, 67, 65], 0.22, 0.38);
  melodyTest(rate, [36, 38, 40, 43, 45, null, 76, 81, 88], 0.38, 0.12);
});
console.log('Passed synthetic sung melodies at 16, 44.1 and 48 kHz.');

// Alternate low kicks and broadband hand claps over room noise and hum.
// Each clap also has a quieter reflection shortly after its attack.
function drums(rate, times) {
  var audio = new Float32Array(Math.ceil(rate * 2.1));
  for (var i = 0; i < audio.length; i++) audio[i] = 0.009 * noise() + 0.004 * Math.sin(i * 120 * Math.PI / rate);
  times.forEach(function (at, index) {
    var start = Math.round(rate * at);
    for (var i = 0; i < 0.25 * rate && i + start < audio.length; i++) {
      var t = i / rate;
      if (index % 2) {
        audio[start + i] += 0.55 * noise() * Math.exp(-72 * t);
        if (t > 0.038) audio[start + i] += 0.17 * noise() * Math.exp(-70 * (t - 0.038));
      } else {
        audio[start + i] += 0.44 * Math.sin(2 * Math.PI * (75 - 65 * t) * t) * Math.exp(-17 * t);
      }
    }
  });
  var events = [];
  var tracker = new Tracker(rate, function (e) { events.push(e); }, function (f) {
    assert(f.hz === 0 && isFinite(f.rms) && (f.midi === 60 || f.midi === null));
  }, 'percussion');
  for (var j = 0; j < audio.length; j += 811) tracker.push(audio.subarray(j, j + 811));
  tracker.finish();
  assert.strictEqual(events.length, times.length, 'percussion at ' + rate);
  events.forEach(function (e, i) {
    assert.strictEqual(e.midi, 60);
    assert(Math.abs(e.start - times[i]) < 0.012);
    assert(e.duration > 0.05 && e.duration <= 0.101);
    if (i) assert(e.start + 0.00001 >= events[i - 1].start + events[i - 1].duration);
  });
}
[8000, 16000, 44100, 48000].forEach(function (rate) {
  drums(rate, []);
  drums(rate, [0.21, 0.48, 0.81, 0.98, 1.234, 1.333, 1.416, 1.62, 1.93, 2.074]);
});
console.log('Passed kick drums, claps, noise and echo tests at four sample rates.');
