import {porch} from './trust-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch} from '../ancestral/porch.mjs';
import {profile,link} from './trust-fixture.mjs';
const j='1'.repeat(64),m='2'.repeat(64),r='3'.repeat(64),a='4'.repeat(64),b='5'.repeat(64),c='6'.repeat(64);
const digest=s=>createHash('sha256').update(s).digest('hex');
function fixture(t){
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,28)});
  const store=new Map();
  let object,lock=Promise.resolve();
  const ctx={blockConcurrencyWhile:f=>lock=lock.then(f),storage:{
    get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v)),delete:k=>store.delete(k),
    list:({prefix})=>structuredClone(new Map([...store].filter(([k])=>k.startsWith(prefix))))
  }};
  const env={ANCESTRAL_OWNER_SHA256:digest(j),ANCESTRAL_PORCH:{getByName:n=>{
    assert.equal(n,'family:v1');
    return {fetch:async (u,q)=>{await lock;return object.fetch(new Request(u,q));}};
  }}};
  const restart=()=>object=new AncestralPorch(ctx,env);
  restart();
  async function post(key,op,args={},status=200){
    const body=JSON.stringify({family:true,key,id:'0'.repeat(32),op,...args});
    const res=await porch(new Request('https://test/',{method:'POST',headers:{'Content-Type':'application/json'},body}),env);
    const msg=await res.json();
    assert.equal(res.status,status,JSON.stringify(msg));return msg;
  }
  return {post,store,restart,me:k=>post(k,'trust-me')};
}

test('No self-service. The organizer sees reported history and only confirmed seats grant play.',async t=>{
  const {me,post,store,restart}=fixture(t);
  const root=await me(j);
  assert.equal(root.as,'jason');
  assert.deepEqual(root.graph.map(x=>[x.from,x.to,x.status]),[['Jason','Ramya','reported']]);
  assert.deepEqual(root.invites,[]);
  assert.deepEqual(store.get('trust:history:first'),root.graph[0]);
  assert.deepEqual((await post(j,'family-me')).people,[]);
  assert.equal((await me(a)).linked,false);
  await post(a,'trust-update',{profile:profile('Jason')},403);
  await post(a,'trust-invite',{role:'ramya',contact:'+12025550182',profile:profile('Ramya'),owner:true},403);
  for(const p of [null,{},profile('<script>'),{name:'Name',sex:'Male',appearance:{skin:'#555555'}}])
    await post(j,'trust-invite',{profile:p,contact:'test@example.com'},400);
  for(const contact of ['https://example.com','bad','foo@example.org\r\ncc:test@example.org','12345'])
    await post(j,'trust-invite',{profile:profile('Guest'),contact},400);
  const face=profile('Mei');face.appearance.key='omit';face.history='Hello';face.phone='omit';
  const {ticket}=await post(j,'trust-invite',{role:'mei',contact:'mei@example.org',profile:face});
  const asked=await post(m,'trust-claim',{ticket});
  assert.equal(asked.channel,'email');
  assert.equal((await post(m,'trust-claim',{ticket})).proof,asked.proof);
  assert.equal((await me(m)).linked,false);
  assert.equal((await me(j)).invites[0].status,'requested');
  await post(m,'family-me',{},403);
  await post(r,'trust-claim',{ticket},409);
  await post(m,'trust-confirm',{...asked,checked:true},403);
  await post(j,'trust-confirm',{...asked,checked:true});
  restart();
  assert.equal((await post(m,'family-me')).as,'mei');
  const guest=await me(m);
  assert.equal(guest.graph,undefined);
  assert.equal(guest.profile.history,'Hello');
  assert.ok(!JSON.stringify(guest).includes('omit'));
  assert.equal(JSON.stringify(await me(j)).includes(asked.proof),false);
  assert.ok(!JSON.stringify([...store.values()]).includes(asked.proof));
  const graph=(await me(j)).graph;
  assert.ok(!JSON.stringify(graph).includes('@'));
  assert.deepEqual(graph.map(e=>e.status),['reported','claimed']);
});

