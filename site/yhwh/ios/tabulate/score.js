// One quantized score drives both the page and MusicXML. Pitches are concert pitch.
(function (root) {
  'use strict';
  var white = [0,0,1,1,2,3,3,4,4,5,5,6], black = [0,1,0,1,0,0,1,0,1,0,1,0];
  var lengths = [16,12,8,6,4,3,2,1];
  var types = {1:'16th',2:'eighth',3:'eighth',4:'quarter',6:'quarter',8:'half',12:'half',16:'whole'};
  var spacing = {1:19,2:24,3:29,4:33,6:39,8:47,12:52,16:60};
  function esc(s) {
    return String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;')
      .replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function tempo(bpm) { return Math.max(1, Math.min(999, Math.round(+bpm) || 120)); }
  function pitch(m) {
    var pc=m%12, octave=Math.floor(m/12)-1;
    return {letter:'CDEFGAB'[white[pc]], octave:octave, sharp:black[pc], step:7*octave+white[pc]};
  }
  function clefChoice(options,part) {
    var setting=options && options.clefs && options.clefs[part];
    return setting==='treble' || setting==='bass' ? setting : 'auto';
  }
  function score(notes,bpm,drums,anchor,choice) {
    var bars=[], now=0, base=anchor==null ? (notes.length ? notes[0].start : 0) : anchor, rate=tempo(bpm)/15;
    function tick(t) { return Math.round((t-base)*rate); }
    function write(end,id,p) {
      var start=now;
      while (now<end) {
        var beat=now%16, len;
        if (!beat) bars.push({items:[], width:20});
        for (var k=0;k<lengths.length;k++) {
          len=lengths[k];
          if (len>end-now || beat+len>16) continue;
          // A dotted value must fit inside its parent beat. Never chain
          // dotted rests across the stronger beats of a longer silence.
          if (len===3 || len===6 || len===12) {
            if (!p && end-now!==len) continue;
            var unit=len/3;
            if (beat%(4*unit)===0 || beat%(4*unit)===unit) break;
          } else if (beat%len===0) break;
        }
        var bar=bars[bars.length-1];
        bar.items.push({id:id,p:p,beat:beat,len:len,dot:len===3||len===6||len===12,
          from:p && now>start,to:p && now+len<end, beams:[]});
        now+=len;
      }
    }
    var starts=[], last=-1;
    notes.forEach(function(n) { last=Math.max(last+1,tick(n.start)); starts.push(last); });
    notes.forEach(function(n,i) {
      write(starts[i],-1,null);
      var end=Math.max(starts[i]+1,tick(n.start+n.duration));
      // A hit has an onset, not a sustained pitch. End its notated value
      // on the next subdivision, at most one beat away, without tying hits.
      if (drums) end=now+(now%2 ? 1 : now%4 ? 2 : 4);
      if (i+1<notes.length) end=Math.min(end,starts[i+1]);
      if (drums && end-now===3) end=now+2;
      write(end,i,pitch(drums?60:n.midi));
    });
    write(now ? Math.ceil(now/16)*16 : 16,-1,null);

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
          if (a.p) {
            var lines=Math.max(0,Math.floor((Math.abs(a.p.step-center)-4)/2));
            cost+=lines*a.len/4;
          }
        });
        return cost;
      });
      bar.items.forEach(function(a) {
        if (a.p && !a.from && !drums) {
          var step=a.p.step;
          if ((seen[step]||0)!==a.p.sharp) a.acc=a.p.sharp?'sharp':'natural';
          seen[step]=a.p.sharp;
        }
        a.pad=a.acc ? 12 : 0;
        a.width=spacing[a.len]+a.pad;
        bar.width+=a.width;
      });
      bar.width=Math.max(114,bar.width);
    });
    var c=costs[0]<=costs[1] ? 0 : 1;
    for (var i=bars.length-1;i>=0;--i) {
      var b=bars[i];
      b.bass=!drums && (choice==='bass' || (choice!=='treble' && c===1));
      c=b.prev[c];
      b.items.forEach(function(a) {
        if (a.p) { a.y=drums ? 20 : 40-5*(a.p.step-(b.bass ? 18 : 30)); a.up=drums || a.y>20; a.drum=drums; }
      });
      beam(b.items);
      b.items.forEach(function(a,j) {
        if (a.p && a.up && a.len<=3 && !a.beams.length && j<b.items.length-1) {
          a.width+=6;
          b.width+=6;
        }
      });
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
  function aligned(tracks,bpm,options) {
    if(!tracks.length)throw new RangeError('Choose at least one part.');
    var anchor=Infinity, count=0, used=Object.create(null);
    tracks.forEach(function(track){
      if(typeof track.id!=='string' || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(track.id) || used[track.id])
        throw new Error('Each part needs a unique identifier.');
      used[track.id]=true;
      if(track.notes.length)anchor=Math.min(anchor,track.notes[0].start);
    });
    var parts=tracks.map(function(track){
      var drums=track.mode==='percussion', clef=clefChoice(options,track.id);
      var bars=score(track.notes,bpm,drums,anchor,clef);
      if(!drums && !track.notes.length && clef==='auto' && /^(bass|cello|guitar)$/.test(track.instrument))bars[0].bass=true;
      count=Math.max(count,bars.length);
      return bars;
    });
    parts.forEach(function(bars) {
      while (bars.length<count) bars.push({bass:bars[bars.length-1].bass,width:114,
        items:[{beat:0,len:16,p:null,id:-1,beams:[],width:spacing[16],pad:0}]});
    });
    return parts;
  }

  function beam(items) {
    var run=[];
    function flush() {
      if (run.length>1) {
        var sum=0, ys=run.map(function(a){sum+=a.y;return a.y;});
        var up=run[0].drum || sum>20*run.length;
        var edge=(up ? Math.min.apply(null,ys)-32 : Math.max.apply(null,ys)+32);
        var slope=Math.max(-6, Math.min(6,ys[ys.length-1]-ys[0]));
        run.forEach(function(a,i) {
          a.up=up;
          a.tip=edge+slope*(i/(run.length-1)-0.5);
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
    return xmlStart(title)+part+'</part-list>'+xmlPart(score(notes,bpm,drums,null,clefChoice(options,'solo')),1,tempo(bpm),drums,tabs)+'</score-partwise>\n';
  }
  function duetXml(voice,guitar,bpm,title,options) {
    return multiXml(duetTracks(voice,guitar),bpm,title,options);
  }
  function multiXml(tracks,bpm,title,options) {
    if(tracks.length===1)return xml(tracks[0].notes,bpm,title,tracks[0].mode==='percussion'?'percussion':'sheet',soloOptions(tracks[0],options));
    var parts=aligned(tracks,bpm,options);
    return xmlStart(title)+tracks.map(xmlInstrument).join('')+'</part-list>'+
      parts.map(function(bars,k){return xmlPart(bars,k+1,tempo(bpm),tracks[k].mode==='percussion');}).join('')+'</score-partwise>\n';
  }
  function xmlPart(bars,id,speed,drums,tabs) {
    var s='<part id="P'+id+'">\n';
    bars.forEach(function(bar,i) {
      s+='<measure number="'+(i+1)+'">\n';
      if (!i || (!tabs && bar.bass!==bars[i-1].bass)) {
        s+='<attributes>';
        if (!i) s+='<divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>';
        if (drums) s+='<clef><sign>percussion</sign><line>1</line></clef><staff-details><staff-lines>1</staff-lines></staff-details></attributes>\n';
        else if (tabs) {
          s+='<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines>';
          ['E2','A2','D3','G3','B3','E4'].forEach(function(t,k){
            s+='<staff-tuning line="'+(k+1)+'"><tuning-step>'+t[0]+'</tuning-step><tuning-octave>'+t[1]+'</tuning-octave></staff-tuning>';
          });
          s+='</staff-details></attributes>\n';
        }
        else s+='<clef>'+(bar.bass ? '<sign>F</sign><line>4</line>' : '<sign>G</sign><line>2</line>')+'</clef></attributes>\n';
      }
      if (!i && id===1) s+='<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>'+speed+
        '</per-minute></metronome></direction-type><sound tempo="'+speed+'"/></direction>\n';
      bar.items.forEach(function(a) {
        var p=a.p;
        s+='<note>';
        if (p && drums) s+='<unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched>';
        else if (p) s+='<pitch><step>'+p.letter+'</step>'+(p.sharp ? '<alter>1</alter>':'')+'<octave>'+p.octave+'</octave></pitch>';
        else s+=a.len===16 ? '<rest measure="yes"/>' : '<rest/>';
        s+='<duration>'+a.len+'</duration>';
        if (a.from) s+='<tie type="stop"/>';
        if (a.to) s+='<tie type="start"/>';
        if (p && drums) s+='<instrument id="P'+id+'-I1"/>';
        s+='<type>'+types[a.len]+'</type>';
        if (a.dot) s+='<dot/>';
        if (a.acc) s+='<accidental>'+a.acc+'</accidental>';
        if (p && a.len!==16) s+='<stem>'+(a.up?'up':'down')+'</stem>';
        if (p && drums) s+='<notehead>x</notehead>';
        a.beams.forEach(function(v,j){s+='<beam number="'+(j+1)+'">'+v+'</beam>';});
        if (a.from || a.to || (tabs && p)) {
          s+='<notations>'+(a.from?'<tied type="stop"/>':'')+(a.to?'<tied type="start"/>':'');
          if (tabs && p) {
            var position=tabs[a.id];
            s+='<technical><string>'+(position.s+1)+'</string><fret>'+position.f+'</fret></technical>';
          }
          s+='</notations>';
        }
        s+='</note>\n';
      });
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
  // A barline ends a trailing silence. Before the next note count whole
  // skipped beats, but spell out subdivisions and completely silent bars.
  function silence(a,m,trailing) {
    var ticks='', wholeBeats=a.beat%4===0 && a.len%4===0;
    var optional=a.len!==16 && (trailing || wholeBeats);
    if (optional && !trailing) {
      for (var beat=a.beat;beat<a.beat+a.len;beat+=4) {
        var x=m.beatX[beat];
        ticks+=line(x,14,x,26,1.5);
      }
      ticks='<g class="silent-beats" opacity="0.55">'+ticks+'</g>';
    }
    return ticks+'<g class="rest'+(optional?' optional-rest':'')+'">'+g(a.x,0,rest(a))+'</g>';
  }
  function note(a) {
    var y=a.y, sign=a.up?1:-1, s='', whole=a.len===16;
    for (var v=-10;v>=y;v-=10) s+=line(-10,v,10,v,1.2);
    for (v=50;v<=y;v+=10) s+=line(-10,v,10,v,1.2);
    if (a.acc) s+=g(-13,y,a.acc==='sharp'?sharp:natural);
    if (a.dot) s+=dot(11,y%10===0 ? y-5:y,1.8);
    if (!whole) {
      var tip=a.beams.length ? a.tip : y-sign*33;
      s+=line(sign*5.6,y,sign*5.6,tip,1.45);
      if (a.len<=3 && !a.beams.length) {
        var flag=path('M-0.7 0C-1 10 12 8 8 22C16 9 3 8 0.7 0Z');
        s+=g(sign*5.6,tip,flag+(a.len===1?g(0,6,flag):''),' scale(1 '+sign+')');
      }
    }
    if (a.drum) s+=g(0,y,line(-5,-5,5,5,2.3)+line(-5,5,5,-5,2.3));
    else s+=g(0,y,'<ellipse rx="'+(whole?7.6:6.5)+'" ry="4.65"/>'+
       (a.len>=8 ? '<ellipse rx="'+(whole?3.3:5.2)+'" ry="'+(whole?4:2.3)+'" fill="#fffcf3" transform="rotate('+(whole?-25:-10)+')"/>' : ''),
       whole?'':' rotate(-20)');
    return s;
  }
  function tie(x,x2,y,up) {
    var w=x2-x, h=Math.min(12,Math.max(5,w*0.2))*(up?1:-1);
    return g(x,y+(up?6:-6),path('M0 0Q'+w/2+' '+h+' '+w+' 0Q'+w/2+' '+(h*1.4)+' 0 0Z'));
  }
  // Build one spacing column per distinct onset across parts. Each column
  // reserves room for the widest accidental and flag at that point in time.
  function measure(parts,i) {
    var ticks=[], slots=[], change=false;
    parts.forEach(function(bars) {
      var b=bars[i];
      b.change=i>0 && b.bass!==bars[i-1].bass;
      change=change || b.change;
      b.items.forEach(function(a) {
        var c=slots[a.beat];
        if (!c) { c=slots[a.beat]={items:[],pad:0,extra:0}; ticks.push(a.beat); }
        c.items.push(a);
        c.pad=Math.max(c.pad,a.pad);
        c.extra=Math.max(c.extra,a.width-spacing[a.len]-a.pad);
      });
    });
    ticks.sort(function(a,b){return a-b;});
    var content=0;
    var columns=ticks.map(function(t,k) {
      var c=slots[t], duration=(ticks[k+1]||16)-t;
      c.width=(spacing[duration]||Math.round(16+11*Math.sqrt(duration)))+c.pad+c.extra;
      content+=c.width;
      return c;
    });
    return {i:i,change:change,columns:columns,content:content,width:Math.max(114,20+content)};
  }

  function layout(parts,width) {
    var rows=[], row;
    parts[0].forEach(function(_,i) {
      var m=measure(parts,i), needed=m.width+(m.change ? 38:0);
      if (!row || row.used+needed>width-8) {
        row={used:0,bars:[],bounds:parts.map(function(){return {lo:-16,hi:59};})};
        rows.push(row);
        m.first=true;
      }
      m.lead=m.first ? (i ? 41:64) : m.change ? 38:0;
      row.used+=m.width+m.lead;
      row.bars.push(m);
      parts.forEach(function(bars,k) {
        var limits=row.bounds[k];
        bars[i].lead=m.lead;
        bars[i].items.forEach(function(a) {
          if (!a.p) return;
          limits.lo=Math.min(limits.lo,a.y-19,a.up ? (a.tip||a.y-33)-4 : a.y);
          limits.hi=Math.max(limits.hi,a.y+19,!a.up ? (a.tip||a.y+33)+4 : a.y);
        });
      });
    });
    rows.forEach(function(r) {
      var x=4;
      r.width=Math.max(width,r.used+8);
      var surplus=(r.width-8-r.used)/r.bars.length;
      r.bars.forEach(function(m) {
        m.left=x;
        x+=m.lead;
        m.end=x+m.width+surplus;
        var stretch=(m.end-x-20)/m.content, cursor=x+10, prev=0;
        m.beatX=[];
        m.columns.forEach(function(c) {
          var t=c.items[0].beat, at=cursor+c.pad+2;
          // Another part can subdivide a long rest. Use its actual column
          // positions and interpolate only between adjacent onsets.
          for (var j=prev+1;j<t;j++) {
            if (j%4===0) m.beatX[j]=m.beatX[prev]+(at-m.beatX[prev])*(j-prev)/(t-prev);
          }
          m.beatX[t]=at;
          prev=t;
          c.items.forEach(function(a) {
            a.x=a.p || a.len!==16 ? at : (x+m.end)/2;
          });
          cursor+=c.width*stretch;
        });
        x=m.end;
      });
    });
    return rows;
  }

  function render(el,notes,bpm,onEdit,mode,options) {
    var drums=mode==='percussion';
    engrave(el,[score(notes,bpm,drums,null,clefChoice(options,'solo'))],bpm,onEdit,drums,options);
  }
  function duet(el,voice,guitar,bpm,onEdit,options) {
    multi(el,duetTracks(voice,guitar),bpm,onEdit,options);
  }
  function multi(el,tracks,bpm,onEdit,options) {
    if(tracks.length===1)return render(el,tracks[0].notes,bpm,onEdit,tracks[0].mode,soloOptions(tracks[0],options));
    engrave(el,aligned(tracks,bpm,options),bpm,onEdit,false,options,tracks);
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
    var rows=layout(parts,width), staff='', top=0, tones='';
    var labeled=multi || !!(options && (options.name || (!drums && instrument(options.instrument))));
    var names=multi?tracks.map(trackName):[labeled?trackName(options,0):'Note'];
    var groups=parts.map(function(){return [];});
    rows.forEach(function(r,ri) {
      var w=r.width, scale=width/w, upper;
      parts.forEach(function(bars,k) {
        var limits=r.bounds[k], hits=multi?tracks[k].mode==='percussion':drums;
        var y=top+(multi ? (k?16:ri?25:27) : ri?9:26)-limits.lo*scale;
        function place(content) {return g(0,y,content,' scale('+scale+')');}
        var low=hits?10:0, high=hits?30:40;
        var base=line(4,low,4,high,1);
        for (var j=0;j<=40;j+=10) if (!hits || j===20) base+=line(4,j,w-4,j,0.85);
        if (multi || (labeled && !ri))
          staff+=g(0,y+limits.lo*scale-5,staffLabel(multi?tracks[k]:options,names[k],width));
        if (multi) {
          if (!k) upper=y+low*scale;
          else if (k===parts.length-1) staff+=line(4*scale,upper,4*scale,y+high*scale,1.5);
        }
        if (!ri && !k) staff+=g(labeled?width-59:7,y+limits.lo*scale-9,'<ellipse rx="4" ry="2.8" transform="rotate(-18)"/>'+line(3.5,0,3.5,-11,1.2)+text(10,2,'= '+tempo(bpm),13));
        else if (ri && !k && multi) staff+=text(width-28,y+limits.lo*scale-5,r.bars[0].i+1,10);
        else if (ri && !k) base+=text(3,-7,r.bars[0].i+1,10);
        r.bars.forEach(function(m) {
          var b=bars[m.i], x=m.left, end=m.end;
          if (m.first || b.change) {
            base+=hits ? g(x+6,0,path('M7 9H13V31H7ZM18 9H24V31H18Z')) :
              clefSymbol(x+6,b.bass,multi?tracks[k].id:'solo',onClef,names[k]);
          }
          if (!m.i) base+=g(x+42,1,four+g(0,20,four));
          x+=m.lead;
          var last=b.items.length-1;
          while (last>=0 && !b.items[last].p) last--;
          b.items.forEach(function(a,i) {
            if (!a.p) { base+=silence(a,m,i>last); return; }
            var p=a.p, next=b.items[i+1], id=a.id;
            var group=g(a.x,0,note(a));
            var dir=a.up ? 1:-1;
            if (a.to) {
              var over=!next && !bars[m.i+1].lead;
              group+=tie(a.x+4,next ? next.x-4:over ? end+8:end-1,a.y,a.up);
            }
            if (a.from && !i && m.lead) group+=tie(x-3,a.x-4,a.y,a.up);
            a.beams.forEach(function(kind,l) {
              if (kind==='end') return;
              var dx=kind==='backward hook' ? -8 : kind==='forward hook' ? 8 : next.x-a.x;
              var dy=kind.indexOf('hook')>=0 ? 0 : next.tip-a.tip;
              base+=line(a.x+dir*5.6,a.tip+dir*(l*7+2),a.x+dir*5.6+dx,a.tip+dir*(l*7+2)+dy,4.2);
            });
            group+=g(a.x,a.y,'<rect x="-10" y="-19" width="21" height="38" fill="transparent" data-units="'+a.len+'"/>');
            if (!groups[k][id]) groups[k][id]={body:'',label:hits?'Hit':p.letter+(p.sharp?' sharp ':'')+p.octave};
            groups[k][id].body+=place(group);
          });
          if (m.i===bars.length-1) base+=line(end-5,low,end-5,high,1.1)+line(end-1.5,low,end-1.5,high,3);
          else base+=line(end,low,end,high,1.2);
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
      '.engraved .optional-rest,.show-all-rests .engraved .silent-beats{display:none}'+
      '.show-all-rests .engraved .optional-rest{display:inline}'+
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
  var api={render:render,xml:xml,duet:duet,duetXml:duetXml,multi:multi,multiXml:multiXml,clefIcon:clefIcon};
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.Score=api;
}(this));
