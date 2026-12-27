// Playback position is in audio seconds. Engraving can round a note or spread
// it over multiple systems, so use each event's identity and time interval.
(function(root){
  'use strict';
  var setting='tabulate.follow', enabled=true;
  try{enabled=root.localStorage.getItem(setting)!=='off';}catch(ignore){}
  function setEnabled(value){
    enabled=!!value;
    try{root.localStorage.setItem(setting,enabled?'on':'off');}catch(ignore){}
  }
  function original(take,editedTiming) {
    return take.notes.map(function(note,index){
      var paired=take.parts && take.part==='both';
      var track=take.parts ? take.parts[paired?note.part:take.part] : take;
      var i=paired?note.index:index, n=track.notes[i]||note;
      var src=(track.raw||[])[n.sourceIndex==null?i:n.sourceIndex]||n;
      var start=n.sourceStart==null?src.start:n.sourceStart;
      var end=n.sourceEnd==null?src.start+src.duration:n.sourceEnd;
      return {index:index,start:editedTiming?n.start:start,duration:editedTiming?n.duration:end-start};
    }).sort(function(a,b){return a.start-b.start||a.index-b.index;});
  }
  function create(options){
    var box=options.box, notes=options.notes, cursor=0, previous=-Infinity, active=[], lastCheck=-Infinity;
    var toggle=options.toggle, listening=false, browsing=false, resumeButton;
    var frame=0, position=0;
    // A walking bass, a doubling part or a drum fill has no printed note.
    var events=options.events.filter(function(e){return e.index>=0 && notes[e.index] && e.duration>0;});
    var nextStart=Object.create(null);
    events=events.slice().sort(function(a,b){return a.start-b.start||a.index-b.index;});
    for(var j=events.length-1;j>=0;j--){
      var e=events[j], part=notes[e.index].part||'solo';
      var end=e.start+Math.max(.085,e.duration);
      if(nextStart[part]!=null)end=Math.min(end,nextStart[part]);
      events[j]={index:e.index,start:e.start,end:end};
      nextStart[part]=e.start;
    }
    function clear(a){
      if(a.mark)a.mark.classList.remove('current-beat');
      if(a.node){
        a.node.classList.remove('playing');
        a.node.removeAttribute('aria-current');
      }
    }
    function clearMarks(){
      active.forEach(clear);active=[];cursor=0;previous=lastCheck=-Infinity;
    }
    // Playback owns only the notation pane. Moving around the page has no
    // effect on it. Scrolling the pane itself hands it over to the reader.
    function cancelMotion(){
      if(frame)root.cancelAnimationFrame(frame);
      frame=0;
    }
    function control(){
      if(toggle){
        var label=browsing?'Resume following the score':'Follow the score';
        toggle.querySelector('span').textContent=browsing?'Resume':root.Guide.term('Follow');
        toggle.setAttribute('aria-pressed',String(enabled && !browsing));
        toggle.setAttribute('aria-label',root.Guide.term(label));
        toggle.title=browsing?'Return to the current note':enabled?'Stop scrolling the score':'Follow the current note';
        toggle.classList.toggle('paused',browsing);
      }else if(browsing && options.local && box.parentNode){
        resumeButton=document.createElement('button');
        resumeButton.className='bare resumeScore';
        resumeButton.textContent='Resume following the score';
        resumeButton.onclick=toggleFollow;
        box.parentNode.insertBefore(resumeButton,box.nextSibling);
      }
      if(!browsing && resumeButton){
        if(resumeButton.parentNode)resumeButton.parentNode.removeChild(resumeButton);
        resumeButton=null;
      }
    }
    function browse(){
      if(!enabled || browsing || Math.abs(box.scrollTop-position)<1)return;
      cancelMotion();
      browsing=true;
      control();
    }
    function toggleFollow(){
      if(!browsing)setEnabled(!enabled);
      browsing=false;
      cancelMotion();
      position=box.scrollTop;
      control();
      reveal();
    }
    function start(){
      listening=true;
      position=box.scrollTop;
      box.addEventListener('scroll',browse);
      if(toggle)toggle.onclick=toggleFollow;
      control();
    }
    function stop(){
      cancelMotion();
      clearMarks();
      if(!listening)return;
      listening=false;
      box.removeEventListener('scroll',browse);
      if(toggle)toggle.onclick=null;
      browsing=false;
      control();
    }
    function bind(a){
      var index=a.event.index,n=notes[index];
      var name=options.duet?n.part+n.index:(options.tab?'n':'tone')+index;
      var node=a.node=box.querySelector('#'+(options.prefix||'')+name);
      if(!node)return;
      node.classList.add('playing');node.setAttribute('aria-current','true');
      var heads=node.querySelectorAll('rect[data-units]');
      a.heads=heads;a.units=0;
      for(var i=0;i<heads.length;i++)a.units+=Number(heads[i].getAttribute('data-units'));
    }
    function current(a,t){
      if(!a.node || !box.contains(a.node))bind(a);
      if(!a.node || !a.heads.length)return false;
      var e=a.event, left=a.units*(t-e.start)/(e.end-e.start), i=0;
      while(i<a.heads.length-1 && (left-=+a.heads[i].getAttribute('data-units'))>=0)i++;
      if(a.mark===a.heads[i])return false;
      if(a.mark)a.mark.classList.remove('current-beat');
      a.mark=a.heads[i];a.mark.classList.add('current-beat');
      return true;
    }
    function moveTo(target){
      var start=box.scrollTop, distance=target-start;
      if(Math.abs(distance)<1)return;
      if(!root.requestAnimationFrame || (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)){
        box.scrollTop=target;position=box.scrollTop;return;
      }
      var began=root.performance.now(), duration=Math.min(185,115+Math.abs(distance)*.2);
      function advance(now){
        frame=0;
        // A swipe or scrollbar drag can arrive before the next scroll event.
        browse();
        if(browsing || !enabled)return;
        var t=Math.min(1,Math.max(0,(now-began)/duration));
        box.scrollTop=start+distance*(1-Math.pow(1-t,3));
        position=box.scrollTop;
        if(t<1)frame=root.requestAnimationFrame(advance);
      }
      frame=root.requestAnimationFrame(advance);
    }
    function reveal(){
      if(!enabled || browsing || frame || !active.length || !box.clientHeight || box.scrollHeight<=box.clientHeight)return;
      var pane=box.getBoundingClientRect(), top=Infinity,bottom=-Infinity,last;
      active.forEach(function(a){
        var head=a.mark||a.node;
        if(!head)return;
        last=head.getBoundingClientRect();
        top=Math.min(last.top,top);bottom=Math.max(last.bottom,bottom);
      });
      if(!last)return;
      // Keep simultaneous notes visible together when they fit.
      if(bottom-top>pane.height-8){top=last.top;bottom=last.bottom;}
      var edge=Math.min(22,pane.height*.08,(pane.height-(bottom-top))*.5);
      if(top<pane.top+edge || bottom>pane.bottom-edge){
        var offset=(top+bottom)/2-pane.top-pane.height*(active.length>1 ? .5 : .42);
        moveTo(Math.max(0,Math.min(box.scrollHeight-box.clientHeight,box.scrollTop+offset)));
      }
    }
    function update(t,force){
      if(!listening)start();
      if(t<previous){clearMarks();cancelMotion();force=true;}
      previous=t;
      var moved=!!force, changed=!!force;
      for(var k=active.length-1;k>=0;k--){
        if(active[k].event.end<=t){clear(active[k]);active.splice(k,1);changed=true;}
      }
      while(cursor<events.length && events[cursor].start<=t){
        var event=events[cursor++];
        if(event.end>t){active.push({event:event});changed=true;}
      }
      active.forEach(function(a){if(current(a,t))moved=true;});
      if(changed && options.onChange)options.onChange(active.map(function(a){return a.event.index;}));
      if(moved || changed || t-lastCheck>.08){lastCheck=t;reveal();}
    }
    return {update:update,stop:stop};
  }
  var api={original:original,create:create,enabled:function(){return enabled;},setEnabled:setEnabled};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.Follow=api;
}(this));
