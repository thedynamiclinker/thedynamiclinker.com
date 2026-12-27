// Render a new copy. Full audio submission uses a separate, explicit connection.
(function(root) {
  'use strict';
  var bridge, view, transfer, outgoing;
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
    if(!t || ['audioReady','audioCancel','error','saved','audioPlan'].indexOf(key)<0) return false;
    if(key==='audioReady'){
      if(t.pos===t.data.length) {
        t.report.textContent=t.callback?'Confirm the upload on this device.':'Choose where to save your audio.';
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
      transfer=null;
      if(t.callback){t.report.textContent='';t.callback(key,msg);}
      else t.report.textContent=msg||(key==='audioCancel'?'Save cancelled.':'Saved audio.');
    }
    return true;
  }
  function attach(take,host,request,callback){
    if(!request.url || transfer)return callback('error','The audio service is unavailable.');
    if(request.text.length>74000)return callback('error','Choose a shorter take before attaching audio.');
    var ext=take.extension||'wav';
    function fail(e){callback('error',e.name==='AbortError'?'Canceled. No delivery confirmed.':e.message||'Could not open the audio file.');}
    if(!bridge && request.url && !root.confirm('Upload '+take.title+' and your instructions to '+new URL(request.url).hostname+'? The service may charge for this request.'))return callback('audioCancel','Canceled.');
    Originals.read(take.audioId).then(function(bytes){
      if(!document.body.contains(host) || document.getElementById('shade').hidden)return;
      if(!bytes || !bytes.byteLength || bytes.byteLength>24*1024*1024)throw Error('Choose a recording up to 24 MB.');
      if(!/^(wav|mp3|m4a|webm|ogg|aac|flac|mp4|caf|aif)$/.test(ext))throw Error('Export a WAV copy to share this format.');
      if(bridge){
        var report=el(host,'p','','sub exportReport');
        var data={ext:ext,text:request.text};
        if(request.url){data.url=request.url;data.token=request.token;}
        var message='agentAudio:'+JSON.stringify(data);
        if(message.length>148000)throw Error('Choose a shorter passage.');
        transfer={data:new Uint8Array(bytes),pos:0,report:report,callback:callback};
        var active=transfer;
        transfer.timer=setTimeout(function(){
          if(transfer===active){bridge.postMessage('audio:abort');event('error','Unable to start transfer. Check that the installed app is up to date.');}
        },30000);
        bridge.postMessage(message);
        return;
      }
      var file=new File([bytes],'Tabulate-'+take.id+'.'+ext,{type:'audio/'+({mp3:'mpeg',m4a:'mp4'}[ext]||ext)});
      {
        var form=new FormData();form.append('instructions',request.text);form.append('audio',file);
        var headers=request.token?{Authorization:'Bearer '+request.token}:{};
        var controller=root.AbortController?new AbortController():null;
        var active=outgoing=controller||{};
        var timeout=setTimeout(function(){if(controller)controller.abort();},120000);
        return fetch(request.url,{method:'POST',body:form,headers:headers,credentials:'omit',redirect:'error',
          referrerPolicy:'no-referrer',cache:'no-store',signal:controller?controller.signal:undefined}).then(function(response){
          if(!response.ok)throw Error('Audio agent returned HTTP '+response.status+'.');
          var wave=/^audio\/(?:x-)?wav(?:e)?(?:;|$)/i.test(response.headers.get('content-type')||'');
          var max=wave?8388608:32000;
          if(+response.headers.get('content-length')>max)throw Error('Response too large.');
          function finish(bytes){
            if(bytes.byteLength>max)throw Error('Response too large.');
            if(!wave)return new TextDecoder().decode(bytes);
            var u=new Uint8Array(bytes),pieces=[];
            for(var i=0;i<u.length;i+=12288)pieces.push(btoa(String.fromCharCode.apply(null,u.subarray(i,i+12288))));
            return 'data:audio/wav;base64,'+pieces.join('');
          }
          if(!response.body || !response.body.getReader)return response.arrayBuffer().then(finish);
          var reader=response.body.getReader(),total=0,parts=[];
          function receive(){return reader.read().then(function(chunk){
            if(chunk.done)return new Blob(parts).arrayBuffer().then(finish);
            total+=chunk.value.length;
            if(total>max){reader.cancel();throw Error('Response too large.');}
            parts.push(chunk.value);return receive();
          });}
          return receive();
        }).then(function(text){
          clearTimeout(timeout);
          if(outgoing!==active)return;
          outgoing=null;callback('audioPlan',text);
        },function(e){clearTimeout(timeout);if(outgoing===active){outgoing=null;fail(e);}});
      }
    }).catch(fail);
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
    if(!take.notes.length){box.hidden=true;return;}
    var duet=!!take.parts && take.part==='both';
    box.hidden=false;
    if(v.shown!==take || v.width!==box.clientWidth){
      // Scope the engraving before insertion so its IDs never duplicate the editor's.
      var layout={clientWidth:box.clientWidth};
      if(duet)Score.multi(layout,Parts.tracks(take),take.bpm,null,{clefs:take.clefs});
      else Score.render(layout,take.notes,take.bpm,null,(take.mode==='percussion' || (!v.edited && v.config.drums))?'percussion':'sheet',
        {clefs:{solo:(take.clefs||{})[take.parts?take.part:'solo']}});
      box.innerHTML=layout.innerHTML.replace(/ id="/g,' id="preview-');
      v.shown=take;v.width=box.clientWidth;
    }
    v.follow=Follow.create({box:box,events:previewEvents(take,fixed && take.repair),
      notes:take.notes,duet:duet,local:true,prefix:'preview-'});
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
    if(outgoing && outgoing.abort)outgoing.abort();outgoing=null;
    if(transfer && (!transfer.finished || transfer.callback)){
      clearTimeout(transfer.timer);bridge.postMessage('audio:abort');transfer=null;
    }
  }
  function play(v,clip,button,label,fixed) {
    var same=v.current===button;
    stop(v);
    if (same) return;
    var ac=v.config.audio(), source=ac.createBufferSource();
    source.buffer=clip;source.connect(ac.destination);
    var offset=+v.seek.value;v.seek.max=clip.duration;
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
      else Parts.ids(config.take.parts).forEach(function(id){add(config.take.parts[id],id);});
    }
    return {raw:raw,notes:notes};
  }
  var sounds={original:'Original recording',hat:'Hi-hat',openHat:'Open hi-hat',kit:'Drum kit',kick:'Kick drum',
    snare:'Snare drum',ride:'Ride cymbal',tom:'Tom',clap:'Hand clap',brush:'Brush',rim:'Rim click',
    bass:'Bass guitar',guitar:'Guitar',piano:'Piano',strings:'Bowed strings'};
  // Model replies are data only. Enforce bounded edits and preview before applying.
  function parse(text,config) {
    if(typeof text!=='string'||text.length>32000) throw Error('Invalid reply.');
    var data=JSON.parse(text.trim().replace(/^\x60{3}(json)?\s*/i,'').replace(/\s*\x60{3}$/,''));
    function check(ok){if(!ok)throw Error('This plan contains an unsupported edit or a value outside the recording.');}
    function valid(n,a,b){return typeof n==='number' && isFinite(n) && n>=a && n<=b;}
    check(data && typeof data==='object' && !Array.isArray(data));
    if(data.sample!=null)return Instruments.parse(data);
    if(data.unsupported)throw Error('No design returned');
    if(Array.isArray(data.voices)){
      var design=SoundDesign.parse(data,config.take.audioLength);
      var title=typeof data.title==='string' && !/[{}<>]/.test(data.title)?data.title.trim().slice(0,38):'';
      var desc=typeof data.description==='string' && !/[{}<>]/.test(data.description)?data.description.slice(0,500):'';
      return {title:title||'New sound',hasLength:data.duration!=null,options:{design:design,from:design.from,to:design.duration},changes:[],description:desc};
    }
    var duration=config.take.audioLength, options={};
    Object.keys(data).forEach(function(k){check(['noise','gain','piano','pitch','timing','from','to','edits','drum','mix','pitches','description'].indexOf(k)>=0);});
    if(data.drum && data.drum!=='original'){
      check(typeof data.drum==='string' && Object.prototype.hasOwnProperty.call(sounds,data.drum));
      check(config.part && config.part.notes.length && Array.isArray(data.edits) && !data.edits.length);
      options.drum=data.drum;options.mix=data.mix==null?1:data.mix;
      check(valid(options.mix,0,1));
      if(data.pitches!=null){
        check(Array.isArray(data.pitches) && data.pitches.length<=128 && data.pitches.every(function(n){return valid(n,28,88) && n%1===0;}));
        options.pitches=data.pitches;
      }
    }
    if(data.description!=null)check(typeof data.description==='string' && data.description.length<=600);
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
    return {options:options,notes:notes,changes:changes,description:data.description||''};
  }
  function ask(config){
    var box=config.dialog('Smart fix'),take=config.take;
    var info=el(box,'div',null,'fixTitle');
    el(info,'strong',take.title);
    el(info,'span',Number(take.audioLength).toFixed(1)+' s'+(config.drums?' · '+take.notes.length+' hits':''));
    var request=el(box,'textarea',null,'request');
    request.setAttribute('aria-label','Audio instructions');request.maxLength=1200;
    request.placeholder='Describe a sound or an edit…';
    if(config.prompt!=null)request.value=config.prompt;
    else if(take.demo)request.value='Reduce the talking from 21 to 27 seconds. Keep the piano sounding natural.';
    var instruments=Instruments.mount(box,request,config.audio);
    var suggestions=el(box,'details',null,'fixIdeas');el(suggestions,'summary','Try an idea');
    var examples=el(suggestions,'div',null,'fixExamples');
    function suggestion(name,instruction){
      action(examples,name,function(){request.value=instruction;suggestions.open=false;request.dispatchEvent(new Event('input'));},'bare');
    }
    suggestion('Tuba','Replace my voice with a real tuba. Keep the notes and timing.');
    suggestion('Flute','Make this sound like a flute.');
    suggestion('20 s hi-hat','Make this sound like a hi-hat and extend it to 20 seconds.');
    suggestion('Hi-hat','Make this sound like a hi-hat.');
    suggestion('Drum kit','Turn this into a drum kit.');
    suggestion('Bass guitar','Make this sound like a bass guitar.');
    if(!config.drums)suggestion('Reduce noise','Reduce background noise.');
    var progress=el(box,'div'), clip=null, ac, prepared, hits=null;
    function read(){
      ac=config.audio();
      if(clip)return Promise.resolve(clip);
      return Originals.read(take.audioId).then(function(bytes){
        return new Promise(function(resolve,reject){
          if(!bytes)return reject(Error('Missing recording'));
          ac.decodeAudioData(bytes,resolve,reject);
        });
      }).then(function(value){clip=value;return clip;});
    }
    function prepare(message,local){
      prepared=config;hits=null;
      return read().then(function(buffer){
        if(local && local.sample && !config.drums && !/\b(?:ta[pb]s?|tapping|claps?|knocks?)\b/i.test(message))return;
        var voice=local && local.drum, percussion=(local && local.percussion) || (voice && !/^(original|bass|guitar|piano|strings)$/.test(voice));
        var taps=QuickFix.taps(message), empty=config.part && !config.part.notes.length;
        if((!config.drums && (taps || percussion)) || empty){
          var beats=QuickFix.hits(buffer);
          if(beats.length && (empty || taps || !config.part || beats.length>=config.part.notes.length)){
            hits=beats;prepared=Object.create(config);
            prepared.part={raw:hits,notes:hits};prepared.drums=true;
          }
        }
      });
    }
    Smart.mount(box,{take:take,dialog:config.dialog,field:request,prepare:prepare,
      resume:function(text){config.prompt=text;ask(config);},
      description:'Musical analysis · Audio stays here',
      file:function(wav){return SoundDesign.inputAudio(take,clip,encode,wav);},
      sample:function(message){return Instruments.plan(message);},
      local:function(message){return Instruments.plan(message)||QuickFix.plan(message,take.audioLength)||SoundDesign.fallback(message,take.audioLength);},
      lock:function(busy){instruments.hidden=suggestions.hidden=busy;},
      audio:function(req,done){attach(take,progress,req,done);},
      plan:function(message){
        var rules=SoundDesign.instructions+'\nFor a simple instrument substitution, prefer a recorded sample by returning {"sample":"instrument name"} with optional repeat (integer total passes), seconds (instead of repeat) or continuous (boolean). Preserve notes and timing. Match names even in other languages. If absent, design an approximation with voices and describe it as synthesized. Available samples include '+Object.keys(SampleBanks).join(', ')+'.';
        var requestedDuration=SoundDesign.duration(message);
        var tracks=prepared.part?prepared.part.notes:score(config).notes.sort(function(a,b){return a.start-b.start;});
        var accents=SoundDesign.dynamics(clip,tracks);
        var attacks=prepared.drums?tracks:QuickFix.hits(clip);
        var data={instructions:message,seconds:sec(take.audioLength),pianoDemo:!!take.demo,
          part:prepared.drums?'rhythm':!prepared.part?'mixed':Parts.kind(take,take.part)==='auto'?'melody':Parts.kind(take,take.part),
          columns:prepared.drums?['startSeconds','durationSeconds']:['startSeconds','durationSeconds','midi'],
          notes:tracks.map(function(n){return prepared.drums?[sec(n.start),sec(n.duration||.08)]:[sec(n.start),sec(n.duration),n.midi];})};
        if(requestedDuration)data.targetSeconds=requestedDuration;
        if(tracks.length)data.strength=accents.map(function(n){return sec(n.velocity);});
        if(!prepared.drums && attacks.length)data.hits=attacks.map(function(n){return sec(n.start);});
        if(JSON.stringify(data).length>68000){delete data.strength;delete data.hits;}
        return {rules:rules,input:JSON.stringify(data),apply:function(reply,receipt,flow,local,service){
          var delivered=service && typeof reply==='string' && reply.indexOf('data:audio/wav;base64,')===0;
          var plan=delivered?{options:{from:0},changes:[],description:'Received a finished WAV from your service.'}:parse(reply,prepared), o=plan.options;
          if(!delivered && !o.design && !o.samplePlan && local && local.drum && local.drum!=='original' && (o.drum!==local.drum || !o.mix))throw Error('Wrong sound');
          if(o.drum && !o.mix)throw Error('No replacement requested');
          // A connected editor may return the legacy name for a straight
          // instrument change. Preserve custom patterns, blends and FX.
          if(local && local.sample && o.drum && sounds[o.drum]===local.sample &&
             o.mix===1 && !(o.pitches||[]).length && !o.noise && o.gain===1 &&
             !o.pitch && !o.timing && !o.piano && o.from===0 && o.to===take.audioLength){
            var sampled=Instruments.parse(local);
            sampled.description=plan.description||sampled.description;
            plan=sampled;o=sampled.options;
          }
          if(!delivered && !o.design && !o.samplePlan && !o.drum && !o.noise && o.gain===1 && !o.pitch && !o.timing && !o.piano && !plan.changes.length)
            throw Error('Empty edit');
          if(local && local.drum==='original' && o.drum)throw Error('Unexpected replacement');
          if(o.samplePlan){
            o.taps=!!config.drums || /\b(?:ta[pb]s?|tapping|claps?|knocks?)\b/i.test(message);
            o.useScore=!!config.drums || !!take.parts || !!(config.part && config.part.notes.some(function(n,i){
              var raw=config.part.raw[i];
              return !raw || n.midi!==raw.midi || Math.abs(n.start-raw.start)>.002 || Math.abs(n.duration-raw.duration)>.002;
            }));
          }else if(o.design){
            if(requestedDuration && !plan.hasLength){o.design.duration=requestedDuration;o.to=requestedDuration;}
            if(o.design.voices.length && !tracks.length && !attacks.length && o.design.voices.every(function(v){return typeof v.events==='string' && v.events!=='once';}))throw Error('Specify events');
            o.mode=take.mode;
          }else if(!delivered && requestedDuration && Math.abs(requestedDuration-take.audioLength)>.01)throw Error('Missing requested length');
          receipt.summary=plan.description;
          config.prompt=message;
          var label=delivered?'Studio edit':o.design||o.samplePlan?plan.title:o.drum?sounds[o.drum]:plan.changes.length?'Note edit':o.noise?'Noise reduced':o.gain!==1?'Volume edit':'Edited';
          var work=score(config);
          if(plan.changes.length){work.notes=plan.notes;o.notes=plan.notes;}
          if(o.drum){o.percussion=prepared.drums;o.hits=hits||undefined;}
          o.cancelled=function(){return !flow.active();};
          o.onProgress=function(f){flow.status('Making your copy · '+Math.round(100*f)+'%');};
          flow.progress(o.samplePlan?'Matching your notes to '+label+'…':o.design||o.drum?'Making your recording…':'Editing a copy…');
          Promise.resolve().then(function(){
            if(!flow.active())return;
            if(delivered)return finishedWave(ac,reply,o,prepared.drums);
            if(o.samplePlan)return Instruments.render(ac,clip,o.samplePlan,accents,SoundDesign.dynamics(clip,attacks),o);
            if(o.design)return SoundDesign.render(ac,clip,o.design,accents,SoundDesign.dynamics(clip,attacks),o);
            return o.drum?DrumFix.render(ac,clip,prepared.part.notes,o):Repair.render(ac,clip,work.raw,work.notes,o);
          }).then(function(out){
            if(!flow.active())return;
            if(!out || !changedAudio(clip,out,o)){
              flow.fail('No audible change detected. Your original is safe. Try another edit.');return;
            }
            flow.progress('Saving to History…');
            config.saveCopy(out,o,label).then(function(item){
              if(!flow.active())return;
              receipt.copy=item.id;Smart.log(receipt,'Saved '+item.title+' in History.');
              flow.finish();
              result(config,item,clip,out,label,receipt,o);
            },function(){
              if(flow.active())flow.fail('Could not save a new recording. Free up some space and try again. Your original is safe.');
            });
          }).catch(function(err){
            if(flow.active())flow.fail(err.userMessage || (o.samplePlan?'Could not render those samples. Try a shorter, single-line recording.':delivered?'The returned WAV could not be used. Check its format and length.':o.drum?'No clear hits in this section. Try a recording with distinct taps.':'Could not edit this recording. Try a shorter passage.'));
          });
        }};
      }
    });
  }
  // A rendering service can return its own performance directly. Do not
  // interpret its sound as a preset or apply any further synthesis.
  function finishedWave(ac,reply,o,drums){
    if(reply.length>11184838)throw Error('Large WAV');
    var data=atob(reply.slice(reply.indexOf(',')+1));
    if(data.length<44 || data.length>8388608 || data.slice(0,4)!=='RIFF' || data.slice(8,12)!=='WAVE')throw Error('Invalid WAV');
    var bytes=new Uint8Array(data.length);
    for(var i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i);
    var view=new DataView(bytes.buffer);
    if(data.slice(12,16)!=='fmt ' || [1,3,65534].indexOf(view.getUint16(20,true))<0 ||
       view.getUint16(22,true)>2 || view.getUint32(24,true)<8000)throw Error('Use PCM');
    return new Promise(function(resolve,reject){ac.decodeAudioData(bytes.buffer,resolve,reject);}).then(function(buffer){
      if(o.cancelled() || buffer.duration>300)throw Error('Check duration');
      var notes=[],samples=buffer.getChannelData(0);
      var tracker=new GuitarTracker(buffer.sampleRate,function(n){if(notes.length<2900)notes.push(n);},null,'melody');
      if(!drums){tracker.push(samples);tracker.finish();}
      if(!notes.length){notes=QuickFix.hits(buffer).slice(0,2900);drums=true;}
      o.to=buffer.duration;o.outputNotes=notes;o.outputMode=drums?'percussion':'sheet';
      return buffer;
    });
  }
  function changedAudio(clip,out,o){
    if(out.length!==clip.length)return true;
    var energy=0,diff=0;
    for(var c=0;c<out.numberOfChannels;c++){
      var a=clip.getChannelData(Math.min(c,clip.numberOfChannels-1)), b=out.getChannelData(c);
      for(var j=Math.floor(o.from*out.sampleRate);j<Math.min(b.length,Math.ceil(o.to*out.sampleRate));j+=5){
        energy+=a[j]*a[j];diff+=(a[j]-b[j])*(a[j]-b[j]);
      }
    }
    return diff>=Math.max(1e-10,energy*1e-6);
  }
  function result(config,item,clip,out,label,receipt,options){
    var host=config.dialog('Your edit is ready');
    var v=view={config:config,start:Math.max(0,options.from-.35),edited:true,proposal:item,clip:clip,fixed:out};
    var card=el(host,'div',null,'fixCard');card.id='fixResult';
    el(card,'span','✓  Saved to History','fixSaved');
    el(card,'strong',item.title);
    var meta=Number(out.duration).toFixed(1)+' s · WAV';
    if(item.mode==='percussion')meta+=' · '+item.notes.length+' hits';
    el(card,'span',meta);
    var canvas=el(card,'canvas');canvas.width=700;canvas.height=110;canvas.setAttribute('aria-hidden','true');
    var ctx=canvas.getContext('2d'), sample=out.getChannelData(0), peaks=[], max=.001;
    for(var i=0;i<116;i++){
      var peak=0;
      for(var j=Math.floor(i*sample.length/116);j<(i+1)*sample.length/116;j++)peak=Math.max(peak,Math.abs(sample[j]));
      peaks.push(peak);max=Math.max(max,peak);
    }
    function paint(){
      ctx.clearRect(0,0,700,110);
      peaks.forEach(function(level,i){
        ctx.fillStyle=i/peaks.length<+seek.value/out.duration?'#f6bf72':'#bbd8b7';
        var h=Math.max(2,Math.round(52*Math.sqrt(level/max)));ctx.fillRect(3+6*i,55-h,3,h*2);
      });
    }
    var seek=v.seek=el(card,'input');seek.type='range';seek.min=0;seek.max=out.duration;seek.step=.01;seek.value=v.start;
    seek.setAttribute('aria-label','Playback position');
    seek.oninput=function(e){if(e && v.current)v.scrub=true;paint();};paint();
    seek.onchange=function(){var resume=v.current;stop(v);v.start=+seek.value;if(resume)resume.click();};
    var actions=el(host,'div',null,'row fixListen');
    function listen(fixed,text){
      var b=action(actions,text,function(){play(v,fixed?out:clip,b,text,fixed);},fixed?'primary':'');
      b.id=fixed?'afterAudio':'beforeAudio';
    }
    listen(true,'Play edit');listen(false,'Original');
    v.staff=el(host,'div');v.staff.id='previewScore';v.staff.hidden=true;
    var choices=el(host,'div',null,'row fixListen');
    var open=action(choices,'Open take',function(){config.openCopy(item);});open.id='openEdit';
    var exportFile=action(choices,'Export WAV',function(){stop(v);deliver(encode(out,false),'wav',label.replace(/[^A-Za-z0-9_-]+/g,'-'),host);});exportFile.id='saveWav';
    if(options.samplePlan)el(card,'span',Instruments.parse(options.samplePlan).description);
    var note=receipt.local?'Edited on this device. ':'';
    el(host,'p',note+'Your original is still in History.','sub');
    Smart.activity(host,item,receipt);
  }
  function open(config) {
    if(config.ask)return ask(config);
    var host=config.dialog('Fix audio'), take=config.take, duration=take.audioLength;
    var v=view={config:config, start:take.demo?Math.min(20.5,duration):0};
    var work=score(config);
    var settings=take.repair||{from:0,to:duration,gain:1,pitch:true,timing:true,piano:!!take.demo,noise:take.demo ? 0.85 : 0.45};
    var form=el(host,'div',null,'mix');
    function slider(title,key,min,max){
      var label=el(form,'label',title), out=el(label,'output');
      var input=el(label,'input');input.type='range';input.id='mix-'+key;
      input.min=min;input.max=max;input.step=.01;input.value=settings[key];
      function update(){out.textContent=Math.round(input.value*100)+'%';}
      update();input.oninput=function(){update();changed();};return input;
    }
    var sound,blend;
    if(config.part && config.part.notes.length){
      var group=el(form,'label','Sound');sound=el(group,'select');sound.id='mix-drum';
      Object.keys(sounds).forEach(function(key){el(sound,'option',sounds[key]).value=key;});
      sound.value=settings.drum||'original';
      if(settings.mix==null)settings.mix=1;
      blend=slider('Replacement mix','mix',0,1);
    }
    var noise=slider('Noise reduction','noise',0,1), gain=slider('Volume','gain',.5,2);
    function toggle(key,label){
      var group=el(form,'label',null,'choice'), input=el(group,'input');input.type='checkbox';input.id='mix-'+key;
      input.checked=settings[key];input.onchange=changed;el(group,'span',label);return input;
    }
    var piano=toggle('piano','Piano'), pitch=toggle('pitch','Pitch edits'), timing=toggle('timing','Timing edits');
    function syncSound(){
      var replace=sound && sound.value!=='original';
      if(blend)blend.parentNode.hidden=!replace;
      noise.parentNode.hidden=!!replace;
      piano.parentNode.hidden=config.drums||!!replace;
      pitch.parentNode.hidden=timing.parentNode.hidden=!work.notes.length||!!replace;
    }
    if(sound)sound.onchange=function(){syncSound();changed();};
    syncSound();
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
      if(sound && sound.value!=='original'){
        options.drum=sound.value;options.mix=+blend.value;options.percussion=!!config.drums;
        if(settings.pitches && settings.drum===options.drum)options.pitches=settings.pitches;
      }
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
        if(options.drum)return DrumFix.render(config.audio(),clip,config.part.notes,options);
        return Repair.render(config.audio(),clip,work.raw,work.notes,options);
      }).then(function(out){
        render.disabled=v.running=false;
        if(options.cancelled()||!out){feedback.textContent='';return;}
        stop(v);v.fixed=out;after.disabled=false;save.hidden=false;
        take.repair=settingsCopy;config.store();
        seek.value=v.start;seek.oninput();
        var notice=!changedAudio(v.clip,out,options)?'No audible change detected. Try another setting or choose a sound.':
          options.drum?sounds[options.drum]+' · '+config.part.notes.filter(function(n){return n.start>=options.from && n.start<options.to;}).length+' hits · '+Math.round(options.mix*100)+'% replacement.':
          'Ready. Compare both versions at the same point, then save a copy.';
        feedback.textContent=notice;
        after.scrollIntoView({block:'nearest'});
      }).catch(function(e){
        render.disabled=v.running=false;
        feedback.textContent=options.cancelled()?'':options.drum && e.message?e.message:'Could not prepare audio. Try a shorter take or reopen the recording.';
      });
    }
    read().catch(function(){feedback.textContent='The recording could not be opened.';render.disabled=true;});
  }
  root.Studio={wave:encode,mix:function(buffer,host){deliver(encode(buffer,true),'wav','project',host);},score:function(buffer,host){deliver(encode(buffer,true),'wav','score',host);},pause:function(){stop(view);},open:open,close:close,original:original,init:function(b){bridge=b;},event:event};
}(window));
