import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {AncestralPorch,porch} from '../ancestral/porch.mjs';
import {whatFiles} from '../ancestral/what-files.mjs';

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
  return {db,api,id,keys,players,restart,drain,wakes,env};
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

test('What? reactions belong to one chat member, survive restarts and never send a message or alert',async t=>{
  const {api,restart,drain,wakes,players}=await fixture(t);
  const {self,people}=await api(0,'list'),[mei,ramya]=people.map(p=>p.id);
  const direct=await api(0,'send',{peer:mei,body:'Hello',nonce:'1'.repeat(24)});
  const group=await api(0,'send',{participants:[mei,ramya],title:'Group',body:'Photo',
    media:'data:image/jpeg;base64,/9j/YWFh',nonce:'2'.repeat(24)});
  const target={room:group.room,message:group.id};
  const key=await api(1,'bell-key');
  await api(1,'bell',{public:key.public,endpoint:'https://web.push.apple.com/fixtures/reactions'});
  const inbox=await api(1,'list');
  const react=async(i,emoji)=>(await api(i,'react',{...target,emoji})).reactions;
  const thread=()=>api(2,'thread',{room:group.room});
  assert.deepEqual((await thread()).messages[0].reactions,[]);
  for(const emoji of ['👍','❤','❤️','👍🏾','👨‍👨‍👧‍👦','🇨🇳','1️⃣']){
    const expected=[{sender:self,emoji}];
    assert.deepEqual(await react(0,emoji),expected);
    assert.deepEqual(await react(0,emoji),expected);
  }
  const {reactions}=await api(1,'react',{...target,sender:self,emoji:'👍'});
  assert.deepEqual(reactions.find(r=>r.sender===mei),{sender:mei,emoji:'👍'});
  assert.equal((await react(2,'👍')).length,3);
  await api(3,'react',{...target,emoji:'👍'},403);
  await api(1,'react',{...target,emoji:'👍',accountId:'jason'},403);
  await api(1,'react',{...target,emoji:'👍',message:direct.id},404);
  await api(1,'react',{...target,emoji:'👍',message:-1},400);
  for(const emoji of [null,7,'a','2','😃😃','👨‍','👍\n','x'.repeat(33),'🏽']){
    await api(1,'react',{...target,emoji},400);
  }
  await restart();
  assert.equal((await thread()).messages[0].reactions.length,3);
  assert.equal((await react(1,'')).length,2);
  assert.equal((await react(1,'')).length,2);
  assert.deepEqual(await react(0,''),[{sender:ramya,emoji:'👍'}]);
  assert.deepEqual((await thread()).messages[0].reactions,[{sender:ramya,emoji:'👍'}]);
  await drain();
  assert.equal(wakes.length,0);
  assert.deepEqual(await api(1,'list'),inbox);
  assert.deepEqual((await api(1,'thread',{room:direct.room})).messages[0].reactions,[]);
  players.mei.account='c'.repeat(32);
  await api(1,'react',{...target,emoji:'❤️'},403);
});

test('What? watches older reactions without revealing messages from other conversations',async t=>{
  const {api,db}=await fixture(t);
  const {self,people}=await api(0,'list'),[mei,ramya]=people.map(p=>p.id);
  const hidden=await api(0,'send',{peer:ramya,body:'Private',nonce:'1'.repeat(24)});
  await api(2,'react',{room:hidden.room,message:hidden.id,emoji:'👍'});
  const {room,id}=await api(0,'send',{peer:mei,body:'Hello',nonce:'2'.repeat(24)});
  const add=db.prepare('INSERT INTO what_messages(room,sender,nonce,body,at) VALUES(?,?,?,?,?)');
  for(let i=0;i<28;i++)add.run(room,self,String(i).padStart(24,'0'),'text',1);
  const poll=()=>api(1,'thread',{room,watch:[id,id,hidden.id]});
  const reactions=[{sender:mei,emoji:'🎉'}];
  await api(1,'react',{room,message:id,emoji:'🎉'});
  const latest=await poll();
  assert.equal(latest.messages.length,28);
  assert.ok(latest.more);
  assert.deepEqual(latest.watched,[{id,reactions}]);
  const old=await api(0,'thread',{room,before:latest.messages[0].id});
  assert.deepEqual(old.messages[0].reactions,reactions);
  await api(1,'react',{room,message:id,emoji:''});
  assert.deepEqual((await poll()).watched,[{id,reactions:[]}]);
  for(const watch of [String(id),[0],[1.5],Array(29).fill(id)])
    await api(1,'thread',{room,watch},400);
});