test('Invitation lineage, alias collisions, editing, expiration and revocation skip no stages.',async t=>{
  const {me,post,restart}=fixture(t);
  await link(post,j,r,'ramya','+12025550182');
  const reserved={profile:profile('May'),role:'mei',contact:'someone@example.com'};
  await post(r,'trust-invite',reserved,403);
  await post(r,'trust-invite',{...reserved,role:'',contact:'+12025550182'},409);
  const target='a.very+trip@gmail.com';
  await link(post,r,a,'',target,'Avery');
  const actor=await me(a);
  assert.match(actor.as,/^[a-f0-9]{32}$/);
  assert.equal(actor.owner,false);
  assert.equal(actor.graph,undefined);
  assert.equal(actor.profile.name,'Avery');
  await post(a,'family-me',{},403);
  const before=(await me(j)).graph;
  assert.equal(before.find(x=>x.to==='Avery').from,'Ramya');
  assert.equal(before.find(x=>x.to==='Avery').fromId,before.find(x=>x.role==='ramya'&&x.status==='claimed').toId);
  assert.ok(!JSON.stringify(await me(j)).includes(target));
  for(const alias of ['Avery+test@gmail.com','avery@googlemail.com','A.V.E.R.Y@GMAIL.COM']){
    await post(r,'trust-invite',{contact:alias,role:'',profile:profile('Avery')},409);
    await post(j,'trust-invite',{contact:alias,role:'mei',profile:profile('Mei')},409);
  }
  await post(a,'trust-update',{profile:profile('May')});
  await post(a,'family-me',{},403);
  await post(a,'trust-invite',reserved,403);
  const edge={profile:profile('Sam'),contact:'sam@example.org'};
  const {ticket}=await post(a,'trust-invite',edge);
  const claim=await post(b,'trust-claim',{ticket});
  await post(r,'trust-confirm',{...claim,checked:true},403);
  t.mock.timers.tick(48*3600000+1);
  await post(a,'trust-confirm',{...claim,checked:true},410);
  assert.equal((await me(a)).invites[0].status,'expired');
  const newer=(await post(a,'trust-invite',edge)).ticket;
  await post(b,'trust-claim',{ticket:newer});
  await link(post,j,b,'','different@example.com','Other');
  await post(r,'trust-revoke',{ticket:(await me(r)).invites[0].ticket});
  restart();
  assert.equal((await me(a)).linked,false);
  assert.equal((await me(b)).linked,true);
  await post(c,'trust-claim',{ticket:newer},410);
  assert.ok((await me(j)).graph.some(row=>row.to==='Avery'&&row.status==='revoked'));
});

test('Old seats survive migration. Proof-free pending links do not survive and revoked assignments never grant access.',async t=>{
  const {me,post,store,restart}=fixture(t);
  await post(j,'family-me');
  const book=store.get('family');
  book.seats.ramya={devices:[digest(r)],phone:'+12025550190'};
  book.pending.mei={ticket:'0'.repeat(32),phone:'+12025550191',until:Date.now()+50000};
  assert.equal((await me(r)).as,'ramya');
  assert.deepEqual((await me(j)).graph.map(x=>x.status),['reported','claimed']);
  const history=structuredClone(store.get('trust:history:first'));
  await post(m,'family-prove',{...book.pending.mei,code:'12345678'},410);
  await link(post,j,a,'ramya','+12025550190');
  const ticket=(await me(j)).invites[0].ticket;
  assert.equal((await me(a)).as,'ramya');
  await post(j,'trust-revoke',{ticket});
  restart();
  for(const k of [a,r])assert.equal((await me(k)).linked,false);
  const {graph}=await me(j);
  assert.deepEqual(graph[0],history);
  assert.deepEqual(graph.map(x=>x.status),['reported','revoked']);
});

