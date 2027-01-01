import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';

const [jason,ramya,mei,friend,tablet,legacy,second,stranger]='01234567'.split('').map(k=>k.repeat(64));
const hash=s=>createHash('sha256').update(s).digest('hex');
const profile='p'+'b'.repeat(12);
function world(){
  const db=new Map(),reads=new Map();
  let object,serial=Promise.resolve(),tick=0;
  // Mirror blockConcurrencyWhile even when the two phones submit together.
  const ctx={storage:{
    get(key){reads.set(key,(reads.get(key)||0)+1);return structuredClone(db.get(key));},
    put:(k,v)=>db.set(k,structuredClone(v)),delete:k=>db.delete(k),
    list:({prefix})=>new Map([...db].filter(([k])=>k.startsWith(prefix)))
  },blockConcurrencyWhile(f){const job=serial.then(f);serial=job.catch(()=>{});return job;}};
  const env={ANCESTRAL_OWNER_SHA256:hash(jason),ANCESTRAL_PORCH:{getByName:name=>{
    assert.equal(name,'family:v1');
    return {fetch:(url,opts)=>object.fetch(new Request(url,opts))};
  }}};
  const id='a'.repeat(32);
  db.set('family',{id,seq:0,letters:[],last:{},pending:{},
    organizer:{devices:{[hash(second)]:{method:'email'}}},
    seats:{mei:{devices:[hash(mei)],mailId:'old-mei'},ramya:{devices:[hash(legacy)],account:'old-ramya'}},
    players:{ramya:{account:'active-ramya',devices:{[hash(ramya)]:'email'},slot:2},
      [profile]:{account:'friend',device:hash(friend),profile:{name:'Mark'},slot:4}},
    identities:{ramya:{account:'active-ramya',name:'Ramya',phone:'+12025550108'}},
    tablet:{device:hash(tablet),account:'little',owner:hash(jason)}});
  function restart(){object=new AncestralPorch(ctx,env);}
  restart();
  async function call(key,action='status',fields={},status=200){
    const data={id:'0'.repeat(32),family:true,op:'telepathy',key,action,...fields};
    const response=await porch(new Request('https://example.org/',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    const body=await response.json();
    assert.equal(response.status,status,JSON.stringify(body));
    if(status!==200)assert.deepEqual(Object.keys(body),['error']);
    return body;
  }
  const sync=(key,op='sync')=>call(key,'',{op,id,session:key.slice(0,24),tick:++tick,
    other:key===jason?'ramya':'jason',position:{place:'outside',day:20261231,x:8,y:23,face:'down'}});
  return {call,sync,db,restart,reads};
}

test('signed-in roles can invite offline and resume on a second phone. Only the invitee gets a hint',async()=>{
  const {call,sync,db,restart,reads}=world();
  const start=await call(jason);
  assert.equal(start.me,'jason');
  assert.deepEqual(start.players.find(p=>p.role==='ramya'),{role:'ramya',name:'Ramya',online:false});
  assert.equal(start.game,null);
  assert.ok(!JSON.stringify(start).includes('1202555'));
  assert.ok(start.players.every(p=>JSON.stringify(Object.keys(p).sort())==='["name","online","role"]'));
  const {game:g}=await call(jason,'invite',{other:'ramya',clue:'  Hidden clue  '});
  assert.equal(g.phase,'invite');
  assert.equal(g.clue,'Hidden clue');
  const hint={id:g.id,from:'jason',name:'Jason'};
  assert.deepEqual(await call(ramya,'inbox'),{telepathy:hint});
  for(const key of [mei,friend,jason,legacy])assert.deepEqual(await call(key,'inbox'),{telepathy:null});
  assert.equal((await sync(jason)).telepathy,undefined);
  restart();
  const beat=await sync(ramya,'take');
  assert.deepEqual(beat.telepathy,hint);
  assert.ok(!JSON.stringify(beat).includes('Hidden clue'));
  const count=reads.get('telepathy:v1');
  assert.deepEqual((await sync(ramya)).telepathy,hint);
  assert.equal(reads.get('telepathy:v1'),count);
  assert.equal((await call(second)).players.find(p=>p.role==='ramya').online,true);
  assert.equal((await call(ramya,'accept',{game:g.id})).game.phase,'pick');
  assert.equal((await sync(ramya)).telepathy,undefined);
  assert.ok(!JSON.stringify(db.get('family')).includes('Hidden clue'));
  assert.equal((await call(second)).game.clue,'Hidden clue');
});

test('two private choices lock before the reveal, score once and need mutual readiness',async()=>{
  const {call,restart,sync,db}=world();
  const {game:g}=await call(jason,'invite',{other:'ramya'});
  assert.equal(g.clue,'Sulking');
  const game=g.id,r={game,round:1},vote={...r,place:0,reason:'The secret studio'};
  await call(ramya,'accept',{game});
  const mine=(await call(jason,'pick',vote)).game;
  assert.deepEqual(mine.mine,{place:0,reason:vote.reason});
  assert.equal(mine.other,null);
  assert.equal(mine.played,0);
  assert.equal(mine.phase,'pick');
  await call(jason,'pick',{...vote,place:1},409);
  await call(jason,'next',r,409);
  restart();
  const hidden=(await call(ramya)).game;
  assert.equal(hidden.otherLocked,true);
  assert.equal(hidden.other,null);
  assert.equal(hidden.mine,null);
  for(const obj of [hidden,await call(mei),await sync(ramya),await sync(mei),db.get('family')]){
    assert.ok(!JSON.stringify(obj).includes(vote.reason));
    assert.ok(!JSON.stringify(obj).includes('"place":0'));
  }
  const reveal=(await call(ramya,'pick',{...r,place:0,reason:'같이'})).game;
  assert.deepEqual(reveal.other,mine.mine);
  assert.equal(reveal.phase,'reveal');
  assert.deepEqual([reveal.played,reveal.matches,reveal.streak],[1,1,1]);
  const again=(await call(second,'pick',vote)).game;
  assert.deepEqual(again.other,{place:0,reason:'같이'});
  assert.equal(again.matches,1);
  assert.equal((await call(jason,'next',{...r,clue:'Our first trip'})).game.ready,true);
  assert.equal((await call(second,'next',r)).game.round,1);
  assert.equal((await call(ramya)).game.otherReady,true);
  const next=(await call(ramya,'next',{...r,clue:'Later'})).game;
  assert.deepEqual([next.phase,next.round,next.clue,next.mine,next.other,next.otherReady],
    ['pick',2,'Our first trip',null,null,false]);
  assert.ok(!JSON.stringify(db.get('telepathy:v1')).includes(vote.reason));
  await call(jason,'pick',vote,409);
  await call(ramya,'next',r,409);
  await Promise.all([call(ramya,'pick',{game,round:2,place:3}),call(jason,'pick',{game,round:2,place:6})]);
  const missed=(await call(jason)).game;
  assert.deepEqual([missed.played,missed.matches,missed.streak],[2,1,0]);
  await Promise.all([call(ramya,'next',{game,round:2}),call(jason,'next',{game,round:2})]);
  const third=(await call(ramya)).game;
  assert.equal(third.round,3);
  assert.ok(third.clue&&third.clue!=='Our first trip');
  assert.equal((await call(jason)).game.clue,third.clue);
});

test('simultaneous invites, unrelated games, malformed and stale votes cannot cross accounts',async()=>{
  const {call}=world();
  for(const fields of [{as:'ramya'},{accountId:'active-ramya'},{role:'ramya'},{me:'ramya'}])
    await call(jason,'status',fields,403);
  for(const key of [legacy,stranger])await call(key,'status',{},403);
  for(const other of ['jason','fake','__proto__',false])await call(jason,'invite',{other},400);
  for(const clue of [null,{},'X\nY','a'.repeat(81)])await call(jason,'invite',{other:'ramya',clue},400);
  const [j,r]=await Promise.all([call(jason,'invite',{other:'ramya'}),call(ramya,'invite',{other:'jason'})]);
  assert.equal(j.game.id,r.game.id);
  const game=j.game.id;
  await call(friend,'invite',{other:'ramya'},409);
  await call(jason,'accept',{game},409);
  await call(jason,'decline',{game},409);
  await call(ramya,'cancel',{game},409);
  await call(ramya,'pick',{game,round:1,place:0},409);
  await call(ramya,'decline',{game});
  assert.equal((await call(jason)).game,null);
  const first=(await call(jason,'invite',{other:'ramya'})).game.id;
  await call(jason,'cancel',{game:first});
  const a=(await call(jason,'invite',{other:'ramya'})).game.id;
  const b=(await call(mei,'invite',{other:profile})).game.id;
  assert.notEqual(a,b);
  await call(ramya,'accept',{game:first},409);
  await call(friend,'accept',{game:a},409);
  await call(friend,'accept',{game:b});
  await call(ramya,'accept',{game:a});
  for(const place of [-1,7,1.5,true,'4',null])await call(jason,'pick',{game:a,round:1,place},400);
  for(const reason of ['bad\nline','x'.repeat(141),{}])
    await call(jason,'pick',{game:a,round:1,place:3,reason},400);
  await call(mei,'pick',{game:a,round:1,place:0},409);
  await call(friend,'leave',{game:a},409);
  await call(jason,'leave',{game:a});
  assert.equal((await call(ramya)).game,null);
  assert.equal((await call(mei)).game.id,b);
});

test('revocation, reassignments, household changes and expiry invalidate old offers and votes',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,31)});
  const {call,db}=world();
  let game=(await call(jason,'invite',{other:'ramya'})).game.id;
  t.mock.timers.tick(15*60000);
  assert.equal((await call(ramya,'inbox')).telepathy,null);
  await call(ramya,'accept',{game},409);
  game=(await call(jason,'invite',{other:'ramya'})).game.id;
  await call(ramya,'accept',{game});
  t.mock.timers.tick(23*3600000);
  assert.equal((await call(jason)).game.id,game);
  t.mock.timers.tick(3600000);
  assert.equal((await call(ramya)).game,null);
  game=(await call(jason,'invite',{other:'ramya'})).game.id;
  await call(ramya,'accept',{game});
  await call(jason,'pick',{game,place:0,round:1,reason:'private'});
  const book=db.get('family');
  book.players.ramya.account='replacement';
  book.identities.ramya.account='replacement';
  assert.equal((await call(ramya)).game,null);
  game=(await call(jason,'invite',{other:'ramya'})).game.id;
  delete book.players.ramya.devices[hash(ramya)];
  await call(ramya,'accept',{game},403);
  assert.equal((await call(legacy,'inbox')).telepathy,null);
  assert.equal((await call(jason)).game,null);
  game=(await call(jason,'invite',{other:'mei'})).game.id;
  book.seats.mei.mailId='reassigned';
  await call(mei,'accept',{game},409);
  game=(await call(jason,'invite',{other:'luna'})).game.id;
  assert.equal((await call(tablet)).game.id,game);
  book.id='b'.repeat(32);
  assert.equal((await call(tablet,'inbox')).telepathy,null);
  assert.equal((await call(jason)).game,null);
});
