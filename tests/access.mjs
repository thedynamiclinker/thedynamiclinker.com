import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {porch,AncestralPorch} from '../ancestral/porch.mjs';
import {canFollow} from '../ancestral/access.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
const owner='1'.repeat(64),device='2'.repeat(64),wallet='3'.repeat(64);
function setup(){
  const rooms=new Map(),stores=new Map();
  function room(name){
    if(!rooms.has(name)){
      const store=new Map();stores.set(name,store);
      const ctx={storage:{get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v))},blockConcurrencyWhile:f=>f()};
      const obj=new AncestralPorch(ctx,env);
      rooms.set(name,{fetch:(u,q)=>obj.fetch(new Request(u,q))});
    }
    return rooms.get(name);
  }
  const env={ANCESTRAL_OWNER_SHA256:digest(owner),ANCESTRAL_PORCH:{getByName:room}};
  const call=async (access,extra={})=>{
    const body=JSON.stringify({id:'0'.repeat(32),key:'0'.repeat(64),op:'space-access',access,...extra});
    const r=await porch(new Request('https://test/',{method:'POST',headers:{'content-type':'application/json'},body}),env);
    assert.equal(r.status,200);
    return r.json();
  };
  const check=access=>canFollow(env,{access},digest);
  const store=n=>{room(n);return stores.get(n);};
  return {call,env,check,store};
}
test('Only linked keys qualify as developers. Offline grants are signed, scoped and contain no bearer keys.',async()=>{
  const {call,check,store}=setup();
  assert.equal((await call({device},{as:'jason',developer:true,followUntil:Date.now()+10000})).grant,null);
  const receipt=await call({device:owner});
  const info=JSON.parse(receipt.grant);
  assert.equal(info.scope,'space-time/v1');assert.equal(info.subject,digest(owner));
  assert.equal(info.kind,'developer');
  assert.equal(info.until-info.issued,86400000);
  assert.ok(!JSON.stringify(receipt).includes(owner));
  assert.ok(!receipt.public.d);
  const verify=await crypto.subtle.importKey('jwk',receipt.public,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verify,Buffer.from(receipt.signature,'base64'),Buffer.from(receipt.grant)));
  const book=store('family:v1').get('family');
  // Friend invitations and ordinary family members may have any display
  // name. A name, or a seat outside the trusted three, grants no privilege.
  book.seats.friend={devices:[digest(device)],name:'Mei'};
  assert.equal(await check({device}),0);
  delete book.seats.friend;
  book.seats.mei={devices:[digest(device)]};
  assert.equal(JSON.parse((await call({device})).grant).kind,'developer');
  delete store('family:v1').get('family').seats.mei;
  store('family:v1').get('family').seats.ramya={devices:[digest(device)]};
  const now=Date.now(),until=await check({device});assert.ok(until>now&&until<=Date.now()+300000);
  assert.deepEqual((await call({device})).public,receipt.public);
  delete store('family:v1').get('family').seats.ramya;
  assert.equal(await check({device}),0);
});
test('Only verified live permanent purchases count, even when checkout is disabled',async()=>{
  const {call,check,store}=setup();
  const air=store('air:'+digest('air:live:'+wallet));
  assert.equal(await check({wallet,pass:true,allPermanent:true}),0);
  for(const record of [{stage:'test',pass:true},{stage:'live',nap:true},{stage:'live',pending:{product:'pass'}}]){
    air.set('air',record);
    assert.equal(await check({wallet}),0);
    assert.deepEqual(air.get('air'),record);
  }
  air.set('air',{stage:'live',pass:true});
  assert.ok(await check({wallet})>Date.now());
  assert.equal(JSON.parse((await call({device,wallet})).grant).kind,'purchases');
});
test('Subscription lookup is server-only and cannot extend beyond membership expiry',async()=>{
  const {call,env,check}=setup();
  const expiry=Date.now()+90000;
  const map={[digest(device)]:expiry};
  assert.equal(await check({device,subscription:true,top:map}),0);
  env.ANCESTRAL_TOP_SUBSCRIPTIONS=JSON.stringify(map);
  assert.equal(await check({device}),expiry);
  const info=JSON.parse((await call({device})).grant);
  assert.equal(info.kind,'subscription');assert.equal(info.until,expiry);
  env.ANCESTRAL_TOP_SUBSCRIPTIONS={[digest(device)]:Date.now()-10};
  assert.equal(await check({device}),0);
  env.ANCESTRAL_TOP_SUBSCRIPTIONS='not a map';
  assert.equal(await check({device}),0);
});
