import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';

test('only compiled Ancestral assets are available on the public host',async()=>{
  const host='https://ancestral.run',hits=[];
  const ASSETS={fetch:async r=>{
    hits.push(r.url);
    assert.equal(r.headers.has('Cookie')||r.headers.has('Authorization'),false);
    return new Response('static',{headers:{'Set-Cookie':'omitted','Content-Type':'text/javascript'}});
  }};
  const read=(path,method='GET')=>worker.fetch(new Request(host+path,{method,headers:{Cookie:'omit',Authorization:'omit'}}),{ASSETS});
  for(const path of ['/', '/app.js','/homestead.js','/homestead.css','/fonts/Ancestral-Han.woff','/art/seed.png']){
    const res=await read(path+'?discard=this');
    assert.equal(res.status,200);
    assert.equal(hits.at(-1),'https://thedynamiclinker.com/yhwh/ios/ancestral'+path);
    assert.equal(res.headers.get('Set-Cookie'),null);
    assert.match(res.headers.get('Content-Security-Policy'),/connect-src 'none'/);
    assert.equal(res.headers.get('Referrer-Policy'),'no-referrer');
  }
  assert.equal((await read('/','HEAD')).body,null);
  const count=hits.length;
  for(const path of ['/api/together','/yhwh/ios/ancestral/api/together','/api/ancestral/v1/send','/ancestral/invite/','/sw.js','/root-source.json','/fonts/../api/books/','/%2Fapi%2Ftogether']){
    assert.equal((await read(path)).status,404);
    assert.equal((await read(path,'POST')).status,405);
  }
  assert.equal((await read('/','POST')).status,405);
  assert.equal(hits.length,count);
});
