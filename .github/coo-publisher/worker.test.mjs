import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {put} from './worker.mjs';
const hash = data => createHash('sha256').update(data).digest('hex');
const base = 'https://thedynamiclinker.com/api/coo-publish/';
const repo = 'thedynamiclinker/thedynamiclinker.com';
const ref = 'refs/heads/master';
const claims = {repository:repo,repository_id:'1483459560',repository_owner_id:'177429317',
  ref,workflow_ref:repo+'/.github/workflows/coo-family.yml@'+ref,event_name:'push',
  runner_environment:'github-hosted',environment:'coo-ios',run_id:'44',run_attempt:'2'};
const key = 'a'.repeat(32) + '/optimal/44-r2/app.ipa';
function upload(path=key, old='new', auth=true) {
  return new Request(base+'item',{method:'PUT',body:'abc',headers:{
    'X-Object-Key':path,'X-Content-Sha256':hash('abc'),'X-Previous-Sha256':old,
    'Content-Length':'3', ...(auth ? {Authorization:'Bearer token'} : {})}});
}
const token = override => async () => ({payload:{...claims,...override}});
test('reject missing or wrong identity and unrelated uploads before touching storage', async () => {
  assert.equal((await put(upload(key,'new',false),{})).status,401);
  for (const name of Object.keys(claims)) {
    assert.equal((await put(upload(),{},token({[name]:'other'}))).status,403, name);
  }
  for (const path of [key.replace('optimal','yhwh-journal'),key+'/etc',key.replace('optimal','..')]) {
    assert.equal((await put(upload(path),{},token())).status,400);
  }
  assert.equal((await put(upload(key,hash('old')),{},token())).status,409);
});
test('bind the token to the body, object, and precondition, never overwrite an IPA', async () => {
  const resp = await put(upload(),{async put(name,body,options) {
    assert.equal(name,key);
    assert.equal(options.sha256,hash('abc'));
    assert.deepEqual(options.onlyIf,{etagDoesNotMatch:'*'});
    return {};
  }}, async (_,__,opts) => {
    assert.equal(opts.audience,[base+'item',hash(key),hash('abc'),'new'].join(':'));
    assert.deepEqual(opts.algorithms,['RS256']);
    return {payload:claims};
  });
  assert.equal(resp.status,201);
});
for (const slug of ['bts-house', 'bts-ideas', 'go-stroke-yourself']) test(`${slug} accepts only the authenticated run’s family package and manifest`, async () => {
  const ipa = key.replace('optimal', slug);
  for (const path of [ipa,ipa.replace('app.ipa','manifest.plist')]) {
    const bucket = {put:async name=>{assert.equal(name,path);return {};}};
    assert.equal((await put(upload(path),bucket,token())).status,201);
    assert.equal((await put(upload(path),bucket,token({run_id:'45'}))).status,403);
    assert.equal((await put(upload(path),bucket,token({run_attempt:'3'}))).status,403);
    assert.equal((await put(upload(path,hash('old')),bucket,token())).status,409);
    assert.equal((await put(upload(path.replace('44-r2','latest')),bucket,token())).status,400);
  }
  assert.equal((await put(upload(ipa.replace(slug,slug.replace('-', ''))),{},token())).status,400);
});
test('YTDL permits its own family manifest and archive only', async () => {
  const ipa = key.replace('optimal', 'ytdl');
  const bucket = {put: async () => ({})};
  for (const path of [ipa, ipa.replace('app.ipa','manifest.plist')]) {
    assert.equal((await put(upload(path),bucket,token())).status,201);
    assert.equal((await put(upload(path),bucket,token({run_id:'22'}))).status,403);
  }
  assert.equal((await put(upload(ipa.replace('ytdl','ytdl.share')),bucket,token())).status,400);
});
test('compare-and-swap the catalog',async () => {
  const path = key.slice(0,33)+'releases.json';
  const bucket = {get:async()=>({arrayBuffer:async()=>Buffer.from('old'),etag:'correct'}),
    put:async(k,b,o)=>{assert.deepEqual(o.onlyIf,{etagMatches:'correct'});return {};}};
  assert.equal((await put(upload(path,hash('old')),bucket,token())).status,201);
  assert.equal((await put(upload(path,hash('other')),bucket,token())).status,409);
});

import {generateKeyPair, exportPKCS8, jwtVerify} from 'jose';
test('only the coo-ios workflow can request a short-lived Apple token',async () => {
  const request = (auth = true) => new Request(base+'apple', {method:'PUT',
    headers:auth ? {Authorization:'Bearer token'} : {}});
  assert.equal((await put(request(false),{},token())).status,401);
  for (const name of ['environment','repository_id','workflow_ref','ref','runner_environment','event_name']) {
    assert.equal((await put(request(),{},token({[name]:'wrong'}))).status,403);
  }
  assert.equal((await put(request(),{},token())).status,204);
  const env = {COO_APPLE_ISSUER_ID:'issuer', COO_APPLE_KEY_ID:'id'};
  assert.equal((await put(request(),{},token(),env)).status,503);
  const keys = await generateKeyPair('ES256',{extractable:true});
  env.COO_APPLE_P8 = await exportPKCS8(keys.privateKey);
  const response = await put(request(),{}, async (_,__,opts) => {
    assert.equal(opts.audience,base+'apple');
    return {payload:claims};
  },env);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const {payload,protectedHeader} = await jwtVerify(await response.text(),keys.publicKey,{
    issuer:'issuer',audience:'appstoreconnect-v1', algorithms:['ES256']});
  assert.equal(protectedHeader.kid,'id');
  assert.equal(payload.exp-payload.iat,305);
  const store = Object.fromEntries(Object.entries(env).map(([k,v]) => [k,{get:async()=>v}]));
  assert.equal((await put(request(),{},token(),store)).status,200);
  store.COO_APPLE_P8.get = async () => {throw Error('unavailable');};
  assert.equal((await put(request(),{},token(),store)).status,503);
});
