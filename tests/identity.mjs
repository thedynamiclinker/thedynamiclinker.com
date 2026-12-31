import {profile} from './trust-fixture.mjs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{AncestralPorch} from '../worker.mjs';

const host='a'.repeat(64),guest='b'.repeat(64),other='c'.repeat(64),third='d'.repeat(64);
const id='0'.repeat(32),minute=60000;
const email='alex@example.com',phone='+12025550110';
const fields={ref:'a'.repeat(32),email,phone,profile:profile('Alex')};
const proof=text=>{
  const match=text.match(/https:\/\/ld0\.org\/ancestral\/verify\/#([a-f0-9]{64})\b/);
  assert.ok(match,'The provider must receive a verification link');
  return match[1];
};
const organizer={ANCESTRAL_OWNER_EMAIL:'test.owner@gmail.com',ANCESTRAL_OWNER_PHONE:'+12025550199'};
const automatic={RESEND_API_KEY:'fixture',ANCESTRAL_EMAIL_FROM:'test@example.org',
  TWILIO_ACCOUNT_SID:'fixture',TWILIO_AUTH_TOKEN:'fixture',ANCESTRAL_SMS_FROM:'+12025550123'};
const request=(contact,platform='browser',version=2)=>({contact,platform,version});
const status={version:2};

function fixture(t,config={},providerStatus=200){
  const delivered=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.method,'POST');
    if(url==='https://api.resend.com/emails'){
      const body=JSON.parse(options.body);
      assert.equal(body.to.length,1);
      delivered.push({to:body.to[0],proof:proof(body.text)});
    }else{
      assert.equal(url,'https://api.twilio.com/2010-04-01/Accounts/fixture/Messages.json');
      delivered.push({to:options.body.get('To'),proof:proof(options.body.get('Body'))});
    }
    const status=typeof providerStatus==='function'?await providerStatus():providerStatus;
    return Response.json({ok:status===200},{status});
  });
  const organizer=host, tasks=[];
  const pin=organizer&&createHash('sha256').update(organizer).digest('hex');
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,28)});
  const stores=new Map(),instances=new Map(),alarms=new Map();
  function getByName(name){
    if(!instances.has(name)){
      const store=stores.get(name)||new Map();
      stores.set(name,store);
      let pending=Promise.resolve();
      const object=new AncestralPorch({
        blockConcurrencyWhile:fn=>pending=pending.then(fn),waitUntil:p=>tasks.push(p),
        storage:{
          list:({prefix})=>new Map([...store].filter(([k])=>k.startsWith(prefix))),
          get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v)),
          delete:k=>store.delete(k),deleteAll:()=>store.clear(),
          setAlarm:at=>alarms.set(name,at),deleteAlarm:()=>alarms.delete(name)
        }
      },env);
      instances.set(name,{
        fetch:async(url,init)=>{await pending;return object.fetch(new Request(url,init));},
        alarm:async()=>{await pending;await object.alarm();}
      });
    }
    return instances.get(name);
  }
  const env={ANCESTRAL_OWNER_SHA256:pin,...automatic,...config,ANCESTRAL_PORCH:{getByName}};
  async function call(key,op,fields={},expected=200,source='192.0.2.20'){
    const res=await worker.fetch(new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/together',{
      method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':source},
      body:JSON.stringify({id,key,op,family:true,...fields})
    }),env);
    const body=await res.json();
    assert.equal(res.status,expected,JSON.stringify(body));
    assert.equal(res.headers.get('Cache-Control'),'no-store');
    if(op==='identity-list'&&res.ok)
      for(const row of body.assignments)assert.deepEqual(row.requests,[]);
    return body;
  }
  async function inbox(sender=host){
    return (await call(sender,'identity-list')).assignments.flatMap(r=>r.requests);
  }
  async function login(key,contact,sender=host){
    const count=delivered.length;
    const result=await call(key,'identity-request',{contact});
    assert.deepEqual(result,{waiting:true,relay:false});
    assert.deepEqual(await inbox(sender),[]);
    assert.equal(delivered.length,count+1);
    const {to,proof:k}=delivered.at(-1);
    assert.equal(to.toLowerCase(),contact.toLowerCase());
    assert.deepEqual(await call(k,'identity-confirm'),{confirmed:true});
    await call(k,'identity-confirm',{},410);
    await call(k,'family-me',{},403);
    return call(key,'identity-check');
  }
  return {call,restart:()=>instances.clear(),stores,inbox,login,delivered};
}

test('No self-registration, old codes, roles, shared links, pair approvals or client assertions',async t=>{
  const {call,inbox,delivered}=fixture(t);
  for(const op of ['play-offer','play-link','play-join','tablet-pair','walk-code','walk-preview','invite','knock','accept','trust-invite','trust-confirm','trust-claim'])
    await call(guest,op,{code:'123456',family:op.startsWith('trust-')},410);
  await call(guest,'identity-list',{owner:true},403);
  await call(guest,'identity-assign',{...fields,as:'jason'},403);
  await call(host,'identity-assign',{role:'jason',phone},403);
  await call(host,'identity-assign',{role:'mei',phone:'123'},400);
  await call(guest,'identity-request',{contact:'abc'},400);
  await call(guest,'identity-request',{contact:email,family:false},403);
  await call(guest,'identity-request',{contact:email},404);
  await call(guest,'identity-request',request(phone,'ios',3),404);
  assert.equal(delivered.length,0);
  assert.deepEqual(await inbox(),[]);
  await call(guest,'identity-confirm',{contact:email,role:'mei',verified:true},410);
  await call(guest,'family-me',{},403);
  await call(host,'identity-assign',fields);
  assert.deepEqual(await inbox(),[]);
  await call(guest,'identity-check',status,410);
});

test('One assigned channel suffices, devices persist, changing a contact invalidates its approvals and sessions',async t=>{
  const {call,restart,delivered,login}=fixture(t);
  const {role}=await call(host,'identity-assign',fields);
  assert.match(role,/^p[a-f0-9]{12}$/);
  await call(host,'identity-assign',{...fields,ref:'5'.repeat(32),email:'alex+1@example.com',phone:undefined},409);
  assert.equal((await login(guest,email.toUpperCase())).role,role);
  assert.equal((await login(other,phone)).role,role);
  const actor=await call(guest,'family-me');
  assert.equal(actor.playOnly,true);
  assert.equal(actor.owner,false);
  assert.ok(!JSON.stringify(actor).includes(email));
  assert.equal((await call(guest,'space-access',{access:{device:guest}})).grant,null);
  await call(guest,'identity-assign',{role,email},403);
  await call(host,'identity-request',{contact:phone},409);
  t.mock.timers.tick(100*365*24*60*minute);
  restart();
  assert.equal((await call(other,'family-me')).accountId,actor.accountId);
  assert.equal((await call(guest,'identity-check')).role,role);
  await call(third,'identity-request',{contact:email});
  const prev=delivered.at(-1).proof;
  await call(host,'identity-assign',{role,phone,email:'new@example.net'});
  await call(prev,'identity-confirm',{},410);
  await call(guest,'family-me',{},403);
  assert.equal((await call(other,'family-me')).as,role);
  await call(other,'identity-logout');
  await call(other,'family-me',{},403);
  assert.equal((await login(third,phone)).role,role);
  await call(host,'identity-revoke',{role});
  await call(third,'family-me',{},403);
  assert.deepEqual((await call(host,'family-me')).people,[]);
});

