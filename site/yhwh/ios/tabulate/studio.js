// Render a new copy. Never hand a credential or audio data to the score planner.
(function(root) {
  'use strict';
  var bridge, view, transfer;
  function el(host,tag,text,cls) {
    var item=document.createElement(tag);
    if(text!=null) item.textContent=text;
    if(cls) item.className=cls;
    host.appendChild(item);
    return item;
  }
  function action(host,label,run,cls) {
    var b=el(host,'button',label,cls);b.onclick=run;return b;
  }
  function clamp(t,lo,hi){return Math.min(hi,Math.max(lo,t));}
  function clone(x){return JSON.parse(JSON.stringify(x));}
  function sec(x){return Math.round(100*x)/100;}
  function encode(buffer,protectPeaks) {
    var size=buffer.length, rate=buffer.sampleRate, count=Math.min(2,buffer.numberOfChannels);
    var bytes=size*count*2, wav=new ArrayBuffer(44+bytes), data=new DataView(wav);
    function tag(at,s){for(var j=0;j<s.length;j++)data.setUint8(at+j,s.charCodeAt(j));}
    tag(0,'RIFF');data.setUint32(4,36+bytes,true);tag(8,'WAVEfmt ');
    data.setUint32(16,16,true);data.setUint16(20,1,true);data.setUint16(22,count,true);
    data.setUint32(24,rate,true);data.setUint32(28,rate*count*2,true);
    data.setUint16(32,count*2,true);data.setUint16(34,16,true);
    tag(36,'data');data.setUint32(40,bytes,true);
    // Reduce the entire mix together if overlapping parts would clip.
    var scale=32768;
    if(protectPeaks){
      var peak=0;
      for(var k=0;k<count;k++){
        var track=buffer.getChannelData(k);
        for(var j=0;j<size;j++)peak=Math.max(peak,Math.abs(track[j]));
      }
      if(peak>.98)scale*=.98/peak;
    }
    for(var c=0;c<count;c++){
      var samples=buffer.getChannelData(c);
      for(var i=0;i<size;i++)data.setInt16(44+2*(i*count+c),clamp(Math.round(samples[i]*scale),-32768,32767),true);
    }
    return wav;
  }
  function transmit(value) {
    var t=transfer;
    clearTimeout(t.timer);
    if(value!=='finish') t.timer=setTimeout(function(){
      if(transfer!==t)return;
      bridge.postMessage('audio:abort');event('error','The file transfer stopped. Try again.');
    },30000);
    bridge.postMessage('audio:'+value);
  }
  function event(key,msg) {
    var t=transfer;
    if(!t || ['audioReady','audioCancel','error','saved'].indexOf(key)<0) return false;
    if(key==='audioReady'){
      if(t.pos===t.data.length) {
        t.report.textContent='Choose where to save your audio.';
        t.finished=true;transmit('finish');
      } else {
        var end=Math.min(t.data.length,t.pos+49152), block='';
        for(;t.pos<end;t.pos+=8192) block+=String.fromCharCode.apply(null,t.data.subarray(t.pos,Math.min(end,t.pos+8192)));
        t.pos=end;
        t.report.textContent='Preparing audio · '+Math.round(100*end/t.data.length)+'%';
        transmit('data:'+btoa(block));
      }
    }else{
      clearTimeout(t.timer);
      t.report.textContent=msg||(key==='audioCancel'?'Save cancelled.':'Saved audio.');
      transfer=null;
    }
    return true;
  }
  function deliver(bytes,ext,name,box) {
    var note=box.querySelector('.exportReport')||el(box,'p','','sub exportReport');
    note.setAttribute('role','status');
    if(bridge) {
      if(transfer){note.textContent='Another export is in progress.';return;}
      transfer={data:new Uint8Array(bytes),pos:0,report:note};
      transmit('open:'+ext);return;
    }
    var a=el(box,'a');
    a.href=URL.createObjectURL(new Blob([bytes],{type:ext==='wav'?'audio/wav':'application/octet-stream'}));
    a.download='Tabulate-'+name+'.'+ext;
    a.click();box.removeChild(a);
    setTimeout(function(){URL.revokeObjectURL(a.href);},60000);
    note.textContent='Check Downloads for your audio file.';
  }
  function original(take,host){
    Originals.read(take.audioId).then(function(bytes){
      if (!bytes) throw Error();
      if(document.body.contains(host))deliver(bytes,take.extension||'wav','original',host);
    }).catch(function(){el(host,'p','Could not load the original recording.','danger');});
  }
  // The fixed WAV can use edited timing in just one part of the original.
  function previewEvents(take,options){
    var raw=Follow.original(take,false);
    if(!options || !options.timing)return raw;
    var adjusted=Follow.original(take,true);
    if(options.from<=0 && options.to>=take.audioLength)return adjusted;
    var events=[];
    function within(notes,from,to){
      notes.forEach(function(note){
        var a=Math.max(from,note.start), b=Math.min(to,note.start+note.duration);
        if(b>a)events.push({index:note.index,start:a,duration:b-a});
      });
    }
    within(raw,0,options.from);
    within(adjusted,options.from,options.to);
    within(raw,options.to,take.audioLength);
    return events;
  }
  function followPreview(v,fixed){
    var box=v.staff, take=fixed && v.proposal ? v.proposal:v.config.take;
    if(!take.notes.length)return;
    var duet=!!take.parts && take.part==='both';
    box.hidden=false;
    if(v.shown!==take || v.width!==box.clientWidth){
      // Scope the engraving before insertion so its IDs never duplicate the editor's.
      var layout={clientWidth:box.clientWidth};
      if(duet)Score.duet(layout,take.parts.voice.notes,take.parts.guitar.notes,take.bpm,null,{clefs:take.clefs});
      else Score.render(layout,take.notes,take.bpm,null,v.config.drums?'percussion':'sheet',
        {clefs:{solo:(take.clefs||{})[take.parts?take.part:'solo']}});
      box.innerHTML=layout.innerHTML.replace(/ id="/g,' id="preview-');
      v.shown=take;v.width=box.clientWidth;
    }
    v.follow=Follow.create({box:box,events:previewEvents(take,fixed && take.repair),
      notes:take.notes,duet:duet,local:true,prefix:'preview-'});
    var panel=document.getElementById('panel'), bounds=panel.getBoundingClientRect();
    var bottom=box.getBoundingClientRect().bottom+8;
    var top=v.current.getBoundingClientRect().top-8;
    if(top<bounds.top || bottom>bounds.bottom)
      panel.scrollTop+=Math.min(top-bounds.top,bottom-bounds.bottom);
  }
  function stop(v) {
    if(!v) return;
    if(v.src){
      v.src.onended=null;
      try{v.src.stop();}catch(e){}
      v.src.disconnect(); v.src=null;
    }
    if(v.current){v.current.textContent=v.currentLabel;v.current=null;}
    if(v.follow){v.follow.stop();v.follow=null;}
    v.scrub=false;
    clearInterval(v.timer);
  }
  function close() {
    if(view){stop(view);view=null;}
    if(transfer && !transfer.finished){
      clearTimeout(transfer.timer);bridge.postMessage('audio:abort');transfer=null;
    }
  }
  function play(v,clip,button,label,fixed) {
    var same=v.current===button;
    stop(v);
    if (same) return;
    var ac=v.config.audio(), source=ac.createBufferSource();
    source.buffer=clip;source.connect(ac.destination);
    var offset=+v.seek.value;
    if(offset>=clip.duration-0.01) offset=0;
    button.textContent='Stop';
    v.src=source;v.current=button;v.currentLabel=label;
    source.onended=function(){stop(v);v.seek.value=v.start;v.seek.oninput();};
    followPreview(v,fixed);
    var at=ac.currentTime;
    source.start(0,offset);
    function tick(){
      if(v.scrub)return;
      var t=offset+ac.currentTime-at;
      if(v.follow)v.follow.update(t);
      v.seek.value=t;v.seek.oninput();
    }
    tick();
    v.timer=setInterval(tick,30);
  }
  function score(config) {
    var raw=[], notes=[];
    function add(track,part) {
      var offset=raw.length;
      raw=raw.concat(clone(track.raw).map(function(n){n.sourcePart=part;return n;}));
      clone(track.notes).forEach(function(n,i){
        n.sourcePart=part;n.sourceIndex=offset+(n.sourceIndex==null?i:n.sourceIndex);notes.push(n);
      });
    }
    if(!config.drums){
      if(config.part)add(config.part);
      else{add(config.take.parts.voice,'voice');add(config.take.parts.guitar,'guitar');}
    }
    return {raw:raw,notes:notes};
  }
  // Model replies are data only. Enforce bounded edits and preview before applying.
  function parse(text,config) {
    if(typeof text!=='string'||text.length>32000) throw Error('Paste a short JSON reply.');
    var data=JSON.parse(text.trim().replace(/^\x60{3}(json)?\s*/i,'').replace(/\s*\x60{3}$/,''));
    function check(ok){if(!ok)throw Error('This plan contains an unsupported edit or a value outside the recording.');}
    function valid(n,a,b){return typeof n==='number' && isFinite(n) && n>=a && n<=b;}
    check(data && typeof data==='object' && !Array.isArray(data));
    var duration=config.take.audioLength, options={};
    Object.keys(data).forEach(function(k){check(['noise','gain','piano','pitch','timing','from','to','edits'].indexOf(k)>=0);});
    ['piano','pitch','timing'].forEach(function(k){check(typeof data[k]==='boolean');options[k]=data[k];});
    check(valid(data.noise,0,1)&&valid(data.gain,0.5,2));
    options.noise=data.noise;options.gain=data.gain;
    options.from=data.from==null?0:data.from;options.to=data.to==null?duration:data.to;
    check(valid(options.from,0,duration)&&valid(options.to,0,duration+.01)&&options.from<options.to);
    options.to=Math.min(options.to,duration);
    var notes=config.part?clone(config.part.notes):[], seen={}, changes=[];
    check(Array.isArray(data.edits)&&data.edits.length<=64);
    data.edits.forEach(function(e){
      check(!config.drums && e && valid(e.note,1,notes.length) && e.note%1===0 && !seen[e.note]);
      check(Object.keys(e).every(function(k){return ['note','midi','shiftMs'].indexOf(k)>=0;}));
      seen[e.note]=true;
      var n=notes[e.note-1], before=Tab.name(n.midi), old=n.start;
      check(e.midi!=null||e.shiftMs!=null);
      if(e.midi!=null){
        check(valid(e.midi,36,88)&&e.midi%1===0);n.midi=e.midi;options.pitch=true;
      }
      if(e.shiftMs!=null){
        check(valid(e.shiftMs,-500,500));n.start+=e.shiftMs/1000;options.timing=true;
        check(n.start>=0 && n.start<duration);
      }
      changes.push('Note '+e.note+' · '+before+' → '+Tab.name(n.midi)+(n.start!==old?' · '+e.shiftMs+' ms':''));
    });
    notes.forEach(function(n,i){
      if(i) check(n.start>notes[i-1].start);
      if(i && (seen[i+1]||seen[i]))notes[i-1].duration=Math.min(notes[i-1].duration,n.start-notes[i-1].start);
    });
    if(changes.length)Tab.fit(notes);
    return {options:options,notes:notes,changes:changes};
  }
  function ask(config) {
    var box=config.dialog('Smart fix');
    el(box,'p','Describe a change. Review the suggested notes and audio settings before saving.');
    var request=el(box,'textarea',null,'request');
    request.setAttribute('aria-label','Audio instructions');
    request.maxLength=1200;
    request.placeholder='Reduce room noise and lower note 3 by a half step.';
    if(config.take.demo) request.value='Reduce the talking from 21 to 27 seconds. Keep the piano sounding natural.';
    if(!config.part)el(box,'p','For individual note changes, select Voice or Guitar first.','sub');
    el(box,'p','Only your instructions, notes and timing go to the model. Audio processing happens on this device.','sub');
    var go=action(box,'Choose account & model',function(){
      if(!request.value.trim()){request.focus();return;}
      var take=config.take;
      var rules='Plan a local audio edit. You have note and timing data, not audio. Return only one JSON object with this exact schema: '+
        '{"noise":0,"gain":1,"pitch":true,"timing":true,"piano":false,"from":0,"to":null,"edits":[]}. '+
        'Noise is strength from 0 to 1, gain 0.5 to 2. Piano true for piano. Pitch and timing apply score edits. '+
        'From and to are seconds limiting the processed region, null to means end. Set both to cover the whole clip unless asked for a region. '+
        'Edits is at most 64 explicit changes of the form {"note":1,"midi":60,"shiftMs":0}. '+
        'Notes are numbered starting at 1. Midi integer 36-88, shiftMs -500 through 500. Omit fields that do not change. '+
        'Do not change notes unless requested, never change order, and leave edits empty for rhythm or mixed parts. Never include code, links or extra fields.';
      var data={instructions:request.value,seconds:sec(take.audioLength),pianoDemo:!!take.demo,
        part:config.drums?'rhythm':!config.part?'mixed':take.part||'solo',
        columns:['startSeconds','durationSeconds','midi'],
        notes:config.part&&!config.drums?config.part.notes.map(function(n){return [sec(n.start),sec(n.duration),n.midi];}):[]};
      Account.open(config.dialog,{notes:take.notes,bpm:take.bpm,plan:{rules:rules,input:JSON.stringify(data),apply:function(reply){
        var plan=parse(reply,config);config.ask=false;open(config,plan);
      }}});
    },'primary');
    go.id='planRequest';
    action(box,'Use manual controls',function(){config.ask=false;open(config);});
  }
  function open(config,plan) {
    if(config.ask)return ask(config);
    var host=config.dialog('Fix audio'), take=config.take, duration=take.audioLength;
    var v=view={config:config, start:take.demo?Math.min(20.5,duration):0};
    var work=score(config);
    if(plan && plan.changes.length) {
      work.notes=plan.notes;
      v.proposal=Object.create(take);v.proposal.notes=plan.notes;
      if(take.parts){
        v.proposal.parts=Object.create(take.parts);
        v.proposal.parts[take.part]={notes:plan.notes,raw:config.part.raw};
      }
      el(host,'p','Suggested edits · preview only','micro');
      el(host,'p',plan.changes.join('\n'),'planChanges');
    }
    var settings=plan?plan.options:take.repair||{from:0,to:duration,gain:1,pitch:true,timing:true,piano:!!take.demo,noise:take.demo ? 0.85 : 0.45};
    if(plan && settings.from>0)v.start=Math.max(0,settings.from-.5);
    var form=el(host,'div',null,'mix');
    function slider(title,key,min,max){
      var label=el(form,'label',title), out=el(label,'output');
      var input=el(label,'input');input.type='range';input.id='mix-'+key;
      input.min=min;input.max=max;input.step=.01;input.value=settings[key];
      function update(){out.textContent=Math.round(input.value*100)+'%';}
      update();input.oninput=function(){update();changed();};return input;
    }
    var noise=slider('Noise reduction','noise',0,1), gain=slider('Volume','gain',.5,2);
    function toggle(key,label){
      var group=el(form,'label',null,'choice'), input=el(group,'input');input.type='checkbox';input.id='mix-'+key;
      input.checked=settings[key];input.onchange=changed;el(group,'span',label);return input;
    }
    var piano=toggle('piano','Piano'), pitch=toggle('pitch','Pitch edits'), timing=toggle('timing','Timing edits');
    if(config.drums)piano.parentNode.hidden=true;
    if(!work.notes.length)pitch.parentNode.hidden=timing.parentNode.hidden=true;
    var fields=el(form,'div',null,'row region');
    function seconds(title,key) {
      var group=el(fields,'label',title), input=el(group,'input');
      input.type='number';input.min=0;input.max=Math.ceil(duration*100)/100;input.step='any';
      input.id='mix-'+key;input.value=sec(settings[key]);input.oninput=changed;return input;
    }
    var from=seconds('From (s)','from'), to=seconds('To (s)','to');
    el(host,'p','Changes affect this time range in the full recording. Overlapping sounds may remain or change together.','sub');
    var feedback=el(host,'p','','sub');feedback.setAttribute('role','status');
    var render=action(host,'Render fixed audio',process,'primary');
    render.id='renderAudio';
    var preview=el(host,'div',null,'preview');
    var marker=el(preview,'div',null,'row ruler');
    var stamp=el(marker,'span');
    if(take.demo)action(marker,'Hear speech at 21s',function(){stop(v);seek.value=20.5;seek.oninput();before.click();},'bare');
    var seek=v.seek=el(preview,'input');
    seek.type='range';seek.min=0;seek.max=duration;seek.step=.05;seek.value=v.start;
    seek.setAttribute('aria-label','Preview position');
    seek.oninput=function(e){
      if(e && v.current)v.scrub=true;
      stamp.textContent=(+seek.value).toFixed(1)+' / '+duration.toFixed(1)+' s';
    };seek.oninput();
    seek.onchange=function(){
      var resume=v.current;
      stop(v);v.start=+seek.value;
      if(resume)resume.click();
    };
    var actions=el(preview,'div',null,'row');
    function listen(fixed,label){
      var b=action(actions,label,function(){
        if(v.current && v.current!==b){seek.value=v.start;seek.oninput();}
        play(v,fixed?v.fixed:v.clip,b,label,fixed);
      });
      b.id=fixed?'afterAudio':'beforeAudio';b.disabled=true;return b;
    }
    var before=listen(false,'Play original'),after=listen(true,'Play fixed');
    v.staff=el(preview,'div');v.staff.id='previewScore';v.staff.hidden=true;
    var save=action(preview,'Save fixed WAV',function(){
      try{deliver(encode(v.fixed),'wav','fixed',host);}catch(e){feedback.textContent='Not enough memory to export. Try a shorter take.';}
    },'primary');
    save.id='saveWav';save.hidden=true;
    if(plan && plan.changes.length)action(host,'Apply edits to score',function(){
      config.commit(plan.notes);
    });
    action(host,'Smart fix',function(){config.ask=true;ask(config);},'bare');
    function changed(){
      stop(v);v.fixed=null;after.disabled=true;save.hidden=true;
      v.staff.hidden=true;
      if (!v.running)feedback.textContent='';
      v.generation=(v.generation||0)+1;
    }
    function read() {
      if(v.read)return v.read;
      var ac=config.audio();
      v.read=Originals.read(take.audioId).then(function(bytes){
        return new Promise(function(resolve,reject){
          if(!bytes)return reject(Error('Missing original'));
          ac.decodeAudioData(bytes,resolve,reject);
        });
      }).then(function(clip){v.clip=clip;before.disabled=false;return clip;});
      return v.read;
    }
    function process(){
      if(v.running)return;
      changed();
      var options={noise:+noise.value,gain:+gain.value,piano:!config.drums&&piano.checked,
        pitch:!config.drums&&pitch.checked,timing:!config.drums&&timing.checked,
        from:+from.value,to:+to.value===sec(duration)?duration:Math.min(+to.value,duration)};
      if(!from.value || !to.value || options.from<0 || options.from>=options.to){
        feedback.textContent='Choose a start before the end of this recording.';return;
      }
      var pass=v.generation;
      render.disabled=v.running=true;
      feedback.textContent='Preparing audio…';
      var settingsCopy=clone(options);
      options.onProgress=function(f){feedback.textContent='Making a copy · '+Math.round(100*f)+'%';};
      options.cancelled=function(){return view!==v || pass!==v.generation;};
      read().then(function(clip){
        if(options.cancelled())return;
        return Repair.render(config.audio(),clip,work.raw,work.notes,options);
      }).then(function(out){
        render.disabled=v.running=false;
        if(options.cancelled()||!out){feedback.textContent='';return;}
        stop(v);v.fixed=out;after.disabled=false;save.hidden=false;
        take.repair=settingsCopy;config.store();
        seek.value=v.start;seek.oninput();
        feedback.textContent='Ready. Compare both versions at the same point, then save a copy.';
        after.scrollIntoView({block:'nearest'});
      }).catch(function(e){
        render.disabled=v.running=false;
        feedback.textContent=options.cancelled()?'':'Could not prepare audio. Try a shorter take or reopen the recording.';
      });
    }
    read().catch(function(){feedback.textContent='The recording could not be opened.';render.disabled=true;});
  }
  root.Studio={score:function(buffer,host){deliver(encode(buffer,true),'wav','score',host);},pause:function(){stop(view);},open:open,close:close,original:original,init:function(b){bridge=b;},event:event};
}(window));
