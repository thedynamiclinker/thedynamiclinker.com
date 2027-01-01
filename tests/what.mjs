import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';

async function fixture(t){
  const db=new DatabaseSync(':memory:'),store=new Map(),mailStore=new Map(),tasks=[],wakes=[];
  t.after(()=>db.close());
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    wakes.push({url,init});
    return new Response(null,{status:url.endsWith('/gone')?410:201});
  });
  const roles=['jason','mei','ramya','luna'],keys=roles.map((r,i)=>String(i).repeat(64));
  const hash=k=>createHash('sha256').update(k).digest('hex');
  const players=Object.fromEntries(roles.slice(1).map((r,i)=>[r,{account:String(i+1).repeat(32),device:hash(keys[i+1])}]));
  const id='8'.repeat(32),identities={mei:{account:players.mei.account,name:'Mei',phone:'+12025550120',requests:[]}};
  store.set('family',{id,players,identities,seats:{},pending:{},letters:[],seq:0,last:{}});
  const objects=new Map();
  const context=map=>({storage:{get:k=>structuredClone(map.get(k)),put:(k,v)=>map.set(k,structuredClone(v)),delete:k=>map.delete(k),list:()=>new Map(),
    transactionSync:f=>{db.exec('BEGIN');try{const v=f();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}},
    sql:{exec:(s,...a)=>{if(s.includes('CREATE TABLE'))return db.exec(s);const rows=db.prepare(s).all(...a);return {toArray:()=>rows};}}},
    waitUntil:p=>tasks.push(p)});
  const env={ANCESTRAL_OWNER_SHA256:hash(keys[0]),ANCESTRAL_PORCH:{getByName:n=>({fetch:(u,q)=>objects.get(n).fetch(new Request(u,q))})}};
  const drain=()=>Promise.all(tasks.splice(0));
  const restart=async()=>{
    await drain();
    for(const [name,map] of [['family:v1',store],['mail:v1',mailStore]]){
      const ctx=context(map);
      let init;
      ctx.blockConcurrencyWhile=f=>init=f();
      objects.set(name,new AncestralPorch(ctx,env));
      await init;
    }
  };
  await restart();
  const api=async(i,op,params={},expected=200)=>{
    const as=roles[i],key=keys[i],body=JSON.stringify({family:true,key,id,op:'what-'+op,session:key.slice(0,24),accountId:players[as]?.account||'jason',as,...params});
    const response=await porch(new Request('https://test/',{method:'POST',headers:{'Content-Type':'application/json'},body}),env);
    const value=await response.json();assert.equal(response.status,expected,JSON.stringify(value));return value;
  };
  return {db,api,id,keys,players,restart,drain,wakes};
}

test('What? uses authenticated accounts, durable conversations and per-recipient acknowledgements',async t=>{
  const {db,api,players,restart}=await fixture(t);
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
  assert.deepEqual((await api(1,'list')).unreadIds,ids);
  await restart();
  assert.equal(await status(),2);
  await api(1,'ack',{ids,read:true});
  await api(1,'ack',{ids});
  assert.equal(await status(),3);
  assert.equal((await api(1,'list')).threads[0].unread,0);
  assert.deepEqual((await api(1,'list')).unreadIds,[]);
  const reply=await api(1,'send',{peer:self,nonce:'2'.repeat(24),body:'Hi',quote:sent.id});
  assert.equal((await api(0,'thread',{room})).messages.at(-1).excerpt,msg.body);
  await api(0,'settings',{receipts:false});
  await api(0,'ack',{ids:[reply.id],read:true});
  assert.equal((await api(1,'thread',{room})).messages.at(-1).status,2);
  const group=await api(0,'send',{participants:[mei,ramya],title:'A group',body:'meet here',nonce:'4'.repeat(24)});
  assert.deepEqual((await api(1,'thread',{room})).unreadIds,[group.id]);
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
  assert.deepEqual((await api(1,'list')).unreadIds,[]);
  assert.deepEqual((await api(2,'list')).unreadIds,[group.id]);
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
  assert.deepEqual((await api(1,'list')).unreadIds,[pic.id]);
  const clip=await api(0,'send',{...upload,media:jpeg});
  await restart();
  assert.deepEqual(await api(0,'send',{...upload,media:jpeg}),clip);
  assert.deepEqual((await api(1,'list')).unreadIds,[pic.id,clip.id]);
  assert.deepEqual((await api(0,'list')).unreadIds,[]);
  assert.deepEqual((await api(2,'list')).unreadIds,[]);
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
  // A reply can become the latest message without reading the earlier ones.
  await api(1,'send',{room,body:'ok',nonce:'a'.repeat(24)});
  assert.deepEqual((await api(1,'list')).unreadIds,[pic.id,clip.id,site.id]);
  // Seed a backlog above both the 28-message delivery page and the alert limit.
  const insert=db.prepare('INSERT INTO what_messages(room,sender,nonce,body,at) VALUES(?,?,?,?,?)');
  const receive=db.prepare('INSERT INTO what_receipts(message,account) VALUES(?,?)');
  const backlog=Array.from({length:513},(_,i)=>{
    const id=insert.run(room,self,String(i).padStart(24,'0'),'hello',1).lastInsertRowid;
    receive.run(id,mei);
    return id;
  });
  db.prepare('UPDATE what_rooms SET latest=? WHERE id=?').run(backlog.at(-1),room);
  const inbox=await api(1,'list');
  assert.equal(inbox.pending.length,28);
  assert.deepEqual(inbox.unreadIds,backlog.slice(-512));
  players.mei.account='c'.repeat(32);
  await api(1,'thread',{room},403);
  assert.equal((await api(1,'list')).threads.length,0);
  assert.deepEqual((await api(1,'list')).unreadIds,[]);
  await api(0,'send',{room,nonce:'f'.repeat(24),body:'no'},409);
});