test('Jason can disconnect one guest device while the other device and its login address keep working',async t=>{
  const {call,restart,delivered}=fixture(t);
  const {role}=await call(host,'identity-assign',fields);
  for(const [key,platform] of [[guest,'ios'],[other,'android']]){
    await call(key,'identity-request',request(email,platform,3));
    const {proof}=delivered.at(-1);
    const confirmed=await call(proof,'identity-confirm');
    assert.deepEqual(confirmed,{confirmed:true,platform});
    assert.equal((await call(key,'family-me')).as,role);
  }
  const {devices}=await call(host,'identity-list');
  assert.equal(devices.length,3);
  assert.equal(devices.find(d=>d.current).role,'jason');
  const guests=devices.filter(d=>d.role===role);
  assert.equal(guests.length,2);
  assert.ok(guests.every(d=>d.name==='Alex'&&d.id&&d.at&&d.method==='email'&&d.current===false));
  const target=guests.find(d=>d.platform==='ios');
  assert.equal((await call(guest,'identity-list')).devices,undefined);
  await call(other,'identity-disconnect',{device:target.id},403);
  await call(host,'identity-disconnect',{device:target.id});
  restart();
  await call(guest,'family-me',{},403);
  await call(guest,'identity-check',status,410);
  assert.equal((await call(other,'family-me')).as,role);
  const after=await call(host,'identity-list');
  assert.equal(after.devices.length,2);
  assert.ok(!after.devices.some(d=>d.id===target.id));
  assert.equal(after.assignments[0].email,email);
  assert.equal(after.assignments[0].active,true);
  await call(guest,'identity-request',request(email,'browser',3));
  await call(guest,'family-me',{},403);
  assert.deepEqual(await call(delivered.at(-1).proof,'identity-confirm'),{confirmed:true});
  assert.equal((await call(guest,'family-me')).as,role);
});

test('Every admitted player can invite, including two generations of custom characters, with issuer-scoped review',async t=>{
  const {call,inbox,login}=fixture(t);
  const {role}=await call(host,'identity-assign',fields);
  await login(guest,email);
  const child={...fields,phone:undefined,email:'blair@example.org',profile:profile('Blair')};
  const {role:next}=await call(guest,'identity-assign',child);
  assert.notEqual(next,role);
  await login(other,child.email,guest);
  assert.deepEqual(await inbox(),[]);
  assert.equal((await call(other,'family-me')).as,next);
  await call(other,'identity-revoke',{role},403);
  await call(other,'identity-assign',{role:'luna',email:'lee@example.net'});
  await login(third,'lee@example.net',other);
  await call(third,'identity-assign',{...fields,phone:'+12025550111',email:'ivy@example.com',profile:profile('Ivy')});
  const graph=(await call(host,'trust-me')).graph;
  assert.ok(graph.some(x=>x.from==='Alex'&&x.to==='Blair'&&x.status==='claimed'));
  assert.ok(!JSON.stringify(graph).includes(child.email));
  await call(guest,'identity-revoke',{role:next});
  await call(other,'family-me',{},403);
  assert.equal((await call(third,'family-me')).as,'luna');
  assert.equal((await call(host,'identity-list')).assignments.find(x=>x.role==='luna').from,'Jason');
});

test('Pending links are bound to the requester, single-use, cancelable and expire after fifteen minutes',async t=>{
  const {call,delivered,restart}=fixture(t);
  await call(host,'identity-assign',fields);
  async function start(key){
    await call(key,'identity-request',{contact:phone});
    return delivered.at(-1).proof;
  }
  const cancelled=await start(guest);
  await call(guest,'identity-logout');
  await call(cancelled,'identity-confirm',{},410);
  const expired=await start(other);
  t.mock.timers.tick(15*minute);
  restart();
  await call(expired,'identity-confirm',{},410);
  const a=await start(guest),b=await start(other);
  assert.notEqual(a,b);
  await call(a,'identity-confirm',{device:other,role:'jason'});
  assert.equal((await call(guest,'identity-check')).done,true);
  assert.deepEqual(await call(other,'identity-check'),{waiting:true});
  await call(a,'identity-confirm',{},410);
  await call(b,'identity-confirm');
  assert.equal((await call(other,'identity-check')).done,true);
});

test('Cancel while a provider is sending. Its delayed success cannot restore the link',async t=>{
  const sending=Promise.withResolvers(),finish=Promise.withResolvers();
  const {call,delivered}=fixture(t,{},()=>{
    sending.resolve();
    return finish.promise;
  });
  await call(host,'identity-assign',fields);
  const pending=call(guest,'identity-request',request(phone,'ios',3),410);
  await sending.promise;
  assert.deepEqual(await call(guest,'identity-check',{version:3}),{waiting:true,sending:true});
  await call(guest,'identity-logout');
  finish.resolve(200);
  await pending;
  await call(delivered[0].proof,'identity-confirm',{},410);
  await call(guest,'identity-check',{version:3},410);
  await call(guest,'family-me',{},403);
});

test('Automatic delivery uses only the stored destination, with no approval details in the app',async t=>{
  const {call,inbox,delivered}=fixture(t);
  const {role}=await call(host,'identity-assign',fields);
  for(const [device,contact] of [[guest,email.toUpperCase()],[other,phone]]){
    assert.deepEqual(await call(device,'identity-request',{contact,to:'invalid@example.net'}),{waiting:true,relay:false});
  }
  await call(third,'identity-request',{contact:'missing@example.org'},404);
  assert.deepEqual(delivered.map(m=>m.to),[email,phone]);
  assert.deepEqual(await inbox(),[]);
  for(const msg of delivered)await call(msg.proof,'identity-confirm');
  for(const key of [guest,other])assert.equal((await call(key,'family-me')).as,role);
  await call(third,'family-me',{},403);
});

test('Bounded failed requests survive restart. Unknown contacts and failed sends never create a draft',async t=>{
  const {call,inbox,restart,delivered}=fixture(t,{},503);
  await call(host,'identity-assign',fields);
  await call(guest,'identity-request',{contact:email},503);
  assert.deepEqual(await inbox(),[]);
  await call(delivered[0].proof,'identity-confirm',{},410);
  for(let i=0;i<11;i++)await call(other,'identity-request',{contact:'missing'+i+'@example.org'},404);
  restart();
  await call(other,'identity-request',{contact:email},429);
  t.mock.timers.tick(minute);
  await call(other,'identity-request',{contact:phone},503);
});

