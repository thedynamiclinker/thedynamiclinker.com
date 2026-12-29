// In-memory seats and push targets only. No requests leave this process.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Foosball} from '../ancestral/foosball.mjs';

const cabinet={place:'food-games',day:20041015,minutes:1035,age:3,preview:true,
  ticking:false,x:170,y:151,face:'up',walking:false};
const street={...cabinet,place:'food-row',day:20261229};
const table={...street,place:'food-pine-valley',x:36,y:220};
const dance={game:'tilt',cabinet:'dance'};

function fixture(t,p=cabinet){
  const stored=new Map(),wakes=[];
  const ctx={storage:{get:k=>structuredClone(stored.get(k)),put:(k,v)=>stored.set(k,structuredClone(v))},
    waitUntil:()=>{}};
  const push={targets:async role=>{wakes.push(role);return [];}};
  const game=new Foosball(ctx,{seats:new Map()},push);
  t.after(()=>game.clear());
  const host={role:'jason',account:'a',device:'phone1'},guest={role:'ramya',account:'b',device:'phone2'};
  const seat=(player,tab,position)=>({device:player.device,tab:tab.repeat(24),position,until:Date.now()+30000});
  const h=seat(host,'a',p),g=seat(guest,'b',street);
  const invite=(kind='tilt')=>game.action({op:'foosball-invite',other:guest.role,
    session:h.tab,...(kind?{game:kind}:{})},host,h,[guest]);
  const act=(who,op,id,fields={})=>{
    const s=who===host?h:g;
    return game.action({op:'foosball-'+op,session:s.tab,match:id,...fields},who,s);
  };
  const accept=(id,fields=dance)=>act(guest,'accept',id,fields);
  const alert=async()=> (await (await game.alerts({op:'foosball-alert'},guest.device,()=>guest)).json()).alert;
  const view=()=>game.view(guest.role,guest.account);
  return {game,host,guest,h,g,invite,act,accept,alert,view,wakes};
}

test('Tilt requires the open cabinet, a valid date and a playable household age',t=>{
  for(const extra of [{place:'food-plaza'},{day:19980823},{day:20050815},{minutes:599},
    {minutes:1260},{minutes:undefined},{age:28},{age:undefined},{x:207},{x:196,y:177}]){
    const {invite,view}=fixture(t,{...cabinet,...extra});
    assert.equal(invite().status,409,JSON.stringify(extra));
    assert.equal(view(),null);
  }
  for(const age of [3,5,8,15]){
    const {invite}=fixture(t,{...cabinet,age,day:age<8?19980824:20050814,
      minutes:age<8?600:1259,x:206});
    assert.equal(invite().status,200);
  }
  assert.equal(fixture(t).invite('unrecognized').status,400);
});

test('accept requires an updated guest, relays the host clock, and uses no quiz or frames',async t=>{
  const {game,host,guest,h,g,invite,act,accept,alert,view}=fixture(t);
  const {foos:offer}=await invite().json();
  const {id}=offer;
  assert.equal(offer.game,'tilt');
  assert.equal(offer.stage,'pending');
  assert.equal((await invite().json()).foos.id,id);
  assert.equal(game.view(guest.role,'unrelated'),null);
  assert.deepEqual(await alert(),{id,game:'tilt',kind:'invite',host:'jason',guest:'ramya',name:'Jason'});
  game.observe(guest.role,g); // A different place and date are fine before joining.
  for(const fields of [{},{game:'abc'},{game:'tilt'},{...dance,cabinet:'hoops'}])
    assert.equal(accept(id,fields).status,409);
  assert.equal(view().stage,'pending');
  const latest={...cabinet,minutes:1045,ticking:true,x:174};
  game.observe(host.role,{...h,position:latest});
  const {foos:joined}=await accept(id).json();
  assert.equal(joined.stage,'playing');
  assert.equal(joined.game,'tilt');
  assert.deepEqual(joined.position,latest);
  assert.deepEqual(game.view(host.role,host.account),joined);
  assert.equal(await alert(),null);
  assert.ok(!('quiz' in view()));
  game.observe(guest.role,g); // Permit the last in-flight step before teleport.
  g.position=latest;
  game.observe(guest.role,g);
  const frame={t:'i',n:1,r:[0,0,0,0],k:[0,0,0,0]};
  assert.equal(act(guest,'frame',id,{frame}).status,400);
  assert.equal(game.frame(guest.role,g,{id,frame}),undefined);
  assert.equal(act(host,'answer',id,{round:1,choice:1}).status,400);
  assert.equal(act(guest,'leave',id).status,200);
  assert.equal(view(),null);
  assert.equal(game.view(host.role,host.account),null);
});

test('walk-away, closing, host session changes and restart revoke the invitation',async t=>{
  for(const cause of ['step','closing','date','disconnect','tab','expired','restart']){
    const {game,host,h,invite,accept,alert,wakes}=fixture(t);
    const {foos:{id}}=await invite().json();
    if(cause==='step')game.observe(host.role,{...h,position:{...cabinet,x:207}},true);
    if(cause==='closing')game.observe(host.role,{...h,position:{...cabinet,minutes:1260}});
    if(cause==='date')game.observe(host.role,{...h,position:{...cabinet,day:20041016}});
    if(cause==='disconnect')game.observe(host.role,null);
    if(cause==='tab')game.observe(host.role,{...h,tab:'c'.repeat(24)});
    if(cause==='expired')game.matches.get(host.role).h.until=Date.now()-1;
    if(cause==='restart'){game.clear();await game.restore();}
    assert.equal(accept(id).status,410,cause);
    assert.deepEqual(await alert(),{id,game:'tilt',kind:'cancel',host:'jason',guest:'ramya',name:'Jason'});
    assert.deepEqual(wakes,['ramya','ramya']);
  }
});

test('a new host heartbeat cannot extend a Tilt invitation past three minutes',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.UTC(2026,11,29)});
  const {game,host,h,g,invite,accept,view}=fixture(t);
  h.until=g.until=Date.now()+240000;
  const {foos:{id}}=await invite().json();
  t.mock.timers.tick(179999);
  game.observe(host.role,h);
  assert.equal(view().stage,'pending');
  t.mock.timers.tick(1);
  assert.equal(view().stage,'cancelled');
  assert.equal(accept(id).status,410);
});

test('ordinary foosball and ABC remain independent of Tilt',async t=>{
  const a=fixture(t,table);
  const {foos:match}=await a.invite(null).json();
  assert.equal(match.game,undefined);
  assert.equal(a.accept(match.id,{}).status,200);
  a.game.observe(a.guest.role,{...a.g,position:table});
  assert.equal(a.act(a.guest,'frame',match.id,{frame:{t:'i',n:1,r:[0,0,0,0],k:[0,0,0,0]}}).status,200);
  const b=fixture(t,street);
  const {foos:race}=await b.invite('abc').json();
  const {foos}=await b.accept(race.id,{game:'abc'}).json();
  assert.equal(foos.quiz.r,1);
  assert.equal(foos.position,undefined);
  b.game.observe(b.host.role,{...b.h,position:table});
  assert.equal(b.view().stage,'playing');
});
