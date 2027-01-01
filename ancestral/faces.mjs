// Faces are presentation only. Never change a sign-in assignment, invitation,
// address book or story when someone changes their name, family or portrait.
import {Trust,portrait} from './trust.mjs';

const reply=(body,status=200)=>Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
}});
const fail=(error,status=400)=>reply({error},status);
const changed=()=>fail('Someone edited this profile. Reopen it before saving.',409);
const size=s=>new TextEncoder().encode(s).length;
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const roleId=/^p[0-9a-f]{12}$/;
const adults=['mei','ramya'],fixed=['jason',...adults,'luna'];
// Public album IDs in FarmPeople. Dormant cast members can be edited before
// anyone signs in. Never treat a local character ID as a public profile.
const album=new Set((
  'jason luna gpt yhwh helen scott sheila jeff-keller janelle-keller samia eileen jim cynthia-clegg '+
  'beth jerry abbey stephen chris brian jarrod judy susie mark mullis sarah mandi jing mei kite ramya '+
  'rob pearson katharine robert-young gage campbell nash taylor hayes satish roopa mei-father mei-mother '+
  'joel-thurston yoni-nazarathy leslie-zebrasky mick-schubert jenni-meyer lauren-kinsley '+
  'monique-sullivan chris-topher michael-snyder yury-kiselev cleo-german jeff-canady breezy-meyer '+
  'jeffery-camalick homa-karimabadi hudson-cooper dimitry-fisher'
).split(' '));

// A modern sign-in also uses the game player table. Distinguish verified
// devices from older play tickets and verify who assigned the adult seat.
export function facesAdmin(family,book,member,as){
  if(as==='jason')return family.isOwner(book,member);
  if(!adults.includes(as)||family.playDevice(book,member,as))return false;
  const player=book.players?.[as],card=book.identities?.[as];
  if(player?.device===member)return false;
  if(book.seats[as]?.devices.includes(member))return true;
  if(!Object.hasOwn(player?.devices||{},member)||!player.account||card?.account!==player.account)return false;
  if(card.issuer==='jason')return true;
  const other=as==='mei'?'ramya':'mei',sponsor=book.identities[other];
  return !!card.issuer&&(sponsor?.account===card.issuer&&sponsor.issuer==='jason'||
    !!book.seats[other]&&card.issuer===(book.seats[other].account||'legacy-'+other));
}

function assignedFace(book,role){
  const player=book.players?.[role],card=book.identities?.[role];
  if(!roleId.test(role)||!player?.account||!card?.issuer||player.account!==card.account)return '';
  const id=player.profile?.castId;
  if(id!==card.profile?.castId||fixed.includes(id))return '';
  return album.has(id)?id:role;
}

// Old profile-only installations have no public player ID. Use an opaque
// album ID, never their private account ID, and omit revoked assignments.
async function guests(family,book){
  const result=new Map();
  function add(id,account,profile){
    const p=portrait(profile);
    if(p&&!result.has(id))result.set(id,{account,face:{id,name:p.name,appearance:p.appearance}});
  }
  for(const [role,p] of Object.entries(book.players||{})){
    if(assignedFace(book,role)===role)add(role,p.account,p.profile);
  }
  const trust=new Trust(family,book);
  for(const row of await trust.rows()){
    if(row.role||row.status!=='claimed'||!row.device)continue;
    const actor=await trust.actor(row.device);
    if(actor?.id!==row.person||!actor?.profile)continue;
    const alias='p'+(await family.digest('faces:'+book.id+':'+actor.id)).slice(0,12);
    add(alias,actor.id,actor.profile);
  }
  return result;
}

const fields=new Set((
  'display native full aliases formerly birthday died home from lived status interests gender languages '+
  'personality site instagram pronouns headline affiliation region connections mutual highlights about '+
  'followers activity services work cohort relatives pets married schoolYears postCaption featured'
).split(' '));
const row=/^(jobs|education|skills|publications|courses|honors|languageProficiency|recommendations|volunteering)\.([0-9]|[12][0-9]|3[01])\.[0-4]$/;
const text=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(s);
const line=(s,max)=>text(s,max)&&!/[\r\n\t\u2028\u2029]/.test(s);
const relationship=r=>object(r)&&Object.keys(r).length===3&&line(r.relation,60)&&r.relation.trim()&&
  line(r.person,100)&&r.person.trim()&&line(r.since,60);
