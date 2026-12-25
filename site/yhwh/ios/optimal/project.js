/* .optimal v1
   [0..6]   ASCII OPTIMAL
   [7]      version
   [8..11]  UTF-8 JSON length in bytes, little-endian
   [12..15] CRC-32 of the JSON and pixels, little-endian
   [16..]   JSON settings, then w*h raw top-down, row-major palette indices.
   Manual lift edits are indexed from the upper left of the crossing grid. */
;(function () {
  'use strict';

  const node = typeof module !== 'undefined' && module.exports;
  const engine = node ? require('./engine.js') : window.Engine;
  const MAGIC = [79, 80, 84, 73, 77, 65, 76], VERSION = 1, PREFIX = 16;
  const MAX_ART = 9000000, MAX_GRID = 12000000, MAX_EDITS = 150000, MAX_HEADER = 4194304;
  const owns = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const record = o => Object.prototype.toString.call(o) === '[object Object]';
  const whole = (x, low, high) => Number.isInteger(x) && x >= low && x <= high;
  const color = s => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  function text(value, label, max = 512) {
    check(typeof value === 'string' && value.length <= max,
      label + ' must be text up to ' + max + ' characters.');
  }
  function checkArt(art) {
    check(record(art), 'The project is missing its artwork.');
    const {w, h, a, palette} = art;
    check(whole(w, 1, 4096) && whole(h, 1, 4096) && w * h <= MAX_ART,
      'Artwork must be at most 4,096 pixels per side and 9 million pixels total.');
    check(Array.isArray(palette) && whole(palette.length, 1, 8),
      'Use a palette of 1 to 8 colours.');
    for (const c of palette) check(color(c), 'Use six-digit hex palette colours such as #11253F.');
    check(ArrayBuffer.isView(a) && Object.prototype.toString.call(a) === '[object Uint8Array]' && a.length === w * h,
      'The number of indexed pixels does not match the artwork dimensions.');
    for (let i = 0; i < a.length; i++)
      if (a[i] >= palette.length) throw new Error('The artwork uses a missing palette colour.');
  }
  function validate(p) {
    check(record(p), 'Expected an Optimal project.');
    text(p.name, 'Project name'); text(p.product, 'Product'); text(p.fiber, 'Fibre');
    text(p.warpSpec, 'Warp description'); text(p.weftSpec, 'Weft description');
    text(p.notes, 'Notes', 65536);
    check([p.width, p.length, p.gsm].every(x => Number.isFinite(x) && x > 0),
      'Enter a positive width, length and fabric weight.');
    check(color(p.warp) && color(p.weft), 'Use six-digit hex colours for the warp and weft.');
    check(whole(p.nx, 10, 12000) && whole(p.ny, 10, 12000) && p.nx * p.ny <= MAX_GRID,
      'Use 10 to 12,000 ends and picks and at most 12 million crossings.');
    check([p.mmW, p.mmH].every(x => Number.isFinite(x) && x >= .001 && x <= 1000000) &&
      Math.round(p.nx / (p.mmW / 1000)) <= 0x7fffffff &&
      Math.round(p.ny / (p.mmH / 1000)) <= 0x7fffffff,
      'Enter valid repeat dimensions in millimetres for this grid.');
    check(whole(p.maxFloat, 1, 12000), 'Use a whole float limit between 1 and 12,000.');
    checkArt(p.art);
    check(Array.isArray(p.bindings) && p.bindings.length === p.art.palette.length,
      'Each palette colour needs one binding.');
    for (let i = 0; i < p.bindings.length; i++) {
      const b = p.bindings[i];
      check(record(b) && whole(b.size, 1, 16) && typeof b.bits === 'string' &&
        b.bits.length === b.size * b.size && /^[01]+$/.test(b.bits),
        'Binding ' + (i + 1) + ' needs a square binary pattern from 1 × 1 to 16 × 16.');
      text(b.name, 'Binding name');
    }
    check(record(p.overrides), 'The manual lift edits are missing.');
    let edits = 0;
    for (const key in p.overrides) if (owns(p.overrides, key)) {
      check(++edits <= MAX_EDITS, 'Use at most 150,000 manual lift edits.');
      check(whole(+key, 0, p.nx * p.ny - 1) && String(+key) === key &&
        (p.overrides[key] === 0 || p.overrides[key] === 1),
        'A manual lift edit lies outside the grid or is not 0 or 1.');
    }
    return p;
  }

  // Preset numbers, ordered by decreasing proportion of dark warp lifts.
  const defaults = [
    [], [3], [0, 2], [0, 1, 2], [0, 1, 11, 2], [0, 1, 4, 11, 2],
    [0, 7, 1, 11, 8, 2], [0, 7, 1, 4, 11, 8, 2], [0, 5, 7, 1, 11, 8, 6, 2]
  ];
  const binding = ({name, size, bits}) => ({name, size, bits});
  function newProject(art, name = 'Ice Plum') {
    checkArt(art);
    text(name, 'Project name');
    const {a, w, h, palette} = art;
    return {
      name, product: 'Baby wrap', width: 70, length: 460, gsm: 250, fiber: '100% cotton',
      notes: '', warp: '#193354', weft: '#E7C977', warpSpec: 'Navy', weftSpec: 'Pale gold',
      mmW: 350, mmH: 350, nx: 1200, ny: 960, maxFloat: 4,
      bindings: defaults[palette.length].map(i => binding(engine.presets[i])),
      art: {a: new Uint8Array(a), w, h, palette: palette.slice()}, overrides: {}
    };
  }

  function compile(p) {
    validate(p);
    const draft = engine.compile(p.art, p);
    let changed = false;
    for (const key in p.overrides) if (owns(p.overrides, key)) {
      const bit = p.overrides[key], delta = bit - draft.up[key];
      if (delta) {
        changed = true;
        draft.lifted += delta;
        draft.up[key] = bit;
      }
    }
    // Manual edits affect the lift bitmap but keep the source zone map intact.
    if (changed) {
      const {nx, ny, mmW, mmH} = p;
      const result = engine.floats(draft.up, nx, ny);
      draft.runs = result.runs; draft.worst = result.worst;
      draft.bytes = engine.bmp(draft.up, nx, ny, mmW, mmH);
    }
    return draft;
  }

  // Only these fields cross the file boundary. No rendered plans, UI state,
  // extra JSON properties or decoded pixel arrays go in the JSON header.
  function metadata(p) {
    const {name, product, width, length, gsm, fiber, notes, warp, weft, warpSpec, weftSpec,
      mmW, mmH, nx, ny, maxFloat, art: {w, h, palette}, overrides} = p;
    return {name, product, width, length, gsm, fiber, notes, warp, weft, warpSpec, weftSpec,
      mmW, mmH, nx, ny, maxFloat, bindings: p.bindings.map(binding), art: {w, h, palette}, overrides};
  }

  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    table[i] = c;
  }
  function checksum(bytes) {
    let c = 0xffffffff;
    for (let i = PREFIX; i < bytes.length; i++) c = (c >>> 8) ^ table[(c ^ bytes[i]) & 255];
    return (c ^ 0xffffffff) >>> 0;
  }
  function encode(p) {
    validate(p);
    const header = new TextEncoder().encode(JSON.stringify(metadata(p)));
    check(header.length <= MAX_HEADER, 'The project settings exceed 4 MiB.');
    const out = new Uint8Array(PREFIX + header.length + p.art.a.length);
    const view = new DataView(out.buffer);
    out.set(MAGIC); out[7] = VERSION;
    view.setUint32(8, header.length, true);
    out.set(header, PREFIX); out.set(p.art.a, PREFIX + header.length);
    view.setUint32(12, checksum(out), true);
    return out;
  }

  function byteView(input) {
    if (Object.prototype.toString.call(input) === '[object ArrayBuffer]') return new Uint8Array(input);
    check(ArrayBuffer.isView(input), 'Expected binary data.');
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  function decode(input) {
    const bytes = byteView(input);
    check(bytes.length >= PREFIX && MAGIC.every((v, i) => bytes[i] === v),
      'Open an Optimal project with the .optimal extension.');
    check(bytes[7] === VERSION, 'This project uses an unsupported Optimal file version.');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size = view.getUint32(8, true), start = PREFIX + size;
    check(size > 0 && size <= MAX_HEADER && start < bytes.length && bytes.length - start <= MAX_ART,
      'The project is incomplete or exceeds the file limits.');
    check(view.getUint32(12, true) === checksum(bytes), 'The project file is incomplete or damaged.');
    let p;
    try {
      const json = new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(PREFIX, start));
      p = JSON.parse(json);
    } catch (_) {
      throw new Error('Could not read the project settings.');
    }
    check(record(p) && record(p.art), 'The project is missing its artwork.');
    p.art.a = bytes.subarray(start);
    validate(p);
    const result = metadata(p);
    result.art.a = bytes.slice(start);
    return result;
  }

  // Keep chunks divisible by three for base64, and small enough to stay
  // below the browser's String.fromCharCode argument limit.
  const BLOCK = 24576;
  function to64(input) {
    const bytes = byteView(input), chunks = [];
    for (let i = 0; i < bytes.length; i += BLOCK)
      chunks.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + BLOCK))));
    return chunks.join('');
  }
  function from64(s) {
    check(typeof s === 'string' && s.length % 4 === 0, 'Invalid base64 data.');
    const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
    const out = new Uint8Array(s.length / 4 * 3 - pad);
    const block = BLOCK / 3 * 4;
    let at = 0;
    for (let i = 0; i < s.length; i += block) {
      const chunk = s.slice(i, i + block), last = i + block >= s.length;
      check(/^[A-Za-z0-9+/]+$/.test(chunk.slice(0, chunk.length - (last ? pad : 0))),
        'Invalid base64 data.');
      const raw = atob(chunk);
      for (let j = 0; j < raw.length; j++) out[at++] = raw.charCodeAt(j);
    }
    return out;
  }

  const api = {newProject, validate, compile, encode, decode, to64, from64};
  if (typeof window !== 'undefined') window.Project = api;
  if (node) module.exports = api;
})();
