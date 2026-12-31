// Keep stable IDs for 1.x projects and links. Instrument identity is separate
// from the slot, including two players using the same instrument.
(function(root){
  'use strict';
  var slots=['voice','guitar','third','fourth'];
  var instruments=['auto','voice','guitar','piano','bass','violin','cello','flute','brass'];
  var labels=['Auto','Voice','Guitar','Piano','Bass','Violin','Cello','Flute','Brass'];
  function byId(id){return document.getElementById(id);}
  function instrument(id){return instruments.indexOf(id)>=0?id:'auto';}
  function label(id){return labels[instruments.indexOf(instrument(id))];}
  function ids(parts){
    return slots.filter(function(id){return parts && parts[id];});
  }
  function kind(t,id){
    var line=t.parts && t.parts[id];
    if(!line)return instrument(t.instrument);
    return instrument(line.instrument || id); // Existing voice + guitar recordings.
  }
  function name(t,id){
    var part=t.parts && t.parts[id] || t;
    if(part.partLabel)return part.partLabel;
    var order=ids(t.parts), k=kind(t,id);
    if(k==='auto')return 'Part '+(order.indexOf(id)+1);
    var same=order.filter(function(key){return kind(t,key)===k;});
    return label(k)+(same.length>1?' '+(same.indexOf(id)+1):'');
  }
  function tracks(t){
    return ids(t.parts).map(function(id,i){
      var english=name(t,id);
      return {id:id,instrument:kind(t,id),name:Guide.term(english),
        exportName:english,shortName:english,notes:t.parts[id].notes};
    });
  }
  function plan(settings) {
    var count=settings && +settings.count;
    if([2,3,4].indexOf(count)<0)count=0;
    // Names stay with the score. A known transcription hint can help
    // separate simultaneous lines. Any other name uses automatic tracking.
    var hints=settings && settings.hints||[],names=settings && settings.names||[];
    var full=slots.slice(0,count||4).map(function(id,i){
      var value=String(names[i] || hints[i] || '').trim().slice(0,48);
      var known=instrument(value.toLowerCase());
      if(known!=='auto')return label(known);
      return value.toLowerCase()==='auto'?'':value;
    });
    return {count:count,names:full,hints:full.map(function(value){return instrument(value.toLowerCase());})};
  }
  function describe(options){
    var opts=plan(options), names=opts.names.filter(Boolean);
    var summary=opts.count?Guide.term(opts.count+' parts'):Guide.term('Auto');
    if(names.length)summary+=' · '+names.map(function(id){return Guide.term(id);}).join(' + ');
    return summary;
  }
  function open(api,previous,canRetry,retryFirst,canSingle){
    var host=api.dialog('Instrument hints'), opts=plan(previous), rows=[];
    if(canRetry && retryFirst){
      var piano=api.btn('Try piano score',api.piano);
      piano.id='retryPiano';host.appendChild(piano);
      var explanation=document.createElement('p');explanation.className='sub';
      explanation.textContent='Listen again for both hands and repeated rhythms. Saves a new score alongside this one.';
      host.appendChild(explanation);
    }
    var line=document.createElement('p');
    line.textContent='Name any of the parts, or leave them blank for Auto. Recognized names help separate notes. These labels only affect the score.';
    line.className='sub';host.appendChild(line);
    var form=document.createElement('div');form.className='hintForm';host.appendChild(form);
    var count=api.select(form,'Number of parts',[[0,'Auto · up to 4'],[2,'2 parts'],[3,'3 parts'],[4,'4 parts']],opts.count);
    count.id='partCount';
    var grid=document.createElement('div');grid.className='hintGrid';form.appendChild(grid);
    slots.forEach(function(id,i){
      var group=document.createElement('label');group.textContent='Part '+(i+1);grid.appendChild(group);
      var row=document.createElement('input');row.type='text';row.maxLength=48;
      row.value=opts.names[i]||'';row.placeholder=Guide.term('Auto');group.appendChild(row);
      row.id='hint'+i;rows.push(row);
    });
    function draw(){
      rows.forEach(function(row,i){row.parentNode.hidden=!!+count.value && i>=+count.value;});
    }
    count.onchange=draw;draw();
    var reset=api.btn('Reset to Auto',function(){
      count.value='0';rows.forEach(function(row){row.value='';});draw();
    },'bare');
    reset.id='resetParts';form.appendChild(reset);
    function submit(retry){
      var options=plan({count:+count.value,names:rows.map(function(r){return r.value;})});
      api.use(options,retry);
    }
    if(canRetry){
      var note=document.createElement('p');note.className='sub';
      note.textContent='Trying this recording saves a new score in History. Your recording and earlier edits stay intact.';
      host.appendChild(note);
      var again=api.btn('Try on this recording',function(){submit(true);},retryFirst?'primary':'');
      again.id='retryParts';host.appendChild(again);
    }
    var apply=api.btn('Use for next recording',function(){submit(false);},retryFirst && canRetry?'':'primary');
    apply.id='applyParts';host.appendChild(apply);
    if(canRetry && canSingle){
      var one=api.btn('Try as a single part',function(){api.use(null,true);},'bare');
      one.id='retrySingle';host.appendChild(one);
    }
  }
  function render(take,busy) {
    var host=byId('parts'), order=ids(take.parts);
    host.hidden=!order.length;
    if(!order.length)return;
    host.setAttribute('data-size',String(order.length));
    ['both'].concat(slots).forEach(function(id){
      var b=byId(id+'Part');
      b.hidden=id!=='both' && order.indexOf(id)===-1;
      if(b.hidden)return;
      var text=id==='both'?'Full score':name(take,id);
      var words=Guide.term(text).split(' / ');
      b.textContent=words[0];
      if(words[1]){
        var bilingual=document.createElement('span');
        bilingual.className='g-zh';bilingual.lang='zh-Hans';bilingual.textContent=words[1];b.appendChild(bilingual);
      }
      b.setAttribute('aria-pressed',String(id===take.part));
      b.disabled=!!busy;
    });
  }
  function first(parts) {
    var line=ids(parts).filter(function(id){return parts[id].notes.length;})[0];
    return line?parts[line].notes:[];
  }
  // Compact, bounded fragment format. Only predefined instrument IDs and
  // encoded notes travel with a score. No local title, recording or hints.
  function encode(take){
    var groups=ids(take.parts).map(function(id){
      var track=take.parts[id], value=Tab.encode(track.notes);
      return track.notes.length && !value?'':kind(take,id)+'_'+value;
    });
    return groups.indexOf('')<0?groups.join('~'):'';
  }
  function decode(value){
    if(value.length>20000)throw Error('Score link too long');
    var groups=value.split('~'), parts={},total=0;
    if(groups.length<2 || groups.length>slots.length)throw Error('Invalid number of parts');
    groups.forEach(function(group,i){
      var at=group.indexOf('_'), id=group.slice(0,at), text=group.slice(at+1);
      if(at<1 || instruments.indexOf(id)===-1)throw Error('Invalid part');
      var notes=text?Tab.decode(text):[];
      total+=notes.length;
      parts[slots[i]]={instrument:id,notes:notes,raw:JSON.parse(JSON.stringify(notes))};
    });
    if(!total || total>3000)throw Error('Invalid score length');
    return parts;
  }
  root.Parts={slots:slots,ids:ids,kind:kind,name:name,tracks:tracks,first:first,plan:plan,describe:describe,open:open,render:render,encode:encode,decode:decode};
}(window));
