// Each signed-in installation can host one short-lived invitation. Its QR
// and number locate a meeting. Only the original host can admit the device
// that answered, after comparing the same two words on the two screens.
import {portrait} from './trust.mjs';

const id=()=>crypto.randomUUID().replaceAll('-','');
const number=()=>String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,'0');
const words=()=>{
  const [a,b]=crypto.getRandomValues(new Uint8Array(2));
  return ['Red','Blue','Green','Gold','Silver','Pink','Purple','Orange','White','Black','Yellow','Brown','Teal','Violet','Gray','Indigo'][a%16]+' '+
    ['fox','duck','cat','owl','bee','dog','panda','frog','mouse','whale','sheep','bear','horse','rabbit','goat','tiger'][b%16];
};
const visible=({link,code,name,until,answer})=>({link,code,name,until,...(answer?{
  answer:{id:answer.id,match:answer.match,platform:answer.platform}
}:{})});
export const liveMeetings=(book,now)=> (book.come||[]).filter(v=>v.until>now);

export async function come({family,book,data,member,issuer,as,owner,canEdit,admit,save,reply,error,now}){
  const meetings=book.come=liveMeetings(book,now);
  const expired=()=>error('That invitation ended. Ask for a new one in Come.',410);
  const denied=()=>error('Only the inviter can do that.',403);
  const {op}=data,rows=book.identities;
  const unclaimed=async key=>!family.player(book,key)&&!await family.db.get('trust:device:'+key);
  if(op==='identity-come-join'){
    if(issuer)return error('This device is already signed in.',409);
    // Rate limit guesses separately from sign-in delivery. A number alone
    // reveals neither the inviter nor the character, even on a hit.
    const recent=(await family.db.get('come:recent')||[]).filter(a=>now-a.at<60000);
    if(recent.filter(a=>a.source===data.source).length>=12)return error('Wait a minute and try again.',429);
    await family.db.put('come:recent',[...recent.slice(-255),{at:now,source:data.source}]);
    const v=meetings.find(v=>v.link===data.ticket||v.code===data.ticket);
    if(!v||v.host===member)return expired();
    if(v.answer&&v.answer.device!==member)return error('Someone already opened this invitation. Ask for another.',409);
    if(!v.answer){
      for(const m of meetings)if(m.answer?.device===member)delete m.answer;
      for(const row of [book.organizer,...Object.values(rows)])row.requests=row.requests.filter(q=>q.device!==member);
      v.answer={device:member,id:id(),match:words(),platform:['ios','android'].includes(data.platform)?data.platform:'browser'};
    }
    return save({waiting:true,match:v.answer.match,until:v.until});
  }
  if(!issuer)return denied();
  const current=meetings.find(v=>v.host===member&&v.issuer===issuer);
  if(op==='identity-come-status')return reply({invite:current?visible(current):null});
  if(op==='identity-come-open'){
    if(current)return error('Finish or cancel your open invitation first.',409);
    if(meetings.length>=32)return error('Too many open invitations. Try again shortly.',429);
    const role=data.role,row=typeof role==='string'&&Object.hasOwn(rows,role)?rows[role]:null;
    let profile;
    if(role){
      if(!row||!canEdit(row)||row.role===as||row.role==='jason')return denied();
      if(data.ifContactRevision!==(book.contactRevision||0))return error('Your guest list changed. Reopen Come.',409);
    }else{
      profile=portrait(data.profile);
      if(!profile)return error('Enter a name for your guest.');
      delete profile.history;
    }
    let code=number();
    while(meetings.some(v=>v.code===code))code=number();
    const v={link:id(),code,name:row?.name||profile.name,host:member,issuer,until:now+15*60000,
      ...(row?{role:row.role,account:row.account}:{profile})};
    meetings.push(v);
    return save({invite:visible(v)});
  }
  if(!current||current.link!==data.link)return expired();
  const remove=()=>{book.come=meetings.filter(v=>v!==current);};
  if(op==='identity-come-close'){remove();return save({closed:true});}
  if(op!=='identity-come-admit')return error('Unknown invitation action.');
  const {answer,role}=current;
  if(!answer||answer.id!==data.answer||!await unclaimed(answer.device))return expired();
  let row;
  if(role){
    row=rows[role];
    if(!row||row.account!==current.account||!canEdit(row)||role==='jason'||role===as)return denied();
  }else{
    const used=new Set([...Object.keys(rows),...Object.keys(book.players)].filter(k=>k.startsWith('p')));
    if(used.size>=24)return error('Remove an unused player in Manage access first.',409);
    let role;
    do{role='p'+id().slice(0,12);}while(used.has(role));
    const from=owner?'Jason':rows[as]?.name||(await family.db.get('trust:profile:'+issuer))?.name||'Inviter';
    row={role,name:current.name,profile:current.profile,issuer,from,at:now,account:id(),requests:[]};
    rows[role]=row;
    book.contactRevision=(book.contactRevision||0)+1;
  }
  return admit(row,answer.device,'come',answer.platform,true,{confirmed:true,role:row.role},remove);
}
