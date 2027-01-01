// The family object owns permissions and metadata. R2 handles the bytes.
// Part URLs contain a temporary, single-upload grant, never a player key.
import {facesAdmin} from './faces.mjs';
export const maxAttachmentBytes=5*1024**3;
const partSize=8*1024**2,hour=3600000;
const secret=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(error,status=400)=>reply({error},status);
const expired=()=>fail('This transfer expired. Reopen the attachment.',403);
const movie=type=>['video/mp4','video/webm','video/quicktime'].includes(type);
const one=(sql,s,...params)=>sql.exec(s,...params).toArray()[0];
export const fileSchema=`
 CREATE TABLE IF NOT EXISTS what_uploads (
   ticket TEXT PRIMARY KEY, device TEXT, owner TEXT, nonce TEXT, room TEXT, audience TEXT,
   source TEXT UNIQUE, upload TEXT, name TEXT, type TEXT, size INTEGER, expires INTEGER,
   UNIQUE(owner,nonce)
 );
 CREATE INDEX IF NOT EXISTS what_upload_expiry ON what_uploads(expires);
 CREATE TABLE IF NOT EXISTS what_parts (
   ticket TEXT, part INTEGER, etag TEXT, lease TEXT, until INTEGER, PRIMARY KEY(ticket,part)
 );
 CREATE TABLE IF NOT EXISTS what_files (
   message INTEGER PRIMARY KEY, ticket TEXT UNIQUE, source TEXT UNIQUE, name TEXT, type TEXT, size INTEGER
 );
 CREATE TABLE IF NOT EXISTS what_downloads (
   ticket TEXT PRIMARY KEY, device TEXT, owner TEXT, message INTEGER, expires INTEGER
 );
 CREATE INDEX IF NOT EXISTS what_download_expiry ON what_downloads(expires);
`;

