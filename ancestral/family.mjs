// Fixed household, distinct from every user-created two-player porch.
// The owner pins the SHA-256 fingerprint shown on their own install. Only
// its random preimage grants authority. Neither a profile nor an inbox does.
import {syncYard} from './yard.mjs';
import {arrive,leave} from './follow.mjs';
const roles=['jason','mei','ramya'],guests=roles.slice(1);
const nowCode=()=> {
  const n=new Uint32Array(1);
  do{crypto.getRandomValues(n);}while(n[0]>=4200000000);
  return String(n[0]%100000000).padStart(8,'0');
};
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
  async handle(data,member){
    const now=Date.now(),{op,role,session}=data;
    if(op==='family-ready')return ok({ready:!!this.owner&&pin.test(this.owner),fingerprint:member});
    if(!this.owner||!pin.test(this.owner))return err('The first trusted phone still needs to be linked.',503);
    const book=await this.db.get('family')||{id:rand(),seats:{},pending:{},letters:[],seq:0,last:{}};
    const save=async result=>{await this.db.put('family',book);return result;};
    const owner=this.owner===member;
    const as=owner?'jason':guests.find(k=>book.seats[k]?.devices.includes(member));
    const play=()=>ok({as,id:book.id,other:as==='jason'?(book.seats.ramya?'ramya':'mei'):'jason',
      people:guests.filter(k=>book.seats[k]),owner});
    const admin=()=>ok({owner:true,seats:guests.map(role=>{
      const s=book.seats[role],p=book.pending[role];
      return {role,phone:s?.phone,devices:s?.devices.length||0,waiting:p?.until>now?p.phone:''};
    })});
    if(op==='family-prove'){
      if(as)return err('This device already has a character. Sign out first.',409);
      const target=guests.find(k=>book.pending[k]?.ticket===data.ticket),p=book.pending[target];
      if(!p||p.until<=now)return err('This invitation is no longer open. Ask for a fresh text.',410);
      if(typeof data.code!=='string'||!/^\d{8}$/.test(data.code))return err('Enter all eight digits.');
      if(await this.digest(p.ticket+':'+data.code)!==p.proof){
        if(--p.tries<=0)delete book.pending[target];
        return save(err(p.tries?'That code didn’t match.':'Too many tries. Ask for another invitation.',p.tries?403:429));
      }
      const existing=book.seats[target];
      if(existing&&existing.phone!==p.phone)return err('This assignment changed.',409);
      const seat=book.seats[target]??={phone:p.phone,devices:[]};
      seat.devices.push(member);
      if(seat.devices.length>8&&seat.devices.shift()===this.online[target]?.device){
        leave(this.online,target);this.steps.drop(target);
      }
      delete book.pending[target];
      return save(ok({as:target,id:book.id,other:'jason',owner:false}));
    }
    if(!as)return err('This device has no family key.',403);
    if(op==='family-me')return save(play());
    if(op==='family-logout'){
      if(owner)return err('Remove or change the trusted device fingerprint first.',409);
      const s=book.seats[as];s.devices=s.devices.filter(d=>d!==member);
      if(this.online[as]?.device===member){leave(this.online,as);this.steps.drop(as);}
      return save(ok({left:true}));
    }
    if(op.startsWith('family-')){
      if(!owner)return err('Only the family organizer can assign characters.',403);
      if(op==='family-list')return admin();
      if(!guests.includes(role))return err('Choose a character.');
      if(op==='family-cancel'){delete book.pending[role];return save(admin());}
      if(op==='family-revoke'){
        this.steps.drop(role);leave(this.online,role);delete book.pending[role];delete book.seats[role];
        book.letters=book.letters.filter(m=>m.who!==role&&m.to!==role);
        book.seq++;return save(admin());
      }
      if(op!=='family-invite')return err('Unknown action.');
      const phone=data.phone;
      if(typeof phone!=='string'||!/^\+[1-9][0-9]{6,14}$/.test(phone))return err('Use a number with country code.');
      if(guests.some(k=>k!==role&&(book.seats[k]?.phone===phone||book.pending[k]?.until>now&&book.pending[k].phone===phone)))
        return err('That number is already assigned to another character.',409);
      if(book.seats[role]&&book.seats[role].phone!==phone)return err('Remove the previous assignment first.',409);
      if(book.pending[role]?.until>now+570000)return err('Wait 30 seconds before sending another code.',429);
      const ticket=rand(),code=nowCode(),until=now+600000;
      book.pending[role]={ticket,phone,proof:await this.digest(ticket+':'+code),tries:5,until};
      // Only the trusted organizer receives the draft. They deliver it using
      // the phone's own SMS app, addressed to the number they selected.
      return save(ok({ticket,code,phone,role,until}));
    }
    if(book.id!==data.id||!tab.test(session)||typeof session!=='string')return err('Check your character key.',403);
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
      if(other!=='jason'&&!book.seats[other])return err('That player hasn’t joined yet.',409);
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
      people:guests.filter(k=>book.seats[k]),presence:visitors[other]||null,presenceMs:visitors[other]?.ms||0});
    return changed||yard.changed?save(result):result;
  }
}
