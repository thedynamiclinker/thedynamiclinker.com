// Standard tuning, high string first. Fingering is a suggestion: several
// different strings can make the same pitch. Minimize movement across a phrase.
(function (root) {
  'use strict';
  var tuning = [64,59,55,50,45,40], labels = ['e','B','G','D','A','E'];
  function name(midi) {
    return ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][midi%12] + (Math.floor(midi/12)-1);
  }
  function positions(midi) {
    var out = [];
    for (var s = 0; s < 6; s++) {
      var fret = midi - tuning[s];
      if (fret >= 0 && fret <= 24) out.push({s:s, f:fret});
    }
    return out;
  }
  function fit(notes) {
    var prev, next, n, i, j, best;
    // Notes below the guitar's low E stay at concert pitch in the score.
    // Never silently shift them by an octave in the guitar view.
    for (n=0; n<notes.length; n++) {
      if (notes[n].midi<40 || notes[n].midi>88) {
        var from=0;
        for (i=0;i<notes.length;i++) {
          if (notes[i].midi>=40 && notes[i].midi<=88) continue;
          if (i>from) fit(notes.slice(from,i));
          notes[i].s=-1; notes[i].f=notes[i].midi-36; from=i+1;
        }
        if (from<notes.length) fit(notes.slice(from));
        return notes;
      }
    }
    for (n = 0; n < notes.length; n++) {
      next = positions(notes[n].midi);
      best = null;
      for (i = 0; i < next.length; i++) {
        var p = next[i], cost = p.f * 0.23 + Math.max(0,p.f-5) * 0.17;
        p.total = cost;
        if (n && notes[n].start - notes[n-1].start - notes[n-1].duration < 0.8) {
          p.total = Infinity;
          for (j = 0; j < prev.length; j++) {
            var q = prev[j], frets = q.f && p.f ? Math.abs(q.f-p.f) : 0;
            var move = Math.abs(q.s-p.s)*0.44 + Math.max(0,frets-3)*0.85 + frets*0.08;
            if (q.total + cost + move < p.total) {
              p.total = q.total + cost + move;
              p.from = q;
            }
          }
        } else if (n) p.from = prevBest;
        if (!best || best.total > p.total) best = p;
      }
      prev = next;
      var prevBest = best;
    }
    for (n--; n >= 0; n--) {
      notes[n].s = best.s;
      notes[n].f = best.f;
      best = best.from;
    }
    return notes;
  }
  function text(notes) {
    var out = ['Tabulate · Standard tuning',''];
    for (var n=0;n<notes.length;n+=10) {
      for (var s=0;s<6;s++) {
        var line = labels[s]+'|';
        for (var i=n;i<notes.length && i<n+10;i++) {
          var a = notes[i];
          line += a.s===s ? '-'+a.f+(a.f<10?'-':'') : '---';
        }
        out.push(line+'|');
      }
      out.push('');
    }
    return out.join('\n');
  }
  // Carry the tab itself in a fragment. No microphone samples or account ID.
  function encode(notes) {
    var bytes = '';
    for (var i=0;i<notes.length;i++) {
      var a = notes[i], start = Math.round(a.start*100), dur = Math.round(a.duration*100);
      if (start>65535 || dur>65535) return '';
      // Values 0..149 are frets and 150..153 already mean C2..D♯2.
      // Give E1..B1 their own range so a bass note never decodes as a fret.
      var position=a.midi>88 ? 163+a.midi-89 : a.midi<28 ? 202+a.midi : a.s===-1 ? (a.midi<36?154+a.midi-28:150+a.f) : a.s * 25 + a.f;
      bytes += String.fromCharCode(position, start>>8, start&255, dur>>8, dur&255);
      // A reserved record after the attack adds a simultaneous chord tone.
      if(a.chord && a.chord.length)bytes+=String.fromCharCode(230,a.chord[0],0,0,0);
    }
    return btoa(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }
  function decode(str) {
    if (!/^[A-Za-z0-9_-]{1,20000}$/.test(str)) throw Error('Bad link');
    var bytes = atob(str.replace(/-/g,'+').replace(/_/g,'/') + '==='.slice((str.length+3)%4));
    if (bytes.length%5 !== 0) throw Error('Truncated tab');
    var out = [], last = 0;
    for (var i=0;i<bytes.length;i+=5) {
      var p = bytes.charCodeAt(i), s = Math.floor(p/25), f = p%25;
      var start = (bytes.charCodeAt(i+1)*256 + bytes.charCodeAt(i+2))/100;
      var duration = (bytes.charCodeAt(i+3)*256 + bytes.charCodeAt(i+4))/100;
      if(p===230){
        var prev=out[out.length-1], extra=bytes.charCodeAt(i+1);
        if(!prev || prev.chord || extra<21 || extra>108 || extra===prev.midi ||
          bytes.charCodeAt(i+2) || duration)throw Error('Invalid chord');
        prev.chord=[extra];continue;
      }
      if (p===162 || p>229 || start<last || start>600 || duration<=0 || duration>600) throw Error('Invalid note');
      if(p>=163){s=6;f=(p>=202?p-202:p-163+89)-36;}
      else if (p>=154) f=p-154-8;
      out.push({s:s===6?-1:s,f:f,midi:s===6?36+f:tuning[s]+f,start:start,duration:duration});
      last = start;
    }
    return out;
  }
  var Tab = {tuning:tuning,labels:labels,name:name,positions:positions,fit:fit,text:text,encode:encode,decode:decode};
  if (typeof module === 'object' && module.exports) module.exports = Tab;
  else root.Tab = Tab;
}(this));
