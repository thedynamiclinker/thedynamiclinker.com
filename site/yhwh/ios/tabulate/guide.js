// Annotate the interface only. Notes, links, audio, and exported scores keep their original values.
(function (window) {
  'use strict';
  var storageKey='tabulate.language', dual=false, observer, overlay, opener, ctx, demoTimer;
  try { dual=localStorage.getItem(storageKey)==='en-zh'; } catch (ignore) {}
  function $(id){return document.getElementById(id);}
  function el(tag,cls,text){
    var n=document.createElement(tag);
    if (cls) n.className=cls;
    if (text) n.textContent=text;
    return n;
  }
  function list(root,selector,fn){
    Array.prototype.forEach.call(root.querySelectorAll(selector),fn);
  }
  function translation(key){
    if (Object.prototype.hasOwnProperty.call(Terms,key)) return Terms[key];
    var m=/^(Part|Guitar|Voice|Piano|Bass|Violin|Cello|Flute|Brass) ([1-4])$/.exec(key);
    if(m)return Terms[m[1]]+' '+m[2];
    m=/^([1-4]) parts?$/.exec(key);
    if(m)return m[1]+' 个声部';
    m=/^(\d+) (notes?|hits?)$/.exec(key);
    if (m) return m[1]+' '+Terms[' '+m[2]];
    m=/^Take (\d+) · Moonlight Sonata · (.+)$/.exec(key);
    if (m) return '录音 '+m[1]+' · 月光奏鸣曲 · '+translation(m[2]);
    m=/^(Note|Hit|Take) (\d+)(?: · (.+))?$/i.exec(key);
    if (m) return Terms[m[1].toLowerCase()]+' '+m[2]+(m[3]?' · '+(translation(m[3])||m[3]):'');
    m=/^(?:((?:Part|Guitar|Voice|Piano|Bass|Violin|Cello|Flute|Brass)(?: [1-4])?) · )?Starting at note (\d+)$/.exec(key);
    if (m) return (m[1]?translation(m[1])+' · ':'')+'从第 '+m[2]+' 个音符开始';
    m=/^All (\d+) notes$/.exec(key);
    if (m) return '全部 '+m[1]+' 个音符';
    m=/^([eEBGDA]) string · fret (\d+)$/.exec(key);
    if (m) return (m[1]==='E'?'低音 E':m[1]==='e'?'高音 E':m[1])+' 弦 · '+(m[2]==='0'?'空弦':m[2]+' 品');
    m=/^(As played|Timing) · ([\d.]+) s$/.exec(key);
    if (m) return (m[1]==='Timing'?Terms.Onset:Terms[m[1]])+' · '+m[2]+' 秒';
    m=/^4\/4 · (\d+) BPM$/.exec(key);
    if (m) return '四四拍 · 每分钟 '+m[1]+' 拍';
    if (key==='Standard · E A D G B e') return Terms['Standard tuning'];
    if (/^Share /.test(key)) return Terms.Share;
    m=/^Added (.+)$/.exec(key);
    if (m && Object.prototype.hasOwnProperty.call(Terms,m[1])) return '添加了'+Terms[m[1]];
    if (/^Delete .+\?$/.test(key)) return '确认删除？';
    return '';
  }
  function term(name){
    var zh=dual && translation(name);
    return zh?name+' / '+zh:name;
  }

  // Each card answers the question at the control that raised it.
  var help={
    'History':[
      ['Take','One recording or import and the notes it produced. Tap its name to open the music. Tap the star to find it again in Starred.'],
      ['Opening notes','Search for the first few sounds with or without octave numbers. C E G finds C4 E4 G4. Use # to type a sharp.'],
      ['Key','The ≈ mark means a guess from the first part of the melody. Another key might fit just as well.'],
      ['Project','Choose Make project to add instruments and keep earlier edits. Restore brings back an older score and keeps the version you just had.']
    ],
    'Music':[
      ['Music','Choose This score to play the same notes again on a second instrument. When you edit those notes, both instruments follow.'],
      ['Take','Choose a saved take to copy its notes into this project. Later edits to that take leave the copy alone.']
    ],
    'Start after':[
      ['Start after','At the start lines up the first sounds. Choose a delay to let the first instrument play a little on its own.'],
      ['One bar','Here one bar is four beats. At 120 beats per minute, one bar takes two seconds.']
    ],
    'Playback style':[
      ['Pure tones','One simple sound per note. Try this first when checking pitches or timing.'],
      ['Studio piano','Imagine a tiny hammer tapping a string. The note starts clearly and fades as the string rings.'],
      ['Acoustic guitar','A finger plucks each string. The hollow wooden body helps the sound carry.'],
      ['Bowed strings','Players draw bows across the strings to keep each note going. A small wobble in the pitch is called vibrato.'],
      ['Solo flute','One player blows across a small hole in a tube to make a light, airy sound. Listen for the melody.'],
      ['Upright bass','A big instrument played standing on its end. Here the player plucks its thick strings to make low, round notes.'],
      ['Swing trio','Three players. The piano gives pairs of notes a long-short bounce. The bass walks from note to note. Brushes swish across the drums.'],
      ['Chamber orchestra','A small group plays together. Listen for the flute and bowed strings playing different notes that fit the tune.'],
      ['Analog synth','An electronic sound. The pad is the soft sound held in the background. An arpeggio plays the notes of a chord one after another.']
    ],
    'Sheet music':[
      ['Staff','Read from left to right. The five lines and the spaces between them show pitch. Higher dots mean higher sounds.'],
      ['Clef','The curly sign on the left tells you which pitch each line means. Treble is for higher notes and bass is for lower ones.'],
      ['Notehead','The round part of a note shows its pitch. The fill, stick and little flags tell you how long to hold it.'],
      ['Rest','A rest tells you when to stay silent. A curved tie between two notes of the same pitch means keep holding the sound.'],
      ['Measure','Vertical lines divide the music into short groups of beats. Each group is one measure, also called a bar.']
    ],
    'Guitar tab':[
      ['Strings','Imagine the six strings laid flat. The thin, high E string goes on the top line. The thick, low E goes on the bottom.'],
      ['Fret','The number tells you where to press. For 3, count three metal strips from the head of the guitar and press just behind the third one.'],
      ['Open string','A 0 means pluck the string without pressing down.'],
      ['Fingering','The same pitch can be played in several places. Tap a number to pick a different string.']
    ],
    'Percussion':[
      ['Hit','Each X stands for a clap or drum hit. Read from left to right. This view shows one rhythm for all your hits.'],
      ['Rhythm','Count “one and two and three and four and.” Clap on each number. Then try clapping on the “and” too.'],
      ['Rest','A rest is a space in time where you leave out the clap.']
    ],
    'Input':[
      ['Single part','Follow one melody, sung or played. For a rhythm, choose Percussion before recording.'],
      ['Multiple parts','Follow up to four lines of music played at once. Try two people singing different notes. Auto works without knowing who plays what.'],
      ['Full score','A part is one line of music. The full score lines them up so you can see which notes sound together. Tap a part to play or edit it alone.']
    ],
    'Project tracks':[
      ['Track','A row of sound. Put a piano on one row and a singer on another to hear both at once.'],
      ['Timeline','Time runs from left to right. Sounds above each other happen together. Drag across a row to choose a passage.'],
      ['Splice','Join recordings by replacing or inserting a short passage. You can listen before saving.'],
      ['Project score','Edit the music for each track. Studio keeps the source performance. History holds your saved versions.']
    ],
    'Track settings':[
      ['Pan','Move the sound between the left and right speakers. Zero puts it in the middle.'],
      ['Tone & stereo','Low adds weight to bass notes. Mid brings voices forward. High adds brightness. Each step is one decibel, a small change in sound level.']
    ],
    'Review splice':[
      ['Fit to selection','Speed up or slow down the new clip to fill exactly the space you picked.'],
      ['Fade (ms)','A fade brings the new sound in gently. The unit is one thousandth of a second. Try 30 for a quick blend.'],
      ['Pitch','To tune a performance, the app compares the pitches in the two clips and adjusts the recorded sound.']
    ],
    'Instrument hints':[
      ['Auto','Start here. The app listens for pitches moving together over time. If the results sound mixed up, give it a clue.'],
      ['Number of parts','Choose how many lines to look for. Two people playing the very same notes may sound like one.'],
      ['Instrument hints','Name any sounds you recognize. For instance, a flute tends to hold a steady note while a plucked guitar fades. Leave the rest on Auto.'],
      ['Find parts','Try again on the original recording. Each try saves a new score. You can play each written part alone. Play original always plays the whole recording.']
    ],
    'Pitch':[
      ['Pitch','How high or low a sound is. On a piano the notes get higher as you move right.'],
      ['Note names','The letters go A B C D E F G and repeat. C4 is middle C. C5 is the next C to the right.'],
      ['Sharp','A ♯ means the very next piano key to the right, counting black keys too. A ♭ means one key to the left. C♯ and D♭ are two names for the same piano key.'],
      ['Hz','Hertz counts vibrations each second. A4 vibrates 440 times a second. A5 vibrates twice as fast and sounds one octave higher.']
    ],
    '4/4':[
      ['Time signature','The top 4 means count four beats per measure. The bottom 4 gives each quarter note one beat. Count “one, two, three, four” and start again.'],
      ['Tempo','The speed of that steady beat. Tap your foot once a second for 60 BPM or twice a second for 120 BPM.'],
      ['BPM','Beats per minute. If the estimate feels twice as fast as your music, try half the number in Fix up.']
    ],
    'Standard tuning':[
      ['Tuning','The pitches of the strings before you press any frets. From the thickest string to the thinnest, a standard guitar sounds E2, A2, D3, G3, B3, E4.'],
      ['String and fret','A number on a line tells you which fret to press on that string. Each fret raises the sound by one piano key, including black keys.']
    ],
    'String and fret':[
      ['String','Choose which guitar string to pluck. Lowercase e is the thinnest string. Uppercase E is the thickest.'],
      ['Fret','Choose where to press the string. For 0, leave it open. For 2, press just behind the second metal strip.'],
      ['Fingering','All the choices here make the same note. Use the one that feels easiest to reach from the previous note.']
    ],
    'Key':[
      ['Key','The note the music feels at home on. Try humming a final note that makes the tune sound finished. That is often the home note.'],
      ['Scale','This menu picks the home note. The neighboring Scale menu picks the pattern of notes around it. Try C with Major for just the white piano keys.']
    ],
    'Octave':[
      ['Octave','The distance from one C to the next C, or any note to the next one with the same name. Count 12 steps on a piano, including black keys.'],
      ['As sung','Keep your singing pitch. If you sang higher than the guitar, try One octave lower and listen before applying.']
    ],
    'Tempo · BPM':[
      ['Tempo','How fast the beat goes. A beat is the pulse you tap your foot to.'],
      ['BPM','Beats per minute. At 60 BPM each beat lasts one second. At 120 BPM it lasts half a second.']
    ],
    'Timing':[
      ['Timing','Where each note starts and ends. Keep original timing preserves your own feel, including little pauses.'],
      ['Eighth note','Two equal spaces per beat. Count “one and two and.” Snapping moves notes toward those spaces.'],
      ['Sixteenth note','Four equal spaces per beat. Count “one e and a.” This keeps smaller differences in timing.']
    ],
    'Onset':[
      ['Onset','When this sound begins, measured from the start of the take. A millisecond is a thousandth of a second. Try 50 ms earlier if the note sounds just behind the beat.']
    ],
    'Duration':[
      ['Duration','How long to hold a note. Here a quarter note lasts one beat. A half note lasts two beats and a whole note lasts four.'],
      ['Eighth note','Two eighth notes fit into one beat. Four sixteenth notes fit into the same beat.']
    ],
    'Rhythm':[
      ['Rhythm','The pattern of long and short sounds and the spaces between them.'],
      ['Keep original timing','Sing one sound for each selected note to keep the old rhythm and change only the pitches.'],
      ['Fit sung rhythm to this passage','Your new notes stretch or shrink together to fill the same length of music. The following notes stay in place.']
    ],
    'Phrase':[
      ['Phrase','A short musical idea, like a few words of a sentence. Drag from the first note to the last to select it.'],
      ['Sing a replacement','Sing the right notes and stop. Listen to your replacement before saving it. The original recording stays the same.']
    ],
    'MusicXML':[
      ['MusicXML','A file other sheet music programs can open and edit. It carries the notes and rhythm. Use the original recording to hear your actual voice or instrument.'],
      ['Share a link','Opens a copy of these notes in Tabulate. Anyone who gets the link can read them. The recording stays on this device.']
    ],
    'Noise reduction':[
      ['Noise reduction','Makes background sounds quieter. Try a little at a time and listen to the ends of notes. Too much can cut into quiet singing.']
    ],
    'Pitch edits':[
      ['Pitch edits','Adjust how high or low the sound is. Listen for changes in tone, especially on a recording with more than one instrument.']
    ],
    'Piano':[
      ['Piano','Use a narrower range around each pitch to keep steady piano tones clear. Try leaving this off for a singer or a guitar with bends.']
    ],
    'Timing edits':[
      ['Timing edits','Adjust when notes start and stop. Try a short phrase, then listen for gaps or sounds that run together.']
    ],
    'Volume':[
      ['Volume','How loud you hear the sound. Lower it if loud notes start to crackle.']
    ],
    'Fix audio':[
      ['Original','What the microphone heard or what you imported. Play score uses instrument sounds to read the notes back to you.'],
      ['Play fixed','Listen to your edits before saving. Compare with the original to check that the music still sounds natural.'],
      ['WAV','An audio file you can play outside Tabulate. A WAV saves the sound, while MusicXML saves the written music.']
    ],
    'Move off-key notes to the scale':[
      ['Pitch correction','Moves notes outside the chosen scale to a nearby note in it. In C major, C♯ would move to a white piano key. Leave this off to keep intentional surprises.']
    ]
  };
  help.Instrument=help['Playback style'].slice(1);

  var flavors={
    major:'In C, play just the white keys from C to the next C. This familiar pattern is often called do, re, mi.',
    minor:'In A, play the white keys from A to the next A. Its third note is one piano key lower than in a major scale starting on the same note.',
    majorPentatonic:'Five notes before the pattern repeats. In C, start with the white keys and skip F and B.',
    minorPentatonic:'Five notes often used in rock guitar solos. In A, play A, C, D, E and G.',
    blues:'Take the minor pentatonic scale and add a note between its third and fourth sounds. In A, that extra note is D♯.',
    harmonicMinor:'Start with natural minor and raise the last note before home by one piano key. In A minor, G becomes G♯.',
    dorian:'Try only the white keys from D to the next D. It resembles natural minor with a higher sixth note.',
    phrygian:'Try only the white keys from E to the next E. The very first step is small, just one piano key.',
    lydian:'Try only the white keys from F to the next F. It resembles major with a higher fourth note.',
    mixolydian:'Try only the white keys from G to the next G. It resembles major with a lower seventh note. In G, you hear F instead of F♯.',
    chromatic:'Play every neighboring piano key, white and black. All twelve pitches are included, so pitch correction leaves them alone.'
  };
  function stopDemo() {
    window.clearTimeout(demoTimer);
    if (ctx && ctx.close) ctx.close();
    ctx=null;
  }
  function hear(button,notes) {
    if (ctx) {stopDemo();button.textContent=term('Hear scale');return;}
    try {
      var Audio=window.AudioContext || window.webkitAudioContext;
      ctx=new Audio();
      if (ctx.resume) ctx.resume();
      var start=ctx.currentTime+0.05;
      notes.forEach(function(midi,i){
        var osc=ctx.createOscillator(), amp=ctx.createGain(), t=start+0.32*i;
        osc.frequency.value=440*Math.pow(2,(midi-69)/12);
        amp.gain.setValueAtTime(0,t);
        amp.gain.linearRampToValueAtTime(0.17,t+0.02);
        amp.gain.exponentialRampToValueAtTime(0.001,t+0.30);
        osc.connect(amp);amp.connect(ctx.destination);
        osc.start(t);osc.stop(t+0.31);
      });
      button.textContent=term('Stop');
      demoTimer=window.setTimeout(function(){
        stopDemo();button.textContent=term('Hear scale');
      },notes.length*320+120);
    } catch (e) {stopDemo();button.disabled=true;button.textContent='Audio preview unavailable';}
  }
  function scaleExample(card) {
    var choices=$('body').querySelectorAll('.two select'), root=+choices[0].value, key=choices[1].value;
    var scale=Music.scales[key], pitches=scale.steps.concat([12]).map(function(n){return 60+root+n;});
    var names=pitches.map(function(m){return Tab.name(m).replace(/\d+$/,'');});
    card.appendChild(el('p','','A scale is a set of notes in order, like steps on a ladder. Start on your home note and climb to the next one with the same name.'));
    card.appendChild(el('h3','',names[0]+' '+term(scale.name)));
    card.appendChild(el('p','g-notes',names.join('  ')));
    card.appendChild(el('p','',flavors[key]));
    var play=el('button','primary',term('Hear scale'));
    play.type='button';play.id='guidePlay';play.onclick=function(){hear(play,pitches);};
    card.appendChild(play);
  }
  function dismiss(){
    stopDemo();
    if (overlay) {
      overlay.parentNode.removeChild(overlay);overlay=null;
      if (opener && document.body.contains(opener)) opener.focus();
      opener=null;
    }
  }
  function explain(button,name) {
    dismiss();
    opener=button;overlay=el('div','g-shade');overlay.id='guideOverlay';
    var card=el('section','g-card'), header=el('div','row'), title=el('h2','',name), close=el('button','bare','×');
    annotate(title);
    card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-labelledby','guideTitle');
    title.id='guideTitle';close.id='guideClose';close.setAttribute('aria-label',term('Close'));close.onclick=dismiss;
    header.appendChild(title);header.appendChild(close);card.appendChild(header);
    if (name==='Scale') scaleExample(card);
    else help[name].forEach(function(row){
      if (row[0]!==name) card.appendChild(el('h3','',term(row[0])));
      card.appendChild(el('p','',row[1]));
    });
    overlay.appendChild(card);document.body.appendChild(overlay);
    overlay.onclick=function(e){if(e.target===overlay)dismiss();};
    close.focus();
  }

  function info(name) {
    var b=el('button','bare g-info');
    b.type='button';b.setAttribute('data-guide',name);
    b.setAttribute('aria-label','Explain '+term(name));
    b.setAttribute('aria-haspopup','dialog');
    b.onclick=function(e){
      e.preventDefault();e.stopPropagation();
      explain(b,b.getAttribute('data-guide'));
    };
    return b;
  }
  function direct(node){
    var value='';
    for(var t=node.firstChild;t;t=t.nextSibling) if(t.nodeType===3) value+=t.nodeValue;
    return value.trim();
  }
  function annotate(node) {
    var original=direct(node);
    if (node.tagName==='OPTION' || node.namespaceURI==='http://www.w3.org/2000/svg') {
      var raw=node.getAttribute('data-english')||original;
      if (!translation(raw)) return;
      if (node.tagName==='OPTION' && !node.hasAttribute('value')) node.value=node.value;
      node.setAttribute('data-english',raw);
      if (term(raw)!==original) node.textContent=term(raw);
      return;
    }
    var old;
    for(var t=node.firstElementChild;t;t=t.nextElementSibling) if(t.classList.contains('g-zh')) old=t;
    var zh=dual && translation(original.replace(/\.$/,''));
    if (zh && !old) {
      var label=el('span','g-zh',zh);label.lang='zh-Hans';
      var control=node.querySelector('select,input,small');
      node.insertBefore(label,control && control.parentNode===node ? control:null);
    } else if (old && !zh) node.removeChild(old);
    else if (old && old.textContent!==zh) old.textContent=zh;
  }
  function panel() {
    var box=$('body');
    annotate($('panelTitle'));
    list(box,'option,summary,button:not(.g-info),strong,.choice span:not(.g-zh),h3,a',annotate);
    list(box,'label',function(label){
      var field=label.querySelector('input,select');
      var name=direct(label) || (label.querySelector('span') && direct(label.querySelector('span')));
      annotate(label);
      if (!field || !name || label.querySelector('.g-info')) return;
      if (field.id==='replaceCount') name='Phrase';
      if (name.indexOf('Timing ·')===0) name='Onset';
      if (name==='Scale' && !label.closest('.two')) return;
      if (name!=='Scale' && !Object.prototype.hasOwnProperty.call(help,name)) return;
      label.classList.add('g-field');
      if (field.type==='number' || field.type==='checkbox' || field.type==='range') label.classList.add('g-control');
      label.appendChild(info(name));
    });
    var title=$('panelTitle'), topic=direct(title);
    if (/^Share /.test(topic)) topic='MusicXML';
    if (['MusicXML','Fix audio','Playback style','Instrument hints','Project tracks','Review splice','Track settings'].indexOf(topic)!==-1 && !title.querySelector('.g-info')) {
      title.appendChild(info(topic));
    }
    title.classList.toggle('g-explained',!!title.querySelector('.g-info'));
  }
  function refresh(records){
    if (observer) observer.disconnect();
    var full=!records, updatePanel=full, updateScore=full;
    if (full) {
      document.documentElement.classList.toggle('g-dual',dual);
      list(document,'#workspaces button > span,#followStop,#clefMenu span,#tracks>span,#historyHeading,nav [aria-pressed],.inputs .micro,#single,#mixed,#partSetup > span,#recheck,#source,#hz,#recLabel,#import,#kind,#meta,#count,#hint,#playLabel,#fix,#originalLabel,#studio,#ask,#demo span:not(.g-zh),#tour button,#tour h3,#soundNotice button',annotate);
    } else records.forEach(function(r){
      var n=r.target;
      if (n.id==='panelTitle' || $('body').contains(n)) updatePanel=true;
      else if (n.id==='score') updateScore=true;
      else if ($('tour').contains(n) || n.id==='soundNotice') list(n,'button,h3',annotate);
      else annotate(n);
    });
    if (updateScore && (full || dual)) list($('score'),'text',function(t){
      if((t.getAttribute('data-english')||direct(t)).match(/^(Voice|Guitar)$/)) annotate(t);
    });
    var meta=document.querySelector('.sheetTop .g-info');
    meta.setAttribute('data-guide',$('guitarMode').getAttribute('aria-pressed')==='true'?'Standard tuning':'4/4');
    if (updatePanel) panel();
    list(document,'button.g-info',function(b){b.setAttribute('aria-label','Explain '+term(b.getAttribute('data-guide')));});
    if (observer) {
      list(document,'#kind,#meta,#count,#hint,#source,#hz,#playLabel,#recLabel,#originalLabel,#score,#tour,#panelTitle,#body,#soundNotice',function(n){
        observer.observe(n,{childList:true,subtree:n.id==='body'||n.id==='tour'});
      });
    }
  }
  function settings(box){
    var label=el('label','', 'Language'), select=el('select');
    select.id='guideLanguage';
    [['en','English'],['en-zh','English + 简体中文']].forEach(function(row){
      var option=el('option','',row[1]);option.value=row[0];select.appendChild(option);
    });
    select.value=dual?'en-zh':'en';
    select.onchange=function(){
      dual=this.value==='en-zh';
      try {localStorage.setItem(storageKey,this.value);}
      catch (ignore) {box.appendChild(el('p','sub','Language changed for this session. Device storage is unavailable.'));}
      refresh();
    };
    label.appendChild(select);box.appendChild(label);
  }
  function init(){
    if (observer) return;
    ['sheetMode','guitarMode','rhythmMode'].forEach(function(id){
      var control=$(id), row=el('div','g-nav');
      control.parentNode.insertBefore(row,control);
      row.appendChild(control);row.appendChild(info(direct(control)));
    });
    document.querySelector('.historyHead').appendChild(info('History'));
    document.querySelector('.inputs .micro').appendChild(info('Input'));
    document.querySelector('.tuner').appendChild(info('Pitch'));
    document.querySelector('.sheetTop').appendChild(info('4/4'));
    document.addEventListener('keydown',function(e){
      if (!overlay) return;
      if (e.key==='Escape') {e.preventDefault();e.stopImmediatePropagation();dismiss();}
      if (e.key==='Tab') {
        var play=$('guidePlay'), close=$('guideClose');
        e.preventDefault();e.stopImmediatePropagation();
        (play && !play.disabled && document.activeElement===close?play:close).focus();
      }
    },true);
    window.addEventListener('pagehide',dismiss);
    observer=new MutationObserver(refresh);
    refresh();
  }
  window.Guide={init:init,term:term,settings:settings};
}(window));
