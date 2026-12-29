import {porch} from './trust-fixture.mjs';
import {link} from './trust-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch} from '../ancestral/porch.mjs';

const j='1'.repeat(64),r='2'.repeat(64),m='3'.repeat(64),tablet='4'.repeat(64);
const device='5'.repeat(64),ticket='6'.repeat(64),digest=s=>createHash('sha256').update(s).digest('hex');
const pose={place:'london-bank',day:20261228,x:72,y:89,face:'up',walking:false};
async function room(t,family=true,duration=3600000){
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,28)});
  let obj,id='a'.repeat(32),tick=0,lock=Promise.resolve(),lastPost;
  const data=new Map();
  const env={
    ANCESTRAL_OWNER_SHA256:digest(j),
    ANCESTRAL_TOP_SUBSCRIPTIONS:{[digest(device)]:Date.now()+duration},
    ANCESTRAL_PORCH:{getByName:name=>{
      assert.equal(name,family?'family:v1':id);
      return {fetch:(url,q)=>{
        lastPost=JSON.parse(q.body);
        return obj.fetch(new Request(url,q));
      }};
    }}
  };
  const ctx={blockConcurrencyWhile:f=>lock=lock.then(f),storage:{
    list:({prefix})=>new Map([...data].filter(([k])=>k.startsWith(prefix))),delete:k=>data.delete(k),
    get:k=>structuredClone(data.get(k)),put:(k,v)=>data.set(k,structuredClone(v)),
    deleteAll:()=>data.clear(),setAlarm(){},deleteAlarm(){}
  }};
  async function start(){obj=new AncestralPorch(ctx,env);await lock;}
  async function post(key,args={},status=200){
    const body={op:'sync',session:key.slice(0,24),tick:++tick,position:pose,
      other:key===j?'ramya':'jason',family,id,key,...args};
    const res=await porch(new Request('https://local/',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
    const msg=await res.json();
    assert.equal(res.status,status,JSON.stringify(msg));
    return msg;
  }
  const invite=async(key,role)=>{
    const phone=role==='mei'?'+12025550184':'+12025550185';
    await link((k,op,extra)=>post(k,{op,...extra}),j,key,role,phone);
  };
  await start();
  if(family){
    id=(await post(j,{op:'family-me'})).id;
    await invite(r,'ramya');await invite(m,'mei');
    await post(j);await post(m);
  }else{
    await post(j,{op:'invite',as:'jason',ticket});
    const {check}=await post(r,{op:'knock',ticket});
    await post(j,{op:'accept',check});
  }
  await post(r);
  return {post,invite,start,last:()=>lastPost,saved:()=>JSON.stringify([...data.values()])};
}

test('Self, opposite and three-way requests never leave a cycle, including simultaneous requests',async t=>{
  const {post,saved}=await room(t);
  const before=saved();
  const one=await post(j,{follow:'jason'});
  assert.equal(one.followError,'cycle');assert.deepEqual(one.cycle,['jason','jason']);
  assert.equal((await post(j,{follow:'ramya'})).following,'ramya');
  const two=await post(r,{follow:'jason'});
  assert.deepEqual(two.cycle,['ramya','jason','ramya']);
  assert.equal(two.following,'');
  assert.equal((await post(r,{follow:'mei'})).following,'mei');
  const three=await post(m,{follow:'jason'});
  assert.equal(three.followError,'cycle');assert.deepEqual(three.cycle,['mei','jason','ramya','mei']);
  assert.equal((await post(j)).following,'ramya');assert.equal((await post(r)).following,'mei');
  assert.equal((await post(j,{follow:''})).following,'');
  await post(r,{follow:''});
  const race=await Promise.all([post(j,{follow:'ramya'}),post(r,{follow:'mei'}),post(m,{follow:'jason'})]);
  assert.equal(race.filter(msg=>msg.followError==='cycle').length,1);
  assert.equal(race.filter(msg=>msg.following).length,2);
  assert.equal(saved(),before,'No trails saved to the household');
});

test('Family trails die at loss of presence, handover, expiry, revocation and restart',async t=>{
  const {post,invite,start}=await room(t);
  const follow=()=>post(j,{follow:'ramya'});
  assert.equal((await follow()).following,'ramya');
  await post(r,{away:true});
  await post(r,{tick:1,follow:'jason'},400);
  assert.equal((await follow()).followError,'offline');
  await post(r);
  assert.equal((await post(j)).following,'');
  await follow();
  await post(r,{position:null});
  await post(r);
  assert.equal((await post(j)).following,'');
  await follow();
  await invite(tablet,'ramya');
  await post(tablet,{op:'take',session:r.slice(0,24),tick:1});
  assert.equal((await post(j)).following,'');
  await post(r,{op:'take'});
  await follow();
  t.mock.timers.tick(6000);await post(j);
  t.mock.timers.tick(4001);await post(r);
  assert.equal((await post(j)).following,'');
  await follow();
  await post(j,{op:'family-revoke',role:'ramya'});
  assert.equal((await follow()).followError,'offline');
  await post(j,{follow:'mei'});
  await start();await post(m);
  assert.equal((await post(j)).following,'');
});

test('Pair access checked on entry and expiry, never authorized by a role, client flag or save',async t=>{
  const {post,last,saved}=await room(t,false,6000);
  const request={follow:'ramya',access:{device}};
  const first=await post(j,{follow:'ramya',as:'jason',followAllowed:true,followUntil:Date.now()+90000});
  assert.equal(first.followError,'denied');assert.equal(first.following,'');
  const before=saved(),allowed=await post(j,request);
  assert.equal(allowed.following,'ramya');assert.equal(allowed.followUntil,Date.now()+6000);
  assert.ok(!Object.hasOwn(last(),'access'));
  assert.equal((await post(j)).following,'ramya');
  assert.deepEqual((await post(r,{follow:'jason',access:{device}})).cycle,['ramya','jason','ramya']);
  t.mock.timers.tick(6001);
  const expired=await post(j);
  assert.equal(expired.following,'');assert.equal(expired.followError,'denied');
  assert.equal((await post(j,request)).followError,'denied');
  assert.equal(saved(),before);
});

test('Pair race, new tab, stale movement and room changes',async t=>{
  const {post}=await room(t,false);
  const request={follow:'ramya',access:{device}};
  const race=await Promise.all([post(j,request),post(r,{follow:'jason',access:{device}})]);
  assert.equal(race.filter(msg=>msg.followError==='cycle').length,1);
  await post(r,{follow:''});await post(j,request);
  const next={...pose,place:'town-walk:paris',day:20170908,townId:'paris',district:'east',
    age:8,minutes:720,preview:true,ticking:false};
  await post(r,{position:{...next,note:'private',following:'jason'}});
  const arrival=await post(j);assert.equal(arrival.following,'ramya');
  assert.deepEqual(arrival.presence,next);
  await post(r,{position:{...pose,minutes:1440,age:-1,preview:'yes',ticking:1,townId:'../',district:'!'}});
  assert.deepEqual((await post(j)).presence,pose);
  await post(r,{session:tablet.slice(0,24)});
  assert.equal((await post(j)).following,'');
  await post(j,request);
  await post(r,{away:true}); // retired tab
  assert.equal((await post(j)).following,'ramya');
  await post(j,{follow:''});await post(j,{...request,tick:1});
  assert.equal((await post(j)).following,'');
  await post(j,request);
  t.mock.timers.tick(8001);
  assert.equal((await post(j,request)).followError,'offline');
});
