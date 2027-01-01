// The existing family lock serializes access. Never include project summaries
// in the game snapshot, mail, trust graph, or shared public app files.
const response=(body,status=200)=>Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
}});
const error=(message,status=400)=>response({error:message},status);
const text=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s);
const redact=s=>s.trim().replace(/[^\s@]+@[^\s@]+/gu,'[email]')
  .replace(/(?:\+?\d[. ()-]*){9,}\d/g,'[phone]');
const fields=['id','title','description','partner','stage'];
function summary(item){
  if(!item||typeof item!=='object'||Object.keys(item).some(key=>!fields.includes(key)))return;
  const {id,title,description='',partner,stage='Idea'}=item;
  if(typeof id!=='string'||!/^[a-zA-Z0-9._:-]{1,96}$/.test(id)||
    !text(title,180)||!title.trim()||!text(description,512)||
    !text(partner,48)||!/^\p{L}[\p{L}\p{M}.'’-]*$/u.test(partner)||
    !['Idea','Building','Launched','Paused'].includes(stage))return;
  return {id,title:redact(title),description:redact(description),partner,stage};
}

export async function familyIdeas(family,book,member,as,accountId,data){
  const owner=as==='jason'&&family.isOwner(book,member);
  const seat=['mei','ramya'].includes(as)&&book.seats[as]?.devices.includes(member);
  if(!(owner||seat)||book.tablet?.device===member||family.playDevice(book,member)||
    (data.as!==undefined&&data.as!==as)||(data.accountId!==undefined&&data.accountId!==accountId))
    return error('Use a current adult household key.',403);
  const prefix='family-ideas:v1:'+book.id+':'+(family.owner||'organizer')+':';
  const key=prefix+member;
  const {batch,part,total}=data,chunked=batch!==undefined||part!==undefined||total!==undefined;
  let items;
  if(data.items!==undefined||chunked){
    if(!owner)return error('Only Jason can sync project summaries.',403);
    if(!Array.isArray(data.items))return error('Expected a list of project summaries.');
    if(new TextEncoder().encode(JSON.stringify(data.items)).length>5000)
      return error('Send this list in smaller parts.',413);
    items=data.items.map(summary);
    if(items.some(item=>!item))return error('Send only a project ID, title, short description, partner first name and stage.');
    // One bounded, temporary upload per owner installation. Only replace
    // a complete snapshot after all parts arrive, including after retries.
    const uploads=family.ideaUploads??=new Map(),now=Date.now();
    for(const [source,upload] of uploads)if(upload.until<=now)uploads.delete(source);
    if(chunked){
      if(!items.length||typeof batch!=='string'||!/^[a-f0-9]{24}$/.test(batch)||
        !Number.isInteger(total)||total<1||total>64||!Number.isInteger(part)||part<0||part>=total)
        return error('Check the batch and part numbers.');
      const pending=part===0?{batch,total,next:0,items:[],until:now+300000}:uploads.get(key);
      if(!pending||pending.batch!==batch||pending.total!==total||pending.next!==part)
        return error('Restart the interrupted upload.',409);
      pending.items.push(...items);
      if(++pending.next<total){
        uploads.set(key,pending);
        return response({pending:true});
      }
      items=pending.items;
    }
    uploads.delete(key);
    if(new Set(items.map(item=>item.id)).size!==items.length)return error('Duplicate project ID.');
  }
  // A fresh installation has no projects. A partial or empty submission
  // cannot erase another phone's list. Disconnected keys drop out of view.
  const devices=family.ownerDevices(book);
  const shelves=await Promise.all(devices.map(device=>family.db.get(prefix+device)));
  if(items?.length){
    const index=devices.indexOf(member);
    if(JSON.stringify(shelves[index]?.items)!==JSON.stringify(items)){
      const at=Math.max(Date.now(),...shelves.map(s=>(s?.at||0)+1));
      shelves[index]={items,at};
      await family.db.put(key,shelves[index]);
    }
  }
  const merged=new Map();
  for(const shelf of shelves.filter(Boolean).sort((a,b)=>b.at-a.at))
    for(const item of shelf.items)if(!merged.has(item.id))merged.set(item.id,item);
  return response({items:[...merged.values()]});
}
