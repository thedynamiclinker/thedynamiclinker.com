import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';
import {profile} from './trust-fixture.mjs';

const [jason,mei,ramya,luna,friend,other,guest,legacy]='01234567'.split('').map(x=>x.repeat(64));
const hash=s=>createHash('sha256').update(s).digest('hex');
const look={...profile('Friend').appearance,sex:'Female'};
function world(){
  const db=new Map();
  let room,proof,tail=Promise.resolve();
  const ctx={storage:{
    get:k=>structuredClone(db.get(k)),put:(k,v)=>db.set(k,structuredClone(v)),delete:k=>db.delete(k),
    list:({prefix})=>new Map([...db].filter(([k])=>k.startsWith(prefix)))
  },blockConcurrencyWhile(fn){const job=tail.then(fn);tail=job.catch(()=>{});return job;}};
  const env={ANCESTRAL_OWNER_SHA256:hash(jason),SIGN_IN_EMAIL:{async send({text}){
    proof=text.match(/verify\/#([0-9a-f]{64})/)[1];return {messageId:'fixture'};
  }},ANCESTRAL_PORCH:{getByName(name){
    assert.equal(name,'family:v1');
    return {fetch:(url,init)=>room.fetch(new Request(url,init))};
  }}};
  function restart(){room=new AncestralPorch(ctx,env);}
  restart();
  async function call(key,fields={},expected=200){
    const data={id:'0'.repeat(32),family:true,op:'faces',action:'list',key,...fields};
    const response=await porch(new Request('https://test/',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
    }),env);
    const result=await response.json();
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    if(expected)assert.equal(response.status,expected,JSON.stringify(result));
    if(response.status!==200)assert.deepEqual(Object.keys(result),['error']);
    return result;
  }
  async function login(key,contact){
    await call(key,{op:'identity-request',contact});
    await call(proof,{op:'identity-confirm'});
    return (await call(key,{op:'identity-check'})).role;
  }
  async function invite(by,key,role='',castId){
    const email='player'+key[0]+'@example.org';
    const fields=role?{role}:{ref:key.slice(0,32),profile:{...profile('Jason'),castId}};
    const assignment=await call(by,{op:'identity-assign',email,...fields});
    assert.equal(await login(key,email),assignment.role);
    return assignment.role;
  }
  const read=(key,face,status)=>call(key,{action:'get',face},status);
  const save=(key,face,version,changes,status)=>call(key,{action:'save',face,version,changes},status);
  return {db,call,invite,login,read,save,restart};
}

test('Only the three authenticated admins edit other cards. A switch, name or claim cannot grant access',async()=>{
  const {db,call,invite,read,save}=world();
  await call(friend,{},403);
  await invite(jason,mei,'mei');
  await invite(mei,ramya,'ramya');
  await invite(ramya,luna,'luna');
  const id=await invite(luna,friend);
  for(const [key,own] of [[jason,'jason'],[mei,'mei'],[ramya,'ramya'],[luna,'luna'],[friend,id]]){
    const admin=[jason,mei,ramya].includes(key);
    assert.deepEqual(await call(key),{admin,own,names:{},portraits:{},guests:[{id,name:'Jason',appearance:look}]});
    assert.equal((await read(key,own)).editable,true);
    assert.equal((await read(key,'susie')).editable,admin);
  }
  await save(mei,'jason',0,{status:'A'});
  await save(ramya,'jason',1,{status:'B'});
  await save(jason,id,0,{interests:'Chess'});
  await save(friend,id,1,{interests:'Reading'});
  await save(luna,'luna',0,{interests:'Cats'});
  await save(friend,'jason',2,{status:'No'},403);
  await save(luna,id,2,{status:'No'},403);
  await save(jason,'jason-2017',0,{display:'No'},400);
  for(const fields of [{role:'jason'},{as:'mei'},{admin:true},{accountId:'jason'}])
    await call(friend,{action:'save',face:'jason',version:2,changes:{status:'No'},...fields},403);
  assert.deepEqual((await read(luna,'jason')).fields,{status:'B'});
  assert.equal(db.get('family').players[id].profile.name,'Jason');
});

test('Assigned cast cards work across phones and ordinary inviters. A replacement cannot inherit a custom card',async()=>{
  const {db,call,invite,login,read,save,restart}=world();
  const id=await invite(jason,friend,'','not-in-album');
  await invite(friend,guest,'','mark');
  const before=structuredClone(db.get('family'));
  assert.equal((await call(guest)).own,'mark');
  await save(guest,'mark',0,{display:'M.',portrait:look,'jobs.0.0':'One\nTwo'});
  await save(friend,id,0,{display:'Name',about:'A short bio'});
  assert.deepEqual(db.get('family'),before);
  restart();
  const list=await call(jason);
  assert.deepEqual(list.names,{mark:'M.',[id]:'Name'});
  assert.deepEqual(list.portraits,{mark:look});
  assert.deepEqual(list.guests,[{id,name:'Jason',appearance:look}]);
  assert.equal(JSON.stringify(list).includes(before.players[id].account),false);
  await login(other,'player6@example.org');
  assert.equal((await read(other,'mark')).fields['jobs.0.0'],'One\nTwo');
  await save(other,'mark',1,{display:null,portrait:null,'jobs.0.0':''});
  assert.deepEqual((await call(guest)).names,{[id]:'Name'});
  assert.deepEqual((await call(guest)).portraits,{});
  assert.deepEqual((await read(guest,'mark')).fields,{'jobs.0.0':''});
  await call(jason,{op:'identity-revoke',role:id});
  await call(friend,{},403);
  await read(jason,id,400);
  assert.deepEqual((await call(jason)).guests,[]);
  const book=db.get('family');
  book.players[id]={...before.players[id],account:'replacement'};
  book.identities[id]={...before.identities[id],account:'replacement'};
  assert.deepEqual(await read(friend,id),{face:id,version:0,editable:true,fields:{}});
  assert.deepEqual((await call(friend)).names,{});
});

