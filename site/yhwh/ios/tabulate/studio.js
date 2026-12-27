// Render a new copy. Full audio submission uses a separate, explicit connection.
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
      transfer=null;
      t.report.textContent=msg||(key==='audioCancel'?'Save cancelled.':'Saved audio.');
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
  function followPreview(v,fixed){
    var box=v.staff, take=fixed && v.proposal ? v.proposal:v.config.take;
    if((fixed && !v.proposal) || !take.notes || !take.notes.length){box.hidden=true;return;}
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
    v.follow=Follow.create({box:box,events:Follow.original(take,false),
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
  function inputAudio(take,clip,bytes){
    var mimes={wav:'wav',mp3:'mpeg',mp4:'mp4',m4a:'mp4',webm:'webm',ogg:'ogg'};

    var ext=take.extension||'wav',mime=mimes[ext],converted=false;
    if(!bytes || !bytes.byteLength)throw Error('No file');
    // Match the API's supported MIME types. A 40 MiB data URL carries
    // all 24 MiB imports and a full five-minute 48 kHz mono capture.
    var room=30*1024*1024-128;
    if(!mime || bytes.byteLength>room){
      // Format conversion only. Keep the full duration and both channels
      // whenever possible, including for lossless imports such as FLAC.
      var channels=Math.min(2,clip.numberOfChannels);
      var rate=Math.min(clip.sampleRate,Math.floor(room/2/channels/clip.duration));
      if(rate<8000)throw Error('File too long');
      if(rate===clip.sampleRate)bytes=encode(clip,false);
      else{
        var length=Math.floor(clip.duration*rate),tracks=[];
        for(var ch=0;ch<channels;ch++){
          var src=clip.getChannelData(ch),pos=0,dest=new Float32Array(length);
          for(var j=0;j<length;j++){
            var end=Math.min(src.length,Math.round((j+1)*clip.sampleRate/rate)),sum=0,start=pos;
            while(pos<end)sum+=src[pos++];
            dest[j]=sum/Math.max(1,end-start);
          }
          tracks.push(dest);
        }
        bytes=encode({length:length,sampleRate:rate,numberOfChannels:channels,getChannelData:function(c){return tracks[c];}},false);
      }
      mime='wav';converted=true;
    }
    var u=new Uint8Array(bytes),parts=[];
    for(var i=0;i<u.length;i+=12288)parts.push(btoa(String.fromCharCode.apply(null,u.subarray(i,i+12288))));
    return {url:'data:audio/'+mime+';base64,'+parts.join(''),converted:converted,bytes:bytes.byteLength};
  }
  function decode(ac,bytes){
    // Web Audio detaches its input and may resample for playback. Always
    // persist and export the remote bytes, never a round trip through PCM.
    return new Promise(function(resolve,reject){ac.decodeAudioData(bytes.slice(0),resolve,reject);});
  }
  function receive(ac,reply){
    var prefix='data:audio/wav;base64,';
    if(reply.indexOf(prefix)!==0 || reply.length>prefix.length+4*Math.ceil(25165824/3))throw Error('Invalid WAV');
    var raw=atob(reply.slice(prefix.length));
    if(raw.length<44 || raw.length>25165824 || raw.slice(0,4)!=='RIFF' || raw.slice(8,12)!=='WAVE')throw Error('Invalid WAV');
    var bytes=new Uint8Array(raw.length);
    for(var i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    return decode(ac,bytes.buffer).then(function(buffer){
      if(!buffer.length)throw Error('Empty WAV');
      return {buffer:buffer,bytes:bytes.buffer};
    });
  }
  function sameSamples(a,b){
    if(a.sampleRate!==b.sampleRate || a.length!==b.length || a.numberOfChannels!==b.numberOfChannels)return false;
    for(var c=0;c<a.numberOfChannels;c++){
      var x=a.getChannelData(c),y=b.getChannelData(c);
      for(var i=0;i<x.length;i++)if(x[i]!==y[i])return false;
    }
    return true;
  }
  function ask(config){
    var box=config.dialog('Smart fix'),take=config.take;
    var info=el(box,'div',null,'fixTitle');
    el(info,'strong',take.title);
    el(info,'span',String(take.extension||'wav').toUpperCase()+' · '+Number(take.audioLength||take.length||0).toFixed(1)+' s');
    var request=el(box,'textarea',null,'request');
    request.setAttribute('aria-label','Audio instructions');
    request.placeholder='What would you like to change?';
    var clip,ac;
    Smart.mount(box,{take:take,field:request,
      file:function(){
        ac=config.audio();
        return Originals.read(take.audioId).then(function(bytes){
          if(!bytes || !bytes.byteLength)throw Error('Missing recording');
          return decode(ac,bytes).then(function(value){clip=value;return inputAudio(take,clip,bytes);});
        });
      },
      accept:function(reply,flow){
        return Promise.resolve().then(function(){return receive(ac,reply);}).then(function(output){
          if(!flow.active())return;
          if(sameSamples(clip,output.buffer)){
            var message='OpenAI returned identical audio. No duplicate was saved. You can revise your request and submit again.';
            flow.unchanged(message,function(){deliver(output.bytes,'wav','returned',box);});
            return;
          }
          flow.progress('Saving the returned file to History…');
          return config.saveCopy(output,flow.active).then(function(item){
            if(!flow.active())return;
            flow.receipt.copy=item.id;
            Smart.log(flow.receipt,'Saved '+item.title+' · '+output.buffer.duration.toFixed(1)+' s in History.');
            flow.finish();
            result(config,item,clip,output,flow.receipt);
          },function(){
            if(!flow.active())return;
            // A storage problem should never cost the user a paid render.
            Smart.log(flow.receipt,'Storage full. Export the WAV before closing.');
            flow.finish();
            result(config,null,clip,output,flow.receipt);
          });
        });
      }
    });
  }
  function result(config,item,clip,output,receipt){
    var out=output.buffer;
    var host=config.dialog('Your edit is ready');
    var v=view={config:config,start:0,edited:true,proposal:item,clip:clip,fixed:out};
    var card=el(host,'div',null,'fixCard');card.id='fixResult';
    el(card,'span',item?'✓  Saved to History':'Storage full · Export before closing','fixSaved');
    el(card,'strong',item?item.title:'Your edited recording');
    var meta=Number(out.duration).toFixed(1)+' s · WAV';
    if(item && item.mode==='percussion')meta+=' · '+item.notes.length+' hits';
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
    if(item){var open=action(choices,'Open take',function(){config.openCopy(item);});open.id='openEdit';}
    var exportFile=action(choices,'Export WAV',function(){stop(v);deliver(output.bytes,'wav','edit',host);});exportFile.id='saveWav';
    if(item)action(host,'Edit this version',function(){config.openCopy(item);document.getElementById('ask').click();},'bare').id='editAgain';
    el(host,'p','Your original recording is unchanged.','sub');
    Smart.activity(host,item||config.take,receipt);
  }
  root.Studio={wave:encode,mix:function(buffer,host){deliver(encode(buffer,true),'wav','project',host);},score:function(buffer,host){deliver(encode(buffer,true),'wav','score',host);},pause:function(){stop(view);},open:ask,close:close,original:original,init:function(b){bridge=b;},event:event};
}(window));
