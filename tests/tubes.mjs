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
  ['v7', '100-Years-Yahweh.mp4', 'video/mp4'],
  ['v15', '100-Years-Yahweh-V2.mp4', 'video/mp4'],
  ['v7', 'Milk-and-Honey-Yahweh.mp4', 'video/mp4'],
  ['v15', 'Milk-and-Honey-Yahweh-V2.mp4', 'video/mp4'],
  ['v19', 'Milk-and-Honey-Yahweh-V3.mp4', 'video/mp4'],
  ['v20', 'Milk-and-Honey-Yahweh-V4.mp4', 'video/mp4'],
  ['v8', 'Elastic-Heart-Yahweh.mp4', 'video/mp4'],
  ['v11', 'Elastic-Heart-YHWH-Abraham-V2.mp4', 'video/mp4'],
  ['v14', 'My-Eyes.mp4', 'video/mp4'],
  ['v18', 'My-Eyes-V2.mp4', 'video/mp4'],
  ['v12', 'Chandelier-Yahweh-V3.mp4', 'video/mp4'],
  ['v12', 'Take-Me-to-Church-Yahweh-V3.mp4', 'video/mp4'],
  ['v9', 'From-Gods-Perspective-YHWH.mp4', 'video/mp4'],
  ['v16', 'I-Drink-Your-Milkshake-YHWH-V2.mp4', 'video/mp4'],
  ['v10', 'I-Drink-Your-Milkshake-YHWH.mp4', 'video/mp4'],
  ['v4', 'Chandelier-Yahweh.mp4', 'video/mp4'],
  ['v5', 'Chandelier-Yahweh-V2.mp4', 'video/mp4'],
  ['v5', 'Take-Me-to-Church-Yahweh-V2.mp4', 'video/mp4'],
  ['v4', 'Take-Me-to-Church-Yahweh.mp4', 'video/mp4'],
  ['v3', 'Chandelier-Starlight.mp4', 'video/mp4']
]) {
  const inCreator = ['v4', 'v5', 'v6', 'v7', 'v8', 'v9', 'v10', 'v11', 'v12', 'v14', 'v15', 'v18', 'v16', 'v19', 'v20'].includes(version);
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
    // Hash the stream and keep just the bytes needed for the seek checks.
    const size = Number(res.headers.get('content-length'));
    const ranges = ['0-0', '-32', (size - 100) + '-'];
    if (size > 10485765) ranges.push('10485750-10485765');
    const samples = ranges.map(range => {
      const [first,last] = range.split('-');
      const start = first ? Number(first) : size - Number(last);
      const end = first && last ? Number(last) : size - 1;
      return {range,start,end,expected:Buffer.alloc(end - start + 1)};
    });
    const digest = createHash('sha256');
    let offset = 0;
    for await (const chunk of res.body) {
      digest.update(chunk);
      for (const {start,end,expected} of samples) {
        const lo = Math.max(start,offset), hi = Math.min(end + 1,offset + chunk.length);
        if (lo < hi) expected.set(chunk.subarray(lo - offset,hi - offset),lo - start);
      }
      offset += chunk.length;
    }
    assert.equal(offset,size);
    assert.equal(res.headers.get('etag'), '"' + digest.digest('hex') + '"');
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
    if (version === 'v6')
      assert.equal(res.headers.get('etag'), '"cc9f8e966b7551d58cd7d6748f3f97f61d9781cb0df6cec2c21f908bf2552cf0"');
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
    assert.equal(Number(head.headers.get('content-length')), size);
    for (const {range,start,end,expected} of samples) {
      const part = await get({Range:'bytes=' + range});
      assert.equal(part.status, 206);
      if (inCreator)
        assert.equal(part.headers.get('access-control-allow-origin'), '*');
      assert.equal(part.headers.get('content-range'), 'bytes ' + start + '-' + end + '/' + size);
      assert.deepEqual(Buffer.from(await part.arrayBuffer()), expected);
    }
    assert.equal((await get({Range:'bytes=' + size + '-'})).status, 416);
    assert.equal((await get({}, 'POST')).status, 405);
  });
}

