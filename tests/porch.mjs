import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';
const id='e'.repeat(32), a='a'.repeat(64), b='b'.repeat(64), c='c'.repeat(64), ticket='d'.repeat(64);
const pos={x:10,y:117,face:'up',day:20261228,place:'rabbit',walking:false};
function fixture(){
  let data,init,obj;
  const ctx={blockConcurrencyWhile:f=>init=f(),storage:{get:()=>structuredClone(data),put:(_,v)=>data=structuredClone(v),deleteAll:()=>data=null,setAlarm(){},deleteAlarm(){}},waitUntil(){}};
  async function start(){obj=new AncestralPorch(ctx);await init;}
  const env={ANCESTRAL_PORCH:{getByName:key=>({fetch:(url,request)=>obj.fetch(new Request(url,request))})}};
  async function call(key,op,args={},status=200){
    const result=await porch(new Request('https://local/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,key,op,...args})}),env);
    const value=await result.json();
    assert.equal(result.status,status,JSON.stringify(value));
    return value;
  }
  return {start,call,read:()=>data,expire:()=>obj.alarm()};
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
  await call(a,'invite',invite);await expire();await call(a,'sync',{},410);
});
