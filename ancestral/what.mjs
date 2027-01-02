// Private chat uses the authenticated account assignment. A character name,
// imported address, device token from a previous assignment or room ID alone
// cannot open a conversation. The family Durable Object serializes requests.
import {previewFor} from './what-preview.mjs';
import {contactAddress, sameAddress, reserved} from './identity.mjs';
import {facesAdmin} from './faces.mjs';
import {fileSchema,maxAttachmentBytes,startFile,cancelFile,downloadFile,stagedFile,completeFile,attachFile,fileAccess} from './what-files.mjs';
const reply=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(error,status=400)=>reply({error},status);
const token=s=>typeof s==='string'&&/^[a-f0-9]{24}$/.test(s);
const clean=(s,n)=>typeof s==='string'&&!!s.trim()&&s.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
const pageSize=28;
// Accept whole emoji sequences (flags, skin tones, joined families) and
// single pictographs with or without the emoji presentation selector.
const singleEmoji=/^(?!\p{Emoji_Modifier})(?:\p{RGI_Emoji}|[\p{Emoji}&&\p{Extended_Pictographic}]\uFE0F?)$/v;
const schema=`
 CREATE TABLE IF NOT EXISTS what_settings (account TEXT PRIMARY KEY, receipts INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS what_mutes (
   account TEXT, room TEXT, until INTEGER NOT NULL, through INTEGER NOT NULL, PRIMARY KEY(account,room)
 );
 CREATE TABLE IF NOT EXISTS what_album (
   sender TEXT, nonce TEXT, room TEXT, photo INTEGER, total INTEGER, content TEXT NOT NULL, at INTEGER, message INTEGER,
   PRIMARY KEY(sender,nonce,photo)
 );
 CREATE INDEX IF NOT EXISTS what_album_item ON what_album(message,photo);
 CREATE INDEX IF NOT EXISTS what_album_temp ON what_album(at) WHERE message IS NULL;
 CREATE TABLE IF NOT EXISTS what_rooms (id TEXT PRIMARY KEY, title TEXT NOT NULL, latest INTEGER);
 CREATE TABLE IF NOT EXISTS what_pictures (room TEXT PRIMARY KEY, version TEXT NOT NULL, content TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS what_members (room TEXT, account TEXT, PRIMARY KEY(room,account));
 CREATE INDEX IF NOT EXISTS what_person ON what_members(account,room);
 CREATE TABLE IF NOT EXISTS what_messages (
   id INTEGER PRIMARY KEY, room TEXT NOT NULL, sender TEXT NOT NULL, nonce TEXT NOT NULL,
   body TEXT NOT NULL, at INTEGER NOT NULL, quote INTEGER, UNIQUE(sender,nonce)
 );
 CREATE INDEX IF NOT EXISTS what_thread ON what_messages(room,id);
 CREATE INDEX IF NOT EXISTS what_throttle ON what_messages(sender,at);
 CREATE TABLE IF NOT EXISTS what_reactions (
   message INTEGER NOT NULL, account TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY(message,account)
 );
 CREATE TABLE IF NOT EXISTS what_media (message INTEGER PRIMARY KEY, kind TEXT NOT NULL, content TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS what_video (
   sender TEXT, nonce TEXT, room TEXT, part INTEGER, parts INTEGER, content TEXT NOT NULL,
   at INTEGER, message INTEGER, PRIMARY KEY(sender,nonce,part)
 );
 CREATE INDEX IF NOT EXISTS what_clip ON what_video(message,part);
 CREATE INDEX IF NOT EXISTS what_staging ON what_video(at) WHERE message IS NULL;
 CREATE TABLE IF NOT EXISTS what_receipts (
   message INTEGER, account TEXT, delivered INTEGER, seen INTEGER, shared INTEGER, PRIMARY KEY(message,account)
 );
 CREATE INDEX IF NOT EXISTS what_pending ON what_receipts(account,delivered,message);
 CREATE INDEX IF NOT EXISTS what_unread ON what_receipts(account,seen,message);
`;
async function mailbox(family,book,role,account){
  const generation=account.startsWith('legacy-')?(book.seats[role]?.mailId||book.id):account;
  return (await family.digest('what:v1:'+book.id+':'+role+':'+generation)).slice(0,32);
}
function database(family){
  const sql=family.db.sql;
  if(!family.whatReady){sql.exec(schema+fileSchema);family.whatReady=true;}
  return sql;
}
export async function transfer(family,data){
  return fileAccess(family,await family.db.get('family'),database(family),mailbox,data);
}
// Delivery is shared across devices. Each phone needs the unread IDs even
// after another device has confirmed delivery. Only recipients have receipts.
function unreadIds(sql,self){
  return sql.exec(`SELECT r.message FROM what_receipts r JOIN what_messages m ON m.id=r.message
    LEFT JOIN what_mutes q ON q.account=r.account AND q.room=m.room
    WHERE r.account=? AND r.seen IS NULL AND r.message>coalesce(q.through,0)
    ORDER BY message DESC LIMIT 512`,self).toArray().map(r=>r.message).reverse();
}
export async function unregisterWhat(family,device,expected){
  const db=family.db,key='what:bell:'+device,sub=await db.get(key);
  if(!sub||expected&&expected!==sub.token)return;
  const index='what:endpoint:'+sub.id;
  if(await db.get(index)===device)await db.delete(index);
  await db.delete('what:read:'+sub.token);
  await db.delete(key);
}
// The service worker holds an alert-only capability, never the player's key.
// Recheck the original installation and assignment on every wake, even if
// the browser is offline when its owner revokes the device.
export async function whatAlert(family,book,data,token){
  const denied=()=>fail('Reconnect What? notifications.',403);
  if(data.id!==book.id)return denied();
  const device=await family.db.get('what:read:'+token);
  if(!device)return denied();
  const sub=await family.db.get('what:bell:'+device);
  if(!sub||sub.token!==token)return denied();
  const card=family.gameCard(book,device);
  if(!card||sub.self!==await mailbox(family,book,card.role,card.account)){
    await unregisterWhat(family,device,token);
    return denied();
  }
  return reply({unreadIds:unreadIds(database(family),sub.self)});
}
async function bell(family,device,self,data,latest){
  const {push,db}=family;
  if(data.endpoint===null){
    await unregisterWhat(family,device);
    return reply({alertKey:null,latest});
  }
  if(!push.pushAddress(data.endpoint))return fail('Check this browser’s notification subscription.');
  if(data.public!==(await (await push.key()).json()).public)
    return fail('The browser notification key changed. Reconnect notifications.',409);
  const alertKey=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
  const token=await family.digest(alertKey),endpoint=new URL(data.endpoint).href,id=await family.digest(endpoint);
  const previous=await db.get('what:endpoint:'+id);
  if(previous&&previous!==device)await unregisterWhat(family,previous);
  await unregisterWhat(family,device);
  await db.put('what:bell:'+device,{endpoint,id,token,self});
  await db.put('what:read:'+token,device);
  await db.put('what:endpoint:'+id,device);
  return reply({alertKey,latest});
}
// Use the same empty Web Push wake as family mail. The browser fetches its
// unread IDs from this service. Never send chat data to the push provider.
function wake(family,book,users,ids,self){
  const targets=users.filter(u=>u.id!==self&&ids.includes(u.id)).flatMap(u=>
    family.gameDevices(book,u.role).filter(c=>c.account===u.account).map(c=>({device:c.device,id:u.id})));
  family.ctx.waitUntil(Promise.allSettled(targets.map(async({device,id})=>{
    const sub=await family.db.get('what:bell:'+device);
    if(!sub||sub.self!==id)return;
    const code=await family.push.wake(sub.endpoint);
    if(code===404||code===410)
      await family.ctx.blockConcurrencyWhile(()=>unregisterWhat(family,device,sub.token));
  })));
}
export async function what(family,book,me,role,account,roles,data){
  const {op,nonce}=data,now=Date.now();
  if(!account||!me||typeof data.accountId!=='string'||data.accountId!==account||data.as!==role)
    return fail('Reopen What? with your current account.',403);
  // Legacy installations and a newly assigned player can share a name.
  // They must never share a mailbox.
  const users=[];
  for(const r of roles){
    const accounts=new Set(family.gameDevices(book,r).map(x=>x.account).filter(Boolean));
    for(const key of accounts){
      const id=await mailbox(family,book,r,key);
      const name=book.identities?.[r]?.name||book.players?.[r]?.profile?.name||r[0].toUpperCase()+r.slice(1);
      users.push({id,role:r,name,account:key});
    }
  }
  const actor=users.find(u=>u.role===role&&u.account===account);
  if(!actor)return fail('Sign in to What? again.',403);
  const self=actor.id,people=users.filter(u=>u.id!==self).map(({id,role,name})=>({id,role,name}));
  const sql=database(family);
  const query=(s,...params)=>sql.exec(s,...params).toArray();
  const one=(...args)=>query(...args)[0];
  const canUpload=()=>facesAdmin(family,book,me,role)&&!!family.env.WHAT_MEDIA;
  if(op==='what-upload'||op==='what-cancel'||op==='what-send'&&data.upload!==undefined){
    if(!canUpload())return fail('Large attachments are unavailable for this account.',403);
    if(op==='what-cancel')return cancelFile(family,me,self,data.upload);
  }
  if(op==='what-bell-key')return family.push.key();
  if(op==='what-bell')return bell(family,me,self,data,
    one('SELECT max(message) AS latest FROM what_receipts WHERE account=?',self).latest||0);
  const receipts=one('SELECT receipts FROM what_settings WHERE account=?',self)?.receipts!==0;
  if(op==='what-settings'&&data.mute===undefined){
    if(typeof data.receipts!=='boolean')return fail('Choose a read receipt setting.');
    sql.exec('INSERT OR REPLACE INTO what_settings VALUES (?,?)',self,+data.receipts);
    return reply({receipts:data.receipts});
  }
  if(op==='what-lookup'){
    // An explicit selection, never an address-book upload. A shared phone
    // may identify several people. The client must let the sender choose.
    const addr=contactAddress(data.contact);
    if(!addr)return fail('Choose a phone number or email.');
    const lookups=(family.whatLookups??=new Map());
    const recent=(lookups.get(self)||[]).filter(t=>t>now-60000);
    if(recent.length>=30)return fail('Try again in a minute.',429);
    lookups.set(self,[...recent,now]);
    const field=addr.channel==='email'?'email':'phone',owner=await reserved(family,addr);
    const matches=users.filter(u=>{
      if(u.id===self)return false;
      if(u.role==='jason')return !!owner;
      const record=[book.identities?.[u.role],book.seats[u.role]].find(r=>r&&r.account===u.account);
      return sameAddress(addr,contactAddress(record?.[field]));
    });
    return reply({matches:matches.map(m=>m.id)});
  }
  if(op==='what-ack'){
    const ids=data.ids;
    if(!Array.isArray(ids)||!ids.length||ids.length>40||ids.some(n=>!Number.isSafeInteger(n)||n<1))return fail('Check message numbers.');
    // Only an actual recipient can acknowledge their own copy. Never infer
    // delivery from an HTTP response, another user's sync or elapsed time.
    const read=data.read===true;
    const marks=ids.map(()=>'?').join(',');
    sql.exec(`UPDATE what_receipts SET delivered=coalesce(delivered,?),
      shared=CASE WHEN ? AND seen IS NULL AND (
        (SELECT title FROM what_rooms JOIN what_messages ON what_rooms.id=what_messages.room WHERE what_messages.id=message)<>''
        OR (? AND coalesce((SELECT receipts FROM what_settings s JOIN what_messages m ON s.account=m.sender WHERE m.id=message),1))
      ) THEN ? ELSE shared END, seen=CASE WHEN ? THEN coalesce(seen,?) ELSE seen END
      WHERE account=? AND message IN (${marks})`,now,+read,+receipts,now,+read,now,self,...ids);
    return reply({ok:true});
  }
  const status=`CASE WHEN m.sender<>? THEN NULL
    WHEN NOT EXISTS(SELECT 1 FROM what_receipts r WHERE r.message=m.id AND r.shared IS NULL) THEN 3
    WHEN NOT EXISTS(SELECT 1 FROM what_receipts r WHERE r.message=m.id AND r.delivered IS NULL) THEN 2
    ELSE 1 END AS status`;
  const members=room=>query('SELECT account FROM what_members WHERE room=? ORDER BY account',room).map(x=>x.account);
  if(op==='what-list'&&(data.search!==undefined||data.locate!==undefined)){
    // A search never acknowledges a message. Scope both search and an alert
    // tap to memberships in this mailbox, including chats beyond the inbox cap.
    const find=data.locate!==undefined,before=data.before??Number.MAX_SAFE_INTEGER;
    if(find?(!Number.isSafeInteger(data.locate)||data.locate<1):
        (!clean(data.search,128)||!Number.isSafeInteger(before)||before<=0))return fail('Check your search.');
    const q=find?'':data.search.trim().toLowerCase();
    const direct=find?[]:people.filter(p=>p.name.toLowerCase().includes(q)).map(p=>[self,p.id].sort().join('.'));
    const matches=query(`SELECT m.id,m.room,m.body,m.sender,m.at,c.title,c.latest,
      (SELECT group_concat(account) FROM what_members WHERE room=m.room) AS ids
      FROM what_messages m JOIN what_members u ON u.room=m.room JOIN what_rooms c ON c.id=u.room
      WHERE u.account=? AND ${find?'m.id=?':`m.id<? AND (instr(lower(m.body),?)>0 OR
        (m.id=c.latest AND (instr(lower(c.title),?)>0 OR c.id IN (SELECT value FROM json_each(?)))))`}
      ORDER BY m.id DESC LIMIT ?`,self,...(find?[data.locate]:[before,q,q,JSON.stringify(direct)]),pageSize+1);
    for(const m of matches)m.ids=m.ids.split(',');
    return reply({self,matches:matches.slice(0,pageSize),more:matches.length>pageSize});
  }
  if(op==='what-list'){
    const pending=query(`SELECT m.id,m.room,m.sender,m.body,m.at FROM what_receipts r
      JOIN what_messages m ON m.id=r.message WHERE r.account=? AND r.delivered IS NULL ORDER BY r.message LIMIT ?`,self,pageSize);
    if(data.alertsOnly===true)return reply({self,unreadIds:unreadIds(sql,self),pending,threads:[]});
    const threads=query(`SELECT c.id,c.title,
      (SELECT until FROM what_mutes WHERE account=u.account AND room=c.id) AS mutedUntil,(SELECT version FROM what_pictures WHERE room=c.id) AS picture,m.sender,substr(m.body,1,120) AS preview,m.at,m.id AS latest,${status},
      (SELECT count(*) FROM what_receipts r JOIN what_messages x ON x.id=r.message WHERE r.account=? AND r.seen IS NULL AND x.room=c.id) AS unread,
      (SELECT group_concat(account) FROM what_members WHERE room=c.id) AS ids
      FROM what_members u JOIN what_rooms c ON c.id=u.room JOIN what_messages m ON m.id=c.latest
      WHERE u.account=? ORDER BY m.id DESC LIMIT 100`,self,self,self);
    for(const t of threads)t.ids=t.ids.split(',');
    return reply({self,people,threads,pending,unreadIds:unreadIds(sql,self),receipts,
      ...(canUpload()?{maxAttachmentBytes}:{})});
  }
  const peer=people.find(p=>p.id===data.peer);
  const dm=peer?[self,peer.id].sort().join('.'):null;
  const sending=op==='what-send'||op==='what-upload';
  const group=sending&&Array.isArray(data.participants);
  if(sending&&!token(nonce))return fail('Invalid message number.');
  const room=group?'g.'+self+'.'+nonce:dm||data.room;
  if(typeof room!=='string'||room.length>80||data.peer&&!peer)return fail('Choose a current What? contact.',404);
  const existing=one('SELECT title FROM what_rooms WHERE id=?',room);
  const ids=existing?members(room):group?[...new Set([self,...data.participants])]:dm?[self,peer.id]:[];
  if(!ids.includes(self)||!existing&&!dm&&!group)return fail('Chat unavailable.',403);
  if(op==='what-settings'){
    if(!existing||![0,1,24,168,-1].includes(data.mute))return fail('Choose a mute duration.');
    const mutedUntil=data.mute<0?Number.MAX_SAFE_INTEGER:data.mute?now+data.mute*3600000:0;
    // Keep muted messages out of all devices' notification cursors even after
    // expiry. The ordinary inbox, unread counts and receipts are independent.
    const through=mutedUntil?one('SELECT latest FROM what_rooms WHERE id=?',room).latest:
      one('SELECT through FROM what_mutes WHERE account=? AND room=?',self,room)?.through||0;
    sql.exec('INSERT OR REPLACE INTO what_mutes VALUES (?,?,?,?)',self,room,mutedUntil,through);
    return reply({mutedUntil});
  }
  if(op==='what-download')return downloadFile(family,me,self,room,data.message);
  // Check membership above for reads as well as edits. A picture never
  // becomes a message or a public URL. Polls carry only its revision.
  if(op==='what-picture'){
    if(!existing?.title||!room.startsWith('g.'))return fail('Choose a group chat.',403);
    if(data.picture===undefined)
      return reply(one('SELECT version,content FROM what_pictures WHERE room=?',room)||{version:null,content:null});
    if(data.picture===null){
      sql.exec('DELETE FROM what_pictures WHERE room=?',room);
      return reply({version:null});
    }
    if(typeof data.picture!=='string'||data.picture.length>4300||
        !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(data.picture))
      return fail('Choose a small group photo.');
    const version=crypto.randomUUID();
    sql.exec('INSERT OR REPLACE INTO what_pictures VALUES (?,?,?)',room,version,data.picture);
    return reply({version});
  }
  if(op==='what-react'){
    const {message,emoji}=data;
    if(!existing||!Number.isSafeInteger(message)||message<1)return fail('Choose a message.');
    if(typeof emoji!=='string'||emoji.length>32||emoji!==''&&!singleEmoji.test(emoji))return fail('Choose one emoji.');
    if(!one('SELECT 1 FROM what_messages WHERE room=? AND id=?',room,message))return fail('Message unavailable.',404);
    // Set or clear explicitly so a retry cannot toggle the reaction back.
    if(emoji)sql.exec('INSERT OR REPLACE INTO what_reactions(message,account,emoji) VALUES (?,?,?)',message,self,emoji);
    else sql.exec('DELETE FROM what_reactions WHERE message=? AND account=?',message,self);
    return reply({reactions:query('SELECT account AS sender,emoji FROM what_reactions WHERE message=? ORDER BY account',message)});
  }
  if(op==='what-preview'){
    if(!existing||!Number.isSafeInteger(data.message))return fail('Choose a message.');
    const row=one('SELECT body FROM what_messages WHERE room=? AND id=?',room,data.message);
    if(!row)return fail('Message unavailable.',404);
    // Run the network portion after releasing the family object's write lock.
    return async()=>reply(await previewFor(family,self,row.body));
  }
  if(op==='what-media'){
    if(!existing||!Number.isSafeInteger(data.message))return fail('Choose an attachment.');
    const file=one('SELECT f.kind,f.content FROM what_media f JOIN what_messages m ON m.id=f.message WHERE m.room=? AND m.id=?',room,data.message);
    if(!file||file.kind==='movie'||file.kind==='file')return fail('Attachment unavailable.',404);
    if(data.photo!==undefined){
      if(file.kind!=='photo'||!Number.isInteger(data.photo)||data.photo<1||data.photo>11)return fail('Choose a photo.');
      const item=one('SELECT content FROM what_album WHERE message=? AND photo=?',data.message,data.photo);
      return item?reply(item):fail('Photo unavailable.',404);
    }
    if(file.kind!=='video'||data.preview===true)return reply({content:file.content||null});
    const part=data.part??0;
    if(!Number.isInteger(part)||part<0||part>=75)return fail('Invalid part.');
    const piece=one('SELECT content,part,parts FROM what_video WHERE message=? AND part=?',data.message,part);
    return piece?reply(piece):fail('Part unavailable.',404);
  }
  if(op==='what-thread'){
    const before=data.before??Number.MAX_SAFE_INTEGER,watch=data.watch??[];
    if(!Array.isArray(watch)||watch.length>pageSize||watch.some(id=>!Number.isSafeInteger(id)||id<1))
      return fail('Check message numbers.');
    if(!Number.isSafeInteger(before)||before<=0)return fail('Invalid page.');
    const messages=query(`SELECT m.id,m.sender,m.at,m.body,m.nonce,${status},m.quote,(SELECT kind FROM what_media WHERE message=m.id) AS media,
      (SELECT total FROM what_album WHERE message=m.id AND photo=1) AS albumSize,
      f.name AS fileName,f.size AS fileSize,f.type AS fileType,
      substr(q.body,1,120) AS excerpt,q.sender AS author,r.seen,
      (SELECT max(delivered) FROM what_receipts WHERE message=m.id) AS deliveredAt,
      (SELECT max(shared) FROM what_receipts WHERE message=m.id) AS readAt
      FROM what_messages m LEFT JOIN what_messages q ON q.id=m.quote AND q.room=m.room
      LEFT JOIN what_files f ON f.message=m.id
      LEFT JOIN what_receipts r ON r.message=m.id AND r.account=?
      WHERE m.room=? AND m.id<? ORDER BY m.id DESC LIMIT ?`,self,self,room,before,pageSize+1);
    // Refresh older visible bubbles without fetching their text or media.
    // Scope all caller-supplied IDs to this chat, including empty reactions.
    const page=messages.slice(0,pageSize).reverse(),wanted=[...new Set([...page.map(m=>m.id),...watch])];
    const reactions=new Map();
    if(wanted.length){
      const rows=query(`SELECT m.id,r.account,r.emoji FROM what_messages m LEFT JOIN what_reactions r ON r.message=m.id
        WHERE m.room=? AND m.id IN (${wanted.map(()=>'?').join(',')}) ORDER BY m.id,r.account`,room,...wanted);
      for(const {id,account,emoji} of rows){
        if(!reactions.has(id))reactions.set(id,[]);
        if(account)reactions.get(id).push({sender:account,emoji});
      }
    }
    for(const m of page){
      m.reactions=reactions.get(m.id);
      reactions.delete(m.id);
    }
    const watched=Array.from(reactions,([id,reactions])=>({id,reactions}));
    const typing=(family.whatTyping??=new Map());
    if(data.typing===true)typing.set(self,{room,until:now+4000});
    const picture=existing?.title?one('SELECT version FROM what_pictures WHERE room=?',room)?.version:null;
    const packet={room,ids,mutedUntil:one('SELECT until FROM what_mutes WHERE account=? AND room=?',self,room)?.until||0,title:existing?.title||'',picture:picture||null,messages:page,more:messages.length>pageSize,watched,
      unreadIds:unreadIds(sql,self),
      typing:ids.filter(id=>id!==self&&typing.get(id)?.room===room&&typing.get(id).until>now)};
    // A full group reacting to long messages can exceed the native 256 KiB
    // reply limit. Keep the newest half and paginate the rest as usual.
    if(ids.length>8&&page.length>pageSize/2&&new TextEncoder().encode(JSON.stringify(packet)).length>262144){
      for(const {id,reactions} of page.slice(0,-pageSize/2))if(watch.includes(id))watched.push({id,reactions});
      packet.messages=page.slice(-pageSize/2);
      packet.more=true;
    }
    return reply(packet);
  }
  if(!sending)return fail('Unknown What? action.');
  if(group&&(!clean(data.title,48)||ids.length<3||ids.length>28))return fail('Name the group and choose at least two people.');
  if(ids.some(id=>!users.some(u=>u.id===id)))return fail('Someone in this chat is no longer linked. Start a new chat.',409);
  if(op==='what-upload')return startFile(family,me,self,room,ids,data);
  const quote=data.quote??null;
  if(quote!==null&&(!Number.isSafeInteger(quote)||!one('SELECT 1 FROM what_messages WHERE id=? AND room=?',quote,room)))
    return fail('Choose a message in this chat.');
  const media=data.media;
  const {part,parts}=data;
  let kind,file,body=data.body;
  const previous=one('SELECT * FROM what_messages WHERE sender=? AND nonce=?',self,nonce);
  // Stage photos 1..N-1. The first photo and caption commit the entire
  // album as one message, one notification, and one set of read receipts.
  const {albumSize,photo}=data;
  if(albumSize!==undefined||photo!==undefined){
    if(!Number.isInteger(albumSize)||albumSize<2||albumSize>12||parts!==undefined||part!==undefined||
       data.upload!==undefined||typeof media!=='string'||media.length>160000||
       !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(media))return fail('Invalid photo album.');
    if(photo!==undefined){
      if(!Number.isInteger(photo)||photo<1||photo>=albumSize)return fail('Choose a photo.');
      const old=one('SELECT room,total,content FROM what_album WHERE sender=? AND nonce=? AND photo=?',self,nonce,photo);
      if(old){
        if(old.room!==room||old.total!==albumSize||old.content!==media)return fail('Photo number already used.',409);
        return reply({photo});
      }
      if(previous)return fail('Message number already used.',409);
      sql.exec('DELETE FROM what_album WHERE message IS NULL AND at<?',now-30*60000);
      if(one('SELECT count(*) AS n FROM what_album WHERE sender=? AND message IS NULL',self).n>=66)
        return fail('Wait for the current uploads to finish.',429);
      sql.exec('INSERT INTO what_album VALUES (?,?,?,?,?,?,?,NULL)',self,nonce,room,photo,albumSize,media,now);
      return reply({photo});
    }
    const pieces=query('SELECT room,total FROM what_album WHERE sender=? AND nonce=?',self,nonce);
    if(pieces.length!==albumSize-1||pieces.some(p=>p.total!==albumSize||p.room!==room))return fail('Incomplete album.');
  }else if(one('SELECT 1 FROM what_album WHERE sender=? AND nonce=?',self,nonce))return fail('Album number already used.',409);
  if(data.upload!==undefined){
    if(media!==undefined||parts!==undefined||part!==undefined)return fail('Choose one attachment.');
    file=await stagedFile(family,me,self,room,ids,data,previous);
    if(file instanceof Response)return file;
    kind=file.kind;
    if(body===undefined||body==='')body=file.name;
  }
  if(!clean(body,4096)||new TextEncoder().encode(JSON.stringify(body)).length>4800)return fail('Shorten the message and try again.');
  if(parts!==undefined||part!==undefined){
    if(!Number.isInteger(parts)||parts<1||parts>75)return fail('Choose a video up to 8 MB.');
    if(part!==undefined){
      // Orphaned uploads stay private, expire on subsequent uploads and
      // are bounded per sender. Retrying an identical part is idempotent.
      if(!Number.isInteger(part)||part<0||part>=parts||typeof media!=='string'||!media.length||
          media.length>150000||(part+1<parts&&media.length!==150000)||
          (part===0&&!/^data:video\/(?:(?:mp4|quicktime);base64,AAAA|webm;base64,GkXf)/.test(media))||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(part?media:media.slice(media.indexOf(',')+1)))return fail('Unsupported video.');
      const old=one('SELECT room,parts,content FROM what_video WHERE sender=? AND nonce=? AND part=?',self,nonce,part);
      if(old){
        if(old.room!==room||old.parts!==parts||old.content!==media)return fail('Video number already used.',409);
        return reply({part});
      }
      if(previous)return fail('Message number already used.',409);
      sql.exec('DELETE FROM what_video WHERE message IS NULL AND at<?',now-30*60000);
      if(one('SELECT count(*) AS n FROM what_video WHERE sender=? AND message IS NULL',self).n>=150)
        return fail('Wait for the current uploads to finish.',429);
      sql.exec('INSERT INTO what_video VALUES (?,?,?,?,?,?,?,NULL)',self,nonce,room,part,parts,media,now);
      return reply({part});
    }
    if(media!==undefined&&(typeof media!=='string'||media.length>45000||!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(media)))
      return fail('Invalid video preview.');
    const clip=one('SELECT count(*) AS n,sum(length(content)) AS size FROM what_video WHERE sender=? AND nonce=? AND room=? AND parts=?',self,nonce,room,parts);
    if(clip.n!==parts||clip.size>11184850)return fail('Incomplete or oversized video.');
    kind='video';
  }else if(media!==undefined){
    if(typeof media!=='string'||media.length>160000||!/^data:(?:image\/jpeg|audio\/(?:mp4|webm));base64,[a-zA-Z0-9+/]+={0,2}$/.test(media))
      return fail('Choose a smaller photo or voice message.');
    if(!/^(?:data:image\/jpeg;base64,\/9j\/|data:audio\/webm;base64,GkXf|data:audio\/mp4;base64,AAAA)/.test(media))return fail('Unsupported attachment.');
    kind=media.startsWith('data:image/')?'photo':'voice';
  }
  if(previous){
    const old=one('SELECT kind,content FROM what_media WHERE message=?',previous.id);
    if(previous.room!==room||previous.body!==body||previous.quote!==quote||old?.kind!==kind||
       old?.content!==(kind==='video'||file?media||'':media))return fail('Message number already used.',409);
    return reply({room,id:previous.id,at:previous.at});
  }
  if(one('SELECT count(*) AS n FROM what_messages WHERE sender=? AND at>?',self,now-60000).n>=100)return fail('Please wait before sending again.',429);
  if(file){
    const failure=await completeFile(family,file);
    if(failure)return failure;
  }
  // SQLite Durable Object writes in this synchronous turn commit together.
  const id=family.db.transactionSync(()=>{
    if(!existing){
      sql.exec('INSERT INTO what_rooms(id,title) VALUES (?,?)',room,group?data.title.trim():'');
      for(const id of ids)sql.exec('INSERT INTO what_members VALUES (?,?)',room,id);
    }
    const {id}=one('INSERT INTO what_messages(room,sender,nonce,body,at,quote) VALUES(?,?,?,?,?,?) RETURNING id',room,self,nonce,body,now,quote);
    if(kind)sql.exec('INSERT INTO what_media VALUES (?,?,?)',id,kind,media||'');
    if(file)attachFile(sql,id,file);
    if(albumSize)sql.exec('UPDATE what_album SET message=? WHERE sender=? AND nonce=?',id,self,nonce);
    if(kind==='video')sql.exec('UPDATE what_video SET message=? WHERE sender=? AND nonce=? AND room=? AND parts=?',id,self,nonce,room,parts);
    sql.exec('INSERT INTO what_receipts(message,account) SELECT ?,account FROM what_members WHERE room=? AND account<>?',id,room,self);
    sql.exec('UPDATE what_rooms SET latest=? WHERE id=?',id,room);
    sql.exec('UPDATE what_mutes SET through=? WHERE room=? AND until>?',id,room,now);
    return id;
  });
  family.whatTyping?.delete(self);
  const muted=new Set(query('SELECT account FROM what_mutes WHERE room=? AND until>?',room,now).map(x=>x.account));
  wake(family,book,users,ids.filter(id=>!muted.has(id)),self);
  return reply({room,id,at:now});
}