test('Preexisting assigned phones can recover play without inheriting organizer, mail or developer powers',async t=>{
  const {call,login,stores,restart}=fixture(t);
  await call(host,'family-me');
  const book=stores.get('family:v1').get('family');
  book.seats.mei={account:'c'.repeat(32),devices:[createHash('sha256').update(other).digest('hex')],phone};
  book.players={p111111111111:{account:'e'.repeat(32),device:createHash('sha256').update(third).digest('hex'),slot:4,profile:profile('Sam')}};
  book.offers={old:{role:'p111111111111',issuer:book.seats.mei.devices[0],guest:book.players.p111111111111.device}};
  restart();
  assert.equal((await login(guest,phone)).role,'mei');
  assert.equal((await call(guest,'family-me')).playOnly,true);
  await call(guest,'trust-me',{},403);
  assert.equal((await call(guest,'space-access',{access:{device:guest}})).grant,null);
  assert.equal((await call(other,'family-me')).playOnly,undefined);
  const {devices}=await call(host,'identity-list');
  assert.deepEqual(devices.map(d=>d.name).sort(),['Jason','Mei','Mei','Sam']);
  assert.equal(devices.filter(d=>d.role==='mei').length,2);
  assert.equal(new Set(devices.map(d=>d.id)).size,4);
  assert.equal((await call(other,'identity-list')).assignments[0].name,'Sam');
  assert.equal((await call(third,'family-me')).as,'p111111111111');
  const legacy=devices.find(d=>d.role==='mei'&&d.method==='legacy');
  restart();
  assert.deepEqual((await call(host,'identity-list')).devices.find(d=>d.id===legacy.id),legacy);
  await call(host,'identity-disconnect',{device:legacy.id});
  await call(other,'family-me',{},403);
  assert.equal((await call(guest,'family-me')).as,'mei');
  await call(host,'identity-revoke',{role:'mei'});
  await call(guest,'family-me',{},403);
  await call(other,'family-me',{},403);
  assert.equal((await call(third,'family-me')).as,'p111111111111');
});

test('Phone inbox reuses pre-upgrade letters, isolates peers, and honors the character access boundary',async t=>{
  const {call,stores,restart,login}=fixture(t);
  const {id}=await call(host,'family-me');
  const session='a'.repeat(24);
  await call(host,'identity-assign',{role:'ramya',email});
  await call(host,'identity-assign',{role:'mei',phone});
  await login(guest,email);
  await login(other,phone);
  const data={id,session,kind:'note',tick:1};
  const first=await call(guest,'send',{...data,other:'jason',line:'See you at the library',nonce:'b'.repeat(24)});
  await call(other,'send',{...data,other:'ramya',line:'Just between us',nonce:'c'.repeat(24)});
  assert.deepEqual((await call(host,'sync',{...data,other:'mei'})).entries,[]);
  restart();
  const inbox={id,session,inbox:true,other:'mei'};
  const view=await call(host,'sync',{...inbox,tick:2});
  assert.deepEqual(view.inbox,first.entries);
  assert.ok(!JSON.stringify(view).includes('Just between us'));
  assert.equal(view.entries,undefined);
  assert.equal((await call(host,'sync',{...inbox,since:view.seq,tick:3})).inbox,undefined);
  const reply=await call(host,'send',{...data,...inbox,tick:4,other:'ramya',line:'On my way',nonce:'d'.repeat(24)});
  assert.equal(reply.inbox.length,2);
  assert.equal(stores.get('family:v1').get('family').letters.length,3);
  assert.equal((await call(guest,'sync',{...inbox,tick:2})).inbox.length,3);
  await call(third,'sync',{...inbox,tick:1,as:'jason'},403);
  await call(host,'identity-revoke',{role:'ramya'});
  await call(guest,'sync',{...inbox,tick:3},403);
  await call(host,'identity-assign',{role:'ramya',email:'replacement@example.org'});
  await login(third,'replacement@example.org');
  assert.deepEqual((await call(third,'sync',{...inbox,tick:1})).inbox,[]);
});

test('Reserved organizer aliases require actual delivery. The saved session can manage the same world and revoke another installation',async t=>{
  const {call,restart,inbox,delivered}=fixture(t,organizer);
  const original=await call(host,'family-me');
  for(const field of [{phone:'(202) 555-0199'},{email:'testowner+new@googlemail.com'}])
    await call(host,'identity-assign',{role:'mei',...field},409);
  await call(guest,'identity-request',request('202-555-0198'),404);
  assert.equal(delivered.length,0);
  for(const [key,addr,platform,channel,index] of [
    [guest,'Test.Owner+folder@gmail.com','android','email',0],
    [other,'202 555 0199','ios','sms',1]
  ]){
    const pending={waiting:true,relay:false,delivery:channel};
    assert.deepEqual(await call(key,'identity-request',{...request(addr,platform),to:email}),pending);
    assert.deepEqual(await call(key,'identity-check',status),pending);
    assert.deepEqual(await inbox(),[]);
    await call(key,'family-me',{},403);
    await call(key,'identity-list',{},403);
    const delivery=delivered[index];
    assert.equal(delivery.to,index?organizer.ANCESTRAL_OWNER_PHONE:organizer.ANCESTRAL_OWNER_EMAIL);
    assert.deepEqual(await call(delivery.proof,'identity-confirm',{role:'mei',device:third}),{confirmed:true});
    await call(delivery.proof,'identity-confirm',{},410);
    await call(delivery.proof,'family-me',{},403);
    assert.deepEqual(await call(key,'identity-check',status),{done:true,role:'jason',group:'home'});
  }
  t.mock.timers.tick(100*365*24*60*minute);
  restart();
  for(const key of [guest,other]){
    const current=await call(key,'family-me');
    assert.equal(current.as,'jason');
    assert.equal(current.accountId,'jason');
    assert.equal(current.owner,true);
    assert.equal(current.playOnly,undefined);
    assert.equal(current.id,original.id);
    assert.equal((await call(key,'trust-me')).owner,true);
    await call(key,'identity-revoke',{role:'jason'},403);
    await call(key,'identity-assign',{role:'jason',email},403);
  }
  const {devices}=await call(other,'identity-list');
  assert.equal(devices.length,3);
  assert.equal(devices.find(row=>row.current).platform,'ios');
  assert.equal(devices.find(row=>row.current).method,'phone');
  const target=devices.find(row=>row.platform==='android');
  assert.ok(target.id&&target.at&&target.method==='email');
  await call(other,'identity-disconnect',{device:'organizer'},409);
  await call(other,'identity-disconnect',{device:devices.find(row=>row.current).id},409);
  await call(guest,'identity-assign',{role:'mei',email});
  await call(third,'identity-request',request(email));
  await call(delivered.at(-1).proof,'identity-confirm');
  assert.equal((await call(third,'identity-list')).devices,undefined);
  await call(third,'identity-disconnect',{device:target.id},403);
  const sync={id:original.id,tick:1,session:'7'.repeat(24),other:'mei'};
  await call(guest,'sync',sync);
  await call(other,'identity-disconnect',{device:target.id});
  await call(guest,'sync',{...sync,tick:2},403);
  await call(other,'sync',{...sync,session:'1'.repeat(24)});
  restart();
  await call(guest,'family-me',{},403);
  await call(guest,'identity-check',status,410);
  await call(guest,'identity-list',{},403);
  assert.equal((await call(third,'family-me')).as,'mei');
  await call(other,'identity-revoke',{role:'mei'});
  await call(third,'family-me',{},403);
  await call(other,'identity-logout');
  await call(other,'family-me',{},403);
  assert.equal((await call(host,'identity-list')).devices.length,1);
});

