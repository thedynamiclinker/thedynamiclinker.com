// Track independent attacks above sustained bass in a keyboard recording.
(function(root) {
  'use strict';
  var FFT = typeof module === 'object' && module.exports ? require('./duet.js') : root.Duet;
  function PianoTracker(rate) {
    FFT.call(this, rate);
    // Keep the FFT workspace, downsampler and 20 ms hop shared with Duet.
    this.size = this.hop * 8;
    this.a = new Float32Array(this.size);
    this.b = new Float32Array(this.size);
    this.win = new Float32Array(this.size);
    for (var i = 0; i < this.size; i++) this.win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.size);
    this.frames = [];
  }
  PianoTracker.prototype = Object.create(FFT.prototype);
  PianoTracker.prototype.constructor = PianoTracker;
  PianoTracker.prototype.analyze = function () {
    var mag = this.sa;
    var power = this.spectrum(this.a, mag);
    if (this.stereo) {
      power = Math.max(power,this.spectrum(this.b, this.sb));
      for (var j = 0; j < mag.length; j++) mag[j] = Math.max(mag[j], this.sb[j]);
    }
    // Keep just one interpolated magnitude per MIDI key. Downweight peaks
    // between keys. The three unused slots below the piano hold the peak,
    // signal power and fraction of energy near tuned keys, respectively.
    var frame = new Float32Array(101), max = 0;
    for (var i = 2; i < mag.length - 1; i++) {
      var a = mag[i];
      if (a < 0.0002 || a <= mag[i-1] || a < mag[i+1]) continue;
      max = Math.max(max, a);
      var offset = (mag[i+1]-mag[i-1]) / (2*(2*a-mag[i-1]-mag[i+1]));
      var note = 69 + 12 * Math.log2((i+offset)*this.rate / (2*mag.length*440));
      var m = Math.round(note);
      if (m < 21 || m >= frame.length) continue;
      var weight = Math.max(0, 1 - 5 * (note-m)*(note-m));
      frame[m] = Math.max(frame[m], weight*a);
    }
    frame[0] = max;
    frame[1] = 2*power/this.size;
    for (i=21;i<frame.length;i++) frame[2] += frame[i]*frame[i]/(frame[1]+1e-12);
    this.frames.push(frame);
  };

  // Detect rises per key, including a fresh attack under the sustain pedal.
  // Compare seven frames on either side and merge competing rises within
  // 200 ms. Short transients and notes washed out by speech need more support.
  function attacks(frames) {
    var out = [], size = frames.length;
    for (var m = 21; m <= 88; m++) {
      var last = -1;
      for (var i = 0; i + 7 < size; i++) {
        var a = 0, b = 0, peak = 0, sustained = 0;
        for (var j = 1; j <= 7; j++) {
          var f = frames[i+j];
          a += f[m]; peak += f[0];
          if (i >= j) b += frames[i-j][m];
        }
        if (a < Math.max(0.0056,peak*0.075,b*1.24)) continue;
        for (j = 1; j <= 7; j++) if (frames[i+j][m] > a*0.044) sustained++;
        if (sustained < 6) continue;
        var score = (a - b*.95) / 7;
        if (last >= 0 && i-out[last].i < 10) {
          if (out[last].score >= score) continue;
        } else last = out.length;
        out[last] = {i:i,m:m,score:score,energy:a/7};
      }
    }
    out = out.filter(function(n){
      var tone = 0, total = 0, high = 0, stable = 0, tail = 0, peak=0;
      for (var j = Math.max(0,n.i-32); j <= Math.min(size-1,n.i+32); j++) {
        high=Math.max(high,frames[j][0]);
        if(j>n.i && j<=n.i+13){
          tone+=frames[j][2]; total+=Math.sqrt(frames[j][1]);
          peak=Math.max(peak,frames[j][0]);
          if(frames[j][n.m]>n.energy*0.20)stable++;
          if(j>n.i+7)tail+=frames[j][n.m];
        }
      }
      n.tone = tone/13;
      n.snr = n.score/(total/13);
      return n.score > high*0.044 && n.score > peak*0.075 &&
        stable >= 11 && tail > n.energy;
    });
    return out.sort(function(a,b){return a.i-b.i;});
  }
  function level(frames, start, end, key) {
    var sum = 0, count = 0;
    for (var i = Math.max(0, start); i < Math.min(frames.length, end); i++) {
      sum += frames[i][key];
      count++;
    }
    return count ? sum/count : 0;
  }
  function groups(frames, list) {
    var result = [];
    list.filter(function(n){
      if (n.tone<0.54 || n.score<0.002) return false;
      if (n.snr>=0.22) return true;
      if (n.snr<0.10 || n.m>81 || n.tone<0.7) return false;
      var partials = [12,19,24].filter(function(k){
        return n.m+k<=100 && level(frames,n.i+1,n.i+10,n.m+k)>
          Math.max(0.10*n.energy,level(frames,n.i-9,n.i,n.m+k)*1.7);
      });
      return partials.length>=2;
    }).forEach(function(n){
      var g = result[result.length-1];
      if (!g || n.i-g.i>6) {
        g = {i:n.i, hits:[], best:n};
        result.push(g);
      }
      g.hits.push(n);
      if (n.score>g.best.score) g.best = n;
    });
    return result;
  }

  // Below E2 a phone can lose most of the fundamental. Look for coincident
  // second, third and fourth partials. The third distinguishes the missing
  // fundamental from its octave. Require sustain beyond the initial strike.
  function bass(frames,g) {
    var i = g.best.i, peak = g.best.score;
    var best, max = 0;
    for (var m = 21; m <= 52; m++) {
      var base = level(frames,i+1,i+20,m), second = level(frames,i+1,i+20,m+12);
      var third = level(frames,i+1,i+20,m+19), fourth = level(frames,i+1,i+20,m+24);
      var prev = level(frames,i-13,i-2,m), prev2 = level(frames,i-13,i-2,m+12);
      var prev3 = level(frames,i-13,i-2,m+19);
      var direct = g.hits.some(function(h){return h.m===m;}) &&
        level(frames,i+1,i+8,m)>0.4*base && base>Math.max(peak*0.15,prev*1.75) &&
        level(frames,i+19,i+32,m)>0.19*base;
      var implied = m<=40 && second>Math.max(peak*0.055,prev2*1.6) &&
        third>Math.max(peak*0.13,prev3*1.6) && fourth>peak*0.12 &&
        level(frames,i+18,i+31,m+19)>0.24*third && level(frames,i+2,i+11,m+19)>=0.36*third;
      if (!direct && !implied) continue;
      var score = (direct?base+second*0.8:0) + (implied?second+third+Math.min(third,fourth)+
        2*level(frames,i+1,i+20,m+28)+2*level(frames,i+1,i+20,m+31):0);
      if (score<=max) continue;
      max = score;
      best = {m:m,octave:second>base*0.75 && second>prev2*1.7};
    }
    return best;
  }
  // A recording can begin with a handling noise masking the first attack.
  // Look back one pulse only if three distinct partials of a later key ring
  // through into the first clean frames. Silence never supplies a note.
  function opening(frames,upper,lower,step) {
    if (upper.length<7 || lower.length<1) return;
    var first = upper[0].start, gap = (upper[4].start-first)/4;
    if (gap<0.25 || first<gap || first>2*gap || lower[0].start<=first) return;
    var end = Math.round(first/step)-5, start = Math.max(0,Math.round((first-gap)/step)-4);
    var peak = level(frames,end-7,end,0), m, best, score = 0;
    if (peak<0.001 || level(frames,end-7,end,2)<0.45) return;
    for (var j=1;j<7;j++) {
      m = upper[j].midi;
      if (m===upper[0].midi || m>81) continue;
      var base = level(frames,end-7,end,m), second = level(frames,end-7,end,m+12);
      var third = level(frames,end-7,end,m+19);
      if (base<peak*0.26 || second<peak*0.12 || third<peak*0.07 ||
          level(frames,start-6,start+4,m+19)<third*0.6) continue;
      if (base+second+third>score) { best=m; score=base+second+third; }
    }
    if (!best) return;
    upper.unshift({midi:best,start:first-gap,duration:gap});
    for (m=33;m<=Math.min(52,best-6);m++) {
      if (level(frames,end-7,end,m)<peak*0.45 || level(frames,end,end+32,m)<peak*0.3) continue;
      var octave = level(frames,end-7,end,m+7)>peak*0.23 && level(frames,end-7,end,m+12)>peak*0.15;
      var note = {midi:octave?m-12:m,start:first-gap};
      if (octave) note.chord = [m];
      lower.unshift(note);
      break;
    }
  }
  function fundamental(frames,n,b) {
    var m = n.m-12, i = n.i;
    if (m<39 || (b && m<=b.m+12)) return n.m;
    var low = level(frames,i+2,i+16,m), high = level(frames,i+2,i+16,m+12);
    var third = level(frames,i+2,i+16,m+19);
    return low>Math.max(high*0.25,1.8*level(frames,i-11,i-2,m)) &&
      third>Math.max(high*0.07,1.8*level(frames,i-11,i-2,m+19)) ? m : n.m;
  }
  // Measure decay independently of the upper line. Use only partials that
  // were strong on this bass attack and tolerate brief interference from a
  // neighboring key. Stop at the next attack, a sustained dropout or silence.
  function sustain(frames,n,end,step) {
    var i = Math.max(0,Math.round(n.start/step)-4), gap=0, last=i+1;
    var keys = n.chord ? [n.midi,n.midi+12,n.midi+19] : [n.midi];
    var thresholds = keys.map(function(m){
      var a=level(frames,i+1,i+19,m);
      return a<0.0008 ? Infinity : Math.max(0.00045,a*0.035);
    });
    for (var j=i;j<frames.length && (j+4)*step<end;j++) {
      var f=frames[j];
      if (f[2]>0.42 && keys.some(function(m,k){
        return f[m]>thresholds[k] && f[m]>f[0]*0.032;
      })) {
        gap=0;
        last=j;
      } else if (++gap>18 && j>i+30) break;
    }
    return Math.min(end-n.start,Math.max(0.2,(last-i+6)*step));
  }
  // A harmonic series moving in lockstep is one line, even when it has a
  // strong octave. Require sustained bass under independent upper attacks.
  function independent(upper,lower) {
    if (upper.length<9 || !lower.length || upper.length<2*lower.length) return false;
    var held=0, distinct=0, j=0;
    lower.forEach(function(b){
      while (j<upper.length && upper[j].start<b.start+0.13) j++;
      var count=0;
      while (j<upper.length && upper[j].start<b.start+b.duration-0.05) {
        var d=upper[j++].midi-b.midi;
        if (d>=6 && d!==12 && d!==19 && d!==24 && d!==28 && d!==31) count++;
      }
      if (count) held++;
      distinct+=count;
    });
    return held>=2 && distinct>=3;
  }
  function parts(frames, all, step, length) {
    var list = groups(frames,all);
    var upper = [], lower = [], overlap = 0;
    list.forEach(function(g){ g.b = bass(frames,g); });
    list.forEach(function(g,k){
      if (list[k+1] && list[k+1].best.i-g.best.i<38 && g.best.score<0.24*list[k+1].best.score &&
        list[k+1].hits.some(function(h){return h.m===g.best.m;})) return;
      // Only accept an attack coincident with a bass harmonic when that
      // same pitch is also struck independently nearby.
      var b = g.b;
      var choices = g.hits.filter(function(n){
        if (!b) return true;
        var d = n.m-b.m;
        if (d<6 || d===12) return false;
        if (d!==19 && d!==24 && d!==28 && d!==31) return true;
        return list.slice(Math.max(0,k-7),k+8).some(function(other){
          return other!==g && other.best.m===n.m && (!other.b || !other.b.octave);
        });
      }).sort(function(a,b){return b.score-a.score;});
      var high = choices[0];
      if (b && (high || b.octave)) {
        var last = lower[lower.length-1], start = (g.best.i+4)*step;
        if (!last || (!last.chord || last.chord[0]!==b.m) && (last.midi!==b.m || start-last.start>=1.4)) {
          var note = {midi:b.m,start:start};
          if (b.octave) note.chord = [b.m+12];
          lower.push(note);
        }
        if (high) overlap++;
      }
      if (!high && b && !b.octave) high=g.best;
      if (!high) return;
      // A piano string's second harmonic may be louder than its fundamental.
      for (var j=0;j<choices.length;j++) {
        if(choices[j].m===high.m-12 && choices[j].score>0.28*high.score) high=choices[j];
      }
      var pitch = fundamental(frames,high,b);
      var t = (Math.min(high.i,g.best.i)+4)*step, prev = upper[upper.length-1];
      if (prev && prev.midi===pitch && t-prev.start<0.23) return;
      var gap = 0, i;
      for (i=high.i+1; i<frames.length && i<high.i+300; i++) {
        if (frames[i][high.m] >= 0.08*high.energy) gap=0;
        else if (++gap>7) break;
      }
      upper.push({midi:pitch,start:t,duration:(i-gap-high.i)*step});
    });
    opening(frames,upper,lower,step);
    upper.forEach(function(n,i){
      n.duration=Math.min(n.duration,(upper[i+1]?upper[i+1].start:length)-n.start);
    });
    lower.forEach(function(n,i){
      n.duration=sustain(frames,n,lower[i+1]?lower[i+1].start:length,step);
    });
    return {upper:upper,lower:lower,confident:overlap>=2 && independent(upper,lower)};
  }
  // Bound live work to the last 30 seconds, with a local time origin. Keep
  // every frame so Stop can still infer a single pulse for the whole take.
  PianoTracker.prototype.preview = function() {
    var recent=this.frames.slice(-1500), step=this.hop/this.rate;
    return parts(recent,attacks(recent),step,this.total/this.rate-(this.frames.length-recent.length)*step);
  };
  PianoTracker.prototype.finish = function() {
    return parts(this.frames,attacks(this.frames),this.hop/this.rate,this.total/this.rate);
  };
  if (typeof module === 'object' && module.exports) module.exports = PianoTracker;
  else root.PianoTracker = PianoTracker;
}(this));
