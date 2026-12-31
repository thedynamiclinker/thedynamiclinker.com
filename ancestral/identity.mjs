// A character belongs to an assignment, never to a display name. An approval
// received out of band authorizes only the installation that asked for it.
// All changes to assignments and devices run under the family object's lock.
import {portrait,address,Trust} from './trust.mjs';
// The original four garden slots are part of the saved world format.
const fixed=['jason','mei','ramya','luna'];
// An optional public cast slug is a display association only. It never
// grants a role or substitutes for the private assignment or account id.
const castSlug=id=>typeof id==='string'&&/^[a-z][a-z0-9_-]{0,47}$/.test(id)&&
  !fixed.includes(id)&&!/^(?:contact|person|user|player|phone|local|device)(?:[-_]|$)|^p[0-9a-f]{12}$|[0-9a-f]{16}|[0-9]{7}/.test(id)&&
  !['constructor','prototype'].includes(id);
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

// These digests match the two reserved organizer addresses. Knowing either
// address (or its digest) is never proof of control. Neither the addresses
// nor a password need to be bundled in a client. Worker settings can replace
// either destination independently. A configured override fails closed.
const organizerDigest={
  email:'8079606beade1acb6944a9e8d1cacbb265342ff689ae60ec37d45f3de283487e',
  sms:'b5fc428475d17e72f70b6d1c46ac606fd012d270dc6cd3c9249a419cd5f5d902'
};
function contactAddress(value){
  if(typeof value!=='string')return;
  if(!value.includes('@')){
    value=value.replace(/[ \t().-]/g,'');
    if(/^\d{10}$/.test(value))value='+1'+value;
    else if(/^1\d{10}$/.test(value))value='+'+value;
  }
  return address(value);
}
// Gmail aliases have one delivery address. For other providers, never
// assume a +suffix goes to the same person. Keep the existing, stricter
// collision check at assignment time even when sharing is requested.
const sameAddress=(a,b)=>!!a&&!!b&&(a.contact.toLowerCase()===b.contact.toLowerCase()||
  a.canonical.endsWith('@gmail.com')&&a.canonical===b.canonical);
async function reserved(family,dest){
  const {channel,canonical}=dest;
  const override=channel==='sms'?family.env.ANCESTRAL_OWNER_PHONE:family.env.ANCESTRAL_OWNER_EMAIL;
  if(override!==undefined){
    const target=contactAddress(override);
    return target?.channel===channel&&target.canonical===canonical?target.contact:null;
  }
  // The default Gmail address has no aliases. Send ONLY to the registered
  // destination, including when entered with dots, case or a plus suffix.
  return await family.digest('ancestral:organizer:'+canonical)===organizerDigest[channel]?canonical:null;
}

