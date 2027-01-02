import {porch} from './trust-fixture.mjs';
import {link} from './trust-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch} from '../ancestral/porch.mjs';

// Exercise the actual request pipeline, including the upgrade. Only the two
// Worker-specific objects need doubles in Node.
class Socket extends EventTarget {
  frames=[];
  accept(){this.accepted=true;}
  close(){this.closed=true;}
  send(s){assert.ok(this.accepted&&!this.closed);this.frames.push(JSON.parse(s));}
  fromClient(obj){this.dispatchEvent(new MessageEvent('message',{data:typeof obj==='string'?obj:JSON.stringify(obj)}));}
}
function fixture(t,family=false){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.UTC(2026,11,28)});
  const original=globalThis.Response;
  globalThis.Response=class extends original {
    constructor(body,init){
      if(init?.status===101)return init;
      super(body,init);
    }
  };
  globalThis.WebSocketPair=class {constructor(){this[1]=new Socket();this[0]={server:this[1]};}};
  t.after(()=>{globalThis.Response=original;delete globalThis.WebSocketPair;});
  let id='1'.repeat(32),tick=0,writes=0,object,init;
  const data=new Map(),env={
    ANCESTRAL_OWNER_SHA256:createHash('sha256').update(a).digest('hex'),
    ANCESTRAL_PORCH:{getByName:key=>{
      assert.equal(key,family?'family:v1':id);
      return {fetch:(url,params)=>object.fetch(new Request(url,params))};
    }}
  };
  const ctx={blockConcurrencyWhile:f=>init=f(),storage:{
    list:({prefix})=>new Map([...data].filter(([k])=>k.startsWith(prefix))),delete:k=>data.delete(k),
    get:k=>structuredClone(data.get(k)),put:(k,v)=>{writes++;data.set(k,structuredClone(v));},
    deleteAll:()=>data.clear(),setAlarm(){},deleteAlarm(){}
  }};
  object=new AncestralPorch(ctx,env);
  const path='https://test/yhwh/ios/ancestral/api/together';
  async function post(key,op='sync',args={},status=200){
    await init;
    const body=JSON.stringify({family,id,key,op,session:key.slice(0,24),tick:++tick,position:pos,other:key===a?'mei':'jason',...args});
    const res=await porch(new Request(path,{method:'POST',headers:{'Content-Type':'application/json'},body}),env);
    const msg=await res.json();
    assert.equal(res.status,status,JSON.stringify(msg));
    if(family&&op==='family-me')id=msg.id;
    return msg;
  }
  const get=(query='?motion='+(family?'family':id),upgrade='websocket')=>
    porch(new Request(path+query,{headers:{Upgrade:upgrade}}),env);
  async function open(ticket){
    const res=await get();
    assert.equal(res.status,101);
    const ws=res.webSocket.server;
    assert.deepEqual(ws.frames,[]);
    if(ticket)ws.fromClient({ticket});
    return ws;
  }
  const invite=async(key,role='mei')=>{
    const phone=role==='mei'?'+12025550101':'+12025550102';
    await link(post,a,key,role,phone);
  };
  const begin=async()=>{
    if(family){await post(a,'family-me');await invite(b);return;}
    await post(a,'invite',{as:'jason',other:'mei',ticket});
    const {check}=await post(b,'knock',{ticket});
    assert.equal((await post(a,'sync',{wantMotion:true})).motion,undefined);
    await post(a,'accept',{check});
  };
  async function connect(key,args={}){
    const msg=await post(key,'sync',{wantMotion:true,...args});
    assert.match(msg.motion,/^[a-f0-9]{64}$/);
    return open(msg.motion);
  }
  return {post,get,open,connect,invite,begin,writes:()=>writes};
}
const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64),ticket='d'.repeat(64);
const pos={place:'town-walk:paris',day:20261228,face:'up',walking:false,x:56,y:100};
const last=socket=>socket.frames.at(-1);

test('Only a live, authenticated sync grants motion. Tickets expire and cannot be replayed.',async t=>{
  const {post,get,open,begin}=fixture(t);
  assert.equal((await get('?motion=oops')).status,400);
  assert.equal((await get('?motion=family&ticket=no')).status,400);
  assert.equal((await get('', 'h2c')).status,405);
  assert.equal((await get()).status,403);
  await begin();
  await post(c,'sync',{wantMotion:true},403);
  assert.equal((await post(a)).motion,undefined);
  assert.equal((await post(a,'sync',{position:null,wantMotion:true})).motion,undefined);
  const offer=()=>post(a,'sync',{wantMotion:true}).then(m=>m.motion);
  const stale=await offer(),fresh=await offer();
  assert.ok((await open(stale)).closed);
  const ws=await open(),copy=await open(),wrong=await open();
  wrong.fromClient({position:pos});assert.ok(wrong.closed);
  ws.fromClient({ticket:fresh});
  assert.deepEqual(last(ws),{ready:true,peers:[]});
  copy.fromClient({ticket:fresh});assert.ok(copy.closed);assert.deepEqual(copy.frames,[]);
  const dropped=await offer(),wait=await open();
  t.mock.timers.tick(5001);
  assert.ok(wait.closed);
  await post(b,'sync',{wantMotion:true});
  assert.ok((await open(dropped)).closed);
  const replacement=await open(await offer());
  assert.ok(ws.closed);
  const otherTab='f'.repeat(24);
  await post(a,'sync',{session:otherTab});
  assert.ok(replacement.closed);
  assert.equal((await post(a,'sync',{wantMotion:true})).motion,undefined);
  await post(a,'close');
});

