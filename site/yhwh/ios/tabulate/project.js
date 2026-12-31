// A project keeps immutable recordings, a source score and an editable arrangement.
// All edit boundaries use seconds. Only short descriptions of clips are versioned.
(function(root){
  'use strict';
  var api, item, mix, past=[], future=[], index, from, to, clipboard, timeline, job, view, report, staff, drag, follower, stamp=0;
  function $(id){return document.getElementById(id);}
  function clone(v){return JSON.parse(JSON.stringify(v));}
  function sec(v){return Math.round(v*1000)/1000;}
  function when(v){return Math.floor(v/60)+':'+('0'+Math.floor(v%60)).slice(-2)+'.'+Math.floor(v*10%10);}
  function el(box,tag,text,cls){
    var n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text!=null)n.textContent=text;
    box.appendChild(n);return n;
  }
  function button(box,id,title,fn,cls){
    var b=el(box,'button',title,cls||'');
    if(id)b.id='mix'+id;
    b.onclick=function(){try{fn(b);}catch(e){error(e);}};
    return b;
  }
  function group(host){return el(host,'div',null,'mixRow');}
  function help(box,text){return el(box,'p',text,'sub');}
  function say(text,bad){
    if(report){report.textContent=text||'';report.classList.toggle('danger',!!bad);}
  }
  function error(e){say(e && e.message||'Could not open this recording. Try a different file.',true);}
  function choices(box,id,name,pairs,value){
    var c=api.select(box,name,pairs,value);c.id='mix'+id;return c;
  }
  function input(box,id,name,value,lo,hi){
    var label=el(box,'label',name), field=el(label,'input');
    field.id='mix'+id;field.type=lo==null?'text':'number';
    if(lo!=null){field.min=lo;field.max=hi;field.step='.001';field.inputMode=lo<0?'text':'decimal';}
    else field.maxLength=65;
    field.value=value;return field;
  }
  function read(field){
    var v=Number(field.value);
    if(!field.value.trim() || !isFinite(v) || v<+field.min || v>+field.max)
      throw Error('Enter a number between '+field.min+' and '+field.max+'.');
    return v;
  }
  function stop(){
    if(!job)return;
    var last=job;job=null;
    if(last.clock)clearInterval(last.clock);
    if(last.src){last.src.onended=null;try{last.src.stop();}catch(e){}last.src.disconnect();}
    if(last.b)last.b.textContent=last.text;
    if(timeline)timeline.cursor(null);
    if(follower)follower.stop();
    say('');
  }
  function dismiss(){
    TakeHistory.cancelDrag();
    stop();stamp++;
    if(timeline){timeline.destroy();timeline=null;}
    if(drag)drag.clear();
    if(follower){follower.stop();follower=null;}
    if(view){$('panel').classList.remove('mixPanel');view=null;report=null;}
  }
  function panel(title){
    var host=api.dialog(title);
    $('panel').classList.add('mixPanel');
    view=el(host,'div',null,'mixDesk');
    report=el(view,'div','','mixReport');report.setAttribute('role','status');
    return view;
  }
  function back(box,fn){
    button(box,'Back','Back to tracks',fn||home,'bare mixBack');
  }
  function addSource(a,t){
    if(!t || !t.audioId || a.sources.some(function(s){return s.audioId===t.audioId;}))return;
    var raw=Cuts.source(t);
    a.sources.push({title:t.title,audioId:t.audioId,audioLength:t.audioLength,extension:t.extension,
      mode:t.mode,notes:raw.notes.map(function(n){
        return {start:n.start,duration:n.duration,midi:n.midi,chord:n.chord,part:n.part,instrument:n.instrument};
      })});
  }
  function references(t){
    var files=[];
    function add(a){if(a && a.audioId && files.indexOf(a.audioId)<0)files.push(a.audioId);}
    function collect(v){
      if(!v.arrangement)return;
      (v.arrangement.sources||[]).forEach(add);
      // The clip itself holds a reference, even if an older version lacks
      // a corresponding entry in the project's Recordings list.
      (v.arrangement.tracks||[]).forEach(function(t){(t.clips||[]).forEach(add);});
    }
    add(t);collect(t);(t.guides||[]).forEach(add);(t.revisions||[]).forEach(collect);
    return files;
  }
  function copyPassage(){
    var track=Cuts.slice(selected(),from,to);
    // The clipboard can survive Undo. Keep its source descriptions even
    // when undoing the edit that introduced those files.
    clipboard={track:track,sources:mix.sources.filter(function(s){
      return track.clips.some(function(c){return c.audioId===s.audioId;});
    })};
  }
  function refresh(t,busy){
    $('tracks').hidden=!t.id||!!busy;
    if($('tracks').hidden)return;
    var a=t.arrangement;
    $('trackSummary').textContent=a?a.tracks.length+' · '+when(ProjectMix.length(a)):Guide.term('Edit & layer');
  }
  function initial(t){
    var base=Cuts.source(t), a={bpm:t.bpm||100,tracks:[base],sources:[],notation:t.notation};
    if(t.demo)base.name='Moonlight Sonata';
    base.instrument=t.instrument||'auto';
    addSource(a,t);
    (t.layers||[]).forEach(function(layer){
      var track=Cuts.source({title:layer.title||'Score',notes:layer.notes||base.notes,mode:layer.mode||base.mode});
      track.mute=!!layer.mute;
      a.tracks.push(Cuts.shift(track,layer.delay||0));
    });
    return a;
  }
  var lastArrangement;
  function open(t,selection){
    if(!t.id)return;
    if(!t.project && !api.project(t)){api.status('Free some storage before making a project.',true);return;}
    if(item!==t || t.arrangement!==lastArrangement){clipboard=null;past=[];future=[];}
    lastArrangement=t.arrangement;
    item=t;mix=t.arrangement?clone(t.arrangement):initial(t);
    (t.guides||[]).forEach(function(g){addSource(mix,g);});
    index=0;from=0;to=0;
    if(selection && selection.layer){layer(selection.layer);return;}
    if(selection){from=selection.from;to=selection.to;}
    else if(t.demo && !t.arrangement && t.audioLength>27){from=21;to=27;}
    if(selection && selection.edit)edit();else home();
  }
  function commit(next,label,idx,a,b){
    if(ProjectMix.length(next)>300.01)throw Error('This mix would be longer than five minutes. Trim the recording or use a shorter clip.');
    references({arrangement:next}).forEach(function(id){
      var state=Originals.state(id);
      if(state==='pending')throw Error('Still saving a recording. Try again in a moment.');
      if(state==='failed')throw Error('A recording is only available in this session. Free some space, then retry its save in Studio.');
    });
    if(!api.change(item,label,next))throw Error('Storage full. Your previous version is safe. Free space and try again.');
    past.push(mix);future=[];lastArrangement=item.arrangement;
    mix=clone(next);index=Math.min(next.tracks.length-1,idx);
    from=Math.max(0,Math.min(a,ProjectMix.length(next)));to=Math.max(from,Math.min(b,ProjectMix.length(next)));
    home();say('Saved · '+label);
  }
  function layer(t){
    // Only add a reference. The source WAV and its own score stay intact.
    try{
      var next=clone(mix), track=Cuts.source(t);
      if(!Cuts.length(track))throw Error('This take is empty.');
      addSource(next,t);
      next.tracks.push(track);
      commit(next,'Added '+t.title,next.tracks.length-1,0,Cuts.length(track));
    }catch(e){home();error(e);}
  }
  function clipShelf(lane){
    var available=api.list().filter(function(t){return t!==item && (t.audioId || t.parts || (t.notes||[]).length);});
    var surface=lane.querySelector('.tl-surface'), zone=button(surface,'Add','Add a track',function(){pick(true);},'bare mixDrop');
    if(!available.length)return;
    var rack=el(lane,'section',null,'mixRack');
    surface.parentNode.insertBefore(rack,surface.nextSibling);
    var line=el(rack,'div',null,'mixRackLine'), page=0, size=2, matches=available;
    var hint=el(line,'span','Drag onto a wave or + Add a track');
    if(available.length>size){
      var find=el(line,'input',null,'mixFind');
      find.hidden=true;find.type='search';find.placeholder='Find a take';
      find.setAttribute('aria-label','Find a saved take by name');
      find.oninput=function(){
        var query=find.value.trim().toLowerCase();
        matches=available.filter(function(t){return t.title.toLowerCase().indexOf(query)>=0;});
        page=0;draw();
      };
      find.onkeydown=function(e){if(e.key==='Enter')find.blur();};
      var search=button(line,'Find',null,function(){
        find.hidden=!find.hidden;hint.hidden=!find.hidden;
        search.setAttribute('aria-expanded',String(!find.hidden));
        search.setAttribute('aria-label',find.hidden?'Search saved takes':'Close search');
        if(!find.hidden)find.focus();
        else{find.value='';find.oninput();}
      },'bare');
      search.setAttribute('aria-expanded','false');search.setAttribute('aria-label','Search saved takes');
      el(search,'i').setAttribute('aria-hidden','true');
    }
    var prev=button(line,'Previous','‹',function(){page--;draw();},'bare');
    var next=button(line,'Next','›',function(){page++;draw();},'bare');
    prev.setAttribute('aria-label','Previous saved takes');next.setAttribute('aria-label','Next saved takes');
    var clips=el(rack,'div',null,'mixClips');
    function draw(){
      prev.hidden=next.hidden=matches.length<=size;
      prev.disabled=!page;next.disabled=(page+1)*size>=matches.length;
      clips.textContent='';
      if(!matches.length)help(clips,'No matching takes.');
      matches.slice(page*size,(page+1)*size).forEach(function(t){
        var chip=button(clips,null,null,function(){useClip(t);},'bare mixClip');
        chip.setAttribute('data-clip',t.id);
        chip.setAttribute('aria-label','Use '+t.title+' in this project');
        el(chip,'i',null,'tk-grip').setAttribute('aria-hidden','true');
        var label=el(chip,'span');
        el(label,'b',t.title);
        el(label,'small',when(t.audioLength||t.length||0)+(t.audioId?t.arrangement?' · Original':'':' · Score'));
        var landing;
        function clear(){
          if(!landing)return;
          landing.classList.remove('mixLanding','mixFit');
          landing=null;
        }
        TakeHistory.grab(chip,t.title,{
          begin:function(){
            stop();
            lane.classList.add('mixDragging');
            zone.textContent='Drop to add a track';
          },
          over:function(node,x){
            clear();
            if(!node || !surface.contains(node))return;
            var row=node.closest('.tl-row');
            if(!row){
              if(!zone.contains(node))return;
              landing=zone;zone.classList.add('mixLanding');
              return {label:'Add '+t.title,layer:true};
            }
            var i=+row.getAttribute('data-track');
            var stage=landing=row.querySelector('.tl-stage'), rect=stage.getBoundingClientRect();
            var time=timeline.locate(i,x);
            var fit=span() && i===index && (x<rect.left || (time>=from && time<=to));
            stage.classList.add('mixLanding');
            if(fit)stage.classList.add('mixFit');
            else stage.style.setProperty('--dropX',Math.max(1,Math.min(x-rect.left,rect.width-2))+'px');
            return {label:fit?'Replace selection':'Insert at '+when(time),index:i,start:fit?from:time,end:fit?to:time};
          },
          end:function(){
            clear();
            lane.classList.remove('mixDragging');
            zone.textContent='Add a track';
          },
          drop:function(target){
            if(target.layer){layer(t);return;}
            index=target.index;from=target.start;to=target.end;
            // Existing material is never overwritten by a gesture.
            previewClip(t);
          }
        });
      });
    }
    draw();
  }
  function previewClip(t){
    if((t.mode==='percussion')!==(selected().mode==='percussion')){
      useClip(t);return;
    }
    review(false,Cuts.source(t),t);
  }
  function useClip(t){
    var box=panel('Use this take'), source=Cuts.source(t);
    var mismatch=(t.mode==='percussion')!==(selected().mode==='percussion');
    el(box,'strong',t.title+' · '+when(Cuts.length(source)),'mixTitle');
    if(mismatch)help(box,'Keep the rhythm and melody on separate tracks. Choose Line up to start this track at the cursor.');
    button(box,'Layer','Add as new track',function(){layer(t);},'primary');
    button(box,'Align','Line up & trim',function(){review(true,source,t);});
    if(!mismatch)button(box,'Splice',span()?'Replace selection':'Insert at '+when(from),function(){previewClip(t);});
    button(box,'Hear','Listen',function(b){run(b,one(source));},'bare mixBack');
    if(t.audioId)smartButton(box,t);
    back(box);
  }
  function selected(){return mix.tracks[index];}
  function span(){return to-from>.005;}
  function timeTitle(){return selected().name+'  ·  '+when(from)+(span()?' – '+when(to):'');}
  function one(track){return {bpm:mix.bpm,tracks:[track],sources:mix.sources};}
  function run(b,project,opts,callback){
    var same=job && b && job.b===b;
    stop();if(same)return;
    var ac=api.audio(), current=job={b:b,text:b && b.textContent};
    if(b)b.textContent='Stop';
    opts=opts||{};
    opts.cancelled=function(){return job!==current;};
    opts.progress=function(f){if(job===current)say('Preparing audio · '+Math.round(f*100)+'%');};
    function fail(e){if(current===job){stop();error(e);}}
    try{
      ProjectMix.render(ac,project,opts).then(function(buffer){
        if(current!==job)return;
        if(callback){stop();try{callback(buffer);}catch(e){error(e);}return;}
        var node=current.src=ac.createBufferSource();node.buffer=buffer;node.connect(ac.destination);
        var start=ac.currentTime;
        node.onended=function(){if(job===current)stop();};
        node.start();
        function tick(){
          if(job!==current)return;
          var t=(opts.from||0)+Math.max(0,ac.currentTime-start);
          if(timeline)timeline.cursor(t);
          if(follower)follower.update(t);
          var text=when(t)+' / '+when((opts.from||0)+buffer.duration);
          if(report.textContent!==text)say(text);
        }
        current.clock=setInterval(tick,35);tick();
      }).catch(function(e){if(job===current)fail(e);else if(callback && !opts.cancelled())error(e);});
    }catch(e){fail(e);}
  }
  function home(){
    var box=panel('Project tracks');
    var top=el(box,'div',null,'mixHeading');
    var identity=el(top,'div');
    el(identity,'strong',item.title);
    el(identity,'small',mix.tracks.length+' '+Guide.term(mix.tracks.length===1?'Track':'Tracks')+' · '+when(ProjectMix.length(mix)));
    var lane=el(box,'div'), row=group(box);
    button(row,'Play','Play mix',function(b){run(b,mix);},'primary');
    var part=button(row,'Region','Play selection',function(b){run(b,mix,span()?{from:from,to:to}:{from:from});});
    function update(){part.textContent=span()?'Play selection':'Play from here';part.disabled=!span() && from>=ProjectMix.length(mix);}
    timeline=Timeline.create(lane,mix,{index:index,from:from,to:to,audio:api.audio,change:function(i,a,b){
      stop();index=i;from=a;to=b;update();
    }});
    clipShelf(lane);
    update();
    button(row,'Edit','Edit passage',edit,'warm');
    var tools=el(box,'div',null,'mixTools');
    function tool(id,name,label,fn,path){
      var b=button(tools,id,null,fn,'bare');
      var ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
      var p=document.createElementNS(ns,'path');p.setAttribute('d',path);
      svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 24 24');
      svg.appendChild(p);b.appendChild(svg);
      var full=Guide.term(label),zh=full.split(' / ')[1];
      el(b,'span',name);
      if(zh)el(b,'small',zh).lang='zh-Hans';
      b.setAttribute('aria-label',full);b.title=full;
    }
    tool('Score','Score','Project score',score,'M9 18V5L20 3V16M9 9L20 7M9 18a3 2.5 0 1 1-6 0a3 2.5 0 1 1 6 0M20 16a3 2.5 0 1 1-6 0a3 2.5 0 1 1 6 0');
    tool('Settings','Track','Track settings',settings,'M5 3v5m0 5v8M12 3v10m0 5v3M19 3v4m0 5v9M3 8h4v5H3zM10 13h4v5h-4zM17 7h4v5h-4z');
    tool('Files','Files','Recordings',files,'M2 6v14h20V7H11L9 4H2zm0 4h20');
    tool('Export','Export','Export mix',exports,'M4 13v7h16v-7M12 15V3m-5 5 5-5 5 5');
    function revisit(a,b,label){
      if(!a.length)return;
      var restored=a[a.length-1];
      if(!api.change(item,label,restored)){say('Free storage to restore this version.',true);return;}
      b.push(mix);mix=clone(a.pop());lastArrangement=item.arrangement;
      index=Math.min(index,mix.tracks.length-1);from=to=0;
      home();say(label+' · saved');
    }
    button(top,'Undo','Undo',function(){revisit(past,future,'Undo');},'bare').disabled=!past.length;
    button(top,'Redo','Redo',function(){revisit(future,past,'Redo');},'bare').disabled=!future.length;
    if(item.demo && !item.arrangement)help(box,'The talking is selected. Tap Edit passage to try a different performance.');
  }
  function edit(noteIndex){
    var box=panel('Edit passage');
    el(box,'strong',timeTitle(),'mixTitle');
    if(typeof noteIndex==='number' && noteIndex>=0 && selected().mode!=='percussion')changePitch(box,noteIndex);
    if(!span())help(box,'Tap to insert at this point, or drag across the wave to replace a passage.');
    else button(box,'Hear','Listen to passage',function(b){run(b,mix,{from:from,to:to,solo:index});});
    button(box,'Replace',span()?'Replace passage':'Insert audio',function(){pick(false);},'primary');
    if(span()){
      var row=group(box);
      button(row,'Copy','Copy',function(){copyPassage();home();say('Copied. Select a new spot and tap Edit passage → Paste.');});
      button(row,'Cut','Cut',function(){
        copyPassage();
        change('cut','Cut passage');
      });
      button(row,'Silence','Silence',function(){change('silence','Silenced passage');});
    }
    if(clipboard)button(box,'Paste','Paste',function(){review(false,clipboard.track);},'warm');
    if(span()){
      button(box,'Volume','Adjust passage volume',function(){
        var target=selected(), clip=Cuts.slice(target,from,to), pane=panel('Passage volume');
        help(pane,'Soften a loud section or lift a quiet phrase. The rest of this track stays at its original level.');
        var gain=input(pane,'SectionGain','Volume (%)',70,0,150);
        var fade=input(pane,'Blend','Fade (ms)',60,0,500);
        function proposed(){
          var next=clone(mix);
          next.tracks[index]=Cuts.edit(target,from,to,clip,'fit',{gain:read(gain)/100,fade:read(fade)/1000});
          return next;
        }
        var row=group(pane);
        button(row,'Before','Before',function(b){run(b,mix,{from:Math.max(0,from-.5),to:to+.5});});
        button(row,'After','After',function(b){run(b,proposed(),{from:Math.max(0,from-.5),to:to+.5});});
        button(pane,'Apply','Save changes',function(){commit(proposed(),'Passage volume',index,from,to);},'primary');
        back(pane);
      });
      button(box,'Duplicate','Repeat once',function(){
        var output=clone(mix);
        output.tracks[index]=Cuts.edit(selected(),to,to,Cuts.slice(selected(),from,to),'insert');
        commit(output,'Repeated passage',index,to,to+(to-from));
      });
      help(box,'Cut closes the gap on this track. Silence leaves the other notes in place.');
    }
    back(box);
    function change(mode,label){
      var next=clone(mix);
      next.tracks[index]=Cuts.edit(selected(),from,to,null,mode);
      commit(next,label,index,from,mode==='cut'?from:to);
    }
  }
  function pick(add){
    var box=panel(add?'Add a track':'Replace passage'), mark=stamp;
    help(box,add?'Record the next instrument, import a file, or choose a saved take.':'Play the passage again, sing the pitches, or choose a recording. You can listen before saving.');
    var type=choices(box,'Type','New recording',[['sheet','Auto'],['guitar','Guitar'],['percussion','Percussion'],['multiple','Multiple parts']],add?'sheet':selected().mode);
    function receive(t,err,writing){
      if(!t){pick(add);if(err)error(Error(err));return;}
      if(!writing){review(add,Cuts.source(t),t);return;}
      // Project metadata lives separately from the audio bytes. Wait for
      // both stores before offering the new recording for a saved edit.
      var saving=panel('Saving recording'), ticket=stamp;
      help(saving,'Keeping this take in History. You can listen before saving the edit.');
      back(saving);
      writing.then(function(ok){
        if(stamp!==ticket)return;
        if(ok)review(add,Cuts.source(t),t);
        else {
          pick(add);
          error(Error('Could not save this recording. Free space, then open its take in History and retry the save.'));
        }
      });
    }
    button(box,'Record','Record now',function(){api.capture(item,type.value,null,receive);},'primary');
    var file=el(box,'input');file.type='file';file.accept='audio/*,.wav,.mp3,.m4a,.flac';file.hidden=true;file.id='mixFile';
    file.onchange=function(){if(file.files[0])api.capture(item,type.value,file.files[0],receive,file.files[0].name.slice(0,65));};
    button(box,'Import','Import audio',function(){file.click();});
    if(item.demo){
      button(box,'Example','Try a 6-second piano clip',function(b){
        b.disabled=true;say('Making a practice clip…');
        var source=Cuts.source(item);
        ProjectMix.render(api.audio(),one(source),{from:2,to:8,cancelled:function(){return stamp!==mark;}}).then(function(audio){
          if(mark!==stamp)return;
          var clip=new Blob([Studio.wave(audio,true)],{type:'audio/wav'});clip.name='Practice.wav';
          api.capture(item,'sheet',clip,receive,'Piano excerpt');
        }).catch(function(e){if(stamp===mark){b.disabled=false;error(e);}});
      },'warm');
      help(box,'The practice clip comes from seconds 2–8 of the same performance.');
    }
    var available=[];
    function include(t){
      if(!t.audioId && !t.parts && !(t.notes||[]).length)return;
      available.push({label:t.title,take:t});
      if(t.parts)Parts.ids(t.parts).forEach(function(id){
        available.push({label:t.title+' · '+Parts.name(t,id)+' (score)',take:t,part:id});
      });
    }
    api.list().forEach(include);
    mix.sources.forEach(function(s){if(!available.some(function(c){return c.take.audioId===s.audioId;}))include(s);});
    if(available.length){
      var takeSelect=choices(box,'Source','Saved take',available.map(function(c,i){return [i,c.label];}),0);
      button(box,'Use','Use selected take',function(){
        var c=available[+takeSelect.value], track=Cuts.source(c.take,c.part);
        if(c.part)track.name=Parts.name(c.take,c.part);
        review(add,track,c.take);
      });
    }
    back(box,add?home:edit);
  }
  function review(add,source,take){
    var box=panel(add?'Review track':'Review splice'), total=Cuts.length(source);
    var previous=selected(), row, mode, name, place, offset, note, modes=[];
    var original=source.clips.some(function(c){return c.audioId;});
    // A rounded final note can extend beyond the last sample. Fit the
    // selected recording by its audio clock, even when the score rings on.
    if(original && take && take.audioLength)total=take.audioLength;
    if(!total){help(box,'This source has no sound.');back(box);return;}
    el(box,'strong',source.name+' · '+when(total),'mixTitle');
    if(add){
      name=input(box,'Name','Track name',source.name);
      place=choices(box,'Place','Line up',[['zero','Start together'],['first','Match first notes'],['here','At selection'],['end','After the mix']],'zero');
      offset=input(box,'Offset','Fine adjustment (s)',0,-300,300);
    }else{
      if(span()){
        modes.push(['fit','Fit to selection'],['replace','Use new length']);
        if(source.notes.length)modes.push(['score','Replace only the written notes']);
      }
      modes.push(['insert','Insert here'],['append','Add at end']);
      mode=choices(box,'Mode','How to combine',modes,modes[0][0]);
      note=help(box,'');
    }
    var trim=el(box,'details',null,'mixTrim');el(trim,'summary','Trim & blend');
    row=group(trim);
    var start=input(row,'In','Start (s)',0,0,total+.001);
    var end=input(row,'Out','End (s)',sec(total),0,total+.001);
    var levels=group(trim);
    var gain=input(levels,'Gain','Volume (%)',100,0,150);
    var fade=input(levels,'Fade','Fade (ms)',30,0,500);
    var blend=help(trim,'Use just the sound between these times. A short fade smooths the join.');
    if(mode){
      mode.onchange=function(){
        note.textContent={fit:'Keeps the other tracks in time. The clip speeds up or slows down without changing key.',
          replace:'Moves later audio on this track to make room for the new length.',
          score:'Fits the new notes to your selection. The recording stays the same.',
          insert:'Moves the rest of this track later.',append:'Plays the clip at the end of this track.'}[mode.value];
        levels.hidden=blend.hidden=mode.value==='score';
        trim.querySelector('summary').textContent=levels.hidden?'Trim notes':'Trim & blend';
      };
      mode.onchange();
    }
    var trimToNotes=button(trim,'TrimNotes','Trim silence to notes',function(){
      start.value=sec(Math.max(0,source.notes[0].start-.02));
      end.value=sec(Math.min(total,source.notes.reduce(function(t,n){return Math.max(t,n.start+n.duration);},0)+.04));
    });
    trimToNotes.disabled=!source.notes.length;
    function settings(){
      var left=read(start),right=Math.min(total,read(end));
      if(right-left<.025){trim.open=true;throw Error('Choose a longer section of the new recording.');}
      return {mode:add?place.value:mode.value,start:left,end:right,gain:levels.hidden?100:read(gain),fade:levels.hidden?0:read(fade),offset:add?read(offset):0};
    }
    function preview(opts,src){
      var next=clone(mix), pos=from, size=Cuts.length(src), settings={fade:opts.fade/1000,gain:opts.gain/100};
      addSource(next,take);
      if(clipboard && source===clipboard.track)clipboard.sources.forEach(function(s){
        if(src.clips.some(function(c){return c.audioId===s.audioId;}))addSource(next,s);
      });
      if(add){
        if(opts.mode==='first' && (!src.notes.length || !previous.notes.length))throw Error('This track has no clear first note. Choose another starting point.');
        pos=opts.mode==='end'?ProjectMix.length(next):opts.mode==='here'?from:opts.mode==='first'?previous.notes[0].start-src.notes[0].start:0;
        pos+=opts.offset;
        if(pos+size<=0)throw Error('The adjustment would remove the entire clip.');
        var moved=Cuts.shift(src,pos);moved.name=name.value.trim()||src.name;
        moved.volume=settings.gain;moved.mute=false;
        moved.clips.forEach(function(c){c.fade=Math.min(settings.fade,c.duration/2);});
        next.tracks.push(moved);
      }else{
        if(opts.mode==='append')pos=Cuts.length(previous);
        var track=Cuts.edit(previous,from,to,src,opts.mode,settings);
        next.tracks[index]=track;
        if(['fit','score'].indexOf(opts.mode)>=0)size=to-from;
      }
      if(ProjectMix.length(next)>300.01)throw Error('Choose a shorter section. The mix must fit in five minutes.');
      return {mix:next,index:add?next.tracks.length-1:index,start:Math.max(0,pos),end:pos+size};
    }
    function build(b,apply){
      if(job && job.b===b){stop();return;}
      stop();
      var opts=settings(), src=Cuts.slice(source,opts.start,opts.end);
      var proposal=preview(opts,src);
      if(apply){
        var label=add?'Added track':opts.mode==='score'?'Updated written notes':'Spliced recording';
        commit(proposal.mix,label,proposal.index,proposal.start,proposal.end);
      }else run(b,proposal.mix,{from:Math.max(0,proposal.start-.45),to:Math.min(ProjectMix.length(proposal.mix),proposal.end+.45),
        scoreOnly:opts.mode==='score'});
    }
    row=group(box);
    button(row,'Before','Before',function(b){run(b,mix,{from:Math.max(0,from-.45),to:span()?to+.45:Math.min(ProjectMix.length(mix),from+total),scoreOnly:mode && mode.value==='score'});});
    button(row,'After','After',function(b){build(b,false);});
    button(box,'Apply',add?'Add track':'Apply splice',function(b){build(b,true);},'primary');
    if(!original)help(box,'This clip uses the written notes.');
    back(box);
  }
  function settings(){
    var box=panel('Track settings'), track=selected();
    var name=input(box,'Name','Track name',track.name);
    var row=group(box), gain=input(row,'Level','Volume (%)',Math.round(track.volume*100),0,150), move=input(row,'Shift','Move by (s)',0,-300,300);
    help(box,'Positive numbers move this track later. Negative numbers trim its beginning.');
    var muted=choices(box,'Muted','Track sound',[[0,'On'],[1,'Muted']],track.mute?1:0);
    var field=el(box,'label','Pan'), out=el(field,'output'), pan=el(field,'input');
    pan.id='mixPan';pan.type='range';pan.min=-100;pan.max=100;pan.step=1;pan.value=Math.round(100*(track.pan||0));
    pan.oninput=function(){
      var v=Number(pan.value);
      out.textContent=v?Math.abs(v)+(v<0?' L':' R'):'Center';
    };
    pan.oninput();
    function changed(){
      var next=clone(mix), shift=read(move), nextTrack=Cuts.shift(track,shift);
      if(Cuts.length(nextTrack)<.01)throw Error('That would remove the entire track.');
      nextTrack.name=name.value.trim()||track.name;nextTrack.volume=read(gain)/100;nextTrack.mute=!!+muted.value;
      nextTrack.pan=+pan.value/100;
      next.tracks[index]=nextTrack;
      return next;
    }
    var listen=group(box);
    button(listen,'Solo','This track',function(b){run(b,changed(),{solo:index,from:from,to:span()?to:undefined});});
    button(listen,'Compare','In the mix',function(b){run(b,changed(),{from:from,to:span()?to:undefined});});
    button(box,'Save','Save changes',function(){
      var next=changed(), shift=read(move);
      commit(next,'Track settings',index,from+shift,to+shift);
    },'primary');
    if(mix.tracks.length>1)button(box,'Remove','Remove track',function(b){
      if(!b.dataset.ready){b.textContent='Remove from mix and keep recording';b.dataset.ready='yes';return;}
      var next=clone(mix);next.tracks.splice(index,1);commit(next,'Removed track',0,0,0);
    },'bare mixBack danger');
    back(box);
  }
  function smartButton(row,file){
    button(row,'','Smart fix',function(){
      // A project can outlive its original History entry. Resolve the exact
      // source by audioId, never by selection, track index or displayed name.
      var origin=api.list().filter(function(t){return t.audioId===file.audioId;})[0];
      var duration=file.audioLength||file.length;
      api.smart({id:origin?origin.id:'source-'+file.audioId,title:file.title,audioId:file.audioId,
        length:duration,audioLength:duration,mode:file.mode,extension:file.extension,
        notes:file.notes||[],bpm:file.bpm||mix.bpm});
    },'primary mixSmartFix');
  }
  function files(){
    var box=panel('Recordings');
    help(box,'Smart fix edits one complete recording. Your mix and original files stay intact.');
    mix.sources.forEach(function(file){
      var line=el(box,'section',null,'mixFile');
      el(line,'strong',file.title);el(line,'small',when(file.audioLength||file.length||0)+' · '+(file.notes||[]).length+' notes');
      var row=group(line);
      button(row,'','Listen',function(b){run(b,one(Cuts.source(file)));});
      smartButton(row,file);
      row=group(line);
      button(row,'','Save audio',function(){Studio.original(file,line);},'bare');
      button(row,'','Add a track',function(){review(true,Cuts.source(file),file);},'bare');
      button(row,'','Splice',function(){review(false,Cuts.source(file),file);},'bare');
    });
    if(!mix.sources.length)help(box,'This project started from a score. Add a recording to keep it here.');
    back(box);
  }
  function lines(){
    var parts=[];
    mix.tracks.forEach(function(track,i){
      var voices=[];
      track.notes.forEach(function(n){var id=n.part||'';if(voices.indexOf(id)===-1)voices.push(id);});
      if(!voices.length)voices=[''];
      if(mix.notation && mix.notation.piano && !i && voices.indexOf('voice')>0){
        voices.splice(voices.indexOf('voice'),1);voices.unshift('voice');
      }
      voices.forEach(function(v,k){
        var notes=track.notes.filter(function(n){return (n.part||'')===v;});
        var name=track.name+(voices.length>1?' · '+(k+1):'');
        parts.push({id:'track'+i+'v'+k+'-',owner:i,mode:track.mode,notes:notes,name:name,exportName:name,
          instrument:track.instrument && track.instrument!=='auto'?track.instrument:(notes[0]||{}).instrument|| (track.mode==='guitar'?'guitar':'auto')});
      });
    });
    return parts;
  }
  var ranges, singleNote;
  function notation(parts){
    var style=mix.notation||{};
    return {clefs:mix.clefs||{},fifths:style.fifths,minor:style.minor,
      triplets:style.triplets,origin:style.origin,
      piano:!!(style.piano && parts.length===2 && !parts[1].owner)};
  }
  function score(){
    var box=panel('Project score'), parts=lines(), options=notation(parts);
    options.prefix='project-';
    options.onClef=function(id){
      var pane=panel('Clef'), key=id==='solo'?parts[0].id:id;
      help(pane,'This changes how this part is written. The pitches stay the same.');
      [['auto','Auto'],['treble','Treble clef'],['bass','Bass clef']].forEach(function(c){
        button(pane,'',c[1],function(){
          var next=clone(mix);(next.clefs||(next.clefs={}))[key]=c[0];
          commit(next,'Clef',index,from,to);score();
        });
      });
      back(pane,score);
    };
    if(!parts.some(function(t){return t.notes.length;})){help(box,'No notes found yet. Try adding a melody.');back(box);return;}
    var row=group(box);
    button(row,'Play','Play mix',function(b){run(b,mix);},'primary');
    button(row,'ScorePlay','Hear notes',function(b){run(b,mix,{scoreOnly:true});});
    help(box,'Tap one note to change it. Drag across several notes to edit the recording underneath.');
    if(!staff){
      staff=document.createElement('div');staff.id='mixStaff';
      drag=PhraseSelect.attach(staff,function(id,first,count){ranges(id,first,count);});
    }
    box.appendChild(staff);staff.scrollTop=0;
    ranges=function(id,first,count){
      var part=parts.length===1?parts[0]:parts.filter(function(p){return p.id===id;})[0];
      if(!part)return;
      var left=part.notes[first], right=part.notes[first+count-1];
      index=part.owner;from=left.start;to=right.start+right.duration;
      singleNote=count===1?selected().notes.indexOf(left):-1;
      edit(singleNote);
    };
    Score.multi(staff,parts,mix.bpm,parts.length===1?function(n){ranges(null,n,1);}:function(id,n){ranges(id,n,1);},options);
    var events=[],notes=[];
    parts.forEach(function(t){
      t.notes.forEach(function(n,k){
        if(!mix.tracks[t.owner].mute){
          events.push({start:n.start,duration:n.duration,index:notes.length});
          notes.push({part:t.id,index:k});
        }
      });
    });
    follower=Follow.create({box:staff,notes:notes,events:events,duet:parts.length>1,local:true,prefix:'project-'});
    back(box);
  }
  function changePitch(box,i){
    var n=selected().notes[i], options=[];
    for(var j=21;j<=108;j++)options.push([j,Tab.name(j)]);
    var pitch=choices(box,'Pitch','Pitch',options,n.midi);
    var row=group(box);
    button(row,'Write','Save note',function(){
      var next=clone(mix), note=next.tracks[index].notes[i];
      note.midi=+pitch.value;Tab.fit([note]);commit(next,'Note edit',index,from,to);
    });
    help(box,'Writing a note keeps your recording intact. To edit a recording, choose Files and tap Smart fix.');
  }
  function exports(){
    var box=panel('Export mix');
    help(box,'Save the mix as you hear it, including track levels and fades.');
    button(box,'Play','Listen first',function(b){run(b,mix);});
    button(box,'Wav','Save mix · WAV',function(b){
      run(b,mix,{},function(buffer){Studio.mix(buffer,box);});
    },'primary');
    if(mix.tracks.some(function(t){return t.notes.length;})){
      button(box,'Xml','Export MusicXML',function(){
        var parts=lines(), xml=Score.multiXml(parts,mix.bpm,item.title,notation(parts));
        if(api.bridge){api.bridge.postMessage('xml:'+xml);return;}
        var a=el(box,'a');a.href=URL.createObjectURL(new Blob([xml],{type:'application/vnd.recordare.musicxml+xml'}));
        a.download='Tabulate-project.musicxml';a.click();box.removeChild(a);setTimeout(function(){URL.revokeObjectURL(a.href);},60000);
      });
      help(box,'The written score includes muted tracks.');
    }
    back(box);
  }
  root.ProjectDesk={init:function(h){api=h;},open:open,dismiss:dismiss,stop:stop,refresh:refresh,references:references};
}(window));
