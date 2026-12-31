// The staff and MusicXML share written rhythm, pitch spelling and beaming.
(function (root) {
  'use strict';
  var lengths = [16,12,8,6,4,3,2,1];
  var types = {1:'16th',2:'eighth',3:'eighth',4:'quarter',6:'quarter',8:'half',12:'half',16:'whole'};
  function esc(s) {
    return String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;')
      .replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function tempo(bpm) { return Math.max(1, Math.min(999, Math.round(+bpm) || 120)); }
  function fifths(options) {
    var n=options && options.fifths;
    return Number.isInteger(n) && Math.abs(n)<=7 ? n : 0;
  }
  function signature(key,letter) {
    var order=key<0?'BEADGCF':'FCGDAEB';
    return order.indexOf(letter)<Math.abs(key) ? (key<0?-1:1) : 0;
  }
  // Prefer scale spellings, then naturals, then the key's accidental.
  // Computing the octave after spelling also handles C-flat and B-sharp.
  function pitch(m,key,mode) {
    var natural=[0,2,4,5,7,9,11], best=Infinity, result;
    for(var i=0;i<7;i++){
      var letter='CDEFGAB'[i], alter=(m-natural[i]+13)%12-1;
      if(alter>1)continue;
      var cost=alter===signature(key,letter)?0 : !alter?1 : alter===(key<0?-1:1)?2:3;
      // The seventh of natural minor is a whole step below its tonic.
      // Spell its chromatic ascent as a raised seventh (e.g. B♯ into C♯)
      // when that doesn't require a double sharp.
      if(mode==='minor' && i===(4+4*key+28)%7 && alter===signature(key,letter)+1)cost=-1;
      if(cost>=best)continue;
      best=cost;
      var octave=(m-alter-natural[i])/12-1;
      result={letter:letter,octave:octave,alter:alter,step:7*octave+i};
    }
    return result;
  }
  function clefChoice(options,part,hand) {
    var setting=options && options.clefs && options.clefs[part];
    if(setting==='treble' || setting==='bass')return setting;
    var piano=hand || (options && options.piano);
    return piano==='treble'||piano==='bass' ? piano : 'auto';
  }
  function grand(options,tracks) {
    return !!(options && options.piano===true && tracks && tracks.length===2 &&
      tracks.every(function(t){return t.mode!=='percussion';}));
  }
  function score(notes,bpm,drums,anchor,choice,display,options) {
    var bars=[], now=0, base=anchor==null ? (notes.length ? notes[0].start : 0) : anchor;
    if(options && Number.isFinite(options.origin))
      base=Math.min(base,Math.max(-240/tempo(bpm),options.origin)); // At most one pickup bar before time zero.
    var key=drums?0:fifths(options), div=!drums && options && options.triplets ? 3 : 4;
    var mode=!drums && options && typeof options.minor==='boolean' ? (options.minor?'minor':'major') : '';
    var rate=tempo(bpm)*div/60, size=4*div;
    function tick(t) { return Math.max(0,Math.round((t-base)*rate)); }
    function write(end,id,n) {
      var p=n && pitch(drums?60:n.midi,key,mode);
      var start=now, limit=p ? Math.max(start+1,end) : end;
      // Two attacks can fall in the same written slot. Give each a symbol
      // without pushing the second attack or later measures forward.
      while (now<limit) {
        var beat=now%size, len, units, triple=false;
        if (!beat && !bars[now/size]) bars.push({items:[],div:div,key:key,mode:mode});
        // In ternary time use whole beats wherever possible (especially
        // held bass notes). Only subdivided beats need a 3:2 marking.
        if(div===3) {
          var remain=Math.min(size-beat,limit-now);
          if(beat%3 || remain<3) {
            triple=true;
            units=Math.min(3-beat%3,remain);
            len=units*2;
          } else {
            units=remain===12?12:remain>=9?9:remain>=6 && beat%6===0?6:3;
            len=units*4/3;
          }
        } else for (var k=0;k<lengths.length;k++) {
          len=lengths[k];
          if (len>limit-now || beat+len>16) continue;
          // A dotted value must fit inside its parent beat. Never chain
          // dotted rests across the stronger beats of a longer silence.
          if (len===3 || len===6 || len===12) {
            if (!p && end-now!==len) continue;
            var unit=len/3;
            if (beat%(4*unit)===0 || beat%(4*unit)===unit) break;
          } else if (beat%len===0) break;
        }
        if(div===4)units=len;
        var bar=bars[bars.length-1], at=beat*4/div, tones=p?[Object.assign({},p)]:[];
        if (display && div===4 && p && now===start) at+=(notes[id].start-base)*rate-start;
        if(p && !drums && Array.isArray(n.chord))n.chord.slice(0,9).forEach(function(m,j){
          if(Number.isInteger(m) && m>=0 && m<=127 && m!==n.midi && n.chord.indexOf(m)===j)
            tones.push(pitch(m,key,mode));
        });
        bar.items.push({id:id,p:tones[0],tones:tones,beat:beat*4/div,at:at,len:len,units:units,
          triple:triple,dot:len===3||len===6||len===12,from:p && now>start,to:p && now+units<end,beams:[]});
        now+=units;
      }
      now=end;
    }
    var starts=[], last=-1;
    notes.forEach(function(n) {
      var slot=tick(n.start);
      last=Math.max(last+1,slot);
      // Keep distinct written values where possible, but a fast run must
      // never push the staff into a later bar or past the next subdivision.
      if (display && div===4) last=Math.min(last,Math.ceil((n.start-base)*rate),slot-slot%16+15);
      starts.push(last);
    });
    notes.forEach(function(n,i) {
      write(starts[i],-1,null);
      var end=Math.max(starts[i]+1,tick(n.start+n.duration));
      // A hit has an onset, not a sustained pitch. End its notated value
      // on the next subdivision, at most one beat away, without tying hits.
      if (drums) end=now+(now%2 ? 1 : now%4 ? 2 : 4);
      if (i+1<notes.length) end=Math.min(end,starts[i+1]);
      if (drums && end-now===3) end=now+2;
      write(end,i,n);
    });
    write(now ? Math.ceil(now/size)*size : size,-1,null);

    // Minimize the number of ledger lines read over time. A short outlier
    // should not dictate an entire passage, and splitting a tied note into
    // several symbols must not give it more influence. A switch needs the
    // equivalent of saving one ledger line per beat for a whole measure.
    var costs=[0,0], change=4;
    bars.forEach(function(bar) {
      var previous=costs, seen={};
      bar.prev=[];
      costs=[34,22].map(function(center,c) {
        var from=previous[c]<=previous[1-c]+change ? c : 1-c;
        bar.prev[c]=from;
        var cost=previous[from]+(from===c ? 0 : change);
        bar.items.forEach(function(a) {
          a.tones.forEach(function(p){
            var lines=Math.max(0,Math.floor((Math.abs(p.step-center)-4)/2));
            cost+=lines*a.units/div/a.tones.length;
          });
        });
        return cost;
      });
      bar.items.forEach(function(a) {
        if (a.p && !a.from && !drums) {
          a.tones.forEach(function(p){
            var current=seen[p.step]==null ? signature(key,p.letter) : seen[p.step];
            if (current!==p.alter) p.acc=p.alter>0?'sharp':p.alter<0?'flat':'natural';
            seen[p.step]=p.alter;
          });
        }
      });
    });
    var c=costs[0]<=costs[1] ? 0 : 1;
    for (var i=bars.length-1;i>=0;--i) {
      var b=bars[i];
      b.bass=!drums && (choice==='bass' || (choice!=='treble' && c===1));
      c=b.prev[c];
      b.items.forEach(function(a) {
        if (!a.p)return;
        var ys=a.tones.map(function(p){return p.y=drums ? 20 : 40-5*(p.step-(b.bass ? 18 : 30));});
        a.high=Math.min.apply(null,ys);
        a.low=Math.max.apply(null,ys);
        a.y=(a.high+a.low)/2;
        a.up=drums || a.y>20;
        a.drum=drums;
      });
      beam(b.items);
      b.items.forEach(chordLayout);
      if (div===3)tuplets(b.items);
    }
    return bars;
  }

  // Keep track identifiers independent of labels: two people can play the
  // same instrument and a later language change should not break note IDs.
  var instruments={
    voice:['Voice',54],guitar:['Guitar',25],piano:['Piano',1],bass:['Bass',33],
    violin:['Violin',41],cello:['Cello',43],flute:['Flute',74],brass:['Brass',62]
  };
  function instrument(key) {
    return Object.prototype.hasOwnProperty.call(instruments,key) ? instruments[key] : null;
  }
  function trackName(track,k) {
    var hint=instrument(track.instrument);
    return String(track.name || (track.mode==='percussion'?'Percussion':hint ? hint[0] : 'Part '+(k+1)));
  }
  function duetTracks(voice,guitar) {
    return [{id:'voice',instrument:'voice',notes:voice},{id:'guitar',instrument:'guitar',notes:guitar}];
  }
  function soloOptions(track,options){
    var opts=options||{}, single={};
    Object.keys(opts).forEach(function(key){single[key]=opts[key];});
    ['name','shortName','exportName','instrument'].forEach(function(key){
      if(track[key])single[key]=track[key];
    });
    if(opts.clefs && opts.clefs[track.id])single.clefs={solo:opts.clefs[track.id]};
    return single;
  }
  // Compute the shared origin before quantizing. This preserves pickups
  // and entrances halfway through the piece, including entirely silent parts.
  function aligned(tracks,bpm,options,display) {
    if(!tracks.length)throw new RangeError('Choose at least one part.');
    var anchor=Infinity, count=0, used=Object.create(null);
    tracks.forEach(function(track){
      if(typeof track.id!=='string' || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(track.id) || used[track.id])
        throw new Error('Each part needs a unique identifier.');
      used[track.id]=true;
      if(track.notes.length)anchor=Math.min(anchor,track.notes[0].start);
    });
    var piano=grand(options,tracks);
    var parts=tracks.map(function(track,k){
      var drums=track.mode==='percussion', clef=clefChoice(options,track.id,piano && (k?'bass':'treble'));
      var bars=score(track.notes,bpm,drums,anchor,clef,display,options);
      if(!drums && !track.notes.length && clef==='auto' && /^(bass|cello|guitar)$/.test(track.instrument))bars[0].bass=true;
      count=Math.max(count,bars.length);
      return bars;
    });
    parts.forEach(function(bars) {
      while (bars.length<count) bars.push({bass:bars[bars.length-1].bass,key:bars[0].key,div:bars[0].div,
        items:[{beat:0,at:0,len:16,units:bars[0].div*4,p:null,id:-1,beams:[]}]});
    });
    return parts;
  }

  function beam(items) {
    var run=[];
    function flush() {
      if (run.length>1) {
        var sum=0, ys=run.map(function(a){sum+=a.y;return a.y;});
        var up=run[0].drum || sum>20*run.length;
        var edge=up ? Math.min.apply(null,run.map(function(a){return a.high;}))-32 :
          Math.max.apply(null,run.map(function(a){return a.low;}))+32;
        var slope=Math.max(-6, Math.min(6,ys[ys.length-1]-ys[0]));
        var span=run[run.length-1].at-run[0].at;
        run.forEach(function(a,i) {
          a.up=up;
          a.tip=edge+slope*(span ? (a.at-run[0].at)/span-0.5 : 0);
          a.beams.push(i===0 ? 'begin' : i===run.length-1 ? 'end' : 'continue');
          if (a.len===1) {
            var left=i && run[i-1].len===1, right=run[i+1] && run[i+1].len===1;
            a.beams.push(left ? (right ? 'continue':'end') : (right ? 'begin':i ? 'backward hook':'forward hook'));
          }
        });
      }
      run=[];
    }
    items.forEach(function(a) {
      if (a.beat%4===0 || !a.p || a.len>3) flush();
      if (a.p && a.len<=3) run.push(a);
    });
    flush();
  }

  function chordLayout(a) {
    if(!a.p)return;
    var dir=a.up?1:-1, prev, columns=[];
    a.left=a.right=a.len===16?8:7;
    // Seconds occupy opposite sides of the shared stem.
    var ordered=a.tones.slice().sort(function(p,q){return dir*(q.y-p.y);});
    ordered.forEach(function(p){
      p.dx=prev && !prev.dx && Math.abs(prev.y-p.y)<=5 ? dir*(a.len===16?14:11.2) : 0;
      a.left=Math.max(a.left,7-p.dx);
      a.right=Math.max(a.right,7+p.dx);
      prev=p;
    });
    if(a.dot)a.right+=6;
    var left=a.left;
    ordered.forEach(function(p){
      if(!p.acc)return;
      var column=0;
      while(columns[column]!=null && Math.abs(columns[column]-p.y)<25)column++;
      columns[column]=p.y;
      p.ax=-left-6-column*11;
      a.left=Math.max(a.left,5-p.ax);
    });
    if(!a.beams.length) {
      a.tip=a.up?a.high-33:a.low+33;
      if(a.up && a.len<=3)a.right=Math.max(a.right,18);
    }
  }
  function tuplets(items) {
    var group=[];
    items.forEach(function(a){
      if(!a.triple)return;
      group.push(a);
      if((a.beat*3/4+a.units)%3!==0)return;
      var start=group[0], end=a, notes=group.filter(function(n){return n.p;});
      var beamed=group.every(function(n){return n.beams.length;});
      var up=notes.filter(function(n){return n.up;}).length*2>=notes.length;
      var edge=up ? Infinity : -Infinity;
      group.forEach(function(n){
        if(up)edge=Math.min(edge,n.p ? (n.up?n.tip:n.high-9) : 3);
        else edge=Math.max(edge,n.p ? (n.up?n.low+9:n.tip) : 37);
      });
      start.tuplet={last:end,up:up,y:up?Math.min(-5,edge-6):Math.max(55,edge+16),bracket:!beamed};
      end.stopTuplet=true;
      group=[];
    });
  }

  function xmlStart(title) {
    return '<?xml version="1.0" encoding="UTF-8"?>\n'+
      '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n'+
      '<score-partwise version="4.0"><work><work-title>'+esc(title||'Tabulate')+'</work-title></work><part-list>';
  }
  function xmlInstrument(track,k) {
    var id=k+1, hint=instrument(track.instrument), name=track.exportName||trackName(track,k);
    var s='<score-part id="P'+id+'"><part-name>'+esc(name)+'</part-name>';
    // Channel 10 is reserved for drums. Continue large scores on a new port.
    var channel=k%15+1;
    if(channel>=10)channel++;
    if(track.mode==='percussion')s+='<score-instrument id="P'+id+'-I1"><instrument-name>Closed Hi-Hat</instrument-name></score-instrument>'+
      '<midi-instrument id="P'+id+'-I1"><midi-channel>10</midi-channel><midi-unpitched>43</midi-unpitched></midi-instrument>';
    else if(hint)s+='<score-instrument id="P'+id+'-I1"><instrument-name>'+esc(hint[0])+'</instrument-name></score-instrument>'+
      (k>=15?'<midi-device id="P'+id+'-I1" port="'+(1+Math.floor(k/15))+'"/>':'')+
      '<midi-instrument id="P'+id+'-I1"><midi-channel>'+channel+'</midi-channel><midi-program>'+hint[1]+
      '</midi-program></midi-instrument>';
    return s+'</score-part>';
  }
  function xml(notes,bpm,title,mode,options) {
    var drums=mode==='percussion';
    var tabs=mode==='guitar'?notes:null;
    var config=options||{}, hint=instrument(config.instrument);
    var kind=hint?config.instrument:(tabs?'guitar':'auto');
    var name=config.exportName||config.name||(!drums && kind==='auto'?'Melody':null);
    var part=xmlInstrument({mode:mode,name:name,instrument:kind},0);
    var bars=score(notes,bpm,drums,null,clefChoice(options,'solo'),false,options);
    return xmlStart(title)+part+'</part-list>'+xmlPart(bars,1,tempo(bpm),drums,tabs)+'</score-partwise>\n';
  }
  function duetXml(voice,guitar,bpm,title,options) {
    return multiXml(duetTracks(voice,guitar),bpm,title,options);
  }
  function multiXml(tracks,bpm,title,options) {
    if(tracks.length===1)return xml(tracks[0].notes,bpm,title,tracks[0].mode==='percussion'?'percussion':'sheet',soloOptions(tracks[0],options));
    var parts=aligned(tracks,bpm,options);
    if(grand(options,tracks))return xmlStart(title)+xmlInstrument({instrument:'piano'},0)+'</part-list>'+
      xmlPart(parts[0],1,tempo(bpm),false,null,parts[1])+'</score-partwise>\n';
    return xmlStart(title)+tracks.map(xmlInstrument).join('')+'</part-list>'+
      parts.map(function(bars,k){return xmlPart(bars,k+1,tempo(bpm),tracks[k].mode==='percussion');}).join('')+'</score-partwise>\n';
  }
  function xmlClef(bar,number) {
    return '<clef'+(number?' number="'+number+'"':'')+'>'+
      (bar.bass ? '<sign>F</sign><line>4</line>' : '<sign>G</sign><line>2</line>')+'</clef>';
  }
  function xmlPart(bars,id,speed,drums,tabs,lower) {
    var s='<part id="P'+id+'">\n';
    bars.forEach(function(bar,i) {
      s+='<measure number="'+(i+1)+'">\n';
      if (!i || (!tabs && bar.bass!==bars[i-1].bass)) {
        s+='<attributes>';
        if (!i) s+='<divisions>'+bar.div+'</divisions><key><fifths>'+bar.key+'</fifths>'+
          (bar.mode?'<mode>'+bar.mode+'</mode>':'')+'</key><time><beats>4</beats><beat-type>4</beat-type></time>';
        if (drums) s+='<clef><sign>percussion</sign><line>1</line></clef><staff-details><staff-lines>1</staff-lines></staff-details></attributes>\n';
        else if (tabs) {
          s+='<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines>';
          ['E2','A2','D3','G3','B3','E4'].forEach(function(t,k){
            s+='<staff-tuning line="'+(k+1)+'"><tuning-step>'+t[0]+'</tuning-step><tuning-octave>'+t[1]+'</tuning-octave></staff-tuning>';
          });
          s+='</staff-details></attributes>\n';
        }
        else if(lower)s+='<staves>2</staves>'+xmlClef(bar,1)+xmlClef(lower[i],2)+'</attributes>\n';
        else s+=xmlClef(bar)+'</attributes>\n';
      }
      if (!i && id===1) s+='<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>'+speed+
        '</per-minute></metronome></direction-type><sound tempo="'+speed+'"/></direction>\n';
      function writeNote(a,p,extra,staff) {
        s+='<note>'+(extra?'<chord/>':'');
        if (p && drums) s+='<unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched>';
        else if (p) s+='<pitch><step>'+p.letter+'</step>'+(p.alter ? '<alter>'+p.alter+'</alter>':'')+'<octave>'+p.octave+'</octave></pitch>';
        else s+=a.len===16 ? '<rest measure="yes"/>' : '<rest/>';
        s+='<duration>'+a.units+'</duration>';
        if (a.from) s+='<tie type="stop"/>';
        if (a.to) s+='<tie type="start"/>';
        if (p && drums) s+='<instrument id="P'+id+'-I1"/>';
        if (staff)s+='<voice>'+staff+'</voice>';
        s+='<type>'+types[a.len]+'</type>';
        if (a.dot) s+='<dot/>';
        if (p && p.acc) s+='<accidental>'+p.acc+'</accidental>';
        if (a.triple) s+='<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification>';
        if (p && a.len!==16) s+='<stem>'+(a.up?'up':'down')+'</stem>';
        if (p && drums) s+='<notehead>x</notehead>';
        if (staff)s+='<staff>'+staff+'</staff>';
        if (!extra)a.beams.forEach(function(v,j){s+='<beam number="'+(j+1)+'">'+v+'</beam>';});
        var position=tabs && p && !extra && tabs[a.id];
        if (a.from || a.to || position || (!extra && (a.tuplet || a.stopTuplet))) {
          s+='<notations>'+(a.from?'<tied type="stop"/>':'')+(a.to?'<tied type="start"/>':'');
          if (!extra && a.tuplet) s+='<tuplet type="start" bracket="'+(a.tuplet.bracket?'yes':'no')+'" placement="'+(a.tuplet.up?'above':'below')+'"/>';
          if (!extra && a.stopTuplet) s+='<tuplet type="stop"/>';
          if (position && position.s>=0) {
            s+='<technical><string>'+(position.s+1)+'</string><fret>'+position.f+'</fret></technical>';
          }
          s+='</notations>';
        }
        s+='</note>\n';
      }
      function writeStaff(measure,staff) {
        measure.items.forEach(function(a){
          if(!a.p)writeNote(a,null,false,staff);
          else a.tones.forEach(function(p,j){writeNote(a,p,j,staff);});
        });
      }
      writeStaff(bar,lower?1:0);
      if(lower) {
        s+='<backup><duration>'+bar.div*4+'</duration></backup>\n';
        writeStaff(lower[i],2);
      }
      if (i===bars.length-1) s+='<barline location="right"><bar-style>light-heavy</bar-style></barline>';
      s+='</measure>\n';
    });
    return s+'</part>\n';
  }

  // All engraving coordinates use a staff space of 10. No music font required.
  function g(x,y,body,extra) {
    return '<g transform="translate('+x+' '+y+')'+(extra||'')+'">'+body+'</g>';
  }
  function path(d) {return '<path d="'+d+'"/>';}
  function line(x,y,x2,y2,w) {
    return '<path d="M'+x+' '+y+'L'+x2+' '+y2+'" stroke="currentColor" stroke-width="'+w+'" fill="none"/>';
  }
  function dot(x,y,r) { return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>'; }
  function text(x,y,t,size) {
    return '<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-family="Georgia,serif" font-weight="bold">'+t+'</text>';
  }
  var bass=path('M4 11C3 3 8 -1 14 -1C30 -1 28 25 2 35L1.5 34C20 23 22 1 13 1Q6 1 6 10Z')+dot(8,10,4.6)+dot(28,5,2.1)+dot(28,15,2.1);
  var treble=path('M15 36C2 29 11 16 21 20C35 26 27 45 13 43C0 42 -3 29 5 20C11 13 21 7 17 -7Q10 -4 11 5L20 48C23 62 5 61 6 52L8 52C8 58 21 59 18 48L9 5Q7 -8 15 -15C24 -8 23 6 12 16C1 26 1 40 14 41C26 42 30 26 19 24C11 22 9 31 16 35Z')+dot(10,52,4);
  var four=path('M9 0H14L3 12H9V8L13 5V12H16V14H13V16H15V18H7V16H9V14H0V12Z');
  var sharp=path('M-3 -11H-1.8V12H-3ZM2 -13H3.2V10H2ZM-5 -5L5 -8V-5L-5 -2ZM-5 4L5 1V4L-5 7Z');
  var natural=path('M-3.5 -12H-2V-4L3.5 -6V12H2V4L-3.5 6ZM-2 -1V3L2 1V-3Z');
  var flat='<path fill-rule="evenodd" d="M-3 -15H-1.5V-3C5 -10 10 -1 -3 6ZM-1.5 -1V3C4.5 -1 2.5 -6 -1.5 -1Z"/>';
  function keySignature(x,bar) {
    if(!bar.key)return '';
    var isFlat=bar.key<0, positions=isFlat?[20,5,25,10,30,15,35]:[0,15,-5,10,25,5,20];
    var s='<g class="key-signature" data-fifths="'+bar.key+'">';
    for(var i=0;i<Math.abs(bar.key);i++){
      var y=positions[i]+(bar.bass?10:0);
      s+=g(x+5+i*10,y>40?y-35:y,isFlat?flat:sharp,' scale(.9)');
    }
    return s+'</g>';
  }
  function brace(x,top,bottom,scale) {
    return '<g class="brace" transform="translate('+x+' '+top+') scale('+scale+' '+((bottom-top)/100)+')">'+
      path('M0 0C-18 16 4 37 -12 50C4 63 -18 84 0 100C-10 84 7 61 -8 50C7 39 -10 16 0 0Z')+'</g>';
  }
  function tupletMark(a) {
    var t=a.tuplet, shift=t.bracket?0:(t.up?5.6:-5.6);
    var left=a.x+shift, right=t.last.x+shift, x=(left+right)/2, y=t.y;
    var s='<g class="tuplet">';
    if(t.bracket) {
      var edge=y-4, hook=edge+(t.up?5:-5);
      s+=line(left-5,hook,left-5,edge,1)+line(left-5,edge,x-6,edge,1)+
        line(x+6,edge,right+5,edge,1)+line(right+5,edge,right+5,hook,1);
    }
    return s+'<text x="'+x+'" y="'+y+'" font-size="14" text-anchor="middle" font-style="italic" font-family="Georgia,serif" font-weight="bold">3</text></g>';
  }
  function clefIcon(kind) {
    return '<svg viewBox="-5 -17 42 78" fill="currentColor" stroke="none" aria-hidden="true" focusable="false">'+
      (kind==='bass'?bass:treble)+'</svg>';
  }
  function clefSymbol(x,isBass,part,interactive,name) {
    var body=isBass?bass:treble;
    if (!interactive) return g(x,0,body);
    var kind=isBass?'bass':'treble';
    return '<g transform="translate('+x+' 0)" class="clef-choice" data-part="'+part+'" data-clef="'+kind+
      '" role="button" aria-haspopup="dialog" aria-label="Change '+(part==='solo'?'':esc(name)+' ')+kind+
      ' clef" tabindex="0" style="cursor:pointer"><rect class="clef-hit" x="-5" y="-15" width="38" height="73" rx="6" fill="transparent"/>'+body+'</g>';
  }
  function rest(a) {
    var s;
    if (a.len>=8) s=path(a.len===16 ? 'M-6 10H6V15H-6Z':'M-6 15H6V20H-6Z');
    else if (a.len>=4) s=path('M-4 5L5 14L1 21L6 27Q-6 22 0 34Q-10 23 1 23L-5 17L0 11Z');
    else {
      s=dot(-2,14,2.7)+path('M-2 15Q3 17 6 12L1 29H-1L4 16Q1 18 -3 16Z');
      if (a.len===1) s+=dot(-4,21,2.7)+path('M-4 22Q0 24 4 19L-1 36H-3L2 23Q-1 25 -5 23Z');
    }
    return s+(a.dot ? dot(10,15,1.7):'');
  }
  function note(a) {
    var y=a.up?a.low:a.high, sign=a.up?1:-1, s='', whole=a.len===16;
    var min=0, max=0;
    a.tones.forEach(function(p){min=Math.min(min,p.dx);max=Math.max(max,p.dx);});
    var ledger=whole?10:8.5;
    for (var v=-10;v>=a.high;v-=10) s+=line(min-ledger,v,max+ledger,v,1.2);
    for (v=50;v<=a.low;v+=10) s+=line(min-ledger,v,max+ledger,v,1.2);
    if (!whole) {
      var tip=a.tip;
      s+=line(sign*5.6,y,sign*5.6,tip,1.45);
      if (a.len<=3 && !a.beams.length) {
        var flag=path('M-0.7 0C-1 10 12 8 8 22C16 9 3 8 0.7 0Z');
        s+=g(sign*5.6,tip,flag+(a.len===1?g(0,6,flag):''),' scale(1 '+sign+')');
      }
    }
    a.tones.forEach(function(p){
      if (p.acc) s+=g(p.ax,p.y,p.acc==='sharp'?sharp:p.acc==='flat'?flat:natural);
      if (a.dot) s+=dot(max+11,p.y%10===0 ? p.y-5:p.y,1.8);
      if (a.drum) s+=g(0,y,line(-5,-5,5,5,2.3)+line(-5,5,5,-5,2.3));
      else s+=g(p.dx,p.y,'<ellipse rx="'+(whole?7.6:6.5)+'" ry="4.65"/>'+
       (a.len>=8 ? '<ellipse rx="'+(whole?3.3:5.2)+'" ry="'+(whole?4:2.3)+'" fill="#fffcf3" transform="rotate('+(whole?-25:-10)+')"/>' : ''),
       whole?'':' rotate(-20)');
    });
    return a.tones.length>1?'<g class="chord">'+s+'</g>':s;
  }
  function tie(x,x2,y,up) {
    var w=x2-x, h=Math.min(12,Math.max(5,w*0.2))*(up?1:-1);
    return g(x,y+(up?6:-6),path('M0 0Q'+w/2+' '+h+' '+w+' 0Q'+w/2+' '+(h*1.4)+' 0 0Z'));
  }
  // Narrow crowded symbols around their centers. Moving a sharp or flag
  // together with its note keeps the start time and tap target in sync.
  function fitNeighbors(prev,a) {
    a.stretch=1;
    a.hit=21;
    if (!prev) return;
    var gap=Math.max(1,a.x-prev.x);
    var right=prev.right || (prev.dot?13:7);
    var left=a.left || 7;
    var factor=Math.max(0.46,gap/(right+left+2));
    a.stretch=Math.min(a.stretch,factor);
    prev.stretch=Math.min(prev.stretch,factor);
    a.hit=Math.min(a.hit,gap);
    prev.hit=Math.min(prev.hit,gap);
  }

  // The entire piece gets one ruler. Reserve the same clef and time
  // signature margin on every system. Never justify a short last line.
  function layout(parts,width,piano,key) {
    var ternary=parts.every(function(b){return b[0].div===3;});
    var rows=[], row, lead=64+key, margin=piano?19:4, inset=ternary?8:16;
    var fixed=margin+4+inset+16+lead;
    var capacity=Math.min(parts[0].length,Math.max(1,Math.floor((width-fixed)/(ternary?228:256))));
    var paper=Math.max(width,fixed+capacity*(ternary?228:16*17));
    var unit=(paper-fixed)/(capacity*16), barWidth=16*unit;
    parts[0].forEach(function(_,i) {
      // A clef change belongs in the left margin, never in the time axis.
      var change=i && parts.some(function(bars){return bars[i].bass!==bars[i-1].bass;});
      if (!row || row.bars.length===capacity || change) {
        row={paper:paper,bars:[],bounds:parts.map(function(){return {lo:-16,hi:59};})};
        rows.push(row);
      }
      var column=row.bars.length, first=column===0;
      var start=margin+lead+inset+column*barWidth;
      var m={i:i,first:first,clef:margin,music:start-inset,end:start+barWidth};
      row.bars.push(m);
      parts.forEach(function(bars,k) {
        var limits=row.bounds[k], b=bars[i];
        b.first=first;
        b.items.forEach(function(a) {
          // A half-slot inset centers the downbeat in its rounding window.
          // Sharps, rests and other parts never move a note off the ruler.
          a.x=start+(a.at+(ternary?2/3:0.5))*unit;
          if (!a.p && a.len===16) a.x=start+barWidth/2;
          // Reserve the same ink bounds with or without visible rests.
          fitNeighbors(limits.prev,a);
          limits.prev=a;
          if(a.tuplet){
            limits.lo=Math.min(limits.lo,a.tuplet.y-12);
            limits.hi=Math.max(limits.hi,a.tuplet.y+3);
          }
          if (!a.p) return;
          limits.lo=Math.min(limits.lo,a.high-19,a.up && a.len!==16 ? a.tip-4 : a.high);
          limits.hi=Math.max(limits.hi,a.low+19,!a.up && a.len!==16 ? a.tip+4 : a.low);
        });
      });
    });
    rows.forEach(function(r){
      var last=r.bars[r.bars.length-1];
      last.end+=16;
      r.width=last.end+4;
    });
    return rows;
  }

  function render(el,notes,bpm,onEdit,mode,options) {
    var drums=mode==='percussion';
    engrave(el,[score(notes,bpm,drums,null,clefChoice(options,'solo'),true,options)],bpm,onEdit,drums,options);
  }
  function duet(el,voice,guitar,bpm,onEdit,options) {
    multi(el,duetTracks(voice,guitar),bpm,onEdit,options);
  }
  function multi(el,tracks,bpm,onEdit,options) {
    if(tracks.length===1)return render(el,tracks[0].notes,bpm,onEdit,tracks[0].mode,soloOptions(tracks[0],options));
    engrave(el,aligned(tracks,bpm,options,true),bpm,onEdit,false,options,tracks);
  }
  // Labels are in screen coordinates so a dense bar can shrink without
  // turning the part names into tiny print. Keep full text in the ARIA label.
  function staffLabel(track,name,width) {
    var label=String(width<390 && track.shortName || name), cost=0, out='';
    for(var j=0;j<label.length;j++){
      var c=label.charAt(j);
      if(/[\uD800-\uDBFF]/.test(c) && /[\uDC00-\uDFFF]/.test(label.charAt(j+1)))c+=label.charAt(++j);
      cost+=/[a-z0-9 ]/.test(c)?8:12;
      if(cost>width-95){out+='…';break;}
      out+=c;
    }
    return '<text x="9" y="0" fill="#506659" font-family="sans-serif" font-size="11" font-weight="bold" letter-spacing="0.35" aria-label="'+esc(name)+'">'+esc(out)+'</text>';
  }
  function engrave(el,parts,bpm,onEdit,drums,options,tracks) {
    var onClef=!drums && options && options.onClef;
    var width=Math.max(255,el.clientWidth||320), multi=parts.length>1;
    var piano=grand(options,tracks), left=piano?19:4;
    var key=drums?0:Math.abs(fifths(options))*10;
    var rows=layout(parts,width,piano,key), staff='', top=0, tones='';
    var labeled=!piano && (multi || !!(options && (options.name || (!drums && instrument(options.instrument)))));
    var names=multi?tracks.map(trackName):[labeled?trackName(options,0):'Note'];
    var groups=parts.map(function(){return [];});
    rows.forEach(function(r,ri) {
      var w=r.width, scale=width/r.paper, upper;
      parts.forEach(function(bars,k) {
        var limits=r.bounds[k], hits=multi?tracks[k].mode==='percussion':drums;
        var y=top+(piano ? (k?3:ri?18:26) : multi ? (k?16:ri?25:27) : ri?9:26)-limits.lo*scale;
        function place(content) {return g(0,y,content,' scale('+scale+')');}
        var low=hits?10:0, high=hits?30:40;
        var base=line(left,low,left,high,1);
        for (var j=0;j<=40;j+=10) if (!hits || j===20) base+=line(left,j,w-4,j,0.85);
        if (labeled && (multi || !ri))
          staff+=g(0,y+limits.lo*scale-5,staffLabel(multi?tracks[k]:options,names[k],width));
        if (multi) {
          if (!k) upper=y+low*scale;
          else if (k===parts.length-1) {
            staff+=line(left*scale,upper,left*scale,y+high*scale,1.5*scale);
            if(piano)staff+=brace((left-3)*scale,upper,y+high*scale,scale);
          }
        }
        if (!ri && !k && !(options && options.hideTempo)) staff+=g(labeled?width-59:piano?left*scale+5:7,y+limits.lo*scale-9,'<ellipse rx="4" ry="2.8" transform="rotate(-18)"/>'+line(3.5,0,3.5,-11,1.2)+text(10,2,'= '+tempo(bpm),13));
        else if (ri && !k && multi) staff+=text(piano?left*scale:width-28,y+limits.lo*scale-5,r.bars[0].i+1,10);
        else if (ri && !k) base+=text(3,-7,r.bars[0].i+1,10);
        r.bars.forEach(function(m) {
          var b=bars[m.i], end=m.end;
          if (m.first) {
            base+=hits ? g(m.clef+6,0,path('M7 9H13V31H7ZM18 9H24V31H18Z')) :
              clefSymbol(m.clef+6,b.bass,multi?tracks[k].id:'solo',onClef,names[k]);
            base+=keySignature(m.clef+39,b);
          }
          if (!m.i) base+=g(m.clef+42+key,1,four+g(0,20,four));
          b.items.forEach(function(a,i) {
            var squeeze=a.stretch<1?' scale('+a.stretch+' 1)':'';
            if (a.tuplet)base+=tupletMark(a);
            // Keep every time slot for alignment. Only draw a rest when requested.
            if (!a.p) {
              if (api.showAllRests) base+='<g class="rest">'+g(a.x,0,rest(a),squeeze)+'</g>';
              return;
            }
            var p=a.p, next=b.items[i+1], id=a.id;
            var group=g(a.x,0,note(a),squeeze);
            var dir=a.up ? 1:-1;
            if (a.to) {
              var over=!next && !bars[m.i+1].first;
              a.tones.forEach(function(t){
                group+=tie(a.x+4,next ? next.x-4:over ? bars[m.i+1].items[0].x-4:end-1,t.y,a.up);
              });
            }
            if (a.from && !i && m.first)a.tones.forEach(function(t){
              group+=tie(m.music-3,a.x-4,t.y,a.up);
            });
            a.beams.forEach(function(kind,l) {
              if (kind==='end') return;
              var stem=a.x+dir*5.6*a.stretch;
              var to=kind==='backward hook' ? stem-8 : kind==='forward hook' ? stem+8 : next.x+dir*5.6*next.stretch;
              var dy=kind.indexOf('hook')>=0 ? 0 : next.tip-a.tip;
              base+=line(stem,a.tip+dir*(l*7+2),to,a.tip+dir*(l*7+2)+dy,4.2);
            });
            group+=g(a.x,a.high,'<rect x="'+(-a.hit/2)+'" y="-19" width="'+a.hit+'" height="'+(38+a.low-a.high)+'" fill="transparent" data-units="'+a.units+'"/>');
            if (!groups[k][id]) groups[k][id]={body:'',label:hits?'Hit':a.tones.map(function(t){
              return t.letter+(t.alter>0?' sharp ':t.alter<0?' flat ':'')+t.octave;
            }).join(', ')};
            groups[k][id].body+=place(group);
          });
          var from=piano && k ? (upper-y)/scale : low;
          if (piano && !k)return;
          if (m.i===bars.length-1) base+=line(end-5,from,end-5,high,1.1)+line(end-1.5,from,end-1.5,high,3);
          else base+=line(end,from,end,high,1.2);
        });
        staff+=place(base);
        top=y+(limits.hi+6)*scale;
      });
    });
    groups.forEach(function(list,k) {
      var prefix=multi?tracks[k].id:'tone';
      var domId=esc(options && options.prefix || '')+prefix;
      list.forEach(function(group,i) {
        tones+='<g id="'+domId+i+'" class="tone" data-note="'+i+'" data-part="'+prefix+'" aria-label="'+esc(names[k])+' '+(i+1)+', '+group.label+'"'+
          (onEdit?' role="button" tabindex="0" style="cursor:pointer"':'')+'>'+group.body+'</g>';
      });
    });
    el.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" class="engraved" width="100%" height="'+Math.ceil(top)+
      '" viewBox="0 0 '+width+' '+Math.ceil(top)+'" style="display:block;width:100%;height:auto;stroke:none;stroke-linecap:butt;margin:0;background:#fffcf3;color:#222b27;fill:currentColor">'+
      '<style>.engraved .tone.playing{color:#ba3d24;fill:#ba3d24}'+
      '@media (hover:hover){.clef-choice:hover .clef-hit{fill:#ba3d241a}}</style>'+staff+tones+'</svg>';
    function activate(e) {
      var t=e.target;
      while (t && t!==el) {
        var id=t.getAttribute('data-note');
        if (id!==null && onEdit) {
          e.preventDefault();
          if (multi) onEdit(t.getAttribute('data-part'),+id);
          else onEdit(+id);
          return;
        }
        if (onClef && t.getAttribute('data-clef')) {
          e.preventDefault();
          onClef(t.getAttribute('data-part'),t.getAttribute('data-clef'));
          return;
        }
        t=t.parentNode;
      }
    }
    el.onclick=onEdit || onClef ? activate:null;
    el.onkeydown=onEdit || onClef ? function(e){if(e.key==='Enter'||e.key===' ') activate(e);} : null;
  }
  var api={showAllRests:false,render:render,xml:xml,duet:duet,duetXml:duetXml,multi:multi,multiXml:multiXml,clefIcon:clefIcon};
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.Score=api;
}(this));
