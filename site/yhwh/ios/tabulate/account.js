// Only the installed app can hold the loopback listener and the device key.
// Editing stays inside Smart fix. This panel manages sign-in and score reviews.
(function (window) {
  'use strict';
  var android = window.TabulatePlan;
  var apple = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.tabulatePlan;
  var serial = 0, active, pending, info, part, box, model = '';
  var instructions = 'Review this one-part transcription from Tabulate. You have notes and timing only. ' +
    'Suggest tempo, rhythmic grouping, and up to three specific edits by note number. Explain uncertain guesses. ' +
    'For pitched music suggest a likely key and scale. For percussion discuss timing only. ' +
    'Give a short practical answer in plain text. Do not invent missing parts or claim to hear audio.';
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
  function promptData() {
    var percussion = part.mode === 'percussion';
    var rows = part.notes.map(function (n) {
      var row = [Math.round(1000*n.start), Math.round(1000*n.duration)];
      if (!percussion) row.push(Math.round(n.midi));
      return row;
    });
    return JSON.stringify({part:percussion ? 'percussion' : part.instrument && part.instrument !== 'auto' ? part.instrument : part.mode === 'guitar' ? 'guitar' : 'melody',
      bpm:Math.round(part.bpm || 120), columns:percussion ? ['onsetMs','lengthMs'] : ['onsetMs','lengthMs','midi'],
      events:rows});
  }
  function reset() {
    box.textContent = '';
    var panel = document.getElementById('panel');
    if (panel) panel.scrollTop = 0;
  }
  function backToEdit(primary) {
    if (typeof part.returnToEdit === 'function') {
      var resume=part.returnToEdit;
      button('Back to Smart fix',function () { resume(); },primary?'primary':'bare');
    }
  }
  function onDevice() {
    append('p','Smart fix can edit your recording right here on this device. Try “Make my taps sound like a hi-hat.”');
    backToEdit(true);
  }
  function call(op, data) {
    if (!box || !box.parentNode || (pending && op !== 'cancel')) return;
    data = data || {};
    pending = op;
    data.requestId = active = 'tab' + (++serial);
    reset();
    var msg = {login:'Finish sign-in in the browser, then return here.', review:'Reviewing notes…',
      textModels:'Looking up available models…', checkPlan:'Checking a live reply…', signOut:'Signing out…'};
    append('p',msg[op] || 'Checking account…').id = 'planProgress';
    if (op !== 'cancel' && op !== 'signOut') button('Cancel',function () { call('cancel'); });
    try {
      if (android) android.command(op, JSON.stringify(data));
      else apple.postMessage({op:op, data:data});
    } catch (e) {
      pending=null;active=null;
      reset();append('p','The account connection is unavailable.','danger');
      onDevice();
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
    if (info.result && info.type === 'review') {
      append('p','Review · suggestions only','sub');
      var review=String(info.result).trim();
      if (/\x60{3}json|\{\s*"[^"]+"\s*:|^\[\s*(?:\{|\[|")/i.test(review))
        review='No written review was returned. Try again or choose a different model.';
      append('p',review).style.whiteSpace='pre-wrap';
    } else if (info.result && info.type === 'checkPlan') {
      append('p','Live reply verified.');
    }
    if (accounts.length > 1) {
      choices('Account',accounts.map(function (p,i){return {id:i,label:p.email};}),selected,function (id) {
        model='';call('select',{index:+id});
      });
    } else if (a) append('p',a.email);
    if (!a || !a.connected) {
      append('p','Connect ChatGPT for Smart fix and score reviews. Connecting sends no music. You can keep working offline.');
      if (a && a.signedIn) append('p','Signed in. Approve plan access to request a review.');
      button('Continue with ChatGPT',function () { call('login',{index:a?selected:-1,consent:!!(a && a.signedIn)}); },'primary');
      backToEdit(false);
    } else {
      backToEdit(!!models.length);
      if (!models.length) button('Load models',function () { call('textModels'); },'primary');
      else {
        if (!models.some(function (m) { return m.slug === model; })) model=models[0].slug;
        choices('Model',models.map(function (m) {return {label:m.display || m.slug,id:m.slug};}),model,function (id) { model=id;try{Instruments.preference('tabulate.model',id);}catch(ignore){} });
        append('p',part.returnToEdit?'Smart fix sends your instructions and note data. Your recording stays on this device. Requests and tests can use plan limits or credits.':'Review sends timing, tempo and pitches for this part only. Audio and other takes stay on this device. Reviews and tests can use plan limits or credits.');
        if (!part.returnToEdit && part.notes.length) button('Send notes for review',function () {
          var input=promptData();
          if (input.length>74000) { render('Choose a shorter part for review.');return; }
          call('review',{account:selected,email:a.email,model:model,instructions:instructions,input:input});
        },'primary');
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
  window.Account={open:function (dialog,take) {
    if (pending && box && !document.body.contains(box)) { pending=null; active=null; }
    var host=dialog('ChatGPT');
    box=document.createElement('div');
    host.appendChild(box);
    part=take;
    try{model=Instruments.preference('tabulate.model')||'';}catch(ignore){}
    if (!android && !apple) {
      onDevice();
      if(window.BrowserAudio){
        append('p','To send a recording to OpenAI and get a finished WAV here, open Smart fix and choose Connect for full audio. Your API key is used only in this tab. Separate API and tool charges apply.','sub');
        var fix=document.getElementById('ask');
        if(fix && !fix.hidden && !fix.disabled && document.getElementById('original').getAttribute('data-saved')==='yes'){
          button('Open Smart fix',function(){fix.click();},'primary');
        }
      }else append('p','Full recording edits require a secure browser or the installed app.','sub');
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