test('Only trusted adults can issue admin assignments. Legacy seats, old tickets, and trust profiles stay distinct',async()=>{
  const {db,call,invite,save,read}=world();
  const id=await invite(jason,friend);
  for(const role of ['mei','ramya'])
    await call(friend,{op:'identity-assign',role,email:'other@example.org'},403);
  const book=db.get('family');
  book.seats.mei={devices:[hash(mei)]};
  book.players.mei={device:hash(other),account:'ticket'};
  book.identities.mei={account:'ticket',issuer:'jason'};
  assert.equal((await call(mei)).admin,true);
  assert.equal((await call(other)).admin,false);
  await save(other,'jason',0,{display:'No'},403);
  book.players.ramya={devices:{[hash(ramya)]:'email'},account:'untrusted'};
  book.identities.ramya={account:'untrusted',issuer:book.players[id].account};
  assert.equal((await call(ramya)).admin,false);
  await save(ramya,'jason',0,{display:'No'},403);
  const account='a'.repeat(32),device=hash(legacy);
  db.set('trust:device:'+device,account);
  db.set('trust:profile:'+account,profile('Old friend'));
  db.set('trust:invitation:1',{person:account,status:'claimed',device,contact:'private@example.org'});
  const list=await call(legacy);
  assert.match(list.own,/^p[a-f0-9]{12}$/);
  assert.ok(!JSON.stringify(list).includes(account)&&!JSON.stringify(list).includes('@'));
  await save(legacy,list.own,0,{interests:'Walking'});
  assert.equal((await read(mei,list.own)).fields.interests,'Walking');
  db.delete('trust:device:'+device);
  await call(legacy,{},403);
  await read(mei,list.own,400);
});

test('Version checks serialize competing edits. Only bounded profile fields and normalized avatars persist',async()=>{
  const {call,save,read}=world();
  await call(jason);
  const pair=await Promise.all(['One','Two'].map(display=>save(jason,'jason',0,{display},0)));
  assert.equal(pair.filter(x=>x.version===1).length,1);
  assert.equal(pair.filter(x=>x.error).length,1);
  await save(jason,'jason',0,{display:'Late'},409);
  const family=[{relation:'Married to',person:'mei',since:''},{relation:'Married to',person:'ramya',since:''}];
  const portrait={...look,hair:28,facial:15,highCrown:true,silverTemples:true,looseLocks:true};
  const fields={family,portrait,'education.31.4':'Last entry'};
  const ok=await save(jason,'jason',1,{...fields,display:null});
  assert.deepEqual(ok.fields,fields);
  for(const changes of [null,[],{},{admin:true},{account:null},{phone:'secret'},{display:'   '},
      {display:'X'.repeat(81)},{about:'x'.repeat(4001)},{'jobs.32.0':'x'},{'jobs.0.5':'x'},
      {portrait:{...look,url:'https://example.com'}},{portrait:{...look,hair:35}},{portrait:'url'},
      {family:[{...family[0],admin:true}]},{family:[{...family[0],person:''}]},{family:Array(33).fill(family[0])},
      JSON.parse('{"__proto__":true}')]){
    await save(jason,'jason',2,changes,400);
  }
  assert.deepEqual(await read(jason,'jason'),ok);
});

test('Large saves are atomic, ordered, bound to one installation and checked again on completion',async()=>{
  const {call,read,save,invite,restart}=world();
  await invite(jason,mei,'mei');
  const changes={about:'家'.repeat(3000),activity:'🙂'.repeat(1500)};
  const raw=JSON.stringify(changes);
  const chunks=raw.match(/.{1,1000}/gu);
  const part=(index,fields={},status,key=jason)=>call(key,{face:'jason',version:0,action:'save',
    batch:'a'.repeat(24),part:index,total:chunks.length,chunk:chunks[index],...fields},status);
  assert.deepEqual(await part(0),{pending:true});
  await part(1,{face:'mei'},409);
  await part(1,{},409,mei);
  await part(2,{},409);
  assert.deepEqual((await read(jason,'jason')).fields,{});
  restart();
  await part(1,{},409);
  for(let i=0;i<chunks.length;i++){
    const result=await part(i);
    if(i===chunks.length-1)assert.deepEqual(result.fields,changes);
    else assert.deepEqual(result,{pending:true});
  }
  await part(0,{},409);
  await part(0,{version:1});
  await save(jason,'jason',1,{home:'Anywhere'});
  await part(1,{version:1},409);
  await part(0,{version:2,total:1,chunk:'broken'},400);
  await part(0,{version:2,total:33},400);
  for(let i=0;i<10;i++)
    await part(i,{version:2,total:10,chunk:'x'.repeat(4000)},i===9?413:200);
  for(let i=0;i<4;i++)await save(jason,'jason',2+i,{['jobs.'+i+'.1']:'x'.repeat(4000)});
  await save(jason,'jason',6,{'jobs.4.1':'x'.repeat(4000)},413);
  assert.equal((await read(jason,'jason')).version,6);
});
