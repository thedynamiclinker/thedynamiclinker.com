import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';

test('the public host isolates compiled assets from private services',async()=>{
  const host='https://ancestral.run',hits=[];
  const ASSETS={fetch:async r=>{
    hits.push(r.url);
    assert.equal(r.headers.has('Cookie')||r.headers.has('Authorization'),false);
    return new Response('static',{headers:{'Set-Cookie':'omitted','Content-Type':'text/javascript'}});
  }};
  const read=(path,method='GET')=>worker.fetch(new Request(host+path,{method,headers:{Cookie:'omit',Authorization:'omit'}}),{ASSETS});
  for(const path of ['/', '/app.js','/homestead.js','/homestead.css','/farm-bts-ideas.css','/fonts/Ancestral-Han.woff','/art/seed.png',
    '/ancestral-checkpoint.json','/desktop.js','/desktop.css','/art/abc-yard.webp','/six-music/robo.opus',
    '/art/creator-chandelier-1.webp','/art/creator-church-2.webp','/art/creator-chandelier-3.webp','/art/creator-church-3.webp','/art/creator-bound-2-1.webp','/art/creator-100-years-1.webp','/art/creator-100-years-2.webp','/art/creator-milk-honey-1.webp','/art/creator-milk-honey-2.webp','/art/creator-milk-honey-3.webp','/art/creator-milk-honey-4.webp',
    '/art/creator-elastic-heart-1.webp','/art/creator-elastic-heart-2.webp','/art/creator-gods-perspective-1.webp','/art/creator-milkshake-1.webp','/art/creator-milkshake-2.webp','/art/creator-my-eyes-1.webp',
    '/art/dog-petie.webp','/art/dog-briarwood-farm.webp','/art/dynasty-0.webp','/art/dynasty-8.webp']){
    const res=await read(path+'?discard=this');
    assert.equal(res.status,200);
    assert.equal(hits.at(-1),'https://thedynamiclinker.com/yhwh/ios/ancestral'+path);
    assert.equal(res.headers.get('Set-Cookie'),null);
    const allowed=res.headers.get('Content-Security-Policy').split('media-src ')[1].split(';')[0].split(' ');
    for(const name of ['Chandelier-Yahweh','Take-Me-to-Church-Yahweh']){
      assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v4/'+name+'.mp4'));
      assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v5/'+name+'-V2.mp4'));
      assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v12/'+name+'-V3.mp4'));
    }
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v6/Bound-2-Yahweh.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v7/Milk-and-Honey-Yahweh.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v15/Milk-and-Honey-Yahweh-V2.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v19/Milk-and-Honey-Yahweh-V3.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v20/Milk-and-Honey-Yahweh-V4.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v7/100-Years-Yahweh.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v15/100-Years-Yahweh-V2.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v8/Elastic-Heart-Yahweh.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v11/Elastic-Heart-YHWH-Abraham-V2.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v9/From-Gods-Perspective-YHWH.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v10/I-Drink-Your-Milkshake-YHWH.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v16/I-Drink-Your-Milkshake-YHWH-V2.mp4'));
    assert.ok(allowed.includes('https://ld0.org/ancestral/tubes/v14/My-Eyes.mp4'));
    assert.ok(!allowed.includes('https://ld0.org'));
    assert.match(res.headers.get('Content-Security-Policy'),/connect-src https:\/\/ancestral\.run\/ancestral-checkpoint\.json https:\/\/ancestral\.run\/weather\/;/);
    assert.equal(res.headers.get('Cache-Control'),'no-cache, must-revalidate');
    assert.equal(res.headers.get('Referrer-Policy'),'no-referrer');
  }
  assert.equal((await read('/','HEAD')).body,null);
  const count=hits.length;
  for(const path of ['/api/together','/yhwh/ios/ancestral/api/together','/api/ancestral/v1/send','/ancestral/invite/','/sw.js','/root-source.json','/fonts/../api/books/','/%2Fapi%2Ftogether',
    '/coo-release.json','/art/creator-church-4.webp','/art/creator-bound-2-2.webp','/art/creator-100-years-3.webp','/art/creator-milk-honey-5.webp',
    '/art/creator-elastic-heart-3.webp','/art/creator-gods-perspective-2.webp','/art/creator-milkshake-3.webp','/art/creator-my-eyes-2.webp','/art/creator-other-1.webp','/art/young-about.webp','/ancestral-checkpoint.json/other','/six-music/other.json',
    '/art/dog-petie.json','/art/dog/other.webp','/art/dynasty-notes.webp','/art/dynasty-9.webp']){
    assert.equal((await read(path)).status,404);
    assert.equal((await read(path,'POST')).status,405);
  }
  assert.equal((await read('/','POST')).status,405);
  assert.equal(hits.length,count);
});

