import {porch} from './trust-fixture.mjs';
import {link} from './trust-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch} from '../ancestral/porch.mjs';

const j='1'.repeat(64),m='2'.repeat(64),r='3'.repeat(64),visitor='4'.repeat(64),other='5'.repeat(64);
const digest=s=>createHash('sha256').update(s).digest('hex');
const phone={mei:'+12025550112',ramya:'+12025550113'};
function fixture(t){
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,28)});
  const stores=new Map(),objects=new Map(),wake=[],requests=[];
  let seq=0;
  // Never reach a real notification service, even if a test fails.
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    requests.push({url,init});
    return new Response(null,{status:url.endsWith('expired')?410:201});
  });
  function room(name){
    if(!objects.has(name)){
      if(!stores.has(name))stores.set(name,new Map());
      const store=stores.get(name);
      let lock=Promise.resolve();
      const ctx={blockConcurrencyWhile:f=>lock=lock.then(f),waitUntil:task=>wake.push(task),storage:{
        get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v)),
        delete:k=>store.delete(k),setAlarm:at=>store.set('alarm',at),
        list:({prefix,startAfter='',limit})=>new Map([...store].sort().filter(([k])=>k.startsWith(prefix)&&k>startAfter).slice(0,limit))
      }};
      const object=new AncestralPorch(ctx,env);
      objects.set(name,{fetch:async(u,q)=>{await lock;return object.fetch(new Request(u,q));},alarm:()=>object.alarm()});
    }
    return objects.get(name);
  }
  const env={ANCESTRAL_OWNER_SHA256:digest(j),ANCESTRAL_PORCH:{getByName:room}};
  async function post(key,op,extra={},status=200){
    const body=JSON.stringify({op,id:'0'.repeat(32),key,...extra});
    const res=await porch(new Request('https://test/',{method:'POST',headers:{'content-type':'application/json'},body}),env);
    const msg=await res.json();
    assert.equal(res.status,status,JSON.stringify(msg));return msg;
  }
  async function invite(key,role){
    await link(post,j,key,role,phone[role]);
  }
  const sync=(key,args={})=>post(key,'mail-sync',args);
  const send=async(key,to,line,args={},status=200)=>{
    const approval=['jason','mei','ramya'].includes(to)?(await sync(key)).reviews[to]:undefined;
    return post(key,'mail-send',{nonce:(++seq).toString(16).padStart(24,'0'),to,line,approval,...args},status);
  };
  const next=(ms=1001)=>t.mock.timers.tick(ms);
  const drain=()=>Promise.all(wake.splice(0));
  const alarm=()=>room('mail:v1').alarm();
  return {post,invite,sync,send,next,requests,alarm,drain,restart:()=>objects.clear(),store:()=>stores.get('mail:v1')};
}

test('Only the organizer broadcasts or targets codes. Anonymous readers cannot claim a role or inspect other devices.',async t=>{
  const {sync,send,next,restart,store}=fixture(t);
  const spoof={owner:true,as:'jason',auth:{owner:true,as:'jason'},member:digest(j),role:'jason'};
  const {code,as,people,owner}=await sync(visitor,spoof);
  assert.match(code,/^[0-9a-f]{16}$/);assert.equal(as,'');assert.deepEqual(people,[]);assert.equal(owner,false);
  await send(visitor,'all','No',spoof,403);
  await send(j,'mei','Not yet',{},404);
  await send(j,'0'.repeat(16),'Unknown',{},404);
  await send(j,'all','  ',{},400);
  await send(j,'all','x'.repeat(641),{},400);
  const nonce='a'.repeat(24);
  const one=await send(j,'all','Welcome',{nonce});
  assert.deepEqual(await send(j,'all','Welcome',{nonce}),one);
  await send(j,code,'Wait',{},429);next();
  await send(j,'all','Wait',{},429);
  const two=await send(j,code,'Just you');
  assert.deepEqual(await sync(visitor,{onlyCount:true,since:one.id}),{seq:two.id,unread:1});
  restart();
  const inbox=await sync(visitor);
  assert.equal(inbox.code,code);
  assert.deepEqual(inbox.entries.map(x=>x.line),['Welcome','Just you']);
  const outsider=await sync(other,{code,auth:spoof});
  assert.deepEqual(outsider.entries.map(x=>x.line),['Welcome']);
  assert.equal(outsider.seq,one.id);
  assert.equal((await sync(visitor,{since:two.id})).entries.length,0);
  assert.ok(!JSON.stringify([...store()]).includes(visitor));
});

