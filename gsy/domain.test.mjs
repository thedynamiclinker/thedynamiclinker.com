import {test} from 'node:test';
import assert from 'node:assert/strict';
import site from './domain.mjs';
const root = 'https://gostrokeyourself.com';
const origin = 'https://stroke.thedynamiclinker.com';
test('domain pins the upstream, checks Origin and sends only the app session on API calls', async t=>{
  const requests = [];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    requests.push({url,options});
    return Response.json({ok:true});
  });
  const session = '__Host-gsy='+'a'.repeat(64);
  const options = {method:'POST', headers:{Origin:root,Cookie:'other=private; '+session,'Content-Type':'application/json'},body:'{}'};
  const call = (path, args, env={}) => site.fetch(new Request(root+path,args),env);
  assert.equal((await call('/api/account/login',{...options,headers:{Origin:'https://other.example'}})).status,403);
  assert.equal((await call('/api/account/login',{method:'POST'})).status,403);
  assert.equal((await call('/api/account/login',options,{GSY_LIMIT:{limit:async()=>({success:false})}})).status,429);
  assert.equal(requests.length,0);
  assert.equal((await call('/api/account/login',options)).status,200);
  assert.equal(requests[0].url.href,origin+'/api/account/login');
  assert.equal(requests[0].options.headers.get('Cookie'),session);
  assert.equal(requests[0].options.headers.get('Origin'),origin);
  assert.equal(requests[0].options.redirect,'manual');
  await call('//other.example/path',{headers:options.headers});
  assert.equal(requests[1].url.origin,origin);
  assert.equal(requests[1].options.headers.get('Cookie'),null);
});

test('standalone deployment covers only the registered address and shares the tested Worker', async () => {
  const {readFileSync}=await import('node:fs');
  const root=new URL('./domain/',import.meta.url);
  const settings=JSON.parse(readFileSync(new URL('wrangler.jsonc',root),'utf8'));
  assert.deepEqual(settings.routes,[{pattern:'gostrokeyourself.com',custom_domain:true}]);
  assert.equal(settings.workers_dev,false);
  assert.equal(settings.preview_urls,false);
  assert.equal(settings.ratelimits[0].name,'GSY_LIMIT');
  assert.equal((await import(new URL(settings.main,root))).default,site);
  assert.equal((await site.fetch(new Request('https://wrong.example/'),{})).status,404);
});
