import {Air,airRoute} from './air.mjs';
import {accessStatus,canFollow,signGrant} from './access.mjs';
import {arrive} from './follow.mjs';
import {mailRoute,Mail} from './mail.mjs';
// One private door per pair. Nothing here reads or writes phone-number inboxes.
import {Family} from './family.mjs';
import {Steps} from './steps.mjs';
import {Foosball} from './foosball.mjs';
import {syncYard} from './yard.mjs';
import {transfer} from './what.mjs';
const day = 86400000, lease = 8000;
const secret = /^[0-9a-f]{64}$/;
const names = ['jason', 'ramya', 'mei', 'luna'];
const reply = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'}});
const fail = (error, code = 400) => reply({error}, code);
const bytes = s => new TextEncoder().encode(s);
const digest = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(s))), b => b.toString(16).padStart(2,'0')).join('');
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const json64 = s => b64(bytes(JSON.stringify(s)));
const algorithm = {name:'ECDSA',namedCurve:'P-256'};

export async function porch(request, env) {
  if(request.method==='GET'&&request.headers.get('Upgrade')?.toLowerCase()==='websocket'){
    const room=/^\?motion=(family|[0-9a-f]{32})$/.exec(new URL(request.url).search)?.[1];
    if(!room)return fail('Invalid room.',400);
    return env.ANCESTRAL_PORCH.getByName(room==='family'?'family:v1':room).fetch(request);
  }
  if(request.method !== 'POST')return fail('Use the game to open this door.',405);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return fail('Expected JSON.',415);
  const limit=168*1024;
  if(!request.body || Number(request.headers.get('content-length'))>limit)return fail('Bad size.',413);
  let raw='', data;
  try {
    const reader=request.body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
    let size=0;
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      if((size+=value.byteLength)>limit){await reader.cancel();return fail('Too long.',413);}
      raw+=decoder.decode(value,{stream:true});
    }
    if(size>6144&&!raw.includes('"what-send"'))return fail('Too long.',413);
    data=JSON.parse(raw+decoder.decode());
    // Only a bounded photo, voice note or video part may exceed the ordinary envelope.
    if(size>6144&&(data?.op!=='what-send'||data.family!==true||data.air||
      typeof data.media!=='string'||data.media.length>160000||size-data.media.length>6144))return fail('Too long.',413);
  } catch {return fail('Incomplete letter.');}
  if(typeof data?.key!=='string'||!secret.test(data.key))return fail('Invalid door key.',403);
  if(typeof data.op!=='string')return fail('Choose an action.');
  if(!data.op.startsWith('play-')&&(typeof data.id!=='string'||!/^[0-9a-f]{32}$/.test(data.id)))return fail('Invalid door key.',403);
  if(data.air===true)return airRoute(env,data,digest);
  // A code, ticket or two-player pairing cannot grant a new family login.
  // Retain sync for already admitted installations and revocation for owners.
  if(data.op.startsWith('play-')||['tablet-pair','trust-invite','trust-claim','trust-confirm',
      'walk-preview','walk-code','invite','knock','accept'].includes(data.op))
    return fail('Sign in with the phone or email assigned to your character.',410);
  if(data.op.startsWith('identity-')){
    if(data.family!==true)return fail('Use the shared world.',403);
    data.source=await digest('login:'+(request.headers.get('CF-Connecting-IP')||'unknown'));
  }
  if(data.op.startsWith('mail-'))return mailRoute(env,data,digest);
  if(data.op==='space-access')return accessStatus(env,data,digest);
  // Never trust a client assertion of access, even on renewals. The room
  // receives only a server-checked deadline, not the wallet or device keys.
  delete data.followUntil;
  if(data.family!==true&&data.op==='sync'&&typeof data.follow==='string'&&names.includes(data.follow)){
    try{
      const until=await canFollow(env,data,digest);
      if(Number.isSafeInteger(until))data.followUntil=until;
    }catch{} // The live porch remains usable if the ticket desk is offline.
  }
  delete data.access;
  if(data.family===true&&data.group&&data.group!=='home')return fail('Check the shared world.',403);
  // Legacy keys are always routed by a 32-hex id, never the reserved object.
  return env.ANCESTRAL_PORCH.getByName(data.family===true?'family:v1':data.id).fetch('https://porch.local/',{method:'POST',body:JSON.stringify(data)});
}
function position(p){
  if(!p || typeof p.place!=='string'|| !/^[a-zA-Z0-9_:-]{1,75}$/.test(p.place) ||
      !Number.isSafeInteger(p.day)||p.day<10000101||p.day>99991231||
      !['left','right','up','down'].includes(p.face)||![p.x,p.y].every(n=>Number.isInteger(n)&&Math.abs(n)<50000))return null;
  const pose={place:p.place,day:p.day,x:p.x,y:p.y,face:p.face,walking:p.walking===true};
  if(p.onPhone===true)pose.onPhone=true;
  if(Number.isInteger(p.minutes)&&p.minutes>=0&&p.minutes<1440)pose.minutes=p.minutes;
  if(typeof p.ticking==='boolean')pose.ticking=p.ticking;
  if(typeof p.preview==='boolean')pose.preview=p.preview;
  if([3,5,8,15].includes(p.age))pose.age=p.age;
  if(typeof p.townId==='string'&&/^[a-z]{1,32}$/.test(p.townId))pose.townId=p.townId;
  if(typeof p.district==='string'&&/^[a-z0-9_-]{1,48}$/.test(p.district))pose.district=p.district;
  return pose;
}
function pushAddress(s){
  if(typeof s!=='string'||s.length>2048)return false;
  try {
    const url=new URL(s);
    return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&!url.hash&&url.pathname.length>8&&
      (/^(?:[a-z0-9-]+\.)*push\.apple\.com$/.test(url.hostname)||
       ['fcm.googleapis.com','updates.push.services.mozilla.com'].includes(url.hostname));
  }catch{return false;}
}
// A wake-up signal only. No message text, role, location or door key goes to a push provider.
async function pushKey(){
  const kp=await crypto.subtle.generateKey(algorithm,true,['sign','verify']);
  const sign=await crypto.subtle.exportKey('jwk',kp.privateKey),pub=b64(await crypto.subtle.exportKey('raw',kp.publicKey));
  return {sign,public:pub};
}
async function ring(endpoint,pair){
  const exp=Math.floor(Date.now()/1000)+3600;
  const jwt=json64({typ:'JWT',alg:'ES256'})+'.'+json64({aud:new URL(endpoint).origin,exp,sub:'https://ld0.org/yhwh/ios/ancestral/'});
  const key=await crypto.subtle.importKey('jwk',pair.sign,algorithm,false,['sign']);
  const sig=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,bytes(jwt)));
  const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{Authorization:'vapid t='+jwt+'.'+sig+', k='+pair.public,TTL:'3600',Urgency:'high'},body:new Uint8Array(0)});
  return response.status;
}

