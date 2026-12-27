// Pitch tracks for up to four melodic lines. Audio stems are never synthesized here.
(function (root) {
  'use strict';
  var N = 2048, PI = Math.PI, HOPS = 6;
  function midi(f) { return 69 + 12 * Math.log(f / 440) / Math.LN2; }
  function Duet(rate, onVoiceNote, onGuitarNote, onFrame) {
    initialize.call(this,rate);
    this.voice = new Line(onVoiceNote, true);
    this.guitar = new Line(onGuitarNote, false);
    this.onFrame = onFrame || function () {};
  }
  function initialize(rate) {
    if (!(rate >= 8000 && rate <= 384000)) throw new RangeError('Unsupported sample rate');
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
    this.floor = voice ? 35.5 : 39.5;
    this.attack = !voice;
    this.hold = voice ? 5 : 3;
    this.spread = voice ? 0.82 : 0.64;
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
    if (!p || p.key < this.floor) {
      this.pending = null;
      if (a && t - a.last > 0.11) this.end(a.last + 0.02);
      return {midi: null, hz: 0, rms: rms};
    }
    var key = Math.round(p.key);
    var same = a && Math.abs(a.key - p.key) <= this.spread;
    // A sustained vowel may swell. Only the plucked line restarts on
    // a fresh attack at the same frequency after a substantial decay.
    var repeat = same && this.attack && !p.overlap && t - a.start > 0.14 &&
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
      if (c.count >= this.hold) {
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
  // Hints contribute a soft pitch range, harmonic energy fraction, and
  // whether a decayed note can restart on a new attack at the same pitch.
  // There is no requirement for any particular instrument in any slot.
  var profiles={
    voice:[45,81,0.32,false], guitar:[40,81,0.51,true],
    bass:[36,58,0.30,true], piano:[36,88,0.28,true],
    violin:[55,88,0.56,false], cello:[36,71,0.48,false],
    flute:[60,88,0.07,false], brass:[40,82,0.69,false]
  };
  function Multi(rate,onNote,onFrame,options) {
    initialize.call(this,rate);
    options=options||{};
    this.limit=options.count>=2 && options.count<=4 ? Math.round(options.count) : 4;
    this.auto=!options.count;
    this.width=0;
    this.onFrame=onFrame || function(){};
    this.tracks=[];
    var hints=options.hints || [];
    for(var i=0;i<this.limit;i++) {
      var hint=Object.prototype.hasOwnProperty.call(profiles,hints[i])?profiles[hints[i]]:null;
      if(hint)this.width=i+1;
      this.tracks.push(makeTrack(onNote,i,hint,this.auto));
    }
  }
  Multi.prototype=Object.create(Duet.prototype);
  Multi.prototype.constructor=Multi;
  function makeTrack(emit,i,hint,auto) {
    var track=new Line(function(note){emit(i,note);},false);
    track.floor=35.5;
    track.hint=hint;
    track.spread=hint && hint[3]?0.65:0.82;
    track.attack=hint ? hint[3] : true;
    // Ask for more consecutive windows before adding a faint extra part.
    track.hold=auto && !hint && i>=2 ? 6 : hint && hint[3] ? 3 : 4;
    return track;
  }
  function explained(p,picks,peaks) {
    for(var i=0;i<picks.length;i++) {
      var prev=picks[i], h=harmonic(p.f,prev.f);
      if(!h || Math.abs(p.pan-prev.pan)>=0.85)continue;
      // A strong melody can coincide with a high partial of the bass.
      // First check that a second, closer pitch isn't also its source.
      if(h<4 || p.amp<=prev.amp*0.68)return true;
      for(var j=0;j<peaks.length;j++){
        var q=peaks[j], sub=harmonic(p.f,q.f);
        if(sub>=2 && sub<4 && q.amp>p.amp*0.7 && Math.abs(q.pan-p.pan)<0.85)return true;
      }
    }
    return false;
  }
  function color(p,peaks) {
    var partials=0;
    for(var j=0;j<peaks.length;j++) {
      var q=peaks[j], h=harmonic(q.f,p.f);
      if(h>=2 && h<=8 && Math.abs(q.pan-p.pan)<0.85)partials+=q.amp*q.amp;
    }
    p.color=partials/(partials+p.amp*p.amp);
    return p;
  }
  Multi.prototype.candidates=function(max,left,right) {
    var floor=Math.max(0.0017,max*0.04);
    var peaks=this.peaks(this.mag,floor,0), picks=[], i, j;
    // Recompute harmonic support on the residual peaks after each pick.
    // Also reject a weak subharmonic inferred only from a selected note.
    while(picks.length<this.limit){
      var remaining=[];
      for(i=0;i<peaks.length;i++)if(!explained(peaks[i],picks,peaks))remaining.push(peaks[i]);
      var p=best(remaining,null);
      if(!p)break;
      var weak=this.auto && picks.length>=2 ? 0.17 : 0.09;
      if(picks.length && p.score<picks[0].score*weak)break;
      picks.push(color(p,peaks));
    }
    // Two isolated channels can preserve unison and octave crossings.
    if(this.stereo && picks.length<=2){
      if(Math.min(left,right)>max*0.09)this.pan=1;
      if(this.pan) {
        var lp=this.peaks(this.sa,floor,1), rp=this.peaks(this.sb,floor,-1);
        var l=best(lp,null),r=best(rp,null);
        if(l && r && Math.min(l.amp,r.amp)>Math.max(l.amp,r.amp)*0.15) {
          picks=[color(l,lp),color(r,rp)];
        }
      }
    }
    // If a note becomes a harmonic of a new lower note, preserve it
    // only with continuing energy at both its first and second partial.
    for(i=0;!this.pan && i<this.tracks.length && picks.length<this.limit;i++){
      var a=this.tracks[i].note;
      if(!a || picks.some(function(q){return Math.abs(q.key-a.key)<0.85;}))continue;
      for(j=0;j<peaks.length;j++){
        var q=peaks[j];
        if(Math.abs(a.key-q.key)>0.7 || q.amp<max*0.23 || !explained(q,picks,peaks))continue;
        var supported=false;
        for(var k=j+1;k<peaks.length;k++){
          if(harmonic(peaks[k].f,q.f)===2 && peaks[k].amp>q.amp*0.16)supported=true;
        }
        if(supported){picks.push(color(q,peaks));break;}
      }
    }
    for(i=0;i<picks.length;i++){
      // A coincident partial can cause a brief level spike or notch.
      // Do not interpret it as a second attack on the sustained line.
      for(j=0;j<picks.length;j++)if(harmonic(picks[i].f,picks[j].f)>1 &&
          Math.abs(picks[i].pan-picks[j].pan)<0.85)picks[i].overlap=true;
    }
    return picks.sort(function(a,b){return b.key-a.key;});
  };
  // Evaluate the whole assignment jointly. At four parts this costs at
  // most 24 permutations and avoids assigning one peak to multiple lines.
  function assignment(picks,tracks,width) {
    var solution=[], order=[], costs=[], bestCost=Infinity;
    for(var i=0;i<picks.length;i++) {
      var p=picks[i], row=costs[i]=[];
      for(var j=0;j<width;j++){
        var track=tracks[j], hint=track.hint, prev=track.note, d=0;
        if(hint){
          d+=Math.max(0,hint[0]-p.key,p.key-hint[1])*0.72;
          d+=3.6*Math.abs(p.color-hint[2]);
        }
        if(prev){
          d+=Math.min(6,Math.abs(prev.key-p.key))*0.85;
          d+=Math.abs(track.pan-p.pan)*6+Math.abs(track.color-p.color)*1.4;
        }else{
          d+=3.7;
          if(track.pending && Math.abs(track.pending.key-p.key)<0.7)d-=0.45;
        }
        if(!hint)d+=Math.abs(i-j)*(width===picks.length?1:0.2);
        row[j]=d;
      }
    }
    function search(index,mask,sum){
      if(sum>=bestCost)return;
      if(index===picks.length){bestCost=sum;solution=order.slice();return;}
      for(var j=0;j<width;j++)if(!(mask&(1<<j))){
        order[index]=j;
        search(index+1,mask|(1<<j),sum+costs[index][j]);
      }
    }
    search(0,0,0);
    var assigned=[];
    for(i=0;i<solution.length;i++)assigned[solution[i]]=picks[i];
    return assigned;
  }
  Multi.prototype.analyze=function(){
    var energy=this.spectrum(this.a,this.sa);
    if(this.stereo)energy=(energy+this.spectrum(this.b,this.sb))*0.5;
    var rms=Math.sqrt(energy/this.size),t=(this.total-this.size*0.5)/this.rate;
    var max=0, left=0,right=0, i, frames=[], picks=[];
    for(i=0;i<N/2;i++) {
      var a=this.sa[i], b=this.sb[i];
      this.mag[i]=Math.max(a,b); max=Math.max(max,this.mag[i]);
      if(a>b*4)left=Math.max(left,a);
      if(b>a*4)right=Math.max(right,b);
    }
    if(max>=Math.max(0.0017,rms*0.28))picks=this.candidates(max,left,right);
    var assigned=assignment(picks,this.tracks,Math.max(this.width,picks.length));
    for(i=0;i<this.limit;i++){
      var line=this.tracks[i], p=assigned[i], prev=line.note;
      frames.push(line.update(t,p,rms));
      if(line.note && p && Math.abs(line.note.key-p.key)<0.85){
        var w=prev===line.note ? 0.25 : 1;
        line.pan=(line.pan||0)*(1-w)+p.pan*w;
        line.color=(line.color||0)*(1-w)+p.color*w;
        this.width=Math.max(this.width,i+1);
      }
    }
    this.onFrame(frames);
  };
  Multi.prototype.finish=function(){
    if(this.done)return;
    this.done=true;
    for(var i=0;i<this.limit;i++)this.tracks[i].end(this.total/this.rate);
  };
  Duet.Multi=Multi;
  if (typeof module === 'object' && module.exports) module.exports = Duet;
  else root.Duet = Duet;
}(this));
