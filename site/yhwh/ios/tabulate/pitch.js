// Streaming monophonic guitar, melody and percussion tracker. All sample counts are local to a take.
(function (root) {
  'use strict';

  function GuitarTracker(sampleRate, onNote, onFrame, mode) {
    if (!(sampleRate >= 8000 && sampleRate <= 384000)) throw new RangeError('Unsupported sample rate');
    this.onNote = onNote;
    this.onFrame = onFrame || function () {};
    this.melody = mode === 'melody';
    this.percussion = mode === 'percussion';
    this.bass = this.bassEnergy = this.trebleEnergy = 0;
    this.lowPeak = this.highPeak = 0;
    this.lastHit = -1;
    this.voiced = []; this.quietFrames = 0;
    // Average down to about 12 kHz. The sliding window covers three
    // cycles at the bottom of each range (40 ms for E2, 50 ms for C2).
    this.step = Math.max(1, Math.round(sampleRate / 12000));
    this.rate = sampleRate / this.step;
    this.hop = Math.round(this.rate * (this.percussion ? 0.005 : 0.010));
    this.bassCoeff = 1 - Math.exp(-2 * Math.PI * 400 / this.rate);
    this.minLag = Math.floor(this.rate / 1400);
    this.maxLag = Math.ceil(this.rate / (this.melody ? 62 : 77));
    this.buf = new Float32Array((this.melody ? 5 : 4) * this.hop);
    this.width = this.buf.length - this.maxLag - 1;
    this.curve = new Float32Array(this.maxLag + 2);
    this.raw = new Float32Array(this.maxLag + 2);
    this.dc = this.lp = this.lp2 = this.sum = this.energy = 0;
    this.hpCoeff = 1 - Math.exp(-2 * Math.PI * 78 / this.rate);
    this.lpCoeff = 1 - Math.exp(-2 * Math.PI * 2100 / this.rate);
    this.used = this.count = this.ticks = this.samples = 0;
    this.prev = this.before = this.earlier = this.peak = 0;
    this.attack = -1;
    this.active = this.candidate = null;
    this.done = false;
  }

  GuitarTracker.prototype.push = function (block) {
    if (this.done) return;
    for (var i = 0; i < block.length; i++) {
      this.sum += block[i];
      if (++this.count !== this.step) continue;
      var x = this.sum / this.step;
      this.sum = this.count = 0;
      // Reject DC and soften pick noise and high harmonics.
      this.dc += this.hpCoeff * (x - this.dc);
      if (this.percussion) {
        this.hitSample(x - this.dc);
        continue;
      }
      this.lp += this.lpCoeff * (x - this.dc - this.lp);
      this.lp2 += this.lpCoeff * (this.lp - this.lp2);
      this.buf[this.used++] = this.lp2;
      this.energy += this.lp2 * this.lp2;
      this.samples++;
      if (++this.ticks === this.hop) {
        this.tick(Math.sqrt(this.energy / this.hop));
        this.ticks = this.energy = 0;
      }
      if (this.used === this.buf.length) {
        for (var j = this.hop; j < this.used; j++) this.buf[j - this.hop] = this.buf[j];
        this.used -= this.hop;
      }
    }
  };

  // YIN cumulative mean normalized difference. A good match one period
  // later is a dip near zero. Interpolate for fractional-sample periods.
  GuitarTracker.prototype.pitch = function () {
    var b = this.buf, d = this.curve, running = 0;
    d[0] = 1;
    for (var lag = 1; lag <= this.maxLag + 1; lag++) {
      var diff = 0;
      for (var k = 0; k < this.width; k++) {
        var delta = b[k] - b[k + lag];
        diff += delta * delta;
      }
      this.raw[lag] = diff;
      running += diff;
      d[lag] = running ? diff * lag / running : 1;
    }
    var best = 0.24, period = 0, center = 0;
    for (var p = this.minLag; p <= this.maxLag; p++) {
      if (d[p] >= d[p - 1] || d[p] > d[p + 1]) continue;
      var slope = (d[p + 1] - d[p - 1]) * 0.5;
      var offset = -slope / (d[p - 1] + d[p + 1] - 2 * d[p]);
      var score = Math.max(0, d[p] + 0.5 * slope * offset);
      // Prefer the first dip unless a later one matches substantially
      // better, as with a weak fundamental under a strong second harmonic.
      if (score < best && (!period || score < best * 0.55 - 0.025 * (p / period - 1))) {
        best = score;
        center = p;
        period = p + offset;
      }
    }
    if (!period) return 0;
    // The running mean tilts the dip. Refine the selected period on the
    // unnormalized curve to avoid biasing high pitches sharp.
    var raw = this.raw;
    var curvature = raw[center - 1] + raw[center + 1] - 2 * raw[center];
    var numerator = 0.5 * (raw[center - 1] - raw[center + 1]);
    if (Math.abs(numerator) < curvature) period = center + numerator / curvature;
    return this.rate / period;
  };

  GuitarTracker.prototype.tick = function (rms) {
    var now = this.samples / this.rate, hop = this.hop / this.rate;
    var t = now - this.buf.length * 0.5 / this.rate;
    // Compare energy across two-hop intervals to avoid reacting to
    // amplitude ripple when the hop is shorter than a low E cycle.
    if (rms > Math.max(0.002, this.peak * 0.09) &&
        rms + this.prev > (this.before + this.earlier) * 1.4 &&
        rms > this.before * 1.4) this.attack = now - 2 * hop;
    this.earlier = this.before;
    this.before = this.prev;
    this.prev = rms;
    this.peak = Math.max(this.peak * 0.99, rms);
    var hz = this.used === this.buf.length && rms > 0.0012 ? this.pitch() : 0;
    var key = hz ? 69 + 12 * Math.log(hz / 440) / Math.LN2 : -1;
    if (this.melody) return this.sing(t, key, hz, rms);
    var midi = Math.round(key);
    var a = this.active, c = this.candidate;
    // Keep vibrato close to a semitone boundary from chattering.
    if (a && Math.abs(a.midi - key) <= 0.64) midi = a.midi;
    // Retain a fading note while suppressing new notes from its reverb.
    if (midi < 40 || midi > 88 || (rms < this.peak * 0.09 && (!a || midi !== a.midi))) {
      midi = null;
      hz = 0;
    }
    this.onFrame({midi: midi, hz: hz, rms: rms});
    if (midi === null) {
      this.candidate = null;
      if (a && t - a.last >= 0.055) this.close(a.last + hop);
      return;
    }
    // A fresh attack can rearticulate the same pitch without a rest.
    var repeat = a && this.attack - a.start >= 0.09 && t - this.attack >= 0.012 &&
      (t - this.attack < 0.09 || (c && c.midi === a.midi));
    if (a && midi === a.midi && !repeat) {
      this.candidate = null;
      a.last = t;
      return;
    }
    if (!c || c.midi !== midi) {
      var start = this.attack <= t + hop && this.attack >= t - 0.035 ? this.attack : t;
      c = this.candidate = {midi: midi, start: Math.max(0, start), count: 0};
    }
    // Brief octave errors are common while two notes overlap.
    if (++c.count < (a && Math.abs(a.midi - midi) >= 12 ? 6 : 4)) return;
    if (a) this.close(c.start);
    this.active = {midi: midi, start: c.start, last: t};
    this.candidate = null;
  };

  // Independent bass and treble envelopes let a clap cut through a
  // ringing kick drum. No pitch analysis is needed for this mode.
  GuitarTracker.prototype.hitSample = function (x) {
    this.bass += this.bassCoeff * (x - this.bass);
    this.bassEnergy += this.bass * this.bass;
    var high = x - this.bass;
    this.trebleEnergy += high * high;
    this.energy += x * x;
    this.samples++;
    if (++this.ticks < this.hop) return;
    var t = (this.samples - this.hop) / this.rate;
    var low = Math.sqrt(this.bassEnergy / this.hop);
    var treble = Math.sqrt(this.trebleEnergy / this.hop);
    var rms = Math.sqrt(this.energy / this.hop);
    this.ticks = this.bassEnergy = this.trebleEnergy = this.energy = 0;
    var rise = low > Math.max(0.0035, 2.2 * this.lowPeak) ||
      treble > Math.max(0.0035, 2.2 * this.highPeak);
    // Suppress flams from one clap, and avoid treating a steady noise
    // floor present when the microphone opens as the first beat.
    var hit = rise && t - this.lastHit >= 0.065 && (t >= 0.015 || rms > 0.04);
    this.lowPeak = Math.max(low, this.lowPeak * 0.83);
    this.highPeak = Math.max(treble, this.highPeak * 0.83);
    if (this.active && (hit || t - this.lastHit >= 0.1)) this.close(Math.min(t, this.lastHit + 0.1));
    if (hit) {
      this.lastHit = t;
      this.active = {midi: 60, start: t};
    }
    this.onFrame({midi: this.active ? 60 : null, hz: 0, rms: rms});
  };

  // Vowels swell in volume and often start with a scoop. Follow their
  // sustained pitch instead of counting each swell as another pluck.
  GuitarTracker.prototype.sing = function (t, key, hz, rms) {
    var a = this.active, history = this.voiced, hop = this.hop / this.rate;
    // A breath between two identical pitches still starts a new note.
    // Bridge unpitched consonants, but split a sustained energy gap.
    this.quietFrames = rms < Math.max(.0012, this.peak*.035) ? this.quietFrames+1 : 0;
    if (key < 35.5 || key >= 88.5 || rms < this.peak * 0.055) {
      this.onFrame({midi: null, hz: 0, rms: rms});
      history.length = 0;
      // Bridge brief consonants. A longer break ends at the last vowel.
      if (a && (t - a.last > 0.11 || this.quietFrames*hop >= .06)) this.close(a.last + hop);
      return;
    }
    if (!history.length) this.segmentStart = Math.max(0, t - hop);
    if (history.length === 11) history.shift();
    history.push(key);
    // A trimmed average suppresses vibrato and occasional pitch outliers.
    var sorted = history.slice().sort(function (x, y) { return x - y; });
    var trim = sorted.length >= 5 ? 1 : 0;
    var sum = 0;
    for (var i = trim; i < sorted.length - trim; i++) sum += sorted[i];
    var center = sum / (sorted.length - 2 * trim);
    var spread = sorted[sorted.length - trim - 1] - sorted[trim];
    var stable = sorted.length >= 7 && (spread < 0.35 || (sorted.length >= 10 && spread < 1.25));
    var midi = Math.round(center);
    if (stable && (!a || Math.abs(center - a.midi) > 0.72)) {
      var start = Math.max(this.segmentStart, t - (history.length - 1) * hop);
      if (a) {
        // When the pitches are connected, put the change near the first
        // frame that left the old pitch, not at the end of the filter.
        for (var j = 0; j < history.length && Math.abs(history[j] - a.midi) < 0.72; j++) start += hop;
        // A brief adjacent pitch during the attack is a scoop, not a
        // second note. Keep its original onset with the settled pitch.
        if (Math.abs(a.midi - midi) === 1 && start - a.start < 0.095) start = a.start;
        else this.close(start);
      }
      a = this.active = {midi: midi, start: start, last: t};
    }
    if (a) a.last = t;
    this.onFrame({midi: a ? a.midi : midi, hz: hz, rms: rms});
  };

  GuitarTracker.prototype.close = function (end) {
    var a = this.active;
    this.active = null;
    if (a && end - a.start >= 0.045) {
      this.onNote({midi: a.midi, start: a.start, duration: end - a.start});
    }
  };

  GuitarTracker.prototype.finish = function () {
    if (this.done) return;
    this.done = true;
    var a = this.active;
    if (a && this.percussion) this.close(a.start + 0.1);
    else if (a) this.close(Math.min(this.samples / this.rate, a.last + 0.025));
  };

  if (typeof module === 'object' && module.exports) module.exports = GuitarTracker;
  else root.GuitarTracker = GuitarTracker;
}(this));
