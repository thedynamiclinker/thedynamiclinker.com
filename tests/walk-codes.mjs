import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{AncestralPorch} from '../worker.mjs';

const host='a'.repeat(64),guest='b'.repeat(64),stranger='c'.repeat(64),ticket='d'.repeat(64);
const id='1'.repeat(32),otherId='2'.repeat(32),empty='0'.repeat(32);
const invite={as:'jason',other:'luna',quick:true,ticket};
const index='walk-codes:v1',minute=60000;

// Keep separate instances and storage for the room and the code directory.
function fixture(t){
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,28)});
  const stores=new Map(),instances=new Map(),alarms=new Map();
  function getByName(name){
    if(!instances.has(name)){
      const store=stores.get(name)||new Map();
      stores.set(name,store);
      let pending=Promise.resolve();
      const object=new AncestralPorch({
        blockConcurrencyWhile:fn=>pending=pending.then(fn),
        storage:{
          get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v)),
          delete:k=>store.delete(k),deleteAll:()=>store.clear(),
          setAlarm:at=>alarms.set(name,at),deleteAlarm:()=>alarms.delete(name)
        }
      },{});
      instances.set(name,{
        fetch:async(url,init)=>{await pending;return object.fetch(new Request(url,init));},
        alarm:async()=>{await pending;await object.alarm();}
      });
    }
    return instances.get(name);
  }
  const env={ANCESTRAL_PORCH:{getByName}};
  async function call(key,op,fields={},expected=200,source='192.0.2.20'){
    const res=await worker.fetch(new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/together',{
      method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':source},
      body:JSON.stringify({id:op==='walk-preview'?empty:id,key,op,...fields})
    }),env);
    const body=await res.json();
    assert.equal(res.status,expected,JSON.stringify(body));
    assert.equal(res.headers.get('Cache-Control'),'no-store');
    return body;
  }
  return {call,restart:()=>instances.clear(),stores,alarms,clean:()=>getByName(index).alarm()};
}

test('A code previews a walk, binds the requesting key and requires host approval',async t=>{
  const {call,restart,stores}=fixture(t);
  const issued=await call(host,'invite',invite);
  const {code}=issued;
  assert.match(code,/^\d{6}$/);
  assert.deepEqual(issued,{state:'waiting',code,until:Date.now()+10*minute,remainingMs:10*minute});
  assert.deepEqual(await call(host,'walk-code'),issued);
  const snapshot=JSON.stringify([...stores.get(index)]);
  for(const value of [host,guest,ticket,'192.0.2.20','jason','luna'])assert.ok(!snapshot.includes(value));
  await call(stranger,'walk-code',{},403);
  await call(stranger,'sync',{},403);
  await call(guest,'walk-preview',{code,family:true},400);
  assert.equal(stores.has('family:v1'),false);
  await call(host,'walk-preview',{code},409);
  await call(guest,'knock',{code},410);
  assert.deepEqual(await call(guest,'walk-preview',{code}),{id,as:'luna',other:'jason'});
  assert.equal((await call(host,'sync')).state,'waiting');
  await call(stranger,'knock',{code},410);
  await call(guest,'knock',{id:otherId,code},410);
  restart();
  const knock=await call(guest,'knock',{code});
  assert.equal(knock.state,'knocking');
  assert.equal(knock.check,(await call(host,'sync')).check);
  await call(stranger,'walk-preview',{code},410);
  await call(host,'walk-code',{},409);
  await call(guest,'accept',{check:knock.check},409);
  await call(host,'accept',{check:knock.check});
  assert.equal((await call(guest,'sync')).state,'together');
  assert.equal(stores.get(id).get('room').walk,undefined);
});

test('Expired, canceled and superseded reservations never open a new room',async t=>{
  const {call,stores,alarms,clean}=fixture(t);
  const {code}=await call(host,'invite',invite);
  await call(guest,'walk-preview',{code});
  t.mock.timers.tick(9*minute);
  assert.equal((await call(host,'walk-code')).remainingMs,minute);
  t.mock.timers.tick(minute);
  await call(guest,'knock',{code},410);
  await call(guest,'walk-preview',{code},410);
  const refreshed=await call(host,'walk-code');
  assert.equal(refreshed.remainingMs,10*minute);
  await call(guest,'walk-preview',{code:refreshed.code});
  await call(host,'close');
  await call(guest,'walk-preview',{code:refreshed.code},410);
  const again=await call(host,'invite',{...invite,other:'mei'});
  assert.notEqual(again.code,refreshed.code);
  await call(guest,'knock',{code:refreshed.code},410);
  assert.equal((await call(guest,'walk-preview',{code:again.code})).as,'mei');
  assert.equal((await call(stranger,'knock',{ticket})).as,'mei');
  await call(guest,'knock',{code:again.code},410);
  assert.ok(alarms.get(index)<=again.until);
  t.mock.timers.tick(11*minute);
  await clean();
  assert.equal(stores.get(index).size,0);
});

test('Separate rooms, strict input, throttling across restarts and continued link access',async t=>{
  const {call,restart}=fixture(t);
  const {code}=await call(host,'invite',invite);
  const second=await call(host,'invite',{...invite,id:otherId,other:'ramya'});
  assert.notEqual(code,second.code);
  await call(guest,'walk-preview',{code:123456},400);
  await call(guest,'walk-preview',{code:'12345'},400);
  const missing=['000000','111111','222222'].find(c=>c!==code&&c!==second.code);
  for(let i=0;i<16;i++)await call(i%2?guest:stranger,i%2?'knock':'walk-preview',{code:missing},410);
  restart();
  await call(guest,'walk-preview',{code},429);
  assert.equal((await call(guest,'walk-preview',{code:second.code},200,'192.0.2.21')).as,'ramya');
  assert.equal((await call(guest,'knock',{ticket})).as,'luna');
  t.mock.timers.tick(minute);
  assert.equal((await call(guest,'walk-preview',{code:second.code})).as,'ramya');
});
