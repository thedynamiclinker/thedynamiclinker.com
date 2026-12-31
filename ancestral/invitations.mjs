const android = '/yhwh/android/ancestral/';
const apple = '/yhwh/ios/';
const browser = '/yhwh/ios/ancestral/';
const focus = '?ancestral-invite=1';
const headers = {
  'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer',
  'X-Robots-Tag':'noindex, nofollow', 'X-Content-Type-Options':'nosniff',
  'Vary':'User-Agent, Sec-CH-UA-Platform',
};
function page(request, html) {
  const nonce = crypto.randomUUID().replaceAll('-','');
  const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; script-src 'self' 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
  return new Response(request.method==='HEAD'?null:html.replaceAll('<script>','<script nonce="'+nonce+'">'),
    {headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':policy}});
}
export function invitation(request,url) {
  const path=url.pathname;
  const invite=path==='/ancestral/invite/'||path==='/ancestral/invite';
  const download=path==='/ancestral/download/'||path==='/ancestral/download';
  const verify=path==='/ancestral/verify/'||path==='/ancestral/verify';
  const approve=path==='/ancestral/approve/'||path==='/ancestral/approve';
  const focused=[android,apple].includes(path)&&url.search===focus;
  if(!invite&&!download&&!focused&&!verify&&!approve)return null;
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
  if(verify)return page(request,confirmation());
  if(approve)return page(request,approval());
  const ua=request.headers.get('user-agent')||'';
  const platform=(request.headers.get('sec-ch-ua-platform')||'').replaceAll('"','');
  const isAndroid=/android|silk\/|kindle fire/i.test(ua)||/^android$/i.test(platform);
  if(focused?path===android:isAndroid)return page(request,install());
  // A redirect with no fragment would inherit the incoming legacy invitation.
  return new Response(null,{status:302,headers:{...headers,Location:browser+'#sign-in'}});
}

function screen(title,script,body) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<script>${script}</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#183632">
<title>${title} · Ancestral</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100svh;display:grid;place-items:center;padding:18px 12px;background:radial-gradient(ellipse at top,#30574d,#183632 70%);color:#482a26;font:16px/1.4 system-ui,sans-serif}
main{width:min(100%,440px);min-width:0;padding:clamp(16px,5vw,28px);background:#ffebbc;border:4px solid #412630;box-shadow:inset 0 0 0 3px #dfa757,0 6px 0 #102623}
header{display:flex;align-items:center;gap:14px;padding-bottom:16px;margin-bottom:20px;border-bottom:1px solid #d6a462}
img{image-rendering:pixelated;border-radius:10px}
h1,p{margin:0}h1,.name{font:bold clamp(26px,7vw,34px)/1.1 Georgia,serif}
#message{margin-top:12px}#confirm,#choices,#back{margin-top:22px}#choices{display:grid;gap:12px;overflow-wrap:anywhere}
header small{display:block;font-size:14px;font-weight:650;color:#794028;margin-top:3px}
a,button{color:#16463f;font:inherit;font-weight:650;cursor:pointer;touch-action:manipulation}
a:focus-visible,button:focus-visible{outline:3px solid #bc491b;outline-offset:2px}
.primary{display:block;width:100%;padding:14px 6px;text-align:center;text-decoration:none;border:2px solid #412630;box-shadow:0 3px #412630;border-radius:6px;background:#24554a;color:#fff8e0;font-size:clamp(16px,4.5vw,19px)}
.primary.secondary{background:#fff4d4;color:#16463f}
.primary:enabled:active,#install:active{transform:translateY(2px);box-shadow:0 1px #412630}
.primary:disabled{cursor:wait;opacity:.75}
ol{list-style:none;margin:22px 0 15px;padding:0;counter-reset:step}
li{display:grid;grid-template-columns:25px 1fr;gap:10px;counter-increment:step}
li+li{margin-top:12px}
li::before{content:counter(step);background:#f8c968;border:1px solid #a85e26;border-radius:5px;height:24px;text-align:center;font-weight:700}
footer{border-top:1px solid #d6a462;display:flex;flex-wrap:wrap;justify-content:space-evenly;gap:0 14px;padding-top:7px}
footer a{display:flex;align-items:center;justify-content:center;min-height:44px;font-size:15px}
[hidden]{display:none!important}
</style></head><body>
<main><header><img width="60" height="60" alt="" src="/yhwh/icons/android-ancestral.png">
<div><div class="name">Ancestral</div><small>${title}</small></div></header>
${body}</main></body></html>`;
}

function install() {
  return screen('Android phones and tablets',
    'if(location.hash)history.replaceState(null,"",location.pathname);',
    `<a class="primary" id="install" href="/yhwh/android/ancestral.apk" download="ancestral.apk">Download Ancestral APK</a>
<ol>
<li><span>Tap <b>Open</b> in the download notification. In Chrome, you can also tap <b>⋮ → Downloads → ancestral.apk</b>.</span></li>
<li><span>If Android asks, tap <b>Settings</b>, turn on <b>Allow from this source</b> for your browser, then go back.</span></li>
<li><span>Tap <b>Install</b> or <b>Update</b>, then <b>Open</b>.</span></li>
<li><span>Sign in with the email address or phone number your family used to invite you.</span></li>
</ol>
<footer><a href="${browser}">Open in browser</a></footer>`);
}

// Messaging apps can reuse a tab whose previous fragment was cleared.
// A second link to the same path won't fire DOMContentLoaded. Give it a
// fresh document, with the same fragment validation and preview safeguards.
const followNextLink=`window.addEventListener('hashchange',()=>{
    if(location.hash)location.reload();
  });`;

function approval() {
  // The short code identifies a request. Only a signed-in installation
  // can review one, and opening or previewing this page never approves it.
  const script=String.raw`(() => {
  'use strict';
  const code=/^#[0-9]{8}$/.test(location.hash)?location.hash.slice(1):'';
  history.replaceState(null,'',location.pathname);
  ${followNextLink}
  document.addEventListener('DOMContentLoaded',()=>{
    const get=id=>document.getElementById(id);
    const button=get('confirm'),choices=get('choices'),other=get('other'),back=get('back');
    const apple=/iPhone|iPad|iPod/i.test(navigator.userAgent)||/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
    const platform={ios:'iPhone or iPad',android:'Android',browser:'browser'};
    function show(title,message,action,run){
      get('heading').textContent=title;
      get('message').textContent=message;
      choices.replaceChildren();
      choices.hidden=true;
      button.className='primary';
      button.hidden=!action;
      button.disabled=false;
      button.textContent=action||'';
      button.onclick=run;
      other.hidden=true;
    }
    if(!code)return show('Incomplete link','Open the full request link or start again in Ancestral.');
    get('number').textContent=code;
    function session(){
      try{
        const joined=JSON.parse(localStorage.getItem('ancestral.joined-world.v1'));
        if(joined?.group==='home'&&/^[a-f0-9]{64}$/.test(joined.key))return joined.key;
      }catch{}
      try{
        const device=localStorage.getItem('ancestral.family-device.v1');
        if(/^[a-f0-9]{64}$/.test(device))return device;
      }catch{}
    }
    function useApp(expired=false){
      show(expired?'Request expired or unavailable':'Use a signed-in device',
        'On the phone where you play, open Ancestral → Invite → Help sign in. Tap the matching request or enter the number above. '+
        (expired?'If the request has expired, start again on the new device.':'If Help sign in is missing, update Ancestral on that phone.'));
      const host=location.hostname==='ld0.org'?'thedynamiclinker.com':'ld0.org';
      other.href='https://'+host+'/ancestral/approve/#'+code;
      other.textContent='Already signed in at '+host+'?';
      other.hidden=false;
    }
    const key=session();
    if(!key)return useApp();
    async function request(op,done,pairAs){
      if(button.disabled||location.hash)return;
      if(session()!==key)return useApp();
      button.disabled=true;
      for(const pick of choices.children)pick.disabled=true;
      try{
        const response=await fetch('${browser}api/together',{
          method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id:'0'.repeat(32),family:true,op,key,code,pairAs})
        });
        if([403,404,401].includes(response.status))return useApp();
        if(response.status===410)return useApp(true);
        if(response.status===429)return show('Please wait','Try the request link again in a few minutes.');
        if(response.status===200){
          const result=await response.json();
          if(session()!==key)return useApp();
          if(done(result))return;
        }
      }catch{}
      show('Couldn’t check this request','Check your connection and review the request again.','Review again',review);
    }
    function approved(result){
      if(result.confirmed!==true)return false;
      show('Sign-in confirmed','Return to Ancestral on the device where you started.');
      if(result.platform==='ios'&&apple||result.platform==='android'&&/Android|Silk/i.test(navigator.userAgent))back.hidden=false;
      return true;
    }
    function forward(result,contact){
      if(result.contact!==contact||!/^https:\/\/ld0\.org\/ancestral\/verify\/#[0-9a-f]{64}$/.test(result.link))return false;
      const email=contact.includes('@');
      if(!email&&!/^\+[1-9]\d{6,14}$/.test(contact))return false;
      const body=encodeURIComponent('Tap to sign in to Ancestral. Only open if you just asked to sign in. '+result.link);
      const draft=email?'mailto:'+encodeURIComponent(contact).replace('%40','@')+'?subject=Ancestral&body='+body:
        'sms:'+contact+(apple?'&':'?')+'body='+body;
      const compose=()=>{if(session()===key)location.href=draft;else useApp();};
      show('Send the message','Send only to '+contact+'. They must open the link to finish signing in.',email?'Reopen Mail':'Reopen Messages',compose);
      compose();
      return true;
    }
    function review(){
      return request('identity-review',({name,platform:device,action,contact,pairChoices})=>{
        if(!name||!Object.hasOwn(platform,device))return false;
        const title=name+' · '+platform[device];
        const own=action==='approve';
        if(!own&&(action!=='forward'||typeof contact!=='string'||!contact))return false;
        const mail=contact?.includes('@');
        const send=()=>request('identity-forward',result=>forward(result,contact));
        if(Array.isArray(pairChoices)&&pairChoices.length&&pairChoices.every(p=>
          typeof p?.id==='string'&&p.id&&typeof p.name==='string'&&p.name)){
          show(title,'Compare the numbers. Approve only if they match. Choose who will play on the new device.'+
            (own?'':' You can also send a link to '+contact+'.'),
            own?'':mail?'Email a link instead':'Text a link instead',own?null:send);
          button.className='primary secondary';
          for(const player of pairChoices){
            const pick=document.createElement('button');
            pick.type='button';
            pick.className='primary';
            pick.textContent='Approve '+player.name;
            pick.onclick=()=>{if(!choices.hidden&&!pick.disabled)return request('identity-approve',approved,player.id);};
            choices.append(pick);
          }
          choices.hidden=false;
        }else if(own){
          show(title,'Approve only if you started this sign-in and the code above matches the one on your other device.',
            'Approve sign-in',()=>request('identity-approve',approved));
        }else{
          show(title,'Send a sign-in link to '+contact+'.',mail?'Open Mail':'Open Messages',send);
        }
        return true;
      });
    }
    function visible(){
      if(document.prerendering||document.visibilityState==='hidden')return;
      document.removeEventListener('visibilitychange',visible);
      document.removeEventListener('prerenderingchange',visible);
      review();
    }
    document.addEventListener('visibilitychange',visible);
    document.addEventListener('prerenderingchange',visible);
    visible();
  });
})();`;
  return screen('Review a sign-in',script,`<section role="status" aria-atomic="true" style="overflow-wrap:anywhere">
<h1 id="heading">Checking request…</h1>
<p id="number" style="font:bold 30px/1.5 monospace;letter-spacing:.09em;color:#16463f"></p>
<p id="message"></p></section>
<div id="choices" hidden></div>
<button class="primary" id="confirm" type="button" hidden></button>
<a class="primary" id="other" style="margin-top:22px" hidden></a>
<a class="primary" id="back" href="ancestral-home://return/" hidden>Return to Ancestral</a>
<noscript><p>Open Invite → Help sign in in Ancestral on a signed-in device.</p></noscript>`);
}

function confirmation() {
  // Bare HTTP previews get no proof. Consume the fragment only once the
  // page is visible, never in a background preview or a speculative load.
  const script=`(() => {
  'use strict';
  let proof=/^#[0-9a-f]{64}$/.test(location.hash)?location.hash.slice(1):'';
  history.replaceState(null,'',location.pathname);
  ${followNextLink}
  document.addEventListener('DOMContentLoaded',()=>{
    const heading=document.getElementById('heading');
    const message=document.getElementById('message');
    const button=document.getElementById('confirm');
    const choices=document.getElementById('choices');
    let busy=false;
    function finish(title,text) {
      proof='';
      heading.textContent=title;
      message.textContent=text;
      button.hidden=true;
      choices.replaceChildren();
      choices.hidden=true;
    }
    function showChoices(options){
      heading.textContent='Who’s playing on this device?';
      message.textContent='Choose who to sign in on the device where you started.';
      button.hidden=true;
      choices.replaceChildren();
      for(const option of options){
        const pick=document.createElement('button');
        pick.className='primary';
        pick.textContent=option.name+(option.kind==='organizer'?' · Organizer':option.kind==='player'?' · Player':'');
        pick.onclick=()=>submit(option.id);
        choices.append(pick);
      }
      choices.hidden=false;
      busy=false;
    }
    if(!proof){
      finish('Incomplete link','Open the full link in the message you received, or ask for a new one in Ancestral.');
      return;
    }
    button.onclick=()=>submit();
    function openLink(){
      if(document.prerendering||document.visibilityState==='hidden')return;
      document.removeEventListener('visibilitychange',openLink);
      document.removeEventListener('prerenderingchange',openLink);
      submit();
    }
    document.addEventListener('visibilitychange',openLink);
    document.addEventListener('prerenderingchange',openLink);
    openLink();
    async function submit(choice){
      if(busy||!proof)return;
      busy=true;
      button.disabled=true;
      button.textContent='Confirming…';
      for(const pick of choices.children)pick.disabled=true;
      try {
        const response=await fetch('${browser}api/together',{
          method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id:'0'.repeat(32),family:true,op:'identity-confirm',key:proof,choice})
        });
        if(response.status===410){
          finish('This link has expired','Return to Ancestral and request a new sign-in link.');
          return;
        }
        if(response.status===200){
          const result=await response.json();
          if(result.confirmed===true){
            finish('Sign-in confirmed','Return to Ancestral on the device where you started.');
            const agent=navigator.userAgent;
            if(result.platform==='ios'&&(/iPhone|iPad|iPod/i.test(agent)||/Macintosh/.test(agent)&&navigator.maxTouchPoints>1)
              ||result.platform==='android'&&/Android|Silk/i.test(agent))
              document.getElementById('back').hidden=false;
            return;
          }
          if(Array.isArray(result.choices)&&result.choices.length>1)return showChoices(result.choices);
        }
      } catch {}
      heading.textContent='Couldn’t confirm sign-in';
      message.textContent='Check your connection and try again.';
      button.hidden=choices.children.length>0;
      button.textContent='Try again';
      button.disabled=false;
      busy=false;
      for(const pick of choices.children)pick.disabled=false;
    }
  });
})();`;
  return screen('Family sign-in',script,`<section role="status" aria-atomic="true">
<h1 id="heading">Signing you in…</h1>
<p id="message">Keep this page open for a moment.</p>
</section>
<button class="primary" id="confirm" type="button" hidden>Try again</button>
<a class="primary" id="back" href="ancestral-home://return/" hidden>Return to Ancestral</a>
<div id="choices" hidden></div>
<noscript><p>Enable JavaScript and reopen the link from your message to confirm sign-in.</p></noscript>`);
}

export async function appLinks(request,env) {
  // Preserve other games' associations, including the separately published TouchRis key.
  const asset=new URL('/yhwh/android/touchris-assetlinks.json',request.url);
  const reply=await env.ASSETS.fetch(new Request(asset));
  if(!reply.ok)return reply;
  const entries=await reply.json();
  entries.push({
    relation:['delegate_permission/common.handle_all_urls'],
    target:{namespace:'android_app',package_name:'org.rootenterprise.ancestral',
      sha256_cert_fingerprints:['E4:8D:D4:48:09:DB:B8:91:85:F9:23:E2:83:A4:10:52:B1:B0:F8:45:09:46:20:C1:C0:03:A2:15:53:8B:A5:11']}
  });
  return new Response(request.method==='HEAD'?null:JSON.stringify(entries),{headers:{
    'Content-Type':'application/json','Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'
  }});
}
