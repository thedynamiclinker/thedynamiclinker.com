import {link} from './trust-fixture.mjs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{AncestralPorch} from '../worker.mjs';

const host='a'.repeat(64),guest='b'.repeat(64),stranger='c'.repeat(64),ticket='d'.repeat(64);
const id='1'.repeat(32),otherId='2'.repeat(32),empty='0'.repeat(32);
const invite={as:'jason',other:'luna',quick:true,ticket};
const index='walk-codes:v1',minute=60000;

// Keep separate instances and storage for the room and the code directory.
function fixture(t,organizer){
  const pin=organizer&&createHash('sha256').update(organizer).digest('hex');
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
          list:({prefix})=>new Map([...store].filter(([k])=>k.startsWith(prefix))),
          get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v)),
          delete:k=>store.delete(k),deleteAll:()=>store.clear(),
          setAlarm:at=>alarms.set(name,at),deleteAlarm:()=>alarms.delete(name)
        }
      },{ANCESTRAL_OWNER_SHA256:pin});
      instances.set(name,{
        fetch:async(url,init)=>{await pending;return object.fetch(new Request(url,init));},
        alarm:async()=>{await pending;await object.alarm();}
      });
    }
    return instances.get(name);
  }
  const env={ANCESTRAL_OWNER_SHA256:pin,ANCESTRAL_PORCH:{getByName}};
  async function call(key,op,fields={},expected=200,source='192.0.2.20'){
    const res=await worker.fetch(new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/together',{
      method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':source},
      body:JSON.stringify({id:op.startsWith('play-')?undefined:op==='walk-preview'?empty:id,key,op,...fields})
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

test('Only the organizer can bring an approved Luna walk into the shared family garden',async t=>{
  const organizer='9'.repeat(64),{call,restart}=fixture(t,organizer);
  const family={family:true};
  const world=await call(organizer,'family-me',family);
  const position={place:'parents',day:20261228,face:'up',x:150,y:84};
  const shared={...family,id:world.id,session:'0'.repeat(24),position,other:'jason',tick:1};
  await call(organizer,'sync',{...shared,other:'mei',yard:{seed:{}}});
  await call(host,'invite',{as:'jason',other:'luna',ticket});
  const {check}=await call(guest,'knock',{ticket});
  await call(host,'tablet-pair',{organizer},403);
  await call(host,'accept',{check});
  await call(host,'tablet-pair',{organizer:stranger},403);
  await call(stranger,'tablet-pair',{organizer},403);
  await call(guest,'family-me',family,403);
  assert.deepEqual(await call(host,'tablet-pair',{organizer,device:stranger}),{linked:true});
  await call(stranger,'family-me',family,403);
  assert.equal((await call(guest,'sync')).tablet,true);
  const info=await call(guest,'family-me',family);
  assert.equal(info.id,world.id);
  assert.equal(info.as,'luna');
  assert.equal(info.owner,false);
  await call(guest,'family-list',family,403);
  await call(guest,'trust-me',family,403);
  await call(guest,'take',{...shared,as:'mei'},403);
  const square='soil:10:181';
  const arrival=await call(guest,'sync',{...shared,yard:{seed:{[square]:['turnip']}}});
  assert.equal(arrival.visitors.jason.place,'parents');
  const view=await call(organizer,'sync',{...shared,tick:2,other:'luna',yard:{rev:-1}});
  assert.deepEqual(view.people,['luna']);
  assert.equal(view.visitors.luna.place,'parents');
  assert.equal(view.yard.plots[square].crop,'turnip');
  restart();
  assert.equal((await call(guest,'family-me',family)).accountId,info.accountId);
  const {tablet}=await call(organizer,'family-tablet',family);
  await call(guest,'family-unpair',{...family,tablet},403);
  await call(organizer,'family-unpair',{...family,tablet:'wrong'},409);
  await call(organizer,'family-unpair',{...family,tablet});
  await call(guest,'family-me',family,403);
  await call(host,'tablet-pair',{organizer},410);
  assert.deepEqual((await call(organizer,'family-me',family)).people,[]);
});

const profile={name:'Rowan',sex:'Male',appearance:{sex:'Male',skin:'#e8b089',hairColor:'#4b3016',eyes:'#4d3932',hair:2}};
const roles={mei:guest,ramya:stranger,luna:'4'.repeat(64)};
const atHome={session:'0'.repeat(24),tick:1,position:{place:'parents',day:20261228,face:'up',x:150,y:84}};

const home={family:true,group:'home'};
const adult='8'.repeat(64);

async function offer(call,issuer,role,card){
  // Ignore the request's local character. The issuer comes from the server.
  const result=await call(issuer,'play-offer',{host:'ramya',role,profile:card});
  assert.match(result.code,/^\d{6}$/);
  assert.match(result.claim,/^[0-9a-f]{32}$/);
  assert.equal(result.group,'home');
  assert.equal(result.remainingMs,10*minute);
  assert.equal(result.linkRemainingMs,24*60*minute);
  if(card)assert.match(result.role,/^p[0-9a-f]{12}$/);
  else assert.equal(result.role,role);
  return result;
}

async function pair(call,issuer,key,role,card){
  const r=await offer(call,issuer,role,card);
  const {claim}=r;
  const name=card?.name||role[0].toUpperCase()+role.slice(1);
  assert.deepEqual(await call(key,'play-link',{claim}),{group:'home',role:r.role,name,from:r.host,claim,done:true});
  assert.deepEqual(await call(issuer,'play-status',{claim}),{requested:true,done:true});
  const info=await call(key,'family-me',home);
  assert.equal(info.as,r.role);
  assert.equal(info.playOnly,true);
  assert.equal(info.owner,false);
  return info;
}

test('Codes and links join instantly, share one redemption and survive same-device retries',async t=>{
  const {call,restart,stores}=fixture(t,host);
  await call(guest,'play-offer',{host:'jason',role:'mei'},403);
  await call(host,'play-offer',{role:'jason'},409);
  await call(host,'play-offer',{role:'custom',profile:{name:'Rowan'}},400);
  await call(host,'play-offer',{role:'mei',group:otherId},410);
  await call(host,'family-me',{...home,group:id},403);
  const mei=await offer(call,host,'mei');
  const luna=await offer(call,host,'luna');
  assert.equal(mei.host,'jason');
  assert.equal(luna.host,'jason');
  assert.notEqual(mei.claim,luna.claim);
  assert.deepEqual(await call(host,'play-status',{claim:mei.claim}),{requested:false,done:false});
  for(const value of [host,guest,luna.claim,mei.claim])assert.ok(!JSON.stringify([...stores.get(index)]).includes(value));
  const {code}=luna;
  await call(host,'walk-preview',{code},409);
  await call(guest,'knock',{code},410);
  const peek=await call(guest,'walk-preview',{code});
  assert.notEqual(peek.claim,luna.claim);
  assert.deepEqual(peek,{play:true,claim:peek.claim,group:'home',role:'luna',from:'jason',name:'Luna'});
  await call(guest,'play-link',{claim:peek.claim},410);
  await call(guest,'play-join',{claim:peek.claim,code:mei.code},410);
  await call(guest,'play-join',{claim:otherId,code},410);
  await call(guest,'family-me',home,403);
  const request={claim:peek.claim,code};
  const joined=await call(guest,'play-join',request);
  assert.deepEqual(joined,{group:'home',role:'luna',name:'Luna',from:'jason',claim:peek.claim,done:true});
  const first=await call(guest,'family-me',home);
  assert.equal(first.tablet,true);
  restart();
  assert.deepEqual(await call(guest,'play-join',request),joined);
  assert.deepEqual(await call(guest,'play-link',{claim:luna.claim}),{...joined,claim:luna.claim});
  assert.equal((await call(guest,'family-me',home)).accountId,first.accountId);
  await call(stranger,'play-link',{claim:luna.claim},410);
  await call(stranger,'play-join',request,410);
  await call(stranger,'walk-preview',{code},410);
  await call(guest,'play-offer',{host:'jason',role:'ramya'},403);
  await call(guest,'play-link',{claim:mei.claim},409);
  await call(host,'play-link',{claim:mei.claim},409);
  const direct=await call(stranger,'play-link',{claim:mei.claim});
  assert.equal(direct.role,'mei');
  assert.equal(direct.done,true);
  await call(adult,'play-join',{code:mei.code,claim:mei.claim},410);
  assert.equal((await call(host,'play-status',{claim:mei.claim})).done,true);
  assert.ok(![...stores.keys()].some(k=>k.startsWith('play:')));
});

test('Only replaced or canceled characters lose their code. Links work for a day, codes for ten minutes',async t=>{
  const {call,restart}=fixture(t,host);
  const old=await offer(call,host,'ramya');
  const mei=await offer(call,host,'mei');
  const ramya=await offer(call,host,'ramya');
  await call(guest,'play-link',{claim:old.claim},410);
  await call(guest,'walk-preview',{code:old.code},410);
  await call(guest,'play-cancel',{claim:ramya.claim},410);
  assert.deepEqual(await call(host,'play-cancel',{claim:ramya.claim}),{cancelled:true});
  await call(guest,'play-link',{claim:ramya.claim},410);
  await call(guest,'walk-preview',{code:ramya.code},410);
  const luna=await offer(call,host,'luna');
  const {claim}=await call(guest,'walk-preview',{code:mei.code});
  t.mock.timers.tick(10*minute);
  restart();
  await call(guest,'walk-preview',{code:mei.code},410);
  await call(guest,'play-join',{code:mei.code,claim},410);
  await call(guest,'play-link',{claim},410);
  t.mock.timers.tick((24*60-10)*minute-1);
  const first=await call(guest,'play-link',{claim:mei.claim});
  restart();
  assert.deepEqual(await call(guest,'play-link',{claim:mei.claim}),first);
  t.mock.timers.tick(1);
  await call(stranger,'play-link',{claim:luna.claim},410);
  assert.equal((await call(guest,'family-me',home)).as,'mei');
});

test('Linked Mei, Ramya and Luna can follow after a restart without granting account access or trusting display names',async t=>{
  const {call,restart}=fixture(t,host);
  const {id}=await pair(call,host,roles.mei,'mei');
  await pair(call,host,roles.luna,'luna');
  await pair(call,host,roles.ramya,'ramya');
  await pair(call,host,adult,'custom',{...profile,name:'Mei'});
  restart();
  const shared={...home,...atHome,id};
  await call(host,'sync',{...shared,other:'mei'});
  const request={...shared,other:'jason',follow:'jason'};
  for(const key of Object.values(roles)){
    assert.equal((await call(key,'sync',request)).following,'jason');
    await call(key,'trust-me',home,403);
    await call(key,'family-list',home,403);
  }
  assert.equal((await call(adult,'sync',request)).followError,'denied');
  await call(adult,'sync',{...request,tick:2,as:'mei'},403);
  await call(roles.ramya,'sync',{...request,tick:2,as:'mei'},403);
  for(const role of ['luna','ramya']){
    await call(host,'play-remove',{role});
    await call(roles[role],'sync',{...request,tick:2},403);
  }
});

test('Authorized adults share one garden, custom profiles, presence and persistent roles without granting trust',async t=>{
  const {call,restart,stores}=fixture(t,host);
  const world=await call(host,'family-me',home);
  const members={...roles},accounts=new Map();
  const mei=await pair(call,host,guest,'mei');
  accounts.set('mei',mei.accountId);
  const ramya=await offer(call,guest,'ramya');
  assert.equal(ramya.host,'mei');
  await call(guest,'play-offer',{role:'jason'},409);
  assert.equal((await call(stranger,'play-join',{code:ramya.code,claim:ramya.claim})).from,'mei');
  accounts.set('ramya',(await call(stranger,'family-me',home)).accountId);
  const custom=await pair(call,stranger,adult,'custom',{...profile,history:'private history',phone:'private phone'});
  accounts.set(custom.as,custom.accountId);
  const luna=await pair(call,adult,roles.luna,'luna');
  accounts.set('luna',luna.accountId);
  members[custom.as]=adult;
  const shared={...home,...atHome,id:world.id};
  const square='soil:10:181';
  await call(host,'sync',{...shared,other:'luna',yard:{seed:{[square]:['turnip']}}});
  for(const [role,key] of Object.entries(members)){
    await call(key,'trust-me',home,403);
    await call(key,'family-list',home,403);
    const view=await call(key,'sync',{...shared,as:role,accountId:accounts.get(role),other:'jason',yard:{seed:{}}});
    assert.equal(view.visitors.jason.place,'parents');
    assert.equal(view.yard.plots[square].crop,'turnip');
    assert.equal(view.yard.joined,true);
    await call(key,'take',{...shared,as:'jason',other:'mei'},403);
  }
  const view=await call(host,'sync',{...shared,tick:2,other:custom.as});
  assert.deepEqual(Object.keys(view.visitors).sort(),Object.keys(members).sort());
  assert.deepEqual(view.profiles,{[custom.as]:profile});
  assert.ok(!JSON.stringify([...stores.get(index)]).includes(profile.name));
  assert.deepEqual((await call(host,'family-list',home)).seats.map(s=>s.devices),[0,0]);
  t.mock.timers.tick(30*24*60*minute);
  restart();
  for(const [role,key] of Object.entries(members)){
    const info=await call(key,'family-me',home);
    assert.equal(info.accountId,accounts.get(role));
    assert.equal(info.as,role);
    assert.equal(info.id,world.id);
  }
  const stale=await offer(call,guest,'ramya');
  await call(guest,'play-remove',{role:'luna'},403);
  for(const role of Object.keys(members))assert.deepEqual(await call(host,'play-remove',{role}),{removed:true});
  restart();
  await call(adult,'play-link',{claim:stale.claim},410);
  for(const key of Object.values(members))await call(key,'family-me',home,403);
  assert.deepEqual(await call(host,'family-tablet',home),{tablet:null});
  assert.deepEqual((await call(host,'family-me',home)).roster,['jason']);
});

test('Trusted Mei may invite a second play-only Mei without handing over her account or old letters',async t=>{
  const {call,restart}=fixture(t,host);
  await link(call,host,guest,'mei','+12025550110');
  const trusted=await call(guest,'family-me',home);
  const shared={...home,id:trusted.id,...atHome};
  await call(host,'send',{...shared,other:'mei',kind:'note',line:'Earlier letter',nonce:'a'.repeat(24)});
  const second=await offer(call,guest,'mei');
  assert.equal(second.host,'mei');
  assert.equal((await call(stranger,'play-link',{claim:second.claim})).from,'mei');
  const game=await call(stranger,'family-me',home);
  assert.notEqual(game.accountId,trusted.accountId);
  assert.equal(game.playOnly,true);
  assert.equal(game.as,'mei');
  assert.deepEqual(game.roster,['jason','mei']);
  assert.equal(game.removable,undefined);
  assert.deepEqual((await call(host,'family-me',home)).removable,['mei']);
  await call(stranger,'trust-me',home,403);
  assert.deepEqual((await call(stranger,'sync',{...shared,other:'jason'})).entries,[]);
  const luna=await offer(call,host,'luna');
  await call(guest,'play-link',{claim:luna.claim},409);
  await call(stranger,'play-link',{claim:luna.claim},409);
  await call(host,'play-remove',{role:'mei'});
  restart();
  await call(stranger,'family-me',home,403);
  await call(stranger,'play-link',{claim:second.claim},410);
  assert.equal((await call(guest,'trust-me',home)).linked,true);
  assert.equal((await call(guest,'family-me',home)).accountId,trusted.accountId);
  assert.equal((await call(guest,'sync',{...shared,other:'jason'})).entries[0].line,'Earlier letter');
});

test('Reusing a garden slot starts fresh imports and receipts without clearing shared crops',async t=>{
  const {call,restart}=fixture(t,host);
  const first=await pair(call,host,guest,'custom',profile);
  const shared={...home,...atHome,id:first.id,other:'jason'};
  const tag='b'.repeat(16),square='soil:10:181',second='soil:29:181';
  const old=await call(guest,'sync',{...shared,yard:{seed:{[square]:['bean']},ops:[[tag,square,'seed:bean','water']]}});
  assert.deepEqual(old.yard.ack,[[tag,true]]);
  await call(host,'play-remove',{role:first.as});
  restart();
  const next=await pair(call,host,stranger,'custom',{...profile,name:'Taylor'});
  assert.notEqual(first.as,next.as);
  const current=await call(stranger,'sync',{...shared,yard:{seed:{[second]:['turnip']},ops:[[tag,square,'','water']]}});
  assert.deepEqual(current.yard.ack,[[tag,false]]);
  assert.equal(current.yard.plots[square].crop,'bean');
  assert.equal(current.yard.plots[second].crop,'turnip');
});

test('Code issuance and 24 custom characters are bounded independently of named roles',async t=>{
  const {call,restart}=fixture(t,host);
  const fields={role:'custom',profile};
  await pair(call,host,adult,'mei');
  t.mock.timers.tick(minute);
  let first;
  for(let i=0;i<24;i++){
    if(i&&i%8===0){
      restart();
      await call(host,'play-offer',fields,429);
      t.mock.timers.tick(minute);
    }
    const member=await pair(call,host,String(i+1).padStart(64,'0'),'custom',{...profile,name:'Player '+i});
    first??=member;
  }
  t.mock.timers.tick(minute);
  await call(host,'play-offer',fields,409);
  await call(host,'play-remove',{role:first.as});
  const next=await pair(call,host,guest,'custom',profile);
  assert.equal(next.roster.length,26);
  assert.ok(!next.roster.includes(first.as));
});

test('Twenty invitations to separate contacts survive restart, disambiguate names and never replace joined players',async t=>{
  const {call,restart,stores}=fixture(t,host);
  const contact=i=>({contact:i.toString(16).padStart(32,'0'),linked:false,role:'custom',profile:{...profile,name:'Alex'}});
  await call(guest,'play-contact',contact(1),403);
  await call(host,'play-contact',{...contact(1),role:'jason'},409);
  await call(host,'play-contact',{...contact(1),contact:'a@example.invalid'},400);
  const batch=[];
  for(let i=1;i<=20;i++)batch.push(await call(host,'play-contact',contact(i)));
  for(const k of ['claim','code','role'])assert.equal(new Set(batch.map(row=>row[k])).size,20);
  const sameNameA=await call(host,'play-contact',{...contact(23),linked:true});
  const sameNameB=await call(host,'play-contact',{...contact(24),linked:true});
  assert.notEqual(sameNameA.role,sameNameB.role);
  const mei=await call(host,'play-contact',{...contact(21),linked:true,role:'mei'});
  const luna=await call(host,'play-contact',{...contact(22),linked:true,role:'luna'});
  assert.notEqual(mei.claim,luna.claim);
  assert.equal((await call(host,'play-offer',{role:'ramya'})).role,'ramya');
  restart();
  const world=await call(host,'family-me',home);
  for(let i=0;i<20;i++){
    const key=(i+1).toString(16).padStart(64,'0'),row=batch[i];
    const joined=await call(key,'play-link',{claim:row.claim});
    assert.equal(joined.role,row.role);
    const state=await call(key,'family-me',home);
    assert.equal(state.id,world.id);
    assert.equal(state.roster.length,i+2);
    assert.ok(!JSON.stringify(state.profiles).includes(contact(1).contact));
  }
  assert.deepEqual(await call(host,'play-contact',contact(1)),{joined:true,role:batch[0].role});
  assert.equal((await call(guest,'play-link',{claim:mei.claim})).role,'mei');
  assert.equal((await call(stranger,'play-link',{claim:luna.claim})).role,'luna');
  assert.deepEqual(await call(host,'play-contact',{...contact(21),linked:true,role:'mei'}),{joined:true,role:'mei'});
  await call(guest,'play-contact',{...contact(21),linked:true,role:'mei'},409);
  await call(stranger,'play-contact',contact(23),403);
  assert.equal((await call(host,'family-me',home)).roster.length,23);
  assert.ok(!JSON.stringify([...stores.get(index)]).includes('Alex'));
});
