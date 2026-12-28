// Mail lives independently of the live porch. An installation's public
// code is an address only. Knowledge of it never opens the mailbox.
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(error,status=400)=>json({error},status);
const roles=['jason','ramya','mei'],limit=32,chunk=24;
const bell='mail:bell:',job='mail:wake',vapid='mail:vapid';
export const mailCode=async(member,digest)=>(await digest('ancestral-mail:v1:'+member)).slice(0,16);

export async function mailRoute(env,data,digest){
  const {op,to,line,nonce,since,onlyCount,endpoint}=data;
  if(!['mail-sync','mail-send','mail-key','mail-bell'].includes(op))return fail('Unknown mail action.');
  const request=(name,path,value)=>env.ANCESTRAL_PORCH.getByName(name).fetch('https://porch.local/'+path,{
    method:'POST',body:JSON.stringify(value)
  });
  const member=await digest(data.key),code=await mailCode(member,digest);
  // Explicitly build a new request. Roles, addresses and permissions must
  // come from the linked devices, even when a player changes story avatars.
  let auth={};
  if(op==='mail-sync'||op==='mail-send'){
    const res=await request('family:v1','mail-authority',{member,to:op==='mail-send'?to:null});
    if(!res.ok)return fail('Could not check your family key.',503);
    auth=await res.json();
  }
  return request('mail:v1','mail',{op,auth,code,to,line,nonce,since,onlyCount,endpoint});
}

export class Mail {
  constructor(ctx,push){this.ctx=ctx;this.db=ctx.storage;this.push=push;}
  async handle(data){
    const {op,code,endpoint}=data,db=this.db;
    if(op==='mail-send')return this.send(data);
    if(op==='mail-sync')return this.sync(data);
    if(op==='mail-key'){
      let pair=await db.get(vapid);
      if(!pair){pair=await this.push.pushKey();await db.put(vapid,pair);}
      return json({public:pair.public});
    }
    if(op==='mail-bell'){
      if(endpoint===null)await db.delete(bell+code);
      else{
        if(!this.push.pushAddress(endpoint)||!await db.get(vapid))return fail('Check the browser notification subscription.');
        await db.put(bell+code,endpoint);
      }
      return json({bell:endpoint!==null});
    }
    return fail('Unknown mail action.');
  }
  async sync({auth,code,since,onlyCount}){
    if(since!==undefined&&(!Number.isSafeInteger(since)||since<0))return fail('Check the last read message.');
    const lists=['all',code];
    if(auth.group)lists.push(auth.group);
    const messages=(await Promise.all(lists.map(k=>this.db.get('mail:list:'+k))))
      .flat().filter(msg=>msg&&(!msg.targets||msg.targets.includes(code)))
      .sort((a,b)=>a.id-b.id).slice(-limit);
    const fresh=messages.filter(msg=>msg.id>(since||0));
    const count={seq:messages.at(-1)?.id||0,unread:fresh.length};
    if(onlyCount===true)return json(count);
    if(!await this.db.get('mail:known:'+code))await this.db.put('mail:known:'+code,true);
    return json({...count,code,as:auth.as||'',owner:!!auth.owner,people:auth.people||[],
      bell:!!await this.db.get(bell+code),
      entries:fresh.map(({id,at,from,to,line})=>({id,at,from,to,line}))});
  }
  async send({auth,code,to,line,nonce}){
    if(!auth.as)return fail('Sign in with a family key to send mail.',403);
    const role=roles.includes(to),all=to==='all';
    if(!role&&!auth.owner)return fail('Only the organizer can send announcements.',403);
    if(typeof to!=='string'||(!role&&!all&&!/^[0-9a-f]{16}$/.test(to)))return fail('Check the mailbox code.');
    if(typeof nonce!=='string'||!/^[0-9a-f]{24}$/.test(nonce))return fail('Missing message number.');
    if(typeof line!=='string'||!line.trim()||line.length>640||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(line))
      return fail('Write a message of up to 640 characters.');
    if(role&&!auth.destination)return fail('That person needs to link a device first.',404);
    if(!role&&!all&&!await this.db.get('mail:known:'+to))return fail('Mailbox not found. Check their code.',404);
    const at=Date.now(),sender='mail:sent:'+auth.group,history=await this.db.get(sender)||[];
    const previous=history.find(m=>m.nonce===nonce&&m.code===code);
    if(previous)return json({sent:true,id:previous.id,at:previous.at});
    if(at-history.at(-1)?.at<1000||all&&history.some(m=>m.all&&at-m.at<30000))
      return fail('Please wait before sending again.',429);
    const id=(await this.db.get('mail:seq')||0)+1;
    const list='mail:list:'+(role?auth.destination:to);
    const entries=await this.db.get(list)||[];
    // Only seats held at send time receive the message. A new assignment
    // has a new group even if the same phone is subsequently re-invited.
    const msg={id,at,from:auth.as,to,line:line.trim()};
    if(role)msg.targets=auth.targets;
    await Promise.all([
      this.db.put('mail:seq',id),this.db.put(list,[...entries,msg].slice(-limit)),
      this.db.put(sender,[...history,{id,at,nonce,code,all}].slice(-limit))
    ]);
    if(all){
      // One wake-up is enough for multiple announcements. Use bounded alarm
      // batches so large lists never hold up inbox reads or the sender.
      await this.db.put(job,{id});await this.db.setAlarm(at+100);
    }else{
      const keys=role?auth.targets:[to];
      this.ctx.waitUntil(this.wake(keys.map(k=>bell+k)));
    }
    return json({sent:true,id,at});
  }
  async wake(keys){
    const pair=await this.db.get(vapid);
    if(!pair)return;
    await Promise.allSettled(keys.map(async key=>{
      const endpoint=await this.db.get(key);
      if(!endpoint)return;
      const status=await this.push.ring(endpoint,pair);
      if((status===410||status===404)&&await this.db.get(key)===endpoint)await this.db.delete(key);
    }));
  }
  async broadcast(){
    const pending=await this.db.get(job);
    if(!pending)return false;
    const page=await this.db.list({prefix:bell,limit:chunk,...(pending.after?{startAfter:pending.after}:{})});
    const keys=[...page.keys()];
    await this.wake(keys);
    if((await this.db.get(job))?.id===pending.id){
      if(keys.length<chunk)await this.db.delete(job);
      else{
        await this.db.put(job,{id:pending.id,after:keys.at(-1)});
        await this.db.setAlarm(Date.now()+250);
      }
    }
    return true;
  }
}
