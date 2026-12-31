// Only the hub's ancestral.run zone can be provisioned here. Never log
// provider bodies, credentials, account IDs, or email addresses.
const {CLOUDFLARE_API_TOKEN:hub,CLOUDFLARE_ACCOUNT_ID:account,
  CLOUDFLARE_ALIAS_API_TOKEN:alias,CLOUDFLARE_EMAIL_API_TOKEN:mail,LEGACY_TOKEN:legacy,CF_API_TOKEN:alternate}=process.env;
const name='ancestral.run', setup=process.argv.includes('--setup');
async function api(token,path,body) {
  const r=await fetch('https://api.cloudflare.com/client/v4/'+path,{
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.timeout(7500)});
  const data=await r.json().catch(()=>({}));
  if(!r.ok||!data.success){
    const code=data.errors?.[0]?.code;
    throw Error('HTTP '+r.status+(Number.isInteger(code)?' CF '+code:''));
  }
  return data.result;
}
function status(error) {
  return /^HTTP \d+( CF \d+)?$/.test(error.message)?error.message:'unavailable';
}
async function lookup(token,domain){
  const zones=await api(token,'zones?name='+domain);
  return zones.find(z=>z.name===domain);
}
async function onboard(){
  const zone=await lookup(hub,name);
  if(!zone||zone.account?.id!==account)throw Error('Wrong zone');
  const path='zones/'+zone.id+'/email/sending/subdomains';
  const seen=new Set();
  for(const [source,token] of Object.entries({mail,hub,alias,legacy,alternate})){
    if(!token||seen.has(token))continue;
    seen.add(token);
    let step='list';
    try {
      const senders=await api(token,path);
      let domain=senders.find(d=>d.name===name);
      if(!domain&&setup){
        step='create';
        domain=await api(token,path,{name,preview_enabled:false});
      }
      if(domain?.enabled){
        console.log('Ancestral Email Sending enabled via '+source+'.');
        return true;
      }
      if(domain) {
        console.log('Ancestral Email Sending disabled by account. Leaving it disabled.');
        return false;
      }
    }catch(e){
      console.log('Ancestral Email Sending '+source+' '+step+': '+status(e));
    }
  }
  return false;
}
async function checkAlternative(token,name){
  let step='zone';
  try {
    const zone=await lookup(token,name);
    if(!zone)return console.log(name+' outside deployment zone access.');
    step='email';
    const senders=await api(token,'zones/'+zone.id+'/email/sending/subdomains');
    console.log(name+' Email Sending accessible. Enabled at root:',senders.some(d=>d.enabled&&d.name===name));
  }catch(e){console.log(name+' '+step+': '+status(e));}
}
try {
  if(!await onboard()){
    if(setup){
      await checkAlternative(hub,'thedynamiclinker.com');
      await checkAlternative(alias||hub,'ld0.org');
      process.exitCode=1;
    }
    console.log('::notice::To provision the sender, use Email Sending Write on ancestral.run or onboard it in Cloudflare.');
  }
}catch(e){
  console.log('::notice::Cloudflare Email Sending zone lookup: '+status(e));
  if(setup)process.exitCode=1;
}
