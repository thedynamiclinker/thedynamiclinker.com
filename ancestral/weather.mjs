// Fixed game locations only. The provider never gets a device position,
// player ID, credentials or a request for an arbitrary URL.
const cities={
  edmonton:[53.546,-113.494],santabarbara:[34.42,-119.698],escondido:[33.119,-117.087],sandiego:[32.716,-117.161],
  austin:[30.267,-97.743],boone:[36.217,-81.675],charlotte:[35.227,-80.843],
  wilmington:[34.225,-77.945],losangeles:[34.052,-118.244],seattle:[47.606,-122.332],
  waterloo:[43.465,-80.521],newyork:[40.713,-74.006],london:[51.507,-.128],
  paris:[48.857,2.352],hyderabad:[17.385,78.487],changchun:[43.817,125.324],
  shanghai:[31.23,121.474],fujian:[24.479,118.089],yunnan:[25.038,102.718],beijing:[39.904,116.407]
};
const stations={edmonton:'CYEG',santabarbara:'KSBA',escondido:'KCRQ',sandiego:'KSAN',austin:'KAUS',boone:'KTNB',
  charlotte:'KCLT',wilmington:'KILM',losangeles:'KLAX',seattle:'KSEA',waterloo:'CYKF',
  newyork:'KLGA',london:'EGLL',paris:'LFPO',hyderabad:'VOHS',changchun:'ZYCC',shanghai:'ZSSS',
  fujian:'ZSAM',yunnan:'ZPPP',beijing:'ZBAA'};
// One small shared observation request for the entire atlas.
async function observations(cache,send){
  const key=new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/stations');
  const old=await cache.match(key);
  if(old)return old.json();
  const now=Date.now(),air={};
  try{
    const res=await send('https://aviationweather.gov/api/data/metar?format=json&ids='+Object.values(stations).join(','),
      {headers:{'User-Agent':'Ancestral/0.89 (https://github.com/new-human-shell/ancestral)'},signal:AbortSignal.timeout(7000)});
    if(res.ok)for(const o of await res.json()){
      if(!Number.isFinite(o.temp)||!Number.isFinite(o.obsTime)||!Object.values(stations).includes(o.icaoId))continue;
      const wx=o.wxString||'';
      const symbol=/TS/.test(wx)?'rainandthunder':/SN|SG|IC/.test(wx)?'snow':/PL|GS|GR/.test(wx)?'sleet':
        /RA|DZ/.test(wx)?'rain':/FG|BR|HZ/.test(wx)?'fog':({OVC:'cloudy',BKN:'cloudy',SCT:'partlycloudy',FEW:'fair'})[o.cover]||'clearsky';
      air[o.icaoId]={at:o.obsTime*1000,temp:o.temp,wind:(o.wspd||0)*.514444,symbol,station:o.icaoId};
    }
  }catch{} // The hourly model can supply a sky in the absence of an observation.
  const report={refresh:now+900000,air};
  await cache.put(key,Response.json(report,{headers:{'Cache-Control':'public,max-age=900'}}));
  return report;
}
const pending=new Map(),hour=3600000;
const issue=(status=503)=>Response.json({error:'Forecast unavailable.'},{status,headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
function point({time,data}){
  const instant=data?.instant?.details,interval=data?.next_1_hours||data?.next_6_hours;
  const at=Date.parse(time),symbol=interval?.summary?.symbol_code;
  if(!Number.isFinite(at)||!Number.isFinite(instant?.air_temperature)||!(/^[a-z_]{2,48}$/.test(symbol||'')))return [];
  return [{at,symbol,temp:instant.air_temperature,wind:instant.wind_speed??0,mm:interval.details?.precipitation_amount??0}];
}
async function forecast(id,cache,send){
  const key=new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/model/'+id);
  const stored=await cache.match(key);
  const old=stored&&await stored.json();
  const now=Date.now();
  if(old?.refresh>now)return old;
  const [lat,lon]=cities[id];
  const headers={'User-Agent':'Ancestral/0.89 (https://github.com/new-human-shell/ancestral)'};
  if(old?.modified)headers['If-Modified-Since']=old.modified;
  let data=old;
  try{
    const res=await send('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat='+lat+'&lon='+lon,
      {headers,signal:AbortSignal.timeout(8000),redirect:'error'});
    if(res.status!==304){
      if(!res.ok)throw Error('provider-'+res.status);
      const entries=(await res.json()).properties.timeseries.flatMap(point);
      if(!entries.length)throw Error();
      data={id,entries,modified:res.headers.get('Last-Modified'),fetched:now};
    }
    data.refresh=Math.max(now+3*hour,Date.parse(res.headers.get('Expires'))||0)+Math.floor(Math.random()*300000);
  }catch(error){
    data=old||{id,entries:[],status:/^provider-\d+$/.test(error.message)?error.message:'missing'};
    data.refresh=now+600000;
  }
  await cache.put(key,Response.json(data,{headers:{'Cache-Control':'public,max-age=86400'}}));
  return data;
}
export async function weather(request,cache=caches.default,send=fetch){
  const url=new URL(request.url),id=url.pathname.split('/').pop();
  if(request.method!=='GET'||url.search||!Object.hasOwn(cities,id))return issue(404);
  try{
    if(!pending.has(id))pending.set(id,forecast(id,cache,send).finally(()=>pending.delete(id)));
    if(!pending.has('air'))pending.set('air',observations(cache,send).finally(()=>pending.delete('air')));
    const [model,report]=await Promise.all([pending.get(id),pending.get('air')]);
    const now=Date.now(),obs=report.air[stations[id]];
    const data={...model,refresh:Math.min(model.refresh,report.refresh)};
    if(obs&&now-obs.at<10800000&&obs.at<=now+300000)data.observation=obs;
    if(!data.entries.length&&!data.observation)return Response.json({error:'No fresh reports',model:data.status},{status:503,headers:{'Access-Control-Allow-Origin':'*'}});
    const maxAge=Math.max(0,Math.floor((data.refresh-Date.now())/1000));
    return Response.json(data,{headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'public,max-age='+maxAge,
      'X-Content-Type-Options':'nosniff'}});
  }catch{return issue();}
}