test('Private family mail checks linked roles on each read. Revocation, seat reuse and later devices do not expose old mail.',async t=>{
  const {post,invite,sync,send,next}=fixture(t);
  await invite(m,'mei');await invite(r,'ramya');
  const mei=await sync(m);
  assert.equal(mei.as,'mei');assert.deepEqual(mei.people,['jason','ramya']);
  await send(m,'all','No',{},403);
  await send(m,(await sync(j)).code,'No',{},403);
  await send(m,'ramya','Meet for lunch',{as:'jason',owner:true});
  const letter=await sync(r);
  assert.deepEqual(letter.entries,[{id:1,from:'mei',to:'ramya',line:'Meet for lunch',at:Date.now()}]);
  assert.ok(!JSON.stringify(letter).includes(phone.mei));
  assert.deepEqual((await sync(j)).entries,[]);
  await invite(other,'ramya');
  assert.deepEqual((await sync(other)).entries,[]);
  await send(r,'jason','Yes');
  assert.equal((await sync(j)).entries.at(-1).from,'ramya');
  await post(j,'family-revoke',{family:true,role:'ramya'});
  assert.deepEqual((await sync(r)).entries,[]);
  await send(r,'jason','No',{},403);
  await invite(r,'ramya');
  assert.deepEqual((await sync(r)).entries,[]);
  next();await send(j,'ramya','Welcome back');
  assert.deepEqual((await sync(r)).entries.map(x=>x.line),['Welcome back']);
});

test('Concurrent retries deliver once. Recent inbox is bounded and can be fetched incrementally.',async t=>{
  const {sync,send,next}=fixture(t);
  const {code}=await sync(visitor);
  const replies=await Promise.all(Array.from({length:3},()=>send(j,code,'Hello',{nonce:'a'.repeat(24)})));
  assert.deepEqual(replies.map(msg=>msg.id),[1,1,1]);
  for(let i=2;i<=35;i++){next();await send(j,code,'Letter '+i);}
  const inbox=await sync(visitor);
  assert.equal(inbox.entries.length,32);assert.equal(inbox.entries[0].id,4);
  assert.deepEqual((await sync(visitor,{since:33})).entries.map(m=>m.id),[34,35]);
});

test('VAPID wake-ups contain no mail content. Broadcasts resume across batches and stale endpoints are dropped.',async t=>{
  const {post,sync,send,requests,drain,alarm,next,invite,restart}=fixture(t);
  const pub=(await post(j,'mail-key')).public;
  assert.match(pub,/^[A-Za-z0-9_-]+$/);
  const device=(key,endpoint,status)=>post(key,'mail-bell',{endpoint},status);
  await device(r,'https://example.org/push/1234',400);
  const url='https://fcm.googleapis.com/fcm/send/';
  await invite(r,'ramya');await device(r,url+'ramya-token');
  await send(j,'ramya','Private letter');
  await drain();
  assert.equal(requests.length,1);
  const {init}=requests[0];
  assert.equal(init.body.byteLength,0);assert.ok(!JSON.stringify(init).includes('Private letter'));
  assert.ok(init.headers.Authorization.endsWith('k='+pub));
  await device(r,null);
  await device(visitor,url+'expired');
  for(let i=0;i<25;i++)await device((100+i).toString(16).padStart(64,'0'),url+i);
  next();await send(j,'all','Town news');
  await alarm();assert.equal(requests.length,25);
  restart();await alarm();assert.equal(requests.length,27);
  assert.equal((await sync(visitor)).bell,false);
  assert.equal((await post(visitor,'mail-key')).public,pub);
  assert.ok(requests.every(({init})=>init.body.byteLength===0&&init.redirect==='error'));
});

