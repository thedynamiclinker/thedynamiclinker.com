// A character belongs to an assignment, never to a display name. An approval
// received out of band authorizes only the installation that asked for it.
// All changes to assignments and devices run under the family object's lock.
import {portrait,address,Trust} from './trust.mjs';
// The original four garden slots are part of the saved world format.
const fixed=['jason','mei','ramya','luna'];
const nameOf=role=>role[0].toUpperCase()+role.slice(1);
const random=()=>crypto.randomUUID().replaceAll('-','');
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const error=(error,status=400)=>reply({error},status);
const forbidden=()=>error('Only the person who invited this character or the organizer can change this assignment.',403);
const conflict=()=>error('This character or contact is already assigned.',409);
const expired=()=>error('This sign-in has ended. Request another from Ancestral.',410);
const url=proof=>'https://ld0.org/ancestral/verify/#'+proof;
const lifetime=15*60000;
export const onDevice=(player,member)=>!!player&&typeof member==='string'&&(player.device===member||Object.hasOwn(player.devices||{},member));

function sender(env,channel){
  if(channel==='email')return !!(env.RESEND_API_KEY&&env.ANCESTRAL_EMAIL_FROM);
  return !!(env.TWILIO_ACCOUNT_SID&&env.TWILIO_AUTH_TOKEN&&env.ANCESTRAL_SMS_FROM);
}
async function deliver(env,channel,to,proof){
  const text='Confirm your Ancestral sign-in within 15 minutes. Only confirm if you just requested it. '+url(proof);
  const email=channel==='email',sid=env.TWILIO_ACCOUNT_SID;
  const destination=email?'https://api.resend.com/emails':'https://api.twilio.com/2010-04-01/Accounts/'+encodeURIComponent(sid)+'/Messages.json';
  const request=email?{
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.RESEND_API_KEY},
    body:JSON.stringify({from:env.ANCESTRAL_EMAIL_FROM,to:[to],subject:'Confirm your Ancestral sign-in',text})
  }:{
    headers:{Authorization:'Basic '+btoa(sid+':'+env.TWILIO_AUTH_TOKEN)},
    body:new URLSearchParams({From:env.ANCESTRAL_SMS_FROM,To:to,Body:text})
  };
  // Provider replies can contain private addresses. Never forward or log them.
  const result=await fetch(destination,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),...request});
  await result.body?.cancel();
  if(!result.ok)throw Error('Delivery unavailable');
}

