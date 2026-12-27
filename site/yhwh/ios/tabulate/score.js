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
  function score(notes,bpm,drums) {
    var bars=[], now=0, base=notes.length ? notes[0].start : 0, rate=tempo(bpm)/15;
    function tick(t) { return Math.round((t-base)*rate); }
    function write(end,id,p) {
      var start=now;
      while (now<end) {
        var beat=now%16, len;
        if (!beat) bars.push({items:[], width:20});
        for (var k=0;k<lengths.length;k++) {
          len=lengths[k];
          if (len<=end-now && beat+len<=16 && beat%(len>=8 ? 8 : len>=4 ? 4 : len>=2 ? 2 : 1)===0) break;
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

    // Prefer a stable clef across bars, changing only when it saves ledger lines.
    var costs=[0,0], change=24;
    bars.forEach(function(bar) {
      var previous=costs, seen={};
      bar.prev=[];
      costs=[34,22].map(function(center,c) {
        var from=previous[c]<=previous[1-c]+change ? c : 1-c;
        bar.prev[c]=from;
        var cost=previous[from]+(from===c ? 0 : change);
        bar.items.forEach(function(a) {
          if (a.p) cost+=Math.pow(Math.max(0,Math.abs(a.p.step-center)-5),2);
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
      var b=bars[i]; b.bass=!drums && c===1; c=b.prev[c];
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

  function xml(notes,bpm,title,mode) {
    var drums=mode==='percussion';
    var bars=score(notes,bpm,drums), speed=tempo(bpm);
    var s='<?xml version="1.0" encoding="UTF-8"?>\n'+
      '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n'+
      '<score-partwise version="4.0"><work><work-title>'+esc(title||'Tabulate')+'</work-title></work>'+
      '<part-list><score-part id="P1"><part-name>'+(drums?'Percussion':'Melody')+'</part-name>'+
      (drums?'<score-instrument id="P1-I1"><instrument-name>Closed Hi-Hat</instrument-name></score-instrument>'+
      '<midi-instrument id="P1-I1"><midi-channel>10</midi-channel><midi-unpitched>43</midi-unpitched></midi-instrument>':'')+
      '</score-part></part-list><part id="P1">\n';
    bars.forEach(function(bar,i) {
      s+='<measure number="'+(i+1)+'">\n';
      if (!i || bar.bass!==bars[i-1].bass) {
        s+='<attributes>';
        if (!i) s+='<divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>';
        if (drums) s+='<clef><sign>percussion</sign><line>1</line></clef><staff-details><staff-lines>1</staff-lines></staff-details></attributes>\n';
        else s+='<clef>'+(bar.bass ? '<sign>F</sign><line>4</line>' : '<sign>G</sign><line>2</line>')+'</clef></attributes>\n';
      }
      if (!i) s+='<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>'+speed+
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
        if (a.from || a.to) s+='<notations>'+(a.from?'<tied type="stop"/>':'')+(a.to?'<tied type="start"/>':'')+'</notations>';
        s+='</note>\n';
      });
      if (i===bars.length-1) s+='<barline location="right"><bar-style>light-heavy</bar-style></barline>';
      s+='</measure>\n';
    });
    return s+'</part></score-partwise>\n';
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
  function render(el,notes,bpm,onEdit,mode) {
    var drums=mode==='percussion';
    var bars=score(notes,bpm,drums), width=Math.max(255,el.clientWidth||320);
    var rows=[], row, parts=[], staff='', top=0, labels=[];
    bars.forEach(function(b,i) {
      b.i=i; b.change=i>0 && b.bass!==bars[i-1].bass;
      var lead=!i ? 64 : 41;
      var needed=b.width+(b.change ? 38:0);
      if (!row || row.used+needed>width-8) {
        row={used:lead,bars:[],lo:-16,hi:59};
        rows.push(row);
        b.first=true;
      }
      b.lead=b.first?lead:b.change?38:0;
      row.used+=b.width+(b.first?0:b.lead);
      row.bars.push(b);
      b.items.forEach(function(a) {
        if (!a.p) return;
        row.lo=Math.min(row.lo,a.y-14,a.up ? (a.tip||a.y-33)-4 : a.y);
        row.hi=Math.max(row.hi,a.y+14,!a.up ? (a.tip||a.y+33)+4 : a.y);
      });
    });
    rows.forEach(function(r,ri) {
      var w=Math.max(width,r.used+8), scale=width/w, x=4;
      var y=top+(ri ? 9:26)-r.lo*scale;
      function place(content) {return g(0,y,content,' scale('+scale+')');}
      var low=drums?10:0, high=drums?30:40;
      var base=line(x,low,x,high,1);
      for (var j=0;j<=40;j+=10) if (!drums || j===20) base+=line(x,j,w-4,j,0.85);
      if (!ri) base+=g(7,r.lo-10,'<ellipse rx="4" ry="2.8" transform="rotate(-18)"/>'+line(3.5,0,3.5,-11,1.2)+text(10,2,'= '+tempo(bpm),13));
      else base+=text(3,-7,r.bars[0].i+1,10);
      var surplus=(w-8-r.used)/r.bars.length;
      r.bars.forEach(function(b) {
        if (b.lead) base+=g(x+6,0,drums?path('M7 9H13V31H7ZM18 9H24V31H18Z'):b.bass?bass:treble);
        if (!b.i) base+=g(x+42,1,four+g(0,20,four));
        x+=b.lead;
        var end=x+b.width+surplus;
        var content=b.items.reduce(function(t,a){return t+a.width;},0);
        var stretch=(end-x-20)/content, cursor=x+10;
        b.items.forEach(function(a) {
          a.x=a.p || a.len!==16 ? cursor+a.pad+2 : (x+end)/2;
          cursor+=a.width*stretch;
        });
        b.items.forEach(function(a,i) {
          if (!a.p) { base+=g(a.x,0,rest(a)); return; }
          var p=a.p, next=b.items[i+1], id=a.id;
          var group=g(a.x,0,note(a));
          var dir=a.up ? 1:-1;
          if (a.to) {
            var over=!next && !bars[b.i+1].first && !bars[b.i+1].change;
            group+=tie(a.x+4,next ? next.x-4:over ? end+8:end-1,a.y,a.up);
          }
          if (a.from && !i && b.lead) group+=tie(x-3,a.x-4,a.y,a.up);
          a.beams.forEach(function(kind,l) {
            if (kind==='end') return;
            var dx=kind==='backward hook' ? -8 : kind==='forward hook' ? 8 : next.x-a.x;
            var dy=kind.indexOf('hook')>=0 ? 0 : next.tip-a.tip;
            base+=line(a.x+dir*5.6,a.tip+dir*(l*7+2),a.x+dir*5.6+dx,a.tip+dir*(l*7+2)+dy,4.2);
          });
          group+=g(a.x,a.y,'<rect x="-10" y="-19" width="21" height="38" fill="transparent"/>');
          parts[id]=(parts[id]||'')+place(group);
          labels[id]=drums?'Hit':p.letter+(p.sharp?' sharp ':'')+p.octave;
        });
        x=end;
        if (b.i===bars.length-1) base+=line(x-5,low,x-5,high,1.1)+line(x-1.5,low,x-1.5,high,3);
        else base+=line(x,low,x,high,1.2);
      });
      staff+=place(base);
      top=y+(r.hi+6)*scale;
    });
    var tones=parts.map(function(body,i) {
      return '<g id="tone'+i+'" class="tone" data-note="'+i+'" aria-label="Note '+(i+1)+', '+labels[i]+'"'+
        (onEdit?' role="button" tabindex="0" style="cursor:pointer"':'')+'>'+body+'</g>';
    }).join('');
    el.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" class="engraved" width="100%" height="'+Math.ceil(top)+
      '" viewBox="0 0 '+width+' '+Math.ceil(top)+'" style="display:block;width:100%;height:auto;stroke:none;stroke-linecap:butt;margin:0;background:#fffcf3;color:#222b27;fill:currentColor">'+
      '<style>.engraved .tone.playing,.engraved .tone:focus{color:#ba3d24;fill:#ba3d24}</style>'+staff+tones+'</svg>';
    function activate(e) {
      var t=e.target;
      while (t && t!==el) {
        var id=t.getAttribute('data-note');
        if (id!==null) { e.preventDefault(); onEdit(+id); return; }
        t=t.parentNode;
      }
    }
    el.onclick=onEdit ? activate:null;
    el.onkeydown=onEdit ? function(e){if(e.key==='Enter'||e.key===' ') activate(e);} : null;
  }
  var api={render:render,xml:xml};
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.Score=api;
}(this));