test('Pair footsteps never grant authority, write, or cross maps. HTTP keeps its own position and lease.',async t=>{
  const {begin,post,connect,writes}=fixture(t);
  await begin();
  const sender=await connect(a),peer=await connect(b);
  assert.deepEqual(last(sender),{peers:['mei']});
  assert.deepEqual(last(peer),{ready:true,peers:['jason']});
  const before=writes();
  const moved={...pos,x:211,walking:true};
  sender.fromClient({position:{...moved,role:'mei',phone:'stripped',note:'omitted'}});
  assert.deepEqual(last(peer),{role:'jason',position:moved});
  sender.fromClient({ping:100});
  assert.deepEqual(last(sender),{pong:100});
  sender.fromClient({position:{...pos,day:20260101}});
  sender.fromClient({position:{...pos,place:'different'}});
  assert.equal(peer.frames.length,2);
  assert.deepEqual((await post(b)).presence,pos);
  const outside={...pos,place:'yard'};
  await post(a,'sync',{position:outside});
  sender.fromClient({position:outside});
  sender.fromClient({position:pos});
  assert.equal(peer.frames.length,2);
  await post(b,'sync',{position:outside});
  sender.fromClient({position:outside});assert.deepEqual(last(peer),{role:'jason',position:outside});
  t.mock.timers.tick(7000);
  await post(b,'sync',{position:outside});
  sender.fromClient({ping:2});
  t.mock.timers.tick(1001);
  assert.ok(sender.closed);assert.deepEqual(last(peer),{peers:[]});
  assert.equal((await post(b)).presence,null);
  assert.equal(writes(),before);
  await post(a,'close');assert.ok(peer.closed);
});

for(const family of [false,true])test(`Phone pose uses live steps and polling only (${family?'family':'pair'})`,async t=>{
  const {begin,post,connect,writes}=fixture(t,family);
  await begin();
  const mei=await connect(b),jason=await connect(a),before=writes();
  for(const onPhone of [true,false,'true',undefined]){
    const position={...pos,onPhone,app:'private'};
    const expected=onPhone===true?{...pos,onPhone:true}:pos;
    mei.fromClient({position});
    assert.deepEqual(last(jason),{role:'mei',position:expected});
    await post(b,'sync',{position});
    const view=await post(a);
    assert.deepEqual(view.presence,family?{...expected,ms:view.presenceMs}:expected);
    if(family)assert.deepEqual(view.visitors.mei,view.presence);
  }
  assert.equal(writes(),before);
});

test('Family supports three peers and invalidates grants on takeover, logout, away and revocation.',async t=>{
  const {begin,invite,post,open,connect,writes}=fixture(t,true);
  await begin();
  await invite(c,'ramya');
  const jason=await connect(a),mei=await connect(b),ramya=await connect(c);
  assert.deepEqual(last(jason),{peers:['mei','ramya']});
  assert.deepEqual(last(ramya),{ready:true,peers:['jason','mei']});
  const before=writes();
  jason.fromClient({position:pos});
  for(const socket of [mei,ramya])assert.deepEqual(last(socket),{role:'jason',position:pos});
  assert.equal(writes(),before);
  const tablet='8'.repeat(64),session=b.slice(0,24);
  await invite(tablet);
  await post(tablet,'sync',{session},409);
  assert.ok(!mei.closed);
  const offered=(await post(b,'sync',{wantMotion:true})).motion;
  const waiting=await open();
  await post(tablet,'take',{session,tick:1});
  assert.ok(mei.closed);assert.deepEqual(last(jason),{peers:['ramya']});
  waiting.fromClient({ticket:offered});assert.ok(waiting.closed);
  const takeover=await connect(tablet,{session});
  await post(b,'family-logout');
  assert.ok(!takeover.closed);
  await post(a,'family-revoke',{role:'mei'});
  assert.ok(takeover.closed);
  await post(tablet,'sync',{session,wantMotion:true},403);
  await post(c,'family-logout');
  assert.ok(ramya.closed);assert.deepEqual(last(jason),{peers:[]});
  await post(a,'sync',{away:true});assert.ok(jason.closed);
});

test('Malformed, oversized, unbounded and unauthenticated traffic is stopped.',async t=>{
  const {begin,post,connect,get,open}=fixture(t);
  await begin();
  for(const frame of ['{','x'.repeat(513),{position:{...pos,x:70000}},{ping:10,key:b}]){
    const ws=await connect(a);
    ws.fromClient(frame);assert.ok(ws.closed);
  }
  const sender=await connect(a);
  for(let i=0;i<30;i++)sender.fromClient({position:pos});
  assert.ok(sender.closed);
  await post(b,'sync',{wantMotion:true});
  for(let i=0;i<6;i++)await open();
  assert.equal((await get()).status,403);
  t.mock.timers.tick(5001);
  const peer=await connect(b);
  await post(b,'sync',{away:true});
  assert.ok(peer.closed);
});
