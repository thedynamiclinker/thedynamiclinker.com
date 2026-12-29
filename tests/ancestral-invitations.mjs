import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import alias from '../alias.mjs';

const home='https://thedynamiclinker.com',ld='https://ld0.org';
const invite='/ancestral/invite/',dest='?ancestral-invite=1';
const get=(path,agent,env={})=>worker.fetch(new Request(home+path,{headers:{'User-Agent':agent}}),env);
const download='/ancestral/download',browser='/yhwh/ios/ancestral/',android='/yhwh/android/ancestral/';
test('routes invitations, downloads and old Apple setup URLs without adding the invitation to Location',async t=>{
  t.mock.method(globalThis,'fetch',r=>worker.fetch(r,{}));
  const cases=[
    [invite,'Android 14',android+dest],['/ancestral/invite','Silk/3.0',android+dest],
    ['/yhwh/ios/'+dest,'iPhone',browser],
    ...['iPhone','iPad','Macintosh','Linux',''].flatMap(ua=>[invite,download,download+'/'].map(url=>[url,ua,browser]))
  ];
  for(const [entry,ua,path] of cases)for(const origin of [home,ld]){
    const req=new Request(origin+entry+'#code=034561',{headers:{'User-Agent':ua}});
    const r=origin===ld?await alias.fetch(req,{HUB_ORIGIN:home}):await worker.fetch(req,{});
    assert.equal(r.status,302);
    assert.equal(new URL(r.headers.get('location'),origin).href,origin+path);
    assert.match(r.headers.get('Cache-Control'),/no-store/);
  }
  for(const path of [invite,download]){
    assert.equal((await worker.fetch(new Request(home+path,{method:'POST'}),{})).status,405);
  }
});
test('Android and Fire tablets get a single direct APK download and browser fallback',async()=>{
  const env={ASSETS:{fetch:async()=>new Response('normal catalog')}};
  for(const path of [android,'/yhwh/ios/'])assert.equal(await (await get(path,'',env)).text(),'normal catalog');
  for(const path of [download,download+'/',android+dest]){
    for(const headers of [{'User-Agent':'Android 15'},{'User-Agent':'Silk/3.0'},{'Sec-CH-UA-Platform':'"Android"'}]){
      const r=await worker.fetch(new Request(home+path+'#code=034561',{headers}),{});
      assert.equal(r.status,200);
      assert.equal(r.headers.get('referrer-policy'),'no-referrer');
      const body=await r.text();
      assert.equal(body.match(/href="\/yhwh\/android\/ancestral\.apk"/g)?.length,1);
      for(const text of ['Download Ancestral APK','Downloads → ancestral.apk','Allow from this source','Open in browser','Open installed app'])
        assert.ok(body.includes(text),text);
      assert.doesNotMatch(body,/family-install|itms-services|localStorage|034561/);
      assert.match(r.headers.get('content-security-policy'),/nonce-/);
    }
  }
  const r=await worker.fetch(new Request(home+download,{method:'HEAD',headers:{'User-Agent':'Android'}}),{});
  assert.equal(r.status,200);
  assert.equal(await r.text(),'');
});
test('Android displays the code and retains valid fragments only in user-selected handoffs',async()=>{
  const body=await (await get(download,'Android')).text();
  const source=body.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
  const {runInNewContext}=await import('node:vm');
  for(const hash of ['#code=034561','#play='+'e'.repeat(32)+'.034561','#story=luna','#join='+'d'.repeat(32),'#approve='+'f'.repeat(32)+'.'+'0'.repeat(32),
          '#porch='+'2'.repeat(32)+'.'+'a'.repeat(64)+'.jason.mei','#code=123','#code=222222;action=invalid','']){
    const fields={web:new URL(browser,home)};
    const document={getElementById:id=>fields[id]??={hidden:true}};
    runInNewContext(source,{document,location:{hash}});
    const valid=hash.length>0&&!hash.startsWith('#code=')||hash==='#code=034561';
    assert.equal(fields.web.hash,valid?hash:'');
    assert.equal(fields.open.href,'intent://ld0.org/ancestral/invite/'+(valid?hash:'')+
      '#Intent;scheme=https;package=org.rootenterprise.ancestral;S.browser_fallback_url='+encodeURIComponent(fields.web.href)+';end');
    if(hash==='#code=034561'||hash.startsWith('#play=')){
      assert.equal(fields.code.textContent,'034 561');
      assert.equal(fields.code.hidden,false);
      assert.ok(fields.copy?.hidden!==false);
    }else if(valid)assert.equal(fields.copy.hidden,false);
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
