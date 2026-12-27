// All rows share one time axis. A selection belongs to a track and uses
// absolute project seconds, including silence before or after a clip.
(function(root){
  'use strict';
  var colours=['#9de1bb','#9ecff1','#e5b5e7','#f5c386','#aff0ec','#f7b4a4'];
  function term(s){return root.Guide?Guide.term(s):s;}
  function clamp(t,min,max){return Math.max(min,Math.min(max,t));}
  function milli(t){return Math.round(t*1000)/1000;}
  function at(t){return t<10?'0'+t:String(t);}
  function clock(s,precise){
    var t=Math.floor(s*(precise?100:1)+.00001);
    return Math.floor(t/(precise?6000:60))+':'+at(Math.floor(t/(precise?100:1))%60)+(precise?'.'+at(t%100):'');
  }
  function add(host,tag,cls,text){
    var n=document.createElement(tag);n.className=cls;
    if(text!=null)n.textContent=text;
    host.appendChild(n);return n;
  }
  function button(host,cls,label,fn){
    var b=add(host,'button','bare '+cls,label);b.type='button';b.onclick=fn;return b;
  }
  function title(node,label){node.title=label;node.setAttribute('aria-label',label);}
  function caption(node,label){
    var pair=term(label).split(' / ');
    node.textContent=pair[0];
    if(pair[1])add(node,'span','tl-chinese',pair[1]).lang='zh-Hans';
  }
  function buffer(el){
    var ratio=Math.min(3,root.devicePixelRatio||1), w=el.clientWidth,h=el.clientHeight;
    var ctx=el.getContext('2d');
    el.width=Math.round(w*ratio);el.height=Math.round(h*ratio);
    ctx.scale(ratio,ratio);return ctx;
  }
  function create(host,arrangement,options){
    options=options||{};
    var el=add(host,'section','timeline'), surface=add(el,'div','tl-surface');
    el.setAttribute('aria-label',term('Timeline'));
    var header=add(surface,'div','tl-header'), time=add(header,'div','tl-time');
    var now=add(time,'span',''), duration=add(time,'small','');
    var less=button(header,'tl-zoom','−',function(){zoomTo(zoom/2);});
    var scale=button(header,'tl-scale','1×',function(){zoomTo(1);});
    var more=button(header,'tl-zoom','+',function(){zoomTo(zoom*2);});
    title(less,term('Zoom out'));title(more,term('Zoom in'));title(scale,term('Timeline')+' · 1×');
    var axis=add(surface,'div','tl-axis');
    caption(add(axis,'div','tl-tabwidth'),'Track');
    var ruler=add(axis,'div','tl-ruler'),ticks=add(ruler,'canvas','');
    var tip=add(ruler,'i','tl-playhead');
    var scroll=add(surface,'div','tl-scroll');
    var pan=add(surface,'input','tl-pan');
    pan.type='range';pan.min=0;pan.step='any';title(pan,term('Pan'));
    add(el,'p','tl-note',term('Tap to place the cursor. Drag to select.'));
    var fields=add(el,'div','tl-fields');
    function field(label,cls){
      var wrap=add(fields,'label','');
      caption(add(wrap,'span',''),label);
      var input=add(wrap,'input',cls);
      input.type='number';input.step='0.001';input.min='0';input.setAttribute('inputmode','decimal');
      input.onkeydown=function(e){if(e.key==='Enter')this.blur();};
      input.onchange=function(){
        if(this.value==='' || !isFinite(this.value)){selection();return;}
        var s=+this.value;
        if(this===start)commit(index,s,Math.max(s,to));
        else commit(index,Math.min(from,s),s);
      };
      return input;
    }
    var start=field('Start (s)','tl-start'), end=field('End (s)','tl-end');
    var all=button(fields,'tl-all','',selectAll);
    caption(add(all,'span',''),'Select all');
    var rows=[],waves=Object.create(null),sources=Object.create(null),gone=false,resize,drag;
    var index=0,from=0,to=0,head=null,total=1,left=0,zoom=1,maxZoom=1;
    function span(){return total/zoom;}
    function percent(t){return (t-left)/span()*100;}
    function limit(t){return clamp(+t||0,0,total);}
    function selectAll(){if(rows.length)commit(index,0,rows[index].length);}
    function zoomTo(z){
      var focus=head==null?(from+to)/2:head;
      if(focus<left || focus>left+span())focus=left+span()/2;
      zoom=clamp(z,1,maxZoom);
      left=clamp(focus-span()/2,0,total-span());
      draw();
    }
    pan.oninput=function(){left=+this.value;draw();};
    function wheel(e){
      var move=e.deltaX || (e.shiftKey?e.deltaY:0);
      if(!move || zoom===1)return;
      e.preventDefault();
      left=clamp(left+move*span()/Math.max(1,ruler.clientWidth),0,total-span());
      draw();
    }
    surface.addEventListener('wheel',wheel,{passive:false});
    function wave(id){
      if(id in waves)return waves[id];
      waves[id]=null;
      function done(data){
        if(gone)return;
        waves[id]=data && data.length?data:false;
        draw();
      }
      try{root.ProjectMix.wave(options.audio(),id,512).then(done,function(){done(false);});}
      catch(e){waves[id]=false;}
      return waves[id];
    }
    // Sample peaks in source time, so trims, copies and stretched clips show
    // the same passage that the renderer plays.
    function clip(ctx,c,w,h,colour){
      var x=percent(c.start||0)*w/100, width=c.duration*w/span();
      if(!width || x>=w || x+width<=0)return;
      var a=Math.max(0,x), b=Math.min(w,x+width);
      ctx.fillStyle=colour;ctx.globalAlpha=.13;
      ctx.fillRect(a,2,b-a,h-4);
      ctx.globalAlpha=.35;ctx.fillRect(x,2,1,h-4);
      ctx.globalAlpha=1;
      if(!c.audioId)return;
      var data=wave(c.audioId), start=c.offset||0, len=c.sourceDuration||c.duration;
      var seconds=sources[c.audioId]||start+len;
      if(!data){ctx.fillRect(a,h/2,b-a,1);return data===false;}
      var rate=data.length/seconds;
      for(var j=a;j<b;j+=3){
        var offset=(j-x)/width;
        var first=Math.floor((start+offset*len)*rate);
        var last=Math.ceil((start+Math.min(1,offset+3/width)*len)*rate);
        var peak=0;
        for(var n=Math.max(0,first);n<last && n<data.length;n++)peak=Math.max(peak,data[n]);
        var gain=c.gain==null?1:c.gain;
        if(c.fade>0)gain*=Math.min(1,Math.min(offset,1-offset)*c.duration/c.fade);
        // A stray transient should not flatten the rest of a quiet recording.
        var v=Math.sqrt(Math.min(1,peak*gain))*(h/2-4);
        ctx.fillRect(j,h/2-v-.5,Math.min(2,b-j),v*2+1);
      }
    }
    function notes(ctx,track,w,h,colour){
      var list=track.notes||[], drums=track.mode==='percussion', low=128,high=0;
      list.forEach(function(note){if(isFinite(note.midi)){low=Math.min(low,note.midi);high=Math.max(high,note.midi);}});
      ctx.fillStyle=ctx.strokeStyle=colour;ctx.lineWidth=2;
      list.forEach(function(note){
        var t=note.start||0,d=note.duration||.1;
        if(t>left+span() || t+d<left)return;
        var x=percent(t)*w/100, len=Math.max(2,d*w/span());
        var y=drums || high<=low?h/2:h-8-(note.midi-low)/(high-low)*(h-16);
        ctx.beginPath();
        if(drums){
          ctx.moveTo(x-2,y-3);ctx.lineTo(x+2,y+3);ctx.moveTo(x-2,y+3);ctx.lineTo(x+2,y-3);ctx.stroke();
        }else{
          ctx.globalAlpha=.63;ctx.fillRect(x,y-1.5,len,3);ctx.globalAlpha=1;
          ctx.arc(x,y,2.7,0,Math.PI*2);ctx.fill();
        }
      });
    }
    function rulerMarks(){
      var w=ticks.clientWidth, h=ticks.clientHeight, ctx=buffer(ticks);
      var gap=span()*54/Math.max(1,w);
      var unit=Math.pow(10,Math.floor(Math.log(gap)/Math.LN10));
      var step=unit*(gap/unit<=1?1:gap/unit<=2?2:gap/unit<=5?5:10);
      ctx.font='11px monospace';ctx.fillStyle='#c5d3cb';
      var marks=[];
      for(var i=Math.ceil(left/step);i*step<=left+span()+.00001;i++){
        var t=i*step, x=Math.round(percent(t)*w/100);
        var label=step>=1?clock(Math.round(t)):t.toFixed(step>=.1?1:2);
        if(x+ctx.measureText(label).width<=w)ctx.fillText(label,x,12);
        ctx.fillRect(x,h-6,1,6);marks.push(x);
      }
      return marks;
    }
    function draw(){
      if(gone)return;
      less.disabled=zoom===1;more.disabled=zoom>=maxZoom;
      scale.textContent=zoom+'×';
      pan.hidden=zoom===1;pan.max=total-span();pan.value=left;
      var marks=rulerMarks();
      rows.forEach(function(row){
        var canvas=row.canvas, ctx=buffer(canvas), w=canvas.clientWidth, h=canvas.clientHeight;
        var t=row.track, failed=false, clips=t.clips||[];
        ctx.fillStyle='rgba(224,246,238,.085)';
        marks.forEach(function(x){ctx.fillRect(x,0,1,h);});
        ctx.fillRect(0,h/2,w,1);
        if(clips.length && (!t.style || t.style==='recording')){
          // Rendered-note inserts and recorded clips can share the same row.
          // Draw dots only in the intervals where no waveform is available.
          var windows=[];
          clips.forEach(function(c){
            var missing=clip(ctx,c,w,h,row.colour);
            if(missing)failed=true;
            if(!c.audioId || missing)windows.push(c);
          });
          if(windows.length){
            ctx.save();ctx.beginPath();
            windows.forEach(function(c){ctx.rect(percent(c.start||0)*w/100,0,c.duration*w/span(),h);});
            ctx.clip();notes(ctx,t,w,h,row.colour);ctx.restore();
          }
        }else notes(ctx,t,w,h,row.colour);
        row.warning.hidden=!failed;
      });
      selection();
    }
    function cursor(seconds){
      if(gone)return;
      head=seconds==null?null:limit(seconds);
      if(head!=null && zoom>1 && (head<left-.000001 || head>left+span()+.000001)){
        left=clamp(head-span()*.15,0,total-span());draw();return;
      }
      var text=clock(head==null?from:head,true);
      if(!now.firstChild)now.textContent=text;
      else if(now.firstChild.data!==text)now.firstChild.data=text;
      var pos=head==null?null:clamp(percent(head),0,100)+'%';
      function show(n){
        if(n.hidden!==(pos==null))n.hidden=pos==null;
        if(pos!=null)n.style.left=pos;
      }
      show(tip);rows.forEach(function(row){show(row.head);});
    }
    function selection(){
      start.value=milli(from);end.value=milli(to);
      all.disabled=!rows.length || !rows[index].length;
      var a=percent(from),b=percent(to);
      rows.forEach(function(row,i){
        var current=i===index;
        row.el.classList.toggle('tl-current',current);
        row.tab.setAttribute('aria-pressed',String(current));
        row.select.hidden=!current || a>100 || b<0;
        if(current){
          row.select.classList.toggle('tl-pin',from===to);
          row.select.style.left=from===to && a>=100?'calc(100% - 2px)':a+'%';
          row.select.style.width=from===to?'2px':(b-a)+'%';
        }
      });
      cursor(head);
    }
    function choose(i,a,b,reveal){
      index=clamp(i|0,0,Math.max(0,rows.length-1));
      a=limit(a);b=b==null?a:limit(b);from=Math.min(a,b);to=Math.max(a,b);
      if(reveal && rows[index]){
        var track=rows[index].el;
        if(track.offsetTop<scroll.scrollTop)scroll.scrollTop=track.offsetTop;
        if(track.offsetTop+track.offsetHeight>scroll.scrollTop+scroll.clientHeight)
          scroll.scrollTop=track.offsetTop+track.offsetHeight-scroll.clientHeight;
        if(zoom>1 && (to<left || from>left+span())){
          left=clamp(from-span()*.2,0,total-span());draw();return;
        }
      }
      selection();
    }
    function commit(i,a,b){
      if(gone)return;
      choose(i,a,b,true);
      if(options.change)options.change(index,from,to);
    }
    function set(i,a,b){
      if(gone)return;
      drag=null;scroll.textContent='';rows=[];total=0;
      (arrangement.sources||[]).forEach(function(s){sources[s.audioId]=s.audioLength;});
      arrangement.tracks.forEach(function(track,j){
        var name=track.name||term('Track')+' '+(j+1);
        var colour=colours[j%colours.length];
        var row=add(scroll,'div','tl-row'+(track.mute?' tl-muted':''));
        row.setAttribute('data-track',j);
        var tab=button(row,'tl-track','',function(){commit(j,from,to);});
        title(tab,name+(track.mute?' · '+term('Muted'):''));
        var badge=add(tab,'small','',at(j+1));badge.style.color=colour;
        if(track.mute)caption(badge,'Muted');
        add(tab,'span','',name);
        var stage=add(row,'div','tl-stage');
        var canvas=add(stage,'canvas','tl-media');
        var warning=add(stage,'span','tl-warning','!');
        warning.title=term('Waveform unavailable');
        var select=add(stage,'div','tl-selection'), play=add(stage,'i','tl-playhead');
        var length=root.Cuts.length(track);
        total=Math.max(total,length);
        rows.push({el:row,tab:tab,stage:stage,canvas:canvas,select:select,head:play,track:track,colour:colour,length:length,warning:warning});
        tab.onkeydown=function(e){
          var k=e.key, pos=to;
          if(k==='Home')pos=0;
          else if(k==='End')pos=length;
          else if(k==='ArrowLeft' || k==='ArrowRight')pos=milli((e.shiftKey && k==='ArrowRight'?to:from)+(k==='ArrowLeft'?-1:1)*.1/zoom);
          else if((e.ctrlKey||e.metaKey) && k==='a'){e.preventDefault();return commit(j,0,length);}
          else return;
          var anchor=k==='ArrowLeft' || k==='Home'?to:from;
          e.preventDefault();commit(j,e.shiftKey?anchor:pos,pos);
        };
        listen(stage,j);
      });
      total=total||1;
      maxZoom=1;
      while(maxZoom<64 && total/maxZoom>=1)maxZoom*=2;
      zoom=Math.min(zoom,maxZoom);left=clamp(left,0,total-span());
      start.max=end.max=Math.ceil(total*1000)/1000;start.disabled=end.disabled=!rows.length;
      duration.textContent=' / '+clock(total);
      choose(i,a,b,true);draw();
    }
    function secondsAt(rect,x){
      var u=(x-rect.left)/rect.width;
      return limit(milli(left+clamp(u,0,1)*span()));
    }
    function position(x){return secondsAt(drag.rect,x);}
    function locate(i,x){return secondsAt(rows[i].stage.getBoundingClientRect(),x);}
    function begin(e,j){
      if(gone || drag || (e.button!=null && e.button!==0) || !rows.length || e.isPrimary===false)return;
      var touch=e.touches;
      if(touch && touch.length!==1)return;
      if(e.type==='mousedown')e.preventDefault();
      var x=touch?touch[0].clientX:e.clientX;
      drag={pointer:e.pointerId,rect:e.currentTarget.getBoundingClientRect(),x:x,y:touch?touch[0].clientY:e.clientY,
        i:j<0?index:j,index:index,a:from,b:to,ruler:j<0};
      var t=drag.at=position(x);
      drag.anchor=t;
      // A tap always sets a fresh insertion point. Dragging either edge of
      // the selected area keeps the opposite edge in place.
      if(index===j && from!==to && Math.min(Math.abs(from-t),Math.abs(to-t))<10*span()/drag.rect.width)
        drag.anchor=Math.abs(t-from)<Math.abs(t-to)?to:from;
      if(e.pointerId!=null && e.currentTarget.setPointerCapture)e.currentTarget.setPointerCapture(e.pointerId);
    }
    function move(e){
      if(!drag || drag.pointer!==e.pointerId)return;
      var p=e.touches?e.touches[0]:e;
      if(!p)return;
      if(!drag.moved){
        if(Math.abs(p.clientY-drag.y)>Math.max(6,Math.abs(p.clientX-drag.x)))return cancel();
        if(Math.abs(p.clientX-drag.x)<3)return;
        drag.moved=true;
      }
      if(e.cancelable)e.preventDefault();
      var t=position(p.clientX);
      choose(drag.i,drag.ruler?t:drag.anchor,t,false);
    }
    function finish(e){
      if(!drag || drag.pointer!==e.pointerId)return;
      var last=drag;drag=null;
      if(last.moved)commit(last.i,from,to);
      else commit(last.i,last.at,last.at);
    }
    function cancel(){
      if(!drag)return;
      var prior=drag;drag=null;
      choose(prior.index,prior.a,prior.b,false);
    }
    var pointer=!!root.PointerEvent;
    function listen(node,j){
      function down(e){begin(e,j);}
      if(pointer)node.onpointerdown=down;
      else{node.ontouchstart=down;node.onmousedown=down;}
    }
    function globalListeners(method){
      function bind(name,fn){root[method](name,fn,false);}
      bind('blur',cancel);
      if(pointer){
        bind('pointermove',move);bind('pointerup',finish);bind('pointercancel',cancel);
      }else{
        bind('mousemove',move);bind('mouseup',finish);bind('touchend',finish);bind('touchcancel',cancel);
        root[method]('touchmove',move,{passive:false});
      }
      bind('resize',draw);
    }
    function destroy(){
      if(gone)return;
      gone=true;drag=null;globalListeners('removeEventListener');
      if(resize)resize.disconnect();
      if(el.parentNode)el.parentNode.removeChild(el);
    }
    listen(ruler,-1);globalListeners('addEventListener');
    if(root.ResizeObserver){resize=new root.ResizeObserver(draw);resize.observe(surface);}
    set(options.index||0,options.from||0,options.to);
    return {set:set,cursor:cursor,destroy:destroy,locate:locate};
  }
  root.Timeline={create:create};
}(window));
