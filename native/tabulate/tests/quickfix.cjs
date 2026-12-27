// Standalone local fallback, including users who recorded taps in melody mode.
const assert=require('node:assert/strict');
const {readFileSync,existsSync}=require('node:fs');
const {resolve}=require('node:path');
const {runInNewContext}=require('node:vm');
const QuickFix=require('../web/quickfix.js');
const DrumFix=require('../web/drumfix.js');
const validator=resolve(__dirname,'../agent/plan.cjs');
const validate=require(existsSync(validator)?validator:resolve(__dirname,'../../site/native/tabulate/agent/plan.cjs'));
const examples=[
  ['Make my tabs sounds like a hi-hat.','hat'],
  ['Make it sound like a hi-hat','hat'],
  ['Make my taps sound like a hi hat, please!','hat'],
  ['Here’s me tapping. Make it sound like a high-hat.','hat'],
  ['Please turn this into closed hi‑hats.','hat'],
  ['Can you make this sound like an open hi hat?','openHat'],
  ['Make this sound like drums','kit'],
  ['Replace my taps with a drum kit','kit'],
  ['Make that a bass drum.','kick'],
  ['make every tap a snare','snare'],
  ['Play it as a ride cymbal','ride'],
  ['Tom-toms','tom'],
  ['Turn my tapping into hand claps','clap'],
  ['Use brushes','brush'],
  ['rim click','rim'],
  ['Turn my taps into a bass guitar. Keep the rhythm.','bass'],
  ['Make it sound like an acoustic guitar','guitar'],
  ['Piano','piano'],
  ['Bowed strings','strings']
];
for(const [prompt,voice] of examples){
  const result=QuickFix.plan(prompt,4.04);
  assert.equal(result?.drum,voice,prompt);
  assert.equal(result.mix,1);
  assert.deepEqual(validate(JSON.stringify(result),prompt),result);
}
assert(QuickFix.taps(examples[0][0]));
assert(!QuickFix.taps('Play the piano'));
const demo=QuickFix.plan('Reduce the talking from 21 to 27 seconds. Keep the piano sounding natural.',40.286);
assert.deepEqual([demo.from,demo.to,demo.piano,demo.noise],[21,27,true,.85]);
assert.equal(QuickFix.plan('Please remove the background noise',5).drum,'original');
assert.equal(QuickFix.plan('Turn down the volume by 35%',5).gain,.65);
assert.equal(QuickFix.plan('Make it louder',5).gain,1.25);
assert.equal(QuickFix.plan('Turn it down by 20 percent',5).gain,.8);
assert.equal(QuickFix.plan('Make it 15% louder',5).gain,1.15);
assert.equal(QuickFix.plan('hi-hat from 0.2 to 1.3 seconds',5).from,.2);
for(const prompt of ['Change this','Don’t make it sound like a hi-hat','Remove the hi hat',
  'Keep the hi hat','Make it sound less like a guitar','Make my taps into a snare or kick',
  'Make it more like a piano but only on beat three','Make drums quieter','No drums',
  'Play this faster','Noise reduction and a drum kit','Remove background noise from 3 to 2 seconds',
  'Reduce background noise from -1 to 2 seconds','Reduce noise from 1 to 6 seconds',
  'Increase volume by 101%','Reduce volume by 0%','Lower the volume by 80%',null,'', 'constructor']){
  assert.equal(QuickFix.plan(prompt,5),null,String(prompt));
}
assert.equal(QuickFix.plan('hi hat',0),null);
const browser={};
for(const f of ['pitch','quickfix'])runInNewContext(readFileSync(resolve(__dirname,'../web/'+f+'.js'),'utf8'),browser);
assert.equal(browser.QuickFix.plan(examples[0][0],4.04).drum,'hat');
const ac={
  createBuffer(numberOfChannels,length,sampleRate){
    const channels=Array.from({length:numberOfChannels},()=>new Float32Array(length));
    return {numberOfChannels,length,sampleRate,duration:length/sampleRate,getChannelData:c=>channels[c]};
  }
};
const times=[.15,.367,.521,.93,1.26,1.64,2.1,2.42,3.1,4.01];
function sample(rate,volume){
  const b=ac.createBuffer(2,Math.ceil(rate*4.04),rate);
  const left=b.getChannelData(0),right=b.getChannelData(1);
  times.forEach((t,i)=>{
    for(let j=0;j<.15*rate;j++){
      const at=Math.round(t*rate)+j;
      if(at>=b.length)break;
      const v=volume*Math.sin(2*Math.PI*157*j/rate)*Math.exp(-40*j/rate);
      if(i%3!==1)left[at]=v;
      if(i%3!==2)right[at]=-v;
    }
  });
  return b;
}
async function run(){
  for(const rate of [8000,16000,44100,48000,96000]){
    const empty=ac.createBuffer(1,rate,rate);
    assert.equal(QuickFix.hits(empty).length,0);
    for(let i=0;i<rate;i++)empty.getChannelData(0)[i]=.1*Math.sin(2*Math.PI*110*i/rate);
    assert.equal(QuickFix.hits(empty).length,0,'continuous hum');
    for(const volume of [.5,.002]){
      const b=sample(rate,volume),left=b.getChannelData(0).slice(),right=b.getChannelData(1).slice();
      const notes=QuickFix.hits(b);
      assert.equal(notes.length,times.length);
      notes.forEach((n,i)=>{
        assert.equal(n.sourceIndex,i);
        assert(Math.abs(n.start-times[i])<.007);
        assert(n.duration>0 && n.start+n.duration<=b.duration);
      });
      const plan=QuickFix.plan(examples[0][0],b.duration);
      const out=await DrumFix.render(ac,b,notes,{...plan,to:b.duration,percussion:true});
      for(const t of times){
        const start=Math.floor(t*rate),stop=start+Math.floor(.02*rate);
        assert.ok([0,1].some(c=>out.getChannelData(c).subarray(start,stop).some(x=>Math.abs(x)>.005)));
      }
      assert.deepEqual(b.getChannelData(0),left);
      assert.deepEqual(b.getChannelData(1),right);
    }
  }
  console.log('Local edits passed 14 sounds, volume, noise, ranges, rejection cases and 10 taps in 4.04 s at five sample rates.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