test('Unlisted v2 requests fail immediately. Direct organizer links expire and a resend invalidates the previous link',async t=>{
  const {call,restart,login,inbox,delivered}=fixture(t,organizer);
  await call(host,'identity-assign',fields);
  await login(guest,email);
  const bad='uninvited@example.net';
  const error=await call(other,'identity-request',request(bad),404);
  assert.match(error.error,/email address/);
  assert.ok(!error.error.includes(bad));
  await call(other,'identity-check',status,410);
  const pending={waiting:true,relay:false,delivery:'email'};
  assert.deepEqual(await call(other,'identity-request',request(organizer.ANCESTRAL_OWNER_EMAIL)),pending);
  assert.deepEqual(await call(other,'identity-check',status),pending);
  assert.deepEqual(await inbox(guest),[]);
  assert.deepEqual(await inbox(),[]);
  const first=delivered.at(-1);
  assert.equal(first.to,organizer.ANCESTRAL_OWNER_EMAIL);
  await call(other,'identity-request',request(organizer.ANCESTRAL_OWNER_PHONE));
  await call(first.proof,'identity-confirm',{},410);
  const current=delivered.at(-1);
  assert.equal(current.to,organizer.ANCESTRAL_OWNER_PHONE);
  t.mock.timers.tick(15*minute);
  restart();
  await call(other,'identity-check',status,410);
  await call(current.proof,'identity-confirm',{},410);
  await call(other,'identity-request',request(organizer.ANCESTRAL_OWNER_EMAIL));
  const fresh=delivered.at(-1).proof;
  await call(fresh,'identity-confirm');
  assert.equal((await call(other,'family-me')).owner,true);
  await call(other,'identity-logout');
  await call(other,'family-me',{},403);
  await call(host,'identity-logout',{},409);
});

test('Missing delivery settings fail for an invited player and the organizer, even with an existing device',async t=>{
  const {call,inbox,delivered}=fixture(t,{...organizer,RESEND_API_KEY:'',TWILIO_AUTH_TOKEN:''});
  await call(host,'identity-assign',fields);
  for(const contact of [email,phone,organizer.ANCESTRAL_OWNER_EMAIL,organizer.ANCESTRAL_OWNER_PHONE]){
    await call(guest,'identity-request',request(contact,'ios',3),503);
    await call(guest,'family-me',{},403);
  }
  assert.deepEqual(await inbox(),[]);
  assert.equal(delivered.length,0);
});

test('Failed email and SMS cannot be confirmed or relayed by any account',async t=>{
  const {call,inbox,delivered}=fixture(t,organizer,503);
  for(const contact of [organizer.ANCESTRAL_OWNER_PHONE,organizer.ANCESTRAL_OWNER_EMAIL]){
    await call(guest,'identity-request',request(contact),503);
    await call(delivered.at(-1).proof,'identity-confirm',{},410);
    assert.deepEqual(await inbox(),[]);
    await call(guest,'identity-check',status,410);
  }
  for(let i=0;i<5;i++)await call(guest,'identity-request',request(organizer.ANCESTRAL_OWNER_EMAIL),503);
  await call(guest,'identity-request',request('testowner+alt@gmail.com'),429);
  await call(guest,'family-me',{},403);
});

test('Delivery check reports only configured channels and sends nothing',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected provider request'));
  const url='https://thedynamiclinker.com/ancestral/verify/delivery.json';
  for(const [config,email,sms] of [[{},'unavailable','unavailable'],[automatic,'automatic','automatic'],
    [{...automatic,ANCESTRAL_EMAIL_FROM:''},'unavailable','automatic'],
    [{...automatic,TWILIO_AUTH_TOKEN:''},'automatic','unavailable']]){
    const res=await worker.fetch(new Request(url),{...organizer,...config});
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.deepEqual(await res.json(),{email,sms});
  }
  assert.equal((await worker.fetch(new Request(url,{method:'POST'}),{})).status,405);
});

test('A verified organizer can bootstrap without a preexisting pin. An unavailable channel never grants a seat',async t=>{
  const {call,restart,delivered}=fixture(t,{...organizer,ANCESTRAL_SMS_FROM:'',ANCESTRAL_OWNER_SHA256:'disabled'});
  await call(host,'family-me',{},403);
  await call(host,'identity-request',request(organizer.ANCESTRAL_OWNER_PHONE),503);
  await call(host,'identity-request',request(organizer.ANCESTRAL_OWNER_EMAIL));
  assert.deepEqual(delivered.map(d=>d.to),[organizer.ANCESTRAL_OWNER_EMAIL]);
  await call(host,'identity-list',{},403);
  await call(delivered[0].proof,'identity-confirm');
  restart();
  assert.equal((await call(host,'family-me')).owner,true);
  assert.equal((await call(host,'identity-list')).devices.length,1);
  await call(host,'identity-assign',{role:'mei',email});
});

test('Jason shares either contact with Luna. The installation learns no choices, and only the selected seat persists',async t=>{
  const {call,delivered,restart}=fixture(t,organizer);
  const email=organizer.ANCESTRAL_OWNER_EMAIL,phone=organizer.ANCESTRAL_OWNER_PHONE;
  await call(guest,'identity-request',request(email));
  const prior=delivered.at(-1).proof;
  const saved=await call(host,'identity-assign',{role:'luna',email:'testowner+tablet@googlemail.com',phone:'202-555-0199',shareContact:true});
  assert.ok(saved.sharedEmail&&saved.sharedPhone);
  await call(prior,'identity-confirm',{},410);
  const waiting={waiting:true,relay:false,delivery:'email'};
  assert.deepEqual(await call(guest,'identity-request',request(email)),waiting);
  assert.deepEqual(await call(guest,'identity-check',status),waiting);
  const {assignments,devices}=await call(host,'identity-list');
  assert.equal(assignments.length,1);
  assert.equal(assignments[0].role,'luna');
  assert.ok(assignments[0].sharedEmail&&assignments[0].sharedPhone);
  assert.equal(delivered.at(-1).to,email);
  assert.equal(devices.length,1);
  const link=delivered.at(-1).proof;
  const {choices}=await call(link,'identity-confirm',{role:'jason',device:other});
  assert.deepEqual(choices.map(c=>[c.name,c.kind]),[['Luna','family'],['Jason','organizer']]);
  assert.ok(choices.every(c=>/^[0-9a-f]{32}$/.test(c.id)));
  await call(guest,'family-me',{},403);
  await call(guest,'identity-confirm',{choice:choices[0].id},410);
  await call(link,'identity-confirm',{choice:'jason'},410);
  restart();
  assert.deepEqual(await call(link,'identity-confirm',{choice:choices[0].id,role:'jason'}),{confirmed:true});
  await call(link,'identity-confirm',{choice:choices[1].id},410);
  assert.equal((await call(guest,'identity-check',status)).role,'luna');
  const child=await call(guest,'family-me');
  assert.ok(child.playOnly&&child.tablet&&!child.owner);
  await call(guest,'trust-me',{},403);
  await call(guest,'identity-request',request(phone),409);
  await call(guest,'identity-assign',{role:'jason',shareContact:true,email},403);
  await call(guest,'identity-assign',{role:'mei',shareContact:true,email},409);
  await call(other,'identity-request',request(phone));
  const next=delivered.at(-1).proof;
  await call(next,'identity-confirm',{choice:choices[1].id},410);
  const options=(await call(next,'identity-confirm')).choices;
  await call(next,'identity-confirm',{choice:options.find(c=>c.kind==='organizer').id});
  assert.equal((await call(other,'family-me')).owner,true);
  assert.deepEqual((await call(host,'identity-list')).devices.map(d=>d.role).sort(),['jason','jason','luna']);
  await call(third,'identity-request',request(email));
  const stale=delivered.at(-1).proof;
  const clear=(await call(stale,'identity-confirm')).choices[1].id;
  await call(other,'identity-assign',{role:'luna',email:'new@example.com',phone,shareContact:true});
  await call(stale,'identity-confirm',{choice:clear},410);
  await call(guest,'family-me',{},403);
  await call(third,'identity-request',request(phone));
  const revoked=delivered.at(-1).proof;
  await call(host,'identity-revoke',{role:'luna'});
  await call(revoked,'identity-confirm',{},410);
  restart();
  assert.equal((await call(other,'family-me')).owner,true);
  assert.equal((await call(host,'family-me')).owner,true);
  await call(third,'identity-request',request(phone));
  await call(delivered.at(-1).proof,'identity-confirm');
  assert.equal((await call(third,'family-me')).as,'jason');
});

