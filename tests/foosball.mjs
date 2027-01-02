import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch} from '../ancestral/porch.mjs';
import {porch,link,profile} from './trust-fixture.mjs';

const host='1'.repeat(64),guest='2'.repeat(64),third='3'.repeat(64),stranger='4'.repeat(64);
const table={place:'food-pine-valley',day:20261229,face:'left',walking:false,x:36,y:220,minutes:765};
const elsewhere={...table,place:'home'},endpoint='https://fcm.googleapis.com/testing/guest';
const snapshot={t:'s',n:1,p:[100,200,101,-32],r:Array(8).fill(-10),k:Array(8).fill(0),a:[0,0],d:0,w:0};
const input={t:'i',n:1,r:[0,1,2,3],k:[2,0,0,0]};
const hash=s=>createHash('sha256').update(s).digest('hex');

async function fixture(t,family=true){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.UTC(2026,11,29)});
  const stores=new Map(),objects=new Map(),tasks=[],requests=[],emails=[];
  let tick=0,writes=0,id='0'.repeat(32);
  // No test can reach a real device or notification service.
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url==='https://api.resend.com/emails'){
      emails.push(JSON.parse(init.body));
      return Response.json({ok:true});
    }
    requests.push({url,init});return new Response(null,{status:url.endsWith('gone')?410:201});
  });
  function room(name){
    if(!objects.has(name)){
      if(!stores.has(name))stores.set(name,new Map());
      const store=stores.get(name);
      let lock=Promise.resolve();
      const ctx={blockConcurrencyWhile:fn=>lock=lock.then(fn),waitUntil:p=>tasks.push(p),storage:{
        get:k=>structuredClone(store.get(k)),put:(k,v)=>{writes++;store.set(k,structuredClone(v));},
        delete:k=>store.delete(k),deleteAll:()=>store.clear(),setAlarm(){},deleteAlarm(){},
        list:({prefix})=>new Map([...store].filter(([k])=>k.startsWith(prefix)))
      }};
      const object=new AncestralPorch(ctx,env);
      objects.set(name,{object,fetch:async(url,init)=>{await lock;return object.fetch(new Request(url,init));}});
    }
    return objects.get(name);
  }
  const env={ANCESTRAL_OWNER_SHA256:hash(host),ANCESTRAL_PORCH:{getByName:room},
    RESEND_API_KEY:'fixture',ANCESTRAL_EMAIL_FROM:'test@example.org'};
  const current=()=>room(family?'family:v1':id).object;
  async function post(key,op,extra={},expected=200){
    const body=JSON.stringify({op,id,key,family,session:key.slice(0,24),tick:++tick,
      other:key===host?'mei':'jason',position:table,...extra});
    const res=await porch(new Request('https://test/',{method:'POST',headers:{'content-type':'application/json'},body}),env);
    const msg=await res.json();
    assert.equal(res.status,expected,op+' '+JSON.stringify(msg));
    assert.equal(res.headers.get('Cache-Control'),'no-store');
    return msg;
  }
  async function socket(key){
    const {motion}=await post(key,'sync',{wantMotion:true});
    const ws=new EventTarget(),log=[];
    ws.send=frame=>log.push(JSON.parse(frame));ws.close=()=>{};
    current().steps.attach(ws);
    const send=msg=>ws.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(msg)}));
    send({ticket:motion});
    assert.equal(log[0].ready,true);
    return {send,frames:()=>log.filter(x=>x.foos).map(x=>x.foos)};
  }
  if(family){
    id=(await post(host,'family-me')).id;
    await link(post,host,guest,'mei','+12025550101');
    await link(post,host,third,'ramya','+12025550102');
  }else{
    const ticket='9'.repeat(64);
    await post(host,'invite',{as:'jason',ticket});
    const {check}=await post(guest,'knock',{ticket});
    await post(host,'accept',{check});
  }
  const invite=async()=>{await post(host,'sync');return (await post(host,'foosball-invite')).foos.id;};
  const alert=(key=guest,status=200)=>post(key,'foosball-alert',{id:family?'0'.repeat(32):id,session:null,position:null},status).then(r=>r.alert);
  const drain=()=>Promise.all(tasks.splice(0));
  const restart=()=>{current().steps.clear();current().foos.clear();objects.clear();};
  return {post,invite,alert,requests,emails,drain,socket,restart,writes:()=>writes};
}

