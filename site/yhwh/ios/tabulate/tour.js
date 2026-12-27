// The demo uses the same decoder, controls and local take storage as an import.
(function(root) {
  'use strict';
  var api, active, busy='', step, sample, coach, observer, frame, target, run;
  var route, position, lesson, pending, waiting, heard, applied;
  var expanded=false, tried=false, changed=false, notes, lastView, lastTitle;
  var doc=document, html=doc.documentElement;
  function $(id){return doc.getElementById(id);}
  function add(host,tag,text,cls,fn){
    var n=doc.createElement(tag);
    if(text)n.textContent=text;
    if(cls)n.className=cls;
    if(fn)n.onclick=fn;
    host.appendChild(n);return n;
  }
  function set(node,text){
    // Leave bilingual labels attached by Guide intact on a redundant redraw.
    if(node._caption===text)return;
    node._caption=text;
    node.textContent=text;
  }
  function modal(){return !$('shade').hidden;}
  function isHistory(){return !$('historyView').hidden;}
  function playing(){return !$('playHead').hidden;}
  function selected(id){return $(id).getAttribute('aria-pressed')==='true';}
  function tap(id){return function(){var n=$(id);if(n && !n.disabled)n.click();};}
  function sheet(){if(!selected('sheetMode'))api.mode('sheet');}
  function backToDemo(){
    if(modal())api.close();
    TakeHistory.studio();
    if(api.take()!==active && api.open)api.open(active);
  }
  function secondScore(){
    return api.take()!==active && api.take().audioId && api.take().audioId===active.audioId;
  }
  function size(){
    if(!active)return;
    var h=inset(), space=h+'px';
    if(html.style.getPropertyValue('--tourSpace')!==space)html.style.setProperty('--tourSpace',space);
  }
  function inset(){return active && !coach.hidden ? coach.offsetHeight+12:0;}
  function unmark(){
    if(target)target.classList.remove('tourTarget');
    target=null;
  }
  function point(node,center){
    if(node!==target){
      unmark();
      target=node;
      if(target)target.classList.add('tourTarget');
    }
    if(node && center)show(node);
  }
  function show(node){
    if(!node.getClientRects().length)return;
    if(node===$('tone0') && $('score').scrollTop) $('score').scrollTop=0;
    var b=node.getBoundingClientRect(), panel=$('panel'), box=panel.getBoundingClientRect();
    var top=modal()?box.top+10:$('workspaces').offsetHeight+12;
    var bottom=modal()?box.bottom-12:root.innerHeight-inset()-12;
    if(node===$('score') || node===$('tab')){
      var heading=$('scoreHeader').getBoundingClientRect();
      if(b.bottom-heading.top<=bottom-top)b={top:heading.top,bottom:b.bottom,height:b.bottom-heading.top};
    }
    var report=modal() && inPanel('.mixReport');
    if(report && report.textContent)top+=report.offsetHeight+5;
    var tools=isHistory() && $('historyView').querySelector('.tk-tools');
    if(tools && !tools.contains(node))top=Math.max(top,tools.getBoundingClientRect().bottom+8);
    if(node.closest('#workspaces'))return;
    if(b.top>=top && b.bottom<=bottom)return;
    var offset=b.top-top-Math.max(0,bottom-top-b.height)*.44;
    if(modal())panel.scrollTop+=offset;
    else root.scrollBy(0,Math.round(offset));
  }
  function explain(){
    expanded=!expanded;
    $('tourMore').setAttribute('aria-expanded',String(expanded));
    $('tourDetail').hidden=!expanded;
    size();
    if(!playing())point(target,true);
  }
  function defer(){
    if(!active || frame)return;
    frame=root.requestAnimationFrame(function(){frame=0;if(active)draw(false);});
  }
  function stop(){
    if(!active)return;
    if(!busy)api.silence();
    active=lesson=null;waiting=false;
    observer.disconnect();
    if(frame)root.cancelAnimationFrame(frame);
    frame=0;unmark();
    coach.hidden=true;coach.textContent='';
    doc.body.appendChild(coach);
    html.classList.remove('tour-open');
    html.style.removeProperty('--tourSpace');
    $('demo').hidden=!!api.take().audioId || !!busy;
    root.removeEventListener('resize',defer);
    doc.removeEventListener('click',onClick,true);
    doc.removeEventListener('change',onChange);
  }
  function go(i){
    if(!active || busy)return;
    if(i<0 || i>=route.length){
      var short=lesson, completed=short && short.project && !applied?null:short;
      if(modal())api.close();
      stop();
      if(short)lessons(completed);
      return;
    }
    if(modal())api.close();
    api.silence();
    if(expanded)explain();
    position=i;step=pages.indexOf(route[i]);
    if(step===11 && secondScore())TakeHistory.studio();
    else backToDemo();
    if(step<11)sheet();
    notes=active.notes;
    tried=changed=false;
    draw(true);
  }
  function inPanel(selector){return $('body').querySelector(selector);}
  function hint(text,label,action,node){return {text:text,label:label,action:action,node:node};}
  function locate(text,node){
    return hint(text,'Show me',function(){
      point(node,true);
      if(node && node.animate && !(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)){
        node.animate([{outlineOffset:'7px',outlineColor:'#f69328'},{outlineOffset:'2px',outlineColor:'#cf602e'}],500);
      }
    },node);
  }
  function onClick(e){
    if(lesson && lesson.id==='record' && !position && e.target.closest('#record,#import')){
      waiting=true;route[0]=capture;
    }
    if(lesson && lesson.project){
      if(e.target.closest('#mixAfter'))heard=true;
      if(e.target.closest('#mixApply'))applied=true;
      if(e.target.closest('#mixBack'))heard=false;
    }
    defer();
  }
  function onChange(e){
    if(modal() && $('body').contains(e.target))changed=$('panelTitle').firstChild;
    defer();
  }
  function build(){
    coach=$('tour');
    doc.body.appendChild(coach);
    coach.setAttribute('aria-label','Guided tour');
    var track=add(coach,'div',null,'coachTrack');
    add(track,'div').id='tourProgress';
    var header=add(coach,'div',null,'coachHeader');
    add(header,'span',null,'coachStep').id='tourStep';
    var more=add(header,'button',null,'bare',explain);
    more.id='tourMore';
    more.setAttribute('aria-controls','tourDetail');
    more.setAttribute('aria-expanded','false');
    more.title='More about this step';
    add(more,'span').id='tourTitle';
    add(more,'i').setAttribute('aria-hidden','true');
    var end=add(header,'button','End tour','bare',stop);end.id='endTour';
    var cue=add(coach,'p');cue.id='tourCue';cue.setAttribute('role','status');
    var detail=add(coach,'p');detail.id='tourDetail';detail.hidden=true;
    var row=add(coach,'div',null,'coachNav');
    add(row,'button','Back','bare',function(){
      if(lesson && lesson.project && modal()){
        if(inPanel('#mixBack'))$('mixBack').click();
        else api.close();
      }else go(position-1);
    }).id='tourBack';
    add(row,'button',null,'lessonAction',function(){
      if(!run)return;
      tried=true;
      if(expanded)explain();
      // The guided Play action takes the learner to the music once. From
      // here the score moves inside its own pane and the page stays free.
      if(!playing() && !modal() && (target===$('original') || target===$('play')))
        show($('score').hidden?$('tab'):$('score'));
      run();defer();
    }).id='tourAction';
    add(row,'button',null,'bare',function(){go(position+1);}).id='tourNext';
    coach.hidden=false;
    html.classList.add('tour-open');
    // Only observe state that can change the instruction, never the audio meter.
    observer=new MutationObserver(defer);
    ['shade','historyView','playHead','record','original','single','mixed','tracks'].forEach(function(id){
      if($(id))observer.observe($(id),{attributes:true,attributeFilter:['hidden','aria-pressed','disabled']});
    });
    observer.observe($('historyContent'),{childList:true,subtree:true});
    observer.observe(coach,{childList:true,subtree:true});
    observer.observe($('panelTitle'),{childList:true});
    observer.observe($('body'),{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','hidden']});
    root.addEventListener('resize',defer);
    doc.addEventListener('click',onClick,true);
    doc.addEventListener('change',onChange);
  }
  function panelCue(title){
    var primary=inPanel('.primary'), select=inPanel('select');
    var ledger=inPanel('#fixActivity'), send=inPanel('#planRequest,#mixPlan');
    if(ledger && ledger.open)return hint('Activity shows what was sent and what changed.','Close Activity',function(){ledger.open=false;},ledger.querySelector('summary'));
    if(inPanel('#fixResult')){
      if($('afterAudio').textContent.indexOf('Stop')===0)return hint('Tap Original to compare. Both recordings are safe in History.','Original',tap('beforeAudio'),$('beforeAudio'));
      return hint('Your new copy is saved. Listen, compare, or open it for another edit.','Play edit',tap('afterAudio'),$('afterAudio'));
    }
    if(send){
      if(send.disabled)return locate('Wait here while Tabulate works on your request.',inPanel('.fixStatus')||send);
      if(send.id==='mixPlan')return locate('Describe the splice, then tap Submit. Check the proposed settings before applying.',inPanel('.request')||send);
      return locate('Describe the sound you want or tap an example. Submit makes a new recording in History.',inPanel('.request')||send);
    }
    if(step===4 && inPanel('#mixApply'))return locate('Compare Before and After. Apply splice keeps the tuned sound in your project.',$('mixAfter'));
    if(step===4 && inPanel('#mixRegion'))return hint('Play the selected passage to hear your project. Studio keeps the original.','Hear passage',tap('mixRegion'),$('mixRegion'));
    if(inPanel('#renderAudio')){
      if($('renderAudio').disabled)return hint('Wait for the new copy. Your original stays saved.','Working…',null,$('renderAudio'));
      if(!$('afterAudio').disabled){
        if($('afterAudio').textContent.indexOf('Stop')===0)return hint('Listen for the piano under the voices. Stop to compare.','Stop',tap('afterAudio'),$('afterAudio'));
        if($('beforeAudio').textContent.indexOf('Stop')===0)return hint('Now try Play fixed at the same spot.','Hear fixed',tap('afterAudio'),$('afterAudio'));
        return hint('Compare Play original and Play fixed. Save the WAV if you like it.','Hear original',tap('beforeAudio'),$('beforeAudio'));
      }
      var sound=inPanel('#mix-drum');
      if(sound && sound.value!=='original')return hint('Adjust Replacement mix to blend the new sound with your recording. Render a copy to hear it.','Render copy',tap('renderAudio'),inPanel('#mix-mix,#mix-blend')||sound);
      if(step===2 && sound)return hint('Choose a drum sound for the hits marked X. Try a hi-hat first.','Try hi-hat',function(){sound.value='hat';sound.onchange();},sound);
      return hint(ledger?'Review Activity to see the suggested changes. Render a copy to hear them.':'Tap Render fixed audio to make a quieter copy on this device.','Render copy',tap('renderAudio'),$('renderAudio'));
    }
    if(inPanel('#partCount')){
      var retry=inPanel('#retryParts'), field=changed?$('hint0'):$('partCount');
      if(retry && step===10 && !active.demo)return hint('Try these settings on your recording. Your first score stays in History.','Try another score',tap('retryParts'),field);
      if(retry && step===10)return hint(changed?'Name sounds you hear, or leave them on Auto. Trying the demo saves a new score.':'Use Auto or choose 2 to 4 parts. Try on demo saves a second score.','Try on demo',tap('retryParts'),field);
      return locate('Choose a part count or leave it on Auto. Instrument hints are optional.',field);
    }
    if(inPanel('#replaceCount'))return hint('Hum one note at a time. Tap Stop when you finish, or Skip to edit by hand.','Use microphone',function(){primary.click();},primary);
    if(title.indexOf('Review replacement')===0){
      if(!primary)return locate('This phrase did not fit. Sing again or discard the attempt.',inPanel('button:not(.g-info)'));
      var listen=inPanel('button:not(.g-info)');
      return hint(inPanel('#tuneRecording')?'Apply replacement edits the score. Tune the recording too lets you try the sound.':'Listen first. Choose Apply replacement to keep it or Discard to go back.','Play it back',function(){listen.click();},primary);
    }
    if(title.indexOf('Note ')===0 && select){
      if(changed)return hint('Save your edit, or tap Skip to leave this note as it was.','Save this note',function(){primary.click();},primary);
      return locate('Choose a different pitch in the first box. Fix up can restore the original score.',select);
    }
    if(title.indexOf('Fix up')===0){
      if(changed)return hint('Check the number of changes, then tap Apply to keep them.','Keep changes',function(){primary.click();},primary);
      return locate('Try a timing option and check the change count. Restore original resets the notes.',inPanel('#body > label select')||select);
    }
    if(title.indexOf('Share ')===0)return locate('Save original audio for the performance. Choose MusicXML for editable notes.',inPanel('button'));
    if(inPanel('[data-clef-value]'))return locate('Try Treble or Bass. The same notes move to different lines.',inPanel('[data-clef-value="treble"]'));
    if(inPanel('[data-instrument]'))return locate('Choose a sound and listen. The notes stay the same.',inPanel('[data-instrument="piano"]'));
    if(step===7 && title.indexOf('ChatGPT')===0)return locate('You can review the request here, or close to skip the account step.',inPanel('textarea')||$('close'));
    return hint('Finish here or close this panel to return to the lesson.','Return',api.close,$('close'));
  }
  function context(){
    if(busy){
      if(busy==='record')return hint(step===4?'Hum the new notes, then tap Stop to review them.':'Play or sing, then tap Stop to save your take.','Stop',tap('record'),$('record'));
      if(busy==='import')return hint('Listening to your recording. Keep the app open.','Listening…',null,$('source'));
      return hint('Allow microphone access when asked. You can skip this exercise.','Cancel',tap('record'),$('record'));
    }
    if(modal()){
      if(lesson && lesson.project){
        var cue=projectCue(lesson.id==='layer');
        if(cue)return cue;
      }
      return panelCue($('panelTitle').textContent);
    }
    var result=step>=10 && secondScore();
    if(api.take()!==active && !result)return hint('You opened another take. Return to the demo to keep practicing.','Return to demo',backToDemo,$('takes'));
    if(isHistory()){
      if(step!==9)return hint('Tap Studio to get back to your lesson.','Back to Studio',TakeHistory.studio,$('studioTab'));
      var row=$('take-'+active.id);
      if(!row)return hint('Clear your search and filters to find the saved demo.','All takes',function(){TakeHistory.show(true);},$('takeSearch'));
      if(!active.star)return hint('Tap the star on your demo so you can find it in Starred.','Star demo',function(){row.querySelector('.take-star').click();},row.querySelector('.take-star'));
      if(!active.project)return hint('Make project keeps a version each time you edit. Try it on the demo.','Make project',function(){row.querySelector('.take-project').click();},row.querySelector('.take-project'));
      return hint('Your project is ready. Rename it here or open Versions to revisit an edit.','Back to Studio',TakeHistory.studio,row.querySelector('.take-versions'));
    }
    if(playing())return hint(selected('original') && active.demo?'Hear the voices? Watch the gold highlight follow each piano note.':'The gold highlight follows your written notes. Listen for differences.','Stop',tap('followStop'),$('followStop'));
    if(step===0 && tried && active.demo)return hint('Now tap Next to hear the notes the app picked out.','Replay 0:21',pages[step].action,$('original'));
    if(step===2 && selected('rhythmMode'))return hint('Each X marks a hit. Try a drum sound at those times or tap Next.','Try drums',tap('studio'),$('score'));
    if(step>=3 && step<=5 && active.notes!==notes)return hint('Changes saved. Listen to your edit, then tap Next.','Hear edit',tap('play'),$('play'));
    if(result && step===10){
      if(!api.take().parts)return hint('Only one line stood out. Adjust the hints or tap Next to try your own music.','Adjust hints',tap('recheck'),$('recheck'));
      if(api.take().part==='both')return hint('These lines are estimates. Try listening to just the first part.','Play first part',function(){$('voicePart').click();$('play').click();},$('parts'));
      return hint('Tap a part to hear it alone. Full score brings all the lines back.','Full score',tap('bothPart'),$('bothPart'));
    }
    if(step===10 && selected('mixed')){
      return hint('Ready for separate lines. Try the optional instrument hints, or leave it on Auto.','View hints',tap('partSetup'),$('partSetup'));
    }
    if(active.demo!==true && step===0)return hint('Play the recording. Listen for a place you would like to change.','Hear original',tap('original'),$('original'));
    if(active.demo!==true && step===6)return hint('Open Fix audio to adjust the volume or reduce noise.','Fix audio',tap('studio'),$('studio'));
    if(lesson && lesson.id==='record' && position===0 && waiting && !active.notes.length && active.audioId)
      return hint('No clear notes yet. Try a short tune, one note at a time.','Try again',tap('record'),$('record'));
    if(step===1 && lesson)return hint('Listen to the score. Each highlighted note is one sound the app heard.','Play score',tap('play'),$('play'));
    if(lesson && lesson.id==='read' && route[position]===guitar && selected('guitarMode'))
      return hint('Read from left to right. If a note is too low, try raising the tune in Fix up.','Show notes',sheet,$('tab'));
    if(step===3 && lesson)return hint('Try a pitch change. Tap any note, or start with the first one.','Edit first note',pages[3].action,$('tone0'));
    if(lesson && lesson.project && $('tracks').hidden)return hint('Wait while this recording is saved.','Saving…',null,$('status'));
    var p=route[position];
    return hint(p.text,p.label,p.action,$(p.focus));
  }
  function draw(move){
    if(!active)return;
    if(waiting && !busy && api.take()!==active && api.take().audioId){
      active=api.take();
      if(active.notes.length){waiting=false;return go(1);}
    }
    if(!waiting && api.list && api.list().indexOf(active)<0)return stop();
    // Inside a dialog the coach belongs to its focus order and stays above the backdrop.
    var host=modal()?$('panel'):doc.body;
    if(coach.parentNode!==host)host.appendChild(coach);
    var title=modal()?$('panelTitle').textContent:'';
    if(changed!==$('panelTitle').firstChild)changed=false;
    var view=modal()?'panel':isHistory()?'history':'studio';
    var p=route[position], c=context();
    var project=lesson && lesson.project, n=c.progress||position+1, count=project?6:route.length;
    if(project && lesson.id==='splice'){
      count=7;
      if(n>2 || modal() && inPanel('#mixReplace'))n++;
    }
    set($('tourTitle'),p.title);set($('tourDetail'),p.detail);
    set($('tourStep'),n+' / '+count);
    $('tourProgress').style.width=(n/count*100)+'%';
    set($('tourCue'),c.text);
    set($('tourAction'),c.label);run=c.action;
    $('tourAction').disabled=!run;
    $('tourBack').disabled=!!busy || !(position || project && modal());
    $('tourNext').disabled=!!busy || !!waiting;
    set($('tourNext'),n===count?'Done':project?'Lessons':modal()?'Skip':'Next');
    size();
    point(c.node,!playing() && (move || view!==lastView || title!==lastTitle || target!==c.node));
    lastTitle=title;lastView=view;
  }
  function page(title,text,detail,label,focus,action){
    return {title:title,text:text,detail:detail,label:label,focus:focus,action:action||tap(focus)};
  }
  var pages=[
    page('Hear the room','Start at 0:21. Listen for talking over the piano.','The original recording is saved with its score. Drag the time slider to listen from another spot. Tap the arrow beside any lesson title for more help.','Hear 0:21','original',function(){
      $('seek').value=21;$('original').click();
    }),
    page('Hear the score','Play the written notes. The voices should be gone.','Tap 1× to slow down. Open the sound menu above Play score to hear a piano, guitar or jazz arrangement.','Play score','play'),
    page('Read the rhythm','Try Percussion to see when each note starts.','Sheet music shows pitch and timing. Tap the clef to change how the notes sit on the lines. Guitar tab uses string and fret numbers. Some low piano notes fall outside the guitar range.','Try rhythm','rhythmMode',function(){api.mode('percussion');}),
    page('Change a note','Open the first piano note and try a new pitch.','Tap any note on the staff to edit its pitch, start or length. Changing the score leaves the recorded performance alone.','Edit first note','tone0',function(){sheet();api.edit(0);}),
    page('Sing an edit','Try replacing three notes with your voice, or tap Next to skip.','Drag across notes to select a phrase. Preview it before saving. To hear your new notes in a copy of the recording, use Pitch edits in Fix audio.','Try 3 notes','score',function(){sheet();api.sing(0,Math.min(3,active.notes.length));}),
    page('Tidy the timing','Open Fix up and try moving notes closer to the beat.','Pitch correction is optional. Tap an information button for help with scales or timing. Restore original brings the first transcription back.','Open Fix up','fix'),
    page('Quiet the room','Open Fix audio to reduce the talking you heard at 0:21.','Try the suggested settings first. Stronger filtering can soften the piano. The new sound is a separate copy.','Fix audio','studio'),
    page('Describe a fix','Try Smart fix to describe an edit in your own words.','Submit makes an edited copy and saves it in History. Tap Play edit to listen. Your original stays safe.','Smart fix','ask'),
    page('Save a copy','Open Share to export the score or the recording.','A score link contains notes only. MusicXML keeps the notes editable. Choose a WAV file to listen outside this app.','Open Share','share'),
    page('Find it later','Open History to find your recording and score together.','Search by title, date or opening notes. Star favorites and turn important recordings into projects.','Open History','takes'),
    page('Separate parts','Choose Multiple parts when you hear more than one melody.','Single part writes one line. Multiple parts listens for simultaneous lines. Choose Auto or set a part count. Add hints if you know the instruments.','Multiple parts','mixed'),
    page('Your turn','Tap Done, then record or import your own music.','Start with one clear melody. Use Multiple parts for overlapping lines. To repeat this tour, open the demo in History.','Show recorder','record',function(){point($('record'),true);})
  ];
  // Short lessons reuse the real editor. The two project lessons advance as
  // the editor opens each screen, whether the user taps a control or the guide.
  function projectCue(layer){
    function help(n,text,label,id,focus){
      var node=$(id), wait=!node || node.disabled;
      var c=hint(text,wait?'Working…':label,wait?null:tap(id),focus||node);
      c.progress=n;return c;
    }
    if(inPanel('#mixStaff'))return help(6,'Follow the tracks together. Tap a note to change it or drag to select a phrase.',$('mixPlay').textContent.indexOf('Stop')===0?'Stop':'Play together','mixPlay',$('mixStaff'));
    if(inPanel('#mixPitch')){
      if(changed)return help(6,'Keep just the score change, or tap Tune audio too to update the sound.','Save note','mixWrite');
      var pitch=locate('Choose another pitch. Then decide whether to change the recording too.',$('mixPitch'));
      pitch.progress=6;return pitch;
    }
    if(inPanel('#mixApply')){
      if(!heard)return help(4,layer?'Try Match first notes under Line up. Preview both tracks together.':'Listen to the preview. Try another timing option if the sounds do not line up.','Hear preview','mixAfter');
      return help(5,layer?'Like the timing? Add this track to the project.':'Like the change? Apply it to the project. The source files stay intact.',layer?'Add this track':'Keep splice','mixApply');
    }
    if(inPanel('#mixSource') || inPanel('#mixExample')){
      if(inPanel('#mixExample'))return help(3,layer?'Add a second piano excerpt. You can also record or import another instrument.':'Try a short, clean piano clip. You can also record or import your own fix.','Use example','mixExample');
      if(changed && inPanel('#mixUse'))return help(3,'Use the file you picked, then listen to the result.','Use this file','mixUse');
      return help(3,layer?'Import another instrument or choose a saved file below.':'Import a short correction, or choose a saved file below.','Import audio','mixImport');
    }
    if(inPanel('#mixReplace'))return help(2,'Replace swaps just this passage. The notes before and after stay in place.','Replace','mixReplace');
    if(inPanel('#mixEdit')){
      if(applied)return layer?
        help(6,'Open the score to see how your tracks line up.','See score','mixScore'):
        help(6,'Your splice is saved. Listen back or use Undo to try a different clip.',$('mixRegion').textContent.indexOf('Stop')===0?'Stop':'Hear splice','mixRegion');
      if(layer)return help(2,'Keep the first track. Add another recording alongside it.','Add a track','mixAdd');
      var field=inPanel('.tl-start'), endField=inPanel('.tl-end');
      if(field && endField && +field.value===+endField.value){
        var c=locate('Drag across the waveform to select the seconds you want to replace.',inPanel('.tl-current .tl-stage'));
        c.progress=2;return c;
      }
      return help(2,active.demo && field && +field.value===21 && +endField.value===27?'Voices interrupt the piano at 0:21. Edit the highlighted six seconds.':'Drag on the waveform, or use the gold selection. Tap Edit passage to continue.','Edit passage','mixEdit',inPanel('.tl-current .tl-stage'));
    }
  }
  var sampleInput=page('Record a melody','For your own music, tap Record or Import. We loaded a piano demo to try.','Sing one clear note at a time. Stop the recording to see the score.','Hear the demo','record',tap('original'));
  var capture=page('Record a melody','Tap Record and sing a few notes. If you have a file, tap Import.','Try one clear melody in a quiet room. Stop the recording to see your notes.','Record','record');
  var desk=page('Splice a clip','Open Tracks to replace just one part of the recording.','Drag on a waveform to select time. Adjust Start and End for precision. The highlighted track receives your edit.','Open Tracks','tracks');
  var layers=page('Layer tracks','Open Tracks to add a second recording.','Each row is a track. For separate files of the same performance, line up the first beat before adding the next track.','Open Tracks','tracks');
  var clef=page('Read the staff','Try another clef. The notes move, but the sound stays the same.','The clef tells you how to read the lines. Auto chooses an easy position for this melody.','Choose clef','clefMenu');
  var sound=page('Choose a sound','Try a piano, swing trio or chamber orchestra.','You can change the way the notes sound without changing what you wrote.','Choose sound','instrument');
  var guitar=page('Read guitar tab','Try guitar tab. Each line is a string. The numbers tell you where to press.','Low piano notes may fall outside the guitar range. Fix up can raise the whole tune by one octave.','Try guitar tab','guitarMode');
  var library=[
    ['record','Record to score','Turn a melody into notes.','Record your voice or instrument, or import an audio file. Listen back and tidy the timing.',[pages[0],pages[1],pages[5]],'M9 5a3 3 0 0 1 6 0v7a3 3 0 1 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8'],
    ['edit','Edit sheet music','Change a pitch or length.','Open a note, change it, then play the score to hear your edit.',[pages[3],pages[1]],'M3 8h9M3 13h5M3 18h3M8 21l1-5L19 6l3 3-10 10-4 2ZM16 9l3 3'],
    ['splice','Splice two files','Replace a rough spot.','Choose a short passage and swap in a second file. The demo includes a clean excerpt to try.',[desk],'M3 8v8M7 5v14M17 5v14M21 8v8M11 8v8M14 8v8M10 3h5M10 21h5'],
    ['sing','Sing a fix','Hum the notes you want.','Choose a phrase to sing back. You can review your pitches or change a note by hand.',[pages[4],pages[3],pages[1]],'M3 13v2M6 10v8M9 7v14M12 11v6M19 13V3l3 2M19 13a3 2 0 1 1-3-2 3 2 0 0 1 3 2Z'],
    ['layer','Layer tracks','Line up two recordings.','Add another instrument from a second recording. Listen to the mix, then read both parts together.',[layers],'M3 4h12v4H3ZM8 10h13v4H8ZM3 16h15v4H3ZM6 2v20'],
    ['parts','Find parts','Split a single recording.','When two instruments play together, try separate lines. Give the app a hint or let it estimate.',[pages[10],pages[11]],'M3 12h4c5 0 4-7 9-7h5M3 12h4c5 0 4 7 9 7h5M18 2l3 3-3 3M18 16l3 3-3 3'],
    ['clean','Clean up audio','Reduce background noise.','Compare the original with a quieter copy. Try Smart fix to describe an edit in words.',[pages[0],pages[6],pages[7]],'M9 4l2 6 6 2-6 2-2 6-2-6-5-2 5-2 2-6ZM19 2v5M16.5 4.5h5M19 17v5M16.5 19.5h5'],
    ['read','Read the score','Try clefs, rhythm and tab.','See the same notes as sheet music, percussion and guitar tab.',[clef,pages[2],guitar],'M2 5h20M2 10h20M2 15h20M2 20h20M6 4v17M17 4v17M10 8l4 4M14 8l-4 4'],
    ['sound','Playback styles','Hear a new arrangement.','Try another instrument and play the same melody. Compare the sound with your recording.',[sound,pages[1]],'M4 10h4l6-5v14l-6-5H4ZM17 9q3 3 0 6M20 6q5 6 0 12'],
    ['save','Save and share','Keep a project and export.','Find a take in History, star it and keep earlier versions. Export a score or recording.',[pages[9],pages[8]],'M12 15V2M7 7l5-5 5 5M4 11v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9']
  ].map(function(v){return {id:v[0],title:v[1],short:v[2],intro:v[3],route:v[4],icon:v[5],project:v[0]==='splice'||v[0]==='layer'};});
  function lessons(completed){
    if(busy)return;
    if(active)stop();
    TakeHistory.studio();
    var box=api.dialog('Tutorials'), next=library[library.indexOf(completed)+1];
    var intro=completed?'Finished “'+completed.title+'”. Choose another lesson or close to keep working.':'Pick a skill. Try it with the piano demo or your own recording.';
    add(box,'p',intro,'sub lessonIntro');
    var grid=add(box,'div',null,'lessonGrid');
    library.forEach(function(item,i){
      var card=add(grid,'button',null,'bare lessonTile',function(){start(item);});
      card.setAttribute('data-lesson',item.id);
      var icon=add(card,'span',null,'lessonMark'), ns='http://www.w3.org/2000/svg';
      var svg=doc.createElementNS(ns,'svg'), path=doc.createElementNS(ns,'path');
      svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
      path.setAttribute('d',item.icon);svg.appendChild(path);icon.appendChild(svg);
      add(card,'small',(i+1<10?'0':'')+(i+1),'lessonNumber');
      var label=add(card,'span',item.title,'lessonTitle'), pair=Guide.term(item.title).split(' / ');
      if(pair[1])add(label,'span',pair[1],'lessonChinese').lang='zh-Hans';
      add(card,'span',item.short,'lessonHint');
      if(completed && item===next)card.classList.add('lessonSuggested');
    });
    add(box,'button','Full Moonlight Sonata tour','primary',function(){start();}).id='fullTour';
    if(completed && next){
      var tile=grid.querySelector('.lessonSuggested');
      if(tile.getBoundingClientRect().bottom>$('panel').getBoundingClientRect().bottom)$('panel').scrollTop=tile.offsetTop-grid.offsetTop;
    }
  }
  function ready(take){var which=pending;pending=null;begin(take,which,false);}
  function begin(take,which,own){
    if(active)stop();
    lesson=which;heard=applied=false;
    waiting=!!(own && lesson && lesson.id==='record');
    route=lesson?lesson.route.slice():pages;
    if(lesson && lesson.id==='record')route[0]=waiting?capture:sampleInput;
    if(lesson && lesson.id==='record')$('single').click();
    active=take;expanded=false;busy='';
    $('demo').hidden=true;
    build();go(0);
  }
  function start(which){
    if(!which || !which.route)which=null;
    if(active)stop();
    TakeHistory.studio();
    var box=api.dialog(which?which.title:'Moonlight Sonata');
    if(which){
      add(box,'p',which.intro);
      add(box,'p','Practice on a fresh copy of Moonlight Sonata. The guide stays on screen while you try it.','sub');
    }else{
      add(box,'p','Follow a 40-second piano recording from the room sound to an editable score. Try each step or skip ahead.');
      add(box,'p','The guide stays with you. Tap a lesson title for extra help or End tour to keep exploring. Your recording and edits stay in History.','sub');
    }
    var button=add(box,'button',which?'Practice with piano demo':'Transcribe & start tour','primary',function(){
      button.disabled=true;
      function run(){
        try{
          if(!document.body.contains(button)||$('shade').hidden)return;
          var bytes=atob(root.moonlightAudio),audio=new Uint8Array(bytes.length);
          for(var i=0;i<bytes.length;i++)audio[i]=bytes.charCodeAt(i);
          var clip=new Blob([audio],{type:'audio/mpeg'});
          clip.name='Moonlight Sonata.mp3';
          api.close();stop();api.mode('sheet');$('single').click();pending=which;api.importAudio(clip,true);
        }catch(e){api.status('Could not open the piano demo. Try opening the app again.',true);}
      }
      try{api.audio();}catch(e){}
      if(root.moonlightAudio)return run();
      sample=add(document.head,'script');
      sample.onload=run;
      sample.onerror=function(){button.disabled=false;add(box,'p','The piano demo is unavailable. Reopen the app online and try again.','danger');};
      sample.src='demo-audio.js';
    });
    button.id='startDemo';
    if(which){
      var own=api.take(), capture=which.id==='record';
      if(capture || (own.audioId && !own.parts && own.notes.length && own.mode!=='percussion')){
        add(box,'button',capture?'Record or import my own':'Use the current take','',function(){
          api.close();begin(own,which,true);
        }).id='lessonOwn';
      }
      add(box,'button','All tutorials','',function(){lessons();}).id='allLessons';
    }
  }
  root.Tour={lessons:lessons,init:function(config){api=config;},ready:ready,start:start,inset:inset,
    update:function(take,mode){
      busy=mode;
      if(active)defer();
      $('demo').hidden=!!take.audioId||!!busy||!!active;
    }};
}(window));
