import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import worker from '../worker.mjs';
import {tubeDownload} from '../ancestral/tubes.mjs';

globalThis.FixedLengthStream = class extends TransformStream { constructor() { super(); } };
const assets = {async fetch(request) {
  return new Response(await readFile(new URL('../site' + new URL(request.url).pathname, import.meta.url)));
}};
for (const [version, name, type] of [
  ['v2', 'Chandelier-Reanimated.webm', 'video/webm'],
  ['v2', 'Take-Me-to-Church-Reanimated.mp4', 'video/mp4'],
  ['v6', 'Bound-2-Yahweh.mp4', 'video/mp4'],
  ['v4', 'Chandelier-Yahweh.mp4', 'video/mp4'],
  ['v5', 'Chandelier-Yahweh-V2.mp4', 'video/mp4'],
  ['v5', 'Take-Me-to-Church-Yahweh-V2.mp4', 'video/mp4'],
  ['v4', 'Take-Me-to-Church-Yahweh.mp4', 'video/mp4'],
  ['v3', 'Chandelier-Starlight.mp4', 'video/mp4']
]) {
  const inCreator = ['v4', 'v5', 'v6'].includes(version);
  const path = '/ancestral/tubes/' + version + '/' + name;
  test(name + ' only offers opt-in attachments for Creator', async () => {
    const preview = {async fetch(request) {
      assert.equal(request.url, 'https://ld0.org' + path + '.part0');
      return new Response('abc');
    }};
    const read = (query, method = 'HEAD') => tubeDownload(new Request('https://ld0.org' + path + query,
      {method, headers: {Origin: 'https://ancestral.run', Range: 'bytes=0-1'}}), preview, path);
    const expected = inCreator ? 'attachment; filename="' + name + '"' : null;
    const play = await read('');
    assert.equal(play.headers.get('content-disposition'), null);
    assert.equal((await read('?download=0')).headers.get('content-disposition'), null);
    const head = await read('?download=1');
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-disposition'), expected);
    assert.equal(head.headers.get('content-length'), play.headers.get('content-length'));
    const part = await read('?download=1', 'GET');
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-disposition'), expected);
    assert.equal(part.headers.get('etag'), play.headers.get('etag'));
    assert.equal(await part.text(), 'ab');
  });
  test(name + ' serves a single exact film and byte ranges', async () => {
    const get = (headers, method = 'GET') => tubeDownload(new Request('https://ld0.org' + path, {headers, method}), assets, path);
    const res = await get();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), type);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.length, Number(res.headers.get('content-length')));
    assert.equal(res.headers.get('etag'), '"' + createHash('sha256').update(bytes).digest('hex') + '"');
    if (inCreator) {
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      const cors = await get({'Access-Control-Request-Headers':'range'}, 'OPTIONS');
      assert.equal(cors.status,204);
      assert.match(cors.headers.get('access-control-allow-headers'), /Range/);
      assert.equal(cors.headers.get('access-control-allow-credentials'),null);
    }
    if (version === 'v4') {
      // These are the two first editions. Keep their contents and URLs immutable.
      const original = name.startsWith('Chandelier') ?
        '27a92bb800b18796a7c5d930d7eba17338a1823293f154f7b2812ff87f0e0feb' :
        '82938902d9b0c3564592dab27c183fcf1ea9c04424eba62febef6861f6b7bb90';
      assert.equal(res.headers.get('etag'), '"'+original+'"');
    }
    if (version === 'v3') {
      const old = '"3c7bde6ae94da1efa24acae20b1549584bbd66edcae7da82cfd4bd7be6033456"';
      const fresh = await get({Range:'bytes=1-3', 'If-Range':old});
      assert.equal(fresh.status, 200);
      const hash = createHash('sha256');
      for await (const chunk of fresh.body) hash.update(chunk);
      assert.equal(hash.digest('hex'), '768abedd73966098bfce64ce4474e7341a1e1baa741288c6e6891583c28f1617');
    }
    if (version === 'v4') {
      const fresh = await get({Range:'bytes=1-3', 'If-Range':'"previous-cut"'});
      assert.equal(fresh.status, 200);
      const hash = createHash('sha256');
      for await (const chunk of fresh.body) hash.update(chunk);
      assert.equal(hash.digest('hex'), res.headers.get('etag').slice(1, -1));
    }
    const head = await get({}, 'HEAD');
    assert.equal(head.body, null);
    assert.equal(Number(head.headers.get('content-length')), bytes.length);
    for (const range of ['0-0', '10485750-10485765', '-32', (bytes.length - 100) + '-']) {
      const part = await get({Range:'bytes=' + range});
      const [first,last] = range.split('-');
      const start = first ? Number(first) : bytes.length - Number(last);
      const end = first && last ? Number(last) : bytes.length - 1;
      assert.equal(part.status, 206);
      if (inCreator)
        assert.equal(part.headers.get('access-control-allow-origin'), '*');
      assert.equal(part.headers.get('content-range'), 'bytes ' + start + '-' + end + '/' + bytes.length);
      assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(start, end + 1));
    }
    assert.equal((await get({Range:'bytes=' + bytes.length + '-'})).status, 416);
    assert.equal((await get({}, 'POST')).status, 405);
  });
}

test('the public Worker routes Bound 2 and hides its backing blocks', async () => {
  const root = 'https://thedynamiclinker.com/ancestral/tubes/v6/';
  const file = 'Bound-2-Yahweh.mp4';
  const read = (name, method = 'HEAD') => worker.fetch(new Request(root + name, {method}), {});
  for (const other of [file + '.part0', 'other.mp4', 'Chandelier-Yahweh-V2.mp4'])
    assert.equal((await read(other)).status, 404);
  const movie = await read(file);
  assert.equal(movie.status, 200);
  assert.equal(movie.headers.get('content-type'), 'video/mp4');
  assert.equal(movie.headers.get('content-disposition'), null);
  assert.equal((await read(file + '?download=1')).headers.get('content-disposition'),
    'attachment; filename="' + file + '"');
  assert.equal((await read(file, 'OPTIONS')).status, 204);
});
