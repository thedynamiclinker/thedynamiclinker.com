import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weather} from '../ancestral/weather.mjs';

function fixture(send){
  const stored=new Map();
  const cache={match:k=>stored.get(k.url)?.clone(),put:(k,data)=>stored.set(k.url,data)};
  return id=>weather(new Request('https://ld0.org/yhwh/ios/ancestral/api/weather/'+id),cache,send);
}

test('City forecast is allowlisted, coalesced, anonymous and cached', async()=>{
  let calls=0;
  const read=fixture(async(url,{headers,redirect})=>{
    assert.equal(redirect,'manual');
    if(url.includes('aviationweather.gov'))return Response.json([{icaoId:'EGLL',temp:5,wspd:5,wxString:'-RA',obsTime:Math.floor(Date.now()/1000)}]);
    assert.match(url,/compact\?lat=51.507&lon=-0.128$/);
    assert.deepEqual(Object.keys(headers),['User-Agent']);calls++;
    return Response.json({properties:{timeseries:[{time:'2026-12-28T22:00:00Z',data:{
      instant:{details:{air_temperature:6.3,wind_speed:3.6}},next_1_hours:{summary:{symbol_code:'partlycloudy_night'}}}}]}});
  });
  const [first,second]=await Promise.all([read('london'),read('london')]);
  assert.equal(second.status,200);assert.equal((await second.json()).observation.symbol,'rain');assert.equal((await first.json()).entries[0].temp,6.3);
  assert.equal((await read('london')).status,200);
  for(const k of ['nowhere','london?lat=90','constructor'])assert.equal((await read(k)).status,404);
  assert.equal(calls,1);
});

test('All 30 towns share a single station request even if the hourly model is unavailable',async()=>{
  const towns='edmonton santabarbara escondido sandiego carlsbad lajolla austin boone charlotte wilmington losangeles seattle saltlake pasadena woodstock rockyriver chapel greenville waterloo newyork london paris hyderabad changchun shanghai fujian yunnan beijing seoul pyongyang'.split(' ');
  let calls=0;
  const read=fixture(async url=>{
    if(!url.includes('aviationweather.gov'))return new Response(null,{status:503});
    calls++;
    const ids=new URL(url).searchParams.get('ids').split(',');
    return Response.json(ids.map(icaoId=>({icaoId,temp:0,obsTime:Math.floor(Date.now()/1000)})));
  });
  const reports=await Promise.all(towns.map(async id=>{
    const res=await read(id);
    assert.equal(res.status,200,id);
    const data=await res.json();
    assert.equal(data.id,id);
    assert.equal(data.observation.temp,0,id);
    return data.observation.station;
  }));
  assert.equal(calls,1);
  assert.equal(reports[towns.indexOf('pyongyang')],'ZKPY');
  assert.equal(reports[towns.indexOf('seoul')],'RKSS');
  assert.equal(reports[towns.indexOf('lajolla')],'KMYF');
});

test('Pyongyang uses the game coordinates when there is no local observation',async()=>{
  const read=fixture(async url=>{
    if(url.includes('aviationweather.gov'))return Response.json([]);
    assert.match(url,/compact\?lat=39\.019&lon=125\.751$/);
    return Response.json({properties:{timeseries:[{time:new Date().toISOString(),data:{
      instant:{details:{air_temperature:-4}},next_1_hours:{summary:{symbol_code:'cloudy'}}}}]}});
  });
  const res=await read('pyongyang');
  assert.equal(res.status,200);
  const data=await res.json();
  assert.equal(data.id,'pyongyang');
  assert.equal(data.entries[0].temp,-4);
  assert.equal((await read('pyongyang?lat=0')).status,404);
});

test('Use the newest local observation, ignoring nearby precipitation, stale and future reports',async t=>{
  let now=Date.parse('2026-12-31T12:00:00Z');
  t.mock.method(Date,'now',()=>now);
  const row=(icaoId,wxString,age=1)=>({icaoId,temp:2,cover:'BKN',wxString,obsTime:now/1000-age*60});
  const observations=[row('RKSS','VCTS VCSH'),row('RKSS','-RA',30),row('RKSS','RA',-6),
    row('KRDU','TS'),row('KPGV','-TSRA'),row('KBUR','VCFG -DZ'),row('KMYF','SN'),
    row('KCRQ','+RA',90),row('KSLC','RA',89)];
  let calls=0;
  const read=fixture(async url=>{
    if(!url.includes('aviationweather.gov')||calls++)throw Error('offline');
    return Response.json(observations);
  });
  for(const [id,symbol] of Object.entries({seoul:'cloudy',chapel:'cloudy',greenville:'rainandthunder',pasadena:'rain',lajolla:'snow'})){
    assert.equal((await (await read(id)).json()).observation.symbol,symbol,id);
  }
  assert.equal((await read('carlsbad')).status,503);
  assert.equal((await read('saltlake')).headers.get('cache-control'),'public,max-age=60');
  now+=11*60000;
  assert.equal((await read('saltlake')).status,503);
  assert.equal((await read('seoul')).status,200);
  assert.equal(calls,2);
  now+=80*60000;
  assert.equal((await read('seoul')).status,503);
});

test('A 304 renews an hourly Seoul model without pretending a failed refresh did',async t=>{
  let now=Date.parse('2026-12-31T12:00:00Z');
  t.mock.method(Date,'now',()=>now);
  const modified=new Date(now).toUTCString();
  const requests=[];
  const read=fixture(async(url,init)=>{
    if(url.includes('aviationweather.gov'))return Response.json([]);
    requests.push({url,...init});
    if(requests.length===2)return new Response(null,{status:304});
    if(requests.length>2)return Response.redirect('https://example.com/');
    const timeseries=Array.from({length:9},(_,i)=>({time:new Date(now+i*3600000).toISOString(),data:{
      instant:{details:{air_temperature:-9}},next_1_hours:{summary:{symbol_code:'clearsky_night'}}
    }}));
    return Response.json({properties:{timeseries}},{headers:{'Last-Modified':modified}});
  });
  const first=await (await read('seoul')).json();
  assert.equal(first.fetched,now);
  assert.equal(first.entries[0].temp,-9);
  assert.match(requests[0].url,/lat=37.566&lon=126.978$/);
  assert.equal(requests[0].redirect,'manual');
  now+=3600000;
  const second=await (await read('seoul')).json();
  assert.equal(requests[1].headers['If-Modified-Since'],modified);
  assert.equal(second.fetched,now);
  assert.deepEqual(second.entries,first.entries);
  now+=3600000;
  assert.equal((await (await read('seoul')).json()).fetched,second.fetched);
  now+=5*3600000;
  assert.equal((await read('seoul')).status,503);
});
