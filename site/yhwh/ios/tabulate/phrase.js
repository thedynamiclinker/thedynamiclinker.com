// Offline monophonic transcription. Find attacks independently of pitch:
// consonants and scoops can precede the first reliable period by a long way.
(function (root) {
  'use strict';
  const Tracker = typeof module === 'object' && module.exports ? require('./pitch.js') : root.GuitarTracker;
  const tick = .005; // Envelope time base in seconds. The pitch tracker runs at ~10 ms.

  function max(a, start, end) {
    let value = 0;
    for (let i = Math.max(0, start); i < end && i < a.length; ++i) value = Math.max(value, a[i]);
    return value;
  }

  // A plosive can be brighter without being much louder. Compare the rise
  // in both full-band RMS and the first difference against the last 30 ms.
  function attacks(level, edge) {
    const peaks = [], floor = max(level, 0, level.length) * .012;
    for (let i = 1; i < level.length; i++) {
      // A short noisy consonant inside a held note is neither a rest nor
      // a fresh attack. Sustained broadband noise has a large derivative.
      const left = max(level, i - 4, i), right = max(level, i + 2, i + 7);
      let noisy = 0;
      for (let j = Math.max(0, i - 8); j <= i + 3; ++j) {
        if (edge[j] > level[j] && level[j] > .03 * Math.max(left, right)) ++noisy;
      }
      if (noisy >= 4 || (noisy >= 3 && edge[i] > level[i] * .8)) continue;

      // The singer may rearticulate one pitch with only a 10 ms dip.
      // Require a sustained preceding tone to reject low-frequency ripple.
      const dip = Math.max(level[i], level[i + 1] || 0);
      const prev = peaks[peaks.length - 1];
      if (i > 4 && (!prev || i - prev.i > 16) && right > 4 * floor &&
          dip < left * .42 && dip < right * .46 &&
          Math.min(level[i-1], level[i-2], level[i-3], level[i-4]) > dip * .98) {
        peaks.push({i, score: 1});
      }
      const before = Math.max(floor, max(level, i - 6, i));
      if (level[i] < before * .8) continue;
      const after = max(level, i, i + 4);
      if (after < 4 * floor) continue;
      const rise = after / before;
      const bright = max(edge, i, i + 2) / Math.max(floor * .05, max(edge, i - 6, i));
      if (!(rise > 1.9 || (bright > 2.5 && rise > 1.15))) continue;
      const score = rise * Math.pow(bright, .75);
      const last = peaks[peaks.length - 1];
      if (!last || i - last.i > 16) peaks.push({i, score});
      else if (score > 1.8 * last.score) peaks[peaks.length - 1] = {i, score};
    }
    return peaks.map(p => p.i);
  }

  // Separate two settled pitches even if there's no new attack. Reject
  // gradual slides, vibrato extrema, brief octave jumps and terminal bends.
  function changes(frames, from, to) {
    const cuts = [];
    for (let i = from + 8; i <= to - 8; ++i) {
      const t = (frames[i - 1].i + frames[i].i) >> 1;
      let a = 0, b = 0, aa = 0, bb = 0;
      // Leave out the four central frames. Their analysis windows can
      // straddle both notes and produce a false subharmonic.
      for (let j = 0; j < 6; ++j) {
        const l = frames[i - 3 - j].key, r = frames[i + 2 + j].key;
        a += l; b += r; aa += l * l; bb += r * r;
      }
      const jump = Math.abs(a - b) / 6;
      const scatter = Math.sqrt(Math.max(0, (aa + bb) / 6 - (a*a + b*b) / 36));
      if (jump < .78 || scatter > Math.min(.68, jump * .16)) continue;
      if (jump < 1.55 && (frames[i].i - frames[i-1].i > 5 ||
          Math.abs(frames[i - 2].key - frames[i + 1].key) < .58)) continue;
      if (t - frames[from].i < 13 || frames[to - 1].i - t < 13) continue;
      const last = cuts[cuts.length - 1], score = jump / (.1 + scatter);
      if (!last || t - last.t > 16) cuts.push({t, i, score});
      else if (last.score < score) cuts[cuts.length - 1] = {t, i, score};
    }
    return cuts;
  }

  function segment(level, edge, frames, duration) {
    const notes = [], boundaries = attacks(level, edge);
    boundaries.push(level.length);
    let first = 0, start = 0, loudest = 0;

    function emit(lo, hi, onset, end) {
      if (hi - lo < 4 || end - onset < 10) return;
      // A trimmed mean keeps the center of the held vowel, discarding
      // erratic periods at both edges without imposing a key or tempo.
      const keys = frames.slice(lo, hi).map(f => f.key).sort((a,b) => a - b);
      const trim = Math.floor(keys.length * .15);
      let key = 0;
      for (let i = trim; i < keys.length - trim; ++i) key += keys[i];
      key /= keys.length - 2 * trim;
      const midi = Math.round(key);
      if (keys.filter(k => Math.abs(k - key) < 1.2).length < keys.length * .55) return;
      let power = 0;
      for (let i = onset; i < end; ++i) power += level[i] * level[i];
      const rms = Math.sqrt(power / (end - onset));
      const length = Math.min(duration, end * tick) - onset * tick;
      if (!rms || length < .045) return;
      loudest = Math.max(rms, loudest);
      // Keep a little of the singer's tuning, with the rest centered on the sample.
      notes.push({start: onset * tick, duration: length, midi, level: rms,
        cents: Math.round((key - midi) * 35)});
    }

    function group(from, to, left, right) {
      if (to - from < 4) return;
      const anchor = frames[from].i;
      // Keep a consonant with the vowel it introduced. Don't reach across
      // silence or an unrelated transient to a distant attack.
      if (anchor - left > 40) left = Math.max(left, anchor - 4);
      right = Math.min(right, frames[to - 1].i + 5);
      for (const change of changes(frames, from, to)) {
        emit(from, change.i, left, change.t);
        from = change.i;
        left = change.t;
      }
      emit(from, to, left, right);
    }

    for (const end of boundaries) {
      let next = first;
      while (next < frames.length && frames[next].i < end - 2) {
        if (next > first && frames[next].i - frames[next - 1].i > 20) {
          group(first, next, start, end);
          start = frames[next].i - 4;
          first = next;
        }
        next++;
      }
      group(first, next, start, end);
      start = end;
      while (next < frames.length && frames[next].i < end + 3) next++;
      first = next;
    }
    for (const note of notes) note.level /= loudest;
    return notes;
  }

  async function track(audio, options = {}) {
    const {sampleRate: rate, length} = audio;
    const channels = Array.from({length: audio.numberOfChannels || 1}, (_,i) => audio.getChannelData(i));
    const count = Math.ceil(length / (rate * tick));
    const level = new Float32Array(count), edge = new Float32Array(count), frames = [];
    const block = new Float32Array(Math.ceil(rate * tick));
    const tracker = new Tracker(rate, () => {}, frame => {
      if (!frame.hz) return;
      const time = (tracker.samples - tracker.buf.length / 2) / tracker.rate;
      frames.push({i: Math.round(time / tick), key: 69 + 12 * Math.log2(frame.hz / 440)});
    }, 'melody');
    function check() {
      if (options.cancelled && options.cancelled()) {
        const error = new Error('Transcription cancelled');
        error.name = 'AbortError';
        throw error;
      }
    }
    check();
    let pos = 0, dc = 0, prev = 0, last = Date.now();
    const filter = 2 * Math.PI * 55 / rate;
    for (let i = 0; i < count; ++i) {
      const end = Math.min(length, Math.round((i + 1) * rate * tick));
      let power = 0, brightness = 0, n = 0;
      for (; pos < end; ++pos) {
        let raw = 0;
        for (let c = 0; c < channels.length; ++c) raw += channels[c][pos];
        raw /= channels.length;
        block[n++] = raw;
        dc += filter * (raw - dc);
        const x = raw - dc;
        power += x * x;
        brightness += (x - prev) * (x - prev);
        prev = x;
      }
      if (!n) break;
      level[i] = Math.sqrt(power / n);
      edge[i] = Math.sqrt(brightness / n);
      tracker.push(block.subarray(0, n));
      if (i % 32 === 0 && Date.now() - last >= 18) {
        if (options.onProgress) options.onProgress(i / count);
        await new Promise(resolve => setTimeout(resolve, 0));
        check();
        last = Date.now();
      }
    }
    tracker.finish();
    check();
    const notes = segment(level, edge, frames, length / rate);
    if (options.onProgress) options.onProgress(1);
    return notes;
  }

  if (typeof module === 'object' && module.exports) module.exports = {track};
  else root.Phrase = {track};
}(this));