test('Blocks are private, durable and independent on each installation, including delegated family seats',async t=>{
  const {post,invite,sync,send,next,restart,requests,drain}=fixture(t);
  await invite(m,'mei');await invite(r,'ramya');await invite(other,'ramya');
  const url='https://fcm.googleapis.com/fcm/send/';
  await post(r,'mail-key');
  await post(r,'mail-bell',{endpoint:url+'ramya'});
  await post(other,'mail-bell',{endpoint:url+'other'});
  const first=await send(m,'ramya','Before blocking');
  await drain();requests.length=0;
  const block=(key,sender,blocked,extra={},status)=>post(key,'mail-block',{sender,blocked,...extra},status);
  for(const sender of ['ramya','all','system','__proto__',null,['mei']])await block(r,sender,true,{},400);
  await block(r,'mei','false',{},400);
  const spoof={code:(await sync(other)).code,auth:{as:'jason'},as:'jason',owner:true};
  const hidden=await block(r,'mei',true,spoof);
  assert.deepEqual(hidden.blocked,['mei']);assert.deepEqual(hidden.entries,[]);
  assert.deepEqual((await sync(other)).blocked,[]);
  restart();
  const blocked=await sync(r);assert.deepEqual(blocked.blocked,['mei']);
  assert.deepEqual(await sync(r,{since:0,onlyCount:true}),{seq:0,unread:0});
  next();
  const nonce='f'.repeat(24);
  const sent=await send(m,'ramya','While blocked',{nonce});
  assert.deepEqual(sent,{sent:true,id:first.id+1,at:Date.now()});
  assert.deepEqual(await send(m,'ramya','While blocked',{nonce}),sent);
  await drain();
  assert.deepEqual(requests.map(x=>x.url),[url+'other']);
  assert.deepEqual((await sync(other)).entries.map(x=>x.id),[first.id,sent.id]);
  const allowed=await send(j,'ramya','Another sender');
  await drain();
  assert.deepEqual(await sync(r,{since:first.id,onlyCount:true}),{seq:allowed.id,unread:1});
  assert.deepEqual((await sync(r)).entries.map(x=>x.id),[allowed.id]);
  const back=await block(r,'mei',false);
  assert.deepEqual(back.blocked,[]);
  assert.deepEqual(back.entries.map(x=>x.id),[first.id,allowed.id]);
  next();requests.length=0;
  const last=await send(m,'ramya','After unblocking');
  await drain();
  assert.deepEqual(requests.map(x=>x.url).sort(),[url+'other',url+'ramya']);
  assert.deepEqual(await sync(r,{since:allowed.id,onlyCount:true}),{seq:last.id,unread:1});
});

test('A blocked organizer cannot bypass the mailbox through an announcement or a targeted letter',async t=>{
  const {post,sync,send,next,requests,drain,alarm,restart,store}=fixture(t);
  const {code}=await sync(visitor);
  const before=await send(j,'all','Before');
  await alarm();
  const url='https://fcm.googleapis.com/fcm/send/';
  await post(visitor,'mail-key');
  await post(visitor,'mail-bell',{endpoint:url+'blocked'});
  await post(other,'mail-bell',{endpoint:url+'others'});
  const set=blocked=>post(visitor,'mail-block',{sender:'jason',blocked});
  await set(true);
  next();
  const direct=await send(j,code,'No direct delivery');
  assert.equal(direct.sent,true);await drain();
  assert.deepEqual(requests,[]);
  assert.ok(!JSON.stringify([...store()]).includes('No direct delivery'));
  next(30001);
  await send(j,'all','Blocked announcement');
  await alarm();
  assert.deepEqual(requests.map(x=>x.url),[url+'others']);
  assert.deepEqual(await sync(visitor,{since:0,onlyCount:true}),{seq:0,unread:0});
  next(30001);
  await send(j,'all','Delayed broadcast');
  // Duplicate block operations do not reset the hidden interval.
  assert.deepEqual((await set(true)).entries,[]);
  const restored=await set(false);
  assert.deepEqual(restored.entries.map(x=>x.id),[before.id]);
  restart();
  await alarm();
  assert.deepEqual(requests.map(x=>x.url),[url+'others',url+'others']);
  assert.deepEqual(await sync(visitor,{since:before.id,onlyCount:true}),{seq:before.id,unread:0});
  next();requests.length=0;
  const after=await send(j,code,'New direct delivery');
  await drain();
  assert.deepEqual(requests.map(x=>x.url),[url+'blocked']);
  assert.deepEqual((await sync(visitor)).entries.map(x=>x.id),[before.id,after.id]);
  assert.equal((await sync(other)).entries.length,3);
});

