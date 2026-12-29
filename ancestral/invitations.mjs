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
  const invite=path==='/ancestral/invite/'||path==='/ancestral/invite';
  const download=path==='/ancestral/download/'||path==='/ancestral/download';
  const focused=[android,apple].includes(path)&&url.search===focus;
  if(!invite&&!download&&!focused)return null;
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
  const ua=request.headers.get('user-agent')||'';
  const platform=(request.headers.get('sec-ch-ua-platform')||'').replaceAll('"','');
  const isAndroid=/android|silk\/|kindle fire/i.test(ua)||/^android$/i.test(platform);
  // The old focused links still work. The Apple catalog itself is unchanged.
  if((focused&&path===android)||(download&&isAndroid))return page(request,install());
  // A Location without a fragment preserves the original invitation locally.
  // This also handles iPadOS in desktop mode without a fingerprinting script.
  const target=invite&&isAndroid?android+focus:browser;
  return new Response(null,{status:302,headers:{...headers,Location:target}});
}

function install() {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#183632">
<title>Get Ancestral for Android</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100svh;display:grid;place-items:center;padding:18px 12px;background:#183632;color:#482a26;font:16px/1.4 system-ui,sans-serif}
main{width:min(100%,440px);padding:clamp(16px,5vw,28px);background:#ffebbc;border:4px solid #412630;box-shadow:inset 0 0 0 3px #dfa757,0 6px 0 #102623}
header{display:flex;align-items:center;gap:14px;margin-bottom:18px}
img{image-rendering:pixelated;border-radius:10px}
h1,p{margin:0}h1{font:bold clamp(26px,7vw,34px)/1.1 Georgia,serif}
header p{font-size:14px;font-weight:650;color:#794028;margin-top:3px}
a,button{color:#16463f;font:inherit;font-weight:650;cursor:pointer;touch-action:manipulation}
a:focus-visible,button:focus-visible{outline:3px solid #bc491b;outline-offset:2px}
#install{display:block;padding:14px 6px;text-align:center;text-decoration:none;border:2px solid #412630;box-shadow:0 3px #412630;border-radius:6px;background:#24554a;color:#fff8e0;font-size:clamp(16px,4.5vw,19px)}
ol{list-style:none;margin:22px 0 15px;padding:0;counter-reset:step}
li{display:grid;grid-template-columns:25px 1fr;gap:10px;counter-increment:step}
li+li{margin-top:12px}
li::before{content:counter(step);background:#f8c968;border:1px solid #a85e26;border-radius:5px;height:24px;text-align:center;font-weight:700}
#invitation #open{display:block;padding:10px 2px;margin-top:8px;border:2px solid #19433b;border-radius:5px;background:#b3e5ce;text-decoration:none}
#code{display:block;font:bold clamp(30px,8vw,40px)/1.25 monospace;color:#1c5148;letter-spacing:.06em;margin-bottom:5px}
#invitation{background:#fff5d8;border:2px solid #d9a44b;padding:10px;margin-bottom:14px;text-align:center}
#copy{border:none;background:none;text-decoration:underline;min-height:44px}
#status{display:block;font-size:14px}
textarea{width:100%;font:14px monospace;padding:8px;margin-top:8px}
footer{border-top:1px solid #d6a462;display:flex;flex-wrap:wrap;justify-content:space-evenly;gap:0 14px;padding-top:7px}
footer a{display:flex;align-items:center;justify-content:center;min-height:44px;font-size:15px}
[hidden]{display:none!important}
</style></head><body>
<main><header><img width="60" height="60" alt="" src="/yhwh/icons/android-ancestral.png">
<div><h1>Ancestral</h1><p>Android phones and tablets</p></div></header>
<section id="invitation" hidden>
<strong id="code" hidden aria-label="Invitation code"></strong>
<p id="help"></p>
<button type="button" id="copy" hidden>Copy invitation</button>
<textarea readonly id="manual" rows="3" hidden aria-label="Invitation link"></textarea>
<small id="status" role="status"></small>
</section>
<a id="install" href="/yhwh/android/ancestral.apk" download="ancestral.apk">Download Ancestral APK</a>
<ol>
<li><span>Tap <b>Open</b> in the download notification. In Chrome, you can also tap <b>⋮ → Downloads → ancestral.apk</b>.</span></li>
<li><span>If Android asks, tap <b>Settings</b>, turn on <b>Allow from this source</b> for your browser, then go back.</span></li>
<li><span>Tap <b>Install</b> or <b>Update</b>, then <b>Open</b>.</span></li>
</ol>
<footer>
<a id="open" hidden>Open installed app</a>
<a id="web" href="${browser}">Open in browser</a>
</footer></main>
<script>
'use strict';
const el=id=>document.getElementById(id);
const role='(?:jason|mei|ramya|luna)', token='[0-9a-f]{32}';
const valid=new RegExp('^#(?:play='+token+'[.][0-9]{6}|code=[0-9]{6}|story='+role+'|join='+token+'|approve='+token+'[.]'+token+'|porch='+token+'[.][0-9a-f]{64}[.]'+role+'[.]'+role+')$');
const hash=valid.test(location.hash)?location.hash:'';
const link='https://ld0.org/ancestral/invite/'+hash;
el('web').hash=hash;
// A tap can open the installed app. Keep the link and the fallback fragment
// in the browser until then. Never attach the code to an APK download.
el('open').href='intent://ld0.org/ancestral/invite/'+hash+
  '#Intent;scheme=https;package=org.rootenterprise.ancestral;S.browser_fallback_url='+encodeURIComponent(el('web').href)+';end';
el('open').hidden=false;
if(hash.startsWith('#play=')||hash.startsWith('#code=')){
  el('invitation').append?.(el('open'));
}
if(location.hash)el('invitation').hidden=false;
if(hash.startsWith('#code=')||hash.startsWith('#play=')){
  const digits=hash.slice(-6);
  el('code').textContent=digits.slice(0,3)+' '+digits.slice(3);
  el('code').hidden=false;
  el('help').textContent=hash.startsWith('#play=')?'After installing, come back and tap Open installed app. You can also type this code in the first 10 minutes.':'After installing, open Ancestral and enter these six digits.';
}else if(hash){
  const approval=hash.startsWith('#approve=');
  el('help').textContent=approval?'Check the reply on the device that sent the invitation. Verify the sender in the original conversation.':
    'After installation, reopen your invitation or paste it into Enter code in Ancestral.';
  el('copy').hidden=false;
  if(approval)el('copy').textContent='Copy reply link';
  el('copy').onclick=async()=>{
    try{
      await navigator.clipboard.writeText(link);
      el('status').textContent='Copied. Paste the link into Enter code in Ancestral.';
    }catch{
      const box=el('manual');box.value=link;box.hidden=false;box.focus();box.select();
      el('status').textContent='Copy the selected link, then paste it into Ancestral.';
    }
  };
}else if(location.hash){
  el('help').textContent='This invitation looks incomplete. Open the full link from the original message.';
}
</script></body></html>`;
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