test('What? paginates heavily reacted groups within the native reply limit',async t=>{
  const {api,db}=await fixture(t);
  const {self,people}=await api(0,'list'),[mei,ramya]=people.map(p=>p.id);
  const {room}=await api(0,'send',{participants:[mei,ramya],title:'Group',body:'Hello',nonce:'1'.repeat(24)});
  const join=db.prepare('INSERT INTO what_members VALUES (?,?)');
  for(let i=0;i<25;i++)join.run(room,String(i).padStart(32,'0'));
  const add=db.prepare('INSERT INTO what_messages(room,sender,nonce,body,at) VALUES(?,?,?,?,?)');
  const ids=Array.from({length:56},(_,i)=>add.run(room,self,String(i).padStart(24,'0'),'好'.repeat(1599),1).lastInsertRowid);
  db.prepare(`INSERT INTO what_reactions SELECT m.id,u.account,? FROM what_messages m
    JOIN what_members u ON u.room=m.room WHERE m.room=?`).run('👩🏾‍❤️‍💋‍👨🏻',room);
  const watch=ids.slice(1,29);
  const result=await api(1,'thread',{room,watch});
  assert.ok(Buffer.byteLength(JSON.stringify(result))<=262144);
  assert.ok(result.more);
  assert.equal(result.messages.at(-1).id,ids.at(-1));
  assert.deepEqual(result.watched.map(x=>x.id),watch);
  const before=result.messages[0].id;
  assert.equal((await api(1,'thread',{room,before})).messages.at(-1).id,before-1);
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

// Stream through the actual worker-to-family boundary with fake bucket storage.
// Tests must never upload a user's files or contact a push provider.
function fakeBucket(){
  const staging=new Map(),stored=new Map();
  return {
    async createMultipartUpload(key){
      const uploadId=crypto.randomUUID();
      staging.set(key,{uploadId,parts:new Map()});
      return {uploadId};
    },
    resumeMultipartUpload(key,id){
      const row=staging.get(key);
      assert.equal(id,row?.uploadId);
      return {
        async uploadPart(partNumber,body){
          assert.ok(body instanceof ReadableStream);
          row.parts.set(partNumber,new Uint8Array(await new Response(body).arrayBuffer()));
          return {partNumber,etag:'tag'+partNumber};
        },
        async complete(parts){
          const data=new Blob(parts.map(({partNumber,etag},i)=>{
            assert.equal(partNumber,i+1);
            assert.equal(etag,'tag'+partNumber);
            return row.parts.get(partNumber);
          }));
          stored.set(key,data);staging.delete(key);
          return {size:data.size};
        },
        async abort(){staging.delete(key);}
      };
    },
    async delete(key){stored.delete(key);},
    async head(key){return stored.get(key)||null;},
    async get(key,{range}){
      const data=stored.get(key);
      if(!data)return null;
      return {size:data.size,body:(range?data.slice(range.offset,range.offset+range.length):data).stream()};
    }
  };
}

test('What? streams admin files privately, posts once, supports ranges and keeps ordinary limits',async t=>{
  const {db,api,env,players,restart,drain,wakes}=await fixture(t);
  assert.equal((await api(0,'list')).maxAttachmentBytes,undefined);
  env.WHAT_MEDIA=fakeBucket();
  const {people,maxAttachmentBytes}=await api(0,'list');
  assert.equal(maxAttachmentBytes,5*1024**3);
  const [mei,ramya]=people.map(p=>p.id);
  assert.equal((await api(1,'list')).maxAttachmentBytes,undefined);
  const first={peer:mei,nonce:'1'.repeat(24)},size=8*1024**2+4;
  const spec={...first,name:'第一部.mp4',type:'video/mp4',size};
  const route=(path,method='GET',headers={},body)=>whatFiles(new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/what-files/'+path,
    {method,headers,body}),env);
  const put=(token,n,body)=>route(token+'/'+n,'PUT',{'content-length':String(body.byteLength),'content-type':'application/octet-stream'},body);
  const tail=Uint8Array.of(1,2,3,4);
  await api(1,'upload',{...spec,peer:ramya},403);
  await api(0,'upload',{...spec,size:maxAttachmentBytes+1},413);
  await api(0,'upload',{...spec,name:'../bad'},400);
  const huge=await api(0,'upload',{...spec,size:maxAttachmentBytes});
  assert.equal(huge.parts,640);
  await api(0,'cancel',{upload:huge.token});
  assert.equal((await put(huge.token,0,tail)).status,403);
  const start=await api(0,'upload',spec),{token,partSize,parts}=start;
  assert.match(token,/^[0-9a-f]{64}$/);
  assert.equal(parts,2);assert.equal(partSize,8*1024**2);
  assert.deepEqual(await api(0,'upload',spec),start);
  await api(0,'upload',{...spec,name:'other.mp4'},409);
  const send={...first,upload:token};
  await api(0,'send',{...send,peer:ramya},403);
  await api(0,'send',send,409);
  await api(0,'files',{token,part:0},404);
  assert.equal((await route(token)).status,403);
  const preflight=await route(token+'/0','OPTIONS');
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),'*');
  assert.equal((await put(token,2,tail)).status,400);
  assert.equal((await put(token,0,tail)).status,400);
  assert.equal((await put(token,1,tail)).status,200);
  assert.equal((await put(token,1,tail)).status,200);
  const key=(await api(1,'bell-key')).public;
  await api(1,'bell',{public:key,endpoint:'https://web.push.apple.com/fixtures/test'});
  await restart();
  assert.equal((await put(token,0,new Uint8Array(partSize))).status,200);
  assert.equal(wakes.length,0);
  const message=await api(0,'send',send);
  assert.deepEqual(await api(0,'send',send),message);
  await drain();assert.equal(wakes.length,1);
  assert.equal((await put(token,1,tail)).status,403);
  const {room}=message,attachment={room,message:message.id};
  const thread=await api(1,'thread',{room});
  assert.deepEqual(thread.unreadIds,[message.id]);
  assert.ok(!JSON.stringify(thread).includes(token));
  assert.equal(thread.messages[0].media,'movie');
  assert.equal(thread.messages[0].fileName,spec.name);
  assert.equal(thread.messages[0].fileSize,size);
  assert.equal(thread.messages[0].fileType,'video/mp4');
  await api(2,'download',attachment,403);
  const read=await api(1,'download',attachment);
  assert.equal(read.size,size);
  assert.match(read.token,/^[0-9a-f]{64}$/);
  const head=await route(read.token,'HEAD');
  assert.equal(head.status,200);
  assert.equal(head.headers.get('content-length'),String(size));
  assert.equal(head.headers.get('content-type'),'video/mp4');
  assert.match(head.headers.get('content-disposition'),/^inline/);
  const suffix=await route(read.token,'GET',{Range:'bytes=-4'});
  assert.equal(suffix.status,206);
  assert.equal(suffix.headers.get('content-range'),'bytes '+partSize+'-'+(size-1)+'/'+size);
  assert.deepEqual(new Uint8Array(await suffix.arrayBuffer()),tail);
  assert.equal((await route(read.token,'GET',{Range:'bytes='+size+'-'})).status,416);
  assert.equal((await route(read.token,'GET',{Range:'bytes=0-0'})).headers.get('content-length'),'1');
  assert.equal((await route(read.token,'GET',{Range:'bytes=1-0'})).status,416);
  assert.equal((await put(read.token,1,tail)).status,403);
  const second={room,nonce:'2'.repeat(24)},html=await api(0,'upload',{...second,name:'document.html',type:'text/html',size:4});
  assert.equal((await put(html.token,0,tail)).status,200);
  const doc=await api(0,'send',{...second,upload:html.token});
  const file=await route((await api(1,'download',{room,message:doc.id})).token);
  assert.equal(file.headers.get('content-type'),'application/octet-stream');
  assert.match(file.headers.get('content-disposition'),/^attachment/);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()),tail);
  assert.equal((await api(1,'thread',{room})).messages.at(-1).media,'file');
  const stale=await api(0,'upload',{...spec,nonce:'3'.repeat(24)});
  db.exec('UPDATE what_uploads SET expires=0');
  assert.equal((await put(stale.token,1,tail)).status,403);
  const owner=await api(0,'download',attachment);
  players.mei.account='c'.repeat(32);
  assert.equal((await route(read.token)).status,403);
  assert.equal((await route(owner.token,'HEAD')).status,200);
  db.exec('UPDATE what_downloads SET expires=0');
  assert.equal((await route(owner.token)).status,403);
});

