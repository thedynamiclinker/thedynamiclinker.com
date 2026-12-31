// Keep this file ES5-compatible for older Safari. Originals live in a separate device store.
// A take contains pitches, times and suggested string/fret pairs only.
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function elem(tag, text, cls) {
    var el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function btn(text, action, cls) {
    var el = elem('button',text,cls);
    el.onclick = action;
    return el;
  }
  function status(text, error) {
    $('status').textContent = text;
    $('status').className = error ? 'error' : '';
  }
  function clock(sec) {
    var t = Math.max(0,Math.floor(sec));
    return Math.floor(t/60)+':'+('0'+t%60).slice(-2);
  }
  var bridge = window.TabulateAndroid || (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.tabulate);
  var storageKey = 'tabulate.v1', state = {serial:0,takes:[]}, saved = true;
  var restKey='tabulate.showAllRests';
  try {Score.showAllRests=localStorage.getItem(restKey)==='on';} catch(ignore) {}
  var take, previous, busy = '', recording, webInput, generation = 0, stopping = false;
  var sound, playback, speed = 1, lastFocus, dirty = false;
  var wave = $('wave'), ctx = wave.getContext('2d'), levels = [], latest, ticks = 0;
  var guitar = false, drums = false;
  var mixed=false, patch=null, inputPlan=Parts.plan(), recordingFor=null;
  function combined(){return !!(take.parts && take.part==='both');}
  function currentTrack(){return take.parts && !combined()?take.parts[take.part]:take;}
  function merge(parts) {
    var out=[];
    Parts.ids(parts).forEach(function(part){
      parts[part].notes.forEach(function(n,i){
        out.push({midi:n.midi,chord:n.chord,start:n.start,duration:n.duration,s:n.s,f:n.f,part:part,index:i,instrument:parts[part].instrument||part});
      });
    });
    return out.sort(function(a,b){return a.start-b.start;});
  }
  function selectPart(item,part){
    item.part=part;
    item.notes=part==='both'?merge(item.parts):item.parts[part].notes;
  }
  function showPart(part) {
    if (!take.parts || busy) return;
    silence();
    if (part==='both' || !guitar) switchView('sheet');
    selectPart(take,part);
    load(take);
    status(combined()?'Tap a note on any staff to edit its part.':(take.notes.length?'Play, fix or share just this part.':'No clear notes found in this part.'));
  }
  function source(multiple) {
    mixed=multiple;
    $('single').setAttribute('aria-pressed',String(!multiple));
    $('mixed').setAttribute('aria-pressed',String(multiple));
    $('partSetup').hidden=!multiple;
    $('partPlan').textContent=Parts.describe(inputPlan);
  }
  function sourceFor(item){
    inputPlan=Parts.plan(item.inputPlan);
    source(!!(item.inputPlan || (item.parts && !(item.notation && item.notation.piano))));
  }
  ['both'].concat(Parts.slots).forEach(function(id){
    $(id+'Part').onclick=function(){showPart(id);};
  });
  $('single').onclick=function(){source(false);status(tip());};
  $('mixed').onclick=function(){
    if (drums || guitar) choose('sheet');
    source(true);status(tip());
  };
  function hints(retryFirst){
    if(busy)return;
    var old=take;
    Parts.open({dialog:dialog,select:select,btn:btn,piano:function(){
      close();source(false);switchView('sheet');
      importAudio({name:'recording.'+(old.extension||'wav')},false,old,'piano');
    },use:function(options,retry){
      close();
      inputPlan=Parts.plan(options);
      source(!!options);
      if(!retry){choose('sheet');status('Ready for a new recording or import. '+tip());return;}
      switchView('sheet');
      importAudio({name:'recording.'+(old.extension||'wav')},false,old,options?'':'single');
    }},inputPlan,!!old.audioId && Originals.state(old.audioId)==='yes',retryFirst,!!(old.parts||old.inputPlan));
  }
  $('partSetup').onclick=function(){hints(false);};
  $('recheck').onclick=function(){hints(true);};
  $('account').onclick=function(){
    Account.open(dialog);
  };
  function view() {return drums?'percussion':(guitar?'guitar':'sheet');}
  function switchView(mode) {
    drums = mode==='percussion'; guitar = mode==='guitar';
    $('sheetMode').setAttribute('aria-pressed',String(!drums && !guitar));
    $('guitarMode').setAttribute('aria-pressed',String(guitar));
    $('rhythmMode').setAttribute('aria-pressed',String(drums));
    $('tab').hidden=!guitar;
    $('score').hidden=guitar;
  }
  function choose(mode) {
    if (busy) return;
    silence();
    var timingOnly=take.mode==='percussion' && mode!=='percussion';
    var target=timingOnly?(state.takes.filter(function(t){return t.mode!=='percussion';})[0]||example()):take;
    if(mode==='percussion')source(false);
    if(target.parts && (!target.part || target.part==='both') && mode!=='sheet'){
      var keys=Parts.ids(target.parts);
      var chosen=keys.filter(function(id){return mode==='guitar' && Parts.kind(target,id)==='guitar';})[0]||keys[0];
      selectPart(target,chosen);
    }
    switchView(mode);
    load(target);
    status((timingOnly?'A percussion take has timing only. ':'')+tip());
  }
  $('sheetMode').onclick=function(){choose('sheet');};
  $('guitarMode').onclick=function(){choose('guitar');};
  $('rhythmMode').onclick=function(){choose('percussion');};
  function tip() {
    if (mixed) return 'Play together or import a recording. Tabulate estimates up to four pitched lines. Instrument hints are optional.';
    return drums ? 'Clap or drum a rhythm. Each hit becomes an X.' : guitar ? 'Set your phone near the amp. Pick one note at a time.' : 'Sing or play. Tabulate listens for a melody or both hands on piano.'; }
  function lowNotes() { return take.notes.some(function(a){return a.midi<40 || a.midi>88;}); }
  try {
    // A file-origin WebView can briefly return an older snapshot on
    // reload, even after a successful write. Take serials never decrease
    // (including on delete). Prefer the newer complete same-view index.
    var stored=JSON.parse(localStorage.getItem(storageKey));
    if(location.protocol==='file:'){
      try {
        var recent=JSON.parse(sessionStorage.getItem(storageKey));
        if(recent && Array.isArray(recent.takes) && typeof recent.serial==='number' &&
           ((!stored && !localStorage.length) || (stored && recent.serial>stored.serial)))stored=recent;
      }catch(ignore){}
    }
    if (stored && Array.isArray(stored.takes) && typeof stored.serial === 'number'){
      state=stored;
      state.takes.forEach(function(item){if(item.audioUnsaved)delete item.audioId;});
    }
  } catch (ignore) {}
  function persist(history) {
    var text=JSON.stringify(history,function(k,v){return this.parts && k==='notes'?undefined:v;});
    localStorage.setItem(storageKey,text);
    if(location.protocol==='file:'){
      try {sessionStorage.setItem(storageKey,text);}
      catch(ignore){try{sessionStorage.removeItem(storageKey);}catch(blocked){}}
    }
  }
  function store() {
    try { persist(state); saved = true; }
    catch (e) { saved=false; status('Storage unavailable. Export this take before closing.',true); }
    if(take)TakeHistory.refresh();
  }
  function remember() {
    var idx = state.takes.indexOf(take);
    if (idx >= 0) state.takes.splice(idx,1);
    if (!take.id) {
      take.id = ++state.serial;
      take.title = take.variantTitle || 'Take '+take.id;
      delete take.variantTitle;
      take.date = Date.now();
    }
    state.takes.unshift(take);
    // Only an explicit deletion may remove a saved performance.
    store();
  }
  function paint() {
    var w = wave.width, h = wave.height, count = Math.floor(w/6);
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle = '#658474';
    ctx.fillRect(0,h/2-1,w,2);
    for (var i=0;i<count;i++) {
      var a = levels[i+levels.length-count];
      if (!a) continue;
      var height = Math.max(2,Math.min(h-2,h*Math.pow(a*4,0.6)));
      ctx.fillStyle = a > 0.48 ? '#ff8769' : '#b2e2ba';
      ctx.fillRect(i*6+2,(h-height)/2,3,height);
    }
  }
  function pitch(midi,hz) {
    if (drums) {
      $('pitch').textContent = take.notes.length;
      $('hz').textContent = take.notes.length===1?'HIT':'HITS';
      return;
    }
    $('pitch').textContent = midi ? Tab.name(midi) : '–';
    $('hz').textContent = midi ? (hz||440*Math.pow(2,(midi-69)/12)).toFixed(1)+' Hz' : 'NOTE';
  }
  function drawFrame(frame) {
    latest = frame;
    if (++ticks%3===0) {
      levels.push(frame.rms);
      if (levels.length>120) levels.shift();
    }
  }
  var dragAreas=[$('score'),$('tab')].map(function(area){
    return PhraseSelect.attach(area,function(part,first,count){
      if (!busy && !drums) singFrom(first,count,part);
      else if (!busy && take.id) passage(first,count,part);
    });
  });
  function unselect(){
    dragAreas.forEach(function(area){area.clear();});
    var extra=document.querySelectorAll('.phrase-selected');
    for(var i=0;i<extra.length;i++) extra[i].classList.remove('phrase-selected');
  }
  function notationOptions(){
    var choices=take.clefs||{}, part=take.parts?take.part:'solo';
    var opts={clefs:combined()?choices:{solo:choices[part]},onClef:busy?null:chooseClef,hideTempo:!!recording};
    var style=take.notation;
    if(style && !drums){
      opts.triplets=style.triplets;opts.fifths=style.fifths;opts.minor=style.minor;opts.origin=style.origin;
      if(style.piano)opts.piano=!take.parts?style.piano:combined()?true:(part==='guitar'?'bass':'treble');
    }
    if((take.parts && !combined()) || (!take.parts && (take.partLabel || Parts.kind(take,part)!=='auto'))){
      opts.exportName=Parts.name(take,part);opts.name=Guide.term(opts.exportName);
      opts.instrument=Parts.kind(take,part);
    }
    return opts;
  }
  function chooseClef(target,current){
    if(busy || guitar || drums || !take.notes.length)return;
    var part=target==='solo' && take.parts?take.part:target;
    var old=(take.clefs||{})[part]||'auto';
    var score=$('score'), y=score.getBoundingClientRect().top;
    var heads=score.querySelectorAll('.tone rect[data-units]'), anchor=null;
    // Preserve the visible phrase if a forced clef changes the height of the staff.
    for(var i=0;i<heads.length;i++){
      var rect=heads[i].getBoundingClientRect();
      if(rect.bottom<y)continue;
      var owner=heads[i].closest('.tone');
      anchor={id:owner.id,at:Array.prototype.indexOf.call(owner.querySelectorAll('rect[data-units]'),heads[i]),top:rect.top-y};
      break;
    }
    var box=dialog('Clef');
    if(part!=='solo')box.appendChild(elem('p',Guide.term(Parts.name(take,part)),'micro'));
    box.appendChild(elem('p','A clef tells you which notes the lines mean. Change it to move the notes on the page. What you hear stays the same.','sub'));
    function option(id,title,detail){
      var button=btn('',function(){
        close();
        if(old===id)return;
        if(take.project)checkpoint(take,title);
        if(!take.clefs)take.clefs={};
        take.clefs[part]=id;
        if(take.id){
          store();
          if(!saved && take.project){applyVersion(take,take.revisions.shift());status('Storage full. Your project has not changed.',true);}
        }
        sheet();
        var group=anchor && $(anchor.id);
        if(group){
          var marks=group.querySelectorAll('rect[data-units]');
          var mark=marks[anchor.at]||marks[0];
          if(mark)score.scrollTop+=mark.getBoundingClientRect().top-score.getBoundingClientRect().top-anchor.top;
        }
      },'clefOption');
      button.setAttribute('data-clef-value',id);
      button.setAttribute('aria-pressed',String(id===old));
      var icon=elem('span',undefined,'clefIcon');
      icon.setAttribute('aria-hidden','true');
      if(id==='auto'){
        icon.innerHTML='<svg viewBox="0 0 40 40"><path d="M4 13h30m-30 7h30M4 27h30" stroke="currentColor" stroke-width="1.3"/><path d="M8 8l4 5-4 5m21 4-4 5 4 5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>';
      }else icon.innerHTML=Score.clefIcon(id);
      button.appendChild(icon);
      var copy=elem('span');
      copy.appendChild(elem('strong',title));copy.appendChild(elem('small',detail));
      button.appendChild(copy);
      var indicator=elem('span',old===id?'✓':'','clefTick');
      indicator.setAttribute('aria-hidden','true');button.appendChild(indicator);
      box.appendChild(button);
    }
    option('auto','Auto','Choose by pitch range. Switch when the music moves higher or lower.');
    option('treble','Treble clef','Keep the higher notes close to the five lines.');
    option('bass','Bass clef','Keep the lower notes close to the five lines.');
    if(current && old==='auto')box.appendChild(elem('p','Here · '+Guide.term(current==='bass'?'Bass clef':'Treble clef'),'micro'));
  }
  $('clefMenu').onclick=function(){
    if(combined()){
      var box=dialog('Clef');
      box.appendChild(elem('p','Which part would you like to change?'));
      Parts.ids(take.parts).forEach(function(part){
        box.appendChild(btn(Parts.name(take,part),function(){chooseClef(part);}));
      });
      return;
    }
    chooseClef('solo');
  };
  function sheet(scrollEnd) {
    unselect();
    Parts.render(take,busy);
    ProjectDesk.refresh(take,busy);
    $('settings').disabled=$('demo').disabled=!!busy;
    displayAudio();
    Tour.update(take,busy);
    var tab = $('tab'), notes = take.notes, offset = tab.scrollTop;
    var scoreTop=$('score').scrollTop;
    var total=notes.length;
    // Bound live engraving work on long recordings. Finish engraves the full take.
    if (recording && total>32) notes=notes.slice(-32);
    if (recording && recording.parts) notes=notes.slice().sort(function(a,b){return a.start-b.start;});
    var columns = Math.min(16, Math.max(5,Math.floor((tab.clientWidth-36)/34)));
    tab.textContent = '';
    $('kind').textContent = take.demo && /^Take \d+$/.test(take.title)?'Moonlight Sonata':take.title;
    $('count').textContent = total + (drums?(total===1?' hit':' hits'):(total===1?' note':' notes'));
    $('meta').textContent = guitar ? 'Standard · E A D G B e' : (recording && !take.bpm?'Preview':'4/4 · '+(take.bpm || 100)+' BPM');
    $('hint').textContent = busy ? (drums?'Listening for hits':'Listening for a melody') : drums?'Tap an X to edit.': 'Tap to edit · Drag to sing a fix';
    $('fix').disabled = !notes.length || !!busy;
    $('clefMenu').hidden=guitar||drums||!!busy||!notes.length;
    $('score').hidden=guitar;
    tab.hidden=!guitar;
    $('score').textContent='';
    if (!guitar) {
      if(recording && recording.preview){
        var live=recording.preview;
        $('meta').textContent='4/4 · '+live.bpm+' BPM';
        Score.multi($('score'),Parts.tracks(live),live.bpm,null,live.notation);
        $('score').scrollTop=$('score').scrollHeight;
        return;
      }
      if (notes.length) {
        if (combined()) Score.multi($('score'),Parts.tracks(take),take.bpm||100,busy?null:function(part,index){
          showPart(part);editAt(index);
        },notationOptions());
        else Score.render($('score'),notes,take.bpm||100,busy ? null : editAt,view(),notationOptions());
        $('score').scrollTop=scrollEnd ? $('score').scrollHeight : scoreTop;
      } else $('score').appendChild(elem('p',drums?'Waiting for the first hit…':'Waiting for the first note…','waiting'));
    }
    $('share').disabled=!!busy || (!notes.length && !take.audioId);
    $('play').disabled=!notes.length || !!busy;
    if(!notes.length && take.audioId && !busy){
      var empty=guitar?tab:$('score');
      empty.textContent='';
      empty.appendChild(elem('p','No notes detected here. The original recording is available below.','waiting'));
      $('hint').textContent='Audio only';
      return;
    }
    if (!guitar) return;
    if (lowNotes()) {
      tab.appendChild(elem('p','Some pitches are outside the guitar’s range. Open Sheet music or adjust the octave in Fix up.','waiting'));
      return;
    }
    var staff;
    for (var i=0;i<Math.max(notes.length,1);i++) {
      if (i%columns===0) {
        staff = elem('div',undefined,'staff');
        for (var j=0;j<6;j++) {
          var line = elem('div',undefined,'line');
          line.style.top = j*20+'%';
          line.appendChild(elem('span',Tab.labels[j]));
          staff.appendChild(line);
        }
        tab.appendChild(staff);
      }
      if (!notes[i]) continue;
      var a = notes[i], button = btn(String(a.f),edit,'note');
      button.disabled = !!busy;
      button.setAttribute('aria-label', 'Note '+(i+1)+', '+Tab.name(a.midi)+', string '+(a.s+1)+', fret '+a.f);
      button.id='n'+i;
      button.index=i;
      button.style.top=a.s*20+'%';
      button.style.left=(i%columns+0.5)*100/columns+'%';
      staff.appendChild(button);
    }
    tab.scrollTop = scrollEnd ? tab.scrollHeight : offset;
  }
  function load(item) {
    take = item;
    $('seek').value=0;
    if (item.parts) selectPart(item,item.part||'both');
    TakeHistory.refresh();
    $('tab').scrollTop = $('score').scrollTop = 0;
    sheet();
    $('time').textContent = clock(take.length);
    pitch();
    // The preview is a note envelope reconstructed from the tab.
    levels = [];
    var span = Math.max(0.1,take.length);
    var idx = 0;
    for (var i=0;i<93;i++) {
      var t=i*span/93;
      while (idx+1<take.notes.length && t>=take.notes[idx+1].start) idx++;
      var a=take.notes[idx];
      levels.push(a && t>=a.start && t<a.start+a.duration ? 0.2*Math.exp(-5*(t-a.start)) : 0);
    }
    paint();
  }
  function lock(mode) {
    busy=mode;
    $('partSetup').disabled=$('recheck').disabled=!!mode;
    $('tutorials').disabled=$('account').disabled=$('single').disabled=$('mixed').disabled=!!mode;
    $('sheetMode').disabled=$('guitarMode').disabled=$('rhythmMode').disabled=!!mode;
    document.body.className = mode ? 'live' : '';
    $('recent').hidden=!!mode || !state.takes.length;
    $('takes').disabled=$('share').disabled=$('play').disabled=$('import').disabled=$('speed').disabled=$('help').disabled=!!mode;
    $('record').disabled=false;
    $('recLabel').textContent=mode==='record' ? 'Stop' : (mode ? 'Cancel' : 'Record');
    $('source').textContent=mode==='record' ? 'Listening' : (mode==='import'?'Reading file':(mode?'Microphone':'Ready'));
  }
  // Decide how to write the music only after listening. The raw audio and
  // the source times of each note remain available independently of the grid.
  function writtenScore(upper,lower) {
    var piano=!!lower, arranged=Rhythm.arrange(upper,lower||[]);
    function line(heard,written) {
      var notes=written||heard;
      notes.forEach(function(n,i){
        if(n.sourceIndex==null)n.sourceIndex=i;
        if(written){
          var original=heard[n.sourceIndex];
          n.sourceStart=original.start;n.sourceEnd=original.start+original.duration;
        }
      });
      return Tab.fit(notes);
    }
    var high=line(upper,arranged && arranged.upper), low=piano && line(lower,arranged && arranged.lower);
    var notation=Music.signature(high,low);
    notation.piano=piano;notation.triplets=!!(arranged && arranged.triplets);
    if(arranged)notation.origin=arranged.origin;
    var score={notation:notation,bpm:arranged?arranged.bpm:Music.suggest(high).bpm,mode:'sheet'};
    if(piano){
      score.parts={voice:{instrument:'piano',partLabel:'Right hand',notes:high},
        guitar:{instrument:'piano',partLabel:'Left hand',notes:low}};
      selectPart(score,'both');
    }else score.notes=high;
    return score;
  }
  function readPiano(session,live) {
    if(!session.keyboard)return null;
    var result=live?session.keyboard.preview():session.keyboard.finish();
    if(!(result.confident || session.preferPiano) || !result.upper.length || !result.lower.length)return null;
    return writtenScore(result.upper,result.lower);
  }
  function saveScore(item,score){
    item.mode=score.mode;
    item.bpm=item.rawBpm=score.bpm;
    item.notation=item.rawNotation=score.notation;
    if(score.parts){
      item.parts=score.parts;
      Parts.ids(item.parts).forEach(function(key){var t=item.parts[key];t.raw=clone(t.notes);});
      selectPart(item,'both');
    }else{
      item.notes=score.notes;item.raw=clone(item.notes);
    }
  }
  function begin(rate,mode,retryMode) {
    lock(mode);
    take={title:mode==='import'?'Importing':'Live',notes:[],length:0};
    levels=[]; latest=null; ticks=0;
    var local = recording = {rate:rate,frames:0};
    if (mode==='record') local.mic=Originals.mic(rate);
    function accept(a,part){
      var pos=Tab.positions(a.midi)[0] || {s:-1,f:a.midi-36};
      a.s=pos.s; a.f=pos.f;
      take.notes.push(a);
      if (part) local.parts[part].notes.push(a);
      dirty=true;
    }
    if(!patch && !guitar && !drums && retryMode!=='single'){
      var plan=mixed?Parts.plan(inputPlan):Parts.plan();
      // Explicit ensemble assignments take precedence over automatic piano.
      if(plan.count<=2 && plan.names.every(function(name){return !name || name==='Piano';})){
        local.keyboard=new PianoTracker(rate);
        local.preferPiano=retryMode==='piano' || plan.hints.indexOf('piano')>=0;
        local.checkAt=6;
      }
    }
    if (mixed && !patch) {
      take.inputPlan=Parts.plan(inputPlan);local.parts={};
      Parts.slots.slice(0,take.inputPlan.count||4).forEach(function(key,i){
        var hint=take.inputPlan.hints[i];
        local.parts[key]={notes:[],instrument:hint};
        if(hint==='auto' && take.inputPlan.names[i])local.parts[key].partLabel=take.inputPlan.names[i];
      });
      local.tracker=new Duet.Multi(rate,function(slot,note){accept(note,Parts.slots[slot]);},function(frames){
        var sounding=frames.filter(function(f){return f.midi!=null;});
        drawFrame(sounding[0]||frames[0]);
      },take.inputPlan);
    } else local.tracker=new GuitarTracker(rate,accept,drawFrame,patch?'melody':drums?'percussion':guitar?'guitar':'melody');
    local.timer=setInterval(function(){
      if (latest) pitch(latest.midi,latest.hz);
      paint();
      $('time').textContent=clock(take.length);
      if(local.keyboard && mode==='record' && take.length>=local.checkAt){
        local.checkAt=take.length+3;
        local.preview=readPiano(local,true);
        dirty=true;
      }
      if (dirty) {sheet(true);dirty=false;}
    },80);
    load(take);
    if (patch) status('Sing the new notes, then tap Stop. The original stays until you apply.');
    else if (mixed) status('Listening for separate parts. The full score appears when you finish.');
    else status(mode==='import'?'Finding notes on this device…':(drums?'Clap or drum. Tap Stop to save.':'Listening. Tap Stop to finish the score.'));
  }
  function feed(samples,right) {
    if (!recording) return;
    if(recording.mic) recording.mic.push(samples);
    recording.tracker.push(samples,right);
    if(recording.keyboard)recording.keyboard.push(samples,right);
    recording.frames+=samples.length;
    take.length=recording.frames/recording.rate;
    if (busy==='record' && (take.length>=300 || take.notes.length>=2900)) stop();
  }
  function closeInput() {
    if (!webInput) return;
    var stream=webInput.stream;
    if (webInput.node) { webInput.node.onaudioprocess=null; webInput.node.disconnect(); }
    if (webInput.src) webInput.src.disconnect();
    webInput=null;
    stream.getTracks().forEach(function(track){track.stop();});
  }
  function end(error,cancel) {
    generation++;
    closeInput();
    var made=recording, delivery=recordingFor;recordingFor=null;
    if (made) {
      clearInterval(made.timer);
      made.tracker.finish();
      recording=null;
    }
    stopping=false;
    lock('');
    if (patch) {
      var request=patch, sung=made ? take.notes : [];
      patch=null;
      load(previous || take);previous=null;status(tip());
      if (error || !sung.length || cancel) {status(error || (cancel?'Edit cancelled.':'No sustained notes heard. Try singing the phrase again.'),!cancel);return;}
      request.guide={length:made.frames/made.rate,extension:'wav',title:'Sung correction',mode:'sheet',notes:clone(sung)};
      Originals.prepare(request.guide,made.mic.finish());
      reviewSinging(request,sung);return;
    }
    // A spoken or noisy take may have no clear notes. Keep the sound so the
    // user can still clean it, listen again or save it outside Tabulate.
    var keep=made && !cancel && (take.notes.length || made.file || made.frames>=made.rate*0.25);
    if (keep) {
      if(made.parts) {
        Parts.ids(made.parts).forEach(function(name){
          made.parts[name].notes.forEach(function(n,i){n.sourceIndex=i;});
        });
      } else take.notes.forEach(function(n,i){n.sourceIndex=i;});
      take.extension=made.extension||'wav';
      if(made.demo) take.demo=true;
      if(made.again){
        take.audioId=made.again.audioId;
        take.audioLength=made.again.audioLength;
        var sourceTitle=made.again.baseTitle||made.again.title;
        take.baseTitle=sourceTitle;
        take.variantTitle=sourceTitle.slice(0,55)+' · '+(mixed?'Multiple parts':'Single part');
      }else Originals.prepare(take,made.file||made.mic.finish());
    }
    var piano=keep && readPiano(made);
    if(piano){
      saveScore(take,piano);
      if(made.again)take.variantTitle=take.baseTitle.slice(0,55)+' · Piano';
      remember();load(take);
      if(saved)status('Piano · '+(take.notation.triplets?'Triplets · ':'')+'Tap a hand to listen or edit. Original keeps the performance.');
    } else if (made && take.notes.length && !cancel && made.parts) {
      var found=Parts.ids(made.parts).filter(function(key){return made.parts[key].notes.length;});
      take.mode='sheet';switchView('sheet');
      if(found.length>1){
        take.parts={};
        found.forEach(function(key,i){
          var track=made.parts[key];Tab.fit(track.notes);track.raw=clone(track.notes);
          take.parts[Parts.slots[i]]=track;
        });
        selectPart(take,'both');
      }else{
        var only=made.parts[found[0]];
        take.instrument=only.instrument;
        if(only.partLabel)take.partLabel=only.partLabel;
        take.notes=Tab.fit(only.notes);take.raw=clone(take.notes);
      }
      take.bpm=take.rawBpm=Music.suggest(take.notes).bpm;
      take.notation=take.rawNotation=Music.signature(take.notes);
      if(made.again)take.variantTitle=take.baseTitle.slice(0,55)+' · '+found.length+(found.length===1?' part':' parts');
      remember();load(take);
      if(saved)status(found.length>1 ?
        'Estimated '+found.length+' parts. Tap a part to hear it alone. Original plays the whole recording.' :
        'Found one clear line. Try Find parts to add hints and listen again.');
    } else if (made && take.notes.length && !cancel) {
      if(!guitar && !drums)saveScore(take,writtenScore(take.notes));
      else{
        Tab.fit(take.notes);
        take.bpm=Music.suggest(take.notes).bpm;
        take.mode=view();
        take.raw=clone(take.notes); take.rawBpm=take.bpm;
      }
      remember();
      load(take);
      if (saved) status(guitar?'Saved in History. Fret positions are suggestions.':'Saved in History. Tempo is estimated. Adjust it in Fix up.');
    } else if(keep) {
      take.mode=view();take.bpm=take.rawBpm=100;take.raw=[];
      remember();load(take);
      if(saved)status('Audio saved. No clear notes detected. You can still use Smart fix or play the recording.');
    } else {
      if(previous && previous.mode==='percussion' && !drums){source(false);switchView('percussion');}
      load(previous || take);
      if (!error && !cancel) error=drums?'No clear hits heard. Clap closer to the microphone.':'No clear notes heard. Move closer to the amp and try a clean tone.';
      if (cancel) status(tip());
    }
    previous=null;
    var writing;
    if (keep) {
      if(!made.again)writing=saveOriginal(take);
      if (made.demo && take.notes.length) Tour.ready(take);
    }
    if (error) status(error,true);
    if(delivery){
      var fileTake=keep && saved ? take : null;
      if(fileTake && delivery.label) {fileTake.title=delivery.label;store();}
      openTake(delivery.item);
      delivery.done(fileTake,error||(!fileTake && !cancel?'Recording could not be saved.':''),writing);
    }
  }
  function stop() {
    if (!busy || stopping) return;
    if (bridge && busy!=='import') {
      stopping=true;
      $('record').disabled=true;
      bridge.postMessage('stop');
    } else end(null,busy!=='record');
  }
  window.tabulateInput = function(type,value) {
    if (!bridge) return;
    if (Studio.event(type,value)) return;
    if (type==='start' && !recording && busy!=='import') {
      if (!previous) previous=take;
      begin(+value,'record');
    } else if (type==='pcm' && recording && busy==='record') {
      var b=atob(value), samples=new Float32Array(b.length/2);
      for (var i=0;i<samples.length;i++) {
        var x=b.charCodeAt(i*2) | (b.charCodeAt(i*2+1)<<8);
        samples[i]=(x>=32768?x-65536:x)/32768;
      }
      feed(samples);
    } else if (type==='stop' && busy && busy!=='import') end(null,busy==='waiting');
    else if (type==='saved') {close();status(value);}
    else if (type==='error') {
      if (busy && busy!=='import') end(value);
      else status(value,true);
    }
  };
  function audio() {
    var Audio=window.AudioContext || window.webkitAudioContext;
    if (!sound || sound.state==='closed') sound=new Audio();
    if (sound.resume && sound.state!=='running') sound.resume();
    return sound;
  }
  function record() {
    if (busy) return stop();
    silence();
    previous=take;
    var id=++generation;
    lock('waiting');
    sheet();
    status('Allow microphone access to start.');
    if (bridge) return bridge.postMessage('start');
    var media=navigator.mediaDevices;
    if (!media || !media.getUserMedia) return end('Live input needs a newer browser. Import an audio file or open a score link from your phone.');
    function failed(err) {
      if (id===generation) end(err && (err.name==='NotAllowedError'||err.name==='SecurityError') ?
        'Microphone blocked. Allow access in browser settings or import a recording.' :
        'Could not start the microphone. Check your input or import a recording.');
    }
    try {
      var ac=audio();
      media.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1}}).then(function(stream){
        if (id!==generation) {stream.getTracks().forEach(function(t){t.stop();});return;}
        webInput={stream:stream};
        var src=webInput.src=ac.createMediaStreamSource(stream);
        // ScriptProcessor is intentional for Safari versions without worklets.
        var node=webInput.node=ac.createScriptProcessor(2048,1,1);
        begin(ac.sampleRate,'record');
        node.onaudioprocess=function(event){
          if (generation===id) feed(event.inputBuffer.getChannelData(0));
        };
        src.connect(node);
        node.connect(ac.destination);
        if (ac.resume) ac.resume();
        stream.getAudioTracks()[0].onended=function(){if (generation===id) end('The audio input disconnected.');};
        setTimeout(function(){if (id===generation && recording && !recording.frames) end('No audio received. Check your microphone and try again.');},4000);
      }).catch(failed);
    } catch(e) {failed(e);}
  }
  function importAudio(file,demo,again,retryMode) {
    if (!file || busy) return;
    silence();
    if (file.size>24*1024*1024) return status('Choose a clip under 24 MB and five minutes.',true);
    previous=take;
    var id=++generation;
    lock('import');sheet();status('Opening your recording…');
    var reader=new FileReader();
    function fail() { if (id===generation) end('Unable to read that file. Try a shorter WAV, MP3 or M4A.',true); }
    reader.onerror=fail;
    function decode(original){
      if(id!==generation)return;
      if(!original)return fail();
      try {
        audio().decodeAudioData(original.slice(0),function(buffer){
          if (id!==generation) return;
          if (!buffer || buffer.duration>300) return end('Choose a clip up to five minutes long.',true);
          begin(buffer.sampleRate,'import',retryMode);
          recording.file=original;recording.again=again;
          recording.demo=!!demo;
          var ext=(file.name||'').split('.').pop().toLowerCase();
          recording.extension=/^(wav|mp3|m4a|ogg|flac|aac|mp4|webm|caf|aif)$/.test(ext)?ext:'bin';
          var left=buffer.getChannelData(0), right=buffer.numberOfChannels>1?buffer.getChannelData(1):null;
          var i=0;
          function chunk() {
            if (generation!==id) return;
            var to=Math.min(left.length,i+Math.round(buffer.sampleRate*0.65));
            var samples=left.subarray(i,to);
            if (right && !mixed) for (var k=i;k<to;k++) left[k]=(left[k]+right[k])/2;
            feed(samples,mixed && right ? right.subarray(i,to) : undefined);
            i=to;
            if (to<left.length) setTimeout(chunk,0);
            else end();
          }
          chunk();
        }, fail);
      } catch(e){fail();}
    }
    try {
      audio();
      if(again)Originals.read(again.audioId).then(decode,fail);
      else {reader.onload=function(){decode(reader.result);};reader.readAsArrayBuffer(file);}
    } catch(e) {fail();}
  }
  $('record').onclick=record;
  $('import').onclick=function(){silence();$('file').click();};
  $('file').onchange=function(){var file=this.files[0];this.value='';importAudio(file);};
  function clone(value){return JSON.parse(JSON.stringify(value));}
  function endTime(notes){return notes.reduce(function(end,n){return Math.max(end,n.start+n.duration);},0);}
  function example() {
    var melody=[60,64,67,69,67,64,62], len=[1,1,1,1,2,1,1], t=0;
    var notes=melody.map(function(m,i){
      var n={midi:m,start:t,duration:len[i]*0.3};
      t+=n.duration;return n;
    });
    Tab.fit(notes);
    return {title:'Example',mode:'sheet',bpm:100,rawBpm:100,notes:notes,raw:clone(notes),length:t};
  }
  // An original is immutable. A sung correction only changes note events.
  var sourcePlayer=null;
  function displayAudio() {
    var has=!!take.audioId && !busy, notice=$('soundNotice');
    $('originalTrack').hidden=!has;
    $('studioView').classList.toggle('recorded',has);
    if(!playback) $('playLabel').textContent=has?'Play score':'Play';
    if(!has) return;
    var stateName=Originals.state(take.audioId);
    $('original').setAttribute('data-saved',stateName);
    $('recheck').disabled=stateName!=='yes';
    if(!sourcePlayer) $('duration').textContent=clock(take.audioLength);
    $('seek').max=take.audioLength||1;
    notice.hidden=stateName==='yes';
    notice.textContent=stateName==='pending'?'Saving recording…':'';
    if(stateName==='failed') {
      notice.textContent='Audio is only available until this screen is closed. Export it now or free space. ';
      notice.appendChild(btn('Retry save',function(){store();saveOriginal(take);},'bare'));
    }
  }
  function saveOriginal(item) {
    if(!saved) {
      $('soundNotice').hidden=false;
      $('soundNotice').textContent='Storage full. Export the original and score now.';
      return;
    }
    function refresh(){
      if(Originals.state(item.audioId)==='failed')item.audioUnsaved=true;
      else delete item.audioUnsaved;
      if (state.takes.indexOf(item)>=0)store();
      if(take===item) displayAudio();
      return !item.audioUnsaved && saved;
    }
    var writing=Originals.save(item.audioId).then(refresh,refresh);
    displayAudio();
    return writing;
  }
  function stopOriginal() {
    if (!sourcePlayer) return;
    var p=sourcePlayer;
    sourcePlayer=null;
    clearInterval(p.timer);
    endFollowing(p);
    if (p.node) {
      p.node.onended=null;
      try { p.node.stop(); }catch(e){}
      p.node.disconnect();
    }
    $('original').setAttribute('aria-pressed','false');
    $('originalLabel').textContent='Original';
    $('source').textContent='Ready';
    $('seek').value=0;
    $('time').textContent=clock(take.length);
    $('duration').textContent=clock(take.audioLength);
  }
  function playOriginal(offset) {
    silence();ensureNotation();
    var p=sourcePlayer={offset:offset||0};
    function fail(){
      if(sourcePlayer!==p) return;
      stopOriginal();status('Could not open this recording. The score is still available.',true);
    }
    $('original').setAttribute('aria-pressed','true');
    $('originalLabel').textContent='Stop';
    $('source').textContent='Original';
    try {
      var ac=audio();
      Originals.read(take.audioId).then(function(bytes){
        if(sourcePlayer!==p) return;
        if(!bytes) return fail();
        ac.decodeAudioData(bytes,function(buffer){
          if(sourcePlayer!==p) return;
          try{
            var src=p.node=ac.createBufferSource();
            src.buffer=buffer;src.connect(ac.destination);
            if(p.offset>=buffer.duration) p.offset=0;
            var start;
            src.onended=function(){if(sourcePlayer===p) stopOriginal();};
            beginFollowing(p,Follow.original(take,false));
            start=ac.currentTime;
            src.start(start,p.offset);
            function advance(){
              if(sourcePlayer!==p)return;
              var position=p.offset+ac.currentTime-start;
              if(p.follow)p.follow.update(position);
              if(!p.scrub){
                $('seek').value=position;
                var label=clock(position);
                if($('duration').textContent!==label)$('duration').textContent=$('time').textContent=label;
              }
            }
            p.timer=setInterval(advance,25);advance();
          } catch(e){fail();}
        },fail);
      }).catch(fail);
    } catch(e){fail();}
  }
  $('original').onclick=function(){
    if(sourcePlayer) return stopOriginal();
    if(!busy && take.audioId) playOriginal(+$('seek').value);
  };
  $('seek').oninput=function(){
    if(sourcePlayer) sourcePlayer.scrub=true;
    $('duration').textContent=clock(+this.value);
  };
  $('seek').onchange=function(){if(sourcePlayer) playOriginal(+this.value);};

  function ensureNotation(){
    if(guitar && lowNotes()){
      switchView('sheet');sheet();
      status('Showing the staff because this part goes below the lowest guitar string.');
    }
  }
  function beginFollowing(p,events){
    if(!take.notes.length)return;
    $('playHead').hidden=false;
    $('sheet').classList.add('following');
    var notes=take.notes;
    function label(ids){
      var last=ids[ids.length-1], n=notes[last];
      $('currentName').textContent=n?(drums?'×':ids.map(function(i){
        return [notes[i].midi].concat(notes[i].chord||[]).map(Tab.name).join(' + ');
      }).join(' + ')):'–';
      $('currentNumber').textContent=Guide.term(drums?'Hit':'Note')+' '+(n?last+1:'–')+' / '+notes.length;
      pitch(n && n.midi);
    }
    label([]);
    p.follow=Follow.create({box:$(guitar?'tab':'score'),events:events,notes:notes,
      duet:combined(),tab:guitar,onChange:label,toggle:$('followToggle')});
  }
  function endFollowing(p){
    if(!p.follow)return;
    p.follow.stop();p.follow=null;
    $('playHead').hidden=true;
    $('sheet').classList.remove('following');
    pitch();
  }
  $('followStop').onclick=function(){silence();};
  function silence() {
    stopOriginal();
    if (!playback) return;
    clearInterval(playback.timer);
    playback.master.disconnect();
    endFollowing(playback);
    playback=null;
    $('playLabel').textContent=take.audioId?'Play score':'Play';
    $('playIcon').firstChild.setAttribute('d','M6 4l14 8-14 8Z');
    $('source').textContent='Ready';
    $('time').textContent=clock(take.length);
    pitch();
  }
  function pluck(ac,master,n,when,length) {
    var gain=ac.createGain(), voice;
    var hit=n.mode ? n.mode==='percussion' : drums;
    if (hit) {
      var buf=ac.createBuffer(1,Math.round(ac.sampleRate*0.09),ac.sampleRate);
      var x=buf.getChannelData(0);
      for (var i=0;i<x.length;i++) x[i]=(Math.random()*2-1)*Math.exp(-i/ac.sampleRate*52);
      voice=ac.createBufferSource();
      voice.buffer=buf; length=0.09;
    } else {
      voice=ac.createOscillator();
      voice.type='sine';
      voice.frequency.value=440*Math.pow(2,(n.midi-69)/12);
    }
    gain.gain.setValueAtTime(0.0001,when);
    gain.gain.linearRampToValueAtTime(hit?0.52:0.22,when+0.005);
    gain.gain.exponentialRampToValueAtTime(0.14,when+length*0.9);
    gain.gain.linearRampToValueAtTime(0,when+length);
    voice.connect(gain); gain.connect(master);
    voice.start(when);voice.stop(when+length+0.02);
  }
  PerformancePlayer.init({pluck:pluck});
  function play() {
    if (playback) return silence();
    stopOriginal();
    var notes=take.notes;
    if (busy || !notes.length) return;
    ensureNotation();
    try {
      var ac=audio(), mix=PerformancePlayer.plan(take,combined()?'both':view());
      var master=PerformancePlayer.output(ac,mix), events=mix.events;
      var p=playback={master:master}, next=0;
      beginFollowing(p,events);
      var base=ac.currentTime+.22;
      $('source').textContent='Playback';$('playLabel').textContent='Stop';
      $('playIcon').firstChild.setAttribute('d','M5 5H19V19H5Z');
      function step(){
        if(playback!==p)return;
        try {
          var t=(ac.currentTime-base)*speed;
          while(next<events.length && events[next].start<t+.4*speed){
            var a=events[next++];
            PerformancePlayer.sound(ac,master,a,base+a.start/speed,speed);
          }
          p.follow.update(t);
          $('time').textContent=clock(t);
          if(t>mix.duration+.08)silence();
        }catch(e){silence();status('Could not play this sound. Try Pure tones.',true);}
      }
      p.timer=setInterval(step,25);step();
    } catch(e){silence();status('Audio playback is unavailable on this device.',true);}
  }
  $('play').onclick=play;
  $('speed').onclick=function(){
    var restart=!!playback;
    silence();
    speed=speed===1?0.75:speed===0.75?0.5:1;
    this.textContent=speed+'×';
    if (restart) play();
  };
  function dialog(title){
    Smart.close();ProjectDesk.dismiss();silence();
    if ($('shade').hidden) lastFocus=document.activeElement;
    else Studio.close();
    $('shade').hidden=false;
    $('body').textContent='';
    $('panelTitle').textContent=title;
    $('panel').scrollTop=0;
    $('close').focus();
    return $('body');
  }
  function close(){
    Smart.close();ProjectDesk.dismiss();unselect();
    if (stopReview) {stopReview();stopReview=null;}
    Studio.close();
    $('shade').hidden=true;
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  }
  $('close').onclick=close;
  $('shade').onclick=function(e){if (e.target===this) close();};
  document.addEventListener('keydown',function(e){
    if (e.key==='Escape') {
      if (!$('shade').hidden)close();
      else TakeHistory.studio();
    }
    if (e.key==='Tab' && !$('shade').hidden) {
      var a=$('panel').querySelectorAll('button:not(:disabled),select,input,textarea');
      if (e.shiftKey && document.activeElement===a[0]) {e.preventDefault();a[a.length-1].focus();}
      else if (!e.shiftKey && document.activeElement===a[a.length-1]) {e.preventDefault();a[0].focus();}
    }
  });
  function select(box,label,options,value){
    var group=elem('label',label), input=elem('select');
    options.forEach(function(item){
      var opt=elem('option',item[1]);opt.value=item[0];input.appendChild(opt);
    });
    input.value=String(value);
    group.appendChild(input);box.appendChild(group);return input;
  }
  function commit(notes,bpm,message,part,changes) {
    close();
    checkpoint(take, /^Replaced/.test(message)?'Sung correction':/^Removed/.test(message)?'Removed a note':
      /^Changes/.test(message)?'Key or rhythm change':/^Restored/.test(message)?'Original notes restored':
      /^Updated/.test(message)?'Smart fix':/^Raised/.test(message)?'Raised an octave':'Note edit');
    if(changes && changes.notation)take.notation=changes.notation;
    if(changes && changes.lines){
      Parts.ids(take.parts).forEach(function(id){take.parts[id].notes=changes.lines[id];});
      selectPart(take,take.part);
    }else{
      var track=part?take.parts[part]:currentTrack();
      track.notes=notes;
      take.notes=combined()?merge(take.parts):notes;
    }
    take.bpm=bpm;
    take.length=Math.max(take.audioLength||0,endTime(take.parts?merge(take.parts):notes));
    remember();load(take);
    if (saved) status(message);
    else if(take.project && take.revisions.length){applyVersion(take,take.revisions.shift());load(take);status('Storage full. The edit was rolled back to keep your earlier versions.',true);}
  }
  var stopReview=null;
  function chooseTrack(title,callback){
    var box=dialog(title);
    box.appendChild(elem('p','Which part do you want to work on?'));
    Parts.ids(take.parts).forEach(function(part){
      if (take.parts[part].notes.length) box.appendChild(btn(Parts.name(take,part),function(){
        close(); showPart(part); callback();
      }));
    });
  }
  function passage(index,count,part){
    var source=part?take.parts[part].notes:take.notes;
    if(take.id && source[index]){
      var first=source[index], last=source[index+count-1];
      ProjectDesk.open(take,{from:first.sourceStart==null?first.start:first.sourceStart,
        to:last.sourceEnd==null?last.start+last.duration:last.sourceEnd,edit:true});
    }
  }
  function singFrom(index,selected,part) {
    var line=part?take.parts[part].notes:take.notes;
    var box=dialog('Sing a replacement'), remaining=line.length-index, counts=[];
    for (var i=1;i<=Math.min(32,remaining);i++) counts.push([i,i===1?'1 note':i+' notes']);
    if (selected>32 && selected<remaining) counts.push([selected,selected+' notes']);
    if (remaining>32) counts.push([remaining,'All '+remaining+' notes']);
    var label=part?Parts.name(take,part)+' · ':'';
    var count=select(box,label+'Starting at note '+(index+1),counts,selected||1);
    count.id='replaceCount';
    var range=elem('p','','sub');
    function update(){
      range.textContent=line.slice(index,index+Math.min(+count.value,16)).map(function(a){return Tab.name(a.midi);}).join('   ')+(+count.value>16?' …':'');
    }
    count.onchange=function(){
      update();
      unselect();
      for (var j=index;j<index+Number(count.value);j++) {
        var item=$((part||(guitar?'n':'tone'))+j);
        if(item) item.classList.add('phrase-selected');
      }
    };update();
    box.appendChild(range);
    box.appendChild(elem('p','Sing or hum the right pitches, then tap Stop. Sing one per note to keep the rhythm. You can change octaves before applying.'));
    box.appendChild(btn('Start singing',function(){
      close();patch={at:index,count:+count.value,part:part};record();
    },'primary'));
    if(take.id)box.appendChild(btn('Edit audio or paste a clip',function(){passage(index,+count.value,part);}));
  }
  function reviewSinging(request,sung) {
    var box=dialog('Review replacement'), index=request.at, count=request.count;
    var line=request.part?take.parts[request.part].notes:take.notes;
    var old=line.slice(index,index+count), start=old[0].start, span=endTime(old)-start;
    var range=(guitar || Parts.kind(take,request.part||take.part)==='guitar')?40:36;
    var options=[[-12,'One octave lower'],[0,'As sung'],[12,'One octave higher']].filter(function(pair){
      return sung.every(function(n){return n.midi+pair[0]>=range && n.midi+pair[0]<=88;});
    });
    var names=elem('p');box.appendChild(names);
    if (!options.length || (sung.length!==count && span/sung.length<0.04)) {
      names.textContent='This phrase does not fit the selected range. Try fewer notes or a different octave.';
    } else {
      var best=options[0][0];
      options.forEach(function(pair){
        if (Math.abs(old[0].midi-sung[0].midi-pair[0])<Math.abs(old[0].midi-sung[0].midi-best)) best=pair[0];
      });
      var octave=select(box,'Octave',options,best);
      var timing=select(box,'Rhythm',sung.length===count ? [[0,'Keep original timing'],[1,'Fit sung rhythm to this passage']] : [[1,'Fit sung rhythm to this passage']],sung.length===count?0:1);
      var preview, result;
      function update(){
        var factor=span/Math.max(0.01,endTime(sung)-sung[0].start);
        preview=sung.map(function(a,i){
          var t=+timing.value===0?old[i].start:start+(a.start-sung[0].start)*factor;
          var ref=old[Math.floor(i*old.length/sung.length)];
          var p={midi:a.midi+Number(octave.value),start:t,duration:+timing.value===0?old[i].duration:a.duration*factor,sourceIndex:ref.sourceIndex};
          if (old.length===sung.length && ref.sourceStart!=null) {
            p.sourceStart=ref.sourceStart;p.sourceEnd=ref.sourceEnd;
          }else if (old.length!==sung.length) {
            var raw=(request.part?take.parts[request.part]:currentTrack()).raw;
            var left=raw[old[0].sourceIndex]||old[0], right=raw[old[old.length-1].sourceIndex]||old[old.length-1];
            var offset=left.sourceStart==null?left.start:left.sourceStart;
            var originalSpan=(right.sourceEnd==null?right.start+right.duration:right.sourceEnd)-offset;
            p.sourceStart=offset+originalSpan*(t-start)/span;
            p.sourceEnd=p.sourceStart+originalSpan*p.duration/span;
          }
          return p;
        });
        names.textContent='Replace '+count+' with '+preview.slice(0,24).map(function(a){return Tab.name(a.midi);}).join('  ')+(preview.length>24?' …':'');
        result=line.slice(0,index).concat(Tab.fit(preview),line.slice(index+count));
      }
      octave.onchange=timing.onchange=update;update();
      var previewBus;
      function quiet(){if (previewBus) {previewBus.disconnect();previewBus=null;}}
      stopReview=quiet;
      box.appendChild(btn('Hear replacement',function(){
        quiet();
        try {
          var ac=audio();previewBus=ac.createGain();previewBus.connect(ac.destination);
          var origin=ac.currentTime+0.05;
          preview.forEach(function(a){pluck(ac,previewBus,a,origin+a.start-start,Math.max(0.05,a.duration));});
        } catch(e){names.textContent='Audio preview unavailable.';}
      }));
      box.appendChild(btn('Apply replacement',function(){
        if (preview.some(function(a){return a.duration<0.01;})) {names.textContent='Too many notes in this passage. Try a shorter phrase.';return;}
        if(request.guide){
          var guide=request.guide;
          (take.guides||(take.guides=[])).push(guide);
          Originals.save(guide.audioId).catch(function(){status('The new notes were kept. Storage was full for the guide recording.',true);});
          request.guide=null;
        }
        commit(result,take.bpm,'Replaced the selected phrase. Restore the first take in Fix up.',request.part);
      },'primary'));
    }
    function release(){if(request.guide){Originals.remove(request.guide.audioId).catch(function(){});request.guide=null;}}
    var mute=stopReview;
    stopReview=function(){if(mute)mute();release();};
    box.appendChild(btn('Sing again',function(){close();patch=request;record();}));
    box.appendChild(btn('Discard',function(){close();status('Original phrase kept.');}));
  }
  function edit(){ editAt(this.index); }
  function editAt(index) {
    if (busy) return;
    var notes=clone(take.notes), a=notes[index];
    if (!a) return;
    var box=dialog(drums?'Hit '+(index+1):'Note '+(index+1)+' · '+Tab.name(a.midi)), pitchField, posField;
    if (!drums) {
      var options=[];
      for (var m=guitar?40:21;m<=(guitar?88:108);m++) options.push([m,Tab.name(m)]);
      pitchField=select(box,'Pitch',options,a.midi);
      if(!guitar && a.chord){
        var extra=select(box,'Also play',[['','None']].concat(options),a.chord[0]);
      }
      function positions(){
        if (posField) box.removeChild(posField.parentNode);
        var pos=Tab.positions(+pitchField.value);
        if (!pos.length) {posField=null;return;}
        posField=select(box,'String and fret',pos.map(function(p){
          return [p.s,Tab.labels[p.s]+' string · fret '+p.f];
        }), +pitchField.value===a.midi?a.s:pos[0].s);
        box.insertBefore(posField.parentNode,pitchField.parentNode.nextSibling);
      }
      if (guitar) {positions();pitchField.onchange=positions;}
    }
    if (!drums) box.appendChild(btn('Sing replacement…',function(){singFrom(index);}));
    var shift=select(box,'Timing · '+a.start.toFixed(2)+' s',[[-0.1,'100 ms earlier'],[-0.05,'50 ms earlier'],[0,'As played'],[0.05,'50 ms later'],[0.1,'100 ms later']],0);
    var shortValues=take.notation && take.notation.triplets?[[1/3,'Eighth-note triplet'],[2/3,'Quarter-note triplet']]:[[0.25,'Sixteenth note'],[0.5,'Eighth note']];
    var length=drums?null:select(box,'Duration',[[0,'As played · '+a.duration.toFixed(2)+' s']].concat(shortValues,[[1,'Quarter note'],[2,'Half note'],[4,'Whole note']]),0);
    var message=elem('p','','danger');box.appendChild(message);
    box.appendChild(btn('Save changes',function(){
      notes=clone(take.notes);a=notes[index];
      var start=a.start+Number(shift.value), prev=notes[index-1], next=notes[index+1];
      if (start<0 || (prev && start<prev.start+0.03) || (next && start>next.start-0.03)) {
        message.textContent='That would move this note past a neighbor or the start.';return;
      }
      a.start=start;
      if (prev && prev.start+prev.duration>start) prev.duration=start-prev.start;
      if (length && +length.value) a.duration=Number(length.value)*60/take.bpm;
      if (next && length && +length.value && a.duration>next.start-start+0.0001) {
        message.textContent='That length overlaps the next note. Choose a shorter duration.';return;
      }
      if (next) a.duration=Math.min(a.duration,next.start-start);
      if (pitchField) {
        a.midi=+pitchField.value;
        if(extra){
          if(extra.value && +extra.value!==a.midi)a.chord=[+extra.value];
          else delete a.chord;
        }
        if (posField) {a.s=+posField.value;a.f=a.midi-Tab.tuning[a.s];}
        else Tab.fit([a]);
      }
      commit(notes,take.bpm,'Saved. You can restore the original in Fix up.');
    },'primary'));
    if(take.id)box.appendChild(btn('Edit audio or paste a clip',function(){passage(index,1);}));
    if (notes.length>1) box.appendChild(btn(drums?'Remove hit':'Remove note',function(){
      notes=clone(take.notes);notes.splice(index,1);commit(notes,take.bpm,'Removed. You can restore the original in Fix up.');
    },'danger'));
  }
  function cleanup() {
    var full=combined(), style=take.notation||{};
    if (full && !style.piano) return chooseTrack('Fix up',cleanup);
    var box=dialog('Fix up'), suggested=Music.suggest(take.notes), pitchOption, key, scale;
    if (take.audioId) box.appendChild(btn('Smart fix · edit the recording',function(){openStudio();}));
    box.appendChild(elem('p',drums?'Tighten the rhythm to the nearest beat subdivision.':full?
      'Timing and key signature apply to both hands. To change pitches, select a hand first.':
      'Changing the key signature leaves the pitches alone. Use pitch correction only if you want to move notes.'));
    if (!drums && !full) {
      var two=elem('div',undefined,'two');
      box.appendChild(two);
      key=select(two,'Key',['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'].map(function(n,i){return [i,n];}),suggested.root);
      scale=select(two,'Scale',Object.keys(Music.scales).map(function(k){return [k,Music.scales[k].name];}),suggested.scale);
      var lab=elem('label','','choice');pitchOption=elem('input');pitchOption.type='checkbox';
      lab.appendChild(pitchOption);lab.appendChild(elem('span','Move off-key notes to the scale'));box.appendChild(lab);
      key.onchange=scale.onchange=function(){pitchOption.checked=true;preview();};
    }
    var tempo=elem('label','Tempo · BPM'), bpm=elem('input');
    bpm.type='number';bpm.min=24;bpm.max=220;bpm.value=take.bpm;
    tempo.appendChild(bpm);box.appendChild(tempo);
    var grids=[[0,'Keep current timing'],[8,'Snap to eighth notes'],[16,'Snap to sixteenth notes']];
    if(!drums && !guitar && (!take.parts || style.piano))grids.splice(2,0,[12,'Snap to eighth-note triplets']);
    var grid=select(box,'Timing',grids,0);
    grid.id='timingGrid';
    if(style.piano && take.parts && !full)box.appendChild(elem('p','Timing changes apply to both hands.','sub'));
    if(!drums && !guitar){
      var keys=['G♭ / E♭m','D♭ / B♭m','A♭ / Fm','E♭ / Cm','B♭ / Gm','F / Dm','C / Am','G / Em','D / Bm','A / F♯m','E / C♯m','B / G♯m','F♯ / D♯m'];
      var signature=select(box,'Key signature',keys.map(function(name,j){
        return [j-6,name+(j===6?'':' · '+Math.abs(j-6)+(j<6?'♭':'♯'))];
      }),style.fifths||0);
      signature.id='keySignature';
    }
    var info=elem('p','','sub');
    box.appendChild(info);
    var result, changes;
    function preview(){
      if (!(+bpm.value>=24 && +bpm.value<=220)) {info.textContent='Choose a tempo from 24 to 220.';result=null;return;}
      var low=take.notes.some(function(n){return n.midi<36;})?21:36;
      var origin=style.origin, next=clone(style), unit=+grid.value;
      if(signature){
        next.fifths=+signature.value;
        if(next.fifths!==style.fifths && scale)next.minor=/minor/i.test(scale.value);
      }
      if(unit)next.triplets=unit===12;
      changes={notation:next};
      var notes=take.notes;
      if(style.piano && take.parts){
        notes=merge(take.parts);changes.lines={};
        if(origin==null)origin=notes[0].start;
      }
      var pitches=0,moved=0;
      function adjust(source,selected){
        var line=Music.fix(source,{pitch:selected && !!pitchOption && pitchOption.checked,root:key?+key.value:0,scale:scale?scale.value:'chromatic',
          bpm:Math.round(+bpm.value),grid:unit,origin:origin,minMidi:guitar && !lowNotes()?40:low,maxMidi:guitar?88:108});
        line.forEach(function(n,i){
          if(n.midi!==source[i].midi)pitches++;
          if(Math.abs(n.start-source[i].start)>.001 || Math.abs(n.duration-source[i].duration)>.001)moved++;
        });
        if(pitches)Tab.fit(line);
        return line;
      }
      if(changes.lines){
        Parts.ids(take.parts).forEach(function(id){changes.lines[id]=adjust(take.parts[id].notes,id===take.part);});
        result=notes;
      }else result=adjust(notes,true);
      info.textContent=(drums?'':pitches+' pitch changes · ')+moved+' timing changes. Original kept.';
    }
    grid.onchange=bpm.oninput=preview;
    if (pitchOption) pitchOption.onchange=preview;
    preview();
    box.appendChild(btn('Apply',function(){
      preview();if (!result) return;
      commit(result,Math.round(+bpm.value),'Changes saved. Play to check, or restore the original in Fix up.',null,changes);
    },'primary'));
    if (!drums && !full && lowNotes() && take.notes.every(function(n){return n.midi<=76;})) {
      box.appendChild(btn('Raise one octave',function(){
        var raised=clone(take.notes);raised.forEach(function(n){
          n.midi+=12;if(n.chord)n.chord=n.chord.map(function(m){return m+12;});
        });
        commit(Tab.fit(raised),take.bpm,'Raised the melody by one octave.');
      }));
    }
    if (!drums && !full) box.appendChild(btn('Sing a replacement…',function(){singFrom(0);}));
    box.appendChild(btn('Restore original',function(){
      var reset={notation:take.rawNotation||{}};
      if(full){
        reset.lines={};
        Parts.ids(take.parts).forEach(function(id){reset.lines[id]=clone(take.parts[id].raw);});
      }
      commit(full?null:clone(currentTrack().raw),take.rawBpm,'Restored the original pitches and timing.',null,reset);
    }));
  }
  $('fix').onclick=cleanup;
  function shareText(text,box) {
    if (bridge) {bridge.postMessage('share:'+text);return;}
    function fallback(){
      var field=elem('textarea');field.readOnly=true;field.value=text;
      box.appendChild(field);field.focus();field.select();field.setSelectionRange(0,text.length);
      try {document.execCommand('copy');}catch(e){}
    }
    if (navigator.share) {
      navigator.share(/^https:/.test(text)?{url:text}:{text:text}).catch(function(e){if(e.name!=='AbortError') fallback();});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function(){
        box.appendChild(elem('p','Copied to clipboard.'));
      },fallback);
    } else fallback();
  }
  function exportScore(asTab) {
    var xml=combined()?Score.multiXml(Parts.tracks(take),take.bpm,take.title,notationOptions()):Score.xml(take.notes,take.bpm,take.title,drums?'percussion':asTab===true?'guitar':'sheet',notationOptions());
    if (bridge) {bridge.postMessage('xml:'+xml);return;}
    var file=new Blob([xml],{type:'application/vnd.recordare.musicxml+xml'});
    var url=URL.createObjectURL(file), a=elem('a');
    a.href=url;a.download='Tabulate.musicxml';
    document.body.appendChild(a);a.click();document.body.removeChild(a);
    setTimeout(function(){URL.revokeObjectURL(url);},60000);
  }
  $('share').onclick=function(){
    var box=dialog('Share '+take.title);
    if (take.audioId) {
      box.appendChild(btn('Save original audio',function(){Studio.original(take,box);}));
    }
    if(!take.notes.length)return;
    var encoded=combined()?Parts.encode(take):Tab.encode(take.notes);
    if (encoded && encoded.length<=20000) {
      var link='https://ld0.org/yhwh/ios/tabulate/#'+(combined()?'parts':view())+'.'+take.bpm+'.'+encoded;
      var style=take.notation;
      if(!drums && style && (style.triplets || style.piano || style.fifths || style.minor)){
        // A compact suffix keeps old links readable. Include only the
        // notation, never a title, recording or custom instrument label.
        var hand=notationOptions().piano;
        var flag=(style.triplets?1:0)+(style.minor?2:0)+(hand===true?4:hand==='treble'?8:hand==='bass'?12:0);
        link+='.n'+flag+'_'+(style.fifths||0)+'_'+(style.origin==null?'':Math.round(style.origin*1000));
      }
      box.appendChild(btn(bridge||navigator.share?'Share a link':'Copy link',function(){shareText(link,box);},'primary'));
      box.appendChild(elem('p','Open on a phone or iPad. Anyone with the link can read and play these notes. No audio is included.','sub'));
    }
    if (guitar && !lowNotes()) {
      var field=elem('textarea');field.readOnly=true;field.value=Tab.text(take.notes);
      field.setAttribute('aria-label','Guitar tab text');
      box.appendChild(field);
      box.appendChild(btn('Export tab as MusicXML',function(){exportScore(true);},'primary'));
      box.appendChild(btn('Share tab as text',function(){shareText(field.value,box);}));
    }
    PerformancePlayer.download(box,take,combined()?'both':view(),speed);
    box.appendChild(btn(guitar?'Export staff as MusicXML':'Export MusicXML',exportScore));
    if (!bridge && window.print) box.appendChild(btn('Print / Save PDF',function(){close();window.print();}));
  };
  // Store the score for each revision. Every revision shares the take's immutable audio.
  function snapshot(item,label) {
    var tracks;
    if(item.parts){
      tracks={};
      Parts.ids(item.parts).forEach(function(key){
        tracks[key]={notes:item.parts[key].notes,instrument:Parts.kind(item,key)};
      });
    }
    return clone({arrangement:item.arrangement,date:item.updated||item.date,label:label||item.summary||'First transcription',
      notes:item.parts?undefined:item.notes, parts:tracks,part:item.part,notation:item.notation,
      bpm:item.bpm,length:item.length,style:item.style||'pure',layers:item.layers||[],clefs:item.clefs});
  }
  function checkpoint(item,label) {
    if(item.project){
      if(!item.revisions)item.revisions=[];
      item.revisions.unshift(snapshot(item));
    }
    item.updated=Date.now();item.summary=label;
  }
  function openTake(item,action) {
    if(busy)return;
    silence();close();TakeHistory.studio();sourceFor(item);
    switchView(item.mode||'sheet');load(item);status(tip());
    if(action==='tracks'){ProjectDesk.open(item);return;}
    if(action && action.layer){ProjectDesk.open(item,{layer:action.layer});return;}
    if(action==='original' && item.audioId)playOriginal(0);
    else if(action==='play' && item.notes.length)play();
    $('sheet').scrollIntoView({block:'nearest'});
  }
  function applyVersion(item,v){
    if(item.parts && v.parts){
      Parts.ids(item.parts).forEach(function(id){item.parts[id].notes=clone(v.parts[id].notes);});
      selectPart(item,v.part||'both');
    }else item.notes=clone(v.notes);
    item.arrangement=v.arrangement ? clone(v.arrangement) : undefined;
    item.bpm=v.bpm;item.length=v.length;item.style=v.style||'pure';item.notation=v.notation;
    item.clefs=clone(v.clefs||{});
    item.layers=clone(v.layers||[]);
    item.updated=v.date;item.summary=v.label;
  }
  function restoreVersion(item,index) {
    var old=item.revisions && item.revisions[index];
    if (!old || busy)return false;
    checkpoint(item,'Restored revision');
    applyVersion(item,old);
    item.updated=Date.now();item.summary='Restored revision';
    store();
    if(!saved){applyVersion(item,item.revisions.shift());return false;}
    openTake(item);status('Restored. The previous version is still in Versions.');
    return true;
  }
  function tag(item,field,value){
    var old=item[field];
    item[field]=value;store();
    if(!saved){item[field]=old;return false;}
    if(item===take) {
      $('kind').textContent=item.demo && /^Take \d+$/.test(item.title)?'Moonlight Sonata':item.title;
    }
    return true;
  }
  function makeProject(item) {
    if(item.project)return true;
    item.revisions=[];
    // When promoting an edited take, keep the very first transcription as well.
    var earlier=snapshot(item,'First transcription'), different=item.bpm!==item.rawBpm;
    earlier.clefs={};earlier.notation=item.rawNotation;
    if(JSON.stringify(item.notation)!==JSON.stringify(item.rawNotation))different=true;
    earlier.date=item.date;earlier.bpm=item.rawBpm;earlier.layers=[];earlier.style='pure';
    if(item.parts) {
      Parts.ids(item.parts).forEach(function(name){
        var track=item.parts[name];
        if(JSON.stringify(track.notes)!==JSON.stringify(track.raw))different=true;
        earlier.parts[name].notes=clone(track.raw);
      });
    } else {
      if(JSON.stringify(item.notes)!==JSON.stringify(item.raw))different=true;
      earlier.notes=clone(item.raw);
    }
    if(different)item.revisions.push(earlier);
    return tag(item,'project',true);
  }
  function confirmRemoval(item) {
    var ask=dialog('Delete '+item.title+'?');
    var ids=ProjectDesk.references(item);
    var shared=item.audioId && state.takes.some(function(other){return other!==item && ProjectDesk.references(other).indexOf(item.audioId)>=0;});
    ask.appendChild(elem('p',shared?'Delete this score and its versions? Other scores still use the recording, so it will stay on this device.':item.audioId?'Delete this recording, score and all its versions from this device?':'Delete the score and all its versions from this device?'));
    ask.appendChild(btn('Delete take',function(){
      var idx=state.takes.indexOf(item);
      if(idx<0)return;
      state.takes.splice(idx,1);store();
      if(!saved){state.takes.splice(idx,0,item);close();return;}
      Smart.clear(item.id);
      ids.forEach(function(id){
        if(!state.takes.some(function(other){return ProjectDesk.references(other).indexOf(id)>=0;})) Originals.remove(id).catch(function(){
          status('The recording could not be erased. Check device storage.',true);
        });
      });
      close();
      if(take===item){
        var fallback=state.takes[0]||example();
        sourceFor(fallback);switchView(fallback.mode||'sheet');load(fallback);
      }
      TakeHistory.show();
    },'danger'));
    ask.appendChild(btn('Cancel',close));
  }
  TakeHistory.init({silence:silence,onStudio:function(){sheet();paint();},current:function(){return take;},
    list:function(){return state.takes;},open:openTake,dialog:dialog,
    rename:function(item,title){title=String(title).trim().slice(0,80);return title?tag(item,'title',title):false;},
    star:function(item){return tag(item,'star',!item.star);},project:makeProject,
    versions:function(item){return item.revisions||[];},restore:restoreVersion,remove:confirmRemoval,
    demo:function(){close();Tour.start();},example:function(){openTake(example());}});
  document.addEventListener('change',function(e){
    if(e.target.id==='guideLanguage'){
      TakeHistory.refresh();Parts.render(take,busy);source(mixed);sheet();
      if(!$('historyView').hidden)TakeHistory.show();
    }
  });
  $('help').onclick=function(){
    var box=dialog('How to use Tabulate');
    box.appendChild(btn('Take the guided tour',function(){close();Tour.start();},'primary'));
    function info(title,text){
      var p=elem('p');p.appendChild(elem('strong',title+' '));p.appendChild(document.createTextNode(text));box.appendChild(p);
    }
    info('Sheet music.','Pick Record, allow the mic, then Stop. Keep the app open. Takes end after five minutes.');
    info('Auto.','Sing or play a melody. If there’s a moving line above sustained bass, Tabulate can write both hands on a piano staff. To retry an older take, use Find parts → Try piano score.');
    info('Multiple parts.','Record or import up to four pitched lines together. Leave the instruments on Auto or add hints. Try Find parts on a saved recording to make a new score. Choose Full score to see all lines or tap any part to hear, edit or export it alone. Similar pitches can merge or switch lines.');
    info('Sing an edit.','Drag from the first note to the last on one part, then choose Start singing. For one note, tap it and choose Sing replacement. Review your phrase before applying it.');
    info('Guitar tab.','Use a clean sound with little echo. The top line is the thin e string. Numbers tell you which fret to press. Zero means open. Tap a number to move it to another string.');
    info('Spark 40.','Point this device at the amp. For direct input, plug the amp into a computer by USB, select the Spark as its audio input and open this web app there. Or import a short recording.');
    info('Percussion.','Select it before you clap or play. Each X is one hit. Switching a melody to this view shows its rhythm. A drum take has no pitches.');
    info('Fix up.','The score uses 4/4. Repeating figures can suggest triplets. Adjust the tempo, timing or key signature here. Restore original returns to the first transcription.');
    info('Smart fix.','Type your request and tap Submit. The full recording and your words go to OpenAI using your API key. Listen to the WAV, compare the original and find the new take in History. API charges apply.');
    info('Original.','Replay or scrub through the recording. Play score lets you check the written notes.');
    info('History.','Search by title, date, opening notes or key. Star favorites. Drag the dotted handle onto another take to layer both recordings, or tap it to choose a project. Use Undo or Versions to go back.');
    info('Follow the music.','The current note, fret or hit lights up as the music plays. Scroll the score to look around, then tap Resume to catch up. Tap Follow to switch automatic scrolling on or off.');
    info('Clef.','Tap the sign at the left of any staff or use Clef above the score. Pick Auto, Treble clef or Bass clef. The pitches stay the same.');
    info('Share.','Send a link, print from a browser or export MusicXML for a notation editor. The audio stays on your device.');
  };
  function linked() {
    var hash=location.hash, style, extra=/\.n(\d{1,2})_(-?[0-6])_(-?\d{1,6}|)$/.exec(hash);
    if(extra){
      var flag=+extra[1];
      if(flag>15 || +extra[3]<-10000 || +extra[3]>600000)return false;
      style={triplets:!!(flag&1),minor:!!(flag&2),fifths:+extra[2],
        piano:[false,true,'treble','bass'][flag>>2]};
      if(extra[3])style.origin=+extra[3]/1000;
      hash=hash.slice(0,extra.index);
    }
    var multi=/^#parts\.(\d{2,3})\.([A-Za-z0-9_~-]{1,20000})$/.exec(hash);
    if(multi && !busy && +multi[1]>=24 && +multi[1]<=220){
      try{
        var shared=Parts.decode(multi[2]);
        if(style && style.piano){
          if(style.piano!==true || Parts.ids(shared).length!==2)return false;
          shared.voice.partLabel='Right hand';shared.guitar.partLabel='Left hand';
        }
        silence();inputPlan=Parts.plan();source(true);switchView('sheet');
        load({title:'Shared',mode:'sheet',bpm:+multi[1],rawBpm:+multi[1],parts:shared,notation:style,rawNotation:style,length:endTime(merge(shared))});
        status('Shared score. Tap a part to hear it alone.');return true;
      }catch(e){return false;}
    }
    var pair=/^#both\.(\d{2,3})\.([A-Za-z0-9_-]*)~([A-Za-z0-9_-]*)$/.exec(location.hash);
    if (pair && !busy && +pair[1]>=40 && +pair[1]<=220 && (pair[2] || pair[3])) {
      try {
        var parts={voice:{notes:pair[2]?Tab.decode(pair[2]):[]},guitar:{notes:pair[3]?Tab.decode(pair[3]):[]}};
        parts.voice.raw=clone(parts.voice.notes);parts.guitar.raw=clone(parts.guitar.notes);
        silence();inputPlan=Parts.plan();source(true);switchView('sheet');
        load({title:'Shared',mode:'sheet',bpm:+pair[1],rawBpm:+pair[1],parts:parts,length:endTime(merge(parts))});
        status('Shared score. Select a part to hear it alone.');return true;
      } catch(e){return false;}
    }
    var match=/^#(sheet|guitar|percussion)\.(\d{2,3})\.([A-Za-z0-9_-]+)$/.exec(hash);
    if (!match || busy) return false;
    try {
      var bpm=Number(match[2]), notes=Tab.decode(match[3]);
      if (bpm<24 || bpm>220 || !notes.length || (style && style.piano===true)) return false;
      silence();source(false);switchView(match[1]);
      load({title:'Shared',mode:match[1],bpm:bpm,rawBpm:bpm,notes:notes,raw:clone(notes),notation:style,rawNotation:style,length:endTime(notes)});
      status('Shared take. Play it here or edit a copy on this device.');return true;
    } catch(e) {return false;}
  }
  window.addEventListener('hashchange',function(){TakeHistory.studio();if(!busy && location.hash==='#moonlight')Tour.start();else linked();});
  var screenWidth=window.innerWidth;
  window.addEventListener('resize',function(){
    if (screenWidth!==window.innerWidth) {
      screenWidth=window.innerWidth;sheet(!!recording);
      // The next audio tick binds the cursor to the freshly engraved noteheads.
    }
  });
  function pause() {
    silence();
    Studio.pause();ProjectDesk.stop();
    if (!bridge && (busy==='record' || busy==='waiting')) stop();
  }
  document.addEventListener('visibilitychange',function(){if (document.hidden) pause();});
  window.addEventListener('pagehide',pause);
  // Transcribe a copy only for the display. A performance without
  // detectable notes is still a valid edit and can be edited again.
  function editedTake(source,buffer) {
    var name=source.demo && /^Take \d+$/.test(source.title)?'Moonlight Sonata':source.title;
    var item={title:name.slice(0,67)+' · Edit',extension:'wav',length:buffer.duration,
      bpm:source.bpm||100,mode:'sheet',sourceTake:source.id,notes:[]};
    function analyze(mode){
      var line=[];
      var tracker=new GuitarTracker(buffer.sampleRate,function(n){
        if(line.length<2900 && n.duration>=.005 && n.start<buffer.duration)
          line.push({midi:n.midi,start:n.start,duration:n.duration,sourceIndex:line.length});
      },null,mode);
      tracker.push(buffer.getChannelData(0));tracker.finish();
      return line;
    }
    try{
      var keyboard=new PianoTracker(buffer.sampleRate);
      keyboard.push(buffer.getChannelData(0),buffer.numberOfChannels>1?buffer.getChannelData(1):null);
      var piano=readPiano({keyboard:keyboard});
      if(piano){saveScore(item,piano);return item;}
      item.notes=analyze('melody');
      if(item.notes.length){saveScore(item,writtenScore(item.notes));return item;}
      item.notes=analyze('percussion');
      if(item.notes.length)item.mode='percussion';
      Tab.fit(item.notes);
      if(item.notes.length)item.bpm=Music.suggest(item.notes).bpm;
    }catch(ignore){item.notes=[];}
    item.raw=clone(item.notes);item.rawBpm=item.bpm;
    return item;
  }
  function saveCopy(source,owner,output,active){
    var item;
    function check(){
      if(!active() || busy || take!==owner || state.takes.indexOf(owner)<0){
        var e=Error('Edit canceled.');e.name='AbortError';throw e;
      }
    }
    // Publish metadata only after IndexedDB commits. Roll back the file if
    // the editor closed or the separate score store ran out of space.
    return Promise.resolve().then(function(){
      check();
      item=editedTake(source,output.buffer);
      Originals.prepare(item,output.bytes);
      return Originals.save(item.audioId);
    }).then(function(){
      check();
      item.id=state.serial+1;item.date=Date.now();
      if(state.takes.some(function(t){return t.title===item.title;})){
        var number=' #'+item.id;
        item.title=item.title.slice(0,80-number.length)+number;
      }
      var next={serial:item.id,takes:[item].concat(state.takes)};
      persist(next);
      state=next;saved=true;
    }).catch(function(e){
      function failed(){
        if(e && e.name==='AbortError')throw e;
        throw Error('Could not save the edited copy. Free up space and try again. The original is unchanged.');
      }
      if(item && item.audioId)return Originals.remove(item.audioId).then(failed,failed);
      failed();
    }).then(function(){TakeHistory.refresh();return item;});
  }
  function openStudio(file) {
    var owner=take, source=file && file.audioId ? file : owner;
    if(!source.audioId || busy)return;
    Studio.open({take:source,drums:source.mode==='percussion',dialog:dialog,audio:audio,
      saveCopy:function(output,active){return saveCopy(source,owner,output,active);},
      openCopy:function(item){if(state.takes.indexOf(item)>=0)openTake(item);}});
  }
  Studio.init(bridge);
  ProjectDesk.init({smart:openStudio,dialog:dialog,close:close,audio:audio,select:select,bridge:bridge,project:makeProject,
    list:function(){return state.takes;},status:status,
    change:function(item,label,mix){
      if(!item.project && !makeProject(item))return false;
      checkpoint(item,label);
      item.arrangement=mix;
      remember();
      if(!saved){applyVersion(item,item.revisions.shift());return false;}
      ProjectDesk.refresh(item,busy);
      return true;
    },
    capture:function(item,mode,file,done,label){
      if(busy)return;
      close();
      recordingFor={item:item,done:done,label:label};
      source(mode==='multiple');switchView(mode==='multiple'?'sheet':mode);
      if(file)importAudio(file);else record();
      if(!busy && recordingFor){recordingFor=null;openTake(item);done(null,'Could not read the recording. Choose an audio file under 24 MB.');}
    }
  });
  $('tracks').onclick=function(){if(!busy)ProjectDesk.open(take);};
  $('tutorials').onclick=function(){if(!busy){close();TakeHistory.studio();Tour.lessons();}};
  $('ask').onclick=function(){openStudio();};
  $('settings').onclick=function(){
    var box=dialog('Settings');
    Guide.settings(box);
    var label=elem('label',undefined,'choice'), follow=elem('input');
    follow.type='checkbox';follow.id='autoFollow';follow.checked=Follow.enabled();
    follow.onchange=function(){Follow.setEnabled(follow.checked);};
    label.appendChild(follow);
    label.appendChild(elem('span','Follow the score during playback'));
    box.appendChild(label);
    box.appendChild(elem('p','Only the music scrolls. You can always move around the page.','sub'));
    var restLabel=elem('label',undefined,'choice'), rests=elem('input');
    rests.type='checkbox';rests.id='showAllRests';rests.checked=Score.showAllRests;
    var preview=elem('div');
    preview.id='restPreview';
    preview.setAttribute('aria-hidden','true');
    function previewRests(){
      // Show the same one-bar example even when the current take has no gaps.
      Score.render(preview,[{midi:67,start:0,duration:0.25},{midi:71,start:0.5,duration:0.5},
        {midi:69,start:1.5,duration:0.5}],120,null,'sheet',{prefix:'restPreview-'});
    }
    rests.onchange=function(){
      Score.showAllRests=rests.checked;
      previewRests();
      if (!guitar && !$('studioView').hidden) sheet(false);
      try {localStorage.setItem(restKey,rests.checked?'on':'off');}
      catch(ignore) {status('Rest display changed for this session. Device storage is unavailable.',true);}
    };
    restLabel.appendChild(rests);
    restLabel.appendChild(elem('span','Show all rests'));
    box.appendChild(restLabel);
    box.appendChild(elem('p','When off, gaps stay blank. Playback and MusicXML keep the timing.','sub'));
    box.appendChild(preview);
    previewRests();
    box.appendChild(btn('ChatGPT account',function(){$('account').click();}));
    box.appendChild(btn('Tutorials',function(){close();Tour.lessons();}));
    box.appendChild(btn('Guided tour',function(){close();Tour.start();}));
  };
  Tour.init({list:function(){return state.takes;},open:function(item){openTake(item);},dialog:dialog,silence:silence,close:close,status:status,importAudio:importAudio,mode:choose,audio:audio,
    take:function(){return take;},openStudio:openStudio,
    edit:function(i){editAt(i);}, sing:function(i,n){singFrom(i,n);}});
  $('demo').onclick=Tour.start;
  Guide.init();
  if (!linked()) {
    var initial=state.takes[0]||example();
    sourceFor(initial);switchView(initial.mode);load(initial);
    if (location.hash==='#moonlight') Tour.start();
    else if (location.hash) status('Could not open this link. Check that you received the whole address.',true);
    else status(tip());
  }
  if (location.protocol==='https:' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(function(){});
  }
}());
