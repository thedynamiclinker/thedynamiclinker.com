// Notes and dates are searchable display cues. Only the take ID identifies a recording.
(function (root) {
  'use strict';
  var api, pageSize=16, active=0, limit=pageSize, savedScroll=0, studioScroll=0, guessCache=typeof WeakMap==='function'?new WeakMap():null;
  var icons={
    star:'M12 2.8l2.9 5.9 6.6 1-4.8 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.8-4.6 6.6-1z',
    wave:'M3 10v4m4-8v12m5-15v18m5-14v10m4-8v6',
    play:'M6 4l14 8-14 8z',
    rename:'M14 5l5 5M3 21l5-1L21 7l-4-4L4 16z',
    remove:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6',
    right:'M9 6l6 6-6 6'
  };
  function el(host,tag,cls,text){
    var n=document.createElement(tag);
    if (cls) n.className=cls;
    if (text) n.textContent=text;
    host.appendChild(n);
    return n;
  }
  function icon(host,name){
    var ns='http://www.w3.org/2000/svg';
    var svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    path.setAttribute('d',icons[name]);
    if (name==='play') path.setAttribute('fill','currentColor');
    svg.appendChild(path);host.appendChild(svg);
  }
  function term(s){return root.Guide ? Guide.term(s):s;}
  function button(host,cls,name,action,symbol){
    var b=el(host,'button','bare tk '+cls);
    b.type='button';b.onclick=action;
    if (symbol) icon(b,symbol);
    if (name) {
      var pair=term(name).split(' / '), span=el(b,'span','tk-label',pair[0]);
      if (pair[1]) el(span,'span','tk-zh',pair[1]).lang='zh-Hans';
    }
    return b;
  }
  function pad(n){return (n<10?'0':'')+n;}
  function length(t){
    var seconds=Math.max(0,Math.round(t.audioLength||t.length||0));
    return Math.floor(seconds/60)+':'+pad(seconds%60);
  }
  function stamp(time){
    return new Date(time).toLocaleString(undefined,{
      month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'
    });
  }
  function line(item){
    if (!item.parts) return item.notes||[];
    return Parts.first(item.parts);
  }
  function firstFive(notes,drums){
    return notes.slice(0,5).map(function(n){return drums?'×':Tab.name(n.midi);}).join('  ');
  }
  function kind(t){
    if (t.mode==='percussion') return term('Percussion');
    var notes=line(t);
    if (!notes.length) return '';
    var guess=guessCache && guessCache.get(notes);
    if (!guess) {
      // Bound key estimation on long takes. The index never decodes audio.
      guess=Music.suggest(notes.slice(0,64));
      if (guessCache) guessCache.set(notes,guess);
    }
    return '≈ '+Tab.name(60+guess.root).replace(/\d+$/,'')+' '+term(Music.scales[guess.scale].name);
  }
  function normalize(text){
    return String(text).toLowerCase().replace(/♯/g,'#').replace(/[\s·,]+/g,'');
  }
  function index(t) {
    var notes=firstFive(line(t),t.mode==='percussion'), date=stamp(t.date), key=kind(t);
    var search=[t.title,notes,notes.replace(/\d/g,''),date,key,t.demo?'Moonlight Sonata':'',
      t.parts?'multiple parts '+Parts.ids(t.parts).map(function(id){return term(Parts.name(t,id));}).join(' '):t.mode,t.project?'project':'',t.star?'starred':'',length(t)];
    if(t.arrangement)t.arrangement.tracks.concat(t.arrangement.sources).forEach(function(a){search.push(a.title||a.name||'');});
    return {take:t,notes:notes,date:date,key:key,search:search.map(normalize)};
  }
  function setStar(star,t){
    star.setAttribute('aria-pressed',String(!!t.star));
    star.setAttribute('aria-label',(t.star?'Unstar ':'Star ')+t.title);
    star.title=term(t.star?'Unstar':'Star');
  }
  function star(host,t,after){
    var b=button(host,'take-star','',function(){
      if (api.star(t)===false) return;
      setStar(b,t);
      if (after) after();
    },'star');
    setStar(b,t);
  }
  // A tiny piano roll makes rising, falling and repeated phrases recognizable at a glance.
  function contour(host,t){
    var notes=line(t).slice(0,5), drums=t.mode==='percussion';
    if(!notes.length)return;
    var idea=el(host,'span','tk-contour');
    idea.setAttribute('aria-hidden','true');
    var pitches=notes.map(function(n){return n.midi;});
    var low=Math.min.apply(null,pitches), high=Math.max.apply(null,pitches);
    var step=18/Math.max(high-low,8);
    var span=notes[notes.length-1].start-notes[0].start;
    notes.forEach(function(n,i){
      var mark=el(idea,'i');
      mark.style.left=(drums && span?(n.start-notes[0].start)/span*48:i*12)+'px';
      mark.style.top=(drums?10:10+Math.round(((high+low)/2-n.midi)*step))+'px';
      if(drums)mark.className='tk-onset';
    });
  }
  function signature(host,entry){
    var t=entry.take;
    var b=button(host,'take-score','',function(){api.open(t,'score');});
    b.setAttribute('aria-label','Open score for '+t.title);
    var title=el(b,'span','take-title',/^Take \d+$/.test(t.title)?term(t.title):t.title);
    title.dir='auto';
    if(host.id==='recent') {
      var d=new Date(t.date);
      var when=el(b,'time','tk-time',d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));
      when.title=entry.date;
    }
    var notes=el(b,'span','take-notes',entry.notes||'—');
    notes.title=t.mode==='percussion'?'Opening hits':'Opening notes';
    return b;
  }
  function disabled(){
    var recent=document.getElementById('recent');
    var busy=document.getElementById('takes').disabled;
    Array.prototype.forEach.call(recent.querySelectorAll('button'),function(b){b.disabled=busy;});
  }
  function refresh(){
    if(!api)return;
    var recent=document.getElementById('recent'), t=api.list()[0];
    var count=document.getElementById('historyCount');
    count.hidden=!t;
    count.textContent=String(api.list().length);
    recent.textContent='';
    recent.hidden=!t;
    if(!t)return;
    star(recent,t);
    var card=signature(recent,index(t));
    el(card,'span','tk-recent-meta',length(t)+(t.audioId?'':' · '+term('Score only')));
    var all=button(recent,'tk-all','All takes',function(){show(true);});
    all.id='allTakes';icon(all,'right');
    disabled();
  }
  function setView(history) {
    document.getElementById('historyView').hidden=!history;
    document.getElementById('studioView').hidden=history;
    document.getElementById('studioTab').setAttribute('aria-pressed',String(!history));
    document.getElementById('takes').setAttribute('aria-pressed',String(history));
  }
  function studio(){
    if(document.getElementById('historyView').hidden)return;
    savedScroll=root.pageYOffset;
    setView(false);
    api.onStudio();
    root.scrollTo(0,studioScroll);
  }
  function show(clear){
    var opening=document.getElementById('historyView').hidden;
    if(opening)studioScroll=root.pageYOffset;
    else savedScroll=root.pageYOffset;
    api.silence();
    var box=document.getElementById('historyContent'), prior=document.getElementById('takeSearch');
    var query=prior ? prior.value:'';
    if(clear===true){active=0;limit=pageSize;query='';savedScroll=0;}
    box.textContent='';
    setView(true);
    var shell=el(box,'section','tk-history');
    shell.id='takeHistory';
    var entries, filterButtons=[];
    var tools=el(shell,'div','tk-tools'), field=el(tools,'div','tk-search');
    icon(field,'search');
    var search=el(field,'input');
    search.id='takeSearch';search.type='search';search.autocomplete='off';
    search.value=query;
    search.placeholder='Name, notes, date or key';
    search.setAttribute('aria-label',term('Search takes'));
    var filters=el(tools,'div','tk-filters');
    ['All','Starred','Projects'].forEach(function(title,i){
      var b=button(filters,'tk-filter',title,function(){
        active=i;reset();
      });
      b.id=['allFilter','starsFilter','projectsFilter'][i];
      filterButtons.push(b);
    });
    var report=el(tools,'div','tk-alert');
    report.setAttribute('role','status');
    var list=el(shell,'div');list.id='takeList';
    var examples=el(shell,'div','tk-examples');
    button(examples,'tk-example','Moonlight Sonata · guided demo',api.demo);
    button(examples,'tk-example','Open example melody',api.example);
    el(shell,'p','sub tk-local','Saved on this device. Export important recordings before clearing app data.');
    function failed(){
      report.textContent='Could not save. Check device storage and try again.';
    }
    function rename(row,t) {
      var old=document.getElementById('takeRename');
      if(old)old.parentNode.removeChild(old);
      var form=el(row,'form','tk-rename');form.id='takeRename';
      var name=el(form,'input');
      name.id='takeName';name.autocomplete='off';name.maxLength=80;
      name.setAttribute('aria-label',term('Take name'));name.value=t.title;name.dir='auto';
      var save=button(form,'tk-save','Save');save.type='submit';save.id='saveTakeName';
      form.onsubmit=function(e) {
        e.preventDefault();
        if (!name.value.trim()){name.focus();return;}
        if (api.rename(t,name.value.trim())===false) return failed();
        entries=api.list().map(index);
        search.value='';refresh();render();
        var updated=document.getElementById('take-'+t.id);
        if (updated) updated.querySelector('.take-rename').focus();
      };
      button(form,'tk-cancel','Cancel',function(){
        row.removeChild(form);row.querySelector('.take-rename').focus();
      });
      name.focus();name.select();
    }
    function versions(row,t,control) {
      var old=row.querySelector('.tk-revisions');
      control.setAttribute('aria-expanded',String(!old));
      if(old){row.removeChild(old);return;}
      var wrap=el(row,'div','tk-revisions'), revisions=api.versions(t);
      if (!revisions.length) {
        el(wrap,'b','',term('No earlier versions'));
        el(wrap,'p','sub','Edit the score to save a new version. You can return here to restore the previous one.');
      } else {
        el(wrap,'p','sub','Restore a version as a new edit. Your current score stays in this list.');
        revisions.forEach(function(rev,j){
          var group=el(wrap,'div','take-version');group.setAttribute('data-version',j);
          var text=el(group,'div','tk-version-text');
          el(text,'b','',term(rev.label||'Score'));
          el(text,'small','tk-date',stamp(rev.date));
          el(text,'span','take-notes',firstFive(line(rev),t.mode==='percussion'));
          button(group,'take-restore','Restore',function(){
            if (!api.restore(t,j)) return failed();
          });
        });
      }
      wrap.scrollIntoView({block:'nearest'});
    }
    function rowFor(entry){
      var t=entry.take, row=el(list,'article','take-item');
      row.setAttribute('data-take',t.id);row.id='take-'+t.id;
      if(t===api.current())row.setAttribute('aria-current','true');
      var head=el(row,'div','tk-head');
      star(head,t,function(){
        entry.search=index(t).search;
        if (active===1 || search.value)render();
      });
      signature(head,entry);
      var corner=el(head,'div','tk-corner');
      el(corner,'b','tk-length',length(t));
      contour(corner,t);
      if(t.project)el(corner,'small','tk-badge',term('Project'));
      var details=el(row,'div','tk-details');
      el(details,'span','tk-date',entry.date);
      if (entry.key) el(details,'span','tk-key',entry.key).title='Estimated key';
      if (t.parts) el(details,'span','',term(Parts.ids(t.parts).length+' parts'));
      if (t.demo) el(details,'span','',term('Moonlight Sonata'));
      var actions=el(row,'div','tk-actions');
      if(t.audioId) button(actions,'take-original','Original',function(){api.open(t,'original');},'wave');
      else el(actions,'small','take-noaudio',term('Score only')).title='No original recording is attached';
      if (t.arrangement || (t.guides && t.guides.length))button(actions,'take-mix','Tracks',function(){api.open(t,'tracks');},'wave');
      if(line(t).length)button(actions,'take-play','Play score',function(){api.open(t,'play');},'play');
      else el(actions,'small','take-noaudio','No notes heard');
      var more=el(row,'div','tk-edit');
      var ren=button(more,'take-rename','Rename',function(){rename(row,t);},'rename');
      ren.setAttribute('aria-label','Rename '+t.title);
      if(t.project){
        var view=button(more,'take-versions','Versions',function(){versions(row,t,view);});
        view.setAttribute('aria-expanded','false');
      }else{
        var project=button(more,'take-project','Make project',function(){
          if(api.project(t)===false) return failed();
          entries=api.list().map(index);render();
          var updated=document.getElementById('take-'+t.id);
          if (updated) versions(updated,t,updated.querySelector('.take-versions'));
        });
        project.title='Save earlier scores as you edit';
      }
      var remove=button(more,'take-delete','',function(){api.remove(t);},'remove');
      remove.setAttribute('aria-label','Delete '+t.title);remove.title=term('Delete');
    }
    function render(){
      report.textContent='';list.textContent='';
      filterButtons.forEach(function(b,i){b.setAttribute('aria-pressed',String(active===i));});
      var query=normalize(search.value);
      var matches=entries.filter(function(e){
        return (!active || (active===1 ? e.take.star:e.take.project)) &&
          (!query || e.search.some(function(s){return s.indexOf(query)>=0;}));
      });
      matches.slice(0,limit).forEach(rowFor);
      if(!matches.length){
        var empty=el(list,'div','tk-empty');
        el(empty,'b','',term(entries.length?'No matches':'No takes yet'));
        el(empty,'p','sub',!entries.length?'Record a melody, import audio or try the demo below.':
          query?'Try a name or the first few notes, like C E G.':
          active===1?'Tap the star next to a take to keep it here.':'Choose Make project on a take to keep earlier scores as you edit.');
      }
      if(matches.length>limit){
        button(list,'tk-more','Show more',function(){limit+=pageSize;render();});
      }
    }
    function reset(){
      limit=pageSize;render();
      // Keep the search and both tabs visible when filtering a long list.
      root.scrollTo(0,Math.min(root.pageYOffset,document.querySelector('header').offsetHeight));
    }
    search.oninput=reset;
    entries=api.list().map(index);
    render();
    root.scrollTo(0,savedScroll);
  }
  function init(config){
    api=config;
    document.getElementById('studioTab').onclick=studio;
    document.getElementById('takes').onclick=function(){
      if(document.getElementById('historyView').hidden)show();
      else root.scrollTo(0,0);
    };
    new MutationObserver(disabled).observe(document.getElementById('takes'),{attributes:true,attributeFilter:['disabled']});
  }
  root.TakeHistory={init:init,refresh:refresh,show:show,studio:studio};
}(window));
