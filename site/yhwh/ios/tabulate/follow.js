// Playback position is in audio seconds. Engraving can round a note or spread
// it over multiple systems, so use each event's identity and time interval.
(function(root){
  'use strict';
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
    function stop(){
      active.forEach(clear);active=[];cursor=0;previous=lastCheck=-Infinity;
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
    function reveal(){
      if(!active.length || !box.clientHeight)return;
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
      if(top<pane.top+4 || bottom>pane.bottom-4){
        var start=box.scrollTop;
        box.scrollTop+=Math.round((top+bottom)/2-pane.top-pane.height*(active.length>1 ? .5 : .42));
        top-=box.scrollTop-start;bottom-=box.scrollTop-start;
      }
      if(options.local)return;
      var tabs=document.getElementById('workspaces'), view=root.visualViewport;
      var ceiling=(view?view.offsetTop:0)+tabs.offsetHeight+6;
      var floor=(view?view.offsetTop+view.height:root.innerHeight)-6-(root.Tour && root.Tour.inset?root.Tour.inset():0);
      // Reposition the page only if necessary, leaving easy access to Stop.
      if(top<ceiling || bottom>floor || pane.top<ceiling-1 || pane.bottom>floor+1){
        var room=floor-ceiling, margin=Math.min(46,Math.max(0,room-pane.height));
        var delta=pane.height<=room ? pane.top-ceiling-margin : (top+bottom-ceiling-floor)*.5;
        if(Math.abs(delta)>1)root.scrollBy(0,Math.round(delta));
      }
    }
    function update(t,force){
      if(t<previous){stop();force=true;}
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
  var api={original:original,create:create};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.Follow=api;
}(this));
