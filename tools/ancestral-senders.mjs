// Run only on the hosted publisher. Report capabilities, never credentials,
// account identifiers, email addresses or provider response bodies.
const {CLOUDFLARE_API_TOKEN:token,CLOUDFLARE_ACCOUNT_ID:account}=process.env;
async function api(path) {
  const r=await fetch('https://api.cloudflare.com/client/v4/'+path,{
    headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error('HTTP '+r.status);
  const data=await r.json();
  if(!data.success)throw Error('Request declined');
  return data.result;
}
try {
  const zones=await api('zones?name=thedynamiclinker.com&account.id='+account);
  const zone=zones.find(z=>z.name==='thedynamiclinker.com');
  if(!zone)throw Error('Sending zone unavailable');
  const senders=await api('zones/'+zone.id+'/email/sending/subdomains');
  console.log('Ancestral Email Sending access available. Sending domain enabled:',
    senders.some(d=>d.enabled&&['thedynamiclinker.com','ancestral.thedynamiclinker.com'].includes(d.name)));
} catch(e) {
  console.log('::notice::Cloudflare Email Sending lookup unavailable ('+ (/^HTTP \d+$/.test(e.message)?e.message:'check zone access')+').');
}