test('A reviewed family letter is bound to the sender installation and recipient assignment',async t=>{
  const {post,invite,sync,send}=fixture(t);
  await invite(m,'mei');await invite(r,'ramya');
  const before=await sync(m),approval=before.reviews.ramya;
  assert.match(approval,/^[a-f0-9]{64}$/);
  await send(m,'ramya','Missing approval',{approval:null},409);
  await send(j,'ramya','Wrong sender',{approval},409);
  await send(m,'ramya','Wrong active mailbox',{mailbox:(await sync(j)).code},409);
  await post(j,'family-revoke',{family:true,role:'ramya'});
  await invite(other,'ramya');
  await send(m,'ramya','Old review',{approval},409);
  const after=await sync(m);
  assert.notEqual(after.reviews.ramya,approval);
  assert.deepEqual((await sync(other)).entries,[]);
  await send(m,'ramya','Fresh review',{approval:after.reviews.ramya,mailbox:after.code});
  assert.deepEqual((await sync(other)).entries.map(e=>e.line),['Fresh review']);
  assert.ok(!JSON.stringify(after).includes(digest(m)));
});

test('Code mail follows one installation and account only. Invalidated addresses reject sends even before recipient sync.',async t=>{
  const {post,invite,sync,send,next}=fixture(t);
  const guest=await sync(r);
  await send(j,guest.code,'Before linking');
  await invite(r,'ramya');next();
  await send(j,guest.code,'Stale anonymous address',{},404);
  const linked=await sync(r);
  assert.notEqual(linked.code,guest.code);
  assert.deepEqual(linked.entries,[]);
  await send(j,linked.code,'Private note');
  assert.equal((await sync(r)).entries.length,1);
  await invite(other,'ramya');
  assert.deepEqual((await sync(other)).entries,[]);
  await post(j,'family-revoke',{family:true,role:'ramya'});next();
  await send(j,linked.code,'Stale linked address',{},404);
  await invite(r,'mei');
  const changed=await sync(r);
  assert.notEqual(changed.code,linked.code);
  assert.deepEqual(changed.entries,[]);
  await send(j,changed.code,'For Mei only');
  await post(r,'family-logout',{family:true});
  await post(r,'mail-bell',{endpoint:null,signOut:true});
  next();await send(j,changed.code,'After sign-out',{},404);
  await link(post,j,r,'','new@example.test','Guest');
  const ordinary=await sync(r);
  assert.notEqual(ordinary.code,guest.code);
  assert.equal(ordinary.owner,false);
  assert.ok(!Object.hasOwn(ordinary,'identity'));
  assert.deepEqual(ordinary.entries,[]);
});

test('Push endpoint is unique after replacement, logout after unlink and service restart',async t=>{
  const {post,invite,sync,requests,send,drain,next,alarm,restart}=fixture(t);
  const endpoint='https://fcm.googleapis.com/fcm/send/same-browser';
  await post(r,'mail-key');
  await invite(r,'ramya');
  await post(r,'mail-bell',{endpoint});
  await post(visitor,'mail-bell',{endpoint});
  assert.equal((await sync(r)).bell,false);
  assert.equal((await sync(visitor)).bell,true);
  await send(j,'ramya','Still private');
  await drain();assert.equal(requests.length,0);
  next();await send(j,'all','Once');
  restart();await alarm();assert.equal(requests.length,1);
  await post(r,'mail-bell',{endpoint});
  await post(visitor,'mail-bell',{endpoint:null});
  assert.equal((await sync(r)).bell,true);
  await post(r,'family-logout',{family:true});
  await post(r,'mail-bell',{endpoint:null,signOut:true});
  restart();next(30001);await send(j,'all','No longer registered');
  await alarm();assert.equal(requests.length,1);
  assert.equal((await sync(r)).bell,false);
});

test('Upgrading does not assign old direct mail or old notifications to a new account',async t=>{
  const {post,sync,invite,send,requests,alarm,store}=fixture(t);
  await post(r,'mail-key');await invite(r,'ramya');
  const old=digest('ancestral-mail:v1:'+digest(r)).slice(0,16),db=store();
  db.set('mail:known:'+old,true);
  db.set('mail:bell:'+old,'https://fcm.googleapis.com/fcm/send/legacy');
  db.set('mail:list:'+old,[{id:1,at:Date.now(),from:'jason',to:old,line:'Unscoped'}]);
  db.set('mail:seq',1);
  await send(j,old,'Obsolete address',{},404);
  await send(j,'all','Everyone');await alarm();
  assert.deepEqual(requests,[]);
  const result=await sync(r);
  assert.deepEqual(result.entries.map(m=>m.line),['Everyone']);
  assert.notEqual(result.code,old);
  assert.equal(result.bell,false);
  assert.ok(db.has('mail:list:'+old));
  assert.ok(!db.has('mail:bell:'+old));
});
