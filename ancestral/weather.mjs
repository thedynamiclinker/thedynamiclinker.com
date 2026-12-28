// Fixed game locations only. The provider never gets a device position,
// player ID, credentials or a request for an arbitrary URL.
const cities={
  edmonton:[53.546,-113.494],santabarbara:[34.42,-119.698],escondido:[33.119,-117.087],
  austin:[30.267,-97.743],boone:[36.217,-81.675],charlotte:[35.227,-80.843],
  wilmington:[34.225,-77.945],losangeles:[34.052,-118.244],seattle:[47.606,-122.332],
  waterloo:[43.465,-80.521],newyork:[40.713,-74.006],london:[51.507,-.128],
  paris:[48.857,2.352],hyderabad:[17.385,78.487],changchun:[43.817,125.324],
  shanghai:[31.23,121.474],fujian:[24.479,118.089],yunnan:[25.038,102.718],beijing:[39.904,116.407]
};
const pending=new Map(),hour=3600000;
const issue=(status=503)=>Response.json({error:'Forecast unavailable.'},{status,headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
function point({time,data}){
  const instant=data?.instant?.details,interval=data?.next_1_hours||data?.next_6_hours;
  const at=Date.parse(time),symbol=interval?.summary?.symbol_code;
  if(!Number.isFinite(at)||!Number.isFinite(instant?.air_temperature)||!(/^[a-z_]{2,48}$/.test(symbol||'')))return [];
  return [{at,symbol,temp:instant.air_temperature,wind:instant.wind_speed??0,mm:interval.details?.precipitation_amount??0}];
}
async function forecast(id,cache,send){
  const key=new Request('https://thedynamiclinker.com/yhwh/ios/ancestral/api/weather/'+id);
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
      if(!res.ok)throw Error();
      const entries=(await res.json()).properties.timeseries.flatMap(point);
      if(!entries.length)throw Error();
      data={id,entries,modified:res.headers.get('Last-Modified'),fetched:now};
    }
    data.refresh=Math.max(now+3*hour,Date.parse(res.headers.get('Expires'))||0)+Math.floor(Math.random()*300000);
  }catch{
    data=old||{id,entries:[]};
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
    const data=await pending.get(id);
    if(!data.entries.length)return issue();
    const maxAge=Math.max(0,Math.floor((data.refresh-Date.now())/1000));
    return Response.json(data,{headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'public,max-age='+maxAge,
      'X-Content-Type-Options':'nosniff'}});
  }catch{return issue();}
}