test('Daily portraits only include distinct, accepted direct connections, in either direction.',async t=>{
  const {me,post,store}=fixture(t);
  const daily=(key,day=0)=>post(key,'trust-me',{portraits:true,day});
  assert.deepEqual(await daily(c),{linked:false,count:0,portrait:null});
  assert.deepEqual(await daily(j),{linked:true,count:0,portrait:null});
  await post(j,'trust-me',{portraits:true,day:0.5},400);
  const {ticket}=await post(j,'trust-invite',{role:'ramya',contact:'+12025550182',profile:profile('Ramya')});
  await post(r,'trust-claim',{ticket});
  assert.equal((await daily(j)).count,0);
  await link(post,j,m,'mei','mei@example.org');
  await link(post,j,b,'mei','mei@example.org'); // a second device is not another person
  await link(post,m,a,'','guest@example.org','Jason');
  const jan=profile('Jason');
  jan.appearance.hair=4;
  jan.appearance.photo='https://private.invalid/portrait';
  jan.history='Private note';
  await post(a,'trust-update',{profile:jan});
  const mei={appearance:{...profile('Mei').appearance,sex:'Female'}};
  assert.deepEqual(await daily(j),{linked:true,count:1,portrait:mei});
  assert.deepEqual(await daily(a),{linked:true,count:1,portrait:mei});
  const first=await daily(m),next=await daily(m,1);
  assert.equal(first.count,2);
  assert.deepEqual(new Set([first.portrait,next.portrait]),new Set([
    {preset:0},{appearance:{...mei.appearance,hair:4}}
  ]));
  assert.deepEqual(await daily(m,2),first);
  assert.deepEqual(await daily(b,1),next);
  await post(m,'trust-revoke',{ticket:(await me(m)).invites[0].ticket});
  assert.deepEqual(await daily(m),{linked:true,count:1,portrait:{preset:0}});
  assert.equal((await daily(a)).linked,false);
  await post(j,'trust-revoke',{ticket:(await me(j)).invites.find(row=>row.role==='mei').ticket});
  assert.equal((await daily(j)).count,0);
  const book=store.get('family');
  book.seats.mei={devices:[digest(m)],phone:'+12025550191'};
  assert.deepEqual(await daily(j),{linked:true,count:1,portrait:{preset:1}});
  assert.deepEqual(await daily(m),{linked:true,count:1,portrait:{preset:0}});
});

test('Profiles, earlier family assignments, sign out and recovery after losing a sponsor',async t=>{
  const {post,store,me}=fixture(t);
  await post(j,'family-me');
  store.get('family').seats.ramya={devices:[digest(r)],phone:'+12025550190'};
  assert.equal((await me(j)).invites[0].legacy,true);
  await post(j,'family-revoke',{role:'ramya',legacy:true});
  assert.equal((await me(r)).linked,false);
  await link(post,j,m,'mei','mei@example.org');
  await post(j,'family-revoke',{role:'mei',legacy:true},409);
  await post(m,'trust-update',{profile:{...profile('Mei'),history:'Riverside'}});
  assert.equal((await post(m,'trust-update',{profile:profile('May')})).profile.history,'Riverside');
  await link(post,m,a,'','avery@example.org','Avery');
  const original=(await me(a)).as;
  await post(a,'family-logout');
  assert.equal((await me(a)).linked,false);
  assert.equal((await me(m)).invites[0].status,'offline');
  await post(j,'trust-invite',{contact:'avery@example.org',profile:profile('Avery')},409);
  await post(j,'trust-revoke',{ticket:(await me(j)).invites.find(i=>i.role==='mei').ticket});
  await link(post,j,b,'','avery@example.org','Avery');
  assert.equal((await me(b)).as,original);
  const removed={person:original,checked:true};
  await post(b,'trust-revoke',removed,403);
  await post(j,'trust-revoke',{person:original},403);
  await post(j,'trust-revoke',removed);
  assert.equal((await me(b)).linked,false);
  assert.equal((await me(j)).graph.filter(x=>x.to==='Avery'&&x.status==='revoked').length,2);
});

test('Santa is a valid portrait choice across invitations, updates and the daily portrait',async t=>{
  const {post,me}=fixture(t);
  const face=profile('Mei');
  face.appearance.hat=18;
  const {ticket}=await post(j,'trust-invite',{role:'mei',contact:'mei@example.org',profile:face});
  const claim=await post(m,'trust-claim',{ticket});
  await post(j,'trust-confirm',{...claim,checked:true});
  assert.equal((await me(m)).profile.appearance.hat,18);
  const daily=async()=> (await post(j,'trust-me',{portraits:true,day:1})).portrait.appearance;
  for(const hat of [18,0,17,19]){
    face.appearance.hat=hat;
    await post(m,'trust-update',{profile:face});
    assert.equal((await daily()).hat,hat===19?undefined:hat);
  }
});

