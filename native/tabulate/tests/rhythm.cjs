'use strict';
const assert = require('node:assert/strict');
const Rhythm = require('../web/rhythm.js');
const Music = require('../web/music.js');
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-8, a+' ≠ '+b);
const note = (midi,start,duration) => ({midi,start,duration});
function pattern(pitches,n,gap,offset=0) {
  return Array.from({length:n},(_,i)=>note(pitches[i%pitches.length],offset+i*gap,gap*.87));
}

// The same figure at different pitches and speeds, with rubato, a missed
// attack and a deliberate chromatic neighbor. No pitches may be invented.
for(const bpm of [32,36,48,61,75,90,120]) {
  const gap=20/bpm, start=.21;
  const upper=pattern([48,52,55],36,gap,start);
  upper.forEach((n,i)=>{
    n.start += .085*gap*Math.sin(i*2);
    n.midi += bpm%11 + (i>=24?2:0);
  });
  upper[8].midi++;
  upper.splice(14,1);
  upper[15].sourceIndex=82;
  const lower=[0,12,24,30].map((i,k)=>({
    midi:32+k,chord:[44+k],start:start+i*gap+.07*gap,duration:gap*(i<24?10.9:5.7)
  }));
  const before=JSON.stringify({upper,lower});
  const out=Rhythm.arrange(upper,lower);
  assert.ok(out && out.triplets);
  assert.ok(Math.abs(out.bpm-bpm)<=1);
  near(out.origin,start);
  assert.deepEqual(out.upper.map(n=>n.midi),upper.map(n=>n.midi));
  out.upper.forEach((n,i)=>{
    assert.equal(n.sourceIndex,i===15?82:i);
    near(n.start,start+(i<14?i:i+1)*20/out.bpm);
    near(n.duration,20/out.bpm);
  });
  out.lower.forEach((n,i)=>{
    near(n.start,out.upper[[0,12,23,29][i]].start);
    near(n.duration,(i<2?4:2)*60/out.bpm);
    assert.deepEqual(n.chord,lower[i].chord);
  });
  out.lower[0].chord.push(55);
  assert.equal(JSON.stringify({upper,lower}),before);
}

// A partial measure and a long breath at a change of harmony. The first
// full bass note should still occupy a whole bar with twelve upper notes.
{
  const upper=pattern([65,69,60],32,.54,.21);
  for(const n of upper.slice(20)) {
    n.start+=.46;
    if(n.midi===60)n.midi++;
  }
  const lower=[8,20,26].map((i,k)=>note(36-k,upper[i].start-.032,k?3.13:6.82));
  const out=Rhythm.arrange(upper,lower);
  assert.ok(out && out.triplets);
  near((out.upper[0].start-out.origin)*out.bpm/20,4);
  near((out.lower[0].start-out.origin)*out.bpm/60,4);
  near(out.lower[1].start-out.lower[0].start,240/out.bpm);
  near(out.lower[1].start,out.upper[20].start);
}

// The lower pulse can carry the grouping on its own.
{
  const upper=pattern([45],18,.25);
  upper.forEach((n,i)=>n.midi+=i);
  assert.equal(Rhythm.arrange(upper),null);
  const repeated=Rhythm.arrange(upper,pattern([35,38],6,.75));
  assert.ok(repeated.triplets);
  assert.equal(repeated.bpm,80);
  const binary=Rhythm.arrange(upper,pattern([35,38],4,1));
  assert.equal(binary.triplets,false);
  assert.equal(binary.bpm,120);
}

// The hand moves up by a semitone each beat. No pitches repeat at lag
// three, but the intervals are consistent. A decayed bass still fills a bar.
{
  const upper=pattern([52,56,59],12,.3);
  upper.forEach((n,i)=>n.midi+=Math.floor(i/3));
  assert.ok(Rhythm.arrange(upper).triplets);
  const out=Rhythm.arrange(upper,[note(28,0,3.37)]);
  near(out.lower[0].duration,240/out.bpm);
}

// When the player pauses, a sustained low note can land a slot late.
// Both hands move together. The correction must not alter the source note.
{
  const upper=pattern([56,61,64],48,.4);
  upper.splice(33,3);
  for(const n of upper.slice(33))n.start+=.4;
  const lower=[0,12,24,37].map(i=>note(36,.4*i,4.94));
  const out=Rhythm.arrange(upper,lower);
  assert.ok(out && out.triplets);
  near(out.lower[3].start,out.upper[33].start);
  near(out.lower[3].start,720/out.bpm);
  near(out.lower[3].duration,240/out.bpm);
  near(lower[3].start,14.8);
}

// Straight ostinati, an ambiguous tremolo, random intervals and short
// examples must not become triplets solely because the attacks are even.
for(const gap of [.125,.25,.5]) {
  const upper=pattern([60,64,67,64],16,gap);
  const result=Rhythm.arrange(upper);
  assert.equal(result.triplets,false);
  assert.equal(result.bpm,120);
  result.upper.forEach((n,i)=>{near(n.start,i*gap);near(n.duration,gap);});
}
assert.equal(Rhythm.arrange([],[]),null);
assert.equal(Rhythm.arrange(pattern([60],15,.2)),null);
assert.equal(Rhythm.arrange(pattern([60,64,67],6,.3)),null);
const irregular=pattern([60,64,67],15,.2);
irregular.forEach((n,i)=>{n.start=Math.pow(i,2)*.035;});
assert.equal(Rhythm.arrange(irregular),null);

// Forced grids retain rests, independent simultaneous parts, source IDs,
// colliding attacks and note order. A second pass leaves the score intact.
for(const grid of [8,12,16]) {
  const config={grid,bpm:36,origin:.15};
  const unit=240/(config.bpm*grid);
  const notes=[0,.18,3.1,4.08].map((i,k)=>note(55+k,.15+i*unit,unit*.65));
  notes[2].sourceIndex=83;
  const bass=[note(36,.15+3*unit,4*unit)];
  const upper=Music.fix(notes,config), lower=Music.fix(bass,config);
  [0,1,3,4].forEach((s,i)=>near(upper[i].start,.15+unit*s));
  assert.equal(upper[2].sourceIndex,83);
  near(lower[0].start,upper[2].start);
  near(upper[1].duration,unit);
  assert.deepEqual(Music.fix(upper,config),upper);
  // A slower tempo after a pickup would otherwise move this attack to -0.1.
  const pickup=Music.fix([note(52,.001,.2)],{...config,origin:-.1});
  near(pickup[0].start,unit-.1);
}
console.log('Passed triplet/straight grouping, held bass, pickups, timing drift, manual grids and pitch preservation.');
