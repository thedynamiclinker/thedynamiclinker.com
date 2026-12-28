import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weather} from '../ancestral/weather.mjs';
test('City forecast is allowlisted, coalesced, anonymous and cached', async()=>{
  let calls=0;const stored=new Map();
  const cache={match:k=>stored.get(k.url)?.clone(),put:(k,data)=>stored.set(k.url,data)};
  const send=async(url,{headers})=>{
    if(url.includes('aviationweather.gov'))return Response.json([{icaoId:'EGLL',temp:5,wspd:5,wxString:'-RA',obsTime:Math.floor(Date.now()/1000)}]);
    assert.match(url,/compact\?lat=51.507&lon=-0.128$/);
    assert.deepEqual(Object.keys(headers),['User-Agent']);calls++;
    return Response.json({properties:{timeseries:[{time:'2026-12-28T22:00:00Z',data:{
      instant:{details:{air_temperature:6.3,wind_speed:3.6}},next_1_hours:{summary:{symbol_code:'partlycloudy_night'}}}}]}});
  };
  const read=k=>weather(new Request('https://ld0.org/yhwh/ios/ancestral/api/weather/'+k),cache,send);
  const [first,second]=await Promise.all([read('london'),read('london')]);
  assert.equal(second.status,200);assert.equal((await second.json()).observation.symbol,'rain');assert.equal((await first.json()).entries[0].temp,6.3);
  assert.equal((await read('london')).status,200);
  for(const k of ['nowhere','london?lat=90','constructor'])assert.equal((await read(k)).status,404);
  assert.equal(calls,1);
});
