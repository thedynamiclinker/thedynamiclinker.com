import {porch} from './trust-fixture.mjs';
import {link,profile} from './trust-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch} from '../ancestral/porch.mjs';
const root='0'.repeat(64),m='1'.repeat(64),r='2'.repeat(64),tablet='3'.repeat(64);
const digest=s=>createHash('sha256').update(s).digest('hex');
const store=new Map();
const ctx={storage:{list:({prefix})=>new Map([...store].filter(([k])=>k.startsWith(prefix))),delete:k=>store.delete(k),
    get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v))},blockConcurrencyWhile:f=>f()};
let obj,env={ANCESTRAL_PORCH:{getByName:n=>{assert.equal(n,'family:v1');return {fetch:(u,q)=>obj.fetch(new Request(u,q))};}}};
let id='1'.repeat(32),tick=0;
async function send(key,op,extra={},expected=200){
  const position={place:'town-walk:paris',day:20261228,x:117,y:151,walking:false,face:'right'};
  const data={id,key,family:true,op,session:key.slice(0,24),tick:++tick,position,other:key===root?'mei':'jason',...extra};
  const res=await porch(new Request('https://test/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
  const body=await res.json();
  assert.equal(res.status,expected,JSON.stringify(body));return body;
}
const mei={role:'mei',phone:'+12025550110'},ramya={role:'ramya',phone:'+12025550111'};
test('Only the pinned device may assign. Replays, wrong roles, expired invites, lost phones and stale sessions',async()=>{
  obj=new AncestralPorch(ctx);
  await send(root,'family-me',{},503);
  env.ANCESTRAL_OWNER_SHA256=digest(root);
  obj=new AncestralPorch(ctx,env);
  assert.equal((await send(root,'family-ready')).fingerprint,digest(root));
  id=(await send(root,'family-me')).id;
  await send(root,'family-invite',mei,410);
  await send(m,'family-prove',{ticket:'a'.repeat(32),code:'12345678'},410);
  const offer={role:'mei',contact:mei.phone,profile:profile('Mei')};
  await send(m,'trust-invite',offer,403);
  await send(root,'trust-invite',{...offer,role:'jason'},403);
  const invite=await send(root,'trust-invite',offer);
  const ticket=invite.ticket;
  await send(root,'trust-invite',{...offer,role:'ramya'},409);
  await send(root,'trust-claim',{ticket},409);
  const claim=await send(m,'trust-claim',{ticket});
  assert.equal(claim.channel,'sms');
  assert.equal(claim.contact,undefined);
  await send(r,'trust-claim',{ticket},409);
  await send(m,'family-me',{},403);
  await send(root,'trust-confirm',{ticket,proof:'0'.repeat(32),checked:true},403);
  await send(root,'trust-confirm',claim,403);
  const result=await send(root,'trust-confirm',{...claim,role:'ramya',checked:true});
  assert.equal(result.as,'mei');
  await send(root,'trust-confirm',{...claim,checked:true},410);
  await send(m,'family-list',{},403);
  await send(root,'trust-invite',{...offer,contact:ramya.phone},409);
  await link(send,root,tablet,'mei',mei.phone);
  await send(m,'sync',{as:'jason'},403);
  await send(m,'sync',{accountId:'stale-assignment'},403);
  const details=await send(m,'family-me');
  assert.equal(details.fingerprint,digest(m));
  await send(m,'sync',{accountId:details.accountId,as:'mei'});
  await send(tablet,'sync',{},409);
  await send(tablet,'take');
  await send(m,'sync',{},409);
  await link(send,root,r,'ramya',ramya.phone);
  const yard={seed:{}};
  await send(r,'sync',{yard});
  const view=await send(root,'sync',{yard});
  assert.deepEqual(Object.keys(view.visitors),['mei','ramya']);
  assert.ok(!JSON.stringify(view).includes(mei.phone));
  await send(tablet,'send',{kind:'note',line:'Hello Jason',nonce:'a'.repeat(24)});
  assert.equal((await send(root,'sync')).entries[0].line,'Hello Jason');
  assert.deepEqual((await send(r,'sync')).entries,[]);
  obj=new AncestralPorch(ctx,env);
  assert.equal((await send(tablet,'sync')).as,'mei');
  await send(root,'family-revoke',mei);
  for(const key of [m,tablet])await send(key,'sync',{},403);
  await send(r,'family-logout');
  await send(r,'sync',{},403);
  assert.deepEqual((await send(root,'family-me')).people,[]);
  assert.deepEqual((await send(root,'sync')).people,[]);
  await send(root,'send',{other:'ramya',kind:'note',nonce:'b'.repeat(24),line:'Off duty'},409);
  const cancelled=await send(root,'trust-invite',offer);
  await send(root,'trust-cancel',cancelled);
  await send(m,'trust-claim',cancelled,410);
  const stale=await send(root,'trust-invite',offer);
  store.get('trust:invitation:'+stale.ticket).until=0;
  await send(m,'trust-claim',stale,410);
});

test('Wilmington doors close at 8:30 Eastern for just the family visit, including active footsteps',async t=>{
  const mark='4'.repeat(64),susie='5'.repeat(64),visitor='6'.repeat(64);
  const role=k=>'p'+k.slice(0,12);
  const start=Date.UTC(2026,11,31,1,29,59);
  t.mock.timers.enable({apis:['Date'],now:start});
  store.clear();
  env.ANCESTRAL_OWNER_SHA256=digest(root);
  obj=new AncestralPorch(ctx,env);
  id=(await send(root,'family-me')).id;
  const book=store.get('family');
  book.seats={mei:{devices:[digest(m)]},ramya:{devices:[digest(r)]}};
  book.tablet={owner:digest(root),device:digest(tablet),account:'tablet'};
  book.players={};book.identities={};
  for(const [device,castId] of [[mark,'mark'],[susie,'susie'],[visitor,'a-friend']]){
    const card={account:device.slice(0,32),profile:{...profile('Mark'),castId}};
    book.players[role(device)]={...card,device:digest(device)};
    book.identities[role(device)]={...card,issuer:'jason'};
  }
  const pose=(place,extra={})=>({place,day:20261230,face:'up',x:11,y:12,preview:false,age:3,...extra});
  const sync=(key,place,extra={},p={})=>send(key,'sync',{position:pose(place,p),...extra});
  const inside='parents-up';
  const lines=[];
  for(const [key,k] of [[root,'jason'],[visitor,role(visitor)]]){
    const response=await sync(key,inside,{wantMotion:true});
    assert.ok(response.motion);
    if(key===visitor)assert.equal(response.presence.place,inside);
    const seat=obj.steps.seats.get(k),frames=[];
    const ws={send:s=>frames.push(JSON.parse(s)),close(){}};
    lines.push({line:seat.line={seat,ws,credit:15,last:start},frames});
  }
  const move=i=>obj.steps.receive(lines[i].line,JSON.stringify({position:pose(inside)}));
  move(0);move(1);
  assert.deepEqual(lines.map(x=>x.frames.length),[1,1]);
  t.mock.timers.tick(1000);
  move(0);move(1);
  assert.deepEqual(lines.map(x=>x.frames.length),[1,1]);
  assert.equal((await sync(root,inside)).visitors[role(visitor)],undefined);
  for(const k of [m,r,tablet,mark,susie]){
    const response=await sync(k,'parents-loft');
    assert.equal(response.wilmingtonResident,true);
    assert.equal(response.wilmingtonStay,false);
    assert.equal(response.presence.place,inside);
  }
  for(const place of ['parents',inside,'parents-loft']){
    const denied=await sync(visitor,place,{castId:'mark',wilmingtonStay:true,follow:'jason'});
    assert.equal(denied.wilmingtonResident,false);
    assert.equal(denied.following,'');
    assert.equal(denied.presence,null);
    assert.deepEqual(denied.visitors,{});
  }
  await sync(visitor,'parents-yard');
  assert.equal((await sync(root,inside)).visitors[role(visitor)].place,'parents-yard');
  for(const [min,open] of [[44,false],[45,true]]){
    t.mock.timers.setTime(Date.UTC(2027,0,2,11,min));
    await sync(root,inside);
    assert.equal(!!(await sync(visitor,inside)).presence,open);
  }

  // No accidental carry-over from the scheduled trip. Summer uses EDT.
  t.mock.timers.setTime(Date.UTC(2027,6,3,0,30));
  assert.equal((await sync(root,inside)).wilmingtonStay,false);
  assert.equal((await sync(visitor,inside,{wilmingtonStay:true})).presence.place,inside);
  assert.equal((await sync(tablet,inside,{wilmingtonStay:true})).wilmingtonStay,false);
  assert.equal((await sync(m,'parents-yard')).wilmingtonStay,false);
  const replay={preview:true,day:20261231,minutes:1230};
  assert.equal((await sync(visitor,inside,{},replay)).presence,null);
  assert.equal((await sync(r,inside,{wilmingtonStay:true},replay)).wilmingtonStay,false);
  assert.equal((await sync(visitor,inside)).visitors.ramya,undefined);
  assert.equal((await sync(r,'parents-loft')).wilmingtonStay,true);
  assert.equal((await sync(visitor,inside)).presence,null);
  assert.equal((await sync(root,'outside',{},{townId:'austin'})).wilmingtonStay,true);
  assert.equal((await sync(r,'rabbit',{},replay)).wilmingtonStay,true);
  assert.equal((await sync(r,'parents')).wilmingtonStay,true);
  assert.equal((await sync(m,'upstairs')).wilmingtonStay,false);
  assert.equal((await sync(root,'neighbor-street',{wilmingtonStay:true})).wilmingtonStay,false);
  assert.equal((await sync(root,inside,{wilmingtonStay:true})).wilmingtonStay,true);
  obj=new AncestralPorch(ctx,env);
  assert.equal((await sync(visitor,inside)).wilmingtonStay,true);
  assert.equal((await sync(root,'crossroads:wilmington')).wilmingtonStay,true);
  assert.equal((await sync(m,'airport:paris')).wilmingtonStay,false);
  assert.equal((await sync(m,inside,{wilmingtonStay:true})).wilmingtonStay,true);
  assert.equal((await sync(r,inside,{wilmingtonStay:false})).wilmingtonStay,false);
  assert.equal((await sync(r,inside,{wilmingtonStay:true})).wilmingtonStay,true);
  t.mock.timers.tick(72*3600000);
  obj=new AncestralPorch(ctx,env);
  const afterWeekend=await sync(visitor,inside);
  assert.equal(afterWeekend.wilmingtonStay,true);
  assert.equal(afterWeekend.presence,null);
  assert.equal((await sync(r,'crossroads:wilmington')).wilmingtonStay,true);
  assert.equal((await sync(m,'airport:charlotte')).wilmingtonStay,false);
  assert.equal((await sync(visitor,inside)).wilmingtonStay,false);
});
