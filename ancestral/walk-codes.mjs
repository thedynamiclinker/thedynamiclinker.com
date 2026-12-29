// A short-lived directory in its own Durable Object. Only the public worker
// can reach /walk-index. Devices never receive the internal reservation ID.
const minute=60000;
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const unavailable=()=>reply({error:'Check the code or ask for a new one.'},410);
const busy=()=>reply({error:'Too many tries. Wait a minute and try again.'},429);
const post=(object,path,data)=>object.fetch('https://porch.local/'+path,{method:'POST',body:JSON.stringify(data)});

export async function walkRoute(env,data,source){
  const {id,op,key,code}=data;
  const directory=env.ANCESTRAL_PORCH.getByName('walk-codes:v1');
  const room=(id,fields)=>post(env.ANCESTRAL_PORCH.getByName(id),'',fields);
  if(op==='walk-preview'||op==='knock'){
    if(typeof code!=='string'||!/^\d{6}$/.test(code))return reply({error:'Enter all six digits.'},400);
    const match=await post(directory,'walk-index',{op,code,source});
    if(!match.ok)return match;
    const {target,reservation}=await match.json();
    if(target==='family:v1'){
      if(op!=='walk-preview')return unavailable();
      const member=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))),n=>n.toString(16).padStart(2,'0')).join('');
      return post(env.ANCESTRAL_PORCH.getByName(target),'play',{op:'play-preview',claim:reservation,member});
    }
    if(!/^[a-f0-9]{32}$/.test(target))return unavailable();
    if(op==='knock'&&target!==id)return unavailable();
    return room(target,{op,id:target,key,reservation});
  }
  // Verify ownership in the room before allocating a code. A link invitation
  // remains usable if the code service is at capacity.
  const result=await room(id,data);
  if(!result.ok)return result;
  const {reservation,until}=await result.json();
  if(!reservation)return unavailable();
  try{
    const assigned=await post(directory,'walk-index',{op:'issue',target:id,reservation,until,source});
    if(assigned.ok||op==='walk-code')return assigned;
  }catch{
    if(op==='walk-code')return reply({error:'Couldn’t create a code. Try again.'},503);
  }
  return reply({state:'waiting'});
}

// Guests see the cast before they knock. A typo cannot reserve the seat.
// The guest has to use the same key for both steps. The regular host
// confirmation is still required before the garden or any letters are shared.
export function preview(room,data,member,db,now){
  const walk=room.walk;
  if(!walk||walk.until<=now||walk.reservation!==data.reservation)return unavailable();
  if(room.keys[0]===member)return reply({error:'This is your own invitation.'},409);
  if(data.op==='knock')return walk.guests.includes(member)?null:unavailable();
  if(!walk.guests.includes(member)){
    walk.guests=[...walk.guests.slice(-3),member];
    db.put('room',room);
  }
  return reply({id:data.id,as:room.names[1],other:room.names[0]});
}

export function reserve(room,db,now){
  if(!room.walk||room.walk.until<=now){
    room.walk={reservation:crypto.randomUUID(),until:Math.min(now+10*minute,room.expires),guests:[]};
    db.put('room',room);
  }
  return reply({reservation:room.walk.reservation,until:room.walk.until});
}

// A bounded rolling minute of attempts, grouped by a hash of the edge-supplied
// source. Count both lookup and direct knock requests, even after a restart.
// Only the worker forwards a source or writes reservations to this object.
export async function walkIndex(db,data){
  const now=Date.now(),saved=await db.get('walkIndex');
  if(!data&&!saved)return false;
  const rows=(saved?.rows||[]).filter(row=>row.until>now);
  const tries=(saved?.tries||[]).filter(row=>row.until>now);
  async function save(){
    if(!rows.length&&!tries.length)return db.delete('walkIndex');
    const next=Math.min(...rows.map(row=>row.until),...tries.map(row=>row.until));
    await db.put('walkIndex',{rows,tries});
    await db.setAlarm(next);
  }
  if(!data){await save();return true;}
  const {op,source,target,reservation,until}=data;
  const issue=op==='issue';
  // The family worker verifies a linked sender before issuing contact
  // invitations. Preserve both ordinary code and lookup limits.
  const batch=issue&&target==='family:v1'&&data.batch===true;
  const limit=batch?24:issue?8:16;
  if(tries.length>=120||tries.filter(t=>t.source===source&&t.issue===issue&&!!t.batch===batch).length>=limit)return busy();
  tries.push({source,issue,batch,until:now+minute});
  if(!issue){
    const row=rows.find(row=>row.code===data.code);
    await save();
    return row?reply({target:row.target,reservation:row.reservation}):unavailable();
  }
  let row=rows.find(row=>row.target===target&&row.reservation===reservation);
  if(!row&&rows.length<256&&until>now){
    let code;
    do code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
    while(rows.some(row=>row.code===code));
    row={target,reservation,until,code};
    rows.push(row);
  }
  await save();
  return row?reply({state:'waiting',code:row.code,until,remainingMs:until-now}):busy();
}
