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
      write(end,i,pitch(n.midi));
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

  // Both parts share the first attack and the last bar, including rests.
  function duetParts(voice,guitar,bpm,options) {
    var anchor=Math.min(voice.length?voice[0].start:Infinity,guitar.length?guitar[0].start:Infinity);
    var guitarClef=clefChoice(options,'guitar');
    var parts=[score(voice,bpm,false,anchor,clefChoice(options,'voice')),score(guitar,bpm,false,anchor,guitarClef)];
    var count=Math.max(parts[0].length,parts[1].length);
    if (!guitar.length && guitarClef==='auto') parts[1][0].bass=true;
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
  function xml(notes,bpm,title,mode,options) {
    var drums=mode==='percussion';
    var tabs=mode==='guitar'?notes:null;
    return xmlStart(title)+'<score-part id="P1"><part-name>'+(drums?'Percussion':tabs?'Guitar':'Melody')+'</part-name>'+
      (drums?'<score-instrument id="P1-I1"><instrument-name>Closed Hi-Hat</instrument-name></score-instrument>'+
      '<midi-instrument id="P1-I1"><midi-channel>10</midi-channel><midi-unpitched>43</midi-unpitched></midi-instrument>':'')+
      '</score-part></part-list>'+xmlPart(score(notes,bpm,drums,null,clefChoice(options,'solo')),1,tempo(bpm),drums,tabs)+'</score-partwise>\n';
  }
  function duetXml(voice,guitar,bpm,title,options) {
    var parts=duetParts(voice,guitar,bpm,options);
    function instrument(id,name,program) {
      return '<score-part id="P'+id+'"><part-name>'+name+'</part-name>'+
        '<score-instrument id="P'+id+'-I1"><instrument-name>'+name+'</instrument-name></score-instrument>'+
        '<midi-instrument id="P'+id+'-I1"><midi-channel>'+id+'</midi-channel><midi-program>'+program+
        '</midi-program></midi-instrument></score-part>';
    }
    return xmlStart(title)+instrument(1,'Voice',54)+instrument(2,'Guitar',25)+'</part-list>'+
      xmlPart(parts[0],1,tempo(bpm),false)+xmlPart(parts[1],2,tempo(bpm),false)+'</score-partwise>\n';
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
        if (p && drums) s+='<instrument id="P1-I1"/>';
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
  function clefSymbol(x,isBass,part,interactive) {
    var body=isBass?bass:treble;
    if (!interactive) return g(x,0,body);
    var kind=isBass?'bass':'treble';
    return '<g transform="translate('+x+' 0)" class="clef-choice" data-part="'+part+'" data-clef="'+kind+
      '" role="button" aria-haspopup="dialog" aria-label="Change '+(part==='solo'?'':part+' ')+kind+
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
  // Build one spacing column per distinct onset in either part. Each column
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
        var stretch=(m.end-x-20)/m.content, cursor=x+10;
        m.columns.forEach(function(c) {
          c.items.forEach(function(a) {
            a.x=a.p || a.len!==16 ? cursor+c.pad+2 : (x+m.end)/2;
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
    engrave(el,duetParts(voice,guitar,bpm,options),bpm,onEdit,false,options);
  }
  function engrave(el,parts,bpm,onEdit,drums,options) {
    var onClef=!drums && options && options.onClef;
    var width=Math.max(255,el.clientWidth||320), multi=parts.length>1;
    var rows=layout(parts,width), staff='', top=0, tones='';
    var names=multi?['Voice','Guitar']:['Note'];
    var groups=parts.map(function(){return [];});
    rows.forEach(function(r,ri) {
      var w=r.width, scale=width/w, upper;
      parts.forEach(function(bars,k) {
        var limits=r.bounds[k];
        var y=top+(multi ? (k?15:ri?30:25) : ri?9:26)-limits.lo*scale;
        function place(content) {return g(0,y,content,' scale('+scale+')');}
        var low=drums?10:0, high=drums?30:40;
        var base=line(4,low,4,high,1);
        for (var j=0;j<=40;j+=10) if (!drums || j===20) base+=line(4,j,w-4,j,0.85);
        if (multi) {
          base+='<text x="9" y="'+(limits.lo-6)+'" fill="#59685f" font-family="sans-serif" font-size="11" font-weight="bold" letter-spacing="0.8">'+names[k]+'</text>';
          if (!k) upper=y;
          else staff+=line(4*scale,upper,4*scale,y+40*scale,1.5);
        }
        if (!ri && !k) base+=g(multi?w-60:7,limits.lo-10,'<ellipse rx="4" ry="2.8" transform="rotate(-18)"/>'+line(3.5,0,3.5,-11,1.2)+text(10,2,'= '+tempo(bpm),13));
        else if (ri && !k) base+=text(multi?w-22:3,multi?limits.lo-6:-7,r.bars[0].i+1,10);
        r.bars.forEach(function(m) {
          var b=bars[m.i], x=m.left, end=m.end;
          if (m.first || b.change) {
            base+=drums ? g(x+6,0,path('M7 9H13V31H7ZM18 9H24V31H18Z')) :
              clefSymbol(x+6,b.bass,multi?names[k].toLowerCase():'solo',onClef);
          }
          if (!m.i) base+=g(x+42,1,four+g(0,20,four));
          x+=m.lead;
          b.items.forEach(function(a,i) {
            if (!a.p) { base+=g(a.x,0,rest(a)); return; }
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
            if (!groups[k][id]) groups[k][id]={body:'',label:drums?'Hit':p.letter+(p.sharp?' sharp ':'')+p.octave};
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
      var prefix=multi?names[k].toLowerCase():'tone';
      list.forEach(function(group,i) {
        tones+='<g id="'+prefix+i+'" class="tone" data-note="'+i+'" data-part="'+prefix+'" aria-label="'+names[k]+' '+(i+1)+', '+group.label+'"'+
          (onEdit?' role="button" tabindex="0" style="cursor:pointer"':'')+'>'+group.body+'</g>';
      });
    });
    el.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" class="engraved" width="100%" height="'+Math.ceil(top)+
      '" viewBox="0 0 '+width+' '+Math.ceil(top)+'" style="display:block;width:100%;height:auto;stroke:none;stroke-linecap:butt;margin:0;background:#fffcf3;color:#222b27;fill:currentColor">'+
      '<style>.engraved .tone.playing,.engraved .tone:focus{color:#ba3d24;fill:#ba3d24}'+
      '@media screen{.clef-choice:focus .clef-hit,.clef-choice:hover .clef-hit{fill:#ba3d241a;stroke:#ba3d24;stroke-width:1}}</style>'+staff+tones+'</svg>';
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
  var api={render:render,xml:xml,duet:duet,duetXml:duetXml,clefIcon:clefIcon};
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.Score=api;
}(this));
