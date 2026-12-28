// Runs under the existing family object's lock. The pair record is never
// part of a household snapshot, the organizer's graph, or the mail feed.
const ok=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const fail=(error,status=409)=>ok({error},status);
const random=()=>crypto.randomUUID();
const personal=id=>'flowers:'+id;
const pair=(a,b)=>'pair:'+ [a,b].sort().join(':');
const stages={flowers:['friends','dating'],ring:['dating','engaged'],wedding:['engaged','married']};
const labels={jason:'Jason',mei:'Mei',ramya:'Ramya'};

export async function forgetVows(db,id){
  const keys=await db.list({prefix:'pair:'});
  await Promise.all([db.delete(personal(id)),...[...keys.keys()].filter(k=>k.split(':').slice(1).includes(id)).map(k=>db.delete(k))]);
}

async function contacts(trust,actor){
  const people=new Map(),seats=new Map([['jason','jason']]);
  for(const as of ['mei','ramya']){
    const seat=trust.book.seats[as];
    if(seat?.devices.length)seats.set(seat.account||'legacy-'+as,as);
  }
  if(seats.has(actor.id))for(const [id,as] of seats)people.set(id,as);
  for(const row of await trust.rows()){
    if(row.status!=='claimed'||!row.device)continue;
    if(row.issuer===actor.id)people.set(row.person,seats.get(row.person)||row.person);
    if(row.person===actor.id)people.set(row.issuer,seats.get(row.issuer)||row.issuer);
  }
  people.delete(actor.id);
  const enabled=[];
  for(const [id,as] of people){
    const entry=await trust.db.get(personal(id));
    if(!entry)continue;
    const name=labels[as]||(await trust.db.get('trust:profile:'+id))?.name;
    if(name)enabled.push({id,as,name,title:entry.title});
  }
  return enabled;
}
function state(row,now){
  const value=row||{stage:'friends',rev:0};
  if(value.pending?.until<=now){delete value.pending;value.rev++;}
  return value;
}
export async function vows(trust,actor,data){
  if(!actor)return fail('Link your invitation first.',403);
  const {db}=trust,{id,as,name}=actor,{action,peer,kind}=data,now=Date.now();
  let mine=await db.get(personal(id)),event;
  if(action==='disable'){
    await forgetVows(db,id);mine=null;
  }else if(action==='enable'){
    if(data.adult!==true||!['Partner','Girlfriend','Boyfriend'].includes(data.title))return fail('Adults only. Choose a title.',400);
    mine={...mine,title:data.title};
    await db.put(personal(id),mine);
  }
  const me={id,as,name,enabled:!!mine,title:mine?.title||'Partner'};
  if(!mine)return action&&action!=='disable'?fail('Choose to participate first.',403):ok({me,peers:[]});
  const peers=await contacts(trust,actor);
  if(action&&action!=='enable'){
    const other=peers.find(p=>p.id===peer);
    if(!other)return fail('That account is unavailable.',403);
    const key=pair(id,peer),row=state(await db.get(key),now),pending=row.pending;
    if(data.rev!==row.rev)return fail('Something changed. Refresh before deciding.');
    if(action==='offer'){
      if(pending)return fail('Answer or withdraw the current invitation first.');
      if(kind==='night'){
        if(row.stage==='friends'||!['none',id,peer].includes(data.carrier))return fail('Choose the same story together.');
      }else if(!Object.hasOwn(stages,kind)||row.stage!==stages[kind][0])return fail('This invitation is out of order.');
      row.pending={id:random(),from:id,kind,carrier:kind==='night'?data.carrier:'none',
        until:now+(kind==='night'?15*60000:7*86400000)};
    }else if(action==='end'){
      row.stage='friends';delete row.pending;delete row.marriedAt;delete row.eveningAt;
    }else{
      if(!pending||data.request!==pending.id)return fail('This invitation is no longer open.');
      if(action==='cancel'?id!==pending.from:!['accept','decline'].includes(action)||id===pending.from)
        return fail('Only the person asked can answer.',403);
      event={kind:pending.kind,accepted:action==='accept'};
      if(event.accepted){
        if(pending.kind==='night'){
          if(data.carrier!==pending.carrier)return fail('Both players need to agree to the same possibility.');
          row.eveningAt=now;
          // One draw per accepted invitation. No period data is sent here.
          if(pending.carrier!=='none'&&crypto.getRandomValues(new Uint8Array(1))[0]<64){
            const carrier=pending.carrier,partner=carrier===id?other:me;
            const arrivals=row.arrivals??={};
            arrivals[carrier]=[...(arrivals[carrier]||[]),{id:pending.id,at:now,partner:partner.name}].slice(-12);
          }
        }else{
          row.stage=stages[pending.kind][1];
          if(row.stage==='married')row.marriedAt=now;
        }
      }
      delete row.pending;
    }
    row.rev++;
    await db.put(key,row);
  }
  const arrivals=[];
  for(const person of peers){
    const row=state(await db.get(pair(id,person.id)),now);
    Object.assign(person,{stage:row.stage,rev:row.rev,pending:row.pending,marriedAt:row.marriedAt});
    if(row.eveningAt>now-12*3600000)person.eveningAt=row.eveningAt;
    if(row.arrivals?.[id])arrivals.push(...row.arrivals[id]);
  }
  return ok({me,peers,event,arrivals});
}
