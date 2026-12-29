// One shared household. An invitation grants play only, never a family
// key, a mail identity, a trusted account or an organizer assignment.
import {portrait} from './trust.mjs';
const names={jason:'Jason',mei:'Mei',ramya:'Ramya',luna:'Luna'};
const target='family:v1',group='home';
const send=(env,name,path,fields)=>env.ANCESTRAL_PORCH.getByName(name).fetch('https://porch.local/'+path,{method:'POST',body:JSON.stringify(fields)});
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const fail=(error='This invitation has expired. Ask for a new one.',status=410)=>reply({error},status);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
const codeLifetime=10*60000,linkLifetime=24*60*60000;

export async function playRoute(env,data,digest,source){
  const {op,key,code,claim}=data,member=await digest(key);
  if(data.group&&data.group!==group)return fail();
  const index=fields=>send(env,'walk-codes:v1','walk-index',{...fields,source});
  const play=fields=>send(env,target,'play',{op,member,...fields});
  if(op==='play-offer'||op==='play-contact'){
    const batch=op==='play-contact';
    const fields={role:data.role,profile:data.profile,...(batch?{contact:data.contact,linked:data.linked}:{})};
    const result=await play(fields);
    if(!result.ok)return result;
    const first=await result.json();
    if(first.joined)return reply(first);
    const {reservation,until}=first;
    const assigned=await index({op:'issue',target,reservation,until,batch});
    if(!assigned.ok)return assigned;
    // Avoid canceling a working invitation or reserving a player slot
    // when the code directory is busy. Recheck eligibility on commit.
    const issued=await play({...fields,reservation,until});
    if(!issued.ok)return issued;
    const ticket=await issued.json();
    if(ticket.joined)return reply(ticket);
    const {claim,role,host}=ticket;
    const {code,remainingMs}=await assigned.json();
    return reply({code,remainingMs,linkRemainingMs:remainingMs+linkLifetime-codeLifetime,group,role,claim,host});
  }
  if(op==='play-join'){
    if(typeof code!=='string'||!/^\d{6}$/.test(code))return fail();
    const match=await index({op:'knock',code});
    if(!match.ok)return match;
    const row=await match.json();
    if(row.target!==target)return fail();
    return play({claim,reservation:row.reservation});
  }else if(!['play-link','play-status','play-cancel','play-remove'].includes(op))return fail();
  return play({claim,role:data.role});
}

