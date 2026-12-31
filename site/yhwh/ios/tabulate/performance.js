// One event plan drives live playback and portable, stereo WAV exports.
(function(root){
  'use strict';
  var api;
  function one(notes,mode){
    var end=0,events=[],origin=notes[0].start;
    notes.forEach(function(n,i){
      var e={start:n.start-origin,duration:n.duration,index:i,midi:n.midi,part:n.part,mode:mode};
      end=Math.max(end,e.start+e.duration);events.push(e);
      // The chord has one selectable symbol. Extra tones share its clock and
      // must not displace the main event in Follow's per-staff cursor.
      if(mode!=='percussion')(n.chord||[]).forEach(function(midi){
        events.push({start:e.start,duration:e.duration,index:-1,midi:midi,part:n.part,mode:mode});
      });
    });
    return {events:events,duration:end+.14};
  }
  function plan(item,mode){
    var main=one(item.notes,mode);
    var events=main.events.slice(), duration=main.duration, count=0;
    if(item.project && item.layers) item.layers.forEach(function(layer){
      if(layer.mute)return;
      var line=layer.notes||item.notes;
      if(!line.length)return;
      count++;
      var part=one(line,layer.mode||mode);
      var delay=layer.delay||0;
      part.events.forEach(function(event){
        event.index=-1;
        event.start+=delay;
        events.push(event);
      });
      duration=Math.max(duration,part.duration+delay);
    });
    events.sort(function(a,b){return a.start-b.start;});
    return {events:events,duration:duration,volume:1/Math.sqrt(count+1)};
  }
  function sound(ac,bus,event,when,speed) {
    api.pluck(ac,bus,event,when,Math.max(.05,event.duration/speed));
  }
  function output(ac,mix){
    var bus=ac.createGain();bus.gain.value=mix.volume;
    bus.connect(ac.destination);
    return bus;
  }
  function download(host,take,mode,speed){
    var Offline=root.OfflineAudioContext||root.webkitOfflineAudioContext;
    if(!Offline)return;
    var button=add(host,'button','Save score audio · WAV');
    button.id='scoreWav';
    button.onclick=function(){
      button.disabled=true;button.textContent='Rendering…';
      function error(){
        button.disabled=false;button.textContent='Try again';
        add(host,'p','Could not create this audio file. Try a shorter score.','danger');
      }
      try{
        var mix=plan(take,mode),rate=44100;
        var ac=new Offline(2,Math.ceil((mix.duration/speed+.1)*rate),rate), bus=output(ac,mix);
        mix.events.forEach(function(e){sound(ac,bus,e,.02+e.start/speed,speed);});
        ac.oncomplete=function(event){
          if(!document.body.contains(button)||document.getElementById('shade').hidden)return;
          button.disabled=false;button.textContent='Save score audio · WAV';
          try{Studio.score(event.renderedBuffer,host);}catch(e){error();}
        };
        var request=ac.startRendering();
        if(request && request.catch)request.catch(error);
      } catch(e){error();}
    };
  }
  function add(box,tag,text,cls,act) {
    var n=document.createElement(tag);if(text)n.textContent=text;
    if(cls)n.className=cls;if(act)n.onclick=act;box.appendChild(n);return n;
  }
  root.PerformancePlayer={init:function(h){api=h;},plan:plan,output:output,sound:sound,
    download:download,name:function(){return 'Score';}};
}(window));
