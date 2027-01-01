import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tubeDownload} from '../ancestral/tubes.mjs';

globalThis.FixedLengthStream = class extends TransformStream { constructor() { super(); } };
const assets = {async fetch(request) {
  return new Response(await readFile(new URL('../site' + new URL(request.url).pathname, import.meta.url)));
}};
for (const [name, type] of [['Chandelier-Reanimated.webm', 'video/webm'], ['Take-Me-to-Church-Reanimated.mp4', 'video/mp4']]) {
  test(name + ' serves a single exact film and byte ranges', async () => {
    const path = '/ancestral/tubes/v2/' + name;
    const get = (headers, method = 'GET') => tubeDownload(new Request('https://ld0.org' + path, {headers, method}), assets, path);
    const res = await get();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), type);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.length, Number(res.headers.get('content-length')));
    assert.equal(res.headers.get('etag'), '"' + createHash('sha256').update(bytes).digest('hex') + '"');
    const head = await get({}, 'HEAD');
    assert.equal(head.body, null);
    assert.equal(Number(head.headers.get('content-length')), bytes.length);
    for (const range of ['0-0', '10485750-10485765', '-32', (bytes.length - 100) + '-']) {
      const part = await get({Range:'bytes=' + range});
      const [first,last] = range.split('-');
      const start = first ? Number(first) : bytes.length - Number(last);
      const end = first && last ? Number(last) : bytes.length - 1;
      assert.equal(part.status, 206);
      assert.equal(part.headers.get('content-range'), 'bytes ' + start + '-' + end + '/' + bytes.length);
      assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(start, end + 1));
    }
    assert.equal((await get({Range:'bytes=' + bytes.length + '-'})).status, 416);
    assert.equal((await get({}, 'POST')).status, 405);
  });
}