test('What? search and notification lookup stay inside the mailbox, with no read side effects',async t=>{
  const {api}=await fixture(t);
  const [mei,ramya]=(await api(0,'list')).people.map(p=>p.id);
  const old=await api(0,'send',{peer:mei,nonce:'a'.repeat(24),body:'Meet by the DAM. 你好'});
  const hidden=await api(0,'send',{peer:ramya,nonce:'b'.repeat(24),body:'Meet by the dam.'});
  for(let i=0;i<30;i++)await api(0,'send',{peer:mei,nonce:String(i).padStart(24,'0'),body:'Meet here'});
  const search=params=>api(1,'list',params);
  assert.deepEqual((await search({locate:hidden.id})).matches,[]);
  assert.equal((await search({locate:old.id})).matches[0].room,old.room);
  assert.deepEqual((await search({search:'dam'})).matches.map(m=>m.id),[old.id]);
  assert.equal((await search({search:'你好'})).matches.length,1);
  assert.equal((await search({search:'Jason'})).matches.length,1);
  assert.equal((await search({search:'%'})).matches.length,0);
  const first=await search({search:'meet'});
  assert.ok(first.more);
  const last=await search({search:'meet',before:first.matches.at(-1).id});
  assert.equal(last.more,false);assert.equal(last.matches.at(-1).id,old.id);
  assert.equal((await api(1,'list')).threads[0].unread,31);
  assert.equal((await api(0,'thread',{room:old.room})).messages.at(-1).status,1);
  await api(1,'list',{locate:0},400);
});