function mediaType(name,type){
  type=typeof type==='string'?type.split(';',1)[0].trim().toLowerCase():'';
  if(!/^[a-z0-9!#$&^_.+-]{1,96}\/[a-z0-9!#$&^_.+-]{1,96}$/.test(type)||type==='application/octet-stream'){
    if(/\.(mp4|m4v)$/i.test(name))return 'video/mp4';
    if(/\.mov$/i.test(name))return 'video/quicktime';
    if(/\.webm$/i.test(name))return 'video/webm';
    return 'application/octet-stream';
  }
  return type;
}
function removeStage(sql,ticket){
  sql.exec('DELETE FROM what_parts WHERE ticket=?',ticket);
  sql.exec('DELETE FROM what_uploads WHERE ticket=?',ticket);
}
function discard(family,row){
  // Published objects have no staging row. A cancelled/expired upload may
  // already have completed in R2 if a prior message transaction was interrupted.
  removeStage(family.db.sql,row.ticket);
  const bucket=family.env.WHAT_MEDIA;
  family.ctx.waitUntil((async()=>{
    try{await bucket.resumeMultipartUpload(row.source,row.upload).abort();}catch{}
    await bucket.delete(row.source);
  })().catch(()=>{}));
}
const audience=ids=>[...ids].sort().join(',');
const uploadToken=(family,key,source)=>family.digest('what-upload:v1:'+source+':'+key);
export async function startFile(family,device,self,room,ids,data){
  const {nonce,name,size}=data,sql=family.db.sql,now=Date.now(),bucket=family.env.WHAT_MEDIA;
  if(!Number.isSafeInteger(size)||size<1||size>maxAttachmentBytes)return fail('Choose a file up to 5 GiB.',413);
  if(typeof name!=='string'||!name.trim()||name.length>255||/^\.+$/.test(name)||
     /[\\/\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(name)||!name.isWellFormed())
    return fail('Choose a file with a valid name.');
  const type=mediaType(name,data.type);
  if(one(sql,'SELECT 1 FROM what_messages WHERE sender=? AND nonce=?',self,nonce))
    return fail('Message number already used.',409);
  for(const row of sql.exec('SELECT * FROM what_uploads WHERE expires<=? LIMIT 32',now).toArray())discard(family,row);
  let row=one(sql,'SELECT * FROM what_uploads WHERE owner=? AND nonce=?',self,nonce);
  if(row){
    if(row.device!==device||row.room!==room||row.audience!==audience(ids)||row.size!==size||row.type!==type||row.name!==name||row.expires<=now)
      return fail('Start a new upload for this file.',409);
  }else{
    if(one(sql,'SELECT count(*) AS n FROM what_uploads WHERE owner=?',self).n>=16)
      return fail('Finish or cancel another upload first.',429);
    const source='what/'+random(),ticket=await family.digest(await uploadToken(family,data.key,source));
    let upload;
    try{upload=await bucket.createMultipartUpload(source);}
    catch{return fail('Could not start this upload. Try again.',503);}
    sql.exec('INSERT INTO what_uploads VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      ticket,device,self,nonce,room,audience(ids),source,upload.uploadId,name,type,size,now+24*hour);
    row={source};
  }
  return reply({token:await uploadToken(family,data.key,row.source),partSize,parts:Math.ceil(size/partSize)});
}
export async function cancelFile(family,device,self,token){
  if(!secret(token))return expired();
  const sql=family.db.sql,row=one(sql,'SELECT * FROM what_uploads WHERE ticket=? AND device=? AND owner=?',
    await family.digest(token),device,self);
  if(row)discard(family,row);
  return reply({cancelled:true});
}
export async function stagedFile(family,device,self,room,ids,data,previous){
  if(!secret(data.upload))return expired();
  const ticket=await family.digest(data.upload),sql=family.db.sql;
  // A lost response must not complete another upload or send a second alert.
  const row=previous?one(sql,'SELECT * FROM what_files WHERE ticket=? AND message=?',ticket,previous.id):
    one(sql,'SELECT * FROM what_uploads WHERE ticket=? AND owner=? AND device=? AND nonce=? AND room=? AND audience=?',
      ticket,self,device,data.nonce,room,audience(ids));
  if(!row||!previous&&row.expires<=Date.now())return expired();
  return {...row,kind:movie(row.type)?'movie':'file'};
}
export async function completeFile(family,row){
  const sql=family.db.sql,bucket=family.env.WHAT_MEDIA;
  const parts=sql.exec('SELECT part+1 AS partNumber,etag FROM what_parts WHERE ticket=? AND etag IS NOT NULL ORDER BY part',row.ticket).toArray();
  if(parts.length!==Math.ceil(row.size/partSize))return fail('Wait for every part to upload.',409);
  try{
    // Recover if R2 finished just before a worker restart.
    const object=await bucket.head(row.source)||await bucket.resumeMultipartUpload(row.source,row.upload).complete(parts);
    if(object.size!==row.size){discard(family,row);return fail('Upload size did not match. Please try again.',409);}
  }catch{return fail('Could not finish this file. Try again.',503);}
}
export function attachFile(sql,message,row){
  sql.exec('INSERT INTO what_files VALUES(?,?,?,?,?,?)',message,row.ticket,row.source,row.name,row.type,row.size);
  removeStage(sql,row.ticket);
}
export async function downloadFile(family,device,self,room,message){
  if(!Number.isSafeInteger(message))return fail('Choose an attachment.');
  const sql=family.db.sql,now=Date.now();
  const file=one(sql,`SELECT f.name,f.type,f.size FROM what_files f JOIN what_messages m ON m.id=f.message
    WHERE m.room=? AND m.id=?`,room,message);
  if(!file)return fail('Attachment unavailable.',404);
  const token=random(),ticket=await family.digest(token);
  sql.exec('DELETE FROM what_downloads WHERE expires<=?',now);
  sql.exec('INSERT INTO what_downloads VALUES(?,?,?,?,?)',ticket,device,self,message,now+hour);
  return reply({token,...file});
}

// Revalidate the original installation and mailbox for each part or byte range.
// The only caller is the Worker's private Durable Object stub.
export async function fileAccess(family,book,sql,mailbox,data){
  const {token,part,op}=data,now=Date.now();
  if(!book||!secret(token))return expired();
  const ticket=await family.digest(token);
  const row=op==='read'?one(sql,`SELECT d.device,d.owner,f.source,f.name,f.type,f.size FROM what_downloads d
    JOIN what_files f ON f.message=d.message JOIN what_messages m ON m.id=d.message
    JOIN what_members u ON u.room=m.room AND u.account=d.owner
    WHERE d.ticket=? AND d.expires>?`,ticket,now):
    one(sql,'SELECT * FROM what_uploads WHERE ticket=? AND expires>?',ticket,now);
  if(!row)return expired();
  const card=family.gameCard(book,row.device);
  if(!card||row.owner!==await mailbox(family,book,card.role,card.account))return expired();
  if(op==='read')return reply({source:row.source,name:row.name,type:row.type,size:row.size});
  if(!facesAdmin(family,book,row.device,card.role))return expired();
  if(!Number.isInteger(part)||part<0||part>=Math.ceil(row.size/partSize))return fail('Invalid upload part.');
  if(op==='part'){
    const length=Math.min(partSize,row.size-part*partSize);
    if(data.length!==null&&data.length!==length)return fail('Check the upload part length.',400);
    const prior=one(sql,'SELECT etag,until FROM what_parts WHERE ticket=? AND part=?',ticket,part);
    if(prior?.etag)return reply({done:true});
    if(prior?.until>now)return fail('That part is still uploading.',409);
    const lease=random();
    sql.exec('INSERT OR REPLACE INTO what_parts VALUES(?,?,NULL,?,?)',ticket,part,lease,now+5*60000);
    return reply({source:row.source,upload:row.upload,length,lease});
  }
  if(op!=='record'||!secret(data.lease)||data.etag!==null&&typeof data.etag!=='string')return expired();
  const saved=one(sql,`UPDATE what_parts SET etag=?,lease=NULL,until=NULL
    WHERE ticket=? AND part=? AND lease=? RETURNING part`,data.etag,ticket,part,data.lease);
  return saved?reply({part}):fail('Retry this upload part.',409);
}

const cors={
  'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, HEAD, PUT, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type, Range','Access-Control-Expose-Headers':'Content-Range, Content-Length, Accept-Ranges, Content-Disposition',
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; sandbox",'X-Robots-Tag':'noindex, nofollow'
};
function rangeOf(value,size){
  const match=/^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if(!match||!match[1]&&!match[2])return null;
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
  const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||end<start)return null;
  return {offset:start,length:end-start+1};
}
function disposition(name,inline){
  const fallback=name.replace(/[^a-zA-Z0-9 ._()-]/g,'_');
  const encoded=encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
  return (inline?'inline':'attachment')+'; filename="'+fallback+'"; filename*=UTF-8\'\''+encoded;
}
async function uploadPart(request,bucket,grant,part){
  const upload=bucket.resumeMultipartUpload(grant.source,grant.upload);
  if(request.headers.has('Content-Length'))return upload.uploadPart(part+1,request.body);
  // A chunked request has no known length. Keep a single part streaming and
  // reject both short and long bodies before recording its ETag.
  const stream=new FixedLengthStream(grant.length);
  const [saved]=await Promise.all([upload.uploadPart(part+1,stream.readable),request.body.pipeTo(stream.writable)]);
  return saved;
}
export async function whatFiles(request,env){
  const match=/^\/yhwh\/ios\/ancestral\/api\/what-files\/([a-f0-9]{64})(?:\/(0|[1-9]\d{0,2}))?$/.exec(new URL(request.url).pathname);
  const error=(status,extra)=>new Response(null,{status,headers:{...cors,...extra}});
  if(!match)return error(404);
  if(request.method==='OPTIONS')return error(204);
  if(!env.WHAT_MEDIA||!env.ANCESTRAL_PORCH)return error(503);
  const token=match[1],part=match[2]===undefined?null:Number(match[2]);
  const rpc=async(op,fields={})=>{
    const res=await env.ANCESTRAL_PORCH.getByName('family:v1').fetch('https://porch.local/what-files',{
      method:'POST',body:JSON.stringify({op,token,part,...fields})
    });
    return res.ok?res.json():{error:res.status};
  };
  try{
    if(part!==null){
      if(request.method!=='PUT')return error(405);
      if(!request.body||request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/octet-stream'||
         request.headers.has('Content-Encoding'))return error(415);
      const length=request.headers.has('Content-Length')?Number(request.headers.get('Content-Length')):null;
      const grant=await rpc('part',{length});
      if(grant.error)return error(grant.error);
      if(!grant.done){
        let etag=null;
        try{etag=(await uploadPart(request,env.WHAT_MEDIA,grant,part)).etag;}
        finally{
          const recorded=await rpc('record',{lease:grant.lease,etag});
          if(recorded.error)return error(recorded.error);
        }
      }
      return Response.json({part},{headers:cors});
    }
    if(!['GET','HEAD'].includes(request.method))return error(405);
    const file=await rpc('read');
    if(file.error)return error(file.error);
    const {source,size,type,name}=file;
    const requested=request.headers.get('Range');
    const range=requested===null?undefined:rangeOf(requested,size);
    if(range===null)return error(416,{'Content-Range':'bytes */'+size});
    const object=request.method==='HEAD'?await env.WHAT_MEDIA.head(source):await env.WHAT_MEDIA.get(source,range?{range}:{});
    if(!object||object.size!==size)return error(404);
    const headers={...cors,'Accept-Ranges':'bytes','Content-Length':String(range?.length??size),
      'Content-Type':movie(type)?type:'application/octet-stream','Content-Disposition':disposition(name,movie(type))};
    if(range)headers['Content-Range']='bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+size;
    return new Response(request.method==='HEAD'?null:object.body,{headers,status:range?206:200});
  }catch{return error(503);}
}
