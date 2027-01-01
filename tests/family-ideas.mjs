import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';

const [jason,mei,ramya,tablet,friend,guest,paid,second,unknown]=
  '012345678'.split('').map(ch=>ch.repeat(64));
const digest=s=>createHash('sha256').update(s).digest('hex');
const project=(id,partner='Mei')=>({id,title:'Project '+id,description:'A small guide',partner,stage:'Building'});

async function fixture(){
  const db=new Map(),ctx={storage:{
    get:k=>structuredClone(db.get(k)),put:(k,v)=>db.set(k,structuredClone(v)),delete:k=>db.delete(k),
    list:({prefix})=>new Map([...db].filter(([key])=>key.startsWith(prefix)))
  },blockConcurrencyWhile:f=>f()};
  let object;
  const env={
    ANCESTRAL_OWNER_SHA256:digest(jason),
    ANCESTRAL_TOP_SUBSCRIPTIONS:{[digest(paid)]:Date.now()+86400000},
    ANCESTRAL_PORCH:{getByName:name=>{
      assert.equal(name,'family:v1');
      return {fetch:(url,options)=>object.fetch(new Request(url,options))};
    }}
  };
  function restart(){object=new AncestralPorch(ctx,env);}
  async function send(key,fields={},status=200){
    const data={id:'0'.repeat(32),key,family:true,op:'family-ideas',...fields};
    const r=await porch(new Request('https://test/',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
    assert.equal(r.headers.get('Cache-Control'),'no-store');
    const result=await r.json();
    assert.equal(r.status,status,JSON.stringify(result));
    if(status!==200)assert.deepEqual(Object.keys(result),['error']);
    return result;
  }
  restart();
  // The pinned owner can sync before opening the family multiplayer screen.
  assert.deepEqual(await send(jason,{items:[project('first')]}),{items:[project('first')]});
  const book=db.get('family');
  book.seats={mei:{devices:[digest(mei)]},ramya:{account:'approved',devices:[digest(ramya)]}};
  book.organizer={devices:{[digest(second)]:{method:'email'}}};
  book.tablet={device:digest(tablet),owner:digest(jason),account:'little'};
  book.players={
    p111111111111:{device:digest(friend),account:'other',profile:{name:'Mei',castId:'mei'}},
    mei:{devices:{[digest(guest)]:'come'},account:'play-only'}
  };
  db.set('trust:device:'+digest(friend),'other');
  return {db,book,env,restart,send};
}

test('only current full adult household keys read summaries and only Jason writes',async()=>{
  const {db,book,send}=await fixture();
  for(const key of [jason,second,mei,ramya])assert.deepEqual(await send(key),{items:[project('first')]});
  for(const key of [mei,ramya])await send(key,{items:[project('not-owner')],owner:true,role:'jason'},403);
  for(const key of [tablet,friend,guest,paid,unknown]){
    await send(key,{},403);
    await send(key,{items:[project('forged')],role:'jason',owner:true,as:'jason',accountId:'jason',
      access:{device:jason},playOnly:false},403);
  }
  await send(mei,{as:'ramya'},403);
  await send(ramya,{accountId:'previous'},403);
  await send(jason,{group:'public'},403);
  assert.equal((await send(guest,{op:'family-me'})).playOnly,true);
  assert.ok(!JSON.stringify(await send(ramya,{op:'family-me'})).includes('A small guide'));
  assert.ok(!JSON.stringify(db.get('family')).includes('A small guide'));
  db.get('family').seats.mei.devices=[];
  await send(mei,{},403);
  assert.deepEqual(await send(ramya),{items:[project('first')]});
});

test('owner snapshots survive restarts, stay scoped, and empty phones cannot wipe other lists',async()=>{
  const {send,restart,db,env}=await fixture();
  const first=project('first'),other=project('second','Ramya');
  assert.deepEqual(await send(second,{items:[]}),{items:[first]});
  assert.deepEqual(await send(second,{items:[other]}),{items:[other,first]});
  restart();
  assert.deepEqual(await send(mei),{items:[other,first]});
  const edited={...first,description:'Updated'};
  assert.deepEqual(await send(jason,{items:[edited]}),{items:[edited,other]});
  await send(second,{items:[]});
  assert.deepEqual(await send(ramya),{items:[edited,other]});
  assert.deepEqual(await send(second,{items:[other,first]}),{items:[other,first]});
  // Re-sending identical data from another device must not win by timestamp.
  assert.deepEqual(await send(jason,{items:[edited]}),{items:[other,first]});
  delete db.get('family').organizer.devices[digest(second)];
  await send(second,{},403);
  assert.deepEqual(await send(jason),{items:[edited]});
  const old=db.get('family').id;
  db.get('family').id='f'.repeat(32);
  assert.deepEqual(await send(jason),{items:[]});
  db.get('family').id=old;
  env.ANCESTRAL_OWNER_SHA256=digest(unknown);
  restart();
  assert.deepEqual(await send(unknown),{items:[]});
});

test('strict projection rejects private fields and redacts contact details',async()=>{
  const {send,db}=await fixture();
  const p=project('x');
  for(const bad of [{notes:'secret'},{tasks:[]},{target:'$500'},{pledged:'$150'},{members:[]},
      {resources:[]},{email:'a@example.com'},{id:'not an ID'},{title:''},
      {description:'a'.repeat(513)},{partner:'Whole Name'},{partner:'+12025550155'},{stage:'Bad'}]){
    await send(jason,{items:[{...p,...bad}]},400);
  }
  await send(jason,{items:[p,p]},400);
  await send(jason,{items:[{...p,title:'Reach user@example.com',description:'Text +1 (202) 555-0110'}]});
  const view=await send(mei);
  assert.deepEqual(view.items,[{...p,title:'Reach [email]',description:'Text [phone]'}]);
  assert.ok(!JSON.stringify([...db.values()]).includes('user@example.com'));
  assert.ok(!JSON.stringify(view).includes(digest(jason)));
});

test('a multipart sync is atomic and bounded, and an older upload cannot finish over a new one',async()=>{
  const {send,restart}=await fixture();
  const a='a'.repeat(24),b='b'.repeat(24);
  const items=[project('one'),project('two')];
  const part=(batch,n)=>({items:[items[n]],batch,part:n,total:2});
  await send(jason,{items:Array.from({length:10},(_,i)=>({...project('p'+i),description:'x'.repeat(440)}))},413);
  await send(jason,{...part(a,0),total:65},400);
  await send(jason,part(a,1),409);
  assert.deepEqual(await send(jason,part(a,0)),{pending:true});
  await send(second,part(a,1),409);
  await send(mei,part(a,1),403);
  assert.deepEqual(await send(ramya),{items:[project('first')]});
  assert.deepEqual(await send(jason,part(b,0)),{pending:true});
  await send(jason,part(a,1),409);
  assert.deepEqual(await send(jason,part(b,1)),{items});
  assert.deepEqual(await send(mei),{items});
  await send(jason,part(a,0));
  restart();
  await send(jason,part(a,1),409);
  assert.deepEqual(await send(ramya),{items});
});
