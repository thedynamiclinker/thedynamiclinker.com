// Run with Node. Set CHROME_PATH and install Playwright to render real audio too.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const Ensemble=require('../web/ensemble.js');
const ids=Ensemble.styles.map(s=>s.id);
const tune=Object.freeze([60,64,67,69,67,64,62,60].map((midi,i)=>
  Object.freeze({midi,start:2+i*.3,duration:i===7 ? .6:.3})));
const duet=Object.freeze(tune.flatMap(n=>[Object.freeze({...n,part:'voice'}),
  Object.freeze({...n,part:'guitar',midi:n.midi-12})]));
const hits=tune.map(n=>({start:n.start,duration:.1}));
assert.equal(new Set(ids).size,ids.length);
assert.ok(!ids.includes('pure'));
for (const name of ['piano','acoustic','jazz','chamber','dusk','strings','flute','bass']) assert.ok(ids.includes(name));
for (const style of ids) {
  assert.deepEqual(Ensemble.arrange([],90,style,'sheet'),{duration:0,events:[]});
  for (const [mode,source] of [['sheet',tune],['guitar',tune],['both',duet],['percussion',hits]]) {
    const plan=Ensemble.arrange(source,100,style,mode);
    assert.deepEqual(plan,Ensemble.arrange(source,100,style,mode));
    assert.equal(plan.events[0].start,0);
    assert.ok(plan.events.every((e,i)=>e.index>=-1 && e.duration>0 && e.velocity>0 && e.velocity<1 &&
      (!i||plan.events[i-1].start<=e.start) && e.start+e.duration+e.release<=plan.duration));
    const melody=plan.events.filter(e=>e.index>=0).sort((a,b)=>a.index-b.index);
    assert.equal(melody.length,source.length);
    melody.forEach((e,i)=>{
      assert.equal(e.index,i);
      if (source[i].midi!=null)assert.equal(e.midi,source[i].midi);
      const shift=style==='jazz' && Math.round((source[i].start-2)/.3)%2 ? .1:0;
      assert.ok(Math.abs(e.start-(source[i].start-2+shift))<1e-5);
    });
    if(mode==='percussion' || ['piano','acoustic','strings','flute','bass'].includes(style)) assert.equal(plan.events.length,source.length);
  }
}
const jazz=Ensemble.arrange(tune,100,'jazz','sheet').events;
for (const instrument of ['keys','bass','brush','ride']) assert.ok(jazz.some(e=>e.instrument===instrument));
const gap=Ensemble.arrange([tune[0],{...tune[1],start:16}],100,'chamber','sheet');
assert.ok(!gap.events.some(e=>3<e.start && e.start<12),'Keep long rests silent');
console.log('Ensemble score identity, swing, accompaniment, part tracking and rests passed.');

async function offline() {
  const {chromium}=require('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {
    const page=await browser.newPage();
    await page.addScriptTag({path:path.resolve(__dirname,'../web/ensemble.js')});
    const rendered=await page.evaluate(async ({ids,tune,hits})=>{
      const results=[];
      const rate=32000;
      for (const style of ids) {
        for (const [mode,notes,speed] of [['sheet',tune,1],['percussion',hits,.75]]) {
          const plan=Ensemble.arrange(notes,100,style,mode);
          const ac=new OfflineAudioContext(2,Math.ceil(plan.duration*rate/speed),rate);
          const bus=ac.createGain();bus.connect(ac.destination);
          for(const event of plan.events) Ensemble.sound(ac,bus,event,event.start/speed,speed);
          const buf=await ac.startRendering(),left=buf.getChannelData(0),right=buf.getChannelData(1);
          let power=0,peak=0,distinct=0,tail=0;
          for(let i=0;i<left.length;i++){
            power+=left[i]*left[i];peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
            distinct+=Math.abs(left[i]-right[i]);
            if (i>left.length-40) tail=Math.max(tail,Math.abs(left[i]));
          }
          results.push({style,mode,power,peak,distinct,tail});
        }
      }
      // Scaling playback extends note times without changing their frequency.
      const plan=Ensemble.arrange([{start:1,midi:69,duration:1}],100,'piano','sheet');
      const ac=new OfflineAudioContext(1,rate*3,rate);
      Ensemble.sound(ac,ac.destination,plan.events[0],0,.5);
      const x=(await ac.startRendering()).getChannelData(0);
      function energy(hz){
        let re=0,im=0;
        for(let i=rate*1.2;i<rate*1.7;i++) {
          re+=Math.cos(2*Math.PI*hz*i/rate)*x[i];im+=Math.sin(2*Math.PI*hz*i/rate)*x[i];
        }
        return Math.hypot(re,im);
      }
      return {results,correct:energy(440),half:energy(220)};
    },{ids,tune,hits});
    for(const r of rendered.results){
      assert.ok(r.power>0.1 && r.peak<1 && r.distinct>0 && r.tail<.002,JSON.stringify(r));
    }
    const levels=rendered.results.filter(r=>r.mode==='sheet').map(r=>r.power.toFixed(2));
    assert.equal(new Set(levels).size,ids.length);
    assert.ok(rendered.correct>rendered.half*10 && rendered.correct>0.2);
    console.log('Web Audio rendered '+ids.length+' styles and percussion variants with stereo, headroom, release and half-speed tuning.');
  } finally {await browser.close();}
}
if (process.env.CHROME_PATH) offline().catch(e=>{console.error(e);process.exitCode=1;});