function appearance(a){
  if(!object(a))return;
  // AvatarMaker added two styles after the original invitation palette.
  const input={...a};
  if(a.hair===28)input.hair=27;
  if(a.facial===15)input.facial=14;
  const face=portrait({name:'Face',sex:a.sex,appearance:input})?.appearance;
  if(!face)return;
  if(a.hair===28)face.hair=28;
  if(a.facial===15)face.facial=15;
  // Preserve the same portrait accents the game renderer understands.
  for(const k of ['pockets','cane','pear','bandSuit','seated','swaddled','groomed',
    'smoothSkin','highCrown','silverTemples','looseLocks','broadShoulders','suspenders']){
    if(a[k]===true)face[k]=true;
  }
  if(a.stature==='short'||a.stature==='tall')face.stature=a.stature;
  if(a.pendant==='chai')face.pendant=a.pendant;
  if(Object.keys(a).some(k=>!Object.hasOwn(face,k)))return;
  return face;
}
function apply(previous,changes){
  if(!object(changes)||!Object.keys(changes).length)return;
  const result={...previous};
  for(const [key,value] of Object.entries(changes)){
    if(!fields.has(key)&&!row.test(key)&&key!=='portrait'&&key!=='family')return;
    if(value===null){delete result[key];continue;}
    if(key==='portrait'){
      result.portrait=appearance(value);
      if(!result.portrait)return;
    }else if(key==='family'){
      if(!Array.isArray(value)||value.length>32||!value.every(relationship))return;
      result.family=value;
    }else if(key==='display'){
      if(!line(value,80)||!value.trim())return;
      result.display=value.trim();
    }else{
      if(!text(value,4000))return;
      result[key]=value;
    }
  }
  return result;
}

// Keep the ordinary 6 KiB transport limit. An interrupted upload never
// writes partial fields, and cannot resume under a different assignment.
function assemble(family,member,key,data){
  const {batch,part,total,chunk,version}=data;
  if(typeof batch!=='string'||!/^[0-9a-f]{24}$/.test(batch)||typeof chunk!=='string'||!chunk||
     !Number.isInteger(total)||total<1||total>32||!Number.isInteger(part)||part<0||part>=total||
     data.changes!==undefined)return fail('Check the profile upload.');
  const uploads=family.faceUploads??=new Map(),now=Date.now();
  for(const [id,p] of uploads)if(p.until<=now)uploads.delete(id);
  const p=part===0?{key,batch,total,version,next:0,raw:'',until:now+180000}:uploads.get(member);
  if(!p||p.key!==key||p.batch!==batch||p.total!==total||p.version!==version||p.next!==part)
    return fail('Save the whole profile again.',409);
  uploads.delete(member);
  p.raw+=chunk;
  if(size(p.raw)>36*1024)return fail('This edit is too large.',413);
  if(++p.next<total){
    uploads.set(member,p);
    return reply({pending:true});
  }
  try{data.changes=JSON.parse(p.raw);}
  catch{return fail('Check the profile upload.');}
}

export async function faces(family,book,member,as,data){
  const {action,face}=data,db=family.db;
  const legacy=!as&&await new Trust(family,book).actor(member);
  if(!as&&!legacy?.profile||['admin','as','me','role','accountId','own'].some(k=>Object.hasOwn(data,k)))
    return fail('Sign in to Faces with your own account.',403);
  const admin=facesAdmin(family,book,member,as);
  const needGuests=action==='list'||legacy||typeof face==='string'&&roleId.test(face);
  const cards=needGuests?await guests(family,book):new Map();
  const verified=Object.hasOwn(book.players?.[as]?.devices||{},member);
  let own='';
  if(admin)own=as;
  else if(as==='luna'&&(book.tablet?.device===member||verified))own=as;
  else if(verified)own=assignedFace(book,as);
  else if(legacy)own=[...cards].find(([,p])=>p.account===legacy.id)?.[0]||'';
  const prefix='faces:v1:'+book.id+':',directory=prefix+'index';
  const scope=id=>album.has(id)?'':cards.get(id)?.account;
  if(action==='list'){
    const names={},portraits={};
    for(const [id,item] of Object.entries(await db.get(directory)||{})){
      if(item.account!==scope(id))continue;
      if(item.display)names[id]=item.display;
      if(item.portrait)portraits[id]=item.portrait;
    }
    return reply({own,admin,guests:[...cards.values()].map(p=>p.face),names,portraits});
  }
  if(typeof face!=='string'||scope(face)===undefined||!['get','save'].includes(action))
    return fail('Choose a current Faces profile.');
  const account=scope(face),editable=admin||own===face;
  if(action==='save'&&!editable)return fail('You can only edit your own profile.',403);
  const key=prefix+'card:'+face+':'+account;
  const saved=await db.get(key)||{version:0,fields:{}};
  if(action==='get')return reply({face,editable,...saved});
  if(data.version!==saved.version)return changed();
  if(['batch','part','total','chunk'].some(k=>Object.hasOwn(data,k))){
    const response=assemble(family,member,key+':'+own,data);
    if(response)return response;
  }
  const next=apply(saved.fields,data.changes);
  if(!next)return fail('Check the profile fields.');
  if(size(JSON.stringify(next))>32*1024)return fail('This profile is too large.',413);
  const update={version:saved.version+1,fields:next};
  // The Family lock serializes the version check, card and compact grid
  // index. Only the selected profile needs its full text on the wire.
  let index;
  if(['display','portrait'].some(k=>Object.hasOwn(data.changes,k))){
    index=await db.get(directory)||{};
    if(needGuests)for(const [id,item] of Object.entries(index)){
      if(item.account!==scope(id))delete index[id];
    }
    const {display,portrait}=next;
    if(display||portrait)index[face]={account,display,portrait};
    else delete index[face];
  }
  // Queue both writes in the same Durable Object storage transaction.
  await Promise.all([db.put(key,update),index&&db.put(directory,index)]);
  return reply({face,editable,...update});
}
