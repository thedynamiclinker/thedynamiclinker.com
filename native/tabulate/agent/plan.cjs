'use strict';

// Earlier clients use drum IDs. New sounds use numeric voices with arbitrary
// names. Deploying this directory alone must suffice for both protocols.
const fields=new Set(['noise','gain','piano','pitch','timing','from','to','edits','drum','mix','pitches','description']);
const legacySounds=new Set(['original','hat','openHat','kit','kick','snare','ride','tom','clap','brush','rim','bass','guitar','piano','strings']);
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const range=(x,a,b)=>Number.isFinite(x) && x>=a && x<=b;
const integer=(x,a,b)=>Number.isInteger(x) && range(x,a,b);
function check(ok){if(!ok)throw Error('Invalid edit plan');}

// Mirror the numeric limits in the app's SoundDesign.parse. Timings,
// harmonics, envelopes and effects are data. No scripts or assets run here.
const mixRanges={
  speed:[.05,16],duration:[.01,300],loop:[0,300],dry:[0,4],gain:[0,8],
  highpass:[0,96000],lowpass:[0,96000],drive:[0,100],echo:[0,30],
  feedback:[0,.9],space:[0,1],fadeIn:[0,300],fadeOut:[0,300]
};
const voiceRanges={
  level:[0,3],pan:[-1,1],hz:[0,24000],transpose:[-120,120],offset:[-300,300],
  length:[0,300],attack:[0,300],decay:[0,300],sustain:[0,1],release:[0,300],
  flutter:[0,1000],flutterDepth:[0,1],vibrato:[0,500],depth:[0,2400],
  jitter:[0,2400],fm:[0,100],index:[0,100],drive:[0,100],noise:[0,3],
  highpass:[0,96000],lowpass:[0,96000],bend:[-120,120],glide:[0,300]
};
function parameters(data,ranges,other){
  for(const [k,v] of Object.entries(data)){
    if(Object.hasOwn(ranges,k))check(v==null || range(v,...ranges[k]));
    else check(other.includes(k));
  }
}
function checkVoice(v){
  check(object(v));
  parameters(v,voiceRanges,['events','partials','ratios']);
  const events=v.events??'notes';
  if(Array.isArray(events)){
    check(events.length<=3000);
    for(const n of events){
      check(Array.isArray(n) && (n.length===3 || n.length===4) && range(n[0],0,300) &&
        range(n[1],.001,300) && range(n[2],0,127) && (n[3]==null || range(n[3],0,1)));
    }
  }else check(['notes','hits','once'].includes(events));
  const partials=v.partials??(v.noise?[]:[1]);
  check(Array.isArray(partials) && partials.length<=96 && partials.every(p=>range(p,-8,8)));
  check(partials.some(Boolean) || v.noise>0);
  if(v.ratios!=null){
    check(Array.isArray(v.ratios) && v.ratios.length===partials.length &&
      v.ratios.every(r=>range(r,.0001,300)));
  }
}
function checkDesign(plan,seconds){
  parameters(plan,mixRanges,['title','description','voices','from','to','reverse','percussion']);
  for(const name of ['title','description']){
    if(Object.hasOwn(plan,name))check(typeof plan[name]==='string' && plan[name].length<=600);
  }
  for(const flag of ['reverse','percussion']){
    if(Object.hasOwn(plan,flag))check(typeof plan[flag]==='boolean');
  }
  check(Array.isArray(plan.voices) && plan.voices.length<=24);
  plan.voices.forEach(checkVoice);
  const duration=plan.duration??(seconds==null?300:seconds/(plan.speed??1));
  check(duration>0 && duration<=300);
  const span=seconds??300,from=plan.from??0,to=plan.to??span;
  check(range(from,0,span) && range(to,0,Math.max(duration,span)+.01) && to>from);
  if(plan.loop>0)check(Math.ceil(duration/plan.loop)<=4000);
}

// Smart fix appends the compact score on the final line. Plain-text callers
// can omit it. Ignore other metadata when checking the proposed edits.
function scoreOf(instructions){
  try{
    const last=JSON.parse(instructions.trim().split('\n').at(-1));
    if(object(last) && Array.isArray(last.notes) && range(last.seconds,.001,86400))return last;
  }catch{}
  return {};
}

function validate(text,instructions){
  check(typeof text==='string' && Buffer.byteLength(text)<=32000);
  const plan=JSON.parse(text);
  check(object(plan));
  if(Object.hasOwn(plan,'unsupported')){
    check(Object.keys(plan).length===1 && typeof plan.unsupported==='string' &&
      plan.unsupported.trim().length>0 && plan.unsupported.length<=260);
    return plan;
  }
  const score=scoreOf(instructions);
  if(Object.hasOwn(plan,'sample')){
    check(Object.keys(plan).every(k=>['sample','repeat','seconds','continuous'].includes(k)));
    check(typeof plan.sample==='string' && /^[a-zA-Z0-9 -]{1,48}$/.test(plan.sample));
    if(plan.repeat!=null)check(Number.isInteger(plan.repeat) && range(plan.repeat,1,300));
    if(plan.seconds!=null)check(range(plan.seconds,.01,300) && !(plan.repeat>1));
    if(plan.continuous!=null)check(typeof plan.continuous==='boolean');
    return plan;
  }
  if(Object.hasOwn(plan,'voices')){
    checkDesign(plan,score.seconds);
    return plan;
  }
  check(Object.keys(plan).every(k=>fields.has(k)));
  check(['piano','pitch','timing'].every(k=>typeof plan[k]==='boolean'));
  check(range(plan.noise,0,1) && range(plan.gain,.5,2));
  if(Object.hasOwn(plan,'description'))check(typeof plan.description==='string' && plan.description.length<=600);
  if(Object.hasOwn(plan,'drum'))check(legacySounds.has(plan.drum));
  if(Object.hasOwn(plan,'mix'))check(range(plan.mix,0,1));
  if(Object.hasOwn(plan,'pitches'))check(Array.isArray(plan.pitches) && plan.pitches.length<=128 &&
    plan.pitches.every(p=>integer(p,28,88)));

  const duration=score.seconds??86400;
  const from=plan.from??0,to=plan.to??duration;
  check(range(from,0,duration) && range(to,0,duration+.01) && from<to);
  check(Array.isArray(plan.edits) && plan.edits.length<=64);
  if(plan.drum && plan.drum!=='original')check(!plan.edits.length && (!score.notes || score.notes.length>0));
  if(score.part==='rhythm' || score.part==='mixed')check(!plan.edits.length);
  const seen=new Set(),starts=score.notes?.map(n=>n[0]);
  for(const e of plan.edits){
    check(object(e) && Object.keys(e).every(k=>['note','midi','shiftMs'].includes(k)));
    check(integer(e.note,1,Math.min(3000,starts?.length??3000)) && !seen.has(e.note));
    seen.add(e.note);
    check(e.midi!=null || e.shiftMs!=null);
    if(Object.hasOwn(e,'midi'))check(integer(e.midi,36,88));
    if(Object.hasOwn(e,'shiftMs')){
      check(range(e.shiftMs,-500,500));
      if(starts){
        const t=starts[e.note-1]+e.shiftMs/1000;
        check(range(t,0,duration) && t<duration);starts[e.note-1]=t;
      }
    }
  }
  if(starts)for(const i of seen){
    if(i>1)check(starts[i-1]>starts[i-2]);
    if(i<starts.length)check(starts[i-1]<starts[i]);
  }
  return plan;
}
module.exports=validate;
