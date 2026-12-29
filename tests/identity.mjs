import {profile} from './trust-fixture.mjs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{AncestralPorch} from '../worker.mjs';

const host='a'.repeat(64),guest='b'.repeat(64),other='c'.repeat(64),third='d'.repeat(64);
const id='0'.repeat(32),minute=60000;
const email='alex@example.com',phone='+12025550110';
const fields={ref:'a'.repeat(32),email,phone,profile:profile('Alex')};
const proof=url=>new URL(url).hash.slice(1);

function fixture(t,config={}){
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
  const env={...config,ANCESTRAL_OWNER_SHA256:pin,ANCESTRAL_PORCH:{getByName}};
  async function call(key,op,fields={},expected=200,source='192.0.2.20'){
    const res=await worker.fetch(new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/together',{
      method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':source},
      body:JSON.stringify({id,key,op,family:true,...fields})
    }),env);
    const body=await res.json();
    assert.equal(res.status,expected,JSON.stringify(body));
    assert.equal(res.headers.get('Cache-Control'),'no-store');
    return body;
  }
  async function inbox(sender=host){
    return (await call(sender,'identity-list')).assignments.flatMap(r=>r.requests);
  }
  async function login(key,contact,sender=host){
    const result=await call(key,'identity-request',{contact});
    assert.deepEqual(result,{waiting:true,relay:true});
    const letter=(await inbox(sender)).find(r=>r.contact.toLowerCase()===contact.toLowerCase());
    assert.ok(letter);
    const k=proof(letter.url);
    assert.deepEqual(await call(k,'identity-confirm'),{confirmed:true});
    await call(k,'identity-confirm',{},410);
    await call(k,'family-me',{},403);
    return call(key,'identity-check');
  }
  return {call,restart:()=>instances.clear(),stores,inbox,login,drain:()=>Promise.all(tasks)};
}

test('No self-registration, old codes, roles, shared links, pair approvals or client assertions',async t=>{
  const {call,inbox}=fixture(t);
  for(const op of ['play-offer','play-link','play-join','tablet-pair','walk-code','walk-preview','invite','knock','accept','trust-invite','trust-confirm','trust-claim'])
    await call(guest,op,{code:'123456',family:op.startsWith('trust-')},410);
  await call(guest,'identity-list',{owner:true},403);
  await call(guest,'identity-assign',{...fields,as:'jason'},403);
  await call(host,'identity-assign',{role:'jason',phone},403);
  await call(host,'identity-assign',{role:'mei',phone:'123'},400);
  await call(guest,'identity-request',{contact:'abc'},400);
  await call(guest,'identity-request',{contact:email,family:false},403);
  assert.deepEqual(await call(guest,'identity-request',{contact:email}),{waiting:true,relay:true});
  assert.deepEqual(await inbox(),[]);
  await call(guest,'identity-confirm',{contact:email,role:'mei',verified:true},410);
  await call(guest,'family-me',{},403);
  await call(host,'identity-assign',fields);
  assert.deepEqual(await inbox(),[]);
  assert.deepEqual(await call(guest,'identity-check'),{waiting:true});
});

test('One assigned channel suffices, devices persist, changing a contact invalidates its approvals and sessions',async t=>{
  const {call,restart,inbox,login}=fixture(t);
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
  const prev=proof((await inbox())[0].url);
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

test('Every admitted player can invite, including two generations of custom characters, with issuer-scoped review',async t=>{
  const {call,inbox,login}=fixture(t);
  const {role}=await call(host,'identity-assign',fields);
  await login(guest,email);
  const child={...fields,phone:undefined,email:'blair@example.org',profile:profile('Blair')};
  const {role:next}=await call(guest,'identity-assign',child);
  assert.notEqual(next,role);
  await call(other,'identity-request',{contact:child.email});
  assert.deepEqual(await inbox(),[]);
  const link=(await inbox(guest))[0];
  await call(proof(link.url),'identity-confirm');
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
  const {call,inbox,restart}=fixture(t);
  await call(host,'identity-assign',fields);
  async function start(key){
    await call(key,'identity-request',{contact:phone});
    return proof((await inbox()).at(-1).url);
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

test('Automatic delivery uses only the stored destination, with no approval details in the app',async t=>{
  const {call,inbox,drain}=fixture(t,{RESEND_API_KEY:'fixture',ANCESTRAL_EMAIL_FROM:'test@example.org',
    TWILIO_ACCOUNT_SID:'fixture',TWILIO_AUTH_TOKEN:'fixture',ANCESTRAL_SMS_FROM:'+12025550123'});
  const sent=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.method,'POST');
    if(url==='https://api.resend.com/emails'){
      const data=JSON.parse(options.body);
      assert.deepEqual(data.to,[email]);sent.push(data.text);
    }else{
      assert.equal(url,'https://api.twilio.com/2010-04-01/Accounts/fixture/Messages.json');
      assert.equal(options.body.get('To'),phone);sent.push(options.body.get('Body'));
    }
    return Response.json({ok:true});
  });
  const {role}=await call(host,'identity-assign',fields);
  for(const [device,contact] of [[guest,email.toUpperCase()],[other,phone],[third,'missing@example.org']]){
    assert.deepEqual(await call(device,'identity-request',{contact,to:'invalid@example.net'}),{waiting:true,relay:false});
  }
  await drain();
  assert.equal(sent.length,2);
  assert.deepEqual(await inbox(),[]);
  for(const msg of sent)await call(proof(msg.split(' ').at(-1)),'identity-confirm');
  for(const key of [guest,other])assert.equal((await call(key,'family-me')).as,role);
  await call(third,'family-me',{},403);
});

test('Bounded failed requests survive restart. Delivery failures are visible only to the sponsor',async t=>{
  const {call,inbox,drain,restart}=fixture(t,{RESEND_API_KEY:'fixture',ANCESTRAL_EMAIL_FROM:'test@example.org'});
  t.mock.method(globalThis,'fetch',async()=>new Response('sender outage',{status:503}));
  await call(host,'identity-assign',fields);
  await call(guest,'identity-request',{contact:email});
  await drain();
  assert.equal((await inbox())[0].contact,email);
  for(let i=0;i<11;i++)await call(other,'identity-request',{contact:'missing@example.org'});
  restart();
  await call(other,'identity-request',{contact:email},429);
  t.mock.timers.tick(minute);
  await call(other,'identity-request',{contact:phone});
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
  assert.equal((await call(other,'identity-list')).assignments[0].name,'Sam');
  assert.equal((await call(third,'family-me')).as,'p111111111111');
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
