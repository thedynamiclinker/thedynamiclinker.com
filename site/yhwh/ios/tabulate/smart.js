// The installed plan bridge only accepts text. Audio delivery always requires
// a separate, explicit choice. Keep credentials and samples out of the log.
(function(root){
  'use strict';
  var android=root.TabulatePlan, apple=root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.tabulatePlan;
  var counter=0, session=null, historyKey='tabulate.fix.log', modelKey='tabulate.model', agentKey='tabulate.audio.agent';
  function get(k){try{return localStorage.getItem(k)||'';}catch(e){return '';}}
  function put(k,v){try{localStorage.setItem(k,v);return true;}catch(e){return false;}}
  function logs(){try{return JSON.parse(get(historyKey)||'[]');}catch(e){return [];}}
  function log(r,msg){
    if(!r)return;
    r.steps.push(new Date().toLocaleTimeString()+' · '+msg);
    var all=logs().filter(function(x){return x.id!==r.id;});all.unshift(r);
    while(all.length>5 || (all.length>1 && JSON.stringify(all).length>215000))all.pop();
    while(all.length && !put(historyKey,JSON.stringify(all)))all.pop();
  }
  function clear(id){put(historyKey,JSON.stringify(logs().filter(function(r){return r.owner!==id;})));}
  function el(box,tag,text,cls){var n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;box.appendChild(n);return n;}
  function button(box,id,text,fn,cls){var b=el(box,'button',text,cls);b.id=id;b.onclick=fn;return b;}
  function details(box,title){var d=el(box,'details',null,'fixLog');el(d,'summary',title);return d;}
  function block(box,title,data){
    var d=details(box,title), text;
    try{text=JSON.stringify(JSON.parse(data),null,2);}catch(e){text=data;}
    el(d,'pre',text);
  }
  function draw(host,t,extra){
    var open=host.open;host.textContent='';
    var list=logs().filter(function(r){return r.owner===t.id;});
    if(extra){list=list.filter(function(r){return r.id!==extra.id;});list.unshift(extra);}
    el(host,'summary','Activity'+(list.length?' · '+list.length:''));
    if(!list.length)el(host,'p','No recent requests for this take.','sub');
    list.forEach(function(r,i){
      var box=i?details(host,r.time+' · '+r.route):host;
      el(box,'strong',r.route+' · '+r.time);
      el(box,'p',r.files,'sub');
      el(box,'p',r.summary||r.prompt,'fixResult');
      el(box,'pre',r.steps.join('\n'));
      block(box,'Request data',r.input);
      block(box,'Editing instructions',r.rules);
      if(r.reply)block(box,'Agent reply',r.reply);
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
  function close(){
    var s=session;if(!s)return;
    session=null;clearTimeout(s.timeout);
    if(s.pending && s.pending.type==='review'){
      log(s.receipt,'Canceled before the response arrived.');
      try{post('cancel',{requestId:'quiet'+(++counter)});}catch(e){}
    }
    if(s.abort)s.abort();
  }
  function call(s,op,data,reply){
    if(session!==s)return;
    data.requestId='fix'+(++counter);
    if(JSON.stringify(data).length>148000 || (data.input && data.input.length>74000))return s.fail('Choose a shorter recording for review.');
    s.pending={id:data.requestId,type:op,done:reply};
    s.timeout=setTimeout(function(){
      if(session===s && s.pending && s.pending.id===data.requestId){
        s.pending=null;s.fail('No reply yet. Check the connection and try again.');
      }
    },op==='review'?120000:25000);
    try{post(op,data);}catch(e){clearTimeout(s.timeout);s.pending=null;s.fail('Account connection unavailable.');}
  }
  root.addEventListener('plan-result',function(event){
    var s=session,d=event.detail||{};
    if(!s || !s.pending || d.type!==s.pending.type || d.requestId!==s.pending.id || !document.body.contains(s.box))return;
    clearTimeout(s.timeout);var next=s.pending.done;s.pending=null;next(d);
  });
  function fileName(t){return t.title+' · '+String(t.extension||'wav').toUpperCase()+' · '+Number(t.audioLength||t.length||0).toFixed(2)+' s';}
  function makeLog(s,route,files,plan){
    return s.receipt={id:Date.now()+'-'+(++counter),time:new Date().toLocaleString(),owner:s.opts.take.id,route:route,
      files:files,input:plan.input,rules:plan.rules,prompt:s.opts.field.value,steps:[]};
  }
  function mount(host,opts){
    close();
    var s=session={opts:opts,box:host}, take=opts.take, ready=false, selected, account, models=[], model='', agent=false;
    var status=el(host,'p','','sub fixStatus');status.setAttribute('role','status');
    var privacy=el(host,'div',null,'fixSource');
    if(opts.audio)el(privacy,'strong',fileName(take));
    el(privacy,'small',opts.description);
    var attach, sharing, shareChoice, server, token, remember, audioPlan, shareOut;
    var controls=el(host,'div',null,'fixSubmit');
    var submit=button(controls,opts.id||'planRequest','Submit',send,'primary');
    var gear=button(controls,'fixSettings','',function(){settings.hidden=!settings.hidden;gear.setAttribute('aria-expanded',String(!settings.hidden));},'bare');
    gear.setAttribute('aria-label','Account and model settings');gear.setAttribute('aria-expanded','false');
    var icon=document.querySelector('#settings svg');if(icon)gear.appendChild(icon.cloneNode(true));
    var settings=el(host,'section',null,'fixPrefs');settings.hidden=true;
    var label=el(settings,'label','Model'), picker=el(label,'select');picker.id='fixModel';
    picker.onchange=function(){model=picker.value;put(modelKey,model);state();};
    var who=el(settings,'p','','sub');
    var connect=button(settings,'fixConnect','Manage account',manage,'bare');
    button(settings,'fixRefresh','Refresh connection',function(){lookup(true);},'bare').hidden=!(android||apple);
    if(opts.audio){
      var attachLabel=el(host,'label',null,'choice fixAttach');
      attach=el(attachLabel,'input');attach.type='checkbox';attach.id='fixAttach';
      el(attachLabel,'span','Attach recording');
      sharing=el(host,'div',null,'fixPrefs');sharing.hidden=true;
      el(sharing,'p','Plan sign-in accepts text only. Share your file and instructions with another app or send them to your own audio agent.','sub');
      var destination=el(sharing,'label','Send to');
      shareChoice=el(destination,'select');shareChoice.id='fixRoute';
      [['share','Another app'],['agent','My audio agent']].forEach(function(v){el(shareChoice,'option',v[1]).value=v[0];});
      var agentBox=el(sharing,'div');
      server=el(el(agentBox,'label','Agent URL'),'input');server.type='url';server.placeholder='https://…';server.id='fixUrl';server.value=get(agentKey);server.autocomplete='off';
      token=el(el(agentBox,'label','Agent access token (optional)'),'input');token.type='password';token.id='fixToken';token.autocomplete='off';
      el(agentBox,'p','Only enter a token for this service. Never paste a ChatGPT password or an OpenAI API key. Only the URL is remembered.','sub');
      shareOut=el(sharing,'div');
      el(shareOut,'p','Check both the file and the text in the other app before sending. Bring the JSON reply back here.','sub');
      var req=el(shareOut,'textarea');req.readOnly=true;req.setAttribute('aria-label','Instructions for other app');req.hidden=true;
      var copy=button(shareOut,'fixCopy','Copy instructions',function(){
        req.value=external(opts.plan());req.hidden=false;req.select();
        try{document.execCommand('copy');}catch(e){}
      },'bare');
      var reply=el(shareOut,'textarea',null,'planReply');reply.id='fixPaste';reply.placeholder='Paste the edit plan here';reply.setAttribute('aria-label','Paste edit plan');
      button(shareOut,'fixUse','Preview reply',function(){
        var plan=audioPlan||opts.plan();
        if(!s.receipt || s.receipt.route!=='Share sheet')makeLog(s,'Manual reply','No upload by Tabulate.',plan);
        apply(reply.value,plan);
      });
      shareChoice.onchange=function(){agent=shareChoice.value==='agent';agentBox.hidden=!agent;shareOut.hidden=agent;state();};
      attach.onchange=function(){if(inspect)inspect.open=false;sharing.hidden=!attach.checked;shareChoice.onchange();if(attach.checked)sharing.scrollIntoView({block:'nearest'});};
      shareChoice.onchange();
    }
    var inspect=details(host,'What will be sent?');
    inspect.ontoggle=function(){
      if(!inspect.open)return;
      while(inspect.children.length>1)inspect.removeChild(inspect.lastChild);
      var p=opts.plan();
      el(inspect,'p',attach && attach.checked?'Recording attached · '+fileName(take):'Files uploaded · None. The original stays on this device.','sub');
      block(inspect,'Request data',p.input);block(inspect,'Editing instructions',p.rules);
    };
    opts.field.addEventListener('input',function(){inspect.open=false;});
    var ledger=activity(host,take);
    var waiting=false;
    function state(){
      var raw=attach && attach.checked;
      var local=!(android||apple);
      submit.disabled=!!waiting || (!raw && !!s.pending);
      gear.disabled=!!waiting;
      if(attach)attach.disabled=!!waiting;
      label.hidden=!ready;
      if(waiting)return;
      submit.textContent=raw?(agent?'Send recording':'Share recording'):ready?'Submit':local?'Prepare request':s.pending?'Submit':'Connect account';
      status.className='sub fixStatus';
      status.textContent=raw?(agent?'File and instructions · confirm before upload':'Choose the receiving app.'):
        ready?((picker.options[picker.selectedIndex]||{}).text||model)+' · Uses plan limits':local?'Copy a request or attach the recording below.':
        s.pending?'Checking connection…':'Connect to submit a request.';
      privacy.lastChild.textContent=raw?'Full recording and written request':opts.description;
    }
    function fail(message){
      waiting=false;state();status.textContent=message;status.className='danger fixStatus';
      if(s.receipt){log(s.receipt,message);draw(ledger,take,s.receipt);}
    }
    s.fail=fail;
    function lookup(force){
      if(!android && !apple){state();return;}
      if(s.pending)return;
      ready=false;
      function loaded(d){
        selected=d.selected;account=(d.accounts||[])[selected];
        if(d.message){fail(d.message);return;}
        if(account && account.connected){
          models=d.textModels||[];
          if(d.type==='status' && (!models.length || force)){call(s,'textModels',{},loaded);state();return;}
          if(!models.length){fail('No compatible model was returned. Use settings to refresh.');return;}
          model=get(modelKey);
          if(!models.some(function(m){return m.slug===model;}))model=models[0].slug;
          picker.textContent='';
          models.forEach(function(m){el(picker,'option',m.display||m.slug).value=m.slug;});
          picker.value=model;who.textContent=account.email;ready=true;
        }
        state();
      }
      call(s,'status',{},loaded);state();
    }
    function manage(){
      if(!opts.field.value.trim()){
        opts.field.focus();fail('Describe the edit before opening the account dialog.');return;
      }
      var plan=opts.plan(), orig=plan.apply;
      plan.apply=function(value){
        var r=makeLog(s,'Account dialog','Files uploaded · None. Text only.',plan);
        r.reply=String(value).slice(0,32000);log(r,'Received an edit plan.');orig(value,r);
      };
      Account.open(opts.dialog,{plan:plan,notes:[]});
    }
    function progress(text){
      log(s.receipt,text);draw(ledger,take,s.receipt);status.textContent=text;
    }
    function apply(value,plan){
      s.receipt.reply=String(value).slice(0,32000);progress('Received an edit plan.');
      waiting=false;state();
      try{plan.apply(value,s.receipt);}catch(e){
        fail(e instanceof SyntaxError?'The agent did not return an edit plan. Look in Activity or try a different request.':e.message||'This edit is unavailable.');
      }
    }
    function external(p){return opts.field.value.trim()+'\n\n'+p.rules+'\n\n'+p.input;}
    function send(){
      if(waiting)return;
      if(!opts.field.value.trim()){opts.field.focus();fail('Describe the edit first.');return;}
      var plan=opts.plan();
      if(attach && attach.checked){
        var url='';
        if(agent){
          try{
            var parsed=new URL(server.value.trim());
            if(parsed.protocol!=='https:' || parsed.username || parsed.password || parsed.search || parsed.hash ||
              !/^[\w.-]+\.[a-z]{2,}$/i.test(parsed.hostname) || /\.(local|localhost|internal|test)$/i.test(parsed.hostname))throw Error();
            url=parsed.href;
          }catch(e){fail('Use the public HTTPS address of your audio agent, without a query or password.');return;}
          put(agentKey,url);
        }
        if(token.value.length>2048 || /[\r\n]/.test(token.value)){fail('Check your access token.');return;}
        audioPlan=plan;
        var r=makeLog(s,agent?new URL(url).hostname:'Share sheet','Selected · '+fileName(take)+' · Delivery unconfirmed',plan);
        waiting=true;state();progress('Preparing the recording on this device…');
        opts.audio({text:external(plan),url:url,token:agent?token.value:''},function(type,message){
          if(session!==s)return;
          if(type==='audioPlan'){
            r.files='Uploaded · '+fileName(take)+' · '+r.route;
            apply(message,plan);
          }else if(type==='error'){fail(message||'Could not send this recording.');}
          else {
            waiting=false;state();
            if(type==='audioCancel')r.files='Canceled · No delivery confirmed.';
            progress(message||'Sharing options opened. Delivery is unconfirmed.');
          }
        });
        return;
      }
      if(!ready)return manage();
      var r=makeLog(s,model,'Files uploaded · None. '+fileName(take)+' stays on this device.',plan);
      waiting=true;state();progress('Sending instructions and timing…');
      call(s,'review',{account:selected,email:account.email,model:model,instructions:plan.rules,input:plan.input},function(d){
        if(d.message || !d.result){fail(d.message||'The model returned no edit. Try again.');return;}
        apply(d.result,plan);
      });
    }
    lookup(false);
  }
  root.Smart={draw:draw,mount:mount,close:close,activity:activity,log:log,clear:clear};
}(window));
