// Non-destructive project bounce. Clip boundaries live on the project's
// clock. Offsets and source durations live on the individual recording.
(function (root) {
  'use strict';
  function number(v,fallback){return v!=null && isFinite(+v)?+v:fallback;}
  function seconds(v){return Math.max(0,number(v,0));}
  function length(project){
    var end=0;
    (project.tracks||[]).forEach(function(track){
      // Silent edits can leave an intentional rest at the end of a track.
      end=Math.max(end,seconds(track.length));
      (track.notes||[]).forEach(function(n){
        var duration=number(n.duration,track.mode==='percussion' ? .1 : 0);
        if(duration>0)end=Math.max(end,seconds(n.start)+duration);
      });
      (track.clips||[]).forEach(function(c){
        if(c.duration>0)end=Math.max(end,seconds(c.start)+seconds(c.duration));
      });
    });
    return end;
  }
  function read(ac,id){
    return Promise.resolve().then(function(){return root.Originals.read(id);}).then(function(bytes){
      if(!bytes || !bytes.byteLength)throw Error('This recording is missing on this device.');
      return new Promise(function(resolve,reject){
        function failed(){reject(Error('Could not open this recording. Check the original audio file.'));}
        // Originals.read returns a fresh ArrayBuffer that the decoder can detach.
        var job=ac.decodeAudioData(bytes,resolve,failed);
        if(job && job.then)job.then(resolve,failed);
      });
    });
  }
  function channels(buffer){
    return {l:buffer.getChannelData(0),r:buffer.getChannelData(buffer.numberOfChannels>1?1:0)};
  }
  // Store just the thumbnail, never decoded audio. Repeated displays of
  // the same source can also share a pending read.
  var thumbs=[],thumbnails=Promise.resolve();
  function wave(ac,id,bins){
    bins=Math.max(1,Math.min(16384,Math.round(number(bins,512))));
    var found=thumbs.filter(function(v){return v.id===id && v.bins===bins;})[0];
    if(!found){
      found={id:id,bins:bins};
      // Timelines ask for every layer at once. Keep only one decoded
      // source in the thumbnail pipeline, even on a many-track project.
      found.request=thumbnails.then(function(){return read(ac,id);}).then(function(buf){
        var ch=channels(buf),peaks=[],top=0;
        for(var k=0;k<bins;k++){
          var start=Math.floor(k*buf.length/bins),end=Math.max(start+1,Math.floor((k+1)*buf.length/bins));
          var p=0;
          for(var i=start;i<end;i++)p=Math.max(p,Math.abs(ch.l[i]),Math.abs(ch.r[i]));
          peaks.push(p);top=Math.max(p,top);
        }
        return peaks.map(function(p){return top?p/top:0;});
      }).catch(function(err){
        thumbs=thumbs.filter(function(v){return v!==found;});throw err;
      });
      thumbnails=found.request.then(function(){},function(){});
      thumbs.push(found);
      if(thumbs.length>16)thumbs.shift();
    }
    return found.request.then(function(p){return p.slice();});
  }
  function pause(){return new Promise(function(resolve){setTimeout(resolve,0);});}
  function sequence(items,action){
    var i=0;
    function next(){
      if(i===items.length)return;
      // Many short loops may finish without an asynchronous decoder or
      // render call. Give the user a chance to stop a long repeat chain.
      var item=items[i++];
      return Promise.resolve(action(item)).then(function(){
        return i%16===0 && i<items.length?pause().then(next):next();
      });
    }
    return Promise.resolve().then(next);
  }
  function smooth(x){return x*x*(3-2*x);}

  function balance(track){
    var pan=Math.max(-1,Math.min(1,number(track.pan,0)));
    if(!pan)return null;
    // Equal power for mono. For stereo, carry the far channel into the
    // near channel instead of losing half a recording at hard pan.
    var angle=Math.abs(pan)*Math.PI/4,cross=Math.sin(angle),near=Math.cos(angle);
    return {pan:pan,near:near,cross:cross,far:Math.abs(pan)===1?0:near-cross};
  }

  // Mix one run, optionally overlapping two phase-aligned grains. Absolute
  // gains ensure that a selection has the same cuts as the complete song.
  function paint(dst,job,ch,src,at,n,prev){
    var fx=job.fx,i=Math.max(0,job.readFrom-at),end=Math.min(n,dst.to-at);
    var index=at+i-dst.from,head=job.head,tail=job.tail,stop=job.end+job.extend;
    for(;i<end;i++,index++){
      var t=at+i,g=job.gain,l=ch.l[src+i],r=ch.r[src+i];
      if(prev!=null){
        var blend=smooth(i/n);
        l=ch.l[prev+i]*(1-blend)+l*blend;
        r=ch.r[prev+i]*(1-blend)+r*blend;
      }
      if(fx){
        if(fx.pan<0){l=l*fx.near+r*fx.cross;r*=fx.far;}
        if(fx.pan>0){r=r*fx.near+l*fx.cross;l*=fx.far;}
      }
      if(head>1 && t<job.start+head)g*=smooth((t-job.start)/(head-1));
      if(tail>1 && t>=stop-tail)g*=smooth((stop-1-t)/(tail-1));
      dst.l[index]+=l*g;dst.r[index]+=r*g;
    }
  }

  // Waveform similarity search. Use the same shift for both channels, a
  // coarse scan followed by sample resolution, and a weak timing prior.
  function match(ch,ref,n,target,lo,hi,rate){
    var stride=Math.max(1,Math.floor(rate/10000)),skip=Math.max(1,Math.floor(n/52));
    var best=target,min=Infinity,refEnergy=1e-9,i;
    for(i=0;i<n;i+=skip)refEnergy+=ch.l[ref+i]*ch.l[ref+i]+ch.r[ref+i]*ch.r[ref+i];
    function test(offset){
      var distance=(offset-target)/rate,cost=refEnergy*distance*distance*150;
      for(var k=0;k<n && cost<min;k+=skip){
        var a=ch.l[ref+k]-ch.l[offset+k],b=ch.r[ref+k]-ch.r[offset+k];
        cost+=a*a+b*b;
      }
      if(cost<min){min=cost;best=offset;}
    }
    test(target);
    for(i=lo;i<=hi;i+=stride)test(i);
    var coarse=best;
    for(i=Math.max(lo,coarse-stride+1);i<=Math.min(hi,coarse+stride-1);i++)test(i);
    return best;
  }
  // Butt joins have no overlapping handles. Continue the last few cycles
  // into the next clip's fade without ever revealing discarded source audio.
  function bridge(dst,job,ch,begin,end){
    if(!job.extend || job.end>=dst.to || job.end+job.extend<=dst.from)return;
    var n=Math.min(Math.floor((end-begin)/3),Math.round(dst.rate*.009));
    if(n<1)return;
    var lo=Math.max(begin,end-n-Math.round(dst.rate*.024));
    var hi=end-n-Math.min(n,Math.round(dst.rate*.002));
    var next=match(ch,end-n,n,Math.round((lo+hi)/2),lo,hi,dst.rate)+n;
    for(var i=0;i<job.extend;i+=end-next)
      paint(dst,job,ch,next,job.end+i,Math.min(job.extend-i,end-next));
  }
  // WSOLA time fitting. Successive grains travel at natural speed. Adjust
  // their source positions to match the desired tempo without transposing.
  function recording(dst,job,buffer,report){
    var ch=channels(buffer),rate=dst.rate,offset=job.offset;
    var available=Math.min(buffer.length-offset,job.source);
    if(available<=0)throw Error('This cut starts beyond the end of its recording.');
    var count=job.end-job.start;
    if(available<job.source){
      count=Math.round(count*available/job.source);
      job.end=job.start+count;job.extend=0;job.tail=Math.min(job.tail,Math.floor(count/2));
    }
    var size=Math.min(Math.round(rate*.022),Math.floor(Math.min(available,count)/4));
    var fit=size>1 && Math.abs(available-count)>1;
    var blocks=fit?Math.ceil(count/size):Math.max(1,Math.ceil(count/rate));
    var search=Math.floor(rate*.009),k=0,last=offset,prior=0,sourceEnd=offset;
    function work(){
      var limit=Math.min(blocks,k+(fit?32:5));
      for(;k<limit;k++){
        var t=Math.round(k*count/blocks),stop=Math.round((k+1)*count/blocks);
        var n=stop-t,at=job.start+t,src=offset+t,prev=null;
        if(fit){
          if(k>0)prev=last+t-prior;
          if(k===blocks-1){src=prev;prev=null;}
          else if(k){
            var grain=Math.round((k+2)*count/blocks)-t;
            var max=offset+available-grain;
            var target=offset+Math.round((max-offset)*k/(blocks-2));
            src=match(ch,prev,n,target,Math.max(offset,target-search),Math.min(max,target+search),rate);
          }
          last=src;prior=t;
        }
        n=Math.min(n,offset+available-src);
        if(at<dst.to && at+n>job.readFrom)paint(dst,job,ch,src,at,n,prev);
        sourceEnd=src+n;
      }
      report(k/blocks);
      if(k<blocks && job.start+Math.round(k*count/blocks)<dst.to)return pause().then(work);
      bridge(dst,job,ch,offset,sourceEnd);
    }
    return work();
  }

  function bounce(offline){
    return new Promise(function(resolve,reject){
      offline.oncomplete=function(event){resolve(event.renderedBuffer);};
      var promise=offline.startRendering();
      if(promise && promise.then)promise.then(resolve,reject);
    });
  }
  function score(dst,job,report){
    var Offline=root.OfflineAudioContext||root.webkitOfflineAudioContext;
    if(!Offline)throw Error('This device cannot render score audio.');
    var rate=dst.rate,mode=job.track.mode||'sheet',player=root.PerformancePlayer;
    var notes=(job.track.notes||[]).map(function(n){
      if(mode==='percussion' && n.duration==null)return {start:n.start,duration:.1,midi:n.midi};
      return n;
    }).filter(function(n){
      return n.start*rate<job.end && (n.start+n.duration)*rate>job.start;
    }).sort(function(a,b){return a.start-b.start;});
    if(!notes.length)return;
    var plan=player.plan({notes:notes,bpm:job.bpm},mode);
    // PerformancePlayer puts the first attack at zero. Restore the part's
    // position before selecting events, including notes held across a cut.
    var origin=notes[0].start;
    var begin=Math.max(job.readFrom,job.start),end=Math.min(dst.to,job.end);
    if(job.extend && end===job.end)begin=Math.min(begin,Math.max(job.start,end-Math.round(.04*rate)));
    var at=begin;
    function chunk(){
      if(at>=end)return;
      var stop=Math.min(at+rate*18,end),base=stop;
      var events=plan.events.filter(function(e){
        var start=(origin+e.start)*rate;
        if(start>=stop || start+(e.duration+(e.release||0)+.35)*rate<=at)return false;
        base=Math.min(base,Math.floor(start));return true;
      });
      function next(){
        at=stop;report((at-begin)/(end-begin));
        if(at<end)return pause().then(chunk);
      }
      if(!events.length)return next();
      var ac=new Offline(2,stop-base,rate),bus=ac.createGain();
      bus.gain.value=plan.volume;bus.connect(ac.destination);
      events.forEach(function(e){
        e.mode=mode;
        player.sound(ac,bus,e,Math.max(0,origin+e.start-base/rate),1);
      });
      return bounce(ac).then(function(buf){
        var ch=channels(buf);
        var first=Math.max(at,base);
        paint(dst,job,ch,first-base,first,stop-first);
        if(stop===job.end)bridge(dst,job,ch,Math.max(0,job.start-base),buf.length);
        return next();
      });
    }
    return chunk();
  }

  function queue(project,options,dst,full){
    var tasks=[],sources=Object.create(null);
    var solo=typeof options.solo==='number' && options.solo>=0;
    function frame(t){return Math.round(seconds(t)*dst.rate);}
    function enqueue(job){
      if(job.start>=dst.to || job.end+job.extend<=dst.from || !job.gain)return;
      var group=job.id && sources[job.id];
      if(!group){
        group={id:job.id,jobs:[]};tasks.push(group);
        if(job.id)sources[job.id]=group;
      }
      group.jobs.push(job);
    }
    (project.tracks||[]).forEach(function(track,index){
      if(solo?index!==options.solo:track.mute)return;
      var volume=Math.min(1.5,Math.max(0,number(track.volume,1)));
      if(!volume)return;
      var bpm=project.bpm||100;
      // Earlier projects stored a playback style on every track. Prefer
      // actual clips whenever present, regardless of those old settings.
      if(options.scoreOnly || !(track.clips||[]).length){
        var end=frame(full);
        enqueue({start:0,end:end,head:0,tail:Math.min(end,frame(.005)),extend:0,
          track:track,bpm:bpm,gain:volume});
        return;
      }
      var cuts=[];
      (track.clips||[]).forEach(function(c){
        var start=frame(c.start),end=frame(seconds(c.start)+seconds(c.duration));
        if(start>=end || (!c.audioId && (!c.style || c.style==='recording')))return;
        var fade=Math.min(Math.floor((end-start)/2),frame(number(c.fade,.025)));
        cuts.push({start:start,end:end,head:fade,tail:fade,extend:0,
          gain:volume*Math.max(0,number(c.gain,1)),track:track,bpm:bpm,
          id:c.audioId,offset:frame(c.offset),
          source:c.sourceDuration>0?Math.max(1,frame(c.sourceDuration)):end-start});
      });
      cuts.sort(function(a,b){return a.start-b.start;});
      for(var i=1;i<cuts.length;i++){
        var a=cuts[i-1],b=cuts[i],overlap=a.end-b.start;
        if(overlap<0 || b.end<=a.end || !a.gain || !b.gain)continue;
        if(!overlap && a.id && a.id===b.id && a.offset+a.source===b.offset &&
            a.source===a.end-a.start && b.source===b.end-b.start && a.gain===b.gain){
          // Preserve a continuous recording across a lossless split.
          a.end=b.end;a.tail=b.tail;a.source+=b.source;
          cuts.splice(i--,1);
        }else if(!overlap){
          a.extend=a.tail=b.head=Math.min(a.tail,b.head);
        }else if(overlap<=Math.max(a.tail,b.head) && a.tail && b.head){
          a.tail=b.head=overlap;
        }
      }
      cuts.forEach(enqueue);
    });
    return tasks;
  }

  function finish(dst,report){
    // Use a single gain for the whole stereo image. Never amplify quiet
    // passages or normalize a part in isolation from the other tracks.
    var peak=0,gain=1,at=0;
    function work(){
      var end=Math.min(dst.l.length,at+dst.rate*16),i;
      if(gain===1){
        for(i=at;i<end;i++)peak=Math.max(peak,Math.abs(dst.l[i]),Math.abs(dst.r[i]));
      }else{
        for(i=at;i<end;i++){dst.l[i]*=gain;dst.r[i]*=gain;}
      }
      if(!isFinite(peak))throw Error('This mix contains invalid audio samples.');
      at=end;report((gain===1?0:.5)+.5*at/dst.l.length);
      if(at===dst.l.length){
        if(gain!==1 || peak<=.94)return;
        gain=.94/peak;at=0;
      }
      return pause().then(work);
    }
    return work();
  }
  function render(ac,project,options){
    options=options||{};
    function progress(fraction,message){
      if(options.cancelled && options.cancelled()){
        var error=Error('Mix cancelled.');error.name='AbortError';throw error;
      }
      if(options.progress)options.progress(fraction,message);
    }
    return Promise.resolve().then(function(){
      progress(0,'Preparing mix');
      var full=length(project),rate=ac.sampleRate;
      var from=Math.round(seconds(options.from)*rate);
      var to=Math.round(number(options.to,full)*rate);
      if(to<=from)throw Error('Select a section with a positive duration.');
      var result=ac.createBuffer(2,to-from,rate);
      var dst=channels(result);dst.from=from;dst.to=to;dst.rate=rate;
      var tasks=queue(project,options,dst,full),total=0,done=0;
      tasks.forEach(function(task){total+=task.jobs.length;});
      return sequence(tasks,function(task){
        var first=task.jobs[0].track.name || 'track';
        progress(.9*done/total,(task.id?'Opening ':'Preparing ')+first);
        return (task.id?read(ac,task.id):Promise.resolve()).then(function(audio){
          return sequence(task.jobs,function(job){
            function update(fraction){
              progress(.9*(done+fraction)/total,'Mixing '+(job.track.name||'track'));
            }
            update(0);
            job.fx=balance(job.track);
            job.readFrom=from;
            var request=audio?recording(dst,job,audio,update):score(dst,job,update);
            return Promise.resolve(request).then(function(){job.fx=null;update(1);done++;});
          });
        });
      }).then(function(){
        return finish(dst,function(f){progress(.9+.1*f,'Checking levels');});
      }).then(function(){progress(1,'Mix ready');return result;});
    });
  }
  root.ProjectMix={render:render,length:length,wave:wave};
}(window));
