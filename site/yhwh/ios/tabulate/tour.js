// The bundled performance goes through the same decoder and analysis as an import.
(function(root) {
  'use strict';
  var api, step=0, active, pages, sample;
  function $(id){return document.getElementById(id);}
  function add(host,tag,text,cls,fn){
    var n=document.createElement(tag);
    if(text)n.textContent=text;
    if(cls)n.className=cls;
    if(fn)n.onclick=fn;
    host.appendChild(n);return n;
  }
  function markOff(){
    var all=document.querySelectorAll('.tourTarget');
    for(var i=0;i<all.length;i++)all[i].classList.remove('tourTarget');
  }
  function finish(){
    api.silence();
    active=null;markOff();$('tour').hidden=true;
    $('tour').textContent='';
    $('demo').hidden=!!api.take().audioId;
  }
  function show(i) {
    if(!active || i>=pages.length)return finish();
    api.silence();
    var box=$('tour'), p=pages[i];step=i;box.hidden=false;box.textContent='';markOff();
    var header=add(box,'div',null,'row');
    add(header,'span','Moonlight Sonata  ·  '+(i+1)+' / '+pages.length,'micro');
    add(header,'button','End tour','bare',finish).id='endTour';
    add(box,'h3',p[0]);add(box,'p',p[1]);
    var controls=add(box,'div',null,'row');
    var back=add(controls,'button','Back','bare',function(){show(step-1);});back.disabled=!i;
    if(p[2])add(controls,'button',p[2],'lessonAction',p[3]);
    add(controls,'button',i===pages.length-1?'Done':'Next','primary',function(){show(step+1);}).id='tourNext';
    p[4].forEach(function(id){if($(id))$(id).classList.add('tourTarget');});
    box.scrollIntoView({block:'start'});
  }
  function ready(take) {
    active=take;$('demo').hidden=true;
    pages=[
      ['Listen to the room','This is the piano as it was recorded. Jump to the conversation around 21 seconds, then tap Original to stop.','Hear 21s',function(){
        if($('original').getAttribute('aria-pressed')==='true')$('original').click();
        $('seek').value=21;$('original').click();
      },['original']],
      ['Listen to the notes','Follow the gold box during Original or Play score. Tap 1× to slow down and check for missing or extra notes. Tap Pure tones to try Studio piano or Swing trio. Changing the sound leaves your score and recording intact.','Play score',function(){$('play').click();},['play','speed','instrument']],
      ['Read it three ways','Tap the clef at the left to try Treble or Bass. The pitches stay the same. Try Percussion to see hits as Xs. Guitar tab gives string and fret numbers. For low piano notes, raise the score an octave in Fix up first.','Try rhythm',function(){api.mode('percussion');},['sheetMode','guitarMode','rhythmMode']],
      ['Correct a note','Tap a note. Change Pitch to move it up or down, Timing to move it earlier or later, or remove an extra note. Save, then listen again.','Edit first note',function(){api.mode('sheet');api.edit(0);},['score']],
      ['Sing a correction','Drag across some notes or fret numbers. Tap Start singing, sing the phrase, then stop. Review the new pitches and keep the original timing if you like.','Try 3 notes',function(){api.mode('sheet');api.sing(0,Math.min(3,take.notes.length));},['score','tab']],
      ['Tidy up the score','Fix up can move notes to a scale or straighten the beat. Use the little help buttons to learn the terms. Restore original brings back the first transcription.','Fix up',function(){api.mode('sheet');$('fix').click();},['fix']],
      ['Clean the performance','Choose Render fixed audio. Compare Play original with Play fixed at 21 seconds. Adjust noise reduction, then save a WAV copy. The original stays intact.','Fix audio',function(){api.mode('sheet');api.openStudio(false);},['studio']],
      ['Describe a change','Use Smart fix to reduce speech from 21 to 27 seconds, or change a note by number. Check the suggested settings and preview the audio before saving.','Smart fix',function(){api.openStudio(true);},['ask']],
      ['Keep or share','Open History to search by name or opening notes. Star a favorite or rename it. Choose Make project to add instruments and restore earlier edits in Versions. Share a score link, export MusicXML or save the audio separately.','Share',function(){$('share').click();},['share','takes','allTakes']],
      ['Try your own music','Choose Solo for one melody or Voice + guitar for two parts. Select Percussion before recording claps. Tap Record and Stop, or Import a recording. Find this tour again in History.','',null,['single','mixed','record','import']]
    ];
    show(0);
  }
  function start() {
    TakeHistory.studio();
    var box=api.dialog('Moonlight Sonata');
    add(box,'p','A 40-second piano performance with some deliberate interruptions. Listen for the conversation, then try filtering it out.');
    add(box,'p','Tabulate will listen for a single line and save a new take. You can follow the guide or explore on your own.','sub');
    var button=add(box,'button','Transcribe & start tour','primary',function(){
      button.disabled=true;
      function run(){
        try {
          if(!document.body.contains(button)||$('shade').hidden)return;
          var bytes=atob(root.moonlightAudio), audio=new Uint8Array(bytes.length);
          for(var i=0;i<bytes.length;i++)audio[i]=bytes.charCodeAt(i);
          var clip=new Blob([audio],{type:'audio/mpeg'});
          clip.name='Moonlight Sonata.mp3';
          api.close();finish();api.mode('sheet');$('single').click();api.importAudio(clip,true);
        } catch(e){api.status('Could not open the piano demo. Try opening the app again.',true);}
      }
      try{api.audio();}catch(e){}
      if(root.moonlightAudio)return run();
      sample=add(document.head,'script');
      sample.onload=run;
      sample.onerror=function(){button.disabled=false;add(box,'p','The piano demo is unavailable. Reopen the app online and try again.','danger');};
      sample.src='demo-audio.js';
    });
    button.id='startDemo';
  }
  root.Tour={init:function(config){api=config;},ready:ready,start:start,
    update:function(take,busy){
      if(active && !busy && active!==take)finish();
      $('demo').hidden=!!take.audioId||!!busy||!!active;
      $('tour').hidden=!active||!!busy;
    }};
}(window));