test('What? mute silences only this recipient and room, across devices and expiration',async t=>{
  const {api,db,drain,wakes,restart}=await fixture(t);
  const [mei,ramya]=(await api(0,'list')).people.map(p=>p.id);
  const {room}=await api(0,'send',{participants:[mei,ramya],title:'First',body:'hello',nonce:'1'.repeat(24)});
  const key=(await api(1,'bell-key')).public;
  const {alertKey}=await api(1,'bell',{endpoint:'https://web.push.apple.com/test/one',public:key});
  const web=()=>api(1,'alert',{key:alertKey,as:undefined,accountId:undefined,session:undefined});
  await api(3,'settings',{room,mute:1},403);
  await api(1,'settings',{room,mute:7},400);
  for(const mute of [1,24,168,-1]){
    const {mutedUntil}=await api(1,'settings',{room,mute});
    assert.ok(mutedUntil>Date.now());
    assert.equal((await api(1,'thread',{room})).mutedUntil,mutedUntil);
  }
  await restart();
  const hidden=await api(0,'send',{room,nonce:'2'.repeat(24),body:'hello'});
  await drain();assert.equal(wakes.length,0);
  assert.deepEqual((await web()).unreadIds,[]);
  assert.ok((await api(1,'list',{alertsOnly:true})).pending.some(p=>p.id===hidden.id));
  assert.deepEqual((await api(1,'list',{alertsOnly:true})).unreadIds,[]);
  assert.ok((await api(2,'list')).unreadIds.includes(hidden.id));
  const other=await api(0,'send',{peer:mei,nonce:'3'.repeat(24),body:'hello'});
  db.exec('UPDATE what_mutes SET until=0');
  const after=await api(0,'send',{room,nonce:'4'.repeat(24),body:'hello'});
  assert.deepEqual((await web()).unreadIds,[other.id,after.id]);
  assert.equal((await api(1,'list')).threads.find(t=>t.id===room).unread,3);
  assert.equal((await api(1,'settings',{room,mute:0})).mutedUntil,0);
});

test('What? album publishes six photos atomically with one id, including retries',async t=>{
  const {api,restart}=await fixture(t);
  const [peer]=(await api(0,'list')).people.map(p=>p.id);
  const album={peer,nonce:'6'.repeat(24),albumSize:6};
  const image=i=>'data:image/jpeg;base64,/9j/AAAAAAA'+i;
  const final={...album,body:'At the zoo',media:image(0)};
  for(let photo=1;photo<=5;photo++){
    await api(0,'send',final,400);
    const piece={...album,media:image(photo),photo};
    await api(0,'send',piece);await api(0,'send',piece);
    assert.equal((await api(1,'list')).pending.length,0);
  }
  await api(0,'send',{...album,photo:4,media:image(2)},409);
  const result=await api(0,'send',final),{id,room}=result;
  await restart();
  assert.deepEqual(await api(0,'send',final),result);
  assert.deepEqual((await api(1,'list')).unreadIds,[id]);
  assert.equal((await api(1,'thread',{room})).messages[0].albumSize,6);
  for(let photo=0;photo<6;photo++){
    const fields={room,message:id,photo:photo||undefined};
    assert.equal((await api(1,'media',fields)).content,image(photo));
    await api(2,'media',fields,403);
  }
});