for (const [revision, file] of [
  ['v6', 'Bound-2-Yahweh.mp4'],
  ['v7', '100-Years-Yahweh.mp4'],
  ['v15', '100-Years-Yahweh-V2.mp4'],
  ['v7', 'Milk-and-Honey-Yahweh.mp4'],
  ['v15', 'Milk-and-Honey-Yahweh-V2.mp4'],
  ['v19', 'Milk-and-Honey-Yahweh-V3.mp4'],
  ['v20', 'Milk-and-Honey-Yahweh-V4.mp4'],
  ['v8', 'Elastic-Heart-Yahweh.mp4'],
  ['v11', 'Elastic-Heart-YHWH-Abraham-V2.mp4'],
  ['v14', 'My-Eyes.mp4'],
  ['v18', 'My-Eyes-V2.mp4'],
  ['v12', 'Chandelier-Yahweh-V3.mp4'],
  ['v12', 'Take-Me-to-Church-Yahweh-V3.mp4'],
  ['v9', 'From-Gods-Perspective-YHWH.mp4'],
  ['v16', 'I-Drink-Your-Milkshake-YHWH-V2.mp4'],
  ['v10', 'I-Drink-Your-Milkshake-YHWH.mp4']
]) test('the public Worker routes ' + file + ' and hides its backing blocks', async () => {
  const root = 'https://thedynamiclinker.com/ancestral/tubes/' + revision + '/';
  const read = (name, method = 'HEAD') => worker.fetch(new Request(root + name, {method}), {});
  for (const other of [file + '.part0', 'other.mp4', 'Chandelier-Yahweh-V2.mp4'])
    assert.equal((await read(other)).status, 404);
  if (revision === 'v8') {
    for (const other of ['100-Years-Yahweh.mp4', 'Milk-and-Honey-Yahweh.mp4', 'Elastic-Heart-Yahweh-V2.mp4'])
      assert.equal((await read(other)).status, 404);
  }
  const movie = await read(file);
  if (revision === 'v18') {
    assert.equal(movie.headers.get('etag'), '"f6c70b1169a4b548fd973d4620991a73edebff47d41bd2e4ff2a2c212aba161e"');
    assert.equal(movie.headers.get('content-length'), '161135484');
    assert.equal((await read('My-Eyes.mp4')).status, 404);
  }
  if (revision === 'v14') {
    assert.equal(movie.headers.get('etag'), '"a32c6ee5815da74ca9041708b26ca050bbfadcd48206e5ae0964d52f28aa59bd"');
    assert.equal(movie.headers.get('content-length'), '147043447');
    assert.equal((await read('My-Eyes-V2.mp4')).status, 404);
  }
  if (revision === 'v12') {
    assert.equal((await read('Take-Me-to-Church-Yahweh-V2.mp4')).status, 404);
    assert.equal((await read('Elastic-Heart-YHWH-Abraham-V2.mp4')).status, 404);
    assert.equal((await read(file.replace('V3', 'V4'))).status, 404);
  }
  if (revision === 'v11') {
    assert.equal(movie.headers.get('etag'), '"1932b85236438b25156cd2131e9d82571f3d1d41bd4cf0448d4414f422cd05ad"');
    assert.equal(movie.headers.get('content-length'), '302155075');
    assert.equal((await read('Elastic-Heart-Yahweh.mp4')).status, 404);
  }
  if (revision === 'v16') {
    assert.equal(movie.headers.get('etag'), '"318a83ec841c45f30b2bc52fbebfab5c35eda8be408d9d2c3087e6ade912c0a4"');
    assert.equal(movie.headers.get('content-length'), '107619378');
    assert.equal((await read('I-Drink-Your-Milkshake-YHWH.mp4')).status, 404);
    assert.equal((await read('I-Drink-Your-Milkshake-YHWH-V3.mp4')).status, 404);
  }
  if (revision === 'v10') {
    assert.equal(movie.headers.get('etag'), '"c4413a652071794411095e2fa628d60948dcf6286301476570048276a325fa68"');
    assert.equal(movie.headers.get('content-length'), '55746533');
    assert.equal((await read('From-Gods-Perspective-YHWH.mp4')).status, 404);
  }
  if (revision === 'v9') {
    assert.equal(movie.headers.get('etag'), '"e850a0b6d4f049ebd0b8bb839623a686b58c84e4eb895016dcb96f8ecf743bbe"');
    assert.equal(movie.headers.get('content-length'), '204210610');
    assert.equal((await read('Elastic-Heart-Yahweh.mp4')).status, 404);
  }
  if (revision === 'v20') {
    assert.equal((await read('Milk-and-Honey-Yahweh-V3.mp4')).status, 404);
    assert.equal((await read('Milk-and-Honey-Yahweh-V5.mp4')).status, 404);
  }
  if (revision === 'v19') {
    assert.equal((await read('Milk-and-Honey-Yahweh-V2.mp4')).status, 404);
    assert.equal((await read('Milk-and-Honey-Yahweh-V4.mp4')).status, 404);
  }
  if (revision === 'v15') {
    assert.equal((await read(file.replace('-V2', ''))).status, 404);
    assert.equal((await read(file.replace('-V2', '-V3'))).status, 404);
  }
  if (revision === 'v7') {
    const original = file.startsWith('100-Years') ?
      '271e9c185f939a71f6ad4255e06dc9fcc1f6003c79a36ccd46bba650eca70eda' :
      'c3f0c0c7e7041a4c27954f01028d1f8d227a00230dc5706964ca3e82ea47cb88';
    assert.equal(movie.headers.get('etag'), '"'+original+'"');
  }
  assert.equal(movie.status, 200);
  assert.equal(movie.headers.get('content-type'), 'video/mp4');
  assert.equal(movie.headers.get('content-disposition'), null);
  assert.equal((await read(file + '?download=1')).headers.get('content-disposition'),
    'attachment; filename="' + file + '"');
  assert.equal((await read(file, 'OPTIONS')).status, 204);
});