test('the public walk reads fixed-town weather without forwarding visitor data',async t=>{
  const stored=new Map(),sent=[];
  const before=globalThis.caches;
  t.after(()=>{if(before)globalThis.caches=before;else delete globalThis.caches;});
  globalThis.caches={default:{match:k=>stored.get(k.url)?.clone(),put:(k,data)=>stored.set(k.url,data)}};
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    sent.push([String(url),new Headers(init.headers)]);
    if(String(url).includes('aviationweather.gov'))return Response.json([
      {icaoId:'RKSS',temp:3,obsTime:Math.floor(Date.now()/1000),cover:'CLR'}]);
    return new Response(null,{status:503});
  });
  const get=(place,method='GET')=>worker.fetch(new Request('https://ancestral.run/weather/'+place,
    {method,headers:{Cookie:'omit',Authorization:'omit'}}),{});
  for(const id of ['nowhere','constructor','seoul?x=omit','a/seoul','seoul/','%73eoul'])
    assert.equal((await get(id)).status,404);
  assert.equal((await get('seoul','POST')).status,405);
  assert.equal(sent.length,0);
  const res=await get('seoul');
  assert.equal(res.status,200);
  assert.equal((await res.json()).observation.station,'RKSS');
  assert.ok(sent.length);
  for(const [url,headers] of sent){
    assert.doesNotMatch(url,/omit/);
    assert.equal(headers.has('Cookie')||headers.has('Authorization'),false);
  }
});

test('Ancestral archives stream the same revision as the hub with no redirect',async t=>{
  const host='https://thedynamiclinker.com',commit='a1'.repeat(20),seen=[];
  const ASSETS={fetch:async request=>{
    assert.equal(request.method,'GET');
    assert.equal(request.url,host+'/root-source.json');
    return Response.json({commit});
  }};
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    seen.push({url,init});
    assert.equal(init.headers.has('Authorization')||init.headers.has('Cookie'),false);
    assert.equal(init.redirect,'manual');
    if(init.method==='HEAD')return new Response(null,{headers:{'Content-Length':'42'}});
    if(init.headers.get('Range')==='bytes=1-2')return new Response('bc',{status:206,headers:{'Content-Range':'bytes 1-2/4'}});
    return new Response('abcd',{headers:{'Set-Cookie':'omit'}});
  });
  for(const file of ['Ancestral-unsigned.ipa','Ancestral-Xcode.zip']){
    const path='/yhwh/ios/'+file;
    const get=(method,extra={})=>worker.fetch(new Request(host+path+'?discard=this',
      {method,headers:{Authorization:'omit',Cookie:'omit',...extra}}),{ASSETS});
    const r=await get('GET');
    assert.equal(r.status,200);
    assert.equal(await r.text(),'abcd');
    assert.equal(r.headers.has('Set-Cookie'),false);
    assert.equal(seen.at(-1).url,'https://raw.githubusercontent.com/thedynamiclinker/thedynamiclinker.com/'+commit+'/site'+path);
    const head=await get('HEAD');
    assert.equal(head.headers.get('Content-Length'),'42');
    assert.equal(head.body,null);
    const range=await get('GET',{Range:'bytes=1-2'});
    assert.equal(range.status,206);
    assert.equal(range.headers.get('Content-Range'),'bytes 1-2/4');
    assert.equal(await range.text(),'bc');
    assert.equal((await get('POST')).status,405);
  }
  ASSETS.fetch=async()=>Response.json({commit:'master'});
  assert.equal((await worker.fetch(new Request(host+'/yhwh/ios/Ancestral-unsigned.ipa'),{ASSETS})).status,503);
  assert.equal(seen.length,6);
});

test('public Seoul booth loads only the six concert tracks, with no player information',async t=>{
  const seen=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    seen.push(url);
    assert.deepEqual([...init.headers],[['range','bytes=2-3']]);
    assert.equal(init.redirect,'manual');
    return new Response('cd',{status:206,headers:{
      'Set-Cookie':'discard','Content-Type':'audio/mpeg','Content-Range':'bytes 2-3/8'}});
  });
  const get=path=>worker.fetch(new Request('https://ancestral.run/'+path,{headers:{
    Cookie:'omit',Authorization:'omit',Range:'bytes=2-3',Referer:'https://ancestral.run/'}}),{});
  for(let i=0;i<6;i++){
    const res=await get('bts-score/'+i+'.mp3');
    assert.equal(res.status,206);
    assert.equal(seen.at(-1),'https://thedynamiclinker.com/bts-house/score/v1/'+i+'.mp3');
    assert.equal(res.headers.get('Content-Range'),'bytes 2-3/8');
    assert.equal(res.headers.get('Set-Cookie'),null);
    assert.equal(await res.text(),'cd');
  }
  for(const other of ['bts-score/6.mp3','bts-score/1.mp3?query=data','bts-score/test.mp3','farm-bts-ideas-host.js','farm-family-ideas.js'])
    assert.equal((await get(other)).status,404);
  assert.equal(seen.length,6);
});
