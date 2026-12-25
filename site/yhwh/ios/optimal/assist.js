// Optional photo suggestions. The native bridge owns sign-in and network access.
// Treat model text as untrusted data. Only the settings below may reach the guide.
;(function(){
  'use strict';
  const modes={ink:'Pencil lines',tone:'Shaded drawing',color:'Color artwork'};
  const layouts={motif:'Single motif',stagger:'Staggered rows',tile:'Straight repeat',mirror:'Mirrored edges'};
  const prompt='Redraw the attached artwork as a flat, front-facing textile design. Preserve the original motifs, spacing and proportions. Remove camera perspective, shadows, folds, paper grain and fabric texture. Use crisp, closed shapes with two to six solid colors. If the design repeats, return one rectangular seamless repeat with matching opposite edges. For a single sketch, keep the whole motif with a clear margin. Return the image alone with no labels, mockup or watermark.';
  const noticeKey='optimal.chatgpt.plan.seen';
  let dismissed=false;
  function parse(text){
    const invalid=()=>{throw Error('The suggested settings were incomplete or invalid. Try another crop or model, or continue by hand.')};
    if(typeof text!=='string'||text.length>16000)invalid();
    const fence=text.trim().match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i);
    let a;
    try{a=JSON.parse(fence?fence[1]:text)}catch{invalid()}
    if(!a||typeof a!=='object'||Array.isArray(a))invalid();
    const clean=(s,max)=>{
      if(typeof s!=='string')invalid();
      s=s.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/g,' ').replace(/\s+/g,' ').trim();
      if(!s)invalid();
      return Array.from(s).slice(0,max).join('');
    };
    const {crop,mode,colors,faint,solid,layout}=a;
    if(!Array.isArray(crop)||crop.length!==4||!crop.every(n=>Number.isFinite(n)&&n>=0&&n<=1)||
       crop[2]-crop[0]<.02||crop[3]-crop[1]<.02||
       !Object.keys(modes).includes(mode)||!Object.keys(layouts).includes(layout)||
       !Number.isInteger(colors)||colors<2||colors>8||
       !Number.isFinite(faint)||faint<5||faint>90||!Number.isFinite(solid)||solid<40||solid>220||
       Math.round(faint)>=Math.round(solid))invalid();
    if(![a.warp,a.weft].every(s=>typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s)))invalid();
    const light=s=>[.21,.72,.07].reduce((sum,m,i)=>sum+m*parseInt(s.slice(1+i*2,3+i*2),16),0);
    let warp=a.warp.toUpperCase(),weft=a.weft.toUpperCase();
    if(light(warp)>light(weft))[warp,weft]=[weft,warp];
    if(light(weft)-light(warp)<12)invalid();
    return {name:clean(a.name,64),note:clean(a.note,220),crop,mode,colors,
      faint:Math.round(faint),solid:Math.round(solid),layout,warp,weft};
  }

  // Re-encode a fresh canvas. Camera metadata and the original are never sent.
  function prepare(source){
    const {width:w,height:h}=source;
    if(!w||!h)throw Error('Choose a photo first.');
    const s=Math.min(1,900/Math.max(w,h)),c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));
    const g=c.getContext('2d');
    g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
    g.imageSmoothingQuality='high';g.drawImage(source,0,0,c.width,c.height);
    const jpeg=c.toDataURL('image/jpeg',.85).split(',')[1];
    if(!jpeg?.startsWith('/9j/')||jpeg.length>2200000)throw Error('Try a smaller crop.');
    return {jpeg,c};
  }

  // Both connection tests show only the native bridge's verified public fields.
  function receipt(result,model){
    const r=JSON.parse(result);
    if(!model||r.model!==model||r.matched!==true||typeof r.model!=='string'||!Number.isSafeInteger(r.completedAt))throw Error();
    const details=['Live reply verified · '+r.model,new Date(r.completedAt).toISOString()];
    const counts=['input','output','total'].filter(k=>Number.isSafeInteger(r[k+'_tokens'])&&r[k+'_tokens']>=0)
      .map(k=>r[k+'_tokens']+' '+k);
    if(counts.length)details.push('Tokens · '+counts.join(' / '));
    if(typeof r.requestId==='string'&&/^[A-Za-z0-9_:-]{1,128}$/.test(r.requestId))details.push('Request · '+r.requestId);
    details.push('Billing source unknown. Check Optimal under Manage usage for credit activity.');
    return details.join('\n');
  }

  function mount(container,{read,apply}){
    const pane=document.createElement('details');
    pane.className='aiPane';
    pane.innerHTML='<summary>Ask AI for help <small>Optional</small></summary>'+
      '<div data-ai="direct">'+
        '<p>Ask ChatGPT about your crop, repeat and yarn colors. You decide what to apply.</p>'+
        '<div class="aiConnection" data-ai="connection">'+
          '<strong data-ai="state"></strong>'+
          '<p role="status" data-ai="status"></p>'+
          '<div data-ai="diagnostic" hidden><input data-ai="code" aria-label="Connection details" readonly>'+
          '<button class="link" data-ai="copyCode">Copy details</button></div>'+
          '<button class="link" data-ai="cancel" hidden>Cancel</button>'+
        '</div>'+
        '<div data-ai="accounts" hidden><label>ChatGPT account<select data-ai="account"></select></label>'+
          '<div class="aiRow"><button class="link" data-ai="add">Add account</button><button class="link" data-ai="signOut">Sign out</button></div></div>'+
        '<div data-ai="connect"><p data-ai="instructions"></p>'+
          '<button class="full deep" data-ai="login">Continue with ChatGPT</button></div>'+
        '<div data-ai="connected" hidden>'+
          '<button class="full deep" data-ai="reconnect" hidden>Reconnect ChatGPT</button>'+
          '<div class="aiIntro" data-ai="intro" hidden><span><strong>You’re using your ChatGPT plan</strong><br>Review limits and credits under Manage usage.</span><button data-ai="dismiss" class="link">Got it</button></div>'+
          '<label data-ai="modelLabel">Model<select data-ai="model"></select></label>'+
          '<button data-ai="models" class="full">Reload models</button>'+
          '<p>Send a smaller copy of this crop to OpenAI. This uses your ChatGPT plan limits and may use credits.</p>'+
          '<button class="full primary" data-ai="analyze">Send crop for suggestions</button>'+
        '</div>'+
        '<div class="aiRow"><button class="link" data-ai="usage">Manage usage and credits</button>'+
        '<button class="link" data-ai="check">Refresh sign-in</button></div>'+
        '<div class="aiTest" data-ai="testInfo" hidden>'+
          '<p>Send one random code to the selected model. Your crop stays here. This test may use credits.</p>'+
          '<button class="full" data-ai="test">Test connection</button>'+
          '<div role="status" data-ai="receipt" hidden></div>'+
        '</div>'+
        '<div class="aiPreview" data-ai="preview" hidden>'+
          '<h3 data-ai="name"></h3><p data-ai="settings"></p>'+
          '<canvas aria-label="Suggested crop" data-ai="crop"></canvas>'+
          '<div class="aiYarns"><span class="chip" data-ai="warp"></span><span data-ai="wLabel"></span>'+
          '<span class="chip" data-ai="weft"></span><span data-ai="fLabel"></span></div>'+
          '<p data-ai="note"></p><button class="full primary" data-ai="apply">Use these settings</button>'+
          '<button class="full link" data-ai="skip">Keep my settings</button>'+
        '</div>'+
      '</div>'+
      '<div class="aiOther"><h3>Redraw in another app</h3>'+
        '<p>Share your crop with an image app. If the instructions don’t appear there, copy and paste the prompt. Share the new image back to Optimal or save and import it.</p>'+
        '<button class="full" data-ai="share">Share crop and prompt</button>'+
        '<button class="link" data-ai="copy">Copy prompt</button>'+
        '<textarea aria-label="Redraw prompt" data-ai="prompt" readonly rows="5" hidden></textarea>'+
        '<p role="status" data-ai="feedback"></p>'+
      '</div>';
    for(const b of pane.querySelectorAll('button'))b.type='button';
    const el=k=>pane.querySelector('[data-ai="'+k+'"]');
    const status=s=>{el('status').textContent=s};
    const bridge=window.Plan;
    let active=true,pending='',selected=-1,connected=false,signedIn=false,unfinished=false,
        reconnect=false,modelError=false,shot=null,suggestion=null;
    el('direct').hidden=!bridge;
    el('prompt').value=prompt;
    if(!window.Native){
      el('share').textContent='Save crop as PNG';
      pane.querySelector('.aiOther p').textContent='Save your crop, then paste the prompt into an image app with the PNG. Import the new image into Optimal.';
    }
    try{dismissed=dismissed||localStorage.getItem(noticeKey)==='1'}catch{}
    function clearReceipt(){
      el('receipt').textContent='';
      el('receipt').hidden=true;
      delete el('receipt').dataset.result;
    }
    function clear(){
      shot=suggestion=null;el('preview').hidden=true;
      el('crop').width=1;el('crop').height=1;
    }
    function controls(){
      for(const b of el('direct').querySelectorAll('button,select')){
        b.disabled=!!pending&&!['cancel','dismiss'].includes(b.dataset.ai);
      }
      el('usage').classList.toggle('primary',false);
      el('cancel').hidden=!['analyze','login','models','checkPlan'].includes(pending);
      const login=pending==='login',needConsent=signedIn&&!connected;
      el('state').textContent=login?'Connecting to ChatGPT…':pending==='status'?'Checking connection…':
        connected?(reconnect?'ChatGPT needs a new sign-in':'ChatGPT connected'):
        needConsent?'Signed in · plan access off':unfinished?'Sign-in unfinished':'ChatGPT is optional';
      el('connection').classList.toggle('aiReady',connected&&!reconnect&&!login);
      el('signOut').hidden=!signedIn;
      el('connect').hidden=connected||login;
      el('connected').hidden=!connected||login;
      el('instructions').textContent=needConsent?'Allow Optimal to use your plan for suggestions. Review the permissions in your browser.':
        unfinished?'Your previous attempt stopped before you could finish. Retry with this saved account.':
        'Approve access in your browser, then come back here. Suggestions use your eligible plan or credits.';
      el('login').textContent=needConsent?'Enable plan access':unfinished?'Retry sign-in':'Continue with ChatGPT';
      el('check').hidden=!!pending;
      el('testInfo').hidden=!connected||reconnect||!el('model').value;
      el('test').textContent=pending==='checkPlan'?'Waiting for a live reply…':'Test connection';
      if(el('testInfo').hidden)clearReceipt();
      el('reconnect').hidden=!reconnect;
      el('intro').hidden=dismissed||!connected;
      el('modelLabel').hidden=reconnect||!el('model').length;
      el('models').hidden=reconnect||!!el('model').length&&!modelError||pending==='models';
      el('analyze').disabled=!!pending||reconnect||!el('model').value;
    }
    function details(d){
      const detail=[d?.stage,d?.reason].filter(t=>typeof t==='string'&&t.trim()).join(' · ').slice(0,200);
      el('diagnostic').hidden=!detail;
      el('code').value=detail;
      el('copyCode').textContent='Copy details';
    }
    function request(op,payload={}){
      if(!active||!bridge||pending&&op!=='cancel')return;
      if(op==='usage'){try{bridge.command('usage','{}')}catch{status('Open Usage in ChatGPT settings.')}return}
      if(['status','select','login','signOut','models','checkPlan'].includes(op))clearReceipt();
      if(op==='signOut'||op==='select'||op==='login'||op==='cancel'&&pending!=='checkPlan')clear();
      details();
      status(({checkPlan:'Sending one test code…',models:'Loading models…',login:'Finish sign-in in your browser. Return to Optimal after approval.',analyze:'Checking your crop…',cancel:'Canceled.'})[op]||'');
      pending=op==='cancel'?'':op;
      controls();
      if(op==='login'||op==='checkPlan')el('connection').scrollIntoView({block:'nearest'});
      try{bridge.command(op,JSON.stringify(payload))}
      catch{pending='';clear();controls();status('ChatGPT is unavailable. Continue by hand or use another app.')}
    }
    function preview(s){
      el('name').textContent=s.name;
      el('settings').textContent=modes[s.mode]+' · '+layouts[s.layout]+' · '+
        (s.mode==='color'?s.colors+' colors':'Cutoffs '+s.faint+' / '+s.solid);
      el('note').textContent=s.note;
      el('warp').style.backgroundColor=s.warp;el('wLabel').textContent='Warp '+s.warp;
      el('weft').style.backgroundColor=s.weft;el('fLabel').textContent='Weft '+s.weft;
      const canvas=el('crop'),{c}=shot,[l,t,r,b]=s.crop;
      const w=(r-l)*c.width,h=(b-t)*c.height;
      canvas.width=Math.max(1,Math.round(w));canvas.height=Math.max(1,Math.round(h));
      canvas.getContext('2d').drawImage(c,l*c.width,t*c.height,w,h,0,0,canvas.width,canvas.height);
      el('preview').hidden=false;
      if(pane.open)el('preview').scrollIntoView({block:'nearest'});
    }
    function receive({detail:d}){
      if(!active||!d||typeof d.type!=='string')return;
      if(d.type==='progress'){
        if(pending==='login'&&d.message)status(d.message);
        return;
      }
      if(d.type==='usage'){
        if(!pending&&d.message){details(d);status(d.message)}
        return;
      }
      // Late results after Cancel or leaving the page cannot change the draft.
      if(d.type!==pending&&d.type!=='cancel')return;
      if(pending&&d.type!==pending)return;
      pending='';
      const accounts=Array.isArray(d.accounts)?d.accounts:[];
      selected=Number.isInteger(d.selected)?d.selected:-1;
      connected=accounts[selected]?.connected===true;
      signedIn=connected||accounts[selected]?.signedIn===true;
      unfinished=!signedIn&&accounts[selected]?.pending===true;
      if(['status','select','login','signOut'].includes(d.type)){reconnect=false;modelError=false}
      const reason=[d.reason,d.message].join(' ');
      if(connected&&/\b401\b|sign in again|invalid_grant|renewing|unauthorized|token_expired|reconnect/i.test(reason))reconnect=true;
      if(d.type==='models')modelError=!!d.message;
      el('accounts').hidden=!accounts.length;
      el('account').replaceChildren(...accounts.map((a,i)=>new Option((i+1)+' · '+(a.email||'Account')+
        (a.connected?'':a.signedIn?' · plan off':a.pending?' · unfinished':' · signed out'),String(i))));
      el('account').value=String(selected);
      if(selected<0&&accounts.length)el('account').insertBefore(new Option('Choose a saved account','-1',true,true),el('account').firstChild).disabled=true;
      const current=el('model').value;
      const options=(Array.isArray(d.models)?d.models:[]).filter(m=>m&&typeof m.slug==='string'&&m.slug&&m.slug.length<=150);
      el('model').replaceChildren(...options.map(m=>new Option(m.display||m.slug,m.slug)));
      if(options.some(m=>m.slug===current))el('model').value=current;
      controls();details(d);status(reason.includes('subscription_sharing_usage_limit_exceeded')?
        'ChatGPT reached a plan or app limit. Review Manage usage before retrying. Credit use requires an eligible account, an available balance, 100% for Optimal and separate permission. Check automatic purchases first.':
        d.message||(d.type==='cancel'?'Canceled.':''));
      if(d.message||!connected){
        el('usage').classList.toggle('primary',/limits|429/.test(reason));
        if(!connected||d.type!=='checkPlan')clear();
        if(d.message&&pane.open)el('connection').scrollIntoView({block:'nearest'});
        return;
      }
      if(d.type==='checkPlan'){
        const result=el('receipt');
        try{
          result.textContent=receipt(d.result,el('model').value);
          result.dataset.result='passed';
        }catch{
          result.textContent='Could not verify the test reply. Check usage before retrying.';
        }
        result.hidden=false;
        if(pane.open)result.scrollIntoView({block:'nearest'});
        return;
      }
      if(d.type==='analyze'&&shot){
        try{suggestion=parse(d.result);preview(suggestion)}
        catch(err){clear();status(err.message)}
      }else if(d.type==='models'&&!options.length){
        status('No models available. Reload or use another account.');
      }else if(['login','select','signOut'].includes(d.type)||d.type==='status'&&pane.open){
        request('models');
      }
    }
    function resume(){
      // Native replays the result after a browser round-trip. Do not queue
      // status behind a pending login or repeat a request that sends an image.
      if(active&&pane.open&&pending==='login')el('connection').scrollIntoView({block:'nearest'});
    }
    pane.addEventListener('toggle',()=>{
      if(pane.open&&connected&&!pending&&!reconnect&&!modelError)request('models');
    });
    el('account').onchange=()=>el('account').value!=='-1'&&request('select',{index:Number(el('account').value)});
    el('model').onchange=()=>{clear();clearReceipt()};
    pane.addEventListener('click',async e=>{
      const b=e.target.closest('button[data-ai]');
      if(!active||!b||b.disabled)return;
      const op=b.dataset.ai;
      try{
        switch(op){
          case 'login':return request('login',signedIn&&!connected?{index:selected,consent:true}:{index:selected});
          case 'reconnect':return request('login',{index:selected});
          case 'add':return request('login',{index:-1});
          case 'check':return request('status');
          case 'test':
            if(!connected||reconnect||!el('model').value)return;
            return request('checkPlan',{model:el('model').value});
          case 'copyCode':{
            const field=el('code');field.focus();field.select();
            let copied=false;
            try{copied=document.execCommand('copy')}catch{}
            if(!copied)try{await navigator.clipboard.writeText(field.value);copied=true}catch{}
            b.textContent=copied?'Copied':'Tap Copy on the selected text';return;
          }
          case 'models':case 'signOut':case 'usage':case 'cancel':return request(op);
          case 'dismiss':
            dismissed=true;el('intro').hidden=true;
            try{localStorage.setItem(noticeKey,'1')}catch{}return;
          case 'analyze':
            if(!connected||!el('model').value)return;
            clear();shot=prepare(read());
            return request('analyze',{model:el('model').value,jpeg:shot.jpeg});
          case 'skip':clear();status('Your settings are unchanged.');return;
          case 'apply':{
            if(!suggestion||!shot)return;
            if(prepare(read()).jpeg!==shot.jpeg){
              clear();status('Your crop changed. Ask again to use the new crop.');return;
            }
            const settings=suggestion;
            clear();await apply(settings);
            if(active)status('Settings applied. Check the repeat before continuing.');return;
          }
          case 'share':{
            b.disabled=true;el('feedback').textContent='';
            const bytes=await IO.png(read());
            if(active)await IO.output('Photo.png','image/png',bytes,true,{assist:prompt});
            return;
          }
          case 'copy':{
            const field=el('prompt');
            field.hidden=false;field.focus();field.select();
            let copied=false;
            try{copied=document.execCommand('copy')}catch{}
            if(!copied)try{await navigator.clipboard.writeText(prompt);copied=true}catch{}
            field.hidden=copied;
            el('feedback').textContent=copied?'Prompt copied.':'Select the text and tap Copy.';return;
          }
        }
      }catch(err){
        const msg=err.message||'Try again or continue by hand.';
        if(op==='share'||op==='copy')el('feedback').textContent=msg;
        else{clear();status(msg)}
      }finally{if(op==='share')b.disabled=false}
    });
    container.appendChild(pane);
    window.addEventListener('plan-result',receive);
    window.addEventListener('plan-resume',resume);
    if(bridge)request('status');
    return ()=>{
      if(!active)return;
      active=false;
      window.removeEventListener('plan-result',receive);
      window.removeEventListener('plan-resume',resume);
      if(['models','analyze','login','checkPlan'].includes(pending))try{bridge.command('cancel','{}')}catch{}
      clear();pane.remove();
    };
  }
  const api={mount,parse,receipt};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else window.Assist=api;
})();