function players(t){
  const f=fixture(t);
  const view=(key,args={},status=200)=>f.post(key,'trust-vows',args,status);
  const enable=async(key,title='Partner')=>(await view(key,{action:'enable',adult:true,title})).me.id;
  const peer=(page,id)=>page.peers.find(person=>person.id===id);
  const offer=async(from,to,kind,carrier='none')=>{
    const {rev}=peer(await view(from),to);
    return peer(await view(from,{action:'offer',kind,carrier,peer:to,rev}),to);
  };
  const answer=(row,action='accept')=>({action,peer:row.pending.from,request:row.pending.id,
    rev:row.rev,carrier:row.pending.carrier});
  return {...f,view,enable,peer,offer,answer};
}

test('Only confirmed, individually opted-in contacts can see one another or send offers',async t=>{
  const {post,me,view,enable,peer}=players(t);
  const invitation={role:'mei',contact:'mei@example.org',profile:profile('Mei')};
  const {ticket}=await post(j,'trust-invite',invitation);
  const claim=await post(m,'trust-claim',{ticket});
  const yes={action:'enable',adult:true,title:'Girlfriend'};
  await view(m,yes,403);
  await view(j,{...yes,adult:false},400);
  await view(j,{...yes,title:'Unrecognized'},400);
  const owner=await enable(j,'Boyfriend');
  assert.deepEqual((await view(j)).peers,[]);
  await post(j,'trust-confirm',{...claim,checked:true});
  assert.equal((await view(m)).me.enabled,false);
  assert.deepEqual((await view(m)).peers,[]);
  await view(m,{action:'offer',peer:owner,kind:'flowers',rev:0},403);
  const mei=await enable(m,'Girlfriend');
  await link(post,m,a,'','guest@example.org','Guest');
  const guest=await enable(a);
  assert.deepEqual((await view(a)).peers.map(p=>p.id),[mei]);
  assert.deepEqual((await view(j)).peers.map(p=>p.id),[mei]);
  assert.equal(peer(await view(m),guest).name,'Guest');
  await view(a,{action:'offer',peer:owner,kind:'flowers',rev:0},403);
  await view(m,{action:'offer',peer:mei,kind:'flowers',rev:0},403);
  await view(j,{action:'offer',peer:mei,kind:'ring',rev:0},409);
  await view(j,{action:'offer',peer:mei,kind:'night',carrier:mei,rev:0},409);
  const pair=JSON.stringify(await view(m));
  assert.doesNotMatch(pair,/@example|ticket|appearance|proof/);
  assert.doesNotMatch(JSON.stringify(await me(j)),/Girlfriend|Boyfriend|flowers|dating/);
  assert.deepEqual((await view(m,{action:'disable'})).peers,[]);
  assert.deepEqual((await view(a)).peers,[]);
  assert.deepEqual((await view(j)).peers,[]);
});

test('Two simultaneous marriages with distinct confirmed players survive restart and end independently',async t=>{
  const {post,view,enable,peer,offer,answer,me,restart}=players(t);
  await link(post,j,m,'mei','mei@example.org');
  await link(post,j,r,'ramya','ramya@example.org');
  await link(post,m,a,'','guest@example.org','Avery');
  const mei=await enable(m,'Girlfriend'),ramya=await enable(r,'Girlfriend'),avery=await enable(a,'Girlfriend');
  for(const [kind,stage] of [['flowers','dating'],['ring','engaged'],['wedding','married']]){
    // All three fixtures have the same profile sex and title.
    const [right,left]=await Promise.all([offer(m,ramya,kind),offer(m,avery,kind)]);
    assert.notEqual(right.pending.id,left.pending.id);
    await view(a,answer(right),409);
    await Promise.all([view(r,answer(right)),view(a,answer(left))]);
    const page=await view(m);
    assert.deepEqual(page.peers.map(p=>p.stage),[stage,stage]);
    assert.equal(peer(await view(r),mei).stage,stage);
    assert.equal(peer(await view(a),mei).stage,stage);
  }
  restart();
  const page=await view(m);
  assert.equal(peer(page,avery).marriedAt,Date.now());
  assert.equal(peer(page,ramya).marriedAt,Date.now());
  assert.doesNotMatch(JSON.stringify([await me(j),await post(j,'family-me')]),/married|Girlfriend|wedding/);
  await view(r,{action:'end',peer:mei,rev:peer(page,ramya).rev});
  const after=await view(m);
  assert.equal(peer(after,ramya).stage,'friends');
  assert.equal(peer(after,ramya).marriedAt,undefined);
  assert.equal(peer(after,avery).stage,'married');
  await post(m,'trust-revoke',{ticket:(await me(m)).invites[0].ticket});
  await view(a,{},403);
  assert.equal(peer(await view(m),avery),undefined);
  assert.equal(peer(await view(m),ramya).stage,'friends');
});