test('Mei can share her verified login with Luna. A sponsor cannot claim other addresses, see shared proofs or switch identities',async t=>{
  const {call,inbox,login,delivered}=fixture(t,organizer);
  await call(host,'identity-assign',{role:'mei',email,phone});
  await call(host,'identity-assign',{role:'ramya',email:'taken@example.com'});
  await login(guest,email);
  for(const contact of [{email:'taken@example.com'},{phone},{email:organizer.ANCESTRAL_OWNER_EMAIL},{email:'alex+new@example.com'}])
    await call(guest,'identity-assign',{role:'luna',shareContact:true,...contact},409);
  const grant=await call(guest,'identity-assign',{role:'luna',shareContact:true,email});
  assert.equal(grant.sharedEmail,true);
  await call(other,'identity-request',request(email));
  assert.deepEqual(await inbox(guest),[]);
  const all=(await call(host,'identity-list')).assignments;
  assert.equal(all.find(a=>a.role==='mei').sharedEmail,true);
  const link=delivered.at(-1).proof;
  const {choices}=await call(link,'identity-confirm');
  assert.deepEqual(choices.map(c=>c.name),['Mei','Luna']);
  await call(link,'identity-confirm',{choice:choices[1].id});
  assert.equal((await call(other,'family-me')).as,'luna');
  await call(other,'identity-assign',{role:'mei',shareContact:true,email},403);
  await call(other,'identity-revoke',{role:'mei'},403);
  assert.equal((await call(guest,'family-me')).as,'mei');
  await call(third,'identity-request',request(email));
  const stale=delivered.at(-1).proof;
  await call(guest,'identity-revoke',{role:'luna'});
  await call(stale,'identity-confirm',{},410);
  await call(other,'family-me',{},403);
  assert.equal((await call(guest,'family-me')).as,'mei');
  assert.equal((await login(third,email)).role,'mei');
});

test('Automatic shared delivery uses only the designated destination and never discloses a proof to a sponsor',async t=>{
  const {call,inbox,delivered}=fixture(t,organizer);
  const email=organizer.ANCESTRAL_OWNER_EMAIL;
  const assignment=await call(host,'identity-assign',{...fields,email,shareContact:true});
  await call(guest,'identity-request',{...request('testowner+tag@gmail.com'),to:'other@example.org'});
  assert.deepEqual(await inbox(),[]);
  assert.deepEqual(delivered.map(m=>m.to),[email]);
  const link=delivered[0].proof;
  const {choices}=await call(link,'identity-confirm');
  assert.deepEqual(choices.map(c=>c.kind),['player','organizer']);
  await call(link,'identity-confirm',{choice:choices[0].id});
  assert.equal((await call(guest,'family-me')).as,assignment.role);
  assert.equal((await call(guest,'family-me')).owner,false);
});

test('Public cast slugs persist across devices and never replace the account or accept phonebook and protected role identifiers',async t=>{
  const {call,login,restart}=fixture(t);
  for(const castId of ['jason','mei','person-3','contact-7','device_lily','p123456789012','x2025550101','__proto__','xx@example.org','a'.repeat(32)])
    await call(host,'identity-assign',{...fields,profile:{...fields.profile,castId}},400);
  const castId='joel-thurston';
  const saved=await call(host,'identity-assign',{...fields,profile:{...fields.profile,castId}});
  assert.equal(saved.castId,castId);
  assert.equal((await call(host,'identity-list')).assignments[0].castId,castId);
  assert.equal((await login(guest,email)).role,saved.role);
  restart();
  assert.equal((await call(host,'family-me')).profiles[saved.role].castId,castId);
  assert.equal((await call(guest,'family-me')).profiles[saved.role].castId,castId);
  await call(host,'identity-assign',{role:saved.role,email,profile:{castId:'judy'}},409);
  await call(host,'identity-assign',{...fields,phone:undefined,email:'other@example.org',ref:'f'.repeat(32),profile:{...fields.profile,castId}},409);
  const older=await call(host,'identity-assign',{...fields,phone:undefined,email:'other@example.org',ref:'f'.repeat(32)});
  await login(other,'other@example.org');
  await call(host,'identity-assign',{role:older.role,email:'other@example.org',profile:{castId:'judy'}});
  assert.equal((await call(guest,'family-me')).profiles[older.role].castId,'judy');
  assert.equal((await call(other,'family-me')).as,older.role);
});

