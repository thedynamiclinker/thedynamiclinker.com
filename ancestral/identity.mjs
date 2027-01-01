// A character belongs to an assignment, never to a display name. An approval
// received out of band authorizes only the installation that asked for it.
// All changes to assignments and devices run under the family object's lock.
import {come,liveMeetings} from './come.mjs';
import {portrait,address,Trust} from './trust.mjs';
import {facesAdmin} from './faces.mjs';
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
    if(value.length>128)return;
    // Match FarmPhoneNumbers before looking up, reserving or saving a contact.
    value=value.trim().replace(/^tel:\s*/i,'').replace(/＋/g,'+')
      .replace(/（/g,'(').replace(/）/g,')')
      .replace(/\p{Decimal_Number}/gu,c=>{
        const n=c.codePointAt(0);
        let start=n;
        while(start>0&&/\p{Decimal_Number}/u.test(String.fromCodePoint(start-1)))start--;
        return String((n-start)%10);
      })
      .replace(/[\s.．\p{Dash_Punctuation}\u2212\u200b\u200e\u200f\u2066-\u2069]/gu,'')
      .replace(/^(?:00|011)(?=[1-9])/,'+')
      .replace(/^(\+(?:27|31|33|41|44|49|61|64|81|82|86|91))\(0\)/,'$1')
      .replace(/[()]/g,'');
    if(/^[2-9]\d{9}$/.test(value))value='+1'+value;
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

export {contactAddress,sameAddress,reserved};

