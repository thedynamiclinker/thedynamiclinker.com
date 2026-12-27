// Score-guided processing of the recorded waveform. Only a few frames of
// spectral history are retained. The input AudioBuffer is never written to.
(function (root) {
  'use strict';
  var tau = Math.PI * 2;
  function clamp(x,a,b) { return Math.max(a,Math.min(b,x)); }
  function ramp(x) { x=clamp(x,0,1); return x*x*(3-2*x); }
  function hz(midi) { return 440*Math.pow(2,(midi-69)/12); }
  function end(n) { return n.start+n.duration; }
  function valid(n) { return n && n.midi>=1 && n.midi<=127 && isFinite(n.start) && n.duration>0 && isFinite(n.duration); }

  // A replacement may split one source note or span several. Follow the
  // recorded intervals even when a previous edit has moved the score.
  function edits(raw,notes,o) {
    var list=[],used=[];
    if (!o.pitch && !o.timing) return list;
    notes.forEach(function(n,i) {
      if (!valid(n)) return;
      var id=n.sourceIndex==null ? i : n.sourceIndex;
      var src=raw[id];
      var s=n.sourceStart==null ? (valid(src)?src.start:n.start) : +n.sourceStart;
      var e=n.sourceEnd==null ? (valid(src)?end(src):end(n)) : +n.sourceEnd;
      if (!(e>s)) return;
      var factor=o.timing ? clamp(n.duration/(e-s),0.125,8) : 1;
      function add(r,a,b,key) {
        if (b-a<0.003) return;
        used[key]=true;
        var t=o.timing ? n.start+(a-s)*factor : a;
        var semis=o.pitch ? n.midi-r.midi : 0;
        if (!semis && Math.abs(t-a)<0.0001 && Math.abs(factor-1)<0.0001) return;
        list.push({start:a, end:b, target:t, scale:factor, f:hz(r.midi),
          ratio:Math.pow(2,semis/12)});
      }
      if (valid(src) && s>=src.start-0.0001 && e<=end(src)+0.0001) add(src,s,e,id);
      else raw.forEach(function(r,key) {
        var part=n.sourcePart || (src && src.sourcePart);
        if (part && r && r.sourcePart && r.sourcePart!==part) return;
        if (valid(r) && r.start<e && end(r)>s) add(r,Math.max(r.start,s),Math.min(end(r),e),key);
      });
    });
    if (o.pitch) raw.forEach(function(r,i) {
      if (valid(r) && !used[i]) list.push({start:r.start,end:end(r),target:r.start,scale:1,
        f:hz(r.midi),ratio:1,mute:true});
    });
    return list.sort(function(a,b){return a.start-b.start;});
  }

  function transform(size) {
    var sin=new Float64Array(size/2),cos=new Float64Array(size/2),rev=new Uint32Array(size),k;
    for (k=0;k<size;k++) {
      rev[k]=(rev[k>>1]>>1) | ((k&1)*(size>>1));
      if (k<size/2) {sin[k]=Math.sin(tau*k/size);cos[k]=Math.cos(tau*k/size);}
    }
    return function (z,inverse) {
      var re=z.re,im=z.im,i,j,k,t,x,y;
      for (i=0;i<size;i++) {
        j=rev[i];
        if (j>i) {
          t=re[i];re[i]=re[j];re[j]=t;
          t=im[i];im[i]=im[j];im[j]=t;
        }
      }
      for (var half=1;half<size;half*=2) {
        var step=size/(half*2);
        for (i=0;i<size;i+=2*half) {
          for (j=i,k=0;j<i+half;j++,k+=step) {
            var m=j+half,c=cos[k],s=inverse?sin[k]:-sin[k];
            x=re[m]*c-im[m]*s; y=re[m]*s+im[m]*c;
            re[m]=re[j]-x; im[m]=im[j]-y;
            re[j]+=x;im[j]+=y;
          }
        }
      }
    };
  }

  function processor(src,out,rate,raw,notes,o,from,to) {
    var N=512;
    while (N<rate*0.08) N*=2;
    var H=N/4, half=N/2, step=rate/N, dt=H/rate, fft=transform(N);
    var window=new Float32Array(N), k;
    for (k=0;k<N;k++) window[k]=0.5-0.5*Math.cos(tau*k/N);
    function block() { return {re:new Float32Array(N),im:new Float32Array(N)}; }
    var spectrum=block(), changed=block(), history=[];
    var amount=o.noise==null ? 0.8 : clamp(+o.noise||0,0,1);
    // Look ahead for piano sustain so that the mask catches hammer attacks.
    // Other sources use a centered window to follow shorter, changing sounds.
    var piano=!!o.piano, center=piano?1:5;
    var floor=Math.pow(1-amount*0.975,piano ? 4 : 2.5);
    var strength=clamp(amount/0.8,0,1);
    var guide=new Float32Array(half+1), match=new Float32Array(half+1), baseline=new Float32Array(half+1);
    var stable=new Float32Array(half+1), last=new Float32Array(half+1);
    var support=new Float32Array(half+1);
    var change=edits(raw,notes,o);
    var peaks=new Float32Array(half+1);
    var score=raw.filter(valid).map(function(n){return {start:n.start,end:end(n),f:hz(n.midi)};});
    score.sort(function(a,b){return a.start-b.start;});
    var iNote=0,iChange=0,targets=[],active=[];
    var first=Math.max(0,from-half),limit=Math.min(src.length,to+half);
    // Include source frames for attacks moved into the selected region.
    change.forEach(function(c) {
      if (c.target*rate<to && (c.target+(c.end-c.start)*c.scale)*rate>from) {
        first=Math.min(first,Math.floor(c.start*rate)-half);
        limit=Math.max(limit,Math.ceil(c.end*rate)+half);
      }
    });
    var cursor=first=Math.floor(first/H)*H;
    var maxBin=Math.min(half,Math.ceil(12500/step));
    for (k=0;k<11;k++) history.push(block());
    function read(z,at) {
      for (var i=0;i<N;i++) {
        var t=at+i-half;
        z.re[i]=t>=0 && t<src.length ? src[t]*window[i] : 0;
        z.im[i]=0;
      }
      fft(z,false);
    }
    function add(z,at,weight) {
      for (var i=1;i<half;i++) {
        z.re[N-i]=z.re[i];z.im[N-i]=-z.im[i];
      }
      z.im[0]=z.im[half]=0;
      fft(z,true);
      // Four overlapping Hann windows have a constant sum of squares.
      weight/=1.5*N;
      var lo=Math.max(0,from-at+half),hi=Math.min(N,to-at+half);
      for (i=lo;i<hi;i++) out[at+i-half]+=weight*window[i]*z.re[i];
    }
    function prepare(t,z) {
      while (iChange<change.length && change[iChange].start<=t+dt/2) active.push(change[iChange++]);
      while (iNote<score.length && score[iNote].start<=t+0.08) targets.push(score[iNote++]);
      var i;
      for (i=active.length-1;i>=0;i--) if (active[i].end<=t-dt/2) active.splice(i,1);
      for (i=targets.length-1;i>=0;i--) if (targets[i].end<=t-0.22) targets.splice(i,1);
      if (!amount) return;
      guide.fill(0);match.fill(0);
      // A fast scored passage may be shorter than the sustain window. Save
      // matching harmonic peaks if the frame has a distinct pitched attack.
      var clarity=0;
      if (piano && targets.length) {
        ridges(z);
        var total=1e-15, maximum=0, air=0;
        for (i=1;i<maxBin;i++) {
          var power=z.re[i]*z.re[i]+z.im[i]*z.im[i];
          total+=power;
          if (i*step>3000) air+=power;
          maximum=Math.max(power,maximum);
        }
        // Fricatives have a broad high-frequency tail even during a key.
        clarity=ramp((maximum/total-0.055)/0.165)/(1+Math.pow(air/total*900,2));
      }
      for (i=0;i<targets.length;i++) {
        var n=targets[i], gate=ramp((t-n.start+0.08)/0.06)*ramp((n.end-t+0.22)/0.20);
        var width=piano?0.008:0.032;
        var near=peaks[Math.round(n.f/step)] || 0;
        var fundamental=clarity*ramp(2-Math.abs(near-n.f)/(2+n.f*0.011));
        for (var h=1;h<=28 && h*n.f<12500;h++) {
          var f=h*n.f/step, radius=1.9+f*width;
          var a=Math.max(1,Math.floor(f-radius*1.5)),b=Math.min(half,Math.ceil(f+radius*1.5));
          for (var j=a;j<=b;j++) {
            var keep=gate*ramp(1.5-Math.abs(j-f)/radius);
            if (guide[j]<keep) guide[j]=keep;
            if (fundamental) {
              var peak=ramp(2-Math.abs(peaks[j]-f*step)/(3+f*step*0.014));
              match[j]=Math.max(match[j],peak*keep*fundamental);
            }
          }
        }
      }
    }

    // A struck string rings at nearly fixed frequencies. Estimate phase advance
    // from successive complex frames, undo it, and measure how much energy
    // remains coherent. No assumption that a whole chord was transcribed.
    function coherence(bin) {
      var xx=0,xy=0,energy=0,r=0,i=0,j,z,x,y;
      for (j=0;j<11;j++) {
        z=history[j]; x=z.re[bin]; y=z.im[bin];
        xx+=x*r+y*i; xy+=y*r-x*i;
        energy+=x*x+y*y;
        r=x;i=y;
      }
      if (energy<1e-12) return 0;
      var d=1/Math.sqrt(xx*xx+xy*xy+1e-30),c=xx*d,s=xy*d;
      var a=0,b=0;
      for (j=0;j<11;j++) {
        z=history[j]; x=a*c-b*s+z.re[bin]; b=b*c+a*s+z.im[bin]; a=x;
      }
      var lock = (a*a+b*b)/(11*energy);
      if (piano && lock>0.15) {
        // Phase advance disambiguates pitches between bins. A piano's partials
        // are usually close to a tempered note; tolerate tuning and stretch.
        var phase=Math.atan2(xy,xx)/tau-bin/4;
        var freq=(bin+4*(phase-Math.round(phase)))*step;
        if (freq>0 && freq<2000) {
          var pitch=12*Math.log(freq/440)/Math.LN2;
          var off=ramp((Math.abs(pitch-Math.round(pitch))-0.12)/0.3);
          lock*=1-0.33*off*(1-ramp((lock-0.7)/0.28));
        }
      }
      return lock;
    }

    function filter(z) {
      var k,x,y,p,g;
      // Preserve sudden onsets for unpitched recordings using a slowly rising
      // noise estimate. For pitched parts let score harmonics through as well.
      for (k=0;k<=half;k++) {
        x=z.re[k]; y=z.im[k]; p=x*x+y*y;
        var base=baseline[k];
        if (cursor===first) base=p;
        baseline[k]=base+(p-base)*(p<base || cursor-first<rate*0.17 ? 0.23:0.048);
        if (k<=maxBin) {
          var lock=coherence(k);
          if (piano) {
            g=ramp((lock-0.30-0.37*strength)/(0.56-0.32*strength));
            g=Math.max(g,guide[k]*0.88*ramp((lock-0.17-0.38*strength)/0.30));

            if (k*step>650) g*=1-0.67*strength*(1-guide[k])*(1-ramp((lock-0.80)/0.17));
            // Reject brief bright spectral islands in otherwise diffuse sound.
            support[k]=0.78*support[k]+0.22*g;
            g*=1-strength*(1-ramp(support[k]/0.60))*(0.32+0.52*ramp((k*step-420)/800));
            if (k*step<52) g*=ramp(k*step/52);
            g=Math.max(g,0.95*match[k]);
          } else if (score.length) {
            g=Math.max(guide[k],0.46*ramp((lock-0.45)/0.45));
          } else {
            g=Math.max(ramp((lock-0.4)/0.5),ramp((p/(base+1e-12)-1.3)/5));
          }
        } else g=!score.length && !piano ? ramp((p/(base+1e-12)-1.5)/5) : 0;
        stable[k]=g;
      }
      for (k=0;k<=half;k++) {
        // Frequency and time smoothing reduce isolated musical noise.
        g=Math.max(stable[k],(stable[k-1]||0)*0.72,(stable[k+1]||0)*0.72);
        g=last[k]=Math.max(last[k]*(piano?0.77:0.68),g);
        var gain=floor+(1-floor)*g;
        spectrum.re[k]=gain*z.re[k]; spectrum.im[k]=gain*z.im[k];
      }
    }

    // A nearby chord tone can spill into the bins of a missing overtone.
    // Assign each bin to its closest local peak before changing that overtone.
    function ridges(z) {
      var k,last=0,x,y;
      for (k=0;k<=half;k++) {
        x=z.re[k]; y=z.im[k];
        peaks[k]=x*x+y*y;
      }
      var a=peaks[0],b=peaks[1];
      for (k=1;k<half;k++) {
        var c=peaks[k+1];
        if (b>a && b>=c && b>1e-14) {
          var left=Math.log((a+1e-20)/b),right=Math.log((c+1e-20)/b);
          var f=k+0.5*(left-right)/(left+right);
          var boundary=last ? Math.round((last+f)*0.5) : 0;
          var j=last ? Math.round(last) : 0;
          while (j<boundary) peaks[j++]=last*step;
          while (j<=k) peaks[j++]=f*step;
          last=f;
        }
        a=b;b=c;
      }
      for (k=Math.round(last);k<=half;k++) peaks[k]=last*step;
    }

    // Move only the partials of the edited note. Across overlapping windows
    // phase rotates by the precise requested shift, including fractional bins.
    // Preserve timing by default and independently map any edited durations.
    function move(c,t) {
      var mix=clamp((Math.min(t+dt/2,c.end)-Math.max(t-dt/2,c.start))/dt,0,1);
      if (!mix) return;
      var scale=c.scale, dest=c.target+(t-c.start)*scale;
      var n=Math.max(1,Math.ceil(scale/1.5));
      for (var copy=0;copy<n;copy++) {
        var at=Math.round((dest+(copy-(n-1)/2)*dt*scale/n)*rate);
        changed.re.fill(0);changed.im.fill(0);
        for (var h=1;h<=48 && h*c.f<rate/2;h++) {
          var f=h*c.f,target=f*c.ratio,shift=Math.round((target-f)/step);
          var angle=tau*(target*(at/rate-c.target)-f*(t-c.start))-Math.PI*shift;
          var cos=Math.cos(angle),sin=Math.sin(angle);
          var radius=Math.min(c.f/step*0.49,2.0+f/step*(piano?0.017:0.045));
          var a=Math.max(1,Math.ceil(f/step-radius)),b=Math.min(half-1,Math.floor(f/step+radius));
          for (var k=a;k<=b;k++) {
            var tolerance=2+f*(piano?0.012:0.033);
            var same=ramp(2-Math.abs(peaks[k]-f)/tolerance);
            var amount=mix*same*ramp(2.7*(1-Math.abs(k-f/step)/radius));
            var x=spectrum.re[k]*amount,y=spectrum.im[k]*amount;
            var j=k+shift;
            if (!c.mute && j>0 && j<half) {
              changed.re[j]+=x*cos-y*sin;
              changed.im[j]+=x*sin+y*cos;
            }
            if (copy===n-1) {spectrum.re[k]-=x;spectrum.im[k]-=y;}
          }
        }
        if (!c.mute && at+half>from && at-half<to) add(changed,at,scale/n);
      }
    }

    return function next() {
      if (cursor>=limit || (!amount && !change.length)) return 1;
      var t=cursor/rate;

      if (amount) {
        if (cursor===first) {
          for (var i=0;i<11;i++) read(history[i],cursor+(i-center)*H);
        } else {
          var z=history.shift();
          read(z,cursor+(10-center)*H);
          history.push(z);
        }
        prepare(t,history[center]);
        filter(history[center]);
      } else { prepare(t); read(spectrum,cursor); }
      if (active.length) ridges(spectrum);
      for (var j=0;j<active.length;j++) move(active[j],t);
      if (cursor+half>from && cursor-half<to) add(spectrum,cursor,1);
      cursor+=H;
      return (cursor-first)/(limit-first);
    };
  }

  function render(context,input,raw,notes,options) {
    return new Promise(function(resolve,reject) {
      var o=options||{}, rate=input.sampleRate, length=input.length, channels=input.numberOfChannels;
      raw=raw||[]; notes=notes||raw;
      var from=clamp(Math.round((+o.from||0)*rate),0,length);
      var to=o.to==null ? length : clamp(Math.round(+o.to*rate),from,length);
      var gain=o.gain==null ? 1 : clamp(+o.gain,0.5,2);
      var output=context.createBuffer(channels,length,rate);
      var channel=0, src,out,process,progress=0;
      var skip=from===to || (o.noise===0 && !edits(raw,notes,o).length);
      function chunk() {
        try {
          if (o.cancelled && o.cancelled()) {
            var error=new Error('Repair cancelled');error.name='AbortError';throw error;
          }
          if (!process) {
            src=input.getChannelData(channel);
            out=output.getChannelData(channel);
            out.set(src);
            if (!skip) out.fill(0,from,to);
            process=skip?function(){return 1;}:processor(src,out,rate,raw,notes,o,from,to);
          }
          var start=Date.now();
          do {progress=process();} while (progress<1 && Date.now()-start<22);
          if (progress>=1) {
            var fade=Math.max(1,Math.min(0.012*rate,(to-from)/2));
            for (var k=from;k<to;k++) {
              var w=Math.min(from?ramp((k-from)/fade):1,to<length?ramp((to-1-k)/fade):1);
              var v=out[k]*gain;
              if ((gain>1 || !skip) && Math.abs(v)>0.98) v=(v<0?-1:1)*(1-0.02*Math.exp((0.98-Math.abs(v))*50));
              out[k]=src[k]+w*(v-src[k]);
            }
            channel++;progress=0;process=null;
          }
          if (o.onProgress) o.onProgress((channel+progress)/channels);
          if (channel===channels) resolve(output);
          else setTimeout(chunk,0);
        } catch (e) {reject(e);}
      }
      chunk();
    });
  }

  var Repair={render:render};
  if (typeof module==='object' && module.exports) module.exports=Repair;
  else root.Repair=Repair;
}(this));
