// Use the game's own sending domain. No provider tokens are passed to the
// app. Existing disabled domains, account plans and inbound mail stay intact.
const {CLOUDFLARE_API_TOKEN:token,CLOUDFLARE_ACCOUNT_ID:account}=process.env;
const name='ancestral.run';
let step='zone lookup';
async function api(path,body) {
  const r=await fetch('https://api.cloudflare.com/client/v4/'+path,{
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.timeout(7500)});
  if(!r.ok)throw Error('HTTP '+r.status);
  const data=await r.json();
  if(!data.success)throw Error('Request declined');
  return data.result;
}
try {
  const zones=await api('zones?name='+name+'&account.id='+account);
  const zone=zones.find(z=>z.name===name);
  if(!zone)throw Error('Sending zone unavailable');
  step='sending domain lookup';
  const route='zones/'+zone.id+'/email/sending/subdomains';
  const senders=await api(route);
  let domain=senders.find(d=>d.name===name);
  if(!domain){
    step='sign-in sender setup';
    domain=await api(route,{name});
  }
  console.log('Ancestral Email Sending enabled:',!!domain?.enabled);
} catch(e) {
  console.log('::notice::Cloudflare Email Sending '+step+' unavailable ('+
    (/^HTTP \d+$/.test(e.message)?e.message:'check zone access')+').');
}