test('Only the invited player can act on a link. Offline guest, scoped web push, cancellation and dismissal',async t=>{
  const {post,alert,requests,drain}=await fixture(t);
  await post(host,'foosball-invite',{},409);
  await post(host,'sync',{position:elsewhere});
  await post(host,'foosball-invite',{},409);
  await post(host,'sync',{position:{...table,x:68}});
  await post(host,'foosball-invite',{other:'luna'},400);
  await post(host,'foosball-invite',{session:'d'.repeat(24)},409);
  await alert(stranger,403);
  const key=(await post(guest,'foosball-bell-key')).public;
  assert.equal(key,(await post(guest,'mail-key')).public);
  await post(guest,'foosball-bell',{endpoint:'https://example.com/somewhere'},400);
  const {alertKey}=await post(guest,'foosball-bell',{endpoint,public:key});
  assert.match(alertKey,/^[a-f0-9]{64}$/);
  await post(alertKey,'sync',{},403);
  await post(alertKey,'family-me',{},403);
  await post(alertKey,'foosball-bell',{endpoint:null},403);
  assert.equal(await alert(alertKey),null);
  const {foos}=await post(host,'foosball-invite'),match=foos.id;
  assert.match(match,/^[a-f0-9]{32}$/);
  assert.equal(foos.stage,'pending');
  assert.deepEqual((await post(host,'foosball-invite')).foos,foos);
  await drain();
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,endpoint);
  assert.equal(requests[0].init.body.byteLength,0);
  assert.ok(requests[0].init.headers.Authorization.endsWith('k='+key));
  assert.deepEqual(await alert(alertKey),{id:match,kind:'invite',host:'jason',guest:'mei',name:'Jason'});
  assert.equal(await alert(host),null);
  assert.equal(await alert(third),null);
  assert.equal((await post(third,'sync')).foos,null);
  await post(third,'foosball-accept',{match},410);
  await post(guest,'foosball-accept',{match},409);
  const sync=await post(guest,'sync',{other:'ramya',position:elsewhere});
  assert.deepEqual(sync.foos,foos);
  assert.ok(!JSON.stringify(sync.foos).includes(hash(guest)));
  await post(guest,'foosball-accept',{match:'0'.repeat(32)},410);
  await post(host,'sync',{position:{...table,x:69}});
  await drain();
  assert.equal(requests.length,2);
  assert.equal((await alert(alertKey)).kind,'cancel');
  assert.equal((await post(guest,'sync')).foos.stage,'cancelled');
  assert.equal((await post(guest,'foosball-accept',{match},410)).error,'Sorry, they walked away. Maybe next time.');
  assert.equal((await post(guest,'foosball-decline',{match})).foos,null);
  assert.equal(await alert(),null);
  await post(guest,'foosball-bell',{endpoint:null});
  await alert(alertKey,403);
});

