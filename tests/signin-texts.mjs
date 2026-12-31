import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setImmediate as nextTurn} from 'node:timers/promises';
import worker,{AncestralPorch} from '../worker.mjs';

const owner='1'.repeat(64), second='2'.repeat(64), guest='3'.repeat(64), unknown='4'.repeat(64);
const ownerNumber='+12025550198',guestNumber='+12025550110';
const waiting={waiting:true,relay:false,delivery:'sms'};
const deadline={timeout:5000};

async function fixture(t){
  // The actual Worker and Durable Object share a fake Android sender. There
  // are no provider credentials, actual carrier messages or live requests.
  const network=t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected external request'));
  t.after(()=>assert.equal(network.mock.callCount(),0));
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.UTC(2026,11,31)});
  const db=new Map();
  let lock=Promise.resolve(),pollStarted;
  const env={ANCESTRAL_OWNER_SHA256:createHash('sha256').update(owner).digest('hex'),
    ANCESTRAL_OWNER_PHONE:ownerNumber,ANCESTRAL_PORCH:{getByName(name){
      assert.equal(name,'family:v1');
      return {async fetch(url,init){
        await lock;
        return room.fetch(new Request(url,init));
      }};
    }}};
  const room=new AncestralPorch({
    blockConcurrencyWhile(fn){
      const ready=pollStarted;
      pollStarted=null;
      lock=lock.then(fn);
      // Await registration, never the long-poll response. The family lock
      // must be free to handle sign-ins while the phone waits for work.
      if(ready)lock.then(ready.resolve,ready.reject);
      return lock;
    },
    storage:{
      list:({prefix})=>new Map([...db].filter(([key])=>key.startsWith(prefix))),
      get:key=>structuredClone(db.get(key)),put:(key,v)=>db.set(key,structuredClone(v)),
      delete:key=>db.delete(key),deleteAll:()=>db.clear(),setAlarm(){},deleteAlarm(){}
    }
  },env);
  async function call(key,op,fields={},expected=200){
    const res=await worker.fetch(new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/together',{
      method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.10'},
      body:JSON.stringify({id:'0'.repeat(32),family:true,key,op,version:3,platform:'android',...fields})
    }),env);
    const body=await res.json();
    assert.equal(res.status,expected,op+' returned '+res.status+' '+JSON.stringify(body));
    assert.equal(res.headers.get('Cache-Control'),'no-store');
    if(res.status!==200)assert.deepEqual(Object.keys(body),['error']);
    return body;
  }
  async function listen(){
    const ready=pollStarted=Promise.withResolvers();
    const poll=call(owner,'identity-text-next');
    await Promise.race([ready.promise,poll]);
    await nextTurn();
    return {poll};
  }
  async function begin(key,contact,expected=200,platform='ios'){
    const {poll}=await listen();
    const response=call(key,'identity-request',{contact,platform,to:'+12025550177'},expected);
    const received=await Promise.race([poll,response.then(()=>null)]);
    assert.ok(received?.job,'Sign-in finished before the phone answered');
    const {job}=received;
    assert.deepEqual(Object.keys(job).sort(),['id','proof','to']);
    assert.match(job.id,/^[0-9a-f]{32}$/);
    assert.match(job.proof,/^[0-9a-f]{64}$/);
    assert.notEqual(job.proof,key);
    assert.deepEqual(await call(key,'identity-check'),{waiting:true,sending:true});
    assert.ok((await call(owner,'identity-list')).assignments.every(row=>!row.requests.length));
    return {job,response};
  }
  async function result(job,sent){
    assert.deepEqual(await call(owner,'identity-text-result',{job:job.id,sent}),{ok:true});
  }
  await call(owner,'identity-assign',{role:'ramya',phone:guestNumber});
  return {call,listen,begin,result};
}