export async function identity(family,book,data,member){
  const {op}=data,now=Date.now(),db=family.db;
  const owner=member===family.owner,as=family.player(book,member);
  if(op==='identity-check')return reply(as&&onDevice(book.players?.[as],member)?
    {done:true,group:'home',role:as}:{waiting:true});
  const migrating=!book.migratedContacts;
  const records=book.identities??={},players=book.players??={};
  const save=async value=>{await db.put('family',book);return reply(value);};
  // Upgrade only previously assigned contacts. An installed player can
  // keep playing, but an old share link is never a recovery address.
  if(migrating){
    for(const role of new Set([...Object.keys(book.seats),...Object.keys(players),...(book.tablet?['luna']:[])])){
      if(records[role]||role==='jason')continue;
      const seat=book.seats[role],p=players[role],profile=p?.profile;
      records[role]={role,name:profile?.name||nameOf(role),profile,issuer:'jason',from:'Jason',at:0,
        account:p?.account||seat?.account||(role==='luna'&&book.tablet?.account)||random(),
        email:address(seat?.email)?.contact,phone:address(seat?.phone)?.contact,requests:[]};
    }
    for(const offer of Object.values(book.offers||{})){
      const row=records[offer.role],sponsor=family.player(book,offer.issuer);
      if(!row||!offer.guest||!sponsor||sponsor===offer.role||!records[sponsor])continue;
      row.issuer=records[sponsor].account;
      row.from=records[sponsor].name;
    }
    book.migratedContacts=true;
    delete book.offers;
  }
  const issuer=owner?'jason':as?(onDevice(players[as],member)?players[as].account:
    book.seats[as]?.account||(as==='luna'&&book.tablet?.account)||'legacy-'+as):await db.get('trust:device:'+member);
  const entries=()=>Object.values(records);
  const canEdit=row=>owner||!!issuer&&row.issuer===issuer;
  // No arbitrary login contact, sponsor or player id ever comes from a
  // confirmation. Pending approvals expire even across restarts.
  for(const row of entries())row.requests=row.requests.filter(q=>q.until>now);
  if(op==='identity-request'){
    const dest=address(data.contact);
    if(!dest)return error('Enter an email address or a mobile number with country code.');
    if(issuer)return error('Sign out on this device first.',409);
    const channel=dest.channel,field=channel==='sms'?'phone':'email';
    const relay=!sender(family.env,channel);
    const waiting={waiting:true,relay};
    const matches=entries().filter(r=>r[field]?.toLowerCase()===dest.contact.toLowerCase());
    const row=matches.length===1?matches[0]:null;
    // Limit both sources and addresses, including misses. Bound this list
    // independently of the number of characters. Never persist an unknown address.
    const contact=await family.digest('contact:'+dest.contact.toLowerCase());
    const attempts=(await db.get('login:recent')||[]).filter(a=>now-a.at<lifetime);
    if(attempts.filter(a=>a.source===data.source&&now-a.at<60000).length>=12)
      return error('Please wait a minute before trying again.',429);
    const repeats=attempts.filter(a=>a.contact===contact);
    await db.put('login:recent',[...attempts.slice(-255),{contact,at:now,source:data.source}]);
    if(repeats.length>=6)return reply(waiting);
    for(const r of entries())r.requests=r.requests.filter(q=>q.device!==member);
    if(!row)return save(waiting);
    const proof=random()+random(),hash=await family.digest(proof);
    const q={device:member,field,until:now+lifetime,hash};
    if(relay)q.relay=proof;
    row.requests=[...row.requests.slice(-5),q];
    const result=await save(waiting);
    if(!relay){
      // Dispatch outside the lock. A temporary provider outage can be
      // recovered by the original inviter using the same addressed draft.
      family.ctx.waitUntil(deliver(family.env,channel,row[field],proof).catch(()=>
        family.ctx.blockConcurrencyWhile(async()=>{
          const latest=await db.get('family');
          const pending=latest?.identities?.[row.role]?.requests.find(p=>p.hash===hash);
          if(pending&&pending.until>Date.now()){
            pending.relay=proof;
            await db.put('family',latest);
          }
        })));
    }
    return result;
  }
  if(op==='identity-confirm'){
    const row=entries().find(r=>r.requests.some(q=>q.hash===member));
    if(!row)return expired();
    const {device,field}=row.requests.find(q=>q.hash===member);
    if(family.player(book,device)||await db.get('trust:device:'+device))return expired();
    const role=row.role;
    let p=players[role];
    if(!p){
      const slot=fixed.includes(role)?fixed.indexOf(role):
        Array.from({length:24},(_,i)=>4+i).find(i=>!Object.values(players).some(p=>p.slot===i));
      if(slot===undefined)return error('The organizer needs to remove an unused player.',409);
      p=players[role]={account:row.account,slot,since:book.seq,...(row.profile?{profile:row.profile}:{})};
    }
    // New devices use the same account and yard. No periodic re-verification.
    const devices=p.devices??={};
    if(Object.keys(devices).length>=32)return error('Sign out on an old device before adding another.',409);
    devices[device]=field;
    row.requests=row.requests.filter(q=>q.device!==device);
    return save({confirmed:true});
  }
  if(op==='identity-logout'){
    await family.foos.unregister(member);
    for(const row of entries())row.requests=row.requests.filter(q=>q.device!==member);
    const p=players[as];
    if(onDevice(p,member)){
      if(p.device===member)delete p.device;
      if(p.devices)delete p.devices[member];
      if(family.online[as]?.device===member)family.disconnect(as);
      if(!family.gameDevices(book,as).length)family.foos.retire(as);
    }
    if(book.tablet?.device===member)await family.detachTablet(book);
    return save({removed:true});
  }
  if(!issuer)return error('An invited player is required.',403);
  if(op==='identity-list'){
    if(migrating)await db.put('family',book);
    return reply({assignments:entries().filter(canEdit).map(row=>{
      const {role,name,phone,email,from}=row,p=players[role];
      // Automatic delivery never exposes approval URLs. For manual
      // delivery, only the assigning account can address the message.
      const requests=row.issuer===issuer?row.requests.filter(q=>q.relay).map(q=>({
        contact:row[q.field],url:url(q.relay),at:q.until-lifetime
      })):[];
      return {role,name,from,phone,email,active:!!(p?.device||Object.keys(p?.devices||{}).length||book.seats[role]?.devices.length||role==='luna'&&book.tablet),requests};
    })});
  }
  let role=data.role??'';
  if(typeof role!=='string'||role&&!fixed.includes(role)&&!/^p[0-9a-f]{12}$/.test(role))
    return error('Choose a character.');
  const known=records[role];
  if(op==='identity-revoke'){
    if(!known||!canEdit(known))return forbidden();
    // Leave unrelated players intact. A replacement must never inherit
    // sponsorship of people invited by the previous account.
    for(const child of entries())if(child.issuer===known.account){
      if(!players[child.role])delete records[child.role];
      else {child.issuer='jason';child.from='Jason';child.requests=[];}
    }
    if(book.seats[role]){
      await new Trust(family,book).revoke(book.seats[role].account||'legacy-'+role,role);
    }
    if(role==='luna'&&book.tablet)await family.detachTablet(book);
    if(players[role])family.clearPlayer(book,role);
    delete records[role];
    return save({removed:true});
  }
  if(op!=='identity-assign')return error('Unknown sign-in action.');
  const phone=data.phone?address(data.phone):null,email=data.email?address(data.email):null;
  if((data.phone&&phone?.channel!=='sms')||(data.email&&email?.channel!=='email')||(!phone&&!email))
    return error('Use a valid email address or mobile number with country code.');
  let profile,ref;
  if(!role){
    if(typeof data.ref!=='string'||!/^[0-9a-f]{32}$/.test(data.ref))return error('Choose the character again.');
    ref=data.ref;
    const existing=entries().find(r=>r.issuer===issuer&&r.ref===ref);
    role=existing?.role||'p'+random().slice(0,12);
    profile=portrait(data.profile);
    if(!profile)return error('Choose a character with a name and a portrait.');
    delete profile.history;
  }
  const row=records[role];
  if(role==='jason'||role===as||row&&!canEdit(row))return forbidden();
  if(!row){
    // Existing installations keep their places. A sponsor cannot take
    // over someone already playing by creating a second assignment.
    if((players[role]||book.seats[role]||role==='luna'&&book.tablet)&&!owner)return conflict();
    if(!fixed.includes(role)&&!profile&&!(owner&&players[role]?.profile))return forbidden();
    if(!fixed.includes(role)&&!players[role]&&
       new Set([...Object.keys(players),...Object.keys(records)].filter(k=>k.startsWith('p'))).size>=24)
      return error('Remove an unused player before inviting another.',409);
  }
  const contacts=[phone,email].filter(Boolean);
  for(const d of contacts){
    for(const other of [...entries(),...Object.values(book.seats)]){
      if(other===row||other===book.seats[role])continue;
      if([other.email,other.phone].some(v=>address(v)?.canonical===d.canonical))return conflict();
    }
  }
  const from=as?(players[as]?.profile?.name||nameOf(as)):(await db.get('trust:profile:'+issuer))?.name||'Inviter';
  const card=row||{role,ref,profile:profile||players[role]?.profile,issuer,from,at:now,
    account:players[role]?.account||random(),requests:[]};
  card.name=card.profile?.name||nameOf(role);
  for(const field of ['phone','email']){
    const value=(field==='phone'?phone:email)?.contact;
    if(card[field]===value)continue;
    card.requests=card.requests.filter(q=>q.field!==field);
    const devices=players[role]?.devices||{};
    for(const [id,method] of Object.entries(devices))if(method===field){
      await family.foos.unregister(id);
      if(family.online[role]?.device===id)family.disconnect(role);
      delete devices[id];
    }
    card[field]=value;
  }
  records[role]=card;
  if(!family.gameDevices(book,role).length)family.foos.retire(role);
  return save({role,name:card.name,group:'home',host:as});
}
