// CHROME_PATH=/path/to/chromium node tests/mix.cjs
// Real offline Web Audio, source WAV decoding, project cuts and neutral score previews.
'use strict';
const {chromium}=require('playwright');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');

async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox']});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  try{
    await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    assert.ok(await page.evaluate(()=>!!window.ProjectMix),'Project mixer loaded with the app');
    const result=await page.evaluate(async()=>{
      function check(ok,message){if(!ok)throw Error(message);}
      function near(a,b,tol=.00025){check(Math.abs(a-b)<tol,a+' is not within '+tol+' of '+b);}
      const rate=24000,ac=new OfflineAudioContext(2,1,rate),reads={};
      const read=Originals.read;
      Originals.read=id=>{reads[id]=(reads[id]||0)+1;return read(id);};
      function source(left,right,duration=1){
        const n=Math.round(duration*rate),count=right?2:1;
        const buf=new ArrayBuffer(44+n*2*count),d=new DataView(buf);
        function text(at,str){for(let i=0;i<str.length;i++)d.setUint8(at+i,str.charCodeAt(i));}
        text(0,'RIFF');d.setUint32(4,buf.byteLength-8,true);text(8,'WAVEfmt ');
        d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,count,true);
        d.setUint32(24,rate,true);d.setUint32(28,rate*count*2,true);d.setUint16(32,2*count,true);
        d.setUint16(34,16,true);text(36,'data');d.setUint32(40,n*2*count,true);
        for(let i=0;i<n;i++){
          d.setInt16(44+i*2*count,Math.round(32767*left(i/rate)),true);
          if(right)d.setInt16(46+i*2*count,Math.round(32767*right(i/rate)),true);
        }
        const take={length:duration};
        Originals.prepare(take,buf);return take.audioId;
      }
      function render(tracks,options){return ProjectMix.render(ac,{tracks,bpm:90},options);}
      function clip(audioId,start,duration,opts){return {audioId,start,duration,...opts};}
      function raw(...clips){return {style:'recording',name:'Original',clips};}
      function val(buf,t,c=0){return buf.getChannelData(c)[Math.round(t*rate)];}
      function peak(buf,from,to,c=0){
        const x=buf.getChannelData(c);
        let max=0;
        for(let i=Math.round(rate*from);i<Math.round(rate*to);i++)max=Math.max(max,Math.abs(x[i]));
        return max;
      }
      const a=source(t=>t<.5?.1:.2,t=>t<.5?.2:.4);
      const b=source(()=>.3);
      const wave=await ProjectMix.wave(ac,a,4);
      check(Array.isArray(wave)&&wave.length===4,'wave shape');
      near(wave[0],.5);near(wave[2],1);
      wave[3]=0;near((await ProjectMix.wave(ac,a,4))[3],1);
      check(reads[a]===1,'thumbnail cache');
      const main={...raw(clip(a,1,.5,{offset:.5}),clip(a,1.5,.5,{gain:.5})),volume:.75};
      const dub={...raw(clip(b,1.1,.2)),volume:.5};
      const muted={...raw(clip(b,1,.8)),mute:true};
      const all=[main,dub,muted];
      const originalJSON=JSON.stringify(all),steps=[];
      const mix=await render(all,{progress:(n,label)=>steps.push([n,label])});
      check(steps[0][0]===0&&steps.at(-1)[0]===1&&steps.every(([n,label],i)=>label&&(!i||n>=steps[i-1][0])),'progress');
      check(JSON.stringify(all)===originalJSON,'source edits');
      check(reads[a]===2&&reads[b]===1,'decode each selected source only once');
      check(mix.numberOfChannels===2&&mix.length===rate*2,'stereo arrangement length');
      near(ProjectMix.length({tracks:all}),2);
      near(val(mix,.9),0);near(val(mix,1.05),.15);near(val(mix,1.05,1),.30);
      near(val(mix,1.2),.30);near(val(mix,1.2,1),.45);near(val(mix,1.7),.0375);
      near(val(mix,1),0);near(val(mix,2-1/rate),0); // de-click at exposed edges
      const solo=await render(all,{solo:2,from:.9,to:1.2});
      near(solo.duration,.3);near(val(solo,.2),.3);
      const range=await render(all,{from:1.51,to:1.66});
      for(let i=0;i<range.length;i+=37)near(range.getChannelData(0)[i],mix.getChannelData(0)[i+Math.round(1.51*rate)],1e-6);
      const hot=await render(Array.from({length:4},()=>({...main,volume:1.5})));
      near(peak(hot,0,2,1),.94);near(peak(hot,0,2,0),.47);

      // A butt splice should change continuously and never reveal discarded
      // material. A split that hasn't moved is transparent, even on a tone.
      const joined=await render([raw(clip(a,0,.5),clip(b,.5,.5))]);
      let step=0;
      for(let i=rate*.48;i<rate*.54;i++){
        const x=joined.getChannelData(0);step=Math.max(step,Math.abs(x[i+1]-x[i]));
      }
      check(step<.002,'audible edge '+step);near(val(joined,.5125),.2,.003);
      const overlap=await render([raw(clip(b,0,.4),clip(b,.38,.4))]);
      near(val(overlap,.39),.3,.001);
      const tone=source(t=>.4*Math.sin(2*Math.PI*440*t),t=>.2*Math.sin(2*Math.PI*660*t));
      const cut=await render([raw(clip(tone,0,.36),clip(tone,.36,.64,{offset:.36}))]);
      const one=await render([raw(clip(tone,0,1))]);
      check(cut.getChannelData(0).every((v,i)=>v===one.getChannelData(0)[i]),'transparent split');
      const pitches=[];
      for(const duration of [.64,1.6]){
        const fitted=await render([raw(clip(tone,0,duration,{sourceDuration:1}))]);
        near(fitted.duration,duration);
        for(const [c,hz] of [[0,440],[1,660]]){
          let n=0;
          const x=fitted.getChannelData(c);
          for(let i=1;i<x.length;i++)if(x[i]>=0&&x[i-1]<0)n++;
          pitches.push(n/duration);near(n/duration,hz,4);
          near(peak(fitted,0,duration,c),c?.2:.4,.003);
        }
      }

      // Saved score-only passages created by previous versions get
      // neutral previews. No obsolete style overrides a recorded clip.
      const notes=[.5,5.1,8].map((start,i)=>({start,duration:.48,midi:60+i*4}));
      const silence=source(()=>0,null,10);
      const target=Cuts.source({title:'Room',audioId:silence,audioLength:10,notes});
      const punch={...target,style:'legacy',clips:[
        clip(silence,0,5),{style:'legacy',start:5,duration:1},clip(silence,6,4,{offset:6})]};
      const patched=await render([punch]);
      near(patched.duration,10);
      check(peak(patched,0,5.09)===0 && peak(patched,5.1,5.6)>.01 && peak(patched,6.1,10)===0,'legacy score punch');
      const excerpt=await render([punch],{from:5.24,to:5.5});
      check(peak(excerpt,0,.2)>.001,'held note across selection');
      const pasted=Cuts.edit(target,5,5.6,raw(clip(a,0,.5,{offset:.5})),'fit',{gain:.5});
      const repaired=await render([pasted]);
      near(val(repaired,4.8),0);near(val(repaired,5.3),.1);near(val(repaired,5.3,1),.2);near(val(repaired,5.7),0);
      const rest=await render([Cuts.edit(pasted,6,10,null,'silence')]);
      near(rest.duration,10);near(peak(rest,6,10),0);
      const before=reads[silence];
      const forced=await render([punch],{scoreOnly:true});
      check(peak(forced,.5,.9)>.01 && peak(forced,8,8.4)>.01 && reads[silence]===before,'force score');
      const orchestra=await render([{style:'legacy',notes},{notes,volume:.4}]);
      check(peak(orchestra,0,.49)===0 && peak(orchestra,.5,.85)>.01,'leading rest');
      const held=await render([{notes:[{midi:60,start:17.8,duration:1}]}]);
      check(peak(held,17.95,18)>.01 && peak(held,18,18.05)>.01,'held note across render blocks');
      const hits=await render([{style:'pure',mode:'percussion',notes:[{start:.1},{start:.5}]}]);
      near(hits.duration,.6);check(peak(hits,.5,.59)>.01,'percussion in a melodic project');

      function amplitude(buffer,frequency,start,stop,channel=0){
        const x=buffer.getChannelData(channel),lo=Math.round(start*rate),hi=Math.round(stop*rate);
        let real=0,imag=0;
        for(let i=lo;i<hi;i++){
          const phase=2*Math.PI*frequency*i/rate;
          real+=x[i]*Math.cos(phase);imag+=x[i]*Math.sin(phase);
        }
        return 2*Math.hypot(real,imag)/(hi-lo);
      }
      const dry=raw(clip(tone,0,1));
      const neutral=await render([{...dry,style:'legacy',pan:0,eq:{low:10,mid:-5,high:7}}]);
      for(const c of [0,1])check(neutral.getChannelData(c).every((v,i)=>v===one.getChannelData(c)[i]),'neutral controls must bypass');
      const left=await render([{...dry,pan:-1}]);
      near(peak(left,0,1,1),0);near(amplitude(left,440,.2,.8),.4/Math.SQRT2);
      near(amplitude(left,660,.2,.8),.2/Math.SQRT2);
      const shifted=await render([{...raw(clip(b,0,1)),pan:.5}]);
      near(val(shifted,.2)**2+val(shifted,.2,1)**2,2*.3**2);
      check(val(shifted,.2,1)>val(shifted,.2),'moving right');
      check(!ProjectMix.tune,'no local pitch repair is exposed');
      let requested=false;
      await render([main],{progress:n=>{if(n>.1)requested=true;},cancelled:()=>requested})
        .then(()=>{throw Error('ignoring mid-render cancellation');},err=>check(err.name==='AbortError','mid-render cancellation'));
      for(const [tracks,opts,error] of [
        [[raw(clip('unavailable',0,1))],{},/missing/],
        [[main],{from:2,to:1},/duration/],
        [[main],{cancelled:()=>true},/cancelled/],
        [[raw(clip(a,0,1,{offset:10}))],{},/beyond/]
      ]){
        let failed;
        try{await render(tracks,opts);}catch(err){failed=err;}
        check(failed&&error.test(failed.message),'expected '+error);
        if(opts.cancelled)check(failed.name==='AbortError','cancellation name');
      }
      return {largestSpliceStep:step,fittedHz:pitches};
    });
    assert.deepEqual(errors,[]);
    console.log('Project mixer passed stereo splices, overdubs, solo, mute, levels, pan, source reuse, selection, timing, legacy clip compatibility and error checks.',result);
  }finally{await browser.close();}
}
run().catch(err=>{console.error(err);process.exitCode=1;});
