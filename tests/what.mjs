import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';

test('What? uses authenticated accounts, durable conversations and per-recipient acknowledgements',async()=>{
  const db=new DatabaseSync(':memory:'),store=new Map();
  const roles=['jason','mei','ramya','luna'],keys=roles.map((r,i)=>String(i).repeat(64));
  const hash=k=>createHash('sha256').update(k).digest('hex');
  const players=Object.fromEntries(roles.slice(1).map((r,i)=>[r,{account:String(i+1).repeat(32),device:hash(keys[i+1])}]));
  const id='8'.repeat(32),identities={mei:{account:players.mei.account,name:'Mei',phone:'+12025550120'}};
  store.set('family',{id,players,identities,seats:{},pending:{},letters:[],seq:0,last:{}});
  let obj,init;
  const ctx={storage:{get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v)),list:()=>new Map(),
    transactionSync:f=>{db.exec('BEGIN');try{const v=f();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}},
    sql:{exec:(s,...a)=>{if(s.includes('CREATE TABLE'))return db.exec(s);const rows=db.prepare(s).all(...a);return {toArray:()=>rows};}}},
    blockConcurrencyWhile:f=>init=f()};
  const env={ANCESTRAL_OWNER_SHA256:hash(keys[0]),ANCESTRAL_PORCH:{getByName:n=>{assert.equal(n,'family:v1');return {fetch:(u,q)=>obj.fetch(new Request(u,q))};}}};
  const restart=async()=>{obj=new AncestralPorch(ctx,env);await init;};
  await restart();
  const api=async(i,op,params={},expected=200)=>{
    const as=roles[i],key=keys[i],body=JSON.stringify({family:true,key,id,op:'what-'+op,session:key.slice(0,24),accountId:players[as]?.account||'jason',as,...params});
    const response=await porch(new Request('https://test/',{method:'POST',headers:{'Content-Type':'application/json'},body}),env);
    const value=await response.json();assert.equal(response.status,expected,JSON.stringify(value));return value;
  };
  const {people,self}=await api(0,'list');
  assert.equal(people.length,3);
  const [mei,ramya]=people.map(p=>p.id);
  assert.deepEqual((await api(0,'lookup',{contact:'202 555 0120'})).matches,[mei]);
  assert.ok(!JSON.stringify(people).includes('5550120'));
  await api(0,'list',{as:'ramya'},403);
  await api(0,'list',{key:'a'.repeat(64)},403);
  await api(1,'list',{accountId:'jason'},403);
  const msg={peer:mei,body:'hello 🐶',nonce:'1'.repeat(24)};
  const sent=await api(0,'send',msg),{room}=sent;
  assert.deepEqual(await api(0,'send',msg),sent);
  await api(0,'send',{...msg,body:'different'},409);
  await api(2,'thread',{room},403);
  await api(2,'send',{room,body:'no',nonce:'3'.repeat(24)},403);
  const status=async(r=room)=>(await api(0,'thread',{room:r})).messages.at(-1).status;
  const ids=[sent.id];
  assert.equal((await api(1,'list')).pending[0].body,msg.body);
  await api(0,'ack',{ids,read:true});await api(2,'ack',{ids,read:true});
  assert.equal(await status(),1);
  await api(1,'ack',{ids});
  assert.equal(await status(),2);
  assert.equal((await api(1,'list')).threads[0].unread,1);
  await restart();
  assert.equal(await status(),2);
  await api(1,'ack',{ids,read:true});
  await api(1,'ack',{ids});
  assert.equal(await status(),3);
  assert.equal((await api(1,'list')).threads[0].unread,0);
  const reply=await api(1,'send',{peer:self,nonce:'2'.repeat(24),body:'Hi',quote:sent.id});
  assert.equal((await api(0,'thread',{room})).messages.at(-1).excerpt,msg.body);
  await api(0,'settings',{receipts:false});
  await api(0,'ack',{ids:[reply.id],read:true});
  assert.equal((await api(1,'thread',{room})).messages.at(-1).status,2);
  const group=await api(0,'send',{participants:[mei,ramya],title:'A group',body:'meet here',nonce:'4'.repeat(24)});
  await api(3,'thread',{room:group.room},403);
  const groupPhoto=(who,picture,code)=>api(who,'picture',{room:group.room,picture},code);
  const jpeg='data:image/jpeg;base64,/9j/'+('YWFh'.repeat(1000));
  await api(0,'picture',{room,picture:jpeg},403);
  await groupPhoto(3,jpeg,403);
  await groupPhoto(1,'data:text/html;base64,YWJj',400);
  await groupPhoto(1,jpeg+'YWFh'.repeat(80),400);
  const {version}=await groupPhoto(1,jpeg);
  assert.ok(version);
  await restart();
  const list=await api(2,'list');
  assert.equal(list.threads.find(t=>t.id===group.room).picture,version);
  assert.ok(!JSON.stringify(list).includes(jpeg));
  assert.equal((await api(0,'thread',{room:group.room})).picture,version);
  assert.deepEqual(await groupPhoto(2),{version,content:jpeg});
  await groupPhoto(3,undefined,403);
  await groupPhoto(3,null,403);
  const replacement=await groupPhoto(0,jpeg+'YWFh');
  assert.notEqual(replacement.version,version);
  assert.equal((await groupPhoto(1)).content,jpeg+'YWFh');
  await groupPhoto(2,null);
  assert.equal((await groupPhoto(0)).content,null);
  assert.equal((await api(1,'thread',{room:group.room})).messages.length,1);
  const groupAck=(i,read)=>api(i,'ack',{ids:[group.id],read});
  await groupAck(1,true);assert.equal(await status(group.room),1);
  await groupAck(2,false);assert.equal(await status(group.room),2);
  await groupAck(2,true);assert.equal(await status(group.room),3);
  await api(0,'send',{room:group.room,nonce:'5'.repeat(24),body:'abc',quote:sent.id},400);
  const media='data:image/jpeg;base64,/9j/'+('YWFh'.repeat(2000));
  const pic=await api(0,'send',{room,nonce:'6'.repeat(24),body:'Photo',media});
  assert.equal((await api(1,'thread',{room})).messages.at(-1).media,'photo');
  assert.equal((await api(1,'media',{room,message:pic.id})).content,media);
  await api(2,'media',{room,message:pic.id},403);
  await api(2,'media',{room:group.room,message:pic.id},404);
  await api(0,'send',{room,nonce:'7'.repeat(24),body:'x',media:'data:text/html;base64,YWJj'},400);
  await api(0,'list',{media},413);
  const upload={room,nonce:'8'.repeat(24),body:'Video',parts:2};
  const head='data:video/mp4;base64,AAAA'.padEnd(150000,'A'),tail='AA==';
  await api(0,'send',{...upload,part:0,media:'data:text/html;base64,AAAA'},400);
  await api(0,'send',{...upload,part:0,media:head});
  await api(0,'send',{...upload,part:0,media:head});
  await api(0,'send',{...upload,media:jpeg},400);
  assert.equal((await api(1,'thread',{room})).messages.at(-1).id,pic.id);
  await api(0,'send',{...upload,part:1,media:tail});
  await api(0,'send',{...upload,part:1,media:'BB=='},409);
  const clip=await api(0,'send',{...upload,media:jpeg});
  await restart();
  assert.deepEqual(await api(0,'send',{...upload,media:jpeg}),clip);
  assert.equal((await api(1,'thread',{room})).messages.at(-1).media,'video');
  const video={room,message:clip.id};
  assert.deepEqual(await api(1,'media',{...video,preview:true}),{content:jpeg});
  assert.equal((await api(1,'media',video)).content,head);
  assert.deepEqual(await api(1,'media',{...video,part:1}),{content:tail,part:1,parts:2});
  await api(2,'media',video,403);
  await api(2,'media',{...video,room:group.room},404);
  await api(1,'preview',{...video,url:'https://example.org'});
  await api(2,'preview',video,403);
  await api(2,'preview',{...video,room:group.room},404);
  const site=await api(0,'send',{room,nonce:'9'.repeat(24),body:'Read https://example.org/story#about.'});
  const urls=[],original=globalThis.fetch;
  try{
    globalThis.fetch=async(url,opts)=>{
      urls.push(url);assert.equal(opts.redirect,'manual');
      assert.equal(opts.headers.Cookie,undefined);
      if(url==='https://example.org/story')return new Response(null,{status:302,headers:{location:'/news/story'}});
      if(url.endsWith('.jpg'))return new Response(Uint8Array.of(255,216,255,0,0,0),{headers:{'Content-Type':'image/jpeg'}});
      return new Response(`<head><title>Fallback</title>
        <meta content="Cats &amp; dogs" property="og:title">
        <meta property='og:site_name' content='News'>
        <meta content='https://127.0.0.1/private' property='og:image:secure_url'>
        <meta property='og:image' content='cover.jpg'></head>`,{headers:{'Content-Type':'text/html; charset=utf-8'}});
    };
    for(const account of [0,1]){
      const card=await api(account,'preview',{room,message:site.id,url:'https://other.com'});
      assert.deepEqual(card,{site:'News',title:'Cats & dogs',image:'data:image/jpeg;base64,/9j/AAAA'});
    }
    assert.deepEqual(urls,['https://example.org/story','https://example.org/news/story','https://example.org/news/cover.jpg']);
  }finally{globalThis.fetch=original;}
  players.mei.account='c'.repeat(32);
  await api(1,'thread',{room},403);
  assert.equal((await api(1,'list')).threads.length,0);
  await api(0,'send',{room,nonce:'f'.repeat(24),body:'no'},409);
  db.close();
});

test('What? preview limits URLs, redirects and remote bytes',async()=>{
  const {previewFor}=await import('../ancestral/what-preview.mjs');
  const original=globalThis.fetch,requests=[];
  try{
    globalThis.fetch=async(url)=>{
      requests.push(url);
      if(url.endsWith('redirect'))return new Response(null,{status:302,headers:{location:'https://[::1]/'}});
      if(url.endsWith('large'))return new Response(new Uint8Array(200000),{headers:{'Content-Type':'image/webp'}});
      return new Response('<title>Safe title</title><meta name="twitter:image" content="/large">',{headers:{'Content-Type':'text/html'}});
    };
    for(const link of ['https://127.0.0.1/a','https://0x7f000001/','https://me:pass@example.org','https://example.org:8080/',
        'https://localhost','https://[::1]/','https://machine.local','https://example.internal','file:///etc/hosts','https://example.org/redirect']){
      assert.deepEqual(await previewFor({},'caller',link),{});
    }
    assert.deepEqual(requests,['https://example.org/redirect']);
    assert.deepEqual(await previewFor({},'caller','www.example.org/'),{title:'Safe title',site:''});
  }finally{globalThis.fetch=original;}
});
