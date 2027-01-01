import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
const req = path => new Request('https://gostrokeyourself.com' + path);
test('Private APIs never fall through to static assets or get cached', async () => {
  const env = {ASSETS:{fetch:()=>new Response('static')}};
  assert.equal(await (await worker.fetch(req('/'), env)).text(), 'static');
  for (const [path,status] of [['/api/config',503],['/api/unknown',404],['/api/account/me',200],['/api/billing/status',401]]) {
    const res = await worker.fetch(req(path), env);
    assert.equal(res.status, status);
    assert.match(res.headers.get('cache-control'), /no-store/);
  }
});
