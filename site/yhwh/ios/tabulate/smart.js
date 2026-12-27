// One submission, one in-app response. Keep provider syntax and credentials out of the UI.
(function(root){
  'use strict';
  var android=root.TabulatePlan,apple=root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.tabulatePlan;
  var counter=0,session=null,historyKey='tabulate.fix.log',modelKey='tabulate.model',agentKey='tabulate.audio.agent';
  function get(k){try{return localStorage.getItem(k)||'';}catch(e){return '';}}
  function put(k,v){try{localStorage.setItem(k,v);return true;}catch(e){return false;}}
  function plain(text){
    var t=String(text||'').trim();
    return /[{}]|^`{3}|^\[["\d{]/.test(t)?'':t.slice(0,1200);
  }
  function logs(){
    try{return JSON.parse(get(historyKey)||'[]').map(function(old){
      // Read v1.4 entries without ever displaying the old raw message or the schema.
      return {id:old.id,time:old.time,owner:old.owner,copy:old.copy,route:plain(old.route),files:plain(old.files),
        prompt:plain(old.prompt),summary:plain(old.summary),steps:old.steps.map(plain).filter(Boolean)};
    });}catch(e){return [];}
  }
  function log(r,msg){
    if(!r)return;
    r.steps.push(new Date().toLocaleTimeString()+' · '+plain(msg));
    var all=logs().filter(function(x){return x.id!==r.id;});all.unshift(r);
    while(all.length>8)all.pop();
    while(all.length && !put(historyKey,JSON.stringify(all)))all.pop();
  }
  function clear(id){put(historyKey,JSON.stringify(logs().filter(function(r){return r.owner!==id && r.copy!==id;})));}
  function el(box,tag,text,cls){var n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;box.appendChild(n);return n;}
  function button(box,id,text,fn,cls){var b=el(box,'button',text,cls);if(id)b.id=id;b.onclick=fn;return b;}
  function details(box,title){var d=el(box,'details',null,'fixLog');el(d,'summary',title);return d;}
  function draw(host,t,extra){
    var open=host.open;host.textContent='';
    var list=logs().filter(function(r){return r.owner===t.id || r.copy===t.id;});
    if(extra){list=list.filter(function(r){return r.id!==extra.id;});list.unshift(extra);}
    el(host,'summary','Activity'+(list.length?' · '+list.length:''));
    if(!list.length)el(host,'p','No edits yet for this take.','sub');
    list.forEach(function(r,i){
      var box=i?details(host,r.time+' · '+r.route):host;
      el(box,'strong',r.route+' · '+r.time);
      el(box,'p',r.files,'sub');
      if(r.prompt)el(box,'p','“'+r.prompt+'”','fixResult');
      if(r.summary)el(box,'p',plain(r.summary),'fixResult');
      var steps=el(box,'ol',null,'fixSteps');
      r.steps.forEach(function(text){if(plain(text))el(steps,'li',plain(text));});
    });
    if(list.length)button(host,'clearFixLog','Clear activity',function(){clear(t.id);draw(host,t);},'bare');
    host.open=open;
  }
  function activity(host,t,r){
    var d=el(host,'details',null,'fixLog fixActivity');d.id='fixActivity';draw(d,t,r);return d;
  }
  function post(op,data){
    if(android)android.command(op,JSON.stringify(data));
    else apple.postMessage({op:op,data:data});
  }
  function cancel(s){
    var pending=s.pending;s.pending=null;clearTimeout(s.timeout);
    if(pending && pending.type!=='status')try{post('cancel',{requestId:'quiet'+(++counter)});}catch(e){}
  }
  function close(){
    var s=session;if(!s)return;
    session=null;cancel(s);
    if(s.busy && !s.finished && s.receipt)log(s.receipt,'Canceled before completion.');
  }
  function call(s,op,data,reply){
    if(session!==s)return;
    data.requestId='fix'+(++counter);
    if(JSON.stringify(data).length>148000 || (data.input && data.input.length>74000))return reply({message:'Choose a shorter recording.'});
    s.pending={id:data.requestId,type:op,done:reply};
    s.timeout=setTimeout(function(){
      if(session===s && s.pending && s.pending.id===data.requestId){
        cancel(s);reply({message:'No reply yet. Check your connection.'});
      }
    },op==='review'?95000:18000);
    try{post(op,data);}catch(e){clearTimeout(s.timeout);s.pending=null;reply({message:'Account unavailable.'});}
  }
  root.addEventListener('plan-result',function(event){
    var s=session,d=event.detail||{};
    if(!s || !s.pending || d.type!==s.pending.type || d.requestId!==s.pending.id || !document.body.contains(s.box))return;
    clearTimeout(s.timeout);var next=s.pending.done;s.pending=null;next(d);
  });
  function mount(host,opts){
    close();
    var s=session={opts:opts,box:host},take=opts.take,ready=false,selected,account,model='',modelName='',problem='';
    var status=el(host,'p','','sub fixStatus');status.setAttribute('role','status');
    var controls=el(host,'div',null,'fixSubmit');
    var submit=button(controls,opts.id||'planRequest','Submit',send,'primary');
    var gear=button(controls,'fixSettings','',function(){settings.hidden=!settings.hidden;gear.setAttribute('aria-expanded',String(!settings.hidden));},'bare');
    gear.setAttribute('aria-label','Account and model settings');gear.setAttribute('aria-expanded','false');
    var icon=document.querySelector('#settings svg');if(icon)gear.appendChild(icon.cloneNode(true));else gear.textContent='⚙';
    var settings=el(host,'section',null,'fixPrefs');settings.hidden=true;settings.id='fixPrefs';
    var label=el(settings,'label','Model'), picker=el(label,'select');picker.id='fixModel';
    picker.onchange=function(){model=picker.value;modelName=picker.options[picker.selectedIndex].text;put(modelKey,model);state();};
    var who=el(settings,'p','','sub');
    if(android||apple){
      button(settings,'fixConnect','Manage account',function(){
        Account.open(opts.dialog,{notes:[],returnToEdit:opts.resume?function(){opts.resume(opts.field.value);}:null});
      },'bare');
      button(settings,'fixRefresh','Refresh connection',function(){lookup(true);},'bare');
    }else el(settings,'p','Sign in through the installed phone app for connected edits. Common edits work here on this device.','sub');
    var use,server,token;
    if(opts.audio){
      var audioOptions=details(settings,'Advanced audio service');
      el(audioOptions,'p','Optional. Only use this if you have a trusted service for full recordings. The standard account uses your instructions and note times.','sub');
      var opt=el(audioOptions,'label',null,'choice fixAttach');
      use=el(opt,'input');use.type='checkbox';use.id='fixRemote';
      el(opt,'span','Send this recording to my service');
      var panel=el(audioOptions,'div');panel.hidden=true;
      server=el(el(panel,'label','Service address'),'input');server.type='url';server.id='fixUrl';server.value=get(agentKey);server.autocomplete='off';server.placeholder='https://…';
      token=el(el(panel,'label','Service token (optional)'),'input');token.type='password';token.id='fixToken';token.autocomplete='off';
      el(panel,'p','Never enter a provider key or password. Only the address is remembered.','sub');
      use.onchange=function(){panel.hidden=!use.checked;state();};
    }
    var ledger=activity(host,take);
    function state(){
      label.hidden=!ready;
      if(s.busy)return;
      var direct=use && use.checked;
      submit.disabled=!!s.pending && !direct;
      status.className='sub fixStatus';
      status.textContent=direct?'Full recording and instructions · confirm before sending':s.pending?'Checking connection…':
        ready?modelName+' · '+opts.description:problem || (opts.local?'On this device · No upload':'Connect an account to suggest settings.');
      if(ready)who.textContent=account.email||'Connected';
      else who.textContent=problem || ((android||apple)?'No account connected.':'');
    }
    function lock(busy){
      s.busy=busy;submit.disabled=busy;gear.disabled=busy;opts.field.readOnly=busy;
      if(opts.lock)opts.lock(busy);
      submit.textContent=busy?'Working…':'Submit';
      controls.classList.toggle('fixWaiting',busy);
      if(busy){settings.hidden=true;gear.setAttribute('aria-expanded','false');opts.field.blur();}
    }
    function fail(message){
      if(session!==s)return;
      lock(false);state();status.textContent=plain(message)||'Could not finish the edit. Try again.';status.className='danger fixStatus';
      if(s.receipt){log(s.receipt,status.textContent);draw(ledger,take,s.receipt);}
      status.scrollIntoView({block:'nearest'});
    }
    function lookup(force){
      if(!android && !apple){state();return;}
      if(s.pending || s.busy)return;
      ready=false;problem='';
      function loaded(d){
        selected=d.selected;account=(d.accounts||[])[selected];
        if(d.message){problem='Connection unavailable. '+(opts.local?'Common edits still work here.':'Check settings.');state();return;}
        if(account && account.connected){
          var models=d.textModels||[];
          if(d.type==='status' && (!models.length || force)){call(s,'textModels',{},loaded);state();return;}
          if(!models.length){problem='No model available. Refresh in settings.';state();return;}
          model=get(modelKey);
          if(!models.some(function(m){return m.slug===model;}))model=models[0].slug;
          picker.textContent='';
          models.forEach(function(m){el(picker,'option',m.display||m.slug).value=m.slug;});
          picker.value=model;modelName=picker.options[picker.selectedIndex].text;ready=true;
        }
        state();
      }
      call(s,'status',{},loaded);state();
    }
    function progress(text){
      if(session!==s)return;
      log(s.receipt,text);draw(ledger,take,s.receipt);status.textContent=text;
    }
    function send(){
      if(s.busy || submit.disabled)return;
      var message=opts.field.value.trim();
      if(!message){opts.field.focus();fail('Describe the change first.');return;}
      var direct=use && use.checked,url='',route=ready?modelName:'On this device';
      if(direct){
        try{
          var parsed=new URL(server.value.trim());
          if(parsed.protocol!=='https:' || parsed.username || parsed.password || parsed.search || parsed.hash ||
            !/^[\w.-]+\.[a-z]{2,}$/i.test(parsed.hostname) || /\.(local|localhost|internal|test)$/i.test(parsed.hostname))throw Error();
          url=parsed.href;route=parsed.hostname;
        }catch(e){fail('Check your service address in settings.');return;}
        if(token.value.length>2048 || /[\r\n]/.test(token.value)){fail('Check your service token.');return;}
        cancel(s);put(agentKey,url);
      }
      lock(true);status.className='sub fixStatus';
      var file=take.title+' · '+String(take.extension||'wav').toUpperCase()+' · '+Number(take.audioLength||take.length||0).toFixed(2)+' s';
      var receipt=s.receipt={id:Date.now()+'-'+(++counter),time:new Date().toLocaleString(),owner:take.id,route:route,
        files:(direct?'Awaiting confirmation · ':'No file uploaded · ')+file,prompt:plain(message),steps:[]};
      var flow={
        active:function(){return session===s && s.busy;},progress:progress,fail:fail,
        finish:function(){s.finished=true;s.busy=false;},
        status:function(text){if(session===s)status.textContent=text;}
      };
      progress('Reading the recording…');
      var local=opts.local && opts.local(message);
      function submitPlan(){
        if(!flow.active())return;
        var plan=opts.plan(message);
        function apply(value,isLocal){
          if(!flow.active())return;
          try{plan.apply(value,receipt,flow,local);}
          catch(e){
            if(!isLocal && local)return useLocal('The reply could not make this change.');
            fail(e.userMessage||'That edit could not be applied. Try a different description.');
          }
        }
        function useLocal(why){
          if(!flow.active())return;
          if(!local)return fail(why+' '+(ready || direct?'Try a simpler change or check settings.':'Connect an account in settings for more edits.'));
          receipt.local=true;
          progress((why?why+' ':'')+'Editing on this device.');
          apply(JSON.stringify(local),true);
        }
        if(direct){
          progress('Preparing the file for confirmation…');
          opts.audio({text:message+'\n\n'+plan.rules+'\n\n'+plan.input,url:url,token:token.value},function(type,reply){
            if(!flow.active())return;
            if(type==='audioPlan'){
              receipt.files='Uploaded · '+file+' · '+route;
              progress('Received your edit.');apply(reply,false);
            }else if(type==='audioCancel'){receipt.files='Canceled · No delivery confirmed.';fail('Canceled.');}
            else{receipt.files='Delivery unconfirmed · '+file;fail('The audio service could not finish this request. Check your settings.');}
          });
        }else if(ready){
          progress('Asking '+modelName+'…');
          call(s,'review',{account:selected,email:account.email,model:model,instructions:plan.rules,input:plan.input},function(d){
            if(d.message || !d.result)return useLocal('The account could not complete the request.');
            progress('Received your edit.');apply(d.result,false);
          });
        }else useLocal(problem||'');
      }
      Promise.resolve().then(function(){return opts.prepare && opts.prepare(message,local);}).then(submitPlan).catch(function(e){
        if(flow.active())fail(e.userMessage||'Could not read the recording. Try reopening this take.');
      });
    }
    lookup(false);
  }
  root.Smart={draw:draw,mount:mount,close:close,activity:activity,log:log,clear:clear};
}(window));