export class AncestralPorch {
  constructor(ctx,env={}){
    this.airKey=env.ANCESTRAL_STRIPE_KEY;
    this.mail=new Mail(ctx,{pushKey,pushAddress,ring});
    this.steps=new Steps(position);
    const mail=(path,body)=>env.ANCESTRAL_PORCH.getByName('mail:v1').fetch('https://porch.local/'+path,{
      method:'POST',body:JSON.stringify(body)
    });
    const push={
      pushAddress,digest,key:()=>mail('mail',{op:'mail-key'}),
      targets:async role=>{
        if(this.room)return this.gameCards().filter(c=>c.role===role);
        const book=await ctx.storage.get('family');
        return book?this.family.gameDevices(book,role):[];
      },
      wake:async(endpoint,legacy)=>legacy&&this.room?.push?ring(endpoint,this.room.push):
        (await mail('foos-wake',{endpoint})).status
    };
    this.foos=this.steps.foos=new Foosball(ctx,this.steps,push);
    this.family=new Family(ctx.storage,env,position,digest,this.steps,ctx,push);
    this.ctx=ctx;
    this.db=ctx.storage;
    this.here={};
    this.sessions=[new Map(),new Map()];
    ctx.blockConcurrencyWhile(async()=>{
      this.room=await this.db.get('room');
      this.stars=await this.db.get('stars') || this.room?.entries.filter(e=>e.agreed) || [];
      await this.foos.restore();
    });
  }
  gameCards(){
    return this.room.keys.map((device,i)=>({device,role:this.room.names[i],account:this.room.names[i]}));
  }
  async alarm(){
    if(!this.room){
      if(await this.mail.broadcast())return;
      await this.ctx.blockConcurrencyWhile(()=>new Air(this.ctx,this.airKey).reconcile());
      return;
    }
    if(this.room.permanent)return;
    if(this.room.expires>Date.now())return this.db.setAlarm(this.room.expires);
    this.steps.clear();this.here={};this.room=null;this.stars=[];await this.db.deleteAll();
  }
  // A pagehide can overtake the last walk, or arrive after a new tab took over.
  // No heartbeat, step or tab identifier is written to durable storage.
  seen(me,data,now){
    const p=data.away?null:position(data.position);
    const tab=data.session,role=this.room.names[me];
    const ordered=typeof tab==='string'&&/^[a-f0-9]{24}$/.test(tab)&&Number.isSafeInteger(data.tick);
    if(ordered){
      const sessions=this.sessions[me];
      const prior=sessions.get(tab);
      if(prior && (prior.tick>=data.tick || prior.retired))return {following:''};
      if(!prior && sessions.size>=32)sessions.delete(sessions.keys().next().value);
      sessions.set(tab,{tick:data.tick});
      const current=this.here[role]?.tab;
      if(current && current!==tab){
        if(!p)return {following:''};
        if(sessions.has(current))sessions.get(current).retired=true;
      }
    }
    const seat=p?{position:p,until:now+lease,tab,device:this.room.keys[me]}:null;
    const trail=arrive(this.here,role,seat,data,now,ordered?data.followUntil:0);
    this.foos.observe(role,seat);
    return {...trail,motion:this.steps.observe(role,this.room.keys[me],data,p,now+lease)};
  }
  async fetch(request){
    if(request.method==='GET'&&request.headers.get('Upgrade')?.toLowerCase()==='websocket')return this.steps.upgrade();
    const data=await request.json();
    const path=new URL(request.url).pathname;
    // Public porch requests always use '/'. Only the byte route can call
    // this private transfer RPC. Never dispatch it based on a supplied op.
    if(path==='/what-files')return this.ctx.blockConcurrencyWhile(()=>transfer(this.family,data));
    if(path==='/mail-authority')return this.ctx.blockConcurrencyWhile(()=>this.family.mail(data.member,data.to));
    if(path==='/mail')return this.ctx.blockConcurrencyWhile(()=>this.mail.handle(data));
    // Internal call from an authenticated room. Reuse the mailbox VAPID
    // key without exporting it or changing the user's mail subscription.
    if(path==='/foos-wake'){
      const pair=await this.db.get('mail:vapid');
      if(!pair||!pushAddress(data.endpoint))return fail('Missing notification subscription.');
      return new Response(null,{status:await ring(data.endpoint,pair)});
    }
    if(path==='/space-grant')return this.ctx.blockConcurrencyWhile(()=>signGrant(this.db,data));
    if(path==='/air')return this.ctx.blockConcurrencyWhile(()=>new Air(this.ctx,this.airKey).handle(data));
    const member=await digest(data.key);
    if(data.family===true){
      const result=await this.ctx.blockConcurrencyWhile(()=>this.family.handle(data,member));
      // An identity request may need to wait on an external sender.
      return typeof result==='function'?result():result;
    }
    const {op}=data, now=Date.now();
    const validTicket=typeof data.ticket==='string'&&secret.test(data.ticket)&&data.ticket!==data.key;
    const ticket=validTicket?await digest(data.ticket):null;
    const room=this.room;
    if(!room){
      if(op!=='invite')return fail('This invitation has expired or been put away.',410);
      if(!ticket || !names.includes(data.as) || !names.includes(data.other) || data.as===data.other)return fail('Choose two different people.');
      this.room={names:[data.as,data.other],keys:[member],ticket,expires:now+day,seq:0,entries:[],bell:[null,null],last:[0,0]};
      this.db.put('room',this.room);
      this.db.setAlarm(this.room.expires);
      return reply({state:'waiting'});
    }
    if(!room.permanent && now>=room.expires)return fail('This invitation has expired.',410);
    if(op.startsWith('foosball-')&&room.permanent)return this.ctx.blockConcurrencyWhile(async()=>{
      if(this.room!==room)return fail('The door closed.',410);
      const cards=this.gameCards(),lookup=device=>cards.find(c=>c.device===device);
      if(['foosball-alert','foosball-bell','foosball-bell-key'].includes(op))return this.foos.alerts(data,member,lookup,room.push);
      const card=lookup(member);
      if(!card)return fail('That key no longer opens this door.',403);
      return this.foos.action(data,card,this.here[card.role],cards.filter(c=>c.role===data.other));
    });
    let me=room.keys.indexOf(member);
    if(op==='invite'&&me===0&&ticket&&ticket===room.ticket)return reply({state:'waiting'});
    if(op==='knock'&&ticket&&ticket===room.ticket){
      if(me===0)return fail('This is your own invitation.',409);
      if(room.keys.length===1){
        delete room.walk;
        room.keys.push(member);
        room.check=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
        this.db.put('room',room);
        me=1;
      }
      if(me!==1)return fail('Someone already knocked. Ask for a new invitation.',409);
    }
    if(me<0)return fail('That key no longer opens this door.',403);
    const other=1-me;
    if(op==='close'){
      this.foos.clear();this.steps.clear();this.room=null;this.here={};this.stars=[];this.sessions=[new Map(),new Map()];this.db.deleteAlarm();this.db.deleteAll();
      return reply({state:'closed'});
    }
    if(room.ticket){
      if(op==='accept'&&me===0&&room.check&&data.check===room.check){
        delete room.ticket;delete room.check;
        room.permanent=true;delete room.expires;
        this.db.put('room',room);this.db.deleteAlarm();
      }else{
        if(!['sync','knock','invite'].includes(op))return fail('Compare the six digits first.',409);
        return reply({state:room.check?'knocking':'waiting',check:room.check,as:room.names[me],other:room.names[other]});
      }
    }
    const peer=room.names[other];
    let changed=false;
    if(op==='bell-key'){
      if(!room.push){
        const pair=await pushKey();
        if(this.room!==room)return fail('The door closed.',410);
        if(!room.push){room.push=pair;this.db.put('room',room);}
      }
      return reply({public:room.push.public});
    }
    if(op==='bell'){
      if(data.endpoint!==null&&(!room.push||!pushAddress(data.endpoint)))return fail('This browser cannot ring yet.');
      room.bell[me]=data.endpoint;changed=true;
    }else if(op==='send'){
      const line=typeof data.line==='string'?data.line.trim():'';
      if(!['note','ring','memory','wave'].includes(data.kind)||line.length>320||!line||typeof data.nonce!=='string'||!/^[a-f0-9]{24}$/.test(data.nonce))return fail('Write up to 320 characters.');
      if(!room.entries.some(e=>e.nonce===data.nonce&&e.who===room.names[me])){
        if(now-room.last[me]<900)return fail('One moment between letters.',429);
        const p=position(data.position);
        if(data.kind==='memory'&&!p)return fail('Pick a place on the map.');
        const entry={id:++room.seq,who:room.names[me],kind:data.kind,line,nonce:data.nonce,at:now};
        if(data.kind==='memory')Object.assign(entry,{place:p.place,day:p.day});
        room.entries.push(entry);room.entries=room.entries.slice(-40);
        room.last[me]=now;changed=true;
        const endpoint=room.bell[other];
        if(endpoint&&data.kind!=='wave'&&now-(room.rang||0)>30000){
          room.rang=now;
          this.ctx.waitUntil(ring(endpoint,room.push).then(status=>{
            if((status===404||status===410)&&this.room===room&&room.bell[other]===endpoint){room.bell[other]=null;this.db.put('room',room);}
          }).catch(()=>{}));
        }
      }
    }else if(op==='answer'){
      const target=room.entries.find(e=>e.id===data.entry&&e.kind==='memory'&&e.who===peer&&!e.agreed);
      if(!target)return fail('No memory waiting here.',409);
      if(data.yes===true){
        if(this.stars.length>=60 || bytes(JSON.stringify(this.stars)).length>90000)return fail('Your book of shared memories is full.',409);
        target.agreed=true;
        this.stars.push(target);
        this.db.put('stars',this.stars);
      }
      else room.entries.splice(room.entries.indexOf(target),1);
      room.seq++;changed=true;
    }else if(!['sync','accept','knock'].includes(op))return fail('Unknown action.');
    if(!room.permanent){
      room.permanent=true;delete room.expires;
      this.db.deleteAlarm();this.db.put('stars',this.stars);changed=true;
    }
    const yard=op==='sync'&&data.world===1&&data.yard?syncYard(room,me,data,now):null;
    if(changed||yard?.changed)this.db.put('room',room);
    const session=this.seen(me,data,now);
    const seen=this.here[peer];
    const presenceMs=seen?Math.max(0,seen.until-now):0;
    const entries=data.since===room.seq?undefined:
      this.stars.filter(e=>!room.entries.some(r=>r.id===e.id)).concat(room.entries);
    return reply({state:'together',world:1,now,as:room.names[me],other:peer,...(room.tablet?{tablet:true}:{}),
      ...session,presence:presenceMs?seen.position:null,presenceMs,seq:room.seq,yard:yard?.reply,
      entries,bell:!!room.bell[me],foos:this.foos.view(room.names[me],room.names[me])});
  }
}