test('What? wakes each subscribed recipient once per message and scopes each alert key to its installation',async t=>{
  const {api,keys,players,restart,drain,wakes}=await fixture(t);
  const [mei,ramya]=(await api(0,'list')).people.map(p=>p.id);
  const endpoint='https://web.push.apple.com/fixtures/first',other='https://fcm.googleapis.com/fixtures/second';
  const key=(await api(1,'bell-key')).public;
  assert.equal(key,(await api(2,'bell-key')).public);
  const enable=(i,url)=>api(i,'bell',{endpoint:url,public:key});
  const alert=(token,code=200)=>api(1,'alert',{key:token,as:undefined,accountId:undefined,session:undefined},code);
  await api(1,'bell',{endpoint:'https://example.org/no',public:key},400);
  await api(1,'bell',{endpoint,public:'wrong'},409);
  const first=await enable(1,endpoint),second=await enable(2,other);
  assert.match(first.alertKey,/^[a-f0-9]{64}$/);
  assert.equal(first.latest,0);
  await api(1,'list',{key:first.alertKey},403);
  await api(1,'bell',{key:first.alertKey,endpoint:null},403);
  await api(1,'alert',{id:'0'.repeat(32),key:first.alertKey},403);
  await alert(keys[1],403);
  const video={peer:mei,nonce:'b'.repeat(24),body:'Video',parts:1};
  await api(0,'send',{...video,media:'data:video/mp4;base64,AAAA',part:0});
  await drain();assert.equal(wakes.length,0);
  const clip=await api(0,'send',video);
  await api(0,'send',video);
  await drain();
  assert.equal(wakes.length,1);
  assert.equal(wakes[0].url,endpoint);
  assert.equal(wakes[0].init.body.byteLength,0);
  assert.match(wakes[0].init.headers.Authorization,/^vapid /);
  const secondMessage=await api(0,'send',{peer:mei,nonce:'c'.repeat(24),body:'Hello'});
  const group=await api(0,'send',{participants:[mei,ramya],title:'Family',nonce:'d'.repeat(24),body:'Welcome'});
  await restart();
  assert.deepEqual(wakes.map(w=>w.url).sort(),[endpoint,endpoint,endpoint,other].sort());
  const ids=[clip.id,secondMessage.id,group.id];
  assert.deepEqual(await alert(first.alertKey),{unreadIds:ids});
  assert.deepEqual(await alert(second.alertKey),{unreadIds:[group.id]});
  const light=await api(1,'list',{alertsOnly:true});
  assert.deepEqual(light.unreadIds,ids);
  assert.deepEqual(light.pending.map(m=>m.id),ids);
  assert.deepEqual(light.threads,[]);
  await api(1,'ack',{ids:[clip.id],read:true});
  assert.deepEqual(await alert(first.alertKey),{unreadIds:ids.slice(1)});
  const renewed=await enable(1,endpoint);
  assert.equal(renewed.latest,group.id);
  await alert(first.alertKey,403);
  const moved=await enable(2,endpoint);
  await alert(renewed.alertKey,403);
  await alert(second.alertKey,403);
  assert.deepEqual(await alert(moved.alertKey),{unreadIds:[group.id]});
  await api(2,'bell',{endpoint:null});
  await alert(moved.alertKey,403);
  const gone=await enable(2,other+'/gone');
  await api(0,'send',{room:group.room,nonce:'e'.repeat(24),body:'Next'});
  await drain();await alert(gone.alertKey,403);
  const replaced=await enable(1,endpoint);
  players.mei.account='a'.repeat(32);
  await alert(replaced.alertKey,403);
  const signedOut=await enable(2,other);
  await api(2,'logout',{op:'identity-logout'});
  await alert(signedOut.alertKey,403);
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
