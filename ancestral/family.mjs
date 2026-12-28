// Fixed household, distinct from every user-created two-player porch.
// The owner pins the SHA-256 fingerprint shown on their own install. Only
// its random preimage grants authority. Neither a profile nor an inbox does.
import {syncYard} from './yard.mjs';
import {arrive,leave} from './follow.mjs';
import {mailCode} from './mail.mjs';
import {Trust} from './trust.mjs';
const roles=['jason','mei','ramya'],guests=roles.slice(1);
const rand=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
const ok=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(error,status=400)=>ok({error},status);
const pin=/^[0-9a-f]{64}$/;
const tab=/^[0-9a-f]{24}$/;
const lease=10000;
export class Family {
  constructor(db,env,position,digest,steps){
    this.steps=steps;
    this.db=db;this.owner=env.ANCESTRAL_OWNER_SHA256;
    this.position=position;this.digest=digest;this.online={};
  }
  // Internal lookup only. Never return phone numbers, invitations, device
  // fingerprints or the family world key to the mail service.
  async mail(member,to){
    if(!this.owner||!pin.test(this.owner))return ok({});
    const book=await this.db.get('family'),seats=book?.seats||{};
    const owner=this.owner===member;
    const as=owner?'jason':guests.find(k=>seats[k]?.devices.includes(member));
    if(!as){
      const identity=await this.db.get('trust:device:'+member);
      return ok(identity?{identity}:{});
    }
    const people=['jason',...guests.filter(k=>seats[k]?.devices.length)].filter(k=>k!==as);
    const group=k=>this.digest('letters:'+k+':'+(k==='jason'?this.owner:seats[k].mailId||book.id));
    const auth={as,owner,people,group:await group(as)};
    auth.recipients=Object.fromEntries(await Promise.all(people.map(async k=>[k,await group(k)])));
    if(people.includes(to)){
      auth.destination=auth.recipients[to];
      const devices=to==='jason'?[this.owner]:seats[to].devices;
      auth.targets=await Promise.all(devices.map(k=>mailCode(k,this.digest,auth.destination)));
    }
    return ok(auth);
  }
  disconnect(role){
    this.steps.drop(role);leave(this.online,role);
  }
  clearSeat(book,role){
    this.disconnect(role);delete book.pending[role];delete book.seats[role];
    book.letters=book.letters.filter(m=>m.who!==role&&m.to!==role);
    book.seq++;
  }
  async handle(data,member){
    const now=Date.now(),{op,role,session}=data;
    if(op==='family-ready')return ok({ready:!!this.owner&&pin.test(this.owner),fingerprint:member});
    if(!this.owner||!pin.test(this.owner))return err('The first trusted phone still needs to be linked.',503);
    const book=await this.db.get('family')||{id:rand(),seats:{},pending:{},letters:[],seq:0,last:{}};
    const save=async result=>{await this.db.put('family',book);return result;};
    const owner=this.owner===member;
    const as=owner?'jason':guests.find(k=>book.seats[k]?.devices.includes(member));
    const linked=k=>!!book.seats[k]?.devices.length;
    const accountId=owner?'jason':as?book.seats[as].account||'legacy-'+as:null;
    const play=()=>ok({as,id:book.id,other:as==='jason'?(linked('ramya')?'ramya':'mei'):'jason',
      accountId,fingerprint:member,
      people:guests.filter(linked),owner});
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
      if(!as)return ok({left:true});
      const s=book.seats[as];s.devices=s.devices.filter(d=>d!==member);
      if(this.online[as]?.device===member){leave(this.online,as);this.steps.drop(as);}
      return save(ok({left:true}));
    }
    if(!as)return err('This device has no family key.',403);
    if(op==='family-me')return save(play());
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
    const current=this.online[as];
    if(current&&current.until>now&&(current.tab!==session||current.device!==member)&&op!=='take')
      return err('This character is playing on another device.',409);
    const other=data.other;
    if(!roles.includes(other)||other===as)return err('Choose another player.');
    if(!['sync','take','send','answer'].includes(op))return err('This action is unavailable in the family world.');
    const position=this.position(data.position);
    const same=current?.tab===session&&current.device===member;
    if(!Number.isSafeInteger(data.tick))return err('Missing step.');
    // An out-of-order heartbeat is not a transfer to another device (409).
    if(same&&current.tick>=data.tick)return err('An earlier step arrived late.');
    if(data.away){
      // Retain only the sequence watermark until a newer session arrives.
      // A slow movement request must not turn the porch light back on.
      leave(this.online,as);this.steps.drop(as);
      this.online[as]={device:member,tab:session,tick:data.tick,until:0,position:null};
      return ok({away:true});
    }
    let changed=false;
    if(op==='send'){
      if(other!=='jason'&&!linked(other))return err('That player hasn’t joined yet.',409);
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
      const entry=book.letters.find(e=>e.kind==='memory'&&e.id===data.entry&&!e.agreed&&e.to===as&&e.who===other);
      if(!entry)return err('This memory has changed.',409);
      if(data.yes===true)entry.agreed=true;else book.letters.splice(book.letters.indexOf(entry),1);
      book.seq++;changed=true;
    }
    const seat={device:member,tab:session,tick:data.tick,until:now+lease,position};
    const trail=arrive(this.online,as,seat,data,now,Infinity);
    const motion=this.steps.observe(as,member,data,position,now+lease);
    const yard=syncYard(book,roles.indexOf(as),data,now);
    const visitors={};
    for(const role of roles){
      const v=this.online[role];
      if(role!==as&&v?.position&&v.until>now)visitors[role]={...v.position,ms:v.until-now};
    }
    const entries=data.since===book.seq?undefined:book.letters.filter(e=>e.who===as&&e.to===other||e.who===other&&e.to===as);
    const result=ok({state:'together',...trail,motion,as,other,now,visitors,seq:book.seq,entries,world:1,yard:yard.reply,
      people:guests.filter(linked),presence:visitors[other]||null,presenceMs:visitors[other]?.ms||0});
    return changed||yard.changed?save(result):result;
  }
}