for(const family of [true,false])test((family?'Family':'Legacy pair')+' relays valid frames to two players only, without storage writes',async t=>{
  const {post,socket,alert,writes}=await fixture(t,family);
  const a=await socket(host),b=await socket(guest),outsider=family?await socket(third):null;
  await post(guest,'sync',{position:elsewhere});
  const match=(await post(host,'foosball-invite')).foos.id;
  const send=(key,frame,status)=>post(key,'foosball-frame',{match,frame},status);
  await send(host,snapshot,400);
  const {foos}=await post(guest,'foosball-accept',{match});
  assert.equal(foos.stage,'playing');
  assert.deepEqual(foos.position,table);
  assert.equal(await alert(),null);
  assert.equal((await send(host,snapshot)).frame,null);
  await post(guest,'sync');
  const before=writes();
  const message=frame=>({foos:{id:match,frame}});
  outsider?.send(message(input));
  a.send(message(input));b.send(message(snapshot));
  a.send(message({...snapshot,private:'text'}));b.send(message({...input,k:[-1,0,1,2]}));
  assert.deepEqual(a.frames(),[]);assert.deepEqual(b.frames(),[]);
  a.send(message(snapshot));b.send(message(input));
  assert.deepEqual(a.frames(),[{id:match,frame:input}]);assert.deepEqual(b.frames(),[{id:match,frame:snapshot}]);
  const next={...snapshot,n:2};
  assert.deepEqual((await send(host,next)).frame,input);
  assert.deepEqual((await send(host,snapshot)).frame,input);
  assert.deepEqual((await send(guest,input)).frame,next);
  await send(guest,snapshot,400);
  await send(host,{...snapshot,p:[0,1,2,4001]},400);
  if(family){await send(third,input,410);assert.deepEqual(outsider.frames(),[]);}
  assert.equal(writes(),before);
  assert.equal(b.frames().length,2);
  await post(guest,'foosball-leave',{match});
  assert.equal((await post(host,'sync')).foos,null);
  await send(host,snapshot,410);
});

test('Yayayay House games stay at the downstairs table, including when a player switches tables',async t=>{
  const {post,alert}=await fixture(t);
  const position={...table,place:'rabbit',x:227,y:288};
  await post(host,'sync',{position:{...position,x:260}});
  await post(host,'foosball-invite',{},409);
  await post(host,'sync',{position});
  const match=(await post(host,'foosball-invite')).foos.id;
  assert.deepEqual((await post(guest,'sync')).foos.position,position);
  assert.match((await post(guest,'foosball-accept',{match},409)).error,/Update Ancestral/);
  await post(guest,'foosball-accept',{match,table:'rabbit'});
  const kick=()=>post(guest,'foosball-frame',{match,frame:input});
  await post(guest,'sync'); // Still at Pine Valley.
  await kick();
  await post(guest,'sync',{position});
  assert.equal((await post(host,'foosball-frame',{match,frame:snapshot})).frame,null);
  assert.deepEqual((await kick()).frame,snapshot);
  assert.equal((await post(guest,'sync')).foos,null);
  t.mock.timers.tick(3001);
  await post(host,'foosball-invite');
  await post(host,'sync');
  assert.equal((await alert()).kind,'cancel');
});

test('The host session cannot be extended by game traffic. Socket departure, heartbeat expiry, restart and takeover cancel offers',async t=>{
  const {post,socket,invite,alert,restart}=await fixture(t);
  const a=await socket(host);
  const match=await invite();
  a.send({position:{...table,y:253}});
  assert.equal((await alert()).kind,'cancel');
  t.mock.timers.tick(3001);
  assert.notEqual(await invite(),match);
  t.mock.timers.tick(9999);
  assert.equal((await alert()).kind,'invite');
  t.mock.timers.tick(1);
  assert.equal((await alert()).kind,'cancel');
  await invite();
  restart();
  assert.equal((await alert()).kind,'cancel');
  t.mock.timers.tick(3001);
  await invite();
  await post(host,'take',{session:'f'.repeat(24)});
  assert.equal((await alert()).kind,'cancel');
  t.mock.timers.tick(86400000);
  assert.equal(await alert(),null);
});

