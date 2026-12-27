// Replace the sound of recorded strikes while retaining their timing and accents.
// Synthesized locally, with no changes to the recording or its notation.
(function(root){
  'use strict';
  var tau=2*Math.PI;
  var lengths={hat:.21,openHat:1.04,kick:.68,snare:.49,ride:1.85,tom:.94,clap:.42,brush:.58,rim:.23,
    bass:1.55,guitar:1.85,piano:2.4,strings:1.28};
  var defaults={bass:40,guitar:52,piano:60,strings:55};
  function clamp(x,lo,hi){return Math.max(lo,Math.min(hi,x));}
  function ramp(x){x=clamp(x,0,1);return x*x*(3-2*x);}
  function number(v,fallback){return v!=null && isFinite(+v)?+v:fallback;}

  // Two-pole Butterworth filters keep the stick attack, wires and cymbal
  // wash in different registers at both phone and studio sample rates.
  function filter(rate,hz,high){
    var w=tau*Math.min(.46,hz/rate),c=Math.cos(w),a=Math.sin(w)*Math.SQRT1_2;
    var b=(high?1+c:1-c)*.5/(1+a),b1=high?-2*b:2*b;
    var a1=-2*c/(1+a),a2=(1-a)/(1+a),u=0,v=0;
    return function(x){
      var y=b*x+u;
      u=b1*x-a1*y+v;v=b*x-a2*y;
      return y;
    };
  }

  // Four deterministic strikes per instrument vary modal tuning, phase and
  // decay. Cache only the sounds actually played during this render.
  function strike(name,rate,variant,key){
    var seed=12037+variant*50923+name.charCodeAt(0)*3701;
    function random(){seed=seed*16807%2147483647;return seed/2147483647;}
    var x=new Float32Array(Math.ceil(lengths[name]*rate)),attack=.00045;
    var tuning=key?1:1+.012*(random()-.5),ring=.94+.12*random();
    function mode(hz,level,decay){
      hz*=tuning;
      if(hz>=rate*.47)return;
      var w=tau*hz/rate,q=Math.exp(-1/(rate*decay*ring));
      var phase=random()*tau,y=level*Math.sin(phase),last=level*Math.sin(phase-w)/q;
      var a=2*q*Math.cos(w),b=q*q,end=Math.min(x.length,Math.ceil(7*decay*rate));
      for(var i=0;i<end;i++){
        x[i]+=y;var next=a*y-b*last;last=y;y=next;
      }
    }
    function noise(lo,hi,level,decay,delay,rise){
      var hp=filter(rate,Math.min(lo,rate*.34),true),lp=filter(rate,hi,false);
      var start=Math.round((delay||0)*rate),end=Math.min(x.length,start+Math.ceil(7*decay*rate));
      var amp=level*Math.sqrt(rate/44100),q=Math.exp(-1/(rate*ring*decay)),up=Math.max(1,rate*(rise||.00025));
      for(var i=start;i<end;i++){
        x[i]+=amp*ramp((i-start)/up)*lp(hp(2*random()-1));amp*=q;
      }
    }
    function skin(pitch,drop,glide,volume,decay){
      var phase=0,body=tau*pitch*tuning/rate,bend=tau*drop/rate;
      var fall=Math.exp(-1/(rate*glide)),q=Math.exp(-1/(rate*ring*decay));
      for(var i=0;i<x.length;i++){
        phase+=body+bend;bend*=fall;
        x[i]+=Math.sin(phase)*volume;volume*=q;
      }
    }
    var cymbal=name==='ride'||name==='hat'||name==='openHat';
    if(key){
      var base=440*Math.pow(2,(key-69)/12),bass=name==='bass',piano=name==='piano',bow=name==='strings';
      var stiff=piano?.00014*Math.pow(base/260,.75):bass?.00002:.00005;
      attack=bow?.041:piano?.0027:.0017;
      // Damped modes of a plucked or struck string. Contact position
      // sets the comb of weak partials. Stiffer strings stretch the upper
      // partials, and pairs of strings beat slightly against each other.
      for(var h=1;h<=20 && base*h<rate*.46;h++){
        var freq=base*h*Math.sqrt((1+stiff*h*h)/(1+stiff));
        var position=bass?.24:piano?.145:.19;
        var weight=bow?1/Math.pow(h,1.05):Math.sin(Math.PI*position*h)/Math.pow(h,bass?1.42:1.24);
        var decay=bow?9:(bass?.35:piano?.68:.47)/(1+.002*base+.044*h*h);
        mode(freq,weight,decay);
        if(bow || (piano && h<=6))mode(freq*(bow?1.0033:1.0012),weight*(bow?.61:.47),decay*.86);
        if(bow)mode(freq*.9976,weight*.43,decay);
      }
      if(bow)noise(1100,7300,.092,2,.001,.035);
      else{
        noise(bass?620:1650,7600,bass?.095:.16,.009);
        if(!bass && !piano){mode(111,.083,.046);mode(209,.064,.039);}
      }
    }else if(cymbal){
      var ride=name==='ride',closed=name==='hat',scale=Math.min(1,rate/27000);
      // Inharmonic clusters beat against one another. Upper modes decay
      // faster than the lower ringing plate. A short stick click leads it.
      var low=ride?1050:closed?3650:3010;
      var life=ride?.37:closed?.032:.205;
      for(var k=0;k<36;k++){
        var f=low*Math.pow(12300/low,(k+random())/36);
        mode(f*scale,.054+.066*random(),life*(.73+.49*random())*(1.18-.54*f/12300));
      }
      mode(5520*scale,.33,.005);mode(7927*scale,.20,.0037);
      noise(3700*scale,14900*scale,1.18,closed?.023:.052);
      noise((ride?1900:4500)*scale,12400*scale,closed?.47:.72,life*.83,.001,.003);
      if(ride){
        mode(617,.13,.34);mode(987,.26,.44);mode(1531,.19,.28);
        mode(2361,.28,.093);mode(3274,.20,.135);
      }
    }else if(name==='kick'){
      attack=.0012;
      skin(52,152,.023,1,.137);mode(87,.15,.068);mode(114,.11,.050);
      noise(1300,5600,.52,.0054);mode(2942,.10,.003);
    }else if(name==='tom'){
      skin(118,69,.037,.82,.195);mode(187,.35,.18);mode(231,.22,.102);
      mode(314,.14,.105);mode(441,.13,.076);mode(626,.14,.034);
      noise(670,6300,.47,.013);
    }else if(name==='snare'){
      skin(185,92,.011,.68,.078);mode(317,.35,.068);mode(482,.27,.045);
      mode(861,.18,.029);mode(2224,.17,.015);
      noise(800,9500,1.19,.074,.001,.0018);noise(3400,12000,.92,.030);
    }else if(name==='clap'){
      // A handclap is several closely spaced transients and a diffuse tail.
      for(var j=0;j<4;j++)noise(650,5500,1.24,.0037,j*.0078+(j?random()*.0018:0));
      noise(720,4400,.65,.062,.025,.002);
      noise(1650,8700,.32,.045,.020);
    }else if(name==='brush'){
      attack=.002;
      noise(540,8800,.63,.102,0,.006);noise(2800,11500,.42,.061);
      for(var h=0;h<17;h++)noise(1500,7500,.18,.006,random()*.12);
    }else{
      mode(712,.35,.023);mode(1159,.63,.035);mode(1783,.44,.022);
      mode(2491,.36,.018);mode(3550,.29,.009);mode(4895,.15,.011);
      noise(1210,9500,.79,.008);
    }
    var peak=1e-9,i;
    for(i=0;i<x.length;i++){
      x[i]*=ramp(i/(attack*rate))*(bow?1:ramp((x.length-1-i)/(.013*rate)));
      peak=Math.max(peak,Math.abs(x[i]));
    }
    if(bow){
      // Blend into a sustained loop without restarting the bow attack.
      var loop=Math.round(.46*rate),fade=Math.round(.073*rate);
      for(i=0;i<fade;i++){
        var blend=ramp(i/fade),j=x.length-fade+i;
        x[j]=x[j]*(1-blend)+x[loop-fade+i]*blend;
      }
    }
    for(i=0;i<x.length;i++)x[i]/=peak;
    return x;
  }

  // Estimate the strength and stereo position of the impact, subtracting
  // the energy just before it so steady room noise does not set the accents.
  function measure(hit,next,src,rate){
    var start=Math.max(0,hit.at-Math.round(.002*rate));
    var stop=Math.min(next,hit.at+Math.round(.047*rate));
    var before=Math.max(0,start-Math.round(.034*rate));
    hit.level=0;hit.channels=[];
    for(var c=0;c<src.length;c++){
      var input=src[c],energy=0,floor=0,peak=0,i;
      for(i=before;i<start;i++)floor+=input[i]*input[i];
      for(i=start;i<stop;i++){
        var v=input[i];peak=Math.max(peak,Math.abs(v));energy+=v*v;
      }
      var rms=Math.sqrt(Math.max(0,energy/(stop-start)-.8*floor/Math.max(1,start-before)));
      var level=.74*rms+.26*peak;
      hit.channels.push(level);hit.level=Math.max(hit.level,level);
    }
  }

  function render(ac,input,notes,options){
    return new Promise(function(resolve,reject){
      var o=options||{},name=o.drum,rate=input.sampleRate,n=input.length,count=input.numberOfChannels;
      var from=clamp(Math.round(number(o.from,0)*rate),0,n),to=clamp(Math.round(number(o.to,n/rate)*rate),0,n);
      var mix=clamp(number(o.mix,1),0,1),gain=clamp(number(o.gain,1),.5,2);
      function check(){
        if(o.cancelled && o.cancelled()){
          var e=Error('Drum replacement cancelled.');e.name='AbortError';throw e;
        }
      }
      check();
      if(name!=='kit' && !Object.prototype.hasOwnProperty.call(lengths,name))throw Error('Choose a drum sound or instrument first.');
      var melodic=Object.prototype.hasOwnProperty.call(defaults,name),pitches=o.pitches||[];
      if(!Array.isArray(pitches) || pitches.some(function(key){
        return typeof key!=='number' || key!==Math.floor(key) || key<28 || key>88;
      }))throw Error('Use whole MIDI pitches from 28 to 88.');
      // The percussion tracker uses MIDI 60 as its notation placeholder.
      var percussion=o.percussion==null?(notes||[]).every(function(n){
        return !n || n.midi==null || (n.midi===60 && n.duration<=.101);
      }):o.percussion;
      var hits=[];
      (notes||[]).forEach(function(note,i){
        if(!note || typeof note.start!=='number' || !isFinite(note.start))return;
        var at=Math.round(note.start*rate);
        if(at>=from && at<to)hits.push({at:at,variant:i%4,note:note});
      });
      hits.sort(function(a,b){return a.at-b.at;});
      hits=hits.filter(function(h,i){return !i || h.at!==hits[i-1].at || (melodic && !percussion && h.note.midi!==hits[i-1].note.midi);});
      if(!hits.length)throw Error('No hits in this section. Select a passage with taps or record in percussion mode.');
      var following=to;
      for(var k=hits.length-1;k>=0;k--){
        if(k+1<hits.length && hits[k+1].at>hits[k].at)following=hits[k+1].at;
        hits[k].next=following;
      }
      var out=ac.createBuffer(count,n,rate),src=[],dst=[],bank=[];
      for(var c=0;c<count;c++){
        var a=input.getChannelData(c),b=out.getChannelData(c);
        src.push(a);dst.push(b);
        if(from)b.set(a.subarray(0,from));
        if(to<n)b.set(a.subarray(to),to);
      }
      if(o.onProgress)o.onProgress(0);
      var index=0,stage=0,reference=0,peak=0,pos=from,channel=0;
      function sample(voice,variant,key){
        var id=voice+'-'+(key||variant);
        for(var i=0;i<bank.length;i++)if(bank[i].id===id)return bank[i].sound;
        if(bank.length>=6)bank.shift();
        var sound=strike(voice,rate,key?key%4:variant,key);
        bank.push({id:id,sound:sound});
        return sound;
      }
      function add(hit,voice,amount){
        var note=hit.note,key=null,bow=voice==='strings';
        if(melodic){
          key=pitches.length?pitches[index%pitches.length]:!percussion && note.midi>0?
            clamp(Math.round(note.midi),28,88):defaults[voice];
        }
        var sound=sample(voice,hit.variant,key),loop=Math.round(.46*rate);
        var end=bow?to:Math.min(to,hit.at+sound.length);
        var release=melodic?(bow?.097:.057):.009;
        if(melodic){
          var hold=!percussion && note.duration>0?note.duration:Math.min(.77,(hit.next-hit.at)/rate);
          end=Math.min(end,hit.at+Math.round((hold+release)*rate));
        }else if(voice==='hat'||voice==='openHat')end=Math.min(end,hit.next+Math.round(.012*rate));
        var level=amount*(reference>0?.20+.57*Math.pow(Math.min(1.25,hit.level/reference),.68):.72);
        var fade=Math.min((end-hit.at)/2,release*rate);
        for(var c=0;c<count;c++){
          var volume=level*(hit.level?hit.channels[c]/hit.level:1),ch=dst[c];
          for(var i=hit.at,j=0;i<end;i++,j++){
            if(j===sound.length)j=loop;
            var wet=volume*sound[j];
            if(i>=end-fade)wet*=ramp((end-1-i)/fade);
            ch[i]+=wet;
          }
        }
      }
      function step(){
        if(stage<2){
          var hit=hits[index];
          if(stage===0)measure(hit,hit.next,src,rate);
          else if(name==='kit'){
            add(hit,'hat',index%2?.79:.38);
            if(index%2===0)add(hit,index%4===0?'kick':'snare',1);
          }else add(hit,name,1);
          if(++index===hits.length){
            if(!stage){
              var levels=hits.map(function(h){return h.level;}).sort(function(a,b){return a-b;});
              reference=levels[Math.floor(.9*levels.length)]||levels[levels.length-1];
            }
            index=0;stage++;
          }
        }else{
          var original=src[channel],data=dst[channel],stop=Math.min(to,pos+32768),i;
          if(stage===2){
            for(i=pos;i<stop;i++){
              data[i]=gain*(original[i]*(1-mix)+data[i]*mix);
              peak=Math.max(peak,Math.abs(data[i]));
            }
          }else{
            // A single gain for both channels protects stereo balance.
            // Leave every sample outside the requested interval untouched.
            var scale=peak>.97 && (mix || gain!==1)?.97/peak:1;
            var edge=Math.min(.003*rate,(to-from)/3);
            for(i=pos;i<stop;i++){
              var w=Math.min(from?ramp((i-from)/edge):1,to<n?ramp((to-1-i)/edge):1);
              data[i]=original[i]*(1-w)+data[i]*scale*w;
            }
          }
          pos=stop;
          if(pos===to){pos=from;if(++channel===count){channel=0;stage++;}}
        }
      }
      function run(){
        try{
          var start=Date.now();
          do{check();step();}while(stage<4 && Date.now()-start<14);
          var f=stage<2?index/hits.length:(channel+(pos-from)/(to-from))/count;
          if(o.onProgress)o.onProgress((stage+f)/4);
          check();
          if(stage===4)resolve(out);else setTimeout(run,0);
        }catch(err){reject(err);}
      }
      run();
    });
  }
  var api={render:render};
  if(typeof module==='object' && module.exports)module.exports=api;
  else root.DrumFix=api;
}(this));
