// Run without a microphone. Synthesize at the source rate and stream in
// irregular blocks so attacks, channel grouping and retained state all matter.
'use strict';
const assert = require('node:assert/strict');
const {Multi} = require('../web/duet.js');
const {mix} = require('./duet.cjs');

function synth(rate,voices,stereo){
  const seconds=voices[0].notes.length*.5+.20;
  const left=new Float32Array(Math.round(rate*seconds));
  const right=stereo?new Float32Array(left.length):null;
  voices.forEach(v=>{
    v.notes.forEach((key,bar)=>{
      if(key===null)return;
      const start=Math.round((.10+bar*.50)*rate);
      const f=440*2**((key-69)/12);
      const pan=stereo?(v.pan||0):0;
      for(let i=0;i<.475*rate;i++){
        const t=i/rate;
        const shape=Math.min(1,t/.015,(.475-t)/.03)*Math.exp(-(v.decay||0)*t);
        let sample=0;
        for(let h=1;h<=v.harmonics.length;h++)sample+=v.harmonics[h-1]*Math.sin(2*Math.PI*t*h*f);
        sample*=shape*(v.amp||.095);
        left[start+i]+=sample*(1-Math.max(pan,0));
        if(stereo)right[start+i]+=sample*(1+Math.min(pan,0));
      }
    });
  });
  return [left,right];
}

function track(rate,samples,options={}){
  let frames=0;
  const lines=[[],[],[],[]];
  const tracker=new Multi(rate,(i,note)=>{
    assert.ok(i>=0 && i<(options.count||4));
    assert.ok(note.start>=0 && note.duration>=.08 && note.midi>=36 && note.midi<=88);
    if(lines[i].length){
      const prev=lines[i].at(-1);
      assert.ok(prev.start+prev.duration<=note.start+.0001,'Notes in a part should not overlap');
    }
    lines[i].push(note);
  },frame=>{
    frames++;
    assert.equal(frame.length,options.count||4);
    assert.ok(frame.every(f=>Number.isFinite(f.hz)&&Number.isFinite(f.rms)));
  },options);
  let i=0,j;
  while(i<samples[0].length){
    j=i+991-(i%353);
    tracker.push(samples[0].subarray(i,j),samples[1]?.subarray(i,j));
    i=j;
  }
  tracker.finish();tracker.finish();
  assert.ok(frames>0);
  return lines.map(line=>line.map(n=>n.midi));
}
function expect(actual,expected){
  while(expected.length<4)expected.push([]);
  assert.deepEqual(actual,expected);
}
const airy=[1,.12,.045], rich=[1,.78,.6,.42,.27], warm=[1,.45,.30,.11], pure=[1];
const lines=[
  {notes:[77,76,74,76,77],harmonics:airy,pan:.67},
  {notes:[72,71,69,67,68],harmonics:rich,pan:-.45},
  {notes:[64,62,61,60,59],harmonics:warm,pan:.28},
  {notes:[42,41,40,44,45],harmonics:warm,pan:-.80}
];
module.exports={synth,lines};
if(require.main===module){
for(let n=2;n<=4;n++){
  const parts=lines.slice(0,n);
  for(const stereo of [false,true]){
    const rate=stereo?48000:44100;
    const input=synth(rate,parts,stereo);
    expect(track(rate,input),parts.map(p=>p.notes));
    expect(track(rate,input,{count:n}),parts.map(p=>p.notes));
  }
}

// No specific part names, including no voice, are required. A range hint
// can put the bass in the first slot, even with the other slot unspecified.
const bass={notes:[41,43,45],harmonics:warm,decay:3};
const high={notes:[74,76,78],harmonics:airy};
const pair=synth(16000,[high,bass],false);
expect(track(16000,pair),[high.notes,bass.notes]);
expect(track(16000,pair,{count:0,hints:['bass','auto']}),[bass.notes,high.notes]);

// Both instruments fit the same register. Only spectral information can
// favor this assignment over continuing by nearest pitch as they cross.
const brass={notes:[65,67,70,72],harmonics:rich};
const flute={notes:[71,69,66,64],harmonics:airy};
const crossing=synth(16000,[brass,flute],false);
expect(track(16000,crossing,{count:2,hints:['brass','flute']}),[brass.notes,flute.notes]);
expect(track(16000,crossing,{count:2,hints:['flute','brass']}),[flute.notes,brass.notes]);

// Plucked instruments support separate attacks at the same pitch. A
// sustained part may keep this as one note through a short amplitude dip.
const reattack=synth(16000,[{notes:[60,60],decay:4,harmonics:rich}],false);
expect(track(16000,reattack,{hints:['guitar']}),[[60,60]]);
expect(track(16000,reattack,{hints:['voice']}),[[60]]);

// Reject extra parts on a single harmonic source, on duplicated mono
// channels, and on noise. Allow an instrument to drop out and reenter.
const low={notes:[40,43,45,47,48],harmonics:rich};
const lead={notes:[69,71,null,73,75],harmonics:airy};
expect(track(16000,synth(16000,[low],false)),[low.notes]);
expect(track(16000,synth(16000,[low],true),{count:4}),[low.notes]);
expect(track(16000,synth(16000,[low,lead],false)),[[69,71,73,75],low.notes]);
const tone=synth(16000,[{notes:[72,74,75],harmonics:pure}],false);
expect(track(16000,tone),[[72,74,75]]);
let seed=144;
const hiss=Float32Array.from({length:44100},()=>((seed=seed*16807%2147483647)/2147483647-.5)*.2);
expect(track(44100,[hiss]),[]);
expect(track(44100,[new Float32Array(44100)]),[]);

// Exercise all seven legacy duet fixtures with the new Auto path. These
// include vibrato, unisons, repeated notes, strong panning and crossings.
function duet(rate,v,g,ratio,pan){
  const input=mix(rate,v,g,ratio,pan);
  expect(track(rate,input,{count:0,hints:[]}),[v,g]);
}
for(const ratio of [.5,1,2])
  duet(44100,[60,64,65,67,69],[40,43,45,47,48,50,52,55,53,52],ratio,0);
duet(48000,[64,62,60,59],[43,45,48,50,53,55,57,52],1,0);
duet(16000,[57,59,62,60],[40,47,63,65,67,69,57,53],1,.97);
duet(48000,[52,55,57,59],[40,43,55,65,45,60,52,64],1,1);
duet(44100,[60,63,67,65],[40,40,45,45,50,50,48,48],1,0);
console.log('Multi matched 2–4 synthetic parts in mono and stereo, hint-guided crossings, attacks, rests, single parts, silence, noise and 7 duet regressions.');
}