test('Custom players can host or join. Sign-out revokes notification access and a replacement cannot inherit an invitation',async t=>{
  const {post,alert,emails}=await fixture(t);
  const email='test@example.com',ref='a'.repeat(32);
  const {role}=await post(host,'identity-assign',{email,ref,profile:profile('Alex')});
  await post(stranger,'identity-request',{contact:email});
  assert.deepEqual((await post(host,'identity-list')).assignments.find(r=>r.role===role).requests,[]);
  assert.deepEqual(emails.map(m=>m.to),[[email]]);
  const proof=emails[0].text.match(/https:\/\/ld0\.org\/ancestral\/verify\/#([a-f0-9]{64})\b/)[1];
  await post(proof,'identity-confirm');
  await post(stranger,'sync');
  const {foos}=await post(stranger,'foosball-invite',{other:'jason'});
  assert.equal(foos.name,'Alex');
  assert.equal((await alert(host)).id,foos.id);
  await post(host,'sync');
  await post(host,'foosball-decline',{match:foos.id});
  const {alertKey}=await post(stranger,'foosball-bell',{endpoint,public:(await post(stranger,'foosball-bell-key')).public});
  const {foos:offer}=await post(host,'foosball-invite',{other:role});
  assert.equal((await alert(alertKey)).id,offer.id);
  await post(stranger,'identity-logout');
  assert.equal((await post(host,'sync')).foos,null);
  await alert(alertKey,403);
  await alert(stranger,403);
  await post(host,'identity-revoke',{role});
  assert.equal((await post(host,'sync')).foos,null);
});

test('A subscription moves to one device. Replaced and expired notification keys cannot read a later invitation',async t=>{
  const {post,invite,alert,requests,drain}=await fixture(t);
  const key=(await post(guest,'foosball-bell-key')).public;
  await post(guest,'foosball-bell',{endpoint,public:'other'},409);
  const {alertKey}=await post(guest,'foosball-bell',{endpoint,public:key});
  await post(third,'foosball-bell',{endpoint,public:key});
  await alert(alertKey,403);
  const {alertKey:next}=await post(guest,'foosball-bell',{endpoint:endpoint+'/gone',public:key});
  await invite();await drain();
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,endpoint+'/gone');
  await alert(next,403);
  await post(host,'sync',{away:true});await drain();
  assert.equal(requests.length,1);
});

test('Legacy Web Push subscriptions keep their own signing key',async t=>{
  const {post,invite,requests,drain,alert}=await fixture(t,false);
  const key=(await post(guest,'bell-key')).public;
  const {alertKey}=await post(guest,'foosball-bell',{endpoint,public:key});
  await invite();await drain();
  assert.ok(requests[0].init.headers.Authorization.endsWith('k='+key));
  await post(host,'sync',{away:true});
  await drain();
  assert.equal(requests.length,2);
  assert.equal((await alert(alertKey)).kind,'cancel');
});

test('ABC House works across towns and dates, locks each point, and never accepts table frames',async t=>{
  const {post,alert}=await fixture(t);
  const remote={...elsewhere,day:20140910};
  await post(host,'sync',{position:remote});
  const offer=(await post(host,'foosball-invite',{game:'abc',position:remote})).foos;
  const match=offer.id;
  assert.equal(offer.game,'abc');
  assert.equal((await alert()).game,'abc');
  await post(guest,'sync');
  await post(guest,'foosball-accept',{match},409);
  let q=(await post(guest,'foosball-accept',{match,game:'abc'})).foos.quiz;
  assert.equal((await post(host,'sync',{position:remote})).foos.position,undefined);
  await post(guest,'foosball-frame',{match,frame:input},400);
  for(let r=1;r<=5;r++){
    assert.equal(q.r,r);
    assert.equal(new Set(q.choices).size,3);
    assert.ok(q.choices.includes(q.target));
    const answer={match,choice:q.target,round:r};
    assert.equal((await post(host,'foosball-answer',answer)).foos.quiz.r,r);
    t.mock.timers.tick(2000);
    await post(host,'sync',{position:remote});await post(guest,'sync');
    q=(await post(guest,'foosball-answer',answer)).foos.quiz;
    assert.deepEqual(q.score,[0,r]);
    assert.deepEqual((await post(host,'foosball-answer',answer)).foos.quiz,q);
  }
  assert.ok(q.done);
  await post(guest,'foosball-leave',{match});
  const again=(await post(host,'foosball-invite',{game:'abc'})).foos;
  await post(host,'foosball-leave',{match:again.id});
  assert.equal((await alert()).kind,'cancel');
  assert.equal((await alert()).game,'abc');
  await post(guest,'foosball-accept',{match:again.id,game:'abc'},410);
});