// All redemptions use the family object's serialized storage. A link and a
// code for the same invitation cannot put two devices in the same seat.
export async function managePlay(family,data){
  const {op,member}=data,db=family.db,now=Date.now();
  const book=await db.get('family')||{id:random(),seats:{},pending:{},letters:[],seq:0,last:{}};
  const save=async value=>{await db.put('family',book);return reply(value);};
  const invited=book.players??={};
  const offers=book.offers??={};
  for(const [k,v] of Object.entries(offers))if(v.until<=now)delete offers[k];
  if(op==='play-offer'||op==='play-contact'){
    const batch=op==='play-contact';
    const from=family.player(book,member);
    if(!from||from==='luna')return fail('Ask a linked adult to invite a player.',403);
    // Contact references are random, issuer-local identifiers. Phone numbers,
    // emails and contact photos never enter the shared household.
    if(batch&&(typeof data.contact!=='string'||!/^[0-9a-f]{32}$/.test(data.contact)||typeof data.linked!=='boolean'))
      return fail('Choose the contact again.',400);
    let role=data.role,card;
    const ref=batch?member+'.'+data.contact:'';
    if(role==='jason')return fail('Jason uses the organizer phone.',409);
    if(typeof role!=='string'||!Object.hasOwn(names,role)){
      card=portrait(data.profile);
      if(!card)return fail('Choose a character with a name and a portrait.',400);
      delete card.history;
      const pending=Object.values(offers).filter(row=>!row.guest&&row.profile&&!invited[row.role]);
      // A phone-book name is not an identity. Two unrelated Alexes, even
      // on one phone, must never receive links to the same player.
      const matches=row=>row.profile&&((ref&&row.ref===ref)||
        (!batch||data.linked&&!row.ref)&&!row.privateContact&&row.profile.name===card.name);
      role=Object.keys(invited).find(k=>matches(invited[k]))||
        pending.find(matches)?.role||'p'+random().slice(0,12);
      if(!invited[role]&&!pending.some(row=>row.role===role)&&Object.values(invited).filter(p=>p.profile).length+pending.length>=24)
        return fail('Remove a player before adding another.',409);
    }
    if(batch){
      if(role===from)return fail('You already play this character.',409);
      if(invited[role]||book.seats[role]?.devices?.length||role==='luna'&&book.tablet)
        return reply({joined:true,role});
    }
    if(!data.reservation)return reply({reservation:random(),until:now+codeLifetime});
    // Keep invitations to different characters independent. Never expose
    // the long-lived link ticket when someone previews the numeric code.
    for(const [key,row] of Object.entries(offers))if(!row.guest&&row.role===role)delete offers[key];
    const claim=random();
    offers[claim]={role,from,issuer:member,reservation:data.reservation,until:data.until+linkLifetime-codeLifetime,...(card?{profile:card}:{}),
      ...(batch?{ref,privateContact:!data.linked}:{})};
    return save({claim,role,host:from});
  }
  if(op==='play-remove'){
    if(member!==family.owner||typeof data.role!=='string')return fail('Check your player list.',403);
    if(data.role==='luna'&&book.tablet)await family.detachTablet(book);
    else if(Object.hasOwn(invited,data.role))family.clearPlayer(book,data.role);
    else return fail('Check your player list.',403);
    return save({removed:true});
  }
  if(typeof data.claim!=='string'||!/^[a-f0-9]{32}$/.test(data.claim))return fail();
  const short=op==='play-preview'||op==='play-join';
  const reservation=op==='play-preview'?data.claim:data.reservation;
  const claim=short?Object.keys(offers).find(k=>offers[k].reservation===reservation):data.claim;
  if(!claim||!Object.hasOwn(offers,claim)||short&&data.claim!==claim&&data.claim!==reservation)return fail();
  const row=offers[claim],sender=member===row.issuer;
  const {from,role,profile}=row;
  if(role==='jason'||!row.issuer||!row.guest&&family.player(book,row.issuer)!==from)return fail();
  if(op==='play-status'){
    if(!sender&&member!==row.guest)return fail();
    return reply({requested:!!row.guest,done:!!row.guest});
  }
  if(op==='play-cancel'){
    if(!sender||row.guest)return fail();
    delete offers[claim];
    return save({cancelled:true});
  }
  const detail={group,role,name:names[role]||profile.name,from,claim:data.claim};
  if(row.guest){
    if(row.guest!==member||family.player(book,member)!==role)return fail();
    return reply(op==='play-preview'?{...detail,play:true}:{...detail,done:true});
  }
  if(sender||member===family.owner)return fail('Open this invitation on the other device.',409);
  if(op==='play-preview')return reply({...detail,play:true});
  if(op!=='play-join'&&op!=='play-link')return fail();
  if(family.playDevice(book,member,role)||Object.values(book.seats).some(seat=>seat.devices.includes(member))||
      await db.get('trust:device:'+member))
    return fail('Choose a separate player device.',409);
  const previous=role==='luna'?book.tablet:invited[role];
  if(previous?.device===member){
    if(profile)previous.profile=profile;
  }else if(role==='luna'){
    await family.detachTablet(book,claim);
    book.tablet={id:claim,owner:family.owner,device:member,account:random()};
  }else{
    const slot=previous?.slot??(Object.hasOwn(names,role)?Object.keys(names).indexOf(role):
      Array.from({length:24},(_,i)=>i+4).find(i=>!Object.values(invited).some(p=>p.slot===i)));
    if(slot===undefined)return fail('Remove a player before adding another.',409);
    if(previous)family.clearPlayer(book,role,claim);
    invited[role]={device:member,account:random(),slot,since:book.seq,...(profile?{profile}:{}),
      ...(profile&&row.ref?{ref:row.ref,privateContact:row.privateContact}:{})};
  }
  for(const [key,prior] of Object.entries(offers))if(key!==claim&&prior.role===role)delete offers[key];
  row.guest=member;
  return save({...detail,done:true});
}
