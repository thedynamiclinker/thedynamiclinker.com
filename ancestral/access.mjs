// Space Time belongs to an installation, not a story name or a save file.
// The HTTP entry point checks this independently on every new pair follow.
// Only the expiry reaches the pair object. No receipts or private keys go
// into a position packet, an invitation, or shared room storage.
const route='https://porch.local/',scope='space-time/v1',minute=60000;
const valid=key=>typeof key==='string'&&/^[a-f0-9]{64}$/.test(key);
const response=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const method={name:'ECDSA',namedCurve:'P-256'};

function internal(env,name,path,data){
  return env.ANCESTRAL_PORCH.getByName(name).fetch(route+path,{method:'POST',body:JSON.stringify(data)});
}

// ANCESTRAL_TOP_SUBSCRIPTIONS is an optional server-only JSON map of
// installation fingerprints (or SHA-256 of wallet keys) to Unix ms expiry.
// Only current, highest-tier members belong in that map. No client claims.
function subscription(env,subject){
  let table=env.ANCESTRAL_TOP_SUBSCRIPTIONS;
  if(typeof table==='string')try{table=JSON.parse(table);}catch{return 0;}
  const until=table?.[subject];
  return Number.isSafeInteger(until)?until:0;
}

async function verify(env,data,digest){
  const {device,wallet}=data.access||{};
  let unavailable=false;
  for(const [type,key] of [['device',device],['wallet',wallet]]){
    if(!valid(key))continue;
    const subject=await digest(key);
    const now=Date.now(),expires=subscription(env,subject);
    const grant=(kind,until=now+24*60*minute)=>({scope,kind,type,subject,issued:now,until});
    if(expires>now)return grant('subscription',Math.min(expires,now+24*60*minute));
    try{
      if(type==='device'){
        const result=await internal(env,'family:v1','',{op:'family-me',family:true,key});
        if(result.ok){
          const info=await result.json();
          if(info.as&&!info.playOnly)return grant('developer');
        }else if(![403,503].includes(result.status))unavailable=true;
      }else{
        const token=await digest('air:live:'+key);
        const result=await internal(env,'air:'+token,'air',{op:'air-entitlements'});
        if(result.ok){
          if((await result.json()).allPermanent===true)return grant('purchases');
        }else unavailable=true;
      }
    }catch{unavailable=true;}
  }
  if(unavailable)throw Error('Cannot verify Space Time right now.');
  return null;
}

export async function canFollow(env,data,digest){
  try{
    const grant=await verify(env,data,digest);
    return grant?Math.min(grant.until,Date.now()+5*minute):0;
  }catch{return 0;}
}

export async function accessStatus(env,data,digest){
  try{
    const grant=await verify(env,data,digest);
    if(!grant)return response({grant:null});
    return await internal(env,'space:signer:v1','space-grant',grant);
  }catch{return response({error:'Cannot verify Space Time right now.'},503);}
}

// Internal Durable Object method only. Generate once under the object's
// concurrency lock. Never return the private key or accept a client grant.
export async function signGrant(db,grant){
  if(grant.scope!==scope||!valid(grant.subject))return response({error:'Invalid grant.'},400);
  let signer=await db.get('space-signer');
  if(!signer){
    const pair=await crypto.subtle.generateKey(method,true,['sign','verify']);
    signer={key:await crypto.subtle.exportKey('jwk',pair.privateKey),public:await crypto.subtle.exportKey('jwk',pair.publicKey)};
    await db.put('space-signer',signer);
  }
  const key=await crypto.subtle.importKey('jwk',signer.key,method,false,['sign']);
  const body=JSON.stringify(grant);
  const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(body));
  return response({grant:body,signature:btoa(String.fromCharCode(...new Uint8Array(signature))),public:signer.public});
}