test('Only the intended recipient can accept, and cancellation, refusal, expiry and revocation invalidate offers',async t=>{
  const {post,view,enable,peer,offer,answer,me,store}=players(t);
  await link(post,j,m,'mei','mei@example.org');
  const owner=await enable(j),mei=await enable(m);
  const row=await offer(j,mei,'flowers');
  assert.equal(row.pending.until,Date.now()+7*86400000);
  await view(j,{...answer(row),peer:mei},403);
  await view(m,answer(row,'cancel'),403);
  await view(m,{action:'offer',kind:'flowers',rev:row.rev,peer:owner},409);
  await view(j,{...answer(row,'cancel'),peer:mei});
  await view(m,answer(row),409);
  const second=await offer(j,mei,'flowers');
  await view(m,{...answer(row),rev:second.rev},409);
  await view(m,answer(second,'decline'));
  await view(m,answer(second),409);
  const third=await offer(j,mei,'flowers');
  t.mock.timers.tick(7*86400000);
  await view(m,answer(third),409);
  assert.equal(peer(await view(m),owner).pending,undefined);
  const last=await offer(j,mei,'flowers');
  await view(m,answer(last));
  await view(m,answer(last),409);
  const night=await offer(m,owner,'night',owner);
  assert.equal(night.pending.until,Date.now()+15*60000);
  t.mock.timers.tick(15*60000);
  await view(j,answer(night),409);
  const ring=await offer(m,owner,'ring');
  await post(j,'trust-revoke',{ticket:(await me(j)).invites[0].ticket});
  await view(j,answer(ring),403);
  await view(m,{},403);
  assert.ok(!store.has('flowers:'+mei));
  assert.ok(![...store.keys()].some(k=>k.startsWith('pair:')));
});

test('One game draw per agreed night. Only the selected player receives an arrival',async t=>{
  const {post,view,enable,peer,offer,answer,me,restart}=players(t);
  await link(post,j,m,'mei','mei@example.org');
  await link(post,j,r,'ramya','ramya@example.org');
  const owner=await enable(j),mei=await enable(m),ramya=await enable(r);
  await view(m,answer(await offer(j,mei,'flowers')));
  await view(j,{action:'offer',kind:'night',peer:mei,carrier:ramya,rev:peer(await view(j),mei).rev},409);
  // Exercise both sides of the 64 / 256 boundary without changing identity generation.
  const draw=crypto.getRandomValues.bind(crypto),values=[64,63,0];
  t.mock.method(crypto,'getRandomValues',bytes=>{
    if(bytes.length!==1)return draw(bytes);
    assert.ok(values.length,'unexpected extra game draw');
    bytes[0]=values.shift();
    return bytes;
  });
  const none=await offer(j,mei,'night','none');
  assert.deepEqual((await view(m,answer(none))).arrivals,[]);
  const first=await offer(j,mei,'night',mei);
  await view(m,{...answer(first),carrier:owner},409);
  assert.equal(values.length,3);
  assert.deepEqual((await view(m,answer(first))).arrivals,[]);
  assert.equal(values.length,2);
  const yes=await offer(j,mei,'night',mei);
  const result=await view(m,answer(yes));
  assert.deepEqual(result.arrivals,[{id:yes.pending.id,at:Date.now(),partner:'Jason'}]);
  await view(m,answer(yes),409);
  assert.equal(values.length,1);
  restart();
  assert.deepEqual((await view(m)).arrivals,result.arrivals);
  for(const who of [j,r]){
    const page=await view(who);
    assert.deepEqual(page.arrivals,[]);
    assert.ok(!JSON.stringify([page,await me(who),await post(who,'family-me')]).includes(yes.pending.id));
  }
  // Also test selecting the sender, not only the recipient, as the carrier.
  const next=await offer(j,mei,'night',owner);
  assert.deepEqual((await view(m,answer(next))).arrivals,result.arrivals);
  assert.deepEqual((await view(j)).arrivals,[{id:next.pending.id,at:Date.now(),partner:'Mei'}]);
  assert.deepEqual((await view(r)).arrivals,[]);
  assert.deepEqual(values,[]);
});
