// A single organizer phone keeps a receive request open. Resolve it once per
// text. Neither a proof nor its destination belongs in a durable outbox.
// The app constructs the message, never an arbitrary body supplied by a client.
const response=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const conflict=()=>response({error:'Another phone is sending sign-in texts.'},409);
export class SignInTexts {
  constructor(){
    this.device=null;
    this.seen=0;
    this.listener=null;
    this.jobs=new Map();
  }
  available(){
    return !!this.device&&(!!this.listener||Date.now()-this.seen<30000);
  }
  pending(){
    const job=[...this.jobs.values()].find(item=>item.payload);
    if(!this.listener||!job)return;
    const {payload}=job;
    delete job.payload;
    clearTimeout(job.timer);
    job.timer=setTimeout(()=>job.finish(false),9000);
    this.listener(payload);
  }
  stop(member){
    if(member!==this.device)return;
    this.listener?.(null);
    for(const job of this.jobs.values())job.finish(false);
    this.device=null;
    this.seen=0;
  }
  cancelMissing(hashes){
    for(const job of this.jobs.values())if(!hashes.has(job.hash))job.finish(false);
  }
  handle(member,data){
    if(data.op==='identity-text-stop'){
      this.stop(member);
      return response({ok:true});
    }
    if(data.op==='identity-text-next'){
      if(member!==this.device){
        if(this.available())return conflict();
        this.stop(this.device);
        this.device=member;
      }
      this.seen=Date.now();
      // Register while serialized, then wait outside the family lock.
      this.listener?.(null);
      const wait=new Promise(resolve=>{
        const timer=setTimeout(()=>done(null),18000);
        const done=job=>{
          clearTimeout(timer);
          this.listener=null;
          resolve(job);
        };
        this.listener=done;
        this.pending();
      });
      return async()=>response({job:await wait});
    }
    if(data.op==='identity-text-result'){
      if(this.device!==member)return conflict();
      const record=this.jobs.get(data.job);
      if(!record||record.payload||typeof data.sent!=='boolean')return response({error:'Text expired.'},410);
      this.seen=Date.now();
      record.finish(data.sent);
      return response({ok:true});
    }
    return response({error:'Unknown text action.'},400);
  }
  send(to,proof,hash){
    if(!this.available())return Promise.resolve(false);
    const id=crypto.randomUUID().replaceAll('-','');
    return new Promise(resolve=>{
      const finish=sent=>{
        clearTimeout(item.timer);
        this.jobs.delete(id);
        resolve(sent);
      };
      const item={hash,payload:{to,id,proof},finish,timer:setTimeout(()=>finish(false),3500)};
      this.jobs.set(id,item);
      this.pending();
    });
  }
}
