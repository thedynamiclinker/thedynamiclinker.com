import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import alias from '../alias.mjs';

const home='https://thedynamiclinker.com',ld='https://ld0.org';
const invite='/ancestral/invite/',dest='?ancestral-invite=1';
const get=(path,agent,env={})=>worker.fetch(new Request(home+path,{headers:{'User-Agent':agent}}),env);
test('route by device on both hosts without adding ticket data to Location',async t=>{
  t.mock.method(globalThis,'fetch',r=>worker.fetch(r,{}));
  for(const [ua,path] of [['Android 14','/yhwh/android/ancestral/'+dest],['Silk/3.0','/yhwh/android/ancestral/'+dest],
      ['iPhone','/yhwh/ios/'+dest],['iPad','/yhwh/ios/'+dest],['Linux','/yhwh/ios/ancestral/'],['','/yhwh/ios/ancestral/']]){
    for(const origin of [home,ld]){
      const req=new Request(origin+invite+'?ignore=yes#story=mei',{headers:{'User-Agent':ua}});
      const r=origin===ld?await alias.fetch(req,{HUB_ORIGIN:home}):await worker.fetch(req,{});
      assert.equal(r.status,302);
      assert.equal(new URL(r.headers.get('location'),origin).href,origin+path);
      assert.match(r.headers.get('Cache-Control'),/no-store/);
    }
  }
  assert.match(await (await get(invite,'Macintosh')).text(),/navigator.maxTouchPoints/);
  assert.equal((await worker.fetch(new Request(home+invite,{method:'POST'}),{})).status,405);
});
test('only invitation visits get a focused listing and browser handoff',async()=>{
  for(const [path,file] of [['/yhwh/android/ancestral/','/yhwh/android/ancestral.apk'],['/yhwh/ios/','/yhwh/ios/family-install.js']]){
    const env={ASSETS:{fetch:async()=>new Response('normal catalog')}};
    assert.equal(await (await get(path,'',env)).text(),'normal catalog');
    const r=await get(path+dest,'',env);
    assert.equal(r.headers.get('referrer-policy'),'no-referrer');
    const body=await r.text();
    assert.ok(body.includes(file));
    assert.ok(body.includes('Continue in browser'));
    assert.ok(body.includes('https://ld0.org/ancestral/invite/'));
    assert.ok(!body.includes('localStorage'));
  }
});
test('preserve existing App Links and publish the current Ancestral signer',async()=>{
  const existing={target:{package_name:'org.ld0.lanternduel'}};
  const r=await get('/.well-known/assetlinks.json','',{ASSETS:{fetch:async req=>{
    assert.equal(new URL(req.url).pathname,'/yhwh/android/touchris-assetlinks.json');
    return Response.json([existing]);
  }}});
  const [old,game]=await r.json();
  assert.deepEqual(old,existing);
  assert.equal(game.target.package_name,'org.rootenterprise.ancestral');
  assert.equal(game.target.sha256_cert_fingerprints[0].toLowerCase().replaceAll(':',''),
      'e48dd44809dbb89185f923e283a41052b1b0f845094620c1c003a215538ba511');
});
