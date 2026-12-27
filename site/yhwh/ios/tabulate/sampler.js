// Play a performance with individual recorded notes. Never evaluate a model
// response as a URL, patch, script or sample. Only the shipped manifest can
// identify a script. Imported notes live in the local recordings database.
(function(root){
  'use strict';
  const banks = root.SampleBanks, pending = new Map(), packs = new Map();
  const own = (obj,key) => Object.prototype.hasOwnProperty.call(obj,key);
  const clamp = (x,lo,hi) => Math.max(lo,Math.min(x,hi));
  function smooth(x){ x=clamp(x,0,1);return x*x*(3-2*x); }
  function problem(message){ const e=Error(message);e.userMessage=message;throw e; }
  function check(o){
    if(o.cancelled && o.cancelled()){const e=Error('Cancelled');e.name='AbortError';throw e;}
  }
  function register(name,bank){
    if(packs.size>=4)packs.delete(packs.keys().next().value);
    if(own(banks,name)) packs.set(name,bank);
  }
  function load(name){
    if(packs.has(name))return Promise.resolve(packs.get(name));
    if(pending.has(name))return pending.get(name);
    if(!own(banks,name))problem('Choose a sample from Instruments or add a recording of one note.');
    const script=document.createElement('script');
    const job=new Promise((resolve,reject)=>{
      script.onload=script.onerror=()=>{
        pending.delete(name);script.remove();
        if(packs.has(name)) resolve(packs.get(name));
        else reject(Error('Missing samples'));
      };
      script.src='samples/'+banks[name].file+'.js';
      document.head.appendChild(script);
    });
    pending.set(name,job);
    return job;
  }
  function decode(ac,data){
    return new Promise((resolve,reject)=>ac.decodeAudioData(data,resolve,reject));
  }
  // Measure the decoded microphone attack instead of the file boundary.
  // Handles codec pre-roll and the different rise times of brass and strings.
  function analyze(buf,type){
    const rate=buf.sampleRate,n=buf.length,channels=[buf.getChannelData(0)];
    if(buf.numberOfChannels>1)channels.push(buf.getChannelData(1));
    const radius=Math.max(1,Math.round(rate*(type==='drum'?.002:.009)));
    const env=new Float32Array(n);
    let energy=0,high=0;
    for(let i=0;i<n;i++){
      let v=0;
      for(const a of channels)v+=a[i]*a[i]/channels.length;
      energy+=v;
      if(i>=2*radius)energy-=env[i-2*radius];
      env[i]=v;
      if(i>=2*radius){
        env[i-2*radius]=Math.max(0,energy/(2*radius));
        high=Math.max(high,env[i-2*radius]);
      }
    }
    if(high<1e-11)problem('This sample is silent. Try a clear, isolated note.');
    const hit=Math.max(0,env.findIndex(v=>v>=high*(type==='drum'?.035:.14))+radius);
    let sum=0,count=0;
    for(let i=hit;i<Math.min(n,hit+rate*.18);i++){
      for(const a of channels){sum+=a[i]*a[i];count++;}
    }
    return {channels,rate,n,hit,rms:Math.sqrt(sum/Math.max(1,count))||Math.sqrt(high)};
  }
  // Find matching phases in the held part of a long note. Loop that region
  // with a smooth overlap, never the initial tongue, bow or pick attack.
  function loopFor(wave,key){
    const x=wave.channels[0],rate=wave.rate;
    const a=wave.hit+Math.floor((wave.n-wave.hit)*.32);
    const end=wave.hit+Math.floor((wave.n-wave.hit)*.79);
    const fade=Math.floor(Math.min((end-a)*.33,.058*rate));
    const period=Math.ceil(rate/(440*2**((key-69)/12)));
    let best=0,score=Infinity;
    for(let j=0;j<=Math.min(period*2,fade);j++){
      let e=0;
      for(let i=0;i<fade;i+=5){const d=x[a+i]-x[end-j-fade+i];e+=d*d;}
      if(e<score){score=e;best=j;}
    }
    return {start:a,end:end-best,fade};
  }
  function pick(bank,n,variant){
    const short=n.duration<.39,soft=n.level<.39;
    let score=Infinity, choices=[];
    for(const s of bank){
      // With short brass/wind notes, pitching up also shortens the
      // transient. Prefer a slightly higher source at close distances.
      const delta=n.midi-s.key;
      const dist=s.type==='drum'?0:Math.abs(delta)+(s.type==='short'&&delta>1.3?1.14:0);
      const mismatch=(s.type==='short'&&!short)?13:(s.type==='sustain'&&short)?4:0;
      const rank=dist+mismatch+((s.level===1)!==soft?1.5:0);
      score=Math.min(rank,score);
      choices.push({s,rank});
    }
    // Keep slightly differently tuned takes in the round robin.
    choices=choices.filter(v=>v.rank<score+.46);
    return choices[variant%choices.length].s;
  }
  function interp(x,p){
    const i=Math.floor(p),f=p-i;
    const a=x[i-1]||0,b=x[i]||0,c=x[i+1]||0,d=x[i+2]||0;
    return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)));
  }
  function play(channels,rate,job,wave){
    const {note,sample,at,span,variant}=job;
    const drum=sample.type==='drum',short=sample.type==='short';
    const speed=wave.rate/rate*(drum?1:2**((note.midi-sample.key+((note.cents||0)+[0,1.8,-1.8,.8][variant%4])/100)/12));
    const anchor=Math.round(at*rate);
    const delta=Math.min(.08,Math.min(wave.hit/speed/rate,short?.045:.065));
    const first=Math.max(0,anchor-Math.round(delta*rate));
    const gate=note.duration,release=drum?wave.n/rate:short?.23:sample.type==='pluck'?.21:.094;
    const last=Math.min(channels[0].length,anchor+Math.round((gate+release)*rate));
    const loop=sample.type==='sustain' && wave.n-wave.hit>.15*rate && (last-anchor)*speed>wave.n-wave.hit-.03*rate?
      wave.loop||(wave.loop=loopFor(wave,sample.key)):null;
    const volume=Math.pow(clamp(note.level,.025,1),.35)/wave.rms;
    const slot=Math.max(.015,span);
    let pos=wave.hit+(first-anchor)*speed;
    for(let i=first;i<last;i++,pos+=speed){
      if(loop && pos>=loop.end)pos-=loop.end-loop.start-loop.fade;
      if(pos>=wave.n)break;
      const t=(i-anchor)/rate;
      let env=volume*smooth((i-first)/(.004*rate))*smooth((last-1-i)/(.012*rate));
      if(!loop)env*=smooth((wave.n-pos)/(.012*wave.rate));
      if(!drum){
        if(short && slot<.33)env*=1-.72*smooth((t-slot+.133)/.14);
        if(t>gate)env*=1-smooth((t-gate)/release);
      }
      const overlap=loop && pos>loop.end-loop.fade?smooth((pos-loop.end+loop.fade)/loop.fade):0;
      for(let c=0;c<channels.length;c++){
        const x=wave.channels[c%wave.channels.length];
        let value=interp(x,pos);
        if(overlap)value+=(interp(x,loop.start+pos-loop.end+loop.fade)-value)*overlap;
        channels[c][i]+=value*env;
      }
    }
  }
  async function render(ac,clip,plan,score,hits,opts){
    const rate=clip.sampleRate, length=plan.seconds?Math.round(plan.seconds*rate):clip.length*(plan.repeat||1);
    const duration=length/rate,name=plan.sample,custom=root.Instruments.custom(name);
    if(!(duration>0 && duration<=300 && length<=16000000))problem('Choose a shorter performance or fewer repeats. The limit is five minutes.');
    const drum=custom?custom.type==='drum':banks[name].drum;
    const update=f=>{check(opts);if(opts.onProgress)opts.onProgress(f);};
    update(0);
    let notes;
    if(opts.useScore && score.length)notes=score;
    else if(!opts.taps)notes=await Phrase.track(clip,{cancelled:opts.cancelled,onProgress:f=>update(.35*f)});
    if(!notes||!notes.length)notes=opts.taps||drum?hits:score;
    if(!notes.length)problem('No clear notes detected. Try a single sung or played line, or choose percussion for taps.');
    let bank;
    try{bank=custom?[custom]:await load(name);}
    catch(e){problem('Could not load '+name+'. Reopen Tabulate and try again.');}
    update(.38);
    const rootKey=Math.round(bank[Math.floor(bank.length/2)].key);
    notes=notes.map(n=>({start:n.start,duration:n.duration||.12,
      midi:drum?60:opts.taps?rootKey:n.midi,level:n.level==null?(n.velocity||.8):n.level,cents:n.cents||0}));
    let period=clip.duration,offset=0;
    if(plan.continuous && notes.length>1){
      const first=notes[0],last=notes[notes.length-1];
      offset=first.start;
      period=last.start+last.duration-offset;
      if(last.midi===first.midi && !drum && notes.length>=4){
        // A pickup that resolves to its starting note shares that downbeat.
        period=last.start-offset;notes.pop();
      }
    }
    if(!(period>0))problem('This recording needs at least one complete note.');
    const queue=[],used=new Map();
    let effort=0;
    for(let rep=0;rep*period<duration;rep++){
      for(let j=0;j<notes.length;j++){
        const note=notes[j],at=rep*period+note.start-offset;
        if(at>=duration)break;
        const span=j+1<notes.length?notes[j+1].start-note.start:period+notes[0].start-note.start;
        const variant=used.get(note.midi)||0;
        const sample=pick(bank,note,variant);
        used.set(note.midi,variant+1);
        if(queue.length>=2900 || (effort+=note.duration)>1200)problem('Too many notes for one edit. Try a shorter phrase.');
        queue.push({note,at,span,sample,variant});
      }
    }
    if(!queue.length)problem('There are no notes in this time range.');
    const output=ac.createBuffer(2,length,rate),channels=[output.getChannelData(0),output.getChannelData(1)];
    const decoded=new Map();
    let last=Date.now();
    for(let j=0;j<queue.length;j++){
      const job=queue[j],s=job.sample;
      if(!decoded.has(s)){
        const bytes=custom?await Originals.read(custom.id):Uint8Array.from(atob(s.audio),c=>c.charCodeAt(0)).buffer;
        let audio;
        try{audio=await decode(ac,bytes);}catch(e){problem('Could not decode the instrument sample. Try another recording.');}
        decoded.set(s,analyze(audio,s.type));
      }
      check(opts);play(channels,rate,job,decoded.get(s));
      if(Date.now()-last>14){update(.4+.49*j/queue.length);await new Promise(r=>setTimeout(r,0));last=Date.now();}
    }
    let peak=0;
    // Low-level diffuse reflections give short notes a shared room. No source
    // waveform is mixed into the output, including gaps between repetitions.
    for(let c=0;c<2;c++){
      const x=channels[c],a=Math.round(rate*(c?.031:.027)),b=Math.round(rate*(c?.047:.055)),d=Math.round(rate*(c?.089:.081));
      for(let i=0;i<length;i++){
        if(i>=d)x[i]+=.046*x[i-a]-.033*x[i-b]+.022*x[i-d];
        peak=Math.max(peak,Math.abs(x[i]));
      }
      update(.9+.03*c);
      await new Promise(r=>setTimeout(r,0));
    }
    if(!(peak>1e-6))problem('No notes sounded. Try a clearer recording.');
    for(const x of channels)for(let j=0;j<length;j++)x[j]*=.87/peak*smooth((length-1-j)/(.013*rate));
    opts.outputNotes=queue.map(q=>({start:q.at,midi:q.note.midi,duration:Math.min(q.note.duration,duration-q.at)}));
    opts.outputMode=drum?'percussion':'sheet';
    opts.to=duration;
    update(1);
    return output;
  }
  root.Instruments={register,render,analyze,decode};
}(this));
