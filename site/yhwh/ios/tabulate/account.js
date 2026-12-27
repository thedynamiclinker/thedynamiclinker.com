// Only the installed app can hold the loopback listener and the device key.
// Editing stays inside Smart fix. This panel manages sign-in only.
(function (window) {
  'use strict';
  var android = window.TabulatePlan;
  var apple = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.tabulatePlan;
  var serial = 0, active, pending, info, box, model = '';
  function append(tag, text, cls) {
    var el = document.createElement(tag);
    el.textContent = text || '';
    el.style.overflowWrap = 'anywhere';
    if (cls) el.className = cls;
    box.appendChild(el);
    return el;
  }
  function button(text, action, cls) {
    var b = append('button', text, cls);
    b.style.whiteSpace = 'normal';
    b.onclick = action;
    return b;
  }
  function reset() {
    box.textContent = '';
    var panel = document.getElementById('panel');
    if (panel) panel.scrollTop = 0;
  }
  function explain(){
    append('p',info && info.apiConnected?'Smart fix uses your saved OpenAI API key. Manage it in Smart fix settings.':'Smart fix uses a separate OpenAI API key. Manage it in Smart fix settings.','sub');
    var fix=document.getElementById('ask');
    if(fix && !document.getElementById('originalTrack').hidden)button('Open Smart fix',function(){fix.click();},'primary');
  }
  function call(op, data) {
    if (!box || !box.parentNode || (pending && op !== 'cancel')) return;
    data = data || {};
    pending = op;
    data.requestId = active = 'tab' + (++serial);
    reset();
    var msg = {login:'Finish sign-in in the browser, then return here.',
      textModels:'Looking up available models…', checkPlan:'Checking a live reply…', signOut:'Signing out…'};
    append('p',msg[op] || 'Checking account…').id = 'planProgress';
    if (op !== 'cancel' && op !== 'signOut') button('Cancel',function () { call('cancel'); });
    try {
      if (android) android.command(op, JSON.stringify(data));
      else apple.postMessage({op:op, data:data});
    } catch (e) {
      pending=null;active=null;
      reset();append('p','The account connection is unavailable.','danger');
      explain();
      button('Try again',function () { call('status'); });
    }
  }
  function choices(label, items, selected, action) {
    var group=append('label',label), sel=document.createElement('select');
    items.forEach(function (a) {
      var opt=document.createElement('option');
      opt.value=a.id;opt.textContent=a.label;sel.appendChild(opt);
    });
    sel.value=selected;
    sel.onchange=function () { action(sel.value); };
    group.appendChild(sel);
  }
  function render(message) {
    reset();
    var accounts = info.accounts || [], selected = info.selected, a = accounts[selected], models = info.textModels || [];
    if (message) append('p',message,'danger');
    explain();
    if (info.result && info.type === 'checkPlan') {
      append('p','Live reply verified.');
    }
    if (accounts.length > 1) {
      choices('Account',accounts.map(function (p,i){return {id:i,label:p.email};}),selected,function (id) {
        model='';call('select',{index:+id});
      });
    } else if (a) append('p',a.email);
    if (!a || !a.connected) {
      append('p','Sign in to manage your ChatGPT connection. This is optional.');
      button('Continue with ChatGPT',function () { call('login',{index:a?selected:-1,consent:!!(a && a.signedIn)}); },'primary');
    } else {
      if (!models.length) button('Load models',function () { call('textModels'); },'primary');
      else {
        if (!models.some(function (m) { return m.slug === model; })) model=models[0].slug;
        choices('Connection test model',models.map(function (m) {return {label:m.display || m.slug,id:m.slug};}),model,function (id) { model=id;try{localStorage.setItem('tabulate.model',id);}catch(ignore){} });
        button('Test connection',function () { call('checkPlan',{model:model}); });
        append('p','The test sends a random code, with no notes.','sub');
        button('Refresh models',function () { call('textModels'); });
      }
      button('Manage usage',function () { call('usage'); });
      button('Reconnect',function () { call('login',{index:selected}); });
    }
    if (a) {
      if (a.signedIn) button('Sign out',function () { model='';call('signOut'); });
      button('Add account',function () { call('login',{index:-1}); });
    }
  }
  window.addEventListener('plan-result',function (event) {
    var d=event.detail || {};
    if (!box || !document.body.contains(box) || !active || document.getElementById("shade").hidden) {pending=null; active=null;return;}
    if (d.type==='progress') {
      var label=document.getElementById('planProgress');
      if (label && pending==='login') label.textContent=d.message;
      return;
    }
    if (d.requestId !== active || d.type !== pending) return;
    pending=null;active=null;
    info=d;
    var a=(d.accounts || [])[d.selected];
    if (!d.message && a && a.connected && (d.type==='login' || d.type==='select' || d.type==='status') &&
        (!d.textModels || !d.textModels.length)) call('textModels');
    else render(d.message);
  });
  window.Account={open:function (dialog) {
    if (pending && box && !document.body.contains(box)) { pending=null; active=null; }
    var host=dialog('ChatGPT');
    box=document.createElement('div');
    host.appendChild(box);
    try{model=localStorage.getItem('tabulate.model')||'';}catch(ignore){}
    if (!android && !apple) {
      explain();
      return;
    }
    if (pending) {
      active=null;
      append('p','An account request is in progress.');
      button('Cancel request',function () { call('cancel'); });
      return;
    }
    info={};
    call('status');
  }};
}(window));