test('An Android sender uses the assigned number and only the requesting iPhone signs in',deadline,async t=>{
  const {call,begin,result}=await fixture(t);
  const {job,response}=await begin(guest,'(202) 555-0110');
  assert.equal(job.to,guestNumber);
  await call(guest,'identity-text-result',{job:job.id,sent:true},403);
  await result(job,true);
  assert.deepEqual(await response,waiting);
  assert.deepEqual(await call(guest,'identity-check'),waiting);
  await call(guest,'family-me',{},403);
  assert.deepEqual(await call(job.proof,'identity-confirm'),{confirmed:true,platform:'ios'});
  await call(job.proof,'identity-confirm',{},410);
  assert.deepEqual(await call(guest,'identity-check'),{done:true,group:'home',role:'ramya'});
  assert.equal((await call(guest,'family-me')).owner,false);
  assert.equal((await call(guest,'identity-list')).texts,undefined);
  for(const key of [guest,unknown]){
    for(const op of ['identity-text-next','identity-text-stop','identity-text-result'])
      await call(key,op,{job:job.id,sent:true,owner:true},403);
  }
});

test('The organizer can verify another device but only the listening device can acknowledge a text',deadline,async t=>{
  const {call,begin,result,listen}=await fixture(t);
  const login=await begin(second,ownerNumber,200,'android');
  assert.equal(login.job.to,ownerNumber);
  await result(login.job,true);
  assert.deepEqual(await login.response,waiting);
  assert.deepEqual(await call(login.job.proof,'identity-confirm'),{confirmed:true,platform:'android'});
  assert.equal((await call(second,'family-me')).owner,true);
  const {job,response}=await begin(guest,guestNumber);
  assert.equal((await call(second,'identity-list')).texts,'other');
  await call(second,'identity-text-result',{job:job.id,sent:true},409);
  await result(job,true);
  assert.deepEqual(await response,waiting);
  const {poll}=await listen();
  await call(second,'identity-text-next',{},409);
  await call(owner,'identity-text-stop');
  assert.deepEqual(await poll,{job:null});
});

test('A failed carrier send clears the pending proof without offering a draft',deadline,async t=>{
  const {call,begin,result}=await fixture(t);
  const {job,response}=await begin(guest,guestNumber,503);
  await result(job,false);
  const failure=await response;
  assert.ok(!JSON.stringify(failure).includes(job.proof));
  await call(job.proof,'identity-confirm',{},410);
  await call(guest,'identity-check',{},410);
  await call(guest,'family-me',{},403);
  assert.deepEqual((await call(owner,'identity-list')).assignments[0].requests,[]);
});

test('An unknown number never reaches Android. Stopping the sender releases the poll',deadline,async t=>{
  const {call,listen}=await fixture(t);
  const {poll}=await listen();
  assert.equal((await call(owner,'identity-list')).texts,'here');
  await call(guest,'identity-request',{contact:'+12025550111'},404);
  await call(owner,'identity-text-stop');
  assert.deepEqual(await poll,{job:null});
  assert.equal((await call(owner,'identity-list')).texts,'offline');
  await call(guest,'identity-request',{contact:guestNumber},503);
});

test('Canceling sign-in before the carrier answers invalidates the link',deadline,async t=>{
  const {call,begin}=await fixture(t);
  const {job,response}=await begin(guest,guestNumber,410);
  await call(guest,'identity-logout');
  await call(owner,'identity-text-result',{job:job.id,sent:true},410);
  await response;
  await call(job.proof,'identity-confirm',{},410);
  await call(guest,'family-me',{},403);
});

for(const reason of ['stops','times out'])test('Sign-in fails if the sender '+reason+' before delivery',deadline,async t=>{
  const {call,begin}=await fixture(t);
  const {job,response}=await begin(guest,guestNumber,503);
  if(reason==='stops')await call(owner,'identity-text-stop');
  else t.mock.timers.tick(10000);
  await response;
  await call(job.proof,'identity-confirm',{},410);
  await call(guest,'identity-check',{},410);
  await call(guest,'family-me',{},403);
});
