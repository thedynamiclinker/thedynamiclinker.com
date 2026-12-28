// Mail lives independently of the live porch. An installation's public
// code is an address only. Knowledge of it never opens the mailbox.
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(error,status=400)=>json({error},status);
const roles=['jason','ramya','mei'],limit=32,chunk=24;
const bell='mail:push:v2:',job='mail:wake',vapid='mail:vapid',blocks='mail:blocks:';
const address='mail:address:v2:',active='mail:active:v2:',endpointOwner='mail:endpoint:v2:';
const hidden=(prefs,from,id)=>!!prefs&&(Object.hasOwn(prefs.since,from)||prefs.skipped.includes(id));
// v1 codes were tied only to an installation. Never reassign their direct
// letters to whoever next signs in on that device. Role lists already have
// a separate, server-verified assignment, so their old recipients stay valid.
export const mailCode=async(member,digest,identity='')=>
  (await digest('ancestral-mail:v2:'+member+':'+identity)).slice(0,16);

export async function mailRoute(env,data,digest){
  const {op,to,line,nonce,since,onlyCount,endpoint,sender,blocked,approval}=data;
  if(!['mail-sync','mail-send','mail-key','mail-bell','mail-block'].includes(op))return fail('Unknown mail action.');
  const request=(name,path,value)=>env.ANCESTRAL_PORCH.getByName(name).fetch('https://porch.local/'+path,{
    method:'POST',body:JSON.stringify(value)
  });
  const mail=value=>request('mail:v1','mail',value);
  if(op==='mail-key')return mail({op});
  const lookup=async(member,to)=>{
    const res=await request('family:v1','mail-authority',{member,to});
    return res.ok?res.json():null;
  };
  const member=await digest(data.key),legacy=(await digest('ancestral-mail:v1:'+member)).slice(0,16);
  // Unregister by installation, even if family-logout has already detached
  // the device or the household service is unavailable.
  if(op==='mail-bell'&&endpoint===null)return mail({op,endpoint,legacy,signOut:data.signOut===true});
  const auth=await lookup(member,op==='mail-send'?to:null);
  if(!auth)return fail('Could not check your family key.',503);
  const code=await mailCode(member,digest,auth.group||auth.identity);
  if(data.mailbox!==undefined&&data.mailbox!==code)return fail('Your account changed. Reopen your mailbox.',409);
  // A review belongs to this sender, installation and recipient assignment.
  // Never return raw identifiers, fingerprints or the device roster.
  if(auth.recipients&&onlyCount!==true){
    auth.reviews=Object.fromEntries(await Promise.all(Object.entries(auth.recipients).map(async ([role,group])=>
      [role,await digest('mail-review:'+code+':'+role+':'+group)])));
  }
  if(op==='mail-send'&&auth.owner&&typeof to==='string'&&/^[a-f0-9]{16}$/.test(to)){
    // Verify that an address is still assigned even before a remotely
    // revoked recipient next opens this app. The lookup is internal only.
    const target=await (await mail({op:'lookup-address',to})).json();
    if(!target.member)return fail('Mailbox not found. Check their code.',404);
    const current=await lookup(target.member,null);
    if(!current)return fail('Could not check the recipient.',503);
    if(await mailCode(target.member,digest,current.group||current.identity)!==to)
      return fail('That mailbox changed. Ask for their current code.',404);
  }
  return mail({op,auth,member,legacy,code,to,line,nonce,since,onlyCount,endpoint,sender,blocked,approval});
}

