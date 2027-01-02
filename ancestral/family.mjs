// Fixed household, distinct from every user-created two-player porch.
// A pinned installation is grandfathered in. New organizer installations
// must verify one of the two reserved addresses through the sign-in service.
import {what,whatAlert,unregisterWhat} from './what.mjs';
import {telepathy,telepathyHint} from './telepathy.mjs';
import {familyIdeas} from './family-ideas.mjs';
import {faces} from './faces.mjs';
import {syncYard} from './yard.mjs';
import {arrive,leave} from './follow.mjs';
import {mailCode} from './mail.mjs';
import {Trust} from './trust.mjs';
import {identity,onDevice,sender} from './identity.mjs';
import {SignInTexts} from './signin-texts.mjs';
const roles=['jason','mei','ramya'],guests=roles.slice(1);
const players=[...roles,'luna'];
const rand=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
const ok=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(error,status=400)=>ok({error},status);
const pin=/^[0-9a-f]{64}$/;
const tab=/^[0-9a-f]{24}$/;
const lease=10000;
const departure=Date.UTC(2027,0,2,21,11);
const indoors=p=>['parents','parents-up','parents-loft'].includes(p?.place);
const atHouse=p=>indoors(p)||p?.place==='parents-yard';
const present=p=>p&&!p.preview&&(!p.age||p.age===3);
const night=m=>m>=1230||m<405;
const eastern=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
function closed(staying,now,p){
  if(!indoors(p))return false;
  if(p.preview&&p.day>=20261220&&p.day<=20270102&&
      (p.day<20270102||p.minutes<971)&&night(p.minutes))return true;
  // A time-machine clock cannot reopen a closed house in the live world.
  if(!(staying||now>=Date.UTC(2026,11,20,5)&&now<departure))return false;
  const [h,m]=eastern.format(now).split(':').map(Number);
  return night(h*60+m);
}
function resident(book,role){
  if(players.includes(role))return true;
  // The two hosts have ordinary assigned player IDs. Use the saved cast
  // assignment, never a display name or a character in a movement packet.
  const card=book.identities?.[role],player=book.players?.[role];
  return !!player?.account&&card?.account===player.account&&
    (card.issuer==='jason'||guests.some(k=>card.issuer&&book.identities[k]?.account===card.issuer))&&
    ['susie','mark'].includes(card.profile?.castId)&&card.profile.castId===player.profile?.castId;
}
// A stay ends when a family member leaves town or an adult ends it. A walk through Wilmington,
// a change of floor, a missing heartbeat or a preview cannot end it.
function visiting(online,staying,now,role,p,data){
  if(now<departure||!players.includes(role)||!present(p)||!['sync','take'].includes(data.op))return staying;
  const adult=roles.includes(role);
  const destination=p.townId||/^(?:airport|crossroads|town-walk):([a-z]+)$/.exec(p.place)?.[1];
  const departed=p.place!=='outside'&&!atHouse(p)&&destination&&destination!=='wilmington';
  if((adult&&data.wilmingtonStay===false)||['rabbit','upstairs'].includes(p.place)||departed)return false;
  if(!atHouse(p))return staying;
  const here=k=>{
    const v=online[k];
    return v?.until>now&&present(v.position)&&atHouse(v.position);
  };
  // Only an arrival starts a group visit. Ending it while everyone is
  // still inside must survive their next heartbeat.
  const arrived=!here(role)&&players.every(k=>k===role||here(k));
  return staying||arrived||adult&&data.wilmingtonStay===true;
}
export class Family {
  constructor(db,env,position,digest,steps,ctx,push){
    this.env=env;this.ctx=ctx;this.push=push;
    this.texts=new SignInTexts();
    this.steps=steps;
    this.foos=steps.foos;
    this.db=db;this.owner=pin.test(env.ANCESTRAL_OWNER_SHA256)?env.ANCESTRAL_OWNER_SHA256:null;
    this.position=position;this.digest=digest;this.online={};
  }
  isOwner(book,device){
    return typeof device==='string'&&(device===this.owner||Object.hasOwn(book?.organizer?.devices||{},device));
  }
  ownerDevices(book){
    return [...new Set([this.owner,...Object.keys(book?.organizer?.devices||{})])].filter(Boolean);
  }
  // Internal lookup only. Never return phone numbers, invitations, device
  // fingerprints or the family world key to the mail service.
  async mail(member,to){
    const book=await this.db.get('family'),seats=book?.seats||{};
    const owner=this.isOwner(book,member);
    const as=owner?'jason':guests.find(k=>seats[k]?.devices.includes(member));
    if(!as){
      const identity=await this.db.get('trust:device:'+member);
      return ok(identity?{identity}:{});
    }
    const people=['jason',...guests.filter(k=>seats[k]?.devices.length)].filter(k=>k!==as);
    const group=k=>this.digest('letters:'+k+':'+(k==='jason'?(this.owner||book.id):seats[k].mailId||book.id));
    const auth={as,owner,people,group:await group(as)};
    auth.recipients=Object.fromEntries(await Promise.all(people.map(async k=>[k,await group(k)])));
    if(people.includes(to)){
      auth.destination=auth.recipients[to];
      const devices=to==='jason'?this.ownerDevices(book):seats[to].devices;
      auth.targets=await Promise.all(devices.map(k=>mailCode(k,this.digest,auth.destination)));
    }
    return ok(auth);
  }
  disconnect(role){
    this.foos.observe(role,null);this.steps.drop(role);leave(this.online,role);
  }
  async unregisterBells(device){
    await Promise.all([this.foos.unregister(device),unregisterWhat(this,device)]);
  }
  player(book,device){
    if(this.isOwner(book,device))return 'jason';
    if(book.tablet?.owner===this.owner&&book.tablet.device===device)return 'luna';
    return guests.find(k=>book.seats[k]?.devices.includes(device))||
      Object.keys(book.players||{}).find(k=>onDevice(book.players[k],device));
  }
  // Include every admitted device for a character, including legacy seats,
  // tablets and custom profiles. Contacts never enter the game or its links.
  gameCard(book,device,role=this.player(book,device)){
    if(!role)return;
    const player=book.players?.[role];
    const account=onDevice(player,device)?player.account:role==='jason'?'jason':
      role==='luna'?book.tablet.account:book.seats[role].account||'legacy-'+role;
    return {role,device,account};
  }
  gameDevices(book,role){
    const p=book.players?.[role],seat=book.seats[role];
    const devices=[...(role==='jason'?this.ownerDevices(book):[]),role==='luna'?book.tablet?.device:null,
      ...(seat?.devices||[]),p?.device,...Object.keys(p?.devices||{})];
    return [...new Set(devices)].filter(d=>d&&this.player(book,d)===role).map(d=>this.gameCard(book,d,role));
  }
  playDevice(book,device,except){
    return (except!=='luna'&&book.tablet?.device===device)||
      Object.entries(book.players||{}).some(([role,p])=>role!==except&&onDevice(p,device));
  }
  // The garden stays put. An incoming player gets a fresh import, receipts,
  // letters and session, even if they reuse a previous player's slot.
  clearPlayer(book,role,keepClaim){
    const slot=book.players?.[role]?.slot??players.indexOf(role);
    const player=book.players?.[role],device=player?.device;
    delete book.players?.[role];
    for(const [claim,row] of Object.entries(book.offers||{})){
      if(claim!==keepClaim&&(row.role===role||device&&row.issuer===device&&!row.guest))delete book.offers[claim];
    }
    // A second, play-only device can share Mei or Ramya's character. Only
    // retire its session; the trusted seat keeps its letters and garden.
    if(book.seats[role]){
      if(onDevice(player,this.online[role]?.device))this.disconnect(role);
      return;
    }
    this.disconnect(role);
    this.foos.retire(role);
    if(book.yard&&slot>=0){book.yard.joined[slot]=false;book.yard.receipts[slot]=[];}
    delete book.last[role];
    book.letters=book.letters.filter(m=>m.who!==role&&m.to!==role);
    book.seq++;
  }
  clearSeat(book,role){
    delete book.pending[role];delete book.seats[role];delete book.identities?.[role];this.clearPlayer(book,role);
  }
  async detachTablet(book,keepClaim){
    if(!book.tablet)return;
    await this.db.put('retired-tablet:'+book.tablet.id,true);
    delete book.tablet;
    this.clearPlayer(book,'luna',keepClaim);
  }
  async handle(data,member){
    const now=Date.now(),{op,role,session}=data;
    const stored=await this.db.get('family');
    const book=stored||{id:rand(),seats:{},pending:{},letters:[],seq:0,last:{}};
    const ready=!!this.ownerDevices(book).length||sender(this.env,'email')||sender(this.env,'sms');
    if(op==='family-ready')return ok({ready,fingerprint:member});
    if(!ready)return err('Ancestral needs a configured sign-in sender. Contact the organizer.',503);
    const save=async result=>{await this.db.put('family',book);return result;};
    const owner=this.isOwner(book,member);
    const tablet=book.tablet?.owner===this.owner?book.tablet:null;
    const playersByRole=book.players||{};
    const as=this.player(book,member),child=as==='luna';
    if(op.startsWith('identity-'))return identity(this,book,data,member);
    if(op==='faces'){
      if(!stored&&owner)await this.db.put('family',book);
      return faces(this,book,member,as,data);
    }
    const guest=onDevice(playersByRole[as],member)?playersByRole[as]:null;
    const restricted=!!(guest||child);
    if(restricted&&op!=='telepathy'&&!op.startsWith('what-')&&!op.startsWith('foosball-')&&!['family-me','sync','take','send','answer'].includes(op))return err('This invitation is for play only.',403);
    const seats=['jason',...guests.filter(k=>book.seats[k]?.devices.length),...(tablet?['luna']:[])];
    const roster=[...new Set([...seats,...Object.keys(playersByRole)])];
    const manageable=owner?{removable:[...Object.keys(playersByRole),...(tablet?['luna']:[])]}:{};
    const profiles=Object.fromEntries(Object.entries(playersByRole).filter(([,p])=>p.profile).map(([role,p])=>[role,p.profile]));
    const people=roster.filter(k=>k!=='jason');
    const linked=k=>roster.includes(k);
    const accountId=as?this.gameCard(book,member,as).account:null;
    if(op==='what-alert')return whatAlert(this,book,data,member);
    if(['foosball-alert','foosball-bell','foosball-bell-key'].includes(op))
      return this.foos.alerts(data,member,d=>this.gameCard(book,d));
    const play=()=>ok({as,id:book.id,other:as==='jason'?(linked('luna')?'luna':linked('ramya')?'ramya':'mei'):roster.find(k=>k!==as)||'jason',
      accountId,fingerprint:member,people,roster,profiles,owner,...manageable,...(restricted?{playOnly:true}:{}),...(child?{tablet:true}:{})});
    if(op==='family-unpair'){
      if(!owner)return err('Use the organizer phone.',403);
      if(!tablet||tablet.account!==data.tablet)return err('The tablet changed. Reopen Keys.',409);
      await this.detachTablet(book);
      return save(ok({removed:true}));
    }
    if(op==='family-tablet'){
      if(!owner)return err('Use the organizer phone.',403);
      return ok({tablet:tablet?.account||null});
    }
    const admin=()=>ok({owner:true,seats:guests.map(role=>{
      const s=book.seats[role],p=book.pending[role];
      return {role,phone:s?.phone,devices:s?.devices.length||0,waiting:p?.until>now?p.phone:''};
    })});
    if(op.startsWith('trust-'))return new Trust(this,book).handle(data,member);
    if(op==='family-prove'||op==='family-invite')return err('Update Ancestral to use invitations by text or email.',410);
    if(op==='family-logout'){
      if(owner)return err('Remove or change the trusted device fingerprint first.',409);
      const trust=new Trust(this,book);
      const person=accountId||await this.db.get('trust:device:'+member);
      if(!person)return err('This installation is already signed out.',403);
      await trust.signOut(person,member,as);
      await this.unregisterBells(member);
      if(!as)return ok({left:true});
      const s=book.seats[as];s.devices=s.devices.filter(d=>d!==member);
      if(this.online[as]?.device===member)this.disconnect(as);
      if(!this.gameDevices(book,as).length)this.foos.retire(as);
      return save(ok({left:true}));
    }
    if(!as)return err('This device has no family key.',403);
    if(op==='family-me')return save(play());
    if(op==='telepathy'){
      if(!stored)await this.db.put('family',book);
      return telepathy(this,book,as,accountId,roster,data,now);
    }
    if(op==='family-ideas'){
      // Only the full household keys reach this branch. An authenticated
      // play-only installation above cannot inherit a seat's private data.
      if(!stored)await this.db.put('family',book);
      return familyIdeas(this,book,member,as,accountId,data);
    }
    if(op.startsWith('family-')){
      if(!owner)return err('Only the family organizer can assign characters.',403);
      if(op==='family-list')return admin();
      if(!guests.includes(role))return err('Choose a character.');
      if(op==='family-cancel'){delete book.pending[role];return save(admin());}
      if(op==='family-revoke'){
        const seat=book.seats[role];
        if(data.legacy===true&&seat?.account)return err('That assignment changed. Reopen your invitations.',409);
        if(seat)await new Trust(this,book).revoke(seat.account||'legacy-'+role,role);
        return admin();
      }
      return err('Unknown action.');
    }
    if(book.id!==data.id||!tab.test(session)||typeof session!=='string')return err('Check your character key.',403);
    if((data.accountId!==undefined&&data.accountId!==accountId)||(data.as!==undefined&&data.as!==as))
      return err('Your linked character changed. Reopen your keys.',403);
    if(op.startsWith('what-'))return what(this,book,member,as,accountId,roster,data);
    const current=this.online[as];
    if(current&&current.until>now&&(current.tab!==session||current.device!==member)&&op!=='take'&&
       !(op==='sync'&&data.resume===true&&current.device===member))
      return err('This character is playing on another device.',409);
    const other=data.other;
    if(op.startsWith('foosball-')){
      const me={role:as,device:member,account:accountId,name:profiles[as]?.name};
      return this.foos.action(data,me,current,op==='foosball-invite'&&linked(other)?this.gameDevices(book,other):[]);
    }
    if((!players.includes(other)&&!linked(other))||other===as)return err('Choose another player.');
    if(!['sync','take','send','answer'].includes(op))return err('This action is unavailable in the family world.');
    const requested=this.position(data.position);
    const same=current?.tab===session&&current.device===member;
    if(!Number.isSafeInteger(data.tick))return err('Missing step.');
    // An out-of-order heartbeat is not a transfer to another device (409).
    if(same&&current.tick>=data.tick)return err('An earlier step arrived late.');
    if(data.away){
      // Retain only the sequence watermark until a newer session arrives.
      // A slow movement request must not turn the porch light back on.
      this.disconnect(as);
      this.online[as]={device:member,tab:session,tick:data.tick,until:0,position:null};
      return ok({away:true});
    }
    // Retain only unexpired visits from older saves. Offline time no
    // longer counts as an implicit departure from Wilmington.
    const staying=visiting(this.online,book.wilmingtonStay===true||book.wilmingtonUntil>now,now,as,requested,data);
    let changed=staying!==!!book.wilmingtonStay||book.wilmingtonUntil!=null;
    if(changed){
      delete book.wilmingtonUntil;
      if(staying)book.wilmingtonStay=true;
      else delete book.wilmingtonStay;
    }
    const wilmingtonResident=resident(book,as);
    const blocked=!wilmingtonResident&&closed(staying,now,requested);
    const position=blocked?null:requested;
    if(op==='send'){
      if(!linked(other))return err('That player hasn’t joined yet.',409);
      if(!['note','memory','wave','ring'].includes(data.kind)||typeof data.line!=='string'||!data.line.trim()||
         data.line.length>320||typeof data.nonce!=='string'||!tab.test(data.nonce))return err('Check your letter.');
      if(!book.letters.some(e=>e.who===as&&e.nonce===data.nonce)){
        if(now-book.last[as]<900)return err('Give it a moment.',429);
        if(data.kind==='memory'&&!position)return err('Pick a place first.');
        book.last[as]=now;
        const letter={id:++book.seq,who:as,to:other,nonce:data.nonce,kind:data.kind,line:data.line.trim(),at:now};
        if(data.kind==='memory')Object.assign(letter,{place:position.place,day:position.day});
        book.letters.push(letter);book.letters=book.letters.slice(-60);changed=true;
      }
    }
    if(op==='answer'){
      const entry=book.letters.find(e=>e.kind==='memory'&&e.id>(guest?.since||0)&&e.id===data.entry&&!e.agreed&&e.to===as&&e.who===other);
      if(!entry)return err('This memory has changed.',409);
      if(data.yes===true)entry.agreed=true;else book.letters.splice(book.letters.indexOf(entry),1);
      book.seq++;changed=true;
    }
    this.wilmingtonStay=staying;
    // A guest's last position can outlast bedtime by one lease. Remove
    // the pose before resolving any follow trails, retaining the session.
    for(const [k,v] of Object.entries(this.online)){
      if(!resident(book,k)&&closed(staying,now,v.position))v.position=null;
    }
    const seat={device:member,tab:session,tick:data.tick,until:now+lease,position};
    // Space Time follows the assigned character, even on a play-only link.
    const canFollow=players.includes(as);
    const trail=arrive(this.online,as,seat,data,now,canFollow?Infinity:0);
    this.foos.observe(as,seat);
    const canShare=!wilmingtonResident&&indoors(requested)?
      (p,n)=>!closed(this.wilmingtonStay,n,requested)&&!closed(this.wilmingtonStay,n,p):null;
    const motion=this.steps.observe(as,member,data,requested,now+lease,canShare);
    const yard=syncYard(book,playersByRole[as]?.slot??players.indexOf(as),data,now);
    const visitors={};
    for(const role of roster){
      const v=this.online[role];
      if(role===as||!v?.position||v.until<=now)continue;
      if(!wilmingtonResident&&indoors(v.position)&&(blocked||closed(staying,now,v.position)))continue;
      visitors[role]={...v.position,ms:v.until-now};
    }
    // Reuse the existing letters. A sync by a different selected peer must
    // not hide incoming mail or transfer a previous occupant's history.
    const letters={};
    if(data.since!==book.seq){
      const mine=book.letters.filter(e=>e.id>(guest?.since||0)&&(e.who===as||e.to===as));
      if(data.inbox===true)letters.inbox=mine;
      else letters.entries=mine.filter(e=>e.who===other||e.to===other);
    }
    const result=ok({state:'together',...trail,motion,as,other,now,visitors,seq:book.seq,...letters,world:1,yard:yard.reply,
      wilmingtonStay:staying,wilmingtonResident,
      people,roster,profiles,...manageable,foos:this.foos.view(as,accountId),
      telepathy:await telepathyHint(this,book,as,accountId,now),
      presence:visitors[other]||null,presenceMs:visitors[other]?.ms||0});
    return changed||yard.changed?save(result):result;
  }
}
