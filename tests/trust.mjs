import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';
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
