import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';
const id='e'.repeat(32), a='a'.repeat(64), b='b'.repeat(64), c='c'.repeat(64), ticket='d'.repeat(64);
const pos={x:10,y:117,face:'up',day:20261228,place:'rabbit',walking:false};
function fixture(){
  let init,obj;
  const data=new Map();
  const ctx={blockConcurrencyWhile:f=>init=f(),storage:{get:k=>structuredClone(data.get(k)),put:(k,v)=>data.set(k,structuredClone(v)),deleteAll:()=>data.clear(),setAlarm(){},deleteAlarm(){}},waitUntil(){}};
  async function start(){obj=new AncestralPorch(ctx);await init;}
  const env={ANCESTRAL_PORCH:{getByName:key=>({fetch:(url,request)=>obj.fetch(new Request(url,request))})}};
  async function call(key,op,args={},status=200){
    const result=await porch(new Request('https://local/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,key,op,...args})}),env);
    const value=await result.json();
    assert.equal(result.status,status,JSON.stringify(value));
    return value;
  }
  return {start,call,read:()=>data.get('room'),expire:()=>obj.alarm()};
}
test('Invitation, device confirmation, live position, memory, wake-up, disconnect',async()=>{
  const {start,call,read,expire}=fixture();await start();
  const invite={as:'jason',other:'ramya',ticket};
  await call(a,'invite',invite);
  await call(c,'sync',{},403);
  await call(b,'knock',{ticket:c},403);
  const pending=await call(b,'knock',{ticket});
  assert.equal(pending.as,'ramya');
  const check=(await call(a,'sync')).check;
  assert.equal(pending.check,check);
  await call(c,'knock',{ticket},409);
  await call(b,'send',{line:'hello'},409);
  await call(b,'accept',{check},409);
  await call(a,'accept',{check:'typo'},409);
  await call(a,'accept',{check});
  await call(c,'knock',{ticket},403);
  await call(b,'sync',{position:{...pos,profile:'must not cross'}});
  assert.deepEqual((await call(a,'sync')).presence,pos);
  assert.ok(!JSON.stringify(read()).includes(ticket));
  const msg={kind:'memory',line:'Our first kitchen',nonce:'a'.repeat(24),position:pos};
  await call(a,'send',msg);await call(a,'send',msg);
  await call(a,'answer',{entry:1,yes:true},409);
  await call(b,'answer',{entry:1,yes:true});
  await start();
  const after=await call(a,'sync');
  assert.equal(after.presence,null);assert.equal(after.entries.length,1);
  assert.equal(after.entries[0].agreed,true);assert.equal(after.entries[0].day,pos.day);
  assert.equal((await call(b,'sync',{since:after.seq})).entries,undefined);
  assert.ok((await call(b,'bell-key')).public);
  await call(b,'bell',{endpoint:'https://malicious.example/something'},400);
  await call(b,'close');await call(a,'sync',{},410);
  await call(a,'invite',invite);read().expires=1;await start();await expire();await call(a,'sync',{},410);
});
test('Households outlive alarms, heartbeats and the recent letters window',async t=>{
  const {start,call,read,expire}=fixture();
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,28)});
  await start();
  await call(a,'invite',{as:'jason',other:'ramya',ticket});
  const {check}=await call(b,'knock',{ticket});
  await call(a,'accept',{check});
  assert.equal(read().expires,undefined);
  const session='e'.repeat(24), second='f'.repeat(24);
  const walk=(tick,tab=session,away=false)=>call(b,'sync',{position:pos,tick,session:tab,away});
  await walk(1);
  assert.equal((await call(a,'sync')).presenceMs,8000);
  await walk(3,session,true);
  await walk(2);
  assert.equal((await call(a,'sync')).presence,null);
  await walk(4);
  await walk(1,second);
  await walk(5,session,true);
  assert.deepEqual((await call(a,'sync')).presence,pos);
  t.mock.timers.tick(8001);
  assert.equal((await call(a,'sync')).presence,null);
  await call(a,'send',{kind:'memory',line:'Winter morning',nonce:'a'.repeat(24),position:pos});
  await call(b,'answer',{entry:1,yes:true});
  for(let i=0;i<46;i++){
    t.mock.timers.tick(1000);
    await call(a,'send',{kind:'note',line:'Letter '+i,nonce:i.toString(16).padStart(24,'0')});
  }
  t.mock.timers.tick(366*86400000);
  await start();await expire();
  const msg=await call(b,'sync');
  assert.equal(msg.entries[0].line,'Winter morning');
  assert.equal(msg.entries.at(-1).line,'Letter 45');
  assert.equal(msg.entries.length,41);
  assert.equal(msg.presence,null);
  assert.ok(!JSON.stringify(read()).includes(session));
  await call(a,'close');await start();await call(b,'sync',{},410);
});

test('One garden, no uninvited edits, exactly one harvest even after restart',async t=>{
  const {start,call,read}=fixture();
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,28)});
  await start();
  const key='soil:10:181';
  const step=(tag,prev,action)=>[tag.repeat(16),key,prev.repeat(16),action,0];
  const sync=(player,op,status)=>call(player,'sync',{world:1,yard:{seed:{},ops:[op]}},status);
  await call(a,'invite',{as:'jason',other:'ramya',ticket});
  const {check}=await call(b,'knock',{ticket});
  await sync(b,step('a','','bean'));
  assert.equal(read().yard,undefined);
  await call(a,'accept',{check});
  await sync(c,step('c','','bean'),403);
  const planted=await sync(a,step('a','','bean'));
  assert.equal(planted.yard.plots[key].crop,'bean');
  const watered=await sync(b,step('b','a','water'));
  assert.equal(watered.yard.plots[key].wet,Date.now());
  await start();t.mock.timers.tick(65000);
  const cut=step('e','b','harvest:bean');
  assert.equal((await sync(a,cut)).yard.ack[0][1],true);
  assert.equal((await sync(b,step('f','b','harvest:bean'))).yard.ack[0][1],false);
  await start();
  assert.equal((await sync(a,cut)).yard.ack[0][1],true);
  assert.equal(read().yard.plots[key].crop,undefined);
  await call(b,'close');
  assert.equal(read(),undefined);
});
