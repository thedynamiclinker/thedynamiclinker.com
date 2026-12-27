// All positions are in project seconds except clip.offset and sourceDuration,
// which refer to the immutable recording. Ranges include the start, not the end.
(function(root){
  'use strict';
  var epsilon=1e-8;
  function number(value,fallback){
    if(value==null)return fallback;
    if(typeof value!=='number'||!isFinite(value))throw new RangeError('Enter a time or level as a finite number.');
    return value;
  }
  function positive(value,fallback){
    var n=number(value,fallback);
    if(n<0)throw new RangeError('Times, fades and levels cannot be negative.');
    return n;
  }
  function clone(item){return JSON.parse(JSON.stringify(item));}
  function noteDuration(event,track){
    return positive(event.duration,track.mode==='percussion'?.1:0);
  }
  function length(track){
    var end=positive(track.length,0);
    function extend(event,duration){
      var t=positive(event.start,0)+duration;
      end=Math.max(end,number(t,0));
    }
    (track.notes||[]).forEach(function(n){extend(n,noteDuration(n,track));});
    (track.clips||[]).forEach(function(c){extend(c,positive(c.duration,0));});
    return end;
  }
  function range(from,to,end){
    var a=positive(from,0),b=positive(to,Math.max(end,a));
    if(b<a)throw new RangeError('Choose an end time after the start.');
    return [a,b];
  }
  function blank(track,duration){
    var t={};
    Object.keys(track).forEach(function(k){
      if(k!=='notes' && k!=='clips' && k!=='length' && track[k]!==undefined)t[k]=clone(track[k]);
    });
    t.notes=[];t.clips=[];t.length=positive(duration,0);
    return t;
  }
  function byStart(a,b){return (a.start||0)-(b.start||0);}
  function voice(n){return n.part==null?'':String(n.part);}
  function synthStyle(style){return style && style!=='recording'?style:'piano';}

  // Read each passage without changing its owner. Resolve overlaps within
  // one voice only. A vocal and a guitar can occupy the same instant.
  function passage(target,source,from,to,at,scale,options,side){
    if(to-from<=epsilon)return;
    var drums=source.mode==='percussion';
    function copy(events,audio){
      var sorted=events.slice().sort(byStart), next=Object.create(null), added=[];
      for(var i=sorted.length-1;i>=0;i--){
        var event=sorted[i],start=event.start||0,d=audio?(event.duration||0):noteDuration(event,source);
        if(d<=epsilon)continue;
        var key=audio?'clip':voice(event);
        var left=Math.max(from,start),right=Math.min(to,start+d,next[key]==null?to:next[key]);
        next[key]=start;
        // Do not invent another drum strike by splitting its decay.
        if(right-left<=epsilon || (!audio && drums && start<from-epsilon))continue;
        var out=clone(event);
        out.start=at+(left-from)*scale;
        out.duration=(right-left)*scale;
        if(audio){
          var rate=positive(event.sourceDuration,d)/d;
          if(!rate)throw new RangeError('A clip needs a positive source duration.');
          out.offset=positive(event.offset,0)+(left-start)*rate;
          out.sourceDuration=(right-left)*rate;
          out.gain=positive(event.gain,1)*(side==='patch'?positive(options.gain,1):1);
          var fade=positive(event.fade,.025);
          if(side==='patch' || (side==='before' && Math.abs(right-to)<epsilon) ||
              (side==='after' && Math.abs(left-from)<epsilon))fade=positive(options.fade,fade);
          out.fade=Math.min(fade,out.duration/2);
        }else if(event.sourceStart!=null && event.sourceEnd!=null){
          var stretch=(event.sourceEnd-event.sourceStart)/d;
          out.sourceStart=event.sourceStart+(left-start)*stretch;
          out.sourceEnd=event.sourceStart+(right-start)*stretch;
        }
        added.push(out);
      }
      return added.reverse();
    }
    target.notes=target.notes.concat(copy(source.notes||[],false));
    target.clips=target.clips.concat(copy(source.clips||[],true));
  }
  function slice(track,from,to){
    var limits=range(from,to,length(track));
    var out=blank(track,limits[1]-limits[0]);
    passage(out,track,limits[0],limits[1],0,1,{});
    return out;
  }
  function shift(track,seconds){
    var offset=number(seconds,0),end=length(track);
    var out=blank(track,Math.max(0,end+offset));
    passage(out,track,Math.max(0,-offset),end,Math.max(0,offset),1,{});
    return out;
  }
  function synthesized(duration,style){
    return {start:0,offset:0,duration:duration,sourceDuration:duration,style:synthStyle(style),gain:1,fade:Math.min(.025,duration/2)};
  }
  function edit(track,from,to,replacement,mode,options){
    options=options||{};
    var end=length(track),section,patch=mode!=='cut' && mode!=='silence';
    if(['fit','replace','insert','cut','silence','score','append'].indexOf(mode)<0)throw new Error('Choose a valid edit.');
    if(mode==='append')section=[end,end];
    else if(mode==='insert')section=range(from,from,0);
    else section=range(from,to,end);
    var a=section[0],b=section[1],span=b-a;
    if(!patch){
      // Deleting silence beyond the end cannot lengthen a track.
      a=Math.min(a,end);b=Math.min(b,end);span=b-a;
      if(span<=epsilon)return slice(track);
    }
    var keep=mode==='fit'||mode==='score'||mode==='silence';
    if(keep && span<=epsilon)throw new RangeError('Select a passage first.');
    var size=0;
    if(patch){
      if(mode==='score' && !replacement)replacement=slice(track,a,b);
      if(!replacement || (size=length(replacement))<=epsilon)throw new RangeError('Choose a recording or a passage to paste.');
      if(replacement.mode && (track.mode==='percussion')!==(replacement.mode==='percussion'))
        throw new Error('Choose a part of the same kind. Keep percussion and pitched music on separate tracks.');
      var notes=replacement.notes||[];
      if(mode==='score' && !notes.length)throw new Error('Select a passage containing notes to render.');
      if(mode==='score' || (notes.length && !(replacement.clips||[]).length)){
        replacement={mode:replacement.mode||track.mode,notes:notes,clips:[synthesized(size,mode==='score'?options.style:replacement.style)]};
      }
    }
    var width=keep?span:size;
    var out=blank(track,a+width+Math.max(0,end-b));
    passage(out,track,0,a,0,1,options,'before');
    if(patch)passage(out,replacement,0,size,a,width/size,options,'patch');
    passage(out,track,b,end,a+width,1,options,'after');
    return out;
  }
  // A mixed take has a single original recording. An isolated written
  // part must play from its notes, otherwise all the other parts leak in.
  function source(item,partId){
    var isolated=!!(item.parts && partId && partId!=='both'), notes=[];
    var mode=item.mode||'sheet',style=synthStyle(item.style);
    if(item.parts){
      if(isolated && !Object.prototype.hasOwnProperty.call(item.parts,partId))throw new Error('This part is unavailable.');
      (isolated?[partId]:Object.keys(item.parts)).forEach(function(id){
        var part=item.parts[id];
        if(!part)return;
        (part.notes||[]).forEach(function(event,index){
          var n=clone(event);
          if(!isolated){n.part=id;n.index=index;}
          var raw=part.raw && part.raw[n.sourceIndex==null?index:n.sourceIndex];
          if(raw && raw.midi!==n.midi)n.recordedMidi=raw.midi;
          n.instrument=part.instrument||n.instrument||id;
          notes.push(n);
        });
      });
      notes.sort(byStart);
    }else{
      notes=clone(item.notes||[]);
      if(item.raw)notes.forEach(function(n,i){
        var raw=item.raw[n.sourceIndex==null?i:n.sourceIndex];
        if(raw && raw.midi!==n.midi)n.recordedMidi=raw.midi;
      });
    }
    var result={name:item.title||item.name||'Recording',mode:mode,notes:notes,clips:[],mute:false,volume:1,
      length:Math.max(positive(item.length,0),positive(item.audioLength,0)),style:style};
    var end=length(result);
    if(item.audioId && !isolated){
      var seconds=item.audioLength||end;
      result.style='recording';
      if(seconds)result.clips.push({audioId:item.audioId,start:0,offset:0,duration:seconds,sourceDuration:seconds,fade:Math.min(.025,seconds/2),gain:1});
    }else if(notes.length && end)result.clips.push(synthesized(end,style));
    result.length=end;
    return result;
  }

  var api={source:source,length:length,slice:slice,edit:edit,shift:shift};
  if(typeof module==='object' && module.exports)module.exports=api;
  else root.Cuts=api;
}(this));
