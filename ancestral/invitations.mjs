// An invitation travels only in the fragment. Never forward a ticket in a
// query string, report it to analytics or consume it on an SMS preview fetch.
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
  const entry=path==='/ancestral/invite/'||path==='/ancestral/invite';
  if(!entry && !([android,apple].includes(path)&&url.search===focus))return null;
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
  if(!entry)return page(request,store(path===apple));
  const ua=request.headers.get('user-agent')||'';
  const platform=(request.headers.get('sec-ch-ua-platform')||'').replaceAll('"','');
  let target=browser;
  if(/android|silk\/|kindle fire/i.test(ua)||/^android$/i.test(platform))target=android+focus;
  else if(/iPhone|iPod|iPad/i.test(ua)||/^iOS$/i.test(platform))target=apple+focus;
  // iPadOS can use the identical UA as a Mac. The touch signal is local.
  else if(/Macintosh/i.test(ua))return page(request,`<!doctype html><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Opening Ancestral</title>
    <script>location.replace((navigator.maxTouchPoints>1?'${apple+focus}':'${browser}')+location.hash)</script>
    <noscript>Open Ancestral and paste the original message into Enter code or link.</noscript>`);
  // A Location with no fragment inherits the original fragment in the browser.
  return new Response(null,{status:302,headers:{...headers,Location:target}});
}

// Focus the normal CEO or COO download URL on the invited game. Use the same
// signed APK and the same device-specific family installer as the full catalog.
function store(ios) {
  const device=ios?'iPhone &amp; iPad':'Android';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#183632">
<title>Ancestral · ${device}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;padding:22px 14px;background:#183632;color:#482a26;font:16px/1.45 system-ui,sans-serif}
main{width:min(100%,420px);padding:clamp(18px,5vw,32px);background:#ffebbc;border:4px solid #412630;box-shadow:inset 0 0 0 3px #dfa757,0 6px 0 #102623;text-align:center}
header{display:flex;align-items:center;justify-content:center;text-align:left;gap:15px;margin-bottom:22px}img{image-rendering:pixelated;border-radius:9px}
h1,h2,p{margin:0}h1{font:bold clamp(26px,7vw,34px)/1.1 Georgia,serif}h2{font:bold 22px/1.25 Georgia,serif}
header small{font-weight:700;color:#794028}p{margin:9px auto 15px;max-width:32ch}
a,button{color:#16463f;font:inherit;font-weight:650;cursor:pointer}a:focus-visible,button:focus-visible{outline:3px solid #bc491b;outline-offset:2px}
.btn{display:block;width:100%;text-decoration:none;margin-top:10px;border:2px solid #593629;box-shadow:0 2px #593629;padding:12px 6px;background:#fff6d7;border-radius:5px;min-height:48px}
.primary{background:#24554a;color:#fff8e0}small{display:block;font-size:14px;line-height:1.4}
#status,#ancestral-status{margin:10px 0}footer{margin-top:20px;font-size:14px}
textarea{width:100%;font:14px monospace;padding:8px;margin-top:8px} [hidden]{display:none!important}
</style></head><body>
<main><header><img width="64" height="64" alt="" src="/yhwh/icons/${ios?'ios':'android'}-ancestral.png">
<div><h1>Ancestral</h1><small>${device}</small></div></header>
<h2 id="title">You’re invited</h2>
<p id="help">Open the original message after installing, or copy the invitation and tap <b>Enter code or link</b> in Ancestral.</p>
${ios?`<a class="btn primary family-install" data-app="ancestral" id="install" href="/yhwh/ios/todo/">Set up iPhone or iPad</a>
<small id="ancestral-status" data-install-status="ancestral">Native installation needs family setup. You can also play in Safari.</small>`:
`<a class="btn primary" id="install" href="/yhwh/android/ancestral.apk" download="ancestral.apk">Download Ancestral for Android</a>`}
<div id="choices" hidden>
${ios?'<button class="btn" id="open">Copy and open installed app</button>':''}
<button class="btn" id="copy">Copy invitation</button>
<textarea readonly id="manual" rows="4" hidden aria-label="Invitation link"></textarea>
<small id="status" role="status"></small>
<a class="btn" id="web" href="${browser}">Continue in browser</a>
</div>
<footer><a href="${ios?apple:'/yhwh/android/mobile/'}">All ${device} apps</a></footer></main>
<script>
'use strict';
const el=id=>document.getElementById(id),hash=location.hash;
const role='(?:jason|mei|ramya|luna)', token='[0-9a-f]{32}';
const valid = new RegExp('^#(?:story='+role+'|join='+token+'|approve='+token+'[.]'+token+'|porch='+token+'[.][0-9a-f]{64}[.]'+role+'[.]'+role+')$');
if(valid.test(hash)){
  const approval=hash.startsWith('#approve=');
  if(approval){
    el('title').textContent='Check an invitation reply';
    el('help').textContent='Use the device and account that sent the invitation. Check the sender in your original conversation.';
    el('copy').textContent='Copy reply link';
  }
  // Keep the browser fallback on this origin so the existing device key is used.
  el('web').hash=hash;
  el('choices').hidden=false;
  const link='https://ld0.org/ancestral/invite/'+hash;
  async function copy(open){
    try {
      await navigator.clipboard.writeText(link);
      el('status').textContent='Copied. Paste it into Enter code or link in Ancestral.';
      if(open)location.href='ancestral-invite://paste';
    }catch{
      const box=el('manual');box.value=link;box.hidden=false;box.focus();box.select();
      el('status').textContent='Copy the selected link, then paste it into Ancestral.';
    }
  }
  el('copy').onclick=()=>copy(false);
  if(el('open'))el('open').onclick=()=>copy(true);
}else{
  el('title').textContent='Check your invitation';
  el('help').textContent='Open the full link from the original message, or paste that message into Ancestral.';
}
</script>
${ios?`<script src="/yhwh/ios/family-install.js"></script>
<script>
const install=el('install');
function label(){install.textContent=install.protocol==='itms-services:'?'Install Ancestral':'Set up iPhone or iPad';}
new MutationObserver(label).observe(install,{attributes:true,attributeFilter:['href']});label();
</script>`:''}
</body></html>`;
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
