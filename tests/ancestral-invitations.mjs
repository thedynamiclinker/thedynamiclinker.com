import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import worker from '../worker.mjs';
import alias from '../alias.mjs';

const home='https://thedynamiclinker.com',ld='https://ld0.org';
const verify='/ancestral/verify/',proof='abc01234'.repeat(8);
const invite='/ancestral/invite/',dest='?ancestral-invite=1';
const get=(path,agent,env={})=>worker.fetch(new Request(home+path,{headers:{'User-Agent':agent}}),env);
const download='/ancestral/download',browser='/yhwh/ios/ancestral/',android='/yhwh/android/ancestral/';
test('routes invitations, downloads and old Apple setup URLs without adding the invitation to Location',async t=>{
  t.mock.method(globalThis,'fetch',r=>worker.fetch(r,{}));
  const cases=[
    ['/yhwh/ios/'+dest,'iPhone',browser],
    ...['iPhone','iPad','Macintosh','Linux',''].flatMap(ua=>[invite,download,download+'/'].map(url=>[url,ua,browser]))
  ];
  for(const [entry,ua,path] of cases)for(const origin of [home,ld]){
    const req=new Request(origin+entry+'#code=034561',{headers:{'User-Agent':ua}});
    const r=origin===ld?await alias.fetch(req,{HUB_ORIGIN:home}):await worker.fetch(req,{});
    assert.equal(r.status,302);
    assert.equal(new URL(r.headers.get('location'),origin).href,origin+path+'#sign-in');
    assert.match(r.headers.get('Cache-Control'),/no-store/);
  }
  for(const path of [invite,download,verify]){
    assert.equal((await worker.fetch(new Request(home+path,{method:'POST'}),{})).status,405);
  }
});
test('Android and Fire tablets get a single direct APK download and browser fallback',async()=>{
  const env={ASSETS:{fetch:async()=>new Response('normal catalog')}};
  for(const path of [android,'/yhwh/ios/'])assert.equal(await (await get(path,'',env)).text(),'normal catalog');
  for(const path of [download,download+'/',invite,'/ancestral/invite',android+dest]){
    for(const headers of [{'User-Agent':'Android 15'},{'User-Agent':'Silk/3.0'},{'Sec-CH-UA-Platform':'"Android"'}]){
      const r=await worker.fetch(new Request(home+path+'#code=034561',{headers}),{});
      assert.equal(r.status,200);
      assert.equal(r.headers.get('referrer-policy'),'no-referrer');
      const body=await r.text();
      assert.equal(body.match(/href="\/yhwh\/android\/ancestral\.apk"/g)?.length,1);
      for(const text of ['Download Ancestral APK','Downloads → ancestral.apk','Allow from this source','Open in browser','email address or phone number'])
        assert.ok(body.includes(text),text);
      assert.doesNotMatch(body,/family-install|itms-services|localStorage|034561|intent:|Open installed app|clipboard|Invitation code|textarea|#code|#play/);
      assert.match(r.headers.get('content-security-policy'),/nonce-/);
    }
  }
  const r=await worker.fetch(new Request(home+download,{method:'HEAD',headers:{'User-Agent':'Android'}}),{});
  assert.equal(r.status,200);
  assert.equal(await r.text(),'');
});
function runPage(html,pathname,hash,replies=[],hidden=false,storage={},hostname='ld0.org') {
  const events={};
  const fields={back:{hidden:true},heading:{},message:{},confirm:{hidden:true},number:{},other:{hidden:true},
    choices:{hidden:true,children:[],replaceChildren(){this.children=[];},append(element){this.children.push(element);}}};
  const reloads=[];
  const location={pathname,hash,hostname,reload(){reloads.push(this.hash);}};
  const window={addEventListener(event,handler){events[event]=handler;}};
  const localStorage={getItem:name=>storage[name]??null};
  const history={replaceState(state,title,path){
    assert.equal(state,null);
    assert.equal(path,pathname);
    location.hash='';
  }};
  const document={
    visibilityState:hidden?'hidden':'visible',
    removeEventListener(event){delete events[event];},
    getElementById:id=>fields[id],
    createElement:tag=>{assert.equal(tag,'button');return {};},
    addEventListener(event,handler){
      if(event!=='DOMContentLoaded'){events[event]=handler;return;}
      assert.equal(location.hash,'','strip the fragment before rendering');
      handler();
    }
  };
  const calls=[];
  const fetch=async (path,options)=>{
    calls.push({path,...options});
    const reply=replies.shift();
    if(!reply)throw Error('offline');
    return reply;
  };
  const source=html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
  runInNewContext(source,{window,document,history,location,fetch,localStorage,navigator:{userAgent:'iPhone'}});
  assert.equal(location.hash,'');
  return {...fields,calls,location,reloads,navigate(hash){location.hash=hash;events.hashchange?.();},
    show(){document.visibilityState='visible';events.visibilitychange?.();}};
}
test('Android clears old invitation fragments before rendering',async()=>{
  const html=await (await get(download,'Android')).text();
  for(const hash of ['#code=034561','#play='+'e'.repeat(32)+'.034561','#story=luna','#'+proof,'']){
    runPage(html,download,hash);
  }
});
test('sign-in links have a private, uncached page and reject malformed proofs',async()=>{
  for(const path of [verify,'/ancestral/verify']){
    const head=await worker.fetch(new Request(home+path,{method:'HEAD'}),{});
    assert.equal(head.status,200);
    assert.equal(await head.text(),'');
    const response=await get(path+'#'+proof,'Android');
    assert.equal(response.status,200);
    assert.equal(response.headers.get('referrer-policy'),'no-referrer');
    assert.match(response.headers.get('cache-control'),/no-store/);
    const html=await response.text();
    assert.ok(!html.includes(proof));
    assert.doesNotMatch(html,/localStorage|sessionStorage|clipboard|intent:|#play|#code/);
    const csp=response.headers.get('content-security-policy');
    const nonce=html.match(/<script nonce="([^"]+)">/)[1];
    for(const rule of ["'nonce-"+nonce+"'", "frame-ancestors 'none'", "connect-src 'self'","form-action 'none'"]){
      assert.ok(csp.includes(rule),rule);
    }
    assert.match(html,/hidden>Try again<\/button>/);
    for(const hash of ['', '#code=123456', '#'+proof.slice(1), '#'+proof+'a', '#'+proof.toUpperCase(), '#'+proof+'?user=abc']){
      const {confirm,heading,calls}=runPage(html,path,hash);
      assert.equal(calls.length,0);
      assert.equal(confirm.hidden,true);
      assert.equal(confirm.onclick,undefined);
      assert.match(heading.textContent,/Incomplete/);
    }
  }
});
const settle=()=>new Promise(done=>setImmediate(done));
const approval='/ancestral/approve/',code='01234567';
const playerSlot='ancestral.joined-world.v1',deviceSlot='ancestral.family-device.v1';
const signedIn=()=>({[playerSlot]:JSON.stringify({group:'home',role:'ramya',key:'1'.repeat(64)}),[deviceSlot]:'2'.repeat(64)});
const review=()=>Response.json({action:'approve',name:'Ramya',platform:'ios'});
test('A second link in the same tab replaces an expired verification or approval with the new request',async()=>{
  for(const [path,first,next,op] of [[verify,proof,'e'.repeat(64),'identity-confirm'],
      [approval,code,'87654321','identity-review']]){
    const html=await (await get(path,'iPhone')).text();
    const old=runPage(html,path,'#'+first,[new Response(null,{status:410})],false,signedIn());
    await settle();
    assert.match(old.heading.textContent,/expired/);
    old.navigate('');
    assert.deepEqual(old.reloads,[]);
    old.navigate('#'+next);
    assert.deepEqual(old.reloads,['#'+next]);
    assert.equal(old.calls.length,1);
    const fresh=runPage(html,path,old.reloads[0],[path===verify?Response.json({confirmed:true}):review()],true,signedIn());
    assert.equal(fresh.location.hash,'');
    assert.equal(fresh.calls.length,0);
    fresh.show();
    await settle();
    assert.equal(fresh.calls.length,1);
    const body=JSON.parse(fresh.calls[0].body);
    assert.equal(body.op,op);
    assert.equal(path===verify?body.key:body.code,next);
    assert.equal(fresh.confirm.hidden,path===verify);
    assert.deepEqual(fresh.reloads,[]);
  }
});
test('approval pages clear the code, reject malformed requests and never embed a credential',async()=>{
  for(const path of [approval,'/ancestral/approve']){
    assert.equal((await worker.fetch(new Request(home+path,{method:'POST'}),{})).status,405);
    assert.equal(await (await worker.fetch(new Request(home+path,{method:'HEAD'}),{})).text(),'');
    const response=await get(path+'#'+code,'iPhone');
    assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control'),/no-store/);
    assert.equal(response.headers.get('referrer-policy'),'no-referrer');
    assert.match(response.headers.get('content-security-policy'),/nonce-.*connect-src 'self'.*frame-ancestors 'none'/);
    const html=await response.text();
    assert.ok(!html.includes(code));
    for(const hash of ['','#1234567','#123456789','#'+proof,'#'+code+'?name=x']){
      const p=runPage(html,path,hash,[],false,signedIn());
      assert.equal(p.calls.length,0);
      assert.equal(p.confirm.hidden,true);
      assert.match(p.heading.textContent,/Incomplete/);
    }
  }
});
test('only a deliberate tap approves the reviewed request on the same signed-in account',async()=>{
  const html=await (await get(approval,'iPhone')).text();
  const p=runPage(html,approval,'#'+code,[review(),Response.json({confirmed:true,platform:'ios'})],true,signedIn());
  assert.equal(p.calls.length,0);
  p.show();p.show();
  await settle();
  assert.equal(p.calls.length,1);
  assert.equal(p.number.textContent,code);
  assert.match(p.heading.textContent,/Ramya.*iPhone/);
  assert.match(p.message.textContent,/only if you started.*matches/);
  assert.equal(p.confirm.hidden,false);
  await Promise.all([p.confirm.onclick(),p.confirm.onclick()]);
  assert.equal(p.calls.length,2);
  for(const [i,req] of p.calls.entries()){
    assert.equal(req.path,browser+'api/together');
    assert.equal(req.method,'POST');
    assert.equal(req.credentials,'omit');
    assert.equal(req.redirect,'error');
    assert.equal(req.cache,'no-store');
    assert.deepEqual(JSON.parse(req.body),{id:'0'.repeat(32),family:true,op:i?'identity-approve':'identity-review',key:'1'.repeat(64),code});
  }
  assert.match(p.heading.textContent,/confirmed/);
  assert.equal(p.confirm.hidden,true);
  assert.equal(p.back.hidden,false);
});
test('unlinked browsers can switch hosts or enter the code in Invite, stale sessions cannot approve',async()=>{
  const html=await (await get(approval,'iPhone')).text();
  for(const [storage,host,expected] of [[{},ld,home],[signedIn(),home,ld]]){
    const p=runPage(html,approval,'#'+code,[new Response(null,{status:403})],false,storage,new URL(host).hostname);
    await settle();
    assert.equal(p.calls.length,host===ld?0:1);
    assert.equal(p.confirm.hidden,true);
    assert.match(p.message.textContent,/Invite → Help sign in/);
    assert.equal(p.other.hidden,false);
    assert.equal(p.other.href,expected+approval+'#'+code);
  }
  const storage=signedIn();
  const p=runPage(html,approval,'#'+code,[review()],false,storage);
  await settle();
  delete storage[playerSlot];
  await p.confirm.onclick();
  assert.equal(p.calls.length,1);
  assert.equal(p.confirm.hidden,true);
  assert.equal(p.other.hidden,false);
});
const pairChoices=[{name:'Ramya',id:'a'.repeat(32)},{name:'Luna',id:'b'.repeat(32)}];
const helperReview=(contact,choices=pairChoices)=>Response.json({action:'forward',platform:'ios',contact,
  name:choices.map(p=>p.name).join(' / '),pairChoices:choices});
test('A helper can approve a specific player in one tap without opening Mail or Messages',async()=>{
  const html=await (await get(approval,'iPhone')).text();
  for(const players of [pairChoices.slice(0,1),pairChoices]){
    const p=runPage(html,approval,'#'+code,[
      helperReview('+12025550123',players),Response.json({confirmed:true})
    ],false,signedIn());
    await settle();
    assert.equal(p.calls.length,1);
    assert.equal(p.number.textContent,code);
    assert.match(p.message.textContent,/Approve only if they match/);
    assert.deepEqual(p.choices.children.map(b=>b.textContent),players.map(p=>'Approve '+p.name));
    const pick=p.choices.children.at(-1);
    await Promise.all([pick.onclick(),p.choices.children[0].onclick(),p.confirm.onclick()]);
    assert.equal(p.calls.length,2);
    assert.deepEqual(JSON.parse(p.calls[1].body),{id:'0'.repeat(32),family:true,op:'identity-approve',
      key:'1'.repeat(64),code,pairAs:players.at(-1).id});
    assert.match(p.heading.textContent,/Sign-in confirmed/);
    assert.equal(p.choices.hidden,true);
    assert.equal(p.confirm.hidden,true);
    assert.equal(p.location.href,undefined);
    await pick.onclick();
    assert.equal(p.calls.length,2);
  }
});
test('Changing accounts or expiring a request clears helper choices without sending anything',async()=>{
  const html=await (await get(approval,'iPhone')).text();
  for(const changed of [true,false]){
    const storage=signedIn();
    const p=runPage(html,approval,'#'+code,[helperReview('friend@example.org'),
      new Response(null,{status:410})],false,storage);
    await settle();
    if(changed)delete storage[playerSlot];
    await p.choices.children[0].onclick();
    assert.equal(p.calls.length,changed?1:2);
    assert.equal(p.choices.children.length,0);
    assert.equal(p.confirm.hidden,true);
    assert.equal(p.location.href,undefined);
    assert.match(p.heading.textContent,changed?/signed-in device/:/expired/);
  }
});
test('The secondary link opens a draft without approving any character',async()=>{
  const html=await (await get(approval,'iPhone')).text(),link=ld+verify+'#'+proof;
  for(const contact of ['friend@example.org','+12025550123']){
    const p=runPage(html,approval,'#'+code,[helperReview(contact),Response.json({contact,link})],false,signedIn());
    await settle();
    assert.equal(p.confirm.className,'primary secondary');
    assert.equal(p.confirm.textContent,contact.includes('@')?'Email a link instead':'Text a link instead');
    const old=p.choices.children[0];
    await p.confirm.onclick();
    await old.onclick();
    assert.equal(p.calls.length,2);
    const body=JSON.parse(p.calls[1].body);
    assert.equal(body.op,'identity-forward');
    assert.equal(body.pairAs,undefined);
    assert.equal(p.choices.hidden,true);
    assert.ok(decodeURIComponent(p.location.href).includes(link));
  }
});
test('forwarding uses only a reviewed destination, opens a draft once tapped, and never approves',async()=>{
  const html=await (await get(approval,'iPhone')).text(),link=ld+verify+'#'+proof;
  for(const contact of ['friend+one@example.org','+12025550123']){
    const p=runPage(html,approval,'#'+code,[
      Response.json({action:'forward',name:'Friend',platform:'browser',contact}),Response.json({contact,link})
    ],false,{[deviceSlot]:'2'.repeat(64)});
    await settle();
    assert.ok(p.message.textContent.includes(contact));
    assert.equal(p.calls.length,1);
    assert.equal(JSON.parse(p.calls[0].body).key,'2'.repeat(64));
    assert.equal(p.location.href,undefined);
    await p.confirm.onclick();
    assert.equal(JSON.parse(p.calls[1].body).op,'identity-forward');
    assert.ok(p.location.href.startsWith(contact.includes('@')?'mailto:friend%2Bone@example.org?':'sms:'+contact+'&'));
    assert.ok(decodeURIComponent(p.location.href).includes(link));
    assert.ok(!p.location.href.includes('2'.repeat(64)));
    p.confirm.onclick();
    assert.equal(p.calls.length,2);
  }
  const q=runPage(html,approval,'#'+code,[
    Response.json({action:'forward',name:'Friend',platform:'android',contact:'+12025550123'}),
    Response.json({contact:'+12025550124',link}),new Response(null,{status:410})
  ],false,signedIn());
  await settle();
  await q.confirm.onclick();
  assert.equal(q.location.href,undefined);
  await q.confirm.onclick();
  assert.equal(JSON.parse(q.calls[2].body).op,'identity-review');
  assert.match(q.heading.textContent,/expired/);
  assert.equal(q.confirm.hidden,true);
});
test('previews stay inert until visible and the native return link has no credential',async()=>{
  const html=await (await get(verify,'iPhone')).text();
  const page=runPage(html,verify,'#'+proof,[Response.json({confirmed:true,platform:'ios'})],true);
  assert.equal(page.calls.length,0);
  page.show();page.show();
  await settle();
  assert.equal(page.calls.length,1);
  assert.equal(page.back.hidden,false);
  assert.ok(html.includes('href="ancestral-home://return/"'));
});
test('opening the link confirms once with a private same-origin POST',async()=>{
  const html=await (await get(verify,'iPhone')).text();
  const {calls,confirm,heading,message}=runPage(html,verify,'#'+proof,[Response.json({confirmed:true})]);
  assert.equal(confirm.hidden,true);
  await settle();
  assert.equal(calls.length,1);
  const req=calls[0];
  assert.equal(req.path,browser+'api/together');
  assert.equal(req.method,'POST');
  assert.equal(req.headers['Content-Type'],'application/json');
  assert.equal(req.credentials,'omit');
  assert.equal(req.redirect,'error');
  assert.equal(req.cache,'no-store');
  assert.deepEqual(JSON.parse(req.body),{id:'0'.repeat(32),family:true,op:'identity-confirm',key:proof});
  assert.match(heading.textContent,/Sign-in confirmed/);
  assert.match(message.textContent,/device where you started/);
  assert.equal(confirm.hidden,true);
  await confirm.onclick();
  assert.equal(calls.length,1);
});
test('failed confirmations allow manual retry until the link expires',async()=>{
  const html=await (await get(verify,'Android')).text();
  const replies=[null,new Response('unavailable',{status:503}),Response.json({confirmed:false}),new Response(null,{status:410})];
  const {confirm,heading,message,calls}=runPage(html,verify,'#'+proof,replies);
  for(let i=1;i<=3;i++){
    if(i===1)await settle();else await confirm.onclick();
    assert.equal(confirm.disabled,false);
    assert.equal(confirm.hidden,false);
    assert.match(message.textContent,/try again/);
    assert.equal(calls.length,i);
  }
  await confirm.onclick();
  assert.equal(confirm.hidden,true);
  assert.match(heading.textContent,/expired/);
  await confirm.onclick();
  assert.equal(calls.length,4);
});
test('preserve existing App Links and publish the current Ancestral signer',async()=>{
  const existing={target:{package_name:'org.ld0.lanternduel'}};
  const r=await get('/.well-known/assetlinks.json','',{ASSETS:{fetch:async req=>{
    assert.equal(new URL(req.url).pathname,'/yhwh/android/touchris-assetlinks.json');
    return Response.json([existing]);
  }}});
  const [old,game]=await r.json();
  assert.deepEqual(old,existing);
  assert.equal(game.target.package_name,'org.rootenterprise.ancestral');
  assert.equal(game.target.sha256_cert_fingerprints[0].toLowerCase().replaceAll(':',''),
      'e48dd44809dbb89185f923e283a41052b1b0f845094620c1c003a215538ba511');
});

test('Only the link holder can select a shared character, and a second tap cannot submit twice',async()=>{
  const html=await (await get(verify,'iPhone')).text();
  const options=[{name:'Luna',id:'a'.repeat(32),kind:'family'},{name:'Jason',id:'b'.repeat(32),kind:'organizer'}];
  const {confirm,choices,heading,calls}=runPage(html,verify,'#'+proof,[
    Response.json({choices:options}),null,Response.json({confirmed:true})
  ]);
  assert.equal(choices.hidden,true);
  await settle();
  assert.equal(confirm.hidden,true);
  assert.equal(choices.hidden,false);
  assert.match(heading.textContent,/Who’s playing/);
  const [first,second]=choices.children;
  assert.equal(first.textContent,'Luna');
  assert.equal(second.textContent,'Jason · Organizer');
  assert.equal(calls.length,1);
  await first.onclick();
  assert.equal(first.disabled,false);
  assert.equal(second.disabled,false);
  await Promise.all([first.onclick(),second.onclick()]);
  assert.equal(calls.length,3);
  assert.deepEqual(JSON.parse(calls.at(-1).body),{id:'0'.repeat(32),family:true,op:'identity-confirm',key:proof,choice:options[0].id});
  assert.match(heading.textContent,/Sign-in confirmed/);
  assert.equal(choices.hidden,true);
  assert.equal(choices.children.length,0);
  await second.onclick();
  assert.equal(calls.length,3);
});

test('Organizer approval in a signed-in browser has no default for a shared destination',async()=>{
  const html=await (await get(approval,'Android')).text();
  const p=runPage(html,approval,'#'+code,[Response.json({action:'approve',platform:'android',
    name:'Luna / Jason · Organizer',pairChoices:[{name:'Luna',id:'1'.repeat(32)},
      {name:'Jason · Organizer',id:'2'.repeat(32)}]}),Response.json({confirmed:true})],false,signedIn());
  await settle();
  assert.equal(p.confirm.hidden,true);
  assert.deepEqual(p.choices.children.map(b=>b.textContent),['Approve Luna','Approve Jason · Organizer']);
  await p.choices.children[0].onclick();
  assert.equal(JSON.parse(p.calls[1].body).pairAs,'1'.repeat(32));
  assert.match(p.heading.textContent,/Sign-in confirmed/);
});