export function sender(env,channel){
  if(channel==='email')return !!(env.SIGN_IN_EMAIL?.send||env.RESEND_API_KEY&&env.ANCESTRAL_EMAIL_FROM);
  return !!(env.TWILIO_ACCOUNT_SID&&env.TWILIO_AUTH_TOKEN&&env.ANCESTRAL_SMS_FROM);
}
// Share a fixed failure category with the app. A provider's own error
// message can contain a recipient, message text, or the private link.
function emailIssue(code){
  switch(code){
    case 'E_SENDER_NOT_VERIFIED':
    case 'E_SENDER_DOMAIN_NOT_CONFIGURED':
    case 'E_SENDER_DOMAIN_NOT_AVAILABLE':return 'sender_setup';
    case 'E_RECIPIENT_PLAN_RESTRICTED':return 'sender_plan';
    case 'E_RECIPIENT_NOT_ALLOWED':return 'recipient_restricted';
    case 'E_EMAIL_SENDING_NOT_READY':return 'sender_pending';
    case 'E_RATE_LIMIT_EXCEEDED':
    case 'E_DAILY_LIMIT_EXCEEDED':return 'sender_busy';
    default:return 'send_failed';
  }
}
async function deliver(env,channel,to,proof){
  const text='Ancestral: Open only if you asked. Expires in 15 min. '+url(proof);
  const email=channel==='email',sid=env.TWILIO_ACCOUNT_SID;
  if(email&&env.SIGN_IN_EMAIL?.send&&!(env.RESEND_API_KEY&&env.ANCESTRAL_EMAIL_FROM)){
    const result=await env.SIGN_IN_EMAIL.send({from:'signin@ancestral.run',to,
      subject:'Sign in to Ancestral',text});
    if(!result?.messageId)throw Error('Email not accepted');
    return;
  }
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
  if(op.startsWith('identity-text-')){
    if(!owner)return forbidden();
    return family.texts.handle(member,data);
  }
  const pairing=data.version===4,modern=pairing||data.version===2||data.version===3;
  const migrating=!book.migratedContacts,contactRevision=book.contactRevision??0;
  const records=book.identities??={},players=book.players??={};
  // Never create an assignable Jason record. Organizer devices do not count
  // as guest seats, and cannot be edited or delegated by a sponsor.
  const root=book.organizer??={requests:[],devices:{}};
  const all=()=>[root,...Object.values(records)];
  const waiting=(channel,q)=>({waiting:true,relay:false,...(modern?{delivery:channel}:{}),
    ...(pairing&&q?.code?{code:q.code,...(q.manual?{delivery:'device'}:{}),
      ...(q.forwarded?{forwarded:true}:{})}:{})});
  // The number is only a locator. Even the party that started the sign-in
  // cannot convert it into a session or obtain a proof from the service.
  function newCode(){
    const used=new Set(all().flatMap(r=>r.requests.map(q=>q.code)));
    for(;;){
      const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,'0');
      if(!used.has(code))return code;
    }
  }
  const unavailable=(channel,reason='send_failed')=>channel==='sms'?
    error(reason==='sender_offline'?'Texting is offline. Try again later.':'Couldn’t send a text. Try again later.',503):
    reply({reason,error:'Couldn’t send an email. Try a phone number.'},503);
  if(op==='identity-check'){
    if(owner||as&&onDevice(players[as],member))return reply({done:true,group:'home',role:as});
    if(!modern)return reply({waiting:true});
    const meeting=liveMeetings(book,now).find(v=>v.answer?.device===member);
    if(meeting)return reply({waiting:true,match:meeting.answer.match,until:meeting.until});
    for(const row of all()){
      const q=row.requests.find(q=>q.device===member&&q.until>now);
      if(!q)continue;
      if(q.relay)return expired();
      if(q.sending)return reply({waiting:true,sending:true});
      return reply(waiting(q.field==='phone'?'sms':'email',q));
    }
    return expired();
  }
  function cancelMissing(){
    family.texts.cancelMissing(new Set(all().flatMap(r=>r.requests.map(q=>q.hash))));
  }
  const save=async value=>{await db.put('family',book);cancelMissing();return reply(value);};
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
  if(op.startsWith('identity-come-'))
    return come({family,book,data,member,issuer,as,owner,canEdit,admit,save,reply,error,now});
  function endMeetings(device){
    if(!book.come)return;
    book.come=liveMeetings(book,now).filter(v=>v.host!==device);
    for(const v of book.come)if(v.answer?.device===device)delete v.answer;
  }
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
    if(book.come)book.come=liveMeetings(book,now).filter(v=>v.role!==role);
    for(const row of all())row.requests=row.requests.filter(q=>
      field&&q.field!==field||!(row.role===role||q.choices?.some(c=>c.role===role)||
        dest&&sameAddress(contactAddress(row===root?q.contact:row[q.field]),dest)));
  }
  // No arbitrary login contact, sponsor or player id ever comes from a
  // confirmation. Pending approvals expire even across restarts.
  for(const row of all())row.requests=row.requests.filter(q=>!q.relay&&q.until>now);
  // Pairing deliberately skips every provider, including the organizer’s
  // Android sender. Use a separate operation so an older server fails closed.
  const pairOnly=op==='identity-pair';
  if(pairOnly&&!pairing)return error('Update Ancestral to pair this device.',400);
  if(op==='identity-request'||pairOnly){
    const dest=contactAddress(data.contact);
    if(!dest)return error('Enter an email address or a mobile number with country code.');
    if(issuer)return error('Sign out on this device first.',409);
    const channel=dest.channel,field=channel==='sms'?'phone':'email';
    const organizer=await reserved(family,dest);
    const matches=matchesFor(field,dest);
    const row=organizer?root:matches[0];
    // Limit both sources and addresses, including misses. Bound this list
    // independently of the number of characters. Never persist an unknown address.
    const contact=await family.digest('contact:'+dest.canonical);
    const attempts=(await db.get('login:recent')||[]).filter(a=>now-a.at<lifetime);
    if(attempts.filter(a=>a.source===data.source&&now-a.at<60000).length>=12)
      return error('Please wait a minute before trying again.',429);
    // "Show a code instead" may be tapped with the other screen already
    // showing this request. Keep its choices, number and original deadline.
    // Never reuse a ticket with a link that could still be redeemed.
    if(pairOnly&&row){
      const pending=row.requests.find(q=>q.device===member&&q.field===field&&q.code&&
        q.manual&&q.preferLink&&!q.sending&&!q.hash&&!q.forwarded&&
        sameAddress(contactAddress(row===root?q.contact:row[field]),dest));
      if(pending){
        delete pending.preferLink;
        return save(waiting(channel,pending));
      }
    }
    const repeats=attempts.filter(a=>a.contact===contact);
    await db.put('login:recent',[...attempts.slice(-255),{contact,at:now,source:data.source}]);
    if(!row)return error('That '+(field==='email'?'email address':'phone number')+' hasn’t been invited yet.',404);
    if(repeats.length>=6)return error('Too many sign-in requests. Wait 15 minutes and try again.',429);
    const usePhone=channel==='sms'&&!sender(family.env,'sms');
    const ready=!pairOnly&&(usePhone?family.texts.available():sender(family.env,channel));
    if(!ready&&!pairing)return unavailable(channel,usePhone?'sender_offline':'sender_setup');
    endMeetings(member);
    for(const r of all())r.requests=r.requests.filter(q=>q.device!==member);
    const proof=random()+random(),hash=await family.digest(proof);
    const q={device:member,field,until:now+lifetime,hash};
    if(organizer)q.contact=organizer;
    if(['android','ios','browser'].includes(data.platform))q.platform=data.platform;
    if(pairing)q.code=newCode();
    if(pairing||data.version===3)q.returnToApp=true;
    if(matches.length+Number(!!organizer)>1){
      // Opaque, per-request choices. No role names or counts are returned
      // to the unverified installation. The link holder chooses a character.
      q.choices=matches.map(r=>({id:random(),role:r.role,account:r.account}));
      if(organizer)q.choices.push({id:random(),role:'jason',account:'jason'});
    }
    row.requests=[...row.requests.slice(-5),q];
    function manual(ticket){
      ticket.manual=true;
      delete ticket.hash;
      // This is only a display preference for a helper after failed delivery.
      // Never infer it for pairing, older clients, or a later replacement draft.
      if(pairing&&!pairOnly&&data.preferLink===true)ticket.preferLink=true;
    }
    if(!ready){
      manual(q);
      return save(waiting(channel,q));
    }
    q.sending=true;
    await db.put('family',book);
    cancelMissing();
    // Run the actual send after leaving the room lock. A slow carrier must
    // not stall gameplay. Re-read before committing so cancellation, a newer
    // request, revocation, or a fast confirmation always wins.
    return async()=>{
      let accepted=false,reason;
      try{
        if(usePhone)accepted=await family.texts.send(organizer||row[field],proof,hash);
        else{
          await deliver(family.env,channel,organizer||row[field],proof);
          accepted=true;
        }
      }catch(e){if(channel==='email')reason=emailIssue(e?.code);}
      return family.ctx.blockConcurrencyWhile(async()=>{
        const latest=await db.get('family');
        const entry=organizer?latest?.organizer:latest?.identities?.[row.role];
        const pending=entry?.requests.find(p=>p.hash===hash);
        if(!pending)return latest&&family.player(latest,member)?reply(waiting(channel)):expired();
        delete pending.sending;
        if(!accepted){
          // A rejected provider may have seen the link. Never let that link
          // authorize a later transfer, even if the user asks for help.
          if(pairing)manual(pending);
          else entry.requests=entry.requests.filter(p=>p!==pending);
        }
        await db.put('family',latest);
        return accepted||pairing?reply(waiting(channel,pending)):unavailable(channel,reason);
      });
    };
  }
  // Listing is a convenience, never an authorization. Check the assignment,
  // destination and requesting installation again on every subsequent tap.
  async function destination(source,{device,field,contact,choices}){
    if(family.player(book,device)||await db.get('trust:device:'+device))return;
    const dest=contactAddress(source===root?contact:source[field]);
    if(!dest||source===root&&await reserved(family,dest)!==contact)return;
    for(const item of choices||[]){
      if(item.role==='jason'){
        if(source!==root)return;
      }else{
        const r=records[item.role];
        if(r?.account!==item.account||!sameAddress(contactAddress(r[field]),dest))return;
      }
    }
    return dest;
  }
  // A child using the organizer's address can approve their own role only.
  // An inviter can additionally approve roles they manage, never the organizer.
  const label=role=>role==='jason'?'Jason · Organizer':records[role].name;
  const permitted=choices=>choices?.filter(c=>c.role===as||c.role!=='jason'&&canEdit(records[c.role]));
  function reviewDetails(source,{choices,platform,manual,preferLink,field}){
    const roles=choices?.map(c=>c.role)||[source===root?'jason':source.role];
    const own=as&&roles.includes(as);
    if(!own&&!roles.every(role=>role!=='jason'&&canEdit(records[role])))return;
    const allowed=permitted(choices);
    const name=own&&allowed?.length>1?allowed.map(c=>label(c.role)).join(' / '):
      own?(owner?'Jason':records[as].name):roles.map(label).join(' / ');
    const info={name,platform:platform||'browser',action:own?'approve':'forward'};
    if(!own&&manual&&preferLink)info.linkChannel=field==='phone'?'sms':'email';
    return info;
  }
  const review=['identity-review','identity-approve','identity-forward'].includes(op);
  if(op==='identity-confirm'||review){
    if(review){
      if(!issuer)return forbidden();
      if(typeof data.code!=='string'||!/^\d{8}$/.test(data.code))return expired();
      const recent=(book.reviews||[]).filter(a=>now-a.at<60000);
      if(recent.filter(a=>a.by===issuer).length>=18)return error('Wait a minute before trying again.',429);
      book.reviews=[...recent.slice(-127),{by:issuer,at:now}];
      await db.put('family',book);
    }
    const match=q=>review?q.code===data.code&&!q.sending:q.hash===member;
    const source=all().find(r=>r.requests.some(match));
    if(!source)return expired();
    const ticket=source.requests.find(match);
    const {device,field,platform,choices,returnToApp}=ticket;
    const confirmed={confirmed:true,...(returnToApp&&['ios','android'].includes(platform)?{platform}:{})};
    const dest=await destination(source,ticket);
    if(!dest)return expired();
    let row=source;
    if(review){
      const info=reviewDetails(source,ticket);
      if(!info)return expired();
      const forward=info.action==='forward';
      // Only an authenticated helper sees these opaque, request-specific
      // choices. Recheck the grant on approval. A raw code or role never
      // grants access. Existing single-character v4 requests work as well.
      if(op==='identity-review'){
        const result={...info,...(forward?{contact:dest.contact}:{})};
        const options=permitted(choices);
        if(forward||options?.length>1){
          if(!choices&&!ticket.pairId){
            ticket.pairId=random();
            await db.put('family',book);
          }
          result.pairChoices=(options||[{role:source.role,id:ticket.pairId}])
            .map(({role,id})=>({name:label(role),id}));
        }
        return reply(result);
      }
      if(op==='identity-forward'){
        if(!forward)return forbidden();
        const proof=random()+random();
        ticket.hash=await family.digest(proof);
        // A draft exists. The service cannot know whether anyone hit Send.
        ticket.manual=true;
        ticket.forwarded=true;
        // Only the authorized sender sees the draft. Keep the requesting
        // device on the help screen until the recipient actually confirms.
        return save({contact:dest.contact,link:url(proof)});
      }
      const options=permitted(choices);
      if(!forward&&options?.length>1){
        if(data.pairAs===undefined)return error('Update Ancestral and choose who will play on the new device.',409);
        const target=options.find(c=>c.id===data.pairAs);
        if(!target)return forbidden();
        row=target.role==='jason'?root:records[target.role];
      }else if(forward){
        if(typeof data.pairAs!=='string'||!data.pairAs)return forbidden();
        const target=choices?choices.find(item=>item.id===data.pairAs)?.role:
          ticket.pairId===data.pairAs?source.role:null;
        if(!target||target==='jason'||!records[target]||!canEdit(records[target]))return forbidden();
        row=records[target];
      }else{
        if(data.pairAs!==undefined)return forbidden();
        row=owner?root:records[as];
      }
    }else if(choices){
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
      return save(confirmed);
    }
    return admit(row,device,field,platform,!!review,confirmed,()=>{
      source.requests=source.requests.filter(q=>q.device!==device);
    });
  }
  async function admit(row,device,field,platform,approved,result,complete){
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
    (p.deviceInfo??={})[device]={id:random(),platform,at:now,...(approved?{approved:true}:{})};
    await complete();
    return save(result);
  }
  // Move a secondary organizer installation to a shared character. This
  // removes its organizer authority in the same write. There is no reverse
  // operation, and the pinned original device is never eligible.
  async function sharedHere(row){
    const method=root.devices[member]?.method;
    if(!owner||member===family.owner||!['email','phone'].includes(method))return;
    const dest=contactAddress(row[method]);
    if(dest&&await reserved(family,dest))return method;
  }
  if(op==='identity-handoff'){
    const row=entries().find(r=>r.role===data.role);
    const method=row&&await sharedHere(row);
    if(!method)return forbidden();
    if(data.ifContactRevision!==contactRevision)return error('The contact changed. Open Invite again.',409);
    const {platform}=root.devices[member];
    return admit(row,member,method,platform,true,{role:row.role},async()=>{
      await family.unregisterBells(member);
      family.texts.stop(member);
      if(family.online.jason?.device===member)family.disconnect('jason');
      endMeetings(member);
      delete root.devices[member];
      for(const r of all())r.requests=r.requests.filter(q=>q.device!==member);
    });
  }
  // The public ID is random and unrelated to the credential. Give older
  // installations a stable label once, without making them sign in again.
  let addedLabels=false;
  function devices(){
    const rows=family.ownerDevices(book).map(key=>({key,role:'jason',name:'Jason',
      ...(key===family.owner?{id:'organizer',method:'organizer',at:0}:root.devices[key])}));
    const legacy=book.legacyDeviceInfo??={};
    const live=new Set();
    for(const role of new Set([...Object.keys(players),...Object.keys(book.seats),'luna'])){
      const p=players[role];
      for(const {device:key} of family.gameDevices(book,role)){
        const method=p?.devices?.[key]||'legacy';
        let label=p?.deviceInfo?.[key]||legacy[key];
        if(!label){addedLabels=true;label=legacy[key]={id:random(),at:0};}
        live.add(key);
        rows.push({key,role,name:records[role]?.name||p?.profile?.name||nameOf(role),method,...label});
      }
    }
    for(const key of Object.keys(legacy))if(!live.has(key)){delete legacy[key];addedLabels=true;}
    return rows;
  }
  if(op==='identity-disconnect'||op==='identity-logout'){
    let device=member;
    if(op==='identity-disconnect'){
      if(!owner)return forbidden();
      device=devices().find(d=>d.id===data.device)?.key;
      if(device===member)return error('Use Sign out on this device.',409);
    }
    if(!device||device===family.owner)return error('That device cannot be disconnected here.',409);
    const role=family.player(book,device);
    await family.unregisterBells(device);
    for(const row of all())row.requests=row.requests.filter(q=>q.device!==device);
    endMeetings(device);
    family.texts.stop(device);
    delete root.devices[device];
    delete book.legacyDeviceInfo?.[device];
    const p=players[role],seat=book.seats[role];
    if(p?.device===device)delete p.device;
    delete p?.devices?.[device];
    delete p?.deviceInfo?.[device];
    if(seat?.devices.includes(device)){
      await new Trust(family,book).signOut(seat.account||'legacy-'+role,device,role);
      seat.devices=seat.devices.filter(key=>key!==device);
    }
    if(book.tablet?.device===device){
      // Leave Luna's other installations and saved character alone.
      await db.put('retired-tablet:'+book.tablet.id,true);
      delete book.tablet;
    }
    if(role){
      if(family.online[role]?.device===device)family.disconnect(role);
      if(!family.gameDevices(book,role).length)family.foos.retire(role);
    }
    return save({removed:true});
  }
  if(!issuer)return error('An invited player is required.',403);
  if(op==='identity-list'){
    const assignments=await Promise.all(entries().filter(canEdit).map(async row=>{
      const {role,name,phone,email,from}=row,p=players[role];
      return {role,name,from,phone,email,...await sharing(row),...(await sharedHere(row)?{canHandoff:true}:{}),
        active:!!(p?.device||Object.keys(p?.devices||{}).length||book.seats[role]?.devices.length||role==='luna'&&book.tablet),
        requests:[]};
    }));
    const result={assignments,contactRevision};
    if(data.includePending===true){
      const pending=[];
      for(const source of all())for(const ticket of source.requests){
        if(!ticket.code||ticket.sending||!await destination(source,ticket))continue;
        const info=reviewDetails(source,ticket);
        if(info)pending.push({...info,code:ticket.code,until:ticket.until});
      }
      result.pending=pending.sort((a,b)=>b.until-a.until);
    }
    if(owner){
      result.devices=devices().map(({key,...info})=>({...info,current:key===member}));
      result.texts=sender(family.env,'sms')?'provider':!family.texts.available()?'offline':
        family.texts.device===member?'here':'other';
    }
    return migrating||addedLabels?save(result):reply(result);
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
    book.contactRevision=contactRevision+1;
    return save({removed:true,contactRevision:book.contactRevision});
  }
  if(op!=='identity-assign')return error('Unknown sign-in action.');
  if(data.ifContactRevision!==undefined&&data.ifContactRevision!==contactRevision)
    return error('Sign-in details changed. Review the contact and save again.',409);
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
      (players[as]?.devices?.[member]===field&&!players[as]?.deviceInfo?.[member]?.approved||book.seats[as]?.devices?.includes(member));
    if(data.shareContact!==true||!owner&&(rootContact||!own))return conflict();
  }
  // These two assignments also grant access to every Faces profile.
  if(['mei','ramya'].includes(role)&&!facesAdmin(family,book,member,as))return forbidden();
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
      await family.unregisterBells(id);
      if(family.online[role]?.device===id)family.disconnect(role);
      delete devices[id];
      delete players[role].deviceInfo?.[id];
      delete book.legacyDeviceInfo?.[id];
    }
    card[field]=value;
  }
  records[role]=card;
  if(!family.gameDevices(book,role).length)family.foos.retire(role);
  book.contactRevision=contactRevision+1;
  return save({role,name:card.name,group:'home',host:as,contactRevision:book.contactRevision,...await sharing(card)});
}
