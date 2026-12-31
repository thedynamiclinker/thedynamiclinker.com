// Scale and rhythm suggestions for a single melodic line. No audio or browser APIs.
(function (root) {
  'use strict';
  var scales = {
    major:           {name:'Major',             steps:[0,2,4,5,7,9,11]},
    minor:           {name:'Natural minor',     steps:[0,2,3,5,7,8,10]},
    majorPentatonic: {name:'Major pentatonic',  steps:[0,2,4,7,9]},
    minorPentatonic: {name:'Minor pentatonic',  steps:[0,3,5,7,10]},
    blues:           {name:'Minor blues',       steps:[0,3,5,6,7,10]},
    harmonicMinor:   {name:'Harmonic minor',    steps:[0,2,3,5,7,8,11]},
    dorian:          {name:'Dorian',            steps:[0,2,3,5,7,9,10]},
    phrygian:        {name:'Phrygian',          steps:[0,1,3,5,7,8,10]},
    lydian:          {name:'Lydian',            steps:[0,2,4,6,7,9,11]},
    mixolydian:      {name:'Mixolydian',        steps:[0,2,4,5,7,9,10]},
    chromatic:       {name:'Chromatic',         steps:[0,1,2,3,4,5,6,7,8,9,10,11]}
  };
  var keys = Object.keys(scales);

  // Reward repeated and sustained pitches, tonic chords and landing on the tonic.
  // A few notes alone cannot distinguish relative keys, modes or pentatonics.
  function tonality(notes) {
    var weight = [0,0,0,0,0,0,0,0,0,0,0,0], total = 0, count = 0;
    var answer = {root:0, scale:'major'}, best = -Infinity;
    if (!notes.length) return answer;
    var first = notes[0].midi % 12, last = notes[notes.length-1].midi % 12;
    for (var i = 0; i < notes.length; i++) {
      var pc = notes[i].midi % 12, w = 1 + Math.min(1, notes[i].duration || 0);
      if (!weight[pc]) count++;
      weight[pc] += w;
      total += w;
    }
    for (var r = 0; r < 12; r++) {
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k], steps = scales[key].steps;
        if (key === 'chromatic') continue;
        var covered = 0, present = 0;
        for (var j = 0; j < steps.length; j++) {
          var mass = weight[(r + steps[j]) % 12];
          covered += mass;
          if (mass) present++;
        }
        var third = steps.indexOf(3) >= 0 ? 3 : 4;
        var chord = weight[r] + 0.45 * weight[(r+7)%12] + 0.35 * weight[(r+third)%12];
        var score = (chord - 3 * (total - covered)) / total;
        if (r === first) score += 0.16;
        if (r === last) score += 0.26;
        if (steps.length < 7) {
          if (present !== steps.length) continue;
          score += 0.07;
        } else if (key !== 'major' && key !== 'minor') {
          score -= 0.10;
        }
        if (score > best) {
          best = score;
          answer = {root:r, scale:key};
        }
      }
    }
    if (count >= 10 && best < 0) answer.scale = 'chromatic';
    return answer;
  }

  // Score both relative keys together. The opening chord and the bass
  // distinguish a tonic from a frequently repeated fifth. Allow a raised
  // seventh in minor without changing the signature or moving that note.
  function signature(notes,bass) {
    var unknown={fifths:0};
    if(notes.length<6)return unknown;
    var weights=[], first=[], total=0, distinct=0, i, best=-Infinity, result=unknown;
    for(i=0;i<12;i++)weights[i]=first[i]=0;
    function add(n,low,index){
      var pc=n.midi%12, mass=(low?1.6:1)*Math.min(1,n.duration/.16);
      if(!weights[pc])distinct++;
      weights[pc]+=mass;
      if(!low && index<6)first[pc]+=mass;
    }
    notes.forEach(function(n,j){add(n,false,j);});
    (bass||[]).forEach(function(n,j){add(n,true,j);});
    if(distinct<3)return unknown;
    for(i=0;i<12;i++)total+=(weights[i]=Math.pow(weights[i],.75));
    if(!total)return unknown;
    for(var f=-6;f<=6;f++) {
      for(var mode=0;mode<2;mode++) {
        var root=(84+7*f+(mode?9:0))%12, third=(root+(mode?3:4))%12, fifth=(root+7)%12;
        var degrees=mode?scales.minor.steps:scales.major.steps, outside=0;
        for(i=0;i<12;i++) {
          var delta=(12+i-root)%12;
          if(degrees.indexOf(delta)<0)outside+=weights[i]*(mode && delta===11 ? .45 : 1);
        }
        var triad=weights[root]+.64*weights[fifth]+.52*weights[third];
        var opens=first[root] && first[third] && first[fifth];
        var score=(triad*.42-outside*1.8)/total - Math.abs(f)*.022;
        if(opens)score+=.19;
        if(bass && bass.length && bass[0].midi%12===root)score+=.13;
        else if(notes[0].midi%12===root)score+=.055;
        if(notes[notes.length-1].midi%12===root)score+=.04;
        if(score>best){best=score;result={fifths:f,minor:!!mode};}
      }
    }
    return best>.025?result:unknown;
  }

  // Fit intervals spanning one, two and four attacks. Longer spans average out
  // small picking errors. Prefer simple subdivisions near a moderate pulse when
  // half-time and double-time are otherwise indistinguishable.
  function tempo(notes) {
    var spans = [], i, j;
    for (i = 1; i < notes.length; i++) {
      for (j = 1; j <= 4 && j <= i; j *= 2) {
        var dt = notes[i].start - notes[i-j].start;
        if (dt >= 0.06 && dt <= 3) spans.push({time:dt, attacks:j});
      }
    }
    var bpm = 120, best = Infinity;
    if (!spans.length) return bpm;
    for (var b = 40; b <= 220; b++) {
      var tick = 15 / b, loss = 0;
      for (i = 0; i < spans.length; i++) {
        var t = spans[i].time, n = Math.max(1, Math.round(t / tick));
        var error = (t - n * tick) / 0.055;
        loss += Math.min(1, error * error);
        if (spans[i].attacks === 1) {
          loss += n % 2 ? 0.28 : n % 4 ? 0.10 : 0;
          if (n > 4) loss += 0.40;
        }
      }
      loss = loss / spans.length + 0.20 * Math.abs(Math.log(b / 110));
      if (loss < best) { best = loss; bpm = b; }
    }
    return bpm;
  }

  function suggest(notes) {
    var result = tonality(notes);
    result.bpm = tempo(notes);
    return result;
  }

  function fix(notes, options) {
    var o = options || {}, key = keys.indexOf(o.scale) >= 0 ? o.scale : 'major';
    var tonic = ((Math.round(+o.root || 0) % 12) + 12) % 12;
    var low = Math.max(21, Math.ceil(+o.minMidi || 36));
    var high = Math.min(108, Math.floor(+o.maxMidi || 88));
    var allowed = [], i, j;
    for (i = low; i <= high; i++) {
      if (scales[key].steps.indexOf((i - tonic) % 12) >= 0) allowed.push(i);
    }
    // A preview must never modify the source take, even through nested metadata.
    var result = JSON.parse(JSON.stringify(notes));
    if (o.pitch && allowed.length) {
      for (i = 0; i < result.length; i++) {
        var note = result[i], p = allowed[0];
        // For an exact tie, keep the lower candidate.
        for (j = 1; j < allowed.length; j++) {
          if (Math.abs(allowed[j] - note.midi) < Math.abs(p - note.midi)) p = allowed[j];
        }
        if (note.midi !== p) {
          if(note.chord)note.chord=note.chord.map(function(m){return m+p-note.midi;});
          note.midi = p;
          delete note.s;
          delete note.f;
        }
      }
    }
    var grid = +o.grid;
    if (!result.length || (grid !== 8 && grid !== 12 && grid !== 16)) return result;
    var bpm = Math.max(24, Math.min(220, +o.bpm || 120));
    var tick = 240 / (bpm * grid), origin = Number.isFinite(o.origin)?o.origin:notes[0].start;
    // A pickup can put the start of the written bar before the recording.
    // Changing tempo must still keep both hands at nonnegative audio times.
    var first = Math.max(0,Math.ceil(-origin/tick-1e-8));
    var ticks = [Math.max(first,Math.round((notes[0].start-origin)/tick))];
    // Anchor each onset to the first attack to avoid accumulating rounding
    // errors. A pair that lands on one grid line needs two separate slots.
    for (i = 1; i < notes.length; i++) {
      ticks[i] = Math.max(ticks[i-1] + 1, Math.round((notes[i].start - origin) / tick));
    }
    for (i = 0; i < notes.length; i++) {
      var length = Math.max(1, Math.round(notes[i].duration / tick));
      if (i + 1 < notes.length) {
        var slots = ticks[i+1] - ticks[i];
        var rest = notes[i+1].start - notes[i].start - notes[i].duration;
        if (rest >= tick / 2 && slots > 1) slots--;
        length = Math.min(slots, length);
      }
      result[i].start = Math.max(0,origin + ticks[i] * tick);
      result[i].duration = length * tick;
    }
    return result;
  }

  var Music = {scales:scales, suggest:suggest, fix:fix, signature:signature};
  if (typeof module === 'object' && module.exports) module.exports = Music;
  else root.Music = Music;
}(this));