export function sender(env,channel){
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
  const owner=family.isOwner(book,member),as=family.player(book,member);
  const migrating=!book.migratedContacts,v2=data.version===2;
  const records=book.identities??={},players=book.players??={};
  // Never create an assignable Jason record. Organizer devices do not count
  // as guest seats, and cannot be edited or delegated by a sponsor.
  const root=book.organizer??={requests:[],devices:{}};
  const all=()=>[root,...Object.values(records)];
  const waiting=(relay,channel)=>({waiting:true,relay,...(v2?{delivery:relay?'sponsor':channel}:{})});
  if(op==='identity-check'){
    if(owner||as&&onDevice(players[as],member))return reply({done:true,group:'home',role:as});
    if(!v2)return reply({waiting:true});
    for(const row of all()){
      const q=row.requests.find(q=>q.device===member&&q.until>now);
      if(!q)continue;
      if(q.relay&&row===root&&!family.ownerDevices(book).length)
        return error('Delivery failed. Try the other sign-in method.',503);
      return reply(waiting(!!q.relay,q.field==='phone'?'sms':'email'));
    }
    return expired();
  }
  const save=async value=>{await db.put('family',book);return reply(value);};
  // Upgrade only previously assigned contacts. An installed player can
  // keep playing, but an old share link is never a recovery address.
  if(migrating){
    for(const role of new Set([...Object.keys(book.seats),...Object.keys(players),...(book.tablet?['luna']:[])])){
      if(records[role]||role==='jason')continue;
      const seat=book.seats[role],p=players[role],profile=p?.profile;
      records[role]={role,name:profile?.name||nameOf(role),profile,issuer:'jason',from:'Jason',at:0,
        account:p?.account||seat?.account||(role==='luna'&&book.tablet?.account)||random(),
        email:contactAddress(seat?.email)?.contact,phone:contactAddress(seat?.phone)?.contact,requests:[]};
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
  const matchesFor=(field,dest)=>entries().filter(r=>sameAddress(contactAddress(r[field]),dest));
  async function sharing(row){
    const result=row.profile?.castId?{castId:row.profile.castId}:{};
    for(const field of ['email','phone']){
      const dest=contactAddress(row[field]);
      if(dest&&(matchesFor(field,dest).length>1||await reserved(family,dest)))
        result[field==='email'?'sharedEmail':'sharedPhone']=true;
    }
    return result;
  }
  // Editing a grant invalidates pending choices, including those stored
  // on another account's original request. No fallback to a different role.
  function invalidate(role,field,dest){
    for(const row of all())row.requests=row.requests.filter(q=>
      field&&q.field!==field||!(row.role===role||q.choices?.some(c=>c.role===role)||
        dest&&sameAddress(contactAddress(row===root?q.contact:row[q.field]),dest)));
  }
  // No arbitrary login contact, sponsor or player id ever comes from a
  // confirmation. Pending approvals expire even across restarts.
  for(const row of all())row.requests=row.requests.filter(q=>q.until>now);
  if(op==='identity-request'){
    const dest=contactAddress(data.contact);
    if(!dest)return error('Enter an email address or a mobile number with country code.');
    if(issuer)return error('Sign out on this device first.',409);
    const channel=dest.channel,field=channel==='sms'?'phone':'email';
    const relay=!sender(family.env,channel);
    const result=waiting(relay,channel);
    const organizer=await reserved(family,dest);
    const matches=matchesFor(field,dest);
    const row=organizer?root:matches[0];
    // Limit both sources and addresses, including misses. Bound this list
    // independently of the number of characters. Never persist an unknown address.
    const contact=await family.digest('contact:'+dest.canonical);
    const attempts=(await db.get('login:recent')||[]).filter(a=>now-a.at<lifetime);
    if(attempts.filter(a=>a.source===data.source&&now-a.at<60000).length>=12)
      return error('Please wait a minute before trying again.',429);
    const repeats=attempts.filter(a=>a.contact===contact);
    await db.put('login:recent',[...attempts.slice(-255),{contact,at:now,source:data.source}]);
    if(!row&&v2)return error('This '+(field==='email'?'email address':'phone number')+' hasn’t been invited. Ask the person who invited you to add it.',404);
    if(repeats.length>=6)return v2?error('Too many links requested. Wait 15 minutes and try again.',429):reply(result);
    if(organizer&&relay&&!family.ownerDevices(book).length)
      return error('This sign-in method needs a sender. Try the other one.',503);
    for(const r of all())r.requests=r.requests.filter(q=>q.device!==member);
    if(!row)return save(result);
    const proof=random()+random(),hash=await family.digest(proof);
    const q={device:member,field,until:now+lifetime,hash};
    if(organizer){
      q.contact=organizer;
      if(['android','ios','browser'].includes(data.platform))q.platform=data.platform;
    }
    if(matches.length+Number(!!organizer)>1){
      // Opaque, per-request choices. No role names or counts are returned
      // to the unverified installation. The link holder chooses a character.
      q.choices=matches.map(r=>({id:random(),role:r.role,account:r.account}));
      if(organizer)q.choices.push({id:random(),role:'jason',account:'jason'});
    }
    if(relay)q.relay=proof;
    row.requests=[...row.requests.slice(-5),q];
    await db.put('family',book);
    if(!relay){
      // Dispatch outside the lock. A temporary provider outage can be
      // recovered by the original inviter using the same addressed draft.
      family.ctx.waitUntil(deliver(family.env,channel,organizer||row[field],proof).catch(()=>
        family.ctx.blockConcurrencyWhile(async()=>{
          const latest=await db.get('family');
          const entry=organizer?latest?.organizer:latest?.identities?.[row.role];
          const pending=entry?.requests.find(p=>p.hash===hash);
          if(pending&&pending.until>Date.now()){
            pending.relay=proof;
            await db.put('family',latest);
          }
        })));
    }
    return reply(result);
  }
  if(op==='identity-confirm'){
    const source=all().find(r=>r.requests.some(q=>q.hash===member));
    if(!source)return expired();
    const {device,field,contact,platform,choices}=source.requests.find(q=>q.hash===member);
    if(family.player(book,device)||await db.get('trust:device:'+device))return expired();
    const dest=contactAddress(source===root?contact:source[field]);
    if(!dest||source===root&&await reserved(family,dest)!==contact)return expired();
    let row=source;
    if(choices){
      // Validate the original set again on both taps, including account
      // identity if a character was revoked and then issued to someone else.
      for(const item of choices){
        if(item.role==='jason'){
          if(source!==root)return expired();
        }else{
          const r=records[item.role];
          if(r?.account!==item.account||!sameAddress(contactAddress(r[field]),dest))return expired();
        }
      }
      if(data.choice===undefined)return reply({choices:choices.map(({id,role})=>({
        id,name:role==='jason'?'Jason':records[role].name,
        kind:role==='jason'?'organizer':fixed.includes(role)?'family':'player'
      }))});
      const selected=choices.find(c=>c.id===data.choice);
      if(!selected)return expired();
      row=selected.role==='jason'?root:records[selected.role];
    }else if(data.choice!==undefined)return expired();
    if(row===root){
      if(Object.keys(root.devices).length>=32)return error('Sign out on an old device before adding another.',409);
      root.devices[device]={id:random(),method:field,platform,at:now};
      root.requests=root.requests.filter(q=>q.device!==device);
      return save({confirmed:true});
    }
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
    source.requests=source.requests.filter(q=>q.device!==device);
    return save({confirmed:true});
  }
  if(op==='identity-disconnect'||op==='identity-logout'&&owner){
    if(!owner)return forbidden();
    const device=op==='identity-logout'?member:
      Object.keys(root.devices).find(k=>root.devices[k].id===data.device);
    if(!device||device===family.owner)return error('That device cannot be disconnected here.',409);
    if(op==='identity-disconnect'&&device===member)return error('Use Sign out on this device.',409);
    await family.foos.unregister(device);
    delete root.devices[device];
    // Previously exposed manual links must not restore a removed device.
    for(const row of all())row.requests=row.requests.filter(q=>!q.relay||row!==root&&!q.choices);
    if(family.online.jason?.device===device)family.disconnect('jason');
    return save({removed:true});
  }
  if(op==='identity-logout'){
    await family.foos.unregister(member);
    for(const row of all())row.requests=row.requests.filter(q=>q.device!==member);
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
    // Shared links may include a more privileged account. Only an organizer
    // may relay them, even if someone else invited the child character.
    // Show each draft once, on Luna's card when she is one of the choices.
    const drafts=new Map();
    for(const row of all())for(const q of row.requests){
      if(!q.relay||(row===root||q.choices?!owner:row.issuer!==issuer))continue;
      const role=q.choices?.find(c=>c.role==='luna')?.role||q.choices?.[0].role||row.role||'jason';
      if(!drafts.has(role))drafts.set(role,[]);
      drafts.get(role).push({contact:row===root?q.contact:row[q.field],url:url(q.relay),at:q.until-lifetime});
    }
    const assignments=await Promise.all(entries().filter(canEdit).map(async row=>{
      const {role,name,phone,email,from}=row,p=players[role];
      return {role,name,from,phone,email,...await sharing(row),
        active:!!(p?.device||Object.keys(p?.devices||{}).length||book.seats[role]?.devices.length||role==='luna'&&book.tablet),
        requests:drafts.get(role)||[]};
    }));
    if(!owner)return reply({assignments});
    const requests=drafts.get('jason')||[];
    if(requests.length)assignments.push({role:'jason',name:'Jason',active:true,requests});
    const devices=family.ownerDevices(book).map(k=>({
      ...(k===family.owner?{id:'organizer',method:'organizer',at:0}:root.devices[k]),current:k===member
    }));
    return reply({assignments,devices});
  }
  let role=data.role??'';
  if(typeof role!=='string'||role&&!fixed.includes(role)&&!/^p[0-9a-f]{12}$/.test(role))
    return error('Choose a character.');
  const known=records[role];
  if(op==='identity-revoke'){
    if(!known||!canEdit(known))return forbidden();
    invalidate(role);
    // Leave unrelated players intact. A replacement must never inherit
    // sponsorship of people invited by the previous account.
    for(const child of entries())if(child.issuer===known.account){
      invalidate(child.role);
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
  const phone=data.phone?contactAddress(data.phone):null,email=data.email?contactAddress(data.email):null;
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
  const castId=data.profile?.castId;
  if(castId!==undefined){
    if(fixed.includes(role)||!castSlug(castId))return error('Choose a public character.');
    const current=row?.profile?.castId||players[role]?.profile?.castId;
    if(current&&current!==castId||entries().some(r=>r.role!==role&&r.profile?.castId===castId))
      return conflict();
  }
  const contacts=[phone,email].filter(Boolean);
  for(const d of contacts){
    const field=d.channel==='sms'?'phone':'email',rootContact=await reserved(family,d);
    const existing=[...entries(),...Object.values(book.seats)].filter(other=>other!==row&&other!==book.seats[role])
      .map(other=>contactAddress(other[field])).filter(a=>a?.canonical===d.canonical);
    if(!rootContact&&!existing.length)continue;
    if(rootContact&&!sameAddress(contactAddress(rootContact),d)||existing.some(a=>!sameAddress(a,d)))return conflict();
    if(sameAddress(contactAddress(row?.[field]),d))continue;
    // A member may share only the channel this installation verified, never
    // borrow someone else's address or grant organizer access to a child.
    const own=as&&sameAddress(contactAddress(records[as]?.[field]),d)&&
      (players[as]?.devices?.[member]===field||book.seats[as]?.devices?.includes(member));
    if(data.shareContact!==true||!owner&&(rootContact||!own))return conflict();
  }
  const from=as?(players[as]?.profile?.name||nameOf(as)):(await db.get('trust:profile:'+issuer))?.name||'Inviter';
  const card=row||{role,ref,profile:profile||players[role]?.profile,issuer,from,at:now,
    account:players[role]?.account||random(),requests:[]};
  if(castId){
    if(!card.profile)return error('Choose a character with a portrait.');
    card.profile.castId=castId;
    if(players[role]?.profile)players[role].profile.castId=castId;
  }
  card.name=card.profile?.name||nameOf(role);
  for(const field of ['phone','email']){
    const value=(field==='phone'?phone:email)?.contact;
    if(card[field]===value)continue;
    if(sameAddress(contactAddress(card[field]),contactAddress(value))){
      card[field]=value;
      continue;
    }
    invalidate(role,field,contactAddress(value));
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
  return save({role,name:card.name,group:'home',host:as,...await sharing(card)});
}
