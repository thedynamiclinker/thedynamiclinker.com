// Deterministic signal checks. No microphone, network, files or user recordings.
'use strict';
const assert = require('node:assert/strict');
const Repair = require('../web/repair.js');
const context = {
  createBuffer(numberOfChannels,length,sampleRate) {
    const data=Array.from({length:numberOfChannels},()=>new Float32Array(length));
    return {numberOfChannels,length,sampleRate,getChannelData:i=>data[i]};
  }
};
const hz=midi=>440*2**((midi-69)/12);
const tau=2*Math.PI;
function signal(rate,length,fn,channels=1) {
  const buf=context.createBuffer(channels,Math.round(rate*length),rate);
  for (let c=0;c<channels;c++) {
    const samples=buf.getChannelData(c);
    for (let i=0;i<samples.length;i++) samples[i]=fn(i/rate,c);
  }
  return buf;
}
function region(buf,start,end,channel=0) {
  return buf.getChannelData(channel).subarray(Math.round(buf.sampleRate*start),Math.round(buf.sampleRate*end));
}
function rms(buf,start,end,channel=0) {
  const x=region(buf,start,end,channel);
  return Math.sqrt(x.reduce((s,n)=>s+n*n,0)/x.length);
}
function amplitude(buf,midi,start,end,channel=0) {
  const x=region(buf,start,end,channel),omega=tau*hz(midi)/buf.sampleRate;
  let re=0,im=0;
  for (let i=0;i<x.length;i++) { re+=x[i]*Math.cos(omega*i); im+=x[i]*Math.sin(omega*i); }
  return Math.hypot(re,im)*2/x.length;
}
const render=(buf,raw,edited,opts)=>Repair.render(context,buf,raw,edited,{noise:0,piano:true,...opts});
function note(midi,start,duration) {return {midi,start,duration};}

async function pitchTime(rate) {
  // The second channel has the opposite sign. Preserve stereo phase, a
  // simultaneous unedited key, and the source note's first overtone.
  const buf=signal(rate,2,(t,c)=>(c?-1:1)*(
    .12*Math.sin(tau*hz(65)*t)+(t<.2 || t>=1 ? 0 :
      .3*Math.cos(tau*220*t)+.06*Math.cos(tau*440*t))),2);
  const original=buf.getChannelData(0).slice();
  const a=note(57,.2,.8),b=note(65,0,2);
  const edited=[{...b,sourceIndex:1},{...a,midi:59,sourceIndex:0}];
  const progress=[];
  const out=await render(buf,[a,b],edited,{pitch:true,onProgress:p=>progress.push(p)});
  assert.equal(progress.at(-1),1);
  assert.ok(progress.every((p,i)=>p>=0 && p<=1 && (!i||p>=progress[i-1])));
  assert.equal(out.numberOfChannels,2);
  assert.equal(out.sampleRate,rate);
  assert.equal(out.length,buf.length);
  assert.ok(amplitude(out,57,.32,.85)<.022);
  assert.ok(amplitude(out,59,.32,.85)>.24);
  assert.ok(amplitude(out,71,.32,.85)>.043);
  assert.ok(amplitude(out,65,.32,.85)>.105);
  assert.ok(out.getChannelData(0).every((n,i)=>Math.abs(out.getChannelData(1)[i]+n)<.0001));
  const shifted=await render(buf,[a,b],[edited[0],{...edited[1],start:.8,duration:1}],
    {pitch:true,timing:true});
  assert.ok(amplitude(shifted,57,.3,.65)<.022);
  assert.ok(amplitude(shifted,59,.3,.65)<.022);
  assert.ok(amplitude(shifted,59,1.15,1.65)>.23);
  const removed=await render(buf,[a,b],[edited[0]],{pitch:true});
  assert.ok(amplitude(removed,57,.32,.85)<.022);
  assert.ok(amplitude(removed,65,.32,.85)>.105);
  assert.deepEqual(buf.getChannelData(0),original);
}

async function mergedPassage() {
  const raw=[{...note(57,.15,.55),sourcePart:'guitar'},{...note(60,.7,.55),sourcePart:'guitar'},
    {...note(67,.15,1.1),sourcePart:'voice'}];
  const input=signal(22050,1.5,t=>t<.15 || t>=1.25 ? 0 :
    .25*Math.sin(tau*hz(t<.7?57:60)*t)+.1*Math.sin(tau*hz(67)*t));
  const out=await render(input,raw,[{...note(59,.15,1.1),sourcePart:'guitar',sourceIndex:0,
    sourceStart:.15,sourceEnd:1.25},{...raw[2],sourceIndex:2}],{pitch:true});
  for (const [start,end] of [[.28,.58],[.82,1.13]]) {
    assert.ok(amplitude(out,59,start,end)>.20);
    assert.ok(amplitude(out,67,start,end)>.085);
  }
}

async function noise() {
  let seed=4;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296-.5;}
  const raw=[note(57,.1,1.8)];
  // Unscored simultaneous stationary note and a moving, noisy interferer.
  const buf=signal(44100,3,t=>.1*random()+.12*Math.sin(tau*(770*t+450*t*t))+
    (t>.1 && t<1.9 ? .26*Math.sin(tau*220*t)+.12*Math.sin(tau*hz(65)*t) : 0));
  const out=await render(buf,raw,raw,{noise:.85});
  assert.ok(amplitude(out,57,.3,1.7)>.225);
  assert.ok(amplitude(out,65,.3,1.7)>.095);
  assert.ok(rms(out,2.15,2.85)<.25*rms(buf,2.15,2.85));
  const short=[note(64,.11,.1),note(69,.25,.12)];
  const fast=signal(48000,.6,t=>short.reduce((sum,n)=>sum+
    (t>=n.start && t<n.start+n.duration ? .25*Math.sin(hz(n.midi)*tau*t):0),0));
  const run=await render(fast,short,short,{noise:.85});
  for (const n of short) {
    assert.ok(amplitude(run,n.midi,n.start,n.start+n.duration)>.18);
  }
  const hit=signal(16000,1.8,t=>.03*random()+(t>=.8&&t<.85 ? .8*random():0));
  const cleaned=await render(hit,[],[],{noise:.8,piano:false});
  assert.ok(rms(cleaned,.8,.85)>.6*rms(hit,.8,.85));
  assert.ok(rms(cleaned,.3,.7)<.75*rms(hit,.3,.7));
}

async function boundaries() {
  const buf=signal(16000,1.4,t=>Math.cos(tau*220*t));
  const untouched=await render(buf,[],[],{});
  assert.notEqual(untouched,buf);
  assert.deepEqual(untouched.getChannelData(0),buf.getChannelData(0));
  const out=await render(buf,[note(57,0,1.4)],[note(59,0,1.4)],
    {from:.25,to:1.05,pitch:true,noise:.8,gain:.5});
  assert.deepEqual(region(out,0,.25),region(buf,0,.25));
  assert.deepEqual(region(out,1.05,1.4),region(buf,1.05,1.4));
  assert.ok(amplitude(out,59,.42,.88)>.36);
  assert.ok(amplitude(out,59,.42,.88)<.52);
  await assert.rejects(render(buf,[],[],{noise:.9,cancelled:()=>true}),{name:'AbortError'});
}
(async()=>{
  await boundaries();
  await noise();
  await pitchTime(16000);
  await pitchTime(44100);
  await mergedPassage();
  console.log('Audio repair passed pitch, timing, stereo, note removal, merged phrases, noise, transient, selection and cancellation checks.');
})().catch(e=>{console.error(e);process.exitCode=1;});
