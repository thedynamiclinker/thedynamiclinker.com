// The score is immutable. Both live playback and offline export schedule this
// same set of events. Sample banks are generated locally per audio context.
(function(root) {
  'use strict';
  var styles=[
    {id:'piano',name:'Studio piano',description:'Warm piano with a soft pedal, ringing strings and a light hammer attack.'},
    {id:'acoustic',name:'Acoustic guitar',description:'Fingerpicked strings with a warm wooden resonance.'},
    {id:'jazz',name:'Swing trio',description:'Swung piano, syncopated chords, walking bass and brushed drums.'},
    {id:'chamber',name:'Chamber orchestra',description:'Bowed strings, flute and cello harmony that follow your phrasing.'},
    {id:'dusk',name:'Analog synth',description:'A rounded lead over a slow pad and a pulsing arpeggio.'},
    {id:'strings',name:'Bowed strings',description:'A small string section with gentle vibrato.'},
    {id:'flute',name:'Solo flute',description:'An airy wind instrument that follows the melody.'},
    {id:'bass',name:'Upright bass',description:'A low, rounded pluck for individual bass lines.'}
  ];
  var tau=2*Math.PI;
  function clamp(v,min,max) {return Math.max(min,Math.min(v,max));}
  function pc(k) {return (k%12+12)%12;}
  function near(pitch,center) {return center+pc(pitch-center+6)-6;}
  function hz(m) {return 440*Math.pow(2,(m-69)/12);}
  function drum(name) {return /^(kick|brush|hat|ride|wood|rim|tom|clap)$/.test(name);}
  function random(seed) {
    return function(){seed=(seed*16807)%2147483647;return seed/2147483647;};
  }

  // Duration-weighted key profiles with a small preference for the opening
  // and closing tones. Retain minor dominant options for a raised leading tone.
  function chords(notes) {
    var profiles=[[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],
      [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17]];
    var best=-Infinity,root=0,minor=false,weights=[0,0,0,0,0,0,0,0,0,0,0,0];
    notes.forEach(function(n,i){
      weights[pc(n.midi)]+=Math.min(1,n.duration)+(i===0?0.18:0)+(i===notes.length-1?0.25:0);
    });
    profiles.forEach(function(profile,m){
      for (var k=0;k<12;k++) {
        var v=0;
        for (var j=0;j<12;j++) v+=weights[j]*profile[pc(j-k)];
        if (k===pc(notes[0].midi)) v+=1.5;
        if (k===pc(notes[notes.length-1].midi)) v+=1.9;
        if (v>best) {best=v;root=k;minor=!!m;}
      }
    });
    var scale=minor?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11];
    var list=scale.map(function(a,i) {
      return {root:pc(root+a),tones:[0,2,4,6].map(function(j){return pc(scale[(i+j)%7]-a);})};
    });
    if (minor) list.push({root:pc(root+7),tones:[0,4,7,10]});
    return list;
  }

  // Score candidate chords every two beats. A short passing note matters less
  // than a held or accented one. Backtracking avoids chasing every melody note.
  function harmony(notes,beat,end) {
    var options=chords(notes), cells=[], span=beat*2;
    for (var i=0;i<Math.ceil(end/span);i++) cells.push({weight:[],items:[],time:i*span});
    notes.forEach(function(n) {
      var stop=n.start+n.duration;
      for (var i=Math.floor(n.start/span);i<cells.length && i*span<stop;i++) {
        var cell=cells[i],duration=Math.min(stop,cell.time+span)-Math.max(n.start,cell.time);
        cell.items.push({midi:n.midi,weight:duration/beat*(n.start<cell.time+beat*0.15?1.35:1)});
      }
    });
    var last;
    cells.forEach(function(cell,i){
      cell.path=[];
      cell.weight=options.map(function(chord,id){
        var value=id===0?(i===0 || i===cells.length-1?0.7:0.16):0;
        if (chord.tones[2]===6) value-=0.8;
        cell.items.forEach(function(n){
          var distance=pc(n.midi-chord.root), pos=chord.tones.indexOf(distance);
          var cost=pos>=0?[1.25,1.2,0.95,0.35][pos]:distance===2||distance===9?0.03:-0.8;
          value+=n.weight*cost;
        });
        if (!last) return value;
        var high=-Infinity;
        options.forEach(function(prev,j){
          var move=pc(chord.root-prev.root);
          var result=last.weight[j]+(move===5?0.22:move===0?0.18:move===7?0.04:-0.14);
          if (result>high) {high=result;cell.path[id]=j;}
        });
        return value+high;
      });
      last=cell;
    });
    var id=last.weight.indexOf(Math.max.apply(null,last.weight));
    for (i=cells.length-1;i>=0;i--) {
      cells[i].chord=options[id];
      id=cells[i].path[id];
    }
    return cells;
  }

  function arrange(notes,bpm,styleId,mode) {
    var events=[],duration=0,lines=[],beat=60/clamp(+bpm||100,40,260);
    var percussion=mode==='percussion', jazz=styleId==='jazz', chamber=styleId==='chamber';
    var synth=styleId==='dusk',acoustic=styleId==='acoustic',duet=mode==='both';
    var rng=random(12907);
    notes.forEach(function(n,index) {
      if (!n || !isFinite(n.start) || (!percussion && !isFinite(n.midi))) return;
      lines.push({index:index,midi:clamp(Math.round(+n.midi||60),12,115),start:+n.start,
        duration:clamp(+n.duration||0.1,0.025,300),part:n.part,instrument:n.instrument});
    });
    if (!lines.length) return {events:[],duration:0};
    lines.sort(function(a,b){return a.start-b.start || a.index-b.index;});
    var origin=lines[0].start, end=0, parts=[];
    if(duet)lines.forEach(function(n){if(parts.indexOf(n.part)<0)parts.push(n.part);});
    function swing(t) {
      if (!jazz) return t;
      var b=t/beat,whole=Math.floor(b),f=b-whole;
      // At quick tempos eighths are more even. Downbeats stay on the grid.
      var middle=clamp(0.68-0.13*(0.55-beat),0.56,2/3);
      return (whole+(f<0.5?2*f*middle:middle+2*(f-0.5)*(1-middle)))*beat;
    }
    function add(instrument,midi,t,length,volume,pan,index) {
      var release=instrument==='strings'?0.26:instrument==='pad'?0.44:
        instrument==='piano'?0.32:instrument==='guitar'?0.18:drum(instrument)?0.06:0.12;
      var event={instrument:instrument,midi:midi,start:Math.max(0,t),duration:Math.max(0.024,length),
        velocity:volume,pan:pan,release:release,index:index==null?-1:index};
      events.push(event);
      duration=Math.max(duration,event.start+event.duration+release);
    }
    lines.forEach(function(n,i){
      n.start-=origin;
      end=Math.max(end,n.start+n.duration);
      var start=swing(n.start),length=swing(n.start+n.duration)-start;
      var pulse=n.start/beat,b=Math.round(pulse),down=Math.abs(pulse-b)<0.12;
      var accent=down?(b%4===0?1.07:1):0.90;
      var phrase=accent*(0.97+0.06*rng()+0.045*Math.sin(pulse*0.79));
      if (percussion) {
        var name=styleId==='bass'?'tom':styleId==='strings'?'brush':styleId==='flute'?'hat':jazz?(down&&b%2?'brush':'ride'):chamber?(down?'tom':'rim'):
          synth?(down?(b%2?'clap':'kick'):'hat'):acoustic?(down?'rim':'wood'):'wood';
        add(name,n.midi,start,name==='ride'?0.4:0.17,phrase*0.38,0,n.index);
        return;
      }
      var position=parts.indexOf(n.part), second=duet && position>0;
      var level=phrase*(duet?(second?0.65:0.86)*Math.sqrt(2/Math.max(2,parts.length)):1);
      level*=chamber?0.205:synth?0.205:jazz?0.30:0.365;
      var pan=duet?(parts.length>2?0.42-position*0.84/(parts.length-1):(second?-0.26:0.18)):clamp((n.midi-62)/90,-0.22,0.22);
      var name=acoustic?'guitar':jazz?'keys':chamber?(second?'strings':'flute'):
        synth?(second?'pad':'lead'):'piano';
      if (duet && chamber && n.instrument==='flute') name='flute';
      if (duet && chamber && /^(cello|violin|bass)$/.test(n.instrument)) name='strings';
      if (styleId==='flute' || styleId==='strings' || styleId==='bass') {
        name=styleId;
        level*=styleId==='flute'?0.57:styleId==='strings'?0.84:1;
      }
      var articulation=jazz?0.79:chamber||name==='strings'?1.02:acoustic||name==='bass'?0.88:0.97;
      add(name,n.midi,start,length*articulation,level,pan,n.index);
      if (chamber && !second) add('strings',n.midi,start+0.019,length*1.01,0.145*phrase,-0.21);
    });
    if (!percussion && (jazz || chamber || synth)) {
      var cells=harmony(lines,beat,end);
      var softness=duet?0.58:1;
      cells.forEach(function(cell,i) {
        if (!cell.items.length) return;
        var c=cell.chord, root=c.root,t=c.tones, bass=near(root,39), start=cell.time;
        var next=cells[i+1],last=!next || !next.items.length;
        var middle=cell.items.reduce(function(sum,n){return sum+n.midi;},0)/cell.items.length;
        var center=clamp(Math.round(middle-9),50,58);
        // Avoid half-step rubs between the sustained accompaniment and a
        // prominent melody tone in the same register.
        function inner(pitch) {
          return !cell.items.some(function(n){return n.weight>0.29 && Math.abs(n.midi-pitch)<=1;});
        }
        function aux(name,midi,pulse,beats,vol,pan) {
          var t=swing(start+pulse*beat)+0.009*rng(),remaining=swing(end)-t;
          if (remaining<0.04 || pulse>=2) return;
          add(name,midi,t,Math.min(remaining,beat*beats),vol*softness,pan);
        }
        if (jazz) {
          var destination=next?near(next.chord.root,39):bass;
          var walk=last||i%2===0 ? near(root+t[2],bass+3) : destination+(destination>=bass?-1:1);
          aux('bass',bass,0,0.83,0.285,-0.12);
          aux('bass',walk,1,0.8,0.24,-0.12);
          var comp=i%2?0.5:0;
          [1,3].forEach(function(degree,j){
            var key=near(root+t[degree],center+j*4);
            if (inner(key)) aux('keys',key,comp+j*0.013,0.65,0.132,0.22);
          });
          aux('ride',60,0,0.72,0.14,0.34);
          aux('ride',60,1,0.45,0.165,0.34);
          aux('ride',60,1.5,0.31,0.113,0.34);
          aux('brush',60,1,0.29,0.19,-0.24);
          aux('kick',48,0,0.3,0.14,0);
        } else if (chamber) {
          aux('strings',bass,0,2.03,0.16,-0.18);
          [1,2].forEach(function(degree,j) {
            var key=near(root+t[degree],center+j*5);
            if (inner(key)) aux('strings',key,0.018+j*0.012,1.98,0.095,j?0.54:-0.48);
          });
        } else {
          aux('pad',bass,0,1.98,0.165,0.05);
          for (var k=0;k<4;k++) {
            var tone=near(root+t[[0,2,1,2][k]],center+3);
            if (!inner(tone)) tone-=12;
            aux('bell',tone,k*0.5,0.44,0.128,k%2?0.42:-0.42);
          }
        }
      });
    }
    events.sort(function(a,b){return a.start-b.start || b.index-a.index;});
    return {events:events,duration:duration+0.36};
  }

  // One mechanically generated sample per instrument and key per context.
  // Playback uses a single source so long arrangements can be exported on a phone.
  var banks=new WeakMap();
  function sample(ac,name,midi) {
    var bank=banks.get(ac);
    if (!bank) {bank=Object.create(null);banks.set(ac,bank);}
    var percussive=drum(name);
    if (percussive) midi=60;
    var id=name+midi;
    if (bank[id]) return bank[id];
    var rate=Math.min(24000,ac.sampleRate),f=hz(midi),rng=random(midi*53+name.charCodeAt(0)*17);
    var held=/^(strings|flute|pad|lead)$/.test(name);
    var size=Math.round(rate*(percussive?0.57:held?1.55:2.3));
    var buf=ac.createBuffer(1,size,rate), x=buf.getChannelData(0);
    var i,j,h,w,u,d,g,t,low=0,peak=0;
    // Damped second-order resonator, initialized with a strike at a specified phase.
    function partial(freq,amplitude,decay,phase) {
      if (freq>rate*0.45) return;
      var q=Math.exp(-decay/rate),a=2*q*Math.cos(tau*freq/rate),b=q*q;
      var now=amplitude*Math.sin(phase),before=amplitude*Math.sin(phase-tau*freq/rate)/q;
      for (var k=0;k<size;k++) {
        x[k]+=now;
        var next=a*now-b*before;before=now;now=next;
      }
    }
    if (name==='piano' || name==='keys') {
      // Stiff strings stretch upper partials. Two slightly mistuned strings
      // beat together, while the high partials decay faster after hammer contact.
      var bright=name==='keys',stiff=0.00013*Math.pow(f/320,0.72);
      for (h=1;h<=18 && f*h<rate*0.46;h++) {
        var harmonic=h*f*Math.sqrt((1+stiff*h*h)/(1+stiff));
        g=Math.sin(Math.PI*h/8.7)*Math.pow(h,bright?-1.08:-1.30);
        d=(bright?1.6:0.95)+0.0012*f+0.09*h*h;
        partial(harmonic,g,d,0.25*h);
        if (h<8)partial(harmonic*1.00145,0.46*g,d*1.14,0.31*h);
      }
      for (i=0;i<rate*0.03;i++) {
        low+=0.41*(2*rng()-1-low);
        x[i]+=0.12*low*Math.exp(-i/(rate*0.007));
      }
    } else if (name==='guitar' || name==='bass') {
      // Fractional-delay Karplus–Strong string. Pick position controls the
      // comb of missing partials and fret length sets the loop delay.
      var bass=name==='bass', delay=rate/f-0.5;
      var period=Math.max(2,Math.floor(delay)), frac=delay-period;
      var pick=Math.max(1,Math.round(period*(bass?0.26:0.16)));
      var damping=Math.exp(-(bass?3.7:1.55)/f);
      var excite=new Float32Array(period);
      for (i=0;i<period;i++) {
        low+=(bass?0.11:0.44)*(2*rng()-1-low);
        excite[i]=low;
      }
      for (i=0;i<period;i++) x[i]=0.56*(excite[i]-excite[(i+pick)%period]);
      for (i=period;i<size;i++) {
        j=i-period;
        x[i]=0.5*damping*((1-frac)*x[j]+(x[j-1]||0)+frac*(x[j-2]||0));
      }
      partial(f,bass?0.83:0.47,bass?3.45:1.75,0.37);
      partial(f*2.001,bass?0.29:0.17,bass?6.2:3.45,0.81);
      partial(bass?89:103,0.14,28,0);
      partial(bass?164:191,0.11,42,0.4);
    } else if (name==='bell') {
      partial(f,1,3.1,0);
      partial(2.009*f,0.24,7.2,0.3);
      partial(3.98*f,0.28,10,0.3);
    } else if (held) {
      // Band-limited wavetable with independent bow tuning, vibrato and drift.
      var flute=name==='flute', bow=name==='strings',pad=name==='pad';
      var table=new Float32Array(1024);
      for (h=1;h<=(bow?28:12) && h*f<rate*0.43;h++) {
        g=flute?[0,1,0.29,0.145,0.046,0.024,0.011][h]||0 :
          bow?(h%2?1:0.82)*Math.pow(h,-1.03) :
          pad?1/Math.pow(h,1.63):(h%2?1:0.26)/Math.pow(h,1.44);
        var angle=rng()*0.8,increment=tau*h/1024,acc=2*Math.cos(increment);
        var v0=g*Math.sin(angle-increment),v1=g*Math.sin(angle);
        for (j=0;j<1024;j++) {
          table[j]+=v1;
          var v2=v1*acc-v0;v0=v1;v1=v2;
        }
      }
      var count=flute?1:bow?3:2;
      for (var voice=0;voice<count;voice++) {
        var pos=voice?rng()*1024:0, detune=voice===0?1:voice===1?1.004:0.996;
        var delta=1024*f*detune/rate;
        var vib=(flute?5.05:bow?5.65:0.68)+rng()*0.54;
        var depth=flute?0.0031:bow?0.0042:0.0017;
        increment=tau*vib/rate;acc=2*Math.cos(increment);
        v0=depth*Math.sin(voice*0.8-increment);v1=depth*Math.sin(voice*0.8);
        for (i=0;i<size;i++) {
          t=i/rate;j=pos|0;u=pos-j;
          x[i]+=((1-u)*table[j]+u*table[(j+1)&1023])*(voice===0?1:0.61);
          pos+=delta*(1+Math.min(1,t*4.2)*v1);
          v2=v1*acc-v0;v0=v1;v1=v2;
          if (pos>=1024) pos-=1024;
        }
      }
      if (flute || bow) {
        for (i=0;i<size;i++) {
          var air=2*rng()-1;
          low+=0.29*(air-low);
          x[i]+=(air-low)*(0.017+0.034*Math.exp(-i/(rate*0.08)));
        }
      }
    } else {
      // Distinct percussion excitations, including a downward-pitched kick
      // and an irregular cluster of brush or clap strikes.
      var decay=name==='ride'?6:name==='hat'?34:name==='clap'?22:16;
      for (i=0;i<size;i++) {
        t=i/rate; w=rng()*2-1;low+=0.46*(w-low);
        if (name==='kick' || name==='tom') {
          var pitch=name==='tom'?113:51;
          x[i]=Math.sin(tau*(pitch*t+2.4*(1-Math.exp(-45*t))))*Math.exp(-15*t)+0.11*w*Math.exp(-100*t);
        } else if (name==='wood' || name==='rim') {
          x[i]=(Math.sin(tau*(name==='wood'?630:405)*t)+0.47*Math.sin(tau*1249*t)+0.62*w)*Math.exp(-39*t);
        } else {
          var burst=name==='clap' && t<0.055 ? 0.18+0.82*Math.pow(Math.cos(202*t),4):1;
          x[i]=(name==='brush'?low:w-low)*Math.exp(-decay*t)*burst;
        }
      }
      if (name==='ride') {
        partial(3472,0.17,6,0);
        partial(5340,0.12,4.5,0);
        partial(7307,0.075,5.7,1);
      }
    }
    // Subtle early reflections and a short equal-power crossfade across a
    // held sample's loop boundary. Plucked samples decay naturally.
    if (!percussive) {
      var lag=Math.round(rate*(held?0.036:0.019));
      for (i=lag;i<size;i++) x[i]+=0.115*x[i-lag];
    }
    var loop=Math.round(0.35*rate);
    if (held) {
      var countFade=Math.round(0.085*rate);
      for (i=0;i<countFade;i++) {
        var p=i/countFade*Math.PI*0.5;
        x[size-countFade+i]=Math.cos(p)*x[size-countFade+i]+Math.sin(p)*x[loop-countFade+i];
      }
    }
    for (i=0;i<size;i++) peak=Math.max(peak,Math.abs(x[i]));
    for (i=0;i<size;i++) {
      x[i]/=peak||1;
      if (!held && i>size-rate*0.03) x[i]*=(size-i)/(rate*0.03);
    }
    bank[id]={buffer:buf,loop:held?loop/rate:0};
    return bank[id];
  }

  // A single short stereo room per output bus, shared by every instrument.
  // The direct sound always goes to the user's bus, keeping Stop immediate.
  var rooms=new WeakMap();
  function room(ac,output) {
    if (rooms.has(output)) return rooms.get(output);
    var fx=ac.createConvolver(),rate=ac.sampleRate,rand=random(5089);
    var ir=ac.createBuffer(2,Math.floor(rate*0.34),rate);
    for (var c=0;c<2;c++) {
      var x=ir.getChannelData(c),energy=0,state=0;
      for (var k=Math.floor(rate*0.016);k<x.length;k++) {
        state+=0.53*(rand()*2-1-state);
        x[k]=state*Math.exp(-12*k/rate);
        energy+=x[k]*x[k];
      }
      var scale=0.19/Math.sqrt(energy);
      for (k=0;k<x.length;k++) x[k]*=scale;
    }
    fx.normalize=false;fx.buffer=ir;fx.connect(output);
    rooms.set(output,fx);return fx;
  }

  function sound(ac,output,event,when,speed) {
    var s=sample(ac,event.instrument,event.midi), node=ac.createBufferSource();
    var env=ac.createGain(), name=event.instrument;
    node.buffer=s.buffer;
    if (s.loop) {node.loop=true;node.loopStart=s.loop;node.loopEnd=s.buffer.duration;}
    var length=event.duration/(speed||1), release=event.release;
    var attack=Math.min(length*0.42,name==='pad'?0.16:name==='strings'?0.085:
      name==='flute'?0.031:name==='lead'?0.015:0.0025);
    var amp=event.velocity, stop=when+length+release;
    env.gain.setValueAtTime(0,when);
    env.gain.linearRampToValueAtTime(amp,when+attack);
    env.gain.linearRampToValueAtTime(amp*(s.loop?0.87:1),when+length);
    env.gain.exponentialRampToValueAtTime(amp*0.095,when+length+release*0.62);
    env.gain.linearRampToValueAtTime(0,stop);
    node.connect(env);
    if (ac.createConvolver) env.connect(room(ac,output));
    if (event.pan && ac.createStereoPanner) {
      var pan=ac.createStereoPanner();pan.pan.value=event.pan;env.connect(pan);pan.connect(output);
    } else env.connect(output);
    node.start(when);node.stop(stop+0.005);
    return node;
  }

  var Ensemble={styles:styles,arrange:arrange,sound:sound};
  if (typeof module==='object' && module.exports) module.exports=Ensemble;
  else root.Ensemble=Ensemble;
}(this));
