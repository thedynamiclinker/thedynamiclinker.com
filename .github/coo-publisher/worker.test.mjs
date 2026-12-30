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
test('compare-and-swap the catalog',async () => {
  const path = key.slice(0,33)+'releases.json';
  const bucket = {get:async()=>({arrayBuffer:async()=>Buffer.from('old'),etag:'correct'}),
    put:async(k,b,o)=>{assert.deepEqual(o.onlyIf,{etagMatches:'correct'});return {};}};
  assert.equal((await put(upload(path,hash('old')),bucket,token())).status,201);
  assert.equal((await put(upload(path,hash('other')),bucket,token())).status,409);
});