export class Mail {
  constructor(ctx,push){this.ctx=ctx;this.db=ctx.storage;this.push=push;}
  async disconnect(code,expected){
    const existing=await this.db.get(bell+code);
    if(!existing||expected&&existing.id!==expected)return;
    const index=endpointOwner+existing.id;
    const owns=await this.db.get(index)===code;
    await Promise.all([this.db.delete(bell+code),owns&&this.db.delete(index)]);
  }
  async register(code,value){
    if(!this.push.pushAddress(value)||!await this.db.get(vapid))return fail('Check the browser notification subscription.');
    const endpoint=new URL(value).href;
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(endpoint));
    const id=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
    const previous=await this.db.get(endpointOwner+id);
    if(previous&&previous!==code)await this.disconnect(previous,id);
    await this.disconnect(code);
    await Promise.all([this.db.put(bell+code,{endpoint,id}),this.db.put(endpointOwner+id,code)]);
    return json({bell:true});
  }
  async handle(data){
    const {op,code,endpoint,legacy,member}=data,db=this.db;
    if(op==='lookup-address')return json({member:await db.get(address+data.to)});
    if(op==='mail-key'){
      let pair=await db.get(vapid);
      if(!pair){pair=await this.push.pushKey();await db.put(vapid,pair);}
      return json({public:pair.public});
    }
    if(op==='mail-send')return this.send(data);
    if(!['mail-sync','mail-block','mail-bell'].includes(op))return fail('Unknown mail action.');
    const key=active+legacy,previous=await db.get(key);
    if(!previous)await db.delete('mail:bell:'+legacy);
    if(op==='mail-bell'&&endpoint===null){
      if(previous){
        await this.disconnect(previous);
        if(data.signOut)await Promise.all([db.delete(address+previous),db.delete(key)]);
      }
      return json({bell:false});
    }
    if(previous&&previous!==code){
      await this.disconnect(previous);
      await Promise.all([db.delete(address+previous),db.delete(key)]);
    }
    if(previous!==code&&!(op==='mail-sync'&&data.onlyCount===true)){
      const current=await db.get(address+code);
      if(current&&current!==member)return fail('Mailbox unavailable.',409);
      await Promise.all([db.put(key,code),db.put(address+code,member)]);
    }
    if(op==='mail-bell')return this.register(code,endpoint);
    if(op==='mail-block')return this.block(data);
    return this.sync(data);
  }
  // Preferences belong to the recipient's installation. Never accept a
  // mailbox code or a role assertion from the caller as the acting identity.
  async block({auth,code,legacy,sender,blocked}){
    if(!roles.includes(sender)||typeof blocked!=='boolean'||blocked&&sender===auth.as)
      return fail('Choose a sender to block or unblock.');
    const db=this.db,key=blocks+code;
    const prefs=await db.get(key)||{since:{},skipped:[]};
    if(blocked!==Object.hasOwn(prefs.since,sender)){
      if(blocked)prefs.since[sender]=await db.get('mail:seq')||0;
      else{
        // Broadcasts use one shared list. Remember just the IDs sent during
        // this block, bounded by that same history. Never replay them later.
        const all=await db.get('mail:list:all')||[];
        prefs.skipped=all.filter(m=>prefs.skipped.includes(m.id)||
          m.from===sender&&m.id>prefs.since[sender]).map(m=>m.id);
        delete prefs.since[sender];
      }
      if(Object.keys(prefs.since).length||prefs.skipped.length)await db.put(key,prefs);
      else await db.delete(key);
    }
    return this.sync({auth,code,legacy});
  }
  async sync({auth,code,legacy,since,onlyCount}){
    if(since!==undefined&&(!Number.isSafeInteger(since)||since<0))return fail('Check the last read message.');
    const prefs=await this.db.get(blocks+code);
    const lists=['all',code];
    if(auth.group)lists.push(auth.group);
    const messages=(await Promise.all(lists.map(k=>this.db.get('mail:list:'+k))))
      .flat().filter(msg=>msg&&!hidden(prefs,msg.from,msg.id)&&(!msg.targets||msg.targets.includes(code)||msg.targets.includes(legacy)))
      .sort((a,b)=>a.id-b.id).slice(-limit);
    const fresh=messages.filter(msg=>msg.id>(since||0));
    const count={seq:messages.at(-1)?.id||0,unread:fresh.length};
    if(onlyCount===true)return json(count);
    return json({...count,code,as:auth.as||'',owner:!!auth.owner,people:auth.people||[],reviews:auth.reviews||{},
      blocked:Object.keys(prefs?.since||{}),bell:!!await this.db.get(bell+code),
      entries:fresh.map(({id,at,from,to,line})=>({id,at,from,to,line}))});
  }
  async send({auth,code,to,line,nonce,approval}){
    if(!auth.as)return fail('Sign in with a family key to send mail.',403);
    const role=roles.includes(to),all=to==='all';
    if(!role&&!auth.owner)return fail('Only the organizer can send announcements.',403);
    if(typeof to!=='string'||(!role&&!all&&!/^[0-9a-f]{16}$/.test(to)))return fail('Check the mailbox code.');
    if(typeof nonce!=='string'||!/^[0-9a-f]{24}$/.test(nonce))return fail('Missing message number.');
    if(typeof line!=='string'||!line.trim()||line.length>640||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(line))
      return fail('Write a message of up to 640 characters.');
    if(role&&!auth.destination)return fail('That person needs to link a device first.',404);
    if(role&&(!auth.reviews?.[to]||approval!==auth.reviews[to]))return fail('Recipient changed. Update Ancestral and review the address again.',409);
    if(!role&&!all&&!await this.db.get(address+to))return fail('Mailbox not found. Check their code.',404);
    const at=Date.now(),sender='mail:sent:'+auth.group,history=await this.db.get(sender)||[];
    const previous=history.find(m=>m.nonce===nonce&&m.code===code);
    if(previous)return json({sent:true,id:previous.id,at:previous.at});
    if(at-history.at(-1)?.at<1000||all&&history.some(m=>m.all&&at-m.at<30000))
      return fail('Please wait before sending again.',429);
    const id=(await this.db.get('mail:seq')||0)+1;
    // A private block must not leak through send receipts, retries or timing
    // of the rate limiter. Consume the nonce even when nobody receives it.
    const addresses=all?[]:role?auth.targets:[to];
    const recipients=(await Promise.all(addresses.map(async k=>
      hidden(await this.db.get(blocks+k),auth.as,id)?null:k))).filter(Boolean);
    const list='mail:list:'+(role?auth.destination:to);
    const entries=all||recipients.length?await this.db.get(list)||[]:null;
    const writes=[this.db.put('mail:seq',id),
      this.db.put(sender,[...history,{id,at,nonce,code,all}].slice(-limit))];
    if(entries){
      const msg={id,at,from:auth.as,to,line:line.trim()};
      // New seats and blocked installations never gain old private letters.
      if(role)msg.targets=recipients;
      writes.push(this.db.put(list,[...entries,msg].slice(-limit)));
    }
    await Promise.all(writes);
    if(all){
      // One wake-up is enough for multiple announcements. Use bounded alarm
      // batches so large lists never hold up inbox reads or the sender.
      await this.db.put(job,{id,from:auth.as});await this.db.setAlarm(at+100);
    }else if(recipients.length){
      this.ctx.waitUntil(this.wake(recipients.map(k=>bell+k),auth.as,id));
    }
    return json({sent:true,id,at});
  }
  async wake(keys,from,id){
    const pair=await this.db.get(vapid);
    if(!pair)return;
    await Promise.allSettled(keys.map(async key=>{
      const code=key.slice(bell.length),sub=await this.db.get(key);
      if(!sub||hidden(await this.db.get(blocks+code),from,id))return;
      if(await this.db.get(endpointOwner+sub.id)!==code)return;
      const status=await this.push.ring(sub.endpoint,pair);
      if(status===410||status===404)await this.ctx.blockConcurrencyWhile(()=>this.disconnect(code,sub.id));
    }));
  }
  async broadcast(){
    const pending=await this.db.get(job);
    if(!pending)return false;
    const page=await this.db.list({prefix:bell,limit:chunk,...(pending.after?{startAfter:pending.after}:{})});
    const keys=[...page.keys()];
    await this.wake(keys,pending.from||'jason',pending.id);
    if((await this.db.get(job))?.id===pending.id){
      if(keys.length<chunk)await this.db.delete(job);
      else{
        await this.db.put(job,{...pending,after:keys.at(-1)});
        await this.db.setAlarm(Date.now()+250);
      }
    }
    return true;
  }
}
