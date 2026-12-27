// One event plan drives live playback and portable, stereo WAV exports.
(function(root){
  'use strict';
  var api;
  function styles(){
    return [{id:'pure',name:'Pure tones',description:'Listen to the pitches and rhythm alone.'}].concat(Ensemble.styles);
  }
  function byId(id){return styles().filter(function(s){return s.id===id;})[0]||styles()[0];}
  function one(notes,bpm,style,mode){
    if(style!=='pure')return Ensemble.arrange(notes,bpm,style,mode);
    var end=0,events=[],origin=notes[0].start;
    notes.forEach(function(n,i){
      var e={start:n.start-origin,duration:n.duration,index:i,midi:n.midi,part:n.part,instrument:n.instrument,pure:true};
      end=Math.max(end,e.start+e.duration);events.push(e);
    });
    return {events:events,duration:end+.14};
  }
  function plan(item,mode){
    var main=one(item.notes,item.bpm,byId(item.style).id,mode);
    var events=main.events.slice(), duration=main.duration, count=0;
    if(item.project && item.layers) item.layers.forEach(function(layer){
      if(layer.mute)return;
      var line=layer.notes||item.notes;
      if(!line.length)return;
      count++;
      var part=one(line,layer.bpm||item.bpm,layer.style,layer.mode||mode);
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
    if(event.pure)api.pluck(ac,bus,event,when,Math.max(.05,event.duration/speed));
    else Ensemble.sound(ac,bus,event,when,speed);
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
  function picker(take){
    var box=api.dialog('Playback style');
    add(box,'p','Pick a sound to hear the score. The written notes and original recording stay the same.','sub');
    styles().forEach(function(style){
      var b=add(box,'button',null,'instrument',function(){
        api.close();
        if((take.style||'pure')!==style.id)api.change(take,style.name,function(){take.style=style.id;});
        api.play();
      });
      b.setAttribute('data-instrument',style.id);
      b.setAttribute('aria-pressed',String((take.style||'pure')===style.id));
      add(b,'strong',style.name);add(b,'small',style.description);
    });
    if(take.id && !take.project)add(box,'button','Make project to add instruments',null,function(){
      if(api.project(take)) layers(take);
    });
    if(take.project)add(box,'button','Add instrument',null,function(){layers(take);});
    if(!take.id)add(box,'p','Record or import a take to start a project.','sub');
  }
  function shortNotes(t){
    var notes=t.parts?Parts.first(t.parts):t.notes;
    return (notes||[]).map(function(n){return {midi:n.midi,start:n.start,duration:n.duration};});
  }
  function layers(item) {
    var box=api.dialog('Project instruments');
    add(box,'p','Lead · '+Guide.term(byId(item.style).name),'micro');
    (item.layers||[]).forEach(function(part,i){
      var line=add(box,'div',null,'partRow');
      add(line,'strong',(i+1)+' · '+Guide.term(byId(part.style).name));
      add(line,'small',(part.title||'Same score')+(part.delay?' · +'+part.delay+' s':''));
      var row=add(line,'div',null,'row');
      add(row,'button',part.mute?'Unmute':'Mute','bare',function(){
        api.change(item,part.mute?'Unmuted part':'Muted part',function(){part.mute=!part.mute;});layers(item);
      });
      add(row,'button','Remove part','bare danger',function(){
        api.change(item,'Removed part',function(){item.layers.splice(i,1);});layers(item);
      });
    });
    var candidates=[{title:'This score · follows your edits',take:null}];
    api.list().forEach(function(other){
      if(other===item)return;
      if(other.parts){
        Parts.ids(other.parts).forEach(function(name){
          var track=other.parts[name];
          if(track.notes.length)candidates.push({title:other.title+' · '+Guide.term(Parts.name(other,name)),take:other,track:track});
        });
      }else if(other.notes.length)candidates.push({title:other.title,take:other,track:other});
    });
    add(box,'p','Layer another instrument on this score or copy a part from a saved take. First notes line up. Adjust the start to stagger the parts.','sub');
    var src=api.select(box,'Music',candidates.map(function(c,i){return [i,c.title];}),0);
    src.id='layerScore';
    var choices=styles().filter(function(s){return s.id!=='pure';});
    var instrument=api.select(box,'Instrument',choices.map(function(s){return [s.id,s.name];}),item.style==='piano'?'acoustic':'piano');
    instrument.id='layerSound';
    var offset=api.select(box,'Start after',[[0,'At the start'],[.5,'Half a beat'],[1,'One beat'],[2,'Two beats'],[4,'One bar']],0);
    var save=add(box,'button','Add instrument','primary',function(){
      var option=candidates[+src.value], part={style:instrument.value,delay:Math.round(+offset.value*60000/item.bpm)/1000};
      if(option.take) {
        part.title=option.title;
        part.notes=shortNotes(option.track);part.bpm=option.take.bpm;
        part.mode=option.take.mode;
      }
      api.change(item,'Added '+byId(part.style).name,function(){
        (item.layers||(item.layers=[])).push(part);
      });
      api.close();api.play();
    });
    save.id='addInstrument';
  }
  root.PerformancePlayer={init:function(h){api=h;},plan:plan,output:output,sound:sound,picker:picker,
    layers:layers,download:download,name:function(id){return byId(id).name;}};
}(window));
