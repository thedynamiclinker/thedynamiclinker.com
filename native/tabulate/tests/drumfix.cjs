// node tests/drumfix.cjs. Reproduce a short take of twelve table taps,
// including actual percussion onset detection and unequal striking force.
'use strict';
const assert=require('node:assert/strict');
const GuitarTracker=require('../web/pitch.js');
const DrumFix=require('../web/drumfix.js');
const ac={
  createBuffer(numberOfChannels,length,sampleRate){
    const channels=Array.from({length:numberOfChannels},()=>new Float32Array(length));
    return {sampleRate,length,numberOfChannels,duration:length/sampleRate,getChannelData:c=>channels[c]};
  }
};
const tau=2*Math.PI;
const times=Array.from({length:12},(_,i)=>.08+i*.477+(i%3)*.007);
function taps(rate,stereo){
  const buffer=ac.createBuffer(stereo?2:1,Math.round(5.88*rate),rate);
  for(let c=0;c<buffer.numberOfChannels;c++){
    const x=buffer.getChannelData(c);
    for(let i=0;i<x.length;i++)x[i]=.001*Math.sin(tau*97*i/rate);
    times.forEach((at,i)=>{
      const start=Math.round(at*rate),force=(i%2?.12:.53)*(c?.5:1);
      for(let j=0;j<rate*.2;j++){
        const t=j/rate;
        x[start+j]+=force*(.8*Math.sin(tau*147*t)*Math.exp(-37*t)+.24*Math.sin(tau*386*t)*Math.exp(-72*t));
      }
    });
  }
  return buffer;
}
function detect(buffer){
  const hits=[],tracker=new GuitarTracker(buffer.sampleRate,n=>hits.push(Object.freeze(n)),null,'percussion');
  const x=buffer.getChannelData(0);
  for(let i=0;i<x.length;i+=749)tracker.push(x.subarray(i,i+749));
  tracker.finish();
  assert.equal(hits.length,times.length);
  hits.forEach((n,i)=>assert.ok(Math.abs(n.start-times[i])<.007));
  return Object.freeze(hits);
}
function section(buf,a,b,c=0){
  return buf.getChannelData(c).subarray(Math.round(a*buf.sampleRate),Math.round(b*buf.sampleRate));
}
function rms(buf,a,b,c){
  const x=section(buf,a,b,c);
  return Math.sqrt(x.reduce((n,v)=>n+v*v,0)/x.length);
}
function peak(buf){
  let largest=0;
  for(let c=0;c<buf.numberOfChannels;c++)
    for(const v of buf.getChannelData(c))largest=Math.max(largest,Math.abs(v));
  return largest;
}
function amplitude(buf,key,a,b){
  const x=section(buf,a,b),w=tau*440*2**((key-69)/12)/buf.sampleRate;
  let re=0,im=0;
  for(let i=0;i<x.length;i++){
    re+=x[i]*Math.cos(w*i);im+=x[i]*Math.sin(w*i);
  }
  return Math.hypot(re,im)*2/x.length;
}
// Independent periodogram of the strike. Compare the fraction of energy
// above 3 kHz rather than merely checking that some samples changed.
function treble(buf,start){
  const n=1024,x=buf.getChannelData(0),off=Math.round(start*buf.sampleRate);
  let high=0,all=0;
  for(let k=1;k<=n/2;k++){
    let re=0,im=0;
    const w=tau*k/n;
    for(let i=0;i<n;i++){
      const sample=x[off+i]*Math.sin(Math.PI*i/n)**2;
      re+=sample*Math.cos(w*i);im+=sample*Math.sin(w*i);
    }
    const energy=re*re+im*im;
    all+=energy;
    if(k*buf.sampleRate/n>3000)high+=energy;
  }
  return high/all;
}
async function run(){
  const input=taps(44100,true),hits=detect(input),snapshot=input.getChannelData(0).slice();
  const process=options=>DrumFix.render(ac,input,hits,options);
  const progress=[];
  const hats=await process({drum:'hat',onProgress:f=>progress.push(f)});
  assert.equal(hats.duration,5.88);
  assert.equal(hats.numberOfChannels,2);assert.equal(hats.sampleRate,44100);
  assert.equal(progress[0],0);assert.equal(progress.at(-1),1);
  assert.ok(progress.every((f,i)=>f<=1 && (!i||f>=progress[i-1])));
  assert.notEqual(hats,input);
  const when=hits[0].start;
  const originalHigh=treble(input,when),hatHigh=treble(hats,when);
  assert.ok(originalHigh<.01 && hatHigh>.80,'The knocks should become bright, metallic hats');
  let strong=0,soft=0;
  hits.forEach(({start},i)=>{
    assert.equal(rms(hats,start-.025,start),0,'no early hit');
    const body=rms(hats,start,start+.027);
    assert.ok(body>.01,'missing hat at '+start);
    assert.ok(rms(hats,start,start+.003)>.01,'onset drift');
    assert.ok(rms(hats,start+.145,start+.21)<body*.04,'hat should decay quickly');
    assert.equal(rms(hats,start+.22,start+.30),0,'knock must not leak into gaps');
    if(i%2)soft+=body;else strong+=body;
  });
  assert.ok(strong>soft*1.35,'preserve human accents');
  assert.ok(Math.abs(rms(hats,.08,.20,1)/rms(hats,.08,.20)-.5)<.02,'stereo position');
  assert.deepEqual((await process({drum:'hat'})).getChannelData(0),hats.getChannelData(0));
  assert.notDeepEqual(section(hats,when,when+.025),section(hats,hits[2].start,hits[2].start+.025));

  const partial=await process({drum:'hat',from:1,to:3.5,mix:.6,gain:1.3});
  const dry=await process({drum:'snare',mix:0});
  for(let c=0;c<2;c++){
    assert.deepEqual(section(partial,0,1,c),section(input,0,1,c));
    assert.deepEqual(section(partial,3.5,5.88,c),section(input,3.5,5.88,c));
    assert.notDeepEqual(section(partial,1,3.5,c),section(input,1,3.5,c));
    assert.deepEqual(dry.getChannelData(c),input.getChannelData(c));
  }
  const half=await process({drum:'hat',mix:.5});
  for(let i=0;i<half.length;i+=61)
    assert.ok(Math.abs((hats.getChannelData(0)[i]+snapshot[i])*.5-half.getChannelData(0)[i])<1e-6);
  const seen=[section(hats,when,when+.04)];
  for(const drum of ['openHat','kick','snare','ride','tom','clap','brush','rim']){
    const out=await process({drum,gain:2});
    const slice=section(out,when,when+.04);
    assert.ok(peak(out)>.4 && peak(out)<.98,drum+' headroom');
    for(const prior of seen)assert.notDeepEqual(slice,prior);
    seen.push(slice);
    if(drum==='openHat'||drum==='ride')assert.ok(rms(out,.32,.42)>.006,drum+' tail');
    if(drum==='kick')assert.ok(treble(out,when)<.08,'kick should have a bass body');
  }
  const kit=await process({drum:'kit'});
  const bands=hits.slice(0,3).map(n=>treble(kit,n.start));
  assert.ok(bands[0]<.10 && bands[1]>.8 && bands[2]>.15 && bands[2]<.75,'kick, hat and snare');
  const pitches=Object.freeze([40,47]);
  for(const drum of ['bass','guitar','piano','strings']){
    const out=await process({drum,pitches,percussion:true});
    assert.ok(peak(out)>.4 && peak(out)<.98,drum+' headroom');
    hits.forEach(({start},i)=>{
      const yes=amplitude(out,pitches[i%2],start+.11,start+.25);
      const no=amplitude(out,pitches[1-i%2],start+.11,start+.25);
      assert.ok(yes>.055 && yes>5*no,drum+' should follow repeated pitches on tap '+(i+1));
    });
  }
  const bass=await process({drum:'bass',percussion:true});
  assert.ok(amplitude(bass,40,.12,.3)>.15,'neutral taps use a bass note instead of percussion MIDI 60');
  const sung=[{start:.08,duration:1.1,midi:57},{start:times[4],duration:2.3,midi:62}];
  const pitched=await DrumFix.render(ac,input,sung,{drum:'guitar',percussion:false});
  assert.ok(amplitude(pitched,57,.13,.24)>.09 && amplitude(pitched,62,2.08,2.2)>.08,'retain detected melody');
  const sustained=await DrumFix.render(ac,input,sung,{drum:'strings'});
  assert.ok(rms(sustained,3.6,3.8)>.025,'long notes should sustain');
  await assert.rejects(process({drum:'bass',pitches:[56.4]}),/whole MIDI/);
  await assert.rejects(process({drum:'guitar',pitches:[27,89]}),/whole MIDI/);
  for(const rate of [8000,16000,48000]){
    const mono=taps(rate,false),notes=detect(mono);
    const out=await DrumFix.render(ac,mono,notes,{drum:'hat'});
    assert.equal(out.numberOfChannels,1);assert.equal(out.length,mono.length);
    assert.ok(peak(out)>.4&&peak(out)<1);
  }
  await assert.rejects(DrumFix.render(ac,input,[],{drum:'hat'}),/No hits/);
  await assert.rejects(process({drum:'hat',from:.31,to:.35}),/No hits/);
  await assert.rejects(process({drum:'bogus'}),/drum sound/);
  await assert.rejects(process({drum:'hat',cancelled:()=>true}),{name:'AbortError'});
  let checks=0;
  await assert.rejects(process({drum:'ride',cancelled:()=>++checks>17}),{name:'AbortError'});
  assert.deepEqual(input.getChannelData(0),snapshot);
  console.log('Instrument replacement passed 12 detected taps over 5.88 s, 14 sounds, accents, stereo, pitch patterns, selection, blending and cancellation.',
    (100*originalHigh).toFixed(3)+'% to '+(100*hatHigh).toFixed(1)+'% energy above 3 kHz on the first strike.');
}
run().catch(err=>{console.error(err);process.exitCode=1;});
