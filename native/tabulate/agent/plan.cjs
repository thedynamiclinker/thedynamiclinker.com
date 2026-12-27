'use strict';

// Keep this allowlist aligned with Studio.parse. The app independently
// checks the result against its full-resolution recording and score.
const fields=new Set(['noise','gain','piano','pitch','timing','from','to','edits','drum','mix','pitches','description']);
const sounds=new Set(['original','hat','openHat','kit','kick','snare','ride','tom','clap','brush','rim','bass','guitar','piano','strings']);
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const range=(x,a,b)=>Number.isFinite(x) && x>=a && x<=b;
const integer=(x,a,b)=>Number.isInteger(x) && range(x,a,b);

function validate(text,instructions){
  function check(ok){if(!ok)throw Error('Invalid edit plan');}
  check(typeof text==='string' && Buffer.byteLength(text)<=32000);
  const plan=JSON.parse(text);
  check(object(plan));
  if(Object.hasOwn(plan,'unsupported')){
    check(Object.keys(plan).length===1 && typeof plan.unsupported==='string' &&
      plan.unsupported.trim().length>0 && plan.unsupported.length<=260);
    return plan;
  }
  check(Object.keys(plan).every(k=>fields.has(k)));
  check(['piano','pitch','timing'].every(k=>typeof plan[k]==='boolean'));
  check(range(plan.noise,0,1) && range(plan.gain,.5,2));
  if(Object.hasOwn(plan,'description'))check(typeof plan.description==='string' && plan.description.length<=600);
  if(Object.hasOwn(plan,'drum'))check(sounds.has(plan.drum));
  if(Object.hasOwn(plan,'mix'))check(range(plan.mix,0,1));
  if(Object.hasOwn(plan,'pitches'))check(Array.isArray(plan.pitches) && plan.pitches.length<=128 &&
    plan.pitches.every(p=>integer(p,28,88)));

  // Smart fix appends its compact score on the final line. Plain-text
  // clients can omit it. Never accept a URL or endpoint from this field.
  let score={};
  try{
    const last=JSON.parse(instructions.trim().split('\n').at(-1));
    if(object(last) && Array.isArray(last.notes) && range(last.seconds,.001,86400))score=last;
  }catch{}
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