test('Cloudflare only sends to the stored address and must accept the message',async t=>{
  const sent=[];
  const {call}=fixture(t,{...organizer,RESEND_API_KEY:"",SIGN_IN_EMAIL:{send:async msg=>{
    sent.push(msg);
    return sent.length===1?{messageId:'test'}:{};
  }}});
  t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected external network'));
  await call(host,'identity-assign',{role:'ramya',email});
  const response=await call(guest,'identity-request',{version:3,contact:email.toUpperCase(),to:'x@example.net'});
  assert.equal(response.delivery,'email');
  assert.equal(sent[0].to,email);
  assert.equal(sent[0].from,'signin@ancestral.run');
  assert.match(sent[0].text,/https:\/\/ld0.org\/ancestral\/verify\/#([a-f0-9]{64})$/);
  await call(proof(sent[0].text.split(' ').at(-1)),'identity-confirm');
  assert.equal((await call(guest,'family-me')).as,'ramya');
  await call(other,'identity-request',request(email),503);
  await call(proof(sent[1].text.split(' ').at(-1)),'identity-confirm',{},410);
});

test('Mail failures explain the setup problem without echoing the provider or user input',async t=>{
  let code;
  const {call}=fixture(t,{...organizer,RESEND_API_KEY:'',SIGN_IN_EMAIL:{send:async msg=>{
    throw Object.assign(Error(msg.to+' '+msg.text),{code});
  }}});
  for(const [issue,reason] of [['E_SENDER_DOMAIN_NOT_CONFIGURED','sender_setup'],
    ['E_RECIPIENT_PLAN_RESTRICTED','sender_plan'],['E_RECIPIENT_NOT_ALLOWED','recipient_restricted'],
    ['E_EMAIL_SENDING_NOT_READY','sender_pending'],['private provider text','send_failed']]){
    code=issue;
    const response=await call(guest,'identity-request',request(organizer.ANCESTRAL_OWNER_EMAIL),503);
    assert.deepEqual(response,{reason,error:'Couldn’t send an email. Try a phone number.'});
    await call(guest,'identity-check',status,410);
  }
});

test('A signed-in browser can transfer Ramya to iOS after mail fails. A draft, code or another user cannot',async t=>{
  let accept=true;
  const {call,login,delivered,restart}=fixture(t,{},()=>accept?200:503);
  const first=await call(host,'identity-list');
  const saved=await call(host,'identity-assign',{role:'ramya',email,phone:'1 (202) 555-0110',ifContactRevision:first.contactRevision});
  assert.equal(saved.contactRevision,first.contactRevision+1);
  await call(host,'identity-assign',{role:'ramya',phone,ifContactRevision:first.contactRevision},409);
  await login(guest,phone);
  await call(host,'identity-assign',{role:'mei',email:'unrelated@example.com'});
  await login(third,'unrelated@example.com');
  accept=false;
  await call(other,'identity-request',request('unknown@example.com','ios',4),404);
  const start=await call(other,'identity-request',request(email.toUpperCase(),'ios',4));
  assert.match(start.code,/^[0-9]{8}$/);
  const {code}=start;
  assert.deepEqual(start,{waiting:true,relay:false,delivery:'device',code});
  await call(delivered.at(-1).proof,'identity-confirm',{},410);
  restart();
  assert.deepEqual(await call(other,'identity-check',{version:4}),start);
  for(const op of ['identity-review','identity-approve','identity-forward']){
    await call(other,op,{code,role:'ramya',as:'ramya'},403);
    await call(third,op,{code},410);
  }
  await call(host,'identity-approve',{code},403);
  await call(other,'family-me',{},403);
  assert.deepEqual(await call(guest,'identity-review',{code}),{name:'Ramya',action:'approve',platform:'ios'});
  await call(guest,'identity-forward',{code},403);
  assert.deepEqual(await call(guest,'identity-approve',{code,role:'jason'}),{confirmed:true,platform:'ios'});
  await call(guest,'identity-approve',{code},410);
  assert.equal((await call(other,'family-me')).as,'ramya');
  await call(other,'identity-assign',{role:'luna',email,shareContact:true},409);
  const rev=(await call(host,'identity-revoke',{role:'ramya'})).contactRevision;
  assert.equal((await call(host,'identity-list')).contactRevision,rev);
  await call(other,'family-me',{},403);
  await call(host,'identity-assign',{role:'ramya',email,ifContactRevision:saved.contactRevision},409);
});

test('A trusted descendant can forward a fresh, single-use proof only to the assigned number',async t=>{
  const {call,login}=fixture(t,{TWILIO_ACCOUNT_SID:undefined});
  await call(host,'identity-assign',{role:'mei',email});
  await login(guest,email);
  const {role}=await call(guest,'identity-assign',{...fields,email:undefined,phone:' (202) 555‑0110 '});
  for(const spelling of ['2025550110','+1.202.555.0110','1 (202) 555-0110','＋１（２０２）５５５－０１１０']){
    const {code,delivery}=await call(other,'identity-request',request(spelling,'android',4));
    assert.equal(delivery,'device');
    const {pairChoices,...review}=await call(guest,'identity-review',{code});
    assert.deepEqual(review,{name:'Alex',platform:'android',action:'forward',contact:phone});
    assert.deepEqual(pairChoices.map(item=>item.name),['Alex']);
    await call(guest,'identity-approve',{code},403);
    const a=await call(guest,'identity-forward',{code,to:'+12025550151'});
    assert.equal(a.contact,phone);
    const b=await call(guest,'identity-forward',{code});
    await call(proof(a.link),'identity-confirm',{},410);
    await call(other,'family-me',{},403);
    await call(proof(b.link),'identity-confirm');
    await call(proof(b.link),'identity-confirm',{},410);
    assert.equal((await call(other,'family-me')).as,role);
    await call(other,'identity-logout');
    t.mock.timers.tick(60001);
  }
});

test('Shared phone transfer is scoped to the signed-in character and revoked, cancelled or expired requests stay dead',async t=>{
  const {call,login}=fixture(t,{...organizer,TWILIO_ACCOUNT_SID:undefined});
  const shared=organizer.ANCESTRAL_OWNER_PHONE;
  await call(host,'identity-assign',{role:'luna',email,phone:shared,shareContact:true});
  await login(guest,email);
  const start=()=>call(other,'identity-request',request(shared,'ios',4));
  const a=await start();
  await call(guest,'identity-forward',{code:a.code},403);
  await call(guest,'identity-approve',{code:a.code,choice:'jason'});
  assert.equal((await call(other,'family-me')).as,'luna');
  await call(other,'identity-logout');
  const b=await start();
  await call(other,'identity-logout');
  await call(host,'identity-approve',{code:b.code},410);
  const c=await start();
  t.mock.timers.tick(15*minute);
  await call(host,'identity-approve',{code:c.code},410);
  const d=await start();
  await call(host,'identity-revoke',{role:'luna'});
  await call(host,'identity-approve',{code:d.code},410);
  await call(other,'family-me',{},403);
});

test('The request list is opt-in, newest first, and private to the player, inviter and organizer',async t=>{
  const {call,login,restart}=fixture(t,{TWILIO_ACCOUNT_SID:undefined});
  const list=async key=>(await call(key,'identity-list',{includePending:true})).pending;
  await call(host,'identity-assign',{role:'mei',email});
  await login(guest,email);
  await call(guest,'identity-assign',{role:'ramya',phone});
  await call(host,'identity-assign',{role:'luna',email:'luna@example.org'});
  const luna='f'.repeat(64);
  await login(luna,'luna@example.org');
  const a=await call(other,'identity-request',request(phone,'ios',4));
  const first={code:a.code,platform:'ios',name:'Ramya',action:'forward',until:Date.now()+15*minute};
  t.mock.timers.tick(1000);
  const b=await call(third,'identity-request',request(email,'android',4));
  const second={code:b.code,platform:'android',name:'Mei',action:'forward',until:Date.now()+15*minute};
  restart();
  for(const options of [{},{includePending:false},{includePending:'true'}])
    assert.equal(Object.hasOwn(await call(host,'identity-list',options),'pending'),false);
  await call(other,'identity-list',{includePending:true,owner:true},403);
  assert.deepEqual(await list(luna),[]);
  assert.deepEqual(await list(host),[second,first]);
  assert.deepEqual(await list(guest),[{...second,action:'approve'},first]);
  const draft=await call(guest,'identity-forward',{code:first.code});
  assert.deepEqual(await call(other,'identity-check',{version:4}),{...a,delivery:'device',forwarded:true});
  await call(other,'family-me',{},403);
  await call(proof(draft.link),'identity-confirm');
  assert.equal((await call(other,'family-me')).as,'ramya');
  assert.deepEqual(await list(host),[second]);
  await call(guest,'identity-approve',{code:second.code});
  assert.equal((await call(third,'family-me')).as,'mei');
  assert.deepEqual(await list(host),[]);
});

test('A request shared across inviters is hidden from anyone who manages only one match',async t=>{
  const {call,login}=fixture(t,{TWILIO_ACCOUNT_SID:undefined});
  const list=async key=>(await call(key,'identity-list',{includePending:true})).pending;
  await call(host,'identity-assign',{role:'mei',email});
  await login(guest,email);
  await call(guest,'identity-assign',{role:'ramya',phone});
  await call(host,'identity-assign',{role:'luna',phone,shareContact:true});
  const start=()=>call(other,'identity-request',request(phone,'browser',4));
  const {code}=await start();
  assert.deepEqual(await list(guest),[]);
  await call(guest,'identity-review',{code},410);
  assert.deepEqual(await list(host),[{code,platform:'browser',name:'Ramya / Luna',action:'forward',until:Date.now()+15*minute}]);
  await call(guest,'identity-revoke',{role:'ramya'});
  assert.deepEqual(await list(host),[]);
  await call(host,'identity-forward',{code},410);
  await start();
  await call(other,'identity-logout');
  assert.deepEqual(await list(host),[]);
  await start();
  t.mock.timers.tick(15*minute);
  assert.deepEqual(await list(host),[]);
});

test('In-flight sends and old clients stay out of the list. A replacement draft invalidates the automatic link',async t=>{
  const sending=Promise.withResolvers(),finish=Promise.withResolvers();
  const {call,delivered,restart}=fixture(t,{},()=>{
    sending.resolve();
    return finish.promise;
  });
  const list=async ()=>(await call(host,'identity-list',{includePending:true})).pending;
  await call(host,'identity-assign',fields);
  const pending=call(guest,'identity-request',request(email,'ios',4));
  await sending.promise;
  assert.deepEqual(await list(),[]);
  finish.resolve(200);
  const {code}=await pending;
  await call(other,'identity-request',request(phone,'ios',3));
  assert.deepEqual((await list()).map(item=>item.code),[code]);
  const draft=await call(host,'identity-forward',{code});
  restart();
  assert.deepEqual(await call(guest,'identity-check',{version:4}),
    {waiting:true,relay:false,code,delivery:'device',forwarded:true});
  await call(delivered[0].proof,'identity-confirm',{},410);
  await call(guest,'family-me',{},403);
  await call(proof(draft.link),'identity-confirm');
  assert.deepEqual(await list(),[]);
});

test('An inviter approves the matching iPhone directly. No SMS, mail, or bearer link required',async t=>{
  const {call,login,delivered,restart}=fixture(t);
  await call(host,'identity-assign',{role:'mei',email});
  await login(guest,email);
  await call(guest,'identity-assign',{role:'ramya',phone,email:'ramya@example.org'});
  delivered.length=0;
  await call(other,'identity-pair',request(phone,'ios',3),400);
  const pair=async contact=>call(other,'identity-pair',request(contact,'ios',4));
  const first=await pair(phone);
  assert.equal(first.delivery,'device');
  const review=code=>call(guest,'identity-review',{code});
  const firstId=(await review(first.code)).pairChoices[0].id;
  await call(other,'identity-logout');
  const {code}=await pair('ramya@example.org');
  assert.deepEqual(delivered,[]);
  assert.deepEqual((await call(other,'identity-check',{version:4})).code,code);
  const {pairChoices}=await review(code);
  assert.deepEqual(pairChoices.map(x=>x.name),['Ramya']);
  const pairAs=pairChoices[0].id;
  assert.notEqual(firstId,pairAs);
  assert.match(pairAs,/^[a-f0-9]{32}$/);
  await call(guest,'identity-approve',{code,pairAs:firstId},403);
  await call(guest,'identity-approve',{code,pairAs:'jason'},403);
  await call(other,'identity-approve',{code,pairAs},403);
  await call(third,'identity-approve',{code,pairAs},403);
  await call(other,'family-me',{},403);
  restart();
  assert.deepEqual(await call(guest,'identity-approve',{code,pairAs}),{confirmed:true,platform:'ios'});
  assert.deepEqual(await call(other,'identity-check',{version:4}),{done:true,role:'ramya',group:'home'});
  assert.equal((await call(other,'family-me')).as,'ramya');
  await call(guest,'identity-approve',{code,pairAs},410);
  await call(third,'family-me',{},403);
  assert.deepEqual(delivered,[]);
});

test('Approval at a shared address grants the selected character only. Revocation cancels a reviewed request',async t=>{
  const {call,delivered}=fixture(t);
  await call(host,'identity-assign',{role:'ramya',phone});
  await call(host,'identity-assign',{role:'luna',phone,shareContact:true});
  const start=async()=>{
    const {code}=await call(other,'identity-pair',request(phone,'android',4));
    const {pairChoices}=await call(host,'identity-review',{code});
    assert.deepEqual(pairChoices.map(x=>x.name),['Ramya','Luna']);
    return {code,pairAs:pairChoices[1].id};
  };
  const data=await start();
  await call(host,'identity-approve',{...data,role:'jason'});
  assert.equal((await call(other,'family-me')).as,'luna');
  await call(other,'identity-logout');
  const next=await start();
  await call(host,'identity-revoke',{role:'luna'});
  await call(host,'identity-approve',next,410);
  await call(other,'family-me',{},403);
  assert.deepEqual(delivered,[]);
});

test('Only an authorized helper sees the requested link channel after offline SMS or rejected email',async t=>{
  let accepted=true;
  const {call,login,delivered,restart}=fixture(t,{TWILIO_ACCOUNT_SID:undefined},()=>accepted?200:503);
  await call(host,'identity-assign',{role:'ramya',email,phone});
  await login(guest,email);
  await call(host,'identity-assign',{role:'mei',email:'mei@example.org'});
  await login(third,'mei@example.org');
  accepted=false;
  const list=async key=>(await call(key,'identity-list',{includePending:true})).pending;
  for(const [contact,linkChannel] of [[phone,'sms'],[email,'email']]){
    const options={...request(contact,'ios',4),preferLink:true,linkChannel:'invalid'};
    const result=await call(other,'identity-request',options);
    const {code}=result;
    assert.deepEqual(result,{waiting:true,relay:false,delivery:'device',code});
    if(linkChannel==='email')await call(delivered.at(-1).proof,'identity-confirm',{},410);
    restart();
    const base={name:'Ramya',platform:'ios'},timing={code,until:Date.now()+15*minute};
    assert.deepEqual(await list(host),[{...base,...timing,action:'forward',linkChannel}]);
    const {pairChoices,...info}=await call(host,'identity-review',{code});
    assert.deepEqual(info,{...base,action:'forward',contact,linkChannel});
    assert.deepEqual(pairChoices.map(x=>x.name),['Ramya']);
    assert.deepEqual(await list(guest),[{...base,...timing,action:'approve'}]);
    assert.deepEqual(await call(guest,'identity-review',{code}),{...base,action:'approve'});
    assert.deepEqual(await list(third),[]);
    await call(third,'identity-review',{code},410);
    const draft=await call(host,'identity-forward',{code});
    assert.equal(draft.contact,contact);
    await call(proof(draft.link),'identity-confirm');
    assert.equal((await call(other,'family-me')).as,'ramya');
    await call(other,'identity-logout');
  }
});

test('Pairing, old requests and accepted delivery never advertise a manual link preference',async t=>{
  const {call,delivered}=fixture(t);
  await call(host,'identity-assign',{role:'ramya',email,phone});
  const list=async ()=>(await call(host,'identity-list',{includePending:true})).pending;
  const check=async code=>{
    const [item]=await list();
    assert.equal(item.code,code);
    assert.equal(Object.hasOwn(item,'linkChannel'),false);
    assert.equal(Object.hasOwn(await call(host,'identity-review',{code}),'linkChannel'),false);
    await call(other,'identity-logout');
  };
  await check((await call(other,'identity-pair',{...request(phone,'ios',4),preferLink:true})).code);
  assert.deepEqual(delivered,[]);
  const {code}=await call(other,'identity-request',{...request(email,'ios',4),preferLink:true});
  assert.equal(delivered.length,1);
  assert.equal((await list())[0].linkChannel,undefined);
  await call(host,'identity-forward',{code});
  await check(code);
  await call(other,'identity-request',{...request(email,'ios',3),preferLink:true});
  assert.deepEqual(await list(),[]);
});

test('Showing the number keeps an open approval for the same device after email delivery fails',async t=>{
  const {call,delivered,restart}=fixture(t,organizer,503);
  const email=organizer.ANCESTRAL_OWNER_EMAIL;
  await call(host,'identity-assign',{role:'luna',email,shareContact:true});
  const options=request(email,'android',4);
  const result=await call(guest,'identity-request',{...options,preferLink:true});
  const {code}=result;
  const {pairChoices}=await call(host,'identity-review',{code});
  const [first]=(await call(host,'identity-list',{includePending:true})).pending;
  t.mock.timers.tick(minute);
  restart();
  assert.deepEqual(await call(guest,'identity-pair',options),result);
  const [next]=(await call(host,'identity-list',{includePending:true})).pending;
  assert.equal(next.until,first.until);
  assert.equal(delivered.length,1);
  await call(delivered[0].proof,'identity-confirm',{},410);
  await call(host,'identity-approve',{code,pairAs:pairChoices.find(c=>c.name==='Luna').id});
  assert.equal((await call(guest,'family-me')).as,'luna');
});

test('Shared organizer pairing requires an explicit, current choice and never lets Luna grant Jason',async t=>{
  const {call,restart,delivered}=fixture(t,organizer);
  const email=organizer.ANCESTRAL_OWNER_EMAIL,phone=organizer.ANCESTRAL_OWNER_PHONE;
  await call(host,'identity-assign',{role:'luna',email,phone,shareContact:true});
  const {code}=await call(guest,'identity-pair',request(email.toUpperCase(),'android',4));
  const {pairChoices}=await call(host,'identity-review',{code});
  assert.deepEqual(pairChoices.map(c=>c.name),['Luna','Jason · Organizer']);
  await call(host,'identity-approve',{code},409);
  await call(host,'identity-approve',{code,pairAs:'luna'},403);
  await call(guest,'family-me',{},403);
  restart();
  await call(host,'identity-approve',{code,pairAs:pairChoices[0].id});
  assert.equal((await call(guest,'family-me')).as,'luna');
  const next=await call(other,'identity-pair',request(phone,'ios',4));
  assert.equal((await call(guest,'identity-review',{code:next.code})).pairChoices,undefined);
  const choices=(await call(host,'identity-review',{code:next.code})).pairChoices;
  await call(guest,'identity-approve',{code:next.code,pairAs:choices[1].id},403);
  await call(host,'identity-approve',{code:next.code,pairAs:pairChoices[1].id},403);
  await call(host,'identity-approve',{code:next.code,pairAs:choices[1].id});
  assert.equal((await call(other,'family-me')).owner,true);
  const {assignments,contactRevision}=await call(other,'identity-list');
  assert.ok(assignments.find(a=>a.role==='luna').canHandoff);
  const change={role:'luna',ifContactRevision:contactRevision};
  await call(host,'identity-handoff',change,403);
  await call(other,'identity-handoff',{...change,ifContactRevision:0},409);
  await call(other,'identity-handoff',change);
  restart();
  const tablet=await call(other,'family-me');
  assert.equal(tablet.as,'luna');
  assert.ok(tablet.playOnly&&!tablet.owner);
  await call(other,'identity-handoff',{role:'jason'},403);
  assert.ok((await call(host,'family-me')).owner);
  assert.deepEqual(delivered,[]);
});

test('Come keeps a new character provisional until the original inviter approves the answering installation',async t=>{
  const {call,restart,delivered}=fixture(t,organizer);
  const open=key=>call(key,'identity-come-open',{profile:fields.profile});
  await call(guest,'identity-come-open',{profile:fields.profile},403);
  await call(host,'identity-come-open',{role:'jason'},403);
  const {invite}=await open(host);
  assert.match(invite.code,/^[0-9]{8}$/);
  assert.match(invite.link,/^[a-f0-9]{32}$/);
  assert.deepEqual((await call(host,'identity-list')).assignments,[]);
  const join=await call(guest,'identity-come-join',{ticket:invite.link,platform:'android'});
  assert.deepEqual(Object.keys(join).sort(),['match','until','waiting']);
  await call(guest,'family-me',{},403);
  await call(other,'identity-come-join',{ticket:invite.code},409);
  await call(other,'identity-come-status',{},403);
  restart();
  const {answer}= (await call(host,'identity-come-status')).invite;
  assert.equal(answer.match,join.match);
  assert.equal(answer.platform,'android');
  const accept={link:invite.link,answer:answer.id,role:'jason'};
  await call(guest,'identity-come-admit',accept,403);
  await call(host,'identity-come-admit',{...accept,answer:'f'.repeat(32)},410);
  const result=await call(host,'identity-come-admit',accept);
  assert.match(result.role,/^p[0-9a-f]{12}$/);
  await call(host,'identity-come-admit',accept,410);
  await call(other,'identity-come-join',{ticket:invite.link},410);
  restart();
  const play=await call(guest,'family-me');
  assert.equal(play.as,result.role);
  assert.ok(play.playOnly&&!play.owner);
  const next=(await open(guest)).invite;
  await call(other,'identity-come-join',{ticket:next.code});
  const second=(await call(guest,'identity-come-status')).invite.answer;
  await call(host,'identity-come-admit',{link:next.link,answer:second.id},410);
  await call(guest,'identity-come-admit',{link:next.link,answer:second.id});
  assert.ok((await call(other,'family-me')).playOnly);
  assert.deepEqual(delivered,[]);
});

test('Come checks cancellation, changed contacts, revocation and expiry before admitting an existing character',async t=>{
  const {call}=fixture(t,organizer);
  const {contactRevision}=await call(host,'identity-assign',{role:'luna',email});
  const start=async()=>{
    const {invite}=await call(host,'identity-come-open',{role:'luna',ifContactRevision:contactRevision});
    await call(guest,'identity-come-join',{ticket:invite.code});
    return {link:invite.link,answer:(await call(host,'identity-come-status')).invite.answer.id};
  };
  const first=await start();
  await call(guest,'identity-logout');
  await call(host,'identity-come-admit',first,410);
  await call(host,'identity-come-close',first);
  await call(guest,'identity-come-join',{ticket:first.link},410);
  const second=await start();
  t.mock.timers.tick(16*minute);
  await call(host,'identity-come-admit',second,410);
  await call(guest,'identity-check',status,410);
  const third=await start();
  await call(host,'identity-assign',{role:'luna',phone});
  await call(host,'identity-come-admit',third,410);
  await call(guest,'family-me',{},403);
  const revision=(await call(host,'identity-list')).contactRevision;
  const {invite}=await call(host,'identity-come-open',{role:'luna',ifContactRevision:revision});
  await call(guest,'identity-come-join',{ticket:invite.link});
  const {answer}= (await call(host,'identity-come-status')).invite;
  await call(host,'identity-come-admit',{link:invite.link,answer:answer.id});
  assert.equal((await call(guest,'family-me')).as,'luna');
  await call(host,'identity-revoke',{role:'luna'});
  await call(guest,'family-me',{},403);
});
