import {vows,forgetVows} from './vows.mjs';
// Runs inside the family object's concurrency lock. A link starts a claim,
// never grants a seat. The inviter checks the reply's actual sender before
// approving the proof, which belongs to exactly one requesting installation.
const labels={jason:'Jason',mei:'Mei',ramya:'Ramya'};
const roles=['mei','ramya'],token=/^[a-f0-9]{32}$/;
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(error,status=400)=>reply({error},status);
const pending=row=>row.status==='pending'||row.status==='requested';
const state=(row,now)=>pending(row)&&row.until<=now?'expired':row.status;
const active=(row,now)=>state(row,now)==='claimed'||pending(row)&&row.until>now;
const prefix='trust:invitation:';
const control=/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]/;
const styles={stage:4,ageLook:5,faceShape:5,eyeShape:10,noseShape:5,brows:7,hair:27,glasses:11,
  facial:14,detail:5,hat:18,shirt:15,pants:8,shoes:6,expression:3,visualAge:130};
export function portrait(profile){
  const name=typeof profile?.name==='string'?profile.name.trim():'',a=profile?.appearance;
  if(!name||name.length>60||control.test(name)||name.includes('@')||/^\+?[\d(). -]{7,}$/.test(name)||
    !['Male','Female'].includes(profile.sex)||!a||typeof a!=='object')return;
  const appearance={sex:profile.sex};
  for(const k of ['skin','hairColor','eyes','shirtColor','pantsColor','hatColor','glassesColor','shoeColor','background']){
    if(typeof a[k]==='string'&&/^#[0-9a-f]{6}$/i.test(a[k]))appearance[k]=a[k].toLowerCase();
  }
  for(const [k,max] of Object.entries(styles))if(Number.isInteger(a[k])&&a[k]>=0&&a[k]<=max)appearance[k]=a[k];
  if(!appearance.skin||!appearance.hairColor||!appearance.eyes||appearance.hair==null)return;
  const result={name,sex:profile.sex,appearance};
  if(typeof profile.history==='string')result.history=profile.history.trim().slice(0,400);
  return result;
}
export function address(value){
  if(typeof value!=='string')return;
  const contact=value.trim();
  if(/^\+[1-9]\d{6,14}$/.test(contact))return {contact,canonical:contact,channel:'sms'};
  if(contact.length>254||!/^[a-z0-9_.+'-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/i.test(contact))return;
  let [user,host]=contact.toLowerCase().split('@');
  if(user.startsWith('.')||user.endsWith('.')||user.includes('..')||host.split('.').some(x=>x.length>63||x.startsWith('-')||x.endsWith('-')))return;
  user=user.split('+')[0];
  if(host==='googlemail.com')host='gmail.com';
  if(host==='gmail.com')user=user.replaceAll('.','');
  if(user)return {contact,canonical:user+'@'+host,channel:'email'};
}
function visibleState(row,now){
  return row.status==='claimed'&&!row.device?'offline':state(row,now);
}
function card(row,now){
  return {ticket:row.ticket,name:row.name,role:row.role,contact:row.contact,status:visibleState(row,now),until:row.until};
}
function graph(book,rows,now,history){
  const edges=rows.map(row=>({from:row.from,to:row.name,name:row.name,role:row.role,
    fromId:row.issuer,toId:row.person,status:visibleState(row,now),at:row.at}));
  for(const role of roles){
    const assigned=!!book.seats[role]?.devices.length;
    if(assigned&&!edges.some(e=>e.role===role&&e.status==='claimed'))
      edges.unshift({from:'Jason',to:labels[role],name:labels[role],role,status:'claimed',at:0});
  }
  for(const {issuer,from,name,role,account,at} of Object.values(book.identities||{})){
    if(book.seats[role]&&edges.some(e=>e.role===role&&e.status!=='revoked'))continue;
    const p=book.players?.[role];
    const online=p?.device||Object.keys(p?.devices||{}).length||role==='luna'&&book.tablet;
    edges.push({from,to:name,name,role,fromId:issuer,toId:account,at,status:online?'claimed':p?'offline':'pending'});
  }
  return [history,...edges];
}
export class Trust {
  constructor(family,book){
    this.family=family;this.db=family.db;this.book=book;
  }
  async rows(){
    return [...(await this.db.list({prefix})).values()].sort((a,b)=>b.at-a.at);
  }
  async actor(member){
    const role=this.family.isOwner(this.book,member)?'jason':roles.find(k=>this.book.seats[k]?.devices.includes(member));
    const id=role==='jason'?'jason':role?this.book.seats[role].account||'legacy-'+role:await this.db.get('trust:device:'+member);
    if(!id)return null;
    const profile=await this.db.get('trust:profile:'+id)||null;
    return {id,profile,owner:role==='jason',as:role||id,name:labels[role]||profile?.name};
  }
  // The game header needs a single pixel portrait. Never send the address,
  // name, account key, invitation or a list of accounts to the slideshow.
  async dailyPortrait(actor,day){
    if(!Number.isSafeInteger(day)||Math.abs(day)>1000000)return fail('Check the local date.');
    if(!actor)return reply({linked:false,count:0,portrait:null});
    const rows=await this.rows(),people=new Map([['jason',0]]),direct=new Set();
    function connect(a,b){
      if(a===actor.id)direct.add(b);
      if(b===actor.id)direct.add(a);
    }
    // Migrated seats have no invitation row. Their confirmed assignment
    // connects them to the organizer, not to every other family member.
    for(const [i,role] of roles.entries()){
      const seat=this.book.seats[role];
      if(!seat?.devices?.length)continue;
      const id=seat.account||'legacy-'+role;
      people.set(id,i+1);
      connect('jason',id);
    }
    for(const row of rows){
      if(row.status!=='claimed')continue;
      if(!row.role&&row.device)people.set(row.person,null);
      connect(row.issuer,row.person);
    }
    const ids=[...direct].filter(id=>id!==actor.id&&people.has(id)).sort();
    if(!ids.length)return reply({linked:true,count:0,portrait:null});
    const id=ids[(day%ids.length+ids.length)%ids.length];
    const profile=portrait(await this.db.get('trust:profile:'+id));
    const face=profile?{appearance:profile.appearance}:people.get(id)!==null?{preset:people.get(id)}:null;
    return reply({linked:true,count:ids.length,portrait:face});
  }
  // Preserve provenance and the reserved address. Reconnecting still needs
  // a new invitation and a checked reply from the original address.
  async signOut(id,device,role){
    const writes=[];
    for(const row of await this.rows()){
      if(row.person!==id||row.device!==device||row.status!=='claimed')continue;
      delete row.device;
      writes.push(this.db.put(prefix+row.ticket,row));
    }
    if(!role)writes.push(this.db.delete('trust:device:'+device));
    await Promise.all(writes);
  }
  async revoke(id,role){
    await forgetVows(this.db,id);
    const writes=[];
    for(const row of await this.rows()){
      if(row.person!==id&&!(row.issuer===id&&pending(row)))continue;
      if(row.status!=='claimed'&&!pending(row))continue;
      if(row.status==='claimed'&&!row.role&&row.device)writes.push(this.db.delete('trust:device:'+row.device));
      row.status='revoked';delete row.proof;delete row.device;delete row.profile;
      writes.push(this.db.put(prefix+row.ticket,row));
    }
    if(role){
      this.family.clearSeat(this.book,role);
      writes.push(this.db.put('family',this.book));
    }
    writes.push(this.db.delete('trust:profile:'+id));
    await Promise.all(writes);
  }
  async handle(data,member){
    const {op,ticket}=data,now=Date.now(),actor=await this.actor(member);
    const db=this.db,book=this.book;
    if(op==='trust-vows')return vows(this,actor,data);
    if(op==='trust-me'&&data.portraits===true)return this.dailyPortrait(actor,data.day);
    // The first invitation predates this ledger. Persist the organizer's
    // account separately so a later claim or revocation cannot rewrite it.
    // No inferred date, guest identifier, contact, ticket or active seat.
    let history;
    if(actor){
      history=await db.get('trust:history:first');
      if(!history){
        history={from:'Jason',fromId:'jason',to:'Ramya',name:'Ramya',role:'ramya',status:'reported'};
        await db.put('trust:history:first',history);
      }
    }
    if(op==='trust-me'){
      if(!actor)return reply({linked:false,owner:false,as:'',profile:null,invites:[]});
      const rows=await this.rows();
      const invites=rows.filter(r=>r.issuer===actor.id).map(r=>card(r,now));
      if(actor.owner)for(const role of roles){
        const seat=book.seats[role];
        if(seat&&!seat.account&&!invites.some(i=>i.role===role&&['claimed','offline'].includes(i.status)))
          invites.push({legacy:true,name:labels[role],role,contact:seat.phone||seat.email,status:seat.devices.length?'claimed':'offline'});
      }
      return reply({linked:true,owner:actor.owner,as:actor.as,profile:actor.profile,
        invites,
        graph:actor.owner?graph(book,rows,now,history):undefined});
    }
    if(op==='trust-claim'){
      if(actor)return fail('This device already has a character.',409);
      const row=typeof ticket==='string'&&token.test(ticket)&&await db.get(prefix+ticket);
      if(!row||!pending(row)||row.until<=now)return fail('Ask for a fresh invitation.',410);
      if(row.device&&row.device!==member)return fail('Another device has requested this character.',409);
      if(!row.device){
        row.device=member;row.proof=random();row.status='requested';
        await db.put(prefix+ticket,row);
      }
      return reply({ticket,proof:row.proof,name:row.name,channel:row.channel,from:row.from,until:row.until});
    }
    if(!actor)return fail('A linked character is required.',403);
    if(op==='trust-revoke'&&data.person){
      if(!actor.owner||data.checked!==true)return fail('Only the organizer can remove this account.',403);
      const link=(await this.rows()).find(r=>r.status==='claimed'&&!r.role&&r.person===data.person);
      if(!link)return fail('This account has changed. Check the web of trust.',409);
      await this.revoke(link.person,'');
      return reply({revoked:true});
    }
    if(op==='trust-update'||op==='trust-invite'){
      const profile=portrait(data.profile);
      if(!profile)return fail('Create a name and face for the character first.');
      if(op==='trust-update'){
        if(!Object.hasOwn(data.profile,'history')&&actor.profile?.history)profile.history=actor.profile.history;
        await db.put('trust:profile:'+actor.id,profile);
        return reply({linked:true,as:actor.as,profile});
      }
      const role=data.role??'',destination=address(data.contact);
      if(role!==''&&(!actor.owner||!roles.includes(role)))return fail('Only Jason can assign Mei or Ramya.',403);
      if(!destination)return fail('Use a mobile number with country code or a valid email address.');
      const rows=await this.rows(),{canonical}=destination;
      if(rows.filter(r=>r.issuer===actor.id&&r.at>now-60000).length>=12)return fail('Please wait a minute before inviting again.',429);
      // A role may be linked on an additional device only through the same
      // contact. Never infer a reserved seat from a name or face.
      for(const k of roles){
        const seat=book.seats[k];if(!seat)continue;
        const same=canonical===address(seat.email||seat.phone)?.canonical;
        if(same!==(role===k)||same&&destination.contact.toLowerCase()!==(seat.email||seat.phone).toLowerCase())
          return fail('That character or address is already assigned.',409);
      }
      let person=role&&book.seats[role]?(book.seats[role].account||'legacy-'+role):random();
      for(const row of rows){
        if(!active(row,now)||(row.canonical!==canonical&&(!role||row.role!==role)))continue;
        // If a sponsor has left, the organizer can reissue to the original
        // contact and name. No address is disclosed by the trust graph.
        const sponsorExists=row.issuer==='jason'||roles.some(k=>book.seats[k]&&
          (book.seats[k].account||'legacy-'+k)===row.issuer)||rows.some(r=>r.person===row.issuer&&r.status==='claimed');
        const restore=actor.owner&&!row.role&&!sponsorExists;
        if(row.status!=='claimed'||row.issuer!==actor.id&&!restore||row.role!==role||row.canonical!==canonical||
          row.contact.toLowerCase()!==destination.contact.toLowerCase()||
          (!role&&row.name!==profile.name))return fail('That character or address is already assigned.',409);
        person=row.person;
      }
      const invite={ticket:random(),issuer:actor.id,from:actor.name,role,person,name:profile.name,profile,
        ...destination,at:now,until:now+48*3600000,status:'pending'};
      await db.put(prefix+invite.ticket,invite);
      return reply(card(invite,now));
    }
    const row=typeof ticket==='string'&&token.test(ticket)&&await db.get(prefix+ticket);
    if(!row||row.issuer!==actor.id)return fail('Check the invitation on the sending device.',403);
    if(op==='trust-revoke'&&row.status==='claimed'){
      await this.revoke(row.person,row.role);return reply({revoked:true});
    }
    if(!pending(row)||row.until<=now)return fail('This invitation has closed.',410);
    if(op==='trust-cancel'){
      row.status='cancelled';delete row.device;delete row.proof;delete row.profile;
      await db.put(prefix+ticket,row);return reply({cancelled:true});
    }
    if(op!=='trust-confirm')return fail('Unknown invitation action.');
    if(data.checked!==true||!row.proof||row.proof!==data.proof)return fail('Check the sender and the link in their reply.',403);
    if(this.family.playDevice(book,row.device)||await this.actor(row.device))return fail('The requesting device already has a character.',409);
    const account='trust:profile:'+row.person,existing=await db.get(account),writes=[];
    if(row.role){
      if(!actor.owner||!roles.includes(row.role))return fail('Only Jason can assign Mei or Ramya.',403);
      const seat=book.seats[row.role]??={devices:[],account:row.person,[row.channel==='email'?'email':'phone']:row.contact};
      if(!seat.devices.length)seat.mailId=random();
      seat.devices.push(row.device);
      if(seat.devices.length>8){
        const retired=seat.devices.shift();
        await this.signOut(row.person,retired,row.role);
        if(this.family.online[row.role]?.device===retired)this.family.disconnect(row.role);
      }
      writes.push(db.put('family',book));
    }else writes.push(db.put('trust:device:'+row.device,row.person));
    if(!existing)writes.push(db.put(account,row.profile));
    row.status='claimed';row.claimedAt=now;delete row.proof;delete row.profile;
    writes.push(db.put(prefix+ticket,row));
    await Promise.all(writes);
    return reply({linked:true,as:row.role||row.person,name:row.name});
  }
}
