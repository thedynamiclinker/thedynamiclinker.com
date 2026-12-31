// Fixed game locations only. The provider never gets a device position,
// player ID, credentials or a request for an arbitrary URL.
// FarmTowns ID -> latitude, longitude, reporting station. Keep both providers
// together so a new town can't be added to just one of them.
const cities={
  edmonton:[53.546,-113.494,'CYEG'],santabarbara:[34.42,-119.698,'KSBA'],
  escondido:[33.119,-117.087,'KRNM'],sandiego:[32.716,-117.161,'KSAN'],
  carlsbad:[33.158,-117.351,'KCRQ'],lajolla:[32.84,-117.274,'KMYF'],
  austin:[30.267,-97.743,'KAUS'],boone:[36.217,-81.675,'KTNB'],charlotte:[35.227,-80.843,'KCLT'],
  wilmington:[34.225,-77.945,'KILM'],losangeles:[34.052,-118.244,'KLAX'],seattle:[47.606,-122.332,'KSEA'],
  saltlake:[40.761,-111.891,'KSLC'],pasadena:[34.148,-118.145,'KBUR'],woodstock:[38.882,-78.505,'KFRR'],
  rockyriver:[41.476,-81.839,'KCLE'],chapel:[35.913,-79.056,'KRDU'],greenville:[35.613,-77.367,'KPGV'],
  waterloo:[43.465,-80.521,'CYKF'],newyork:[40.713,-74.006,'KLGA'],london:[51.507,-.128,'EGLL'],
  paris:[48.857,2.352,'LFPO'],hyderabad:[17.385,78.487,'VOHS'],changchun:[43.817,125.324,'ZYCC'],
  shanghai:[31.23,121.474,'ZSSS'],fujian:[24.479,118.089,'ZSAM'],yunnan:[25.038,102.718,'ZPPP'],
  beijing:[39.904,116.407,'ZBAA'],seoul:[37.566,126.978,'RKSS'],
  pyongyang:[39.019,125.751,'ZKPY']
};
const stations=new Set(Object.values(cities).map(city=>city[2]));
const minute=60000,hour=60*minute,observationLife=90*minute,modelLife=6*hour;
const userAgent='Ancestral (https://github.com/new-human-shell/ancestral)';
const fresh=(at,now)=>now-at<observationLife&&at<=now+5*minute;
function conditions(o){
  // VC = in the vicinity. Thunder by itself and showers on the horizon
  // are not observations of precipitation on the ground at the station.
  const wx=(o.wxString||'').split(/\s+/).filter(s=>!/^[-+]?VC/.test(s)).join(' ');
  if(/SN|SG|IC/.test(wx))return 'snow';
  if(/PL|GS|GR/.test(wx))return 'sleet';
  if(/RA|DZ/.test(wx))return /TS/.test(wx)?'rainandthunder':'rain';
  if(/FG|BR|HZ/.test(wx))return 'fog';
  return ({OVC:'cloudy',BKN:'cloudy',SCT:'partlycloudy',FEW:'fair'})[o.cover]||'clearsky';
}
// One small shared observation request for the entire atlas.
async function observations(cache,send){
  const key=new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/stations-v2');
  const stored=await cache.match(key);
  const old=stored&&await stored.json(),now=Date.now();
  if(old?.refresh>now)return old;
  // Reuse a still-fresh reading if a station misses a report or the feed
  // goes down. Never replace a newer observation with an older one.
  const air=old?.air||{};
  try{
    const res=await send('https://aviationweather.gov/api/data/metar?format=json&ids='+[...stations].join(','),
      {headers:{'User-Agent':userAgent},signal:AbortSignal.timeout(7000),redirect:'manual'});
    if(res.ok)for(const o of await res.json()){
      if(!stations.has(o.icaoId)||!Number.isFinite(o.temp)||!Number.isFinite(o.obsTime))continue;
      const at=o.obsTime*1000;
      if(!fresh(at,now)||air[o.icaoId]?.at>at)continue;
      air[o.icaoId]={at,temp:o.temp,wind:(o.wspd||0)*.514444,symbol:conditions(o),station:o.icaoId};
    }
  }catch{} // The hourly model can supply a sky in the absence of an observation.
  const report={refresh:now+10*minute,air};
  await cache.put(key,Response.json(report,{headers:{'Cache-Control':'public,max-age='+observationLife/1000}}));
  return report;
}
const pending=new Map();
const issue=(status=503)=>Response.json({error:'Forecast unavailable.'},{status,headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
function point({time,data}){
  const instant=data?.instant?.details,interval=data?.next_1_hours||data?.next_6_hours;
  const at=Date.parse(time),symbol=interval?.summary?.symbol_code;
  if(!Number.isFinite(at)||!Number.isFinite(instant?.air_temperature)||!(/^[a-z_]{2,48}$/.test(symbol||'')))return [];
  return [{at,symbol,temp:instant.air_temperature,wind:instant.wind_speed??0,mm:interval.details?.precipitation_amount??0}];
}
async function forecast(id,cache,send){
  const key=new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/model-v2/'+id);
  const stored=await cache.match(key);
  const old=stored&&await stored.json();
  const now=Date.now();
  if(old?.refresh>now)return old;
  const [lat,lon]=cities[id];
  const headers={'User-Agent':userAgent};
  if(old?.modified)headers['If-Modified-Since']=old.modified;
  let data=old;
  try{
    // This Worker's compatibility date predates redirect:'error'. Refuse
    // redirects by inspecting the status without following Location.
    const res=await send('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat='+lat+'&lon='+lon,
      {headers,signal:AbortSignal.timeout(8000),redirect:'manual'});
    if(res.status===304&&old?.entries.length)data={...old,fetched:now};
    else{
      if(!res.ok)throw Error('provider-'+res.status);
      const entries=(await res.json()).properties.timeseries.flatMap(point);
      if(!entries.length)throw Error();
      data={id,entries,modified:res.headers.get('Last-Modified'),fetched:now};
    }
    data.refresh=Math.max(now+30*minute,Date.parse(res.headers.get('Expires'))||0)+Math.floor(Math.random()*300000);
  }catch(error){
    data=old&&now-old.fetched<modelLife?old:{id,entries:[],status:/^provider-\d+$/.test(error.message)?error.message:'missing'};
    data.refresh=now+10*minute;
  }
  await cache.put(key,Response.json(data,{headers:{'Cache-Control':'public,max-age='+modelLife/1000}}));
  return data;
}
export async function weather(request,cache=caches.default,send=fetch){
  const url=new URL(request.url),id=url.pathname.split('/').pop();
  if(request.method!=='GET'||url.search||!Object.hasOwn(cities,id))return issue(404);
  try{
    if(!pending.has(id))pending.set(id,forecast(id,cache,send).finally(()=>pending.delete(id)));
    if(!pending.has('air'))pending.set('air',observations(cache,send).finally(()=>pending.delete('air')));
    const [model,report]=await Promise.all([pending.get(id),pending.get('air')]);
    const now=Date.now(),obs=report.air[cities[id][2]];
    const data={...model,refresh:Math.min(model.refresh,report.refresh)};
    if(obs&&fresh(obs.at,now)){
      data.observation=obs;
      data.refresh=Math.min(data.refresh,obs.at+observationLife);
    }
    if(!data.observation&&!data.entries.some(e=>e.at<=now&&now<e.at+hour))return issue();
    const maxAge=Math.max(0,Math.floor((data.refresh-Date.now())/1000));
    return Response.json(data,{headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'public,max-age='+maxAge,
      'X-Content-Type-Options':'nosniff'}});
  }catch{return issue();}
}
