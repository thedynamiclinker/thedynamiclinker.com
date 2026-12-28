import {link} from './trust-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {porch,AncestralPorch} from '../ancestral/porch.mjs';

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
  const send=(key,to,line,args={},status=200)=>post(key,'mail-send',{nonce:(++seq).toString(16).padStart(24,'0'),to,line,...args},status);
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
