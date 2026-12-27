// Two melodic lines from one recording. Tracks pitch, not audio stems.
(function (root) {
  'use strict';
  var N = 2048, PI = Math.PI, HOPS = 6;
  function midi(f) { return 69 + 12 * Math.log(f / 440) / Math.LN2; }
  function Duet(rate, onVoiceNote, onGuitarNote, onFrame) {
    if (!(rate >= 8000 && rate <= 384000)) throw new RangeError('Unsupported sample rate');
    this.voice = new Line(onVoiceNote, true);
    this.guitar = new Line(onGuitarNote, false);
    this.onFrame = onFrame || function () {};
    this.step = Math.max(1, Math.round(rate / 8000));
    this.rate = rate / this.step;
    this.hop = Math.round(0.02 * this.rate);
    this.size = this.hop * HOPS;
    this.count = this.total = this.used = this.left = this.right = this.pan = 0;
    this.stereo = this.done = false;
    this.a = new Float32Array(this.size);
    this.b = new Float32Array(this.size);
    this.sa = new Float32Array(N / 2);
    this.sb = new Float32Array(N / 2);
    this.mag = new Float32Array(N / 2);
    this.re = new Float32Array(N);
    this.im = new Float32Array(N);
    this.rev = new Uint16Array(N);
    this.cos = new Float32Array(N / 2);
    this.sin = new Float32Array(N / 2);
    this.win = new Float32Array(this.size);
    for (var i = 0; i < N; i++) {
      this.rev[i] = (this.rev[i >> 1] >> 1) | ((i & 1) * (N >> 1));
      if (i < N / 2) {
        this.cos[i] = Math.cos(2 * PI * i / N);
        this.sin[i] = Math.sin(-2 * PI * i / N);
      }
      if (i < this.size) this.win[i] = 0.5 - 0.5 * Math.cos(2 * PI * i / this.size);
    }
  }
  Duet.prototype.push = function (left, right) {
    if (this.done) return;
    if (right && right.length !== left.length) throw new Error('Unequal channel lengths');
    if (right) this.stereo = true;
    for (var i = 0; i < left.length; i++) {
      this.left += left[i];
      this.right += right ? right[i] : left[i];
      if (++this.count < this.step) continue;
      this.a[this.used] = this.left / this.step;
      this.b[this.used] = this.right / this.step;
      this.left = this.right = this.count = 0;
      this.total++;
      if (++this.used === this.size) {
        this.analyze();
        for (var j = this.hop; j < this.size; j++) {
          this.a[j - this.hop] = this.a[j];
          this.b[j - this.hop] = this.b[j];
        }
        this.used -= this.hop;
      }
    }
  };
  // Zero-padded Hann analysis, using the same FFT workspace for each channel.
  Duet.prototype.spectrum = function (audio, out) {
    var re = this.re, im = this.im, i, j, k, energy = 0;
    for (i = 0; i < N; i++) {
      re[this.rev[i]] = i < this.size ? audio[i] * this.win[i] : 0;
      im[i] = 0;
      if (i < this.size) energy += audio[i] * audio[i];
    }
    for (var half = 1; half < N; half *= 2) {
      var step = N / (half * 2);
      for (i = 0; i < N; i += 2 * half) {
        for (j = i, k = 0; j < i + half; j++, k += step) {
          var z = j + half;
          var x = re[z] * this.cos[k] - im[z] * this.sin[k];
          var y = re[z] * this.sin[k] + im[z] * this.cos[k];
          re[z] = re[j] - x;
          im[z] = im[j] - y;
          re[j] += x;
          im[j] += y;
        }
      }
    }
    for (i = 0; i < N / 2; i++) out[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]) * 4 / this.size;
    return energy;
  };
  // Select a fundamental by its harmonic support, then rescore peaks
  // after discounting the partials already explained by the first line.
  function harmonic(f, base) {
    var h = Math.round(f / base);
    return h >= 1 && Math.abs(f - h * base) < Math.max(9, f * 0.019) ? h : 0;
  }
  function best(peaks, first) {
    var winner = null, score = 0;
    for (var i = 0; i < peaks.length; i++) {
      var p = peaks[i];
      if (p.key < 35.5 || p.key > 88.5) continue;
      if (first && harmonic(p.f, first.f) && Math.abs(p.pan - first.pan) < 0.85) continue;
      var s = p.amp;
      for (var j = i + 1; j < peaks.length; j++) {
        var q = peaks[j], h = harmonic(q.f, p.f);
        if (h < 2 || h > 8 || Math.abs(q.pan - p.pan) > 0.85) continue;
        if (first && harmonic(q.f, first.f) && Math.abs(q.pan - first.pan) < 0.85) continue;
        s += Math.min(p.amp * 2, q.amp) / Math.sqrt(h);
      }
      if (s > score) { score = s; winner = p; }
    }
    if (first && score < first.score * 0.09) return null;
    if (winner) winner.score = score;
    return winner;
  }
  Duet.prototype.analyze = function () {
    var energy = this.spectrum(this.a, this.sa);
    if (this.stereo) energy = (energy + this.spectrum(this.b, this.sb)) * 0.5;
    var rms = Math.sqrt(energy / this.size);
    var t = (this.total - this.size * 0.5) / this.rate;
    var peaks, mag = this.mag, max = 0, i;
    var a = this.sa, b = this.sb, left = 0, right = 0;
    for (i = 0; i < N / 2; i++) {
      mag[i] = this.stereo ? Math.max(this.sa[i], this.sb[i]) : this.sa[i];
      if (mag[i] > max) max = mag[i];
      if (a[i] > b[i] * 4) left = Math.max(left, a[i]);
      if (b[i] > a[i] * 4) right = Math.max(right, b[i]);
    }
    if (max < Math.max(0.0017, rms * 0.28)) {
      this.onFrame(this.voice.update(t, null, rms), this.guitar.update(t, null, rms));
      return;
    }
    // Strongly panned lines can be followed independently even when
    // their pitches cross or coincide after the first distinct pair.
    var split = this.stereo && (this.pan || Math.min(left, right) > max * 0.09);
    var voice = null, guitar = null, first, second;
    if (split) {
      var l = best(this.peaks(a, Math.max(0.0017, left * 0.034), 1), null);
      var r = best(this.peaks(b, Math.max(0.0017, right * 0.034), -1), null);
      if (!this.pan && l && r && t >= 0.12 && Math.abs(l.key - r.key) > 0.7) this.pan = l.f > r.f ? 1 : -1;
      if (this.pan) {
        voice = this.pan > 0 ? l : r;
        guitar = this.pan > 0 ? r : l;
        if (voice && guitar && Math.abs(voice.key - guitar.key) < 0.5 &&
            Math.min(voice.amp, guitar.amp) < Math.max(voice.amp, guitar.amp) * 0.15) {
          if (voice.amp < guitar.amp) voice = null;
          else guitar = null;
        }
        this.onFrame(this.voice.update(t, voice, rms), this.guitar.update(t, guitar, rms));
        return;
      }
    }
    peaks = this.peaks(mag, Math.max(0.0017, max * 0.034), 0);
    first = best(peaks, null);
    second = first && best(peaks, first);
    // During unison or an octave the two sets of harmonics overlap.
    // Preserve a known upper melody if its first two partials remain.
    if (first && this.voice.note && this.voice.note.key - first.key > 10 &&
        (!second || Math.abs(second.key - this.voice.note.key) > 3)) {
      for (i = 0; i < peaks.length; i++) {
        var q = peaks[i];
        if (Math.abs(q.key - this.voice.note.key) > 0.7 || q.amp < max * 0.23) continue;
        for (var j = i + 1; j < peaks.length; j++) {
          if (harmonic(peaks[j].f, q.f) === 2 && peaks[j].amp > q.amp * 0.16) second = q;
        }
      }
    }
    if (second) {
      var high = first.f > second.f ? first : second;
      var low = first === high ? second : first;
      var swap = this.voice.note && this.guitar.note && this.voice.cost(low) < 0.7 &&
        this.voice.cost(low) + this.guitar.cost(high) + 2 < this.voice.cost(high) + this.guitar.cost(low);
      voice = swap ? low : high;
      guitar = swap ? high : low;
    } else if (first) {
      var v = this.voice.cost(first), g = this.guitar.cost(first);
      var isVoice = Math.min(v, g) > 3 || v === g ? first.key >= 57 : v < g;
      if (isVoice || first.key < 39.5) voice = first;
      else guitar = first;
    }
    this.onFrame(this.voice.update(t, voice, rms), this.guitar.update(t, guitar, rms));
  };
  Duet.prototype.peaks = function (mag, floor, side) {
    var peaks = [], i;
    for (i = Math.floor(60 * N / this.rate); i < N / 2 - 1; i++) {
      if (mag[i] < floor || mag[i] <= mag[i - 1] || mag[i] < mag[i + 1]) continue;
      var offset = 0.5 * (mag[i - 1] - mag[i + 1]) / (mag[i - 1] + mag[i + 1] - 2 * mag[i]);
      var hz = (i + offset) * this.rate / N;
      var pan = side || (this.stereo ? (this.sa[i] - this.sb[i]) / (this.sa[i] + this.sb[i]) : 0);
      peaks.push({f: hz, key: midi(hz), amp: mag[i], pan: pan});
    }
    return peaks;
  };
  function Line(emit, voice) {
    this.emit = emit;
    this.voice = voice;
    this.note = this.pending = null;
  }
  Line.prototype.cost = function (peak) {
    var prev = this.note;
    return prev ? Math.min(6, Math.abs(prev.key - peak.key)) : 4;
  };
  Line.prototype.end = function (t) {
    var n = this.note;
    if (n && t - n.start >= 0.08) this.emit({midi: n.key, start: n.start, duration: t - n.start});
    this.note = null;
  };
  Line.prototype.update = function (t, p, rms) {
    var a = this.note, c = this.pending;
    if (!p || (!this.voice && p.key < 39.5)) {
      this.pending = null;
      if (a && t - a.last > 0.11) this.end(a.last + 0.02);
      return {midi: null, hz: 0, rms: rms};
    }
    var key = Math.round(p.key);
    var same = a && Math.abs(a.key - p.key) <= (this.voice ? 0.82 : 0.64);
    // A sustained vowel may swell. Only the plucked line restarts on
    // a fresh attack at the same frequency after a substantial decay.
    var repeat = same && !this.voice && t - a.start > 0.14 &&
      p.amp > a.amp * 2.1 && p.amp > a.peak * 0.48;
    if (same && !repeat) {
      a.amp = Math.min(a.amp, 0.4 * a.amp + 0.6 * p.amp);
      a.peak = Math.max(a.peak, p.amp);
      a.last = t;
      this.pending = null;
    } else {
      if (!c || Math.abs(c.key - p.key) > 0.84) {
        c = this.pending = {start: t, count: 0, key: p.key};
      }
      c.key += (p.key - c.key) / ++c.count;
      if (c.count >= (this.voice ? 5 : 3)) {
        if (a) this.end(c.start);
        this.note = {start: c.start, last: t, key: Math.round(c.key), amp: p.amp, peak: p.amp};
        this.pending = null;
      }
    }
    return {midi: this.note ? this.note.key : key, hz: p.f, rms: rms};
  };
  Duet.prototype.finish = function () {
    if (this.done) return;
    this.done = true;
    this.voice.end(this.total / this.rate);
    this.guitar.end(this.total / this.rate);
  };
  if (typeof module === 'object' && module.exports) module.exports = Duet;
  else root.Duet = Duet;
}(this));
