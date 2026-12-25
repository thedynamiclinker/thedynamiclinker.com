/* Jacquard draft conversion. All image arrays are top-down and row-major.
   The weave editor's binding strings start at the LOWER left, pick 1.
   A set lift (1) is black, warp up. No machine controls are added. */
(function () {
  'use strict';

  const palette = ['#11253f', '#354f71', '#e7c977'];
  const MAX_PIXELS = 25000000, MAX_SIDE = 65535;
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  function dimensions(w, h) {
    check(Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 &&
          w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_PIXELS,
          'Use positive whole dimensions, at most 65,535 per side and 25 million cells in total.');
  }
  function physical(mmW, mmH) {
    check([mmW, mmH].every(mm => Number.isFinite(mm) && mm >= 0.001 && mm <= 1000000),
          'Enter positive repeat dimensions in millimetres.');
  }
  function byteView(input) {
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    check(ArrayBuffer.isView(input), 'Expected binary file data.');
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  function grid(a, w, h, limit) {
    dimensions(w, h);
    check(a && a.length === w * h, 'The grid length does not match its dimensions.');
    let max = 0;
    for (let i = 0; i < a.length; i++) {
      const v = a[i];
      if (!Number.isInteger(v) || v < 0 || v >= limit)
        throw new Error(limit === 2 ? 'Expected binary lifts (0 or 1).' :
                        'Missing colour or binding for zone ' + v + '.');
      if (v > max) max = v;
    }
    return max;
  }
  function artwork(art, colors) {
    check(Array.isArray(colors) && colors.length && colors.length <= 256 &&
          colors.every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)),
          'Supply a palette of 1 to 256 six-digit RGB colours.');
    grid(art.a, art.w, art.h, colors.length);
  }

  function pattern(name, size, fn) {
    let bits = '';
    for (let p = 0; p < size; p++)
      for (let x = 0; x < size; x++) bits += fn(x, p) ? '1' : '0';
    return {name, size, bits};
  }
  function diagonal(name, size, lifts, step = 1) {
    return pattern(name, size, (x, p) => (x + step * p) % size < lifts);
  }
  const presets = [
    diagonal('Ice Plum 4/5', 5, 4, 2),
    diagonal('Ice Plum 3/5', 5, 3, 2),
    diagonal('Ice Plum 1/5', 5, 1, 2),
    diagonal('Plain weave', 2, 1),
    diagonal('2/2 twill', 4, 2),
    diagonal('3/1 twill', 4, 3),
    diagonal('1/3 twill', 4, 1),
    diagonal('2/1 twill', 3, 2),
    diagonal('1/2 twill', 3, 1),
    pattern('2 × 2 basket', 4, (x, p) => (x >> 1) === (p >> 1)),
    pattern('Pointed twill', 6, (x, p) => (Math.min(x, 6 - x) + p) % 3 < 2),
    diagonal('Ice Plum 2/5', 5, 2, 2),
    diagonal('8-end satin', 8, 7, 3),
    diagonal('8-end sateen', 8, 1, 3)
  ];

  // The first classic TIFF image, both byte orders, one 8-bit palette sample.
  // Only read the tags used here. Bounds-check offsets before allocating.
  function tiff(input) {
    const b = byteView(input), d = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const le = b[0] === 73 && b[1] === 73;
    const u16 = i => d.getUint16(i, le), u32 = i => d.getUint32(i, le);
    check(b.length >= 8 && (le || (b[0] === 77 && b[1] === 77)) && u16(2) === 42,
          'Expected a classic TIFF file.');
    const dir = u32(4);
    check(dir >= 8 && dir + 2 <= b.length, 'Missing TIFF directory.');
    const n = u16(dir), tags = Object.create(null);
    check(dir + 2 + 12 * n + 4 <= b.length, 'Incomplete TIFF directory.');
    for (let j = 0; j < n; j++) {
      const at = dir + 2 + j * 12;
      tags[u16(at)] = at;
    }
    function tag(key, count) {
      const at = tags[key];
      check(at && u32(at + 4) === count, 'Missing or invalid TIFF tag ' + key + '.');
      const type = u16(at + 2), step = type === 3 ? 2 : 4;
      check(type === 3 || (type === 4 && key !== 320), 'Unsupported TIFF field ' + key + '.');
      const base = step * count <= 4 ? at + 8 : u32(at + 8);
      check(base + step * count <= b.length, 'Incomplete TIFF field ' + key + '.');
      return i => (step === 2 ? u16 : u32)(base + step * i);
    }
    const one = (key, fallback) => tags[key] ? tag(key, 1)(0) : fallback;
    const w = one(256), h = one(257);
    dimensions(w, h);
    const compression = one(259, 1), orientation = one(274, 1), rows = one(278, h);
    check(one(258) === 8 && one(262) === 3 && one(277, 1) === 1 &&
          one(266, 1) === 1 && one(317, 1) === 1 && one(339, 1) === 1 &&
          orientation >= 1 && orientation <= 8 && rows > 0 &&
          (compression === 1 || compression === 32773),
          'Use an 8-bit indexed TIFF with uncompressed or PackBits strips.');
    const strips = Math.ceil(h / rows), offset = tag(273, strips), size = tag(279, strips);
    const color = tag(320, 768);
    const raw = new Uint8Array(w * h);
    let i = 0;
    for (let j = 0; j < strips; j++) {
      let r = offset(j);
      const end = r + size(j), stop = Math.min(h, (j + 1) * rows) * w;
      check(end <= b.length, 'Truncated TIFF strip.');
      if (compression === 1) {
        check(end - r === stop - i, 'Wrong uncompressed TIFF strip length.');
        raw.set(b.subarray(r, end), i);
        i = stop;
      } else {
        while (r < end) {
          const z = b[r++];
          if (z === 128) continue;
          if (z < 128) {
            const count = z + 1;
            check(r + count <= end && i + count <= stop, 'Invalid TIFF PackBits literal.');
            for (let k = 0; k < count; k++) raw[i++] = b[r++];
          } else {
            const count = 257 - z;
            check(r < end && i + count <= stop, 'Invalid TIFF PackBits run.');
            raw.fill(b[r++], i, i + count);
            i += count;
          }
        }
        check(i === stop, 'Incomplete TIFF PackBits strip.');
      }
    }

    let max = 0;
    for (let j = 0; j < raw.length; j++) if (raw[j] > max) max = raw[j];
    const colors = [];
    for (let z = 0; z <= max; z++) {
      let hex = '#';
      for (let c = 0; c < 3; c++)
        hex += (color(z + 256 * c) >> 8).toString(16).padStart(2, '0');
      colors.push(hex);
    }
    if (orientation === 1) return {w, h, a: raw, palette: colors};
    const swap = orientation > 4, outW = swap ? h : w, outH = swap ? w : h;
    const flipX = [2, 3, 6, 7].includes(orientation);
    const flipY = [3, 4, 7, 8].includes(orientation);
    const a = new Uint8Array(raw.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = swap ? y : x, v = swap ? x : y;
      a[(flipY ? outH - 1 - v : v) * outW + (flipX ? outW - 1 - u : u)] = raw[y * w + x];
    }
    return {w: outW, h: outH, a, palette: colors};
  }

  // An uncompressed strip. TIFF resolution unit 3 means pixels per centimetre.
  function indexed(art, colors = art.palette || palette, mmW = 350, mmH = 350) {
    artwork(art, colors);
    physical(mmW, mmH);
    const {w, h, a} = art, nt = 15;
    const colorMap = 8 + 2 + 12 * nt + 4, rat = colorMap + 1536, start = rat + 16;
    const b = new Uint8Array(start + w * h), d = new DataView(b.buffer);
    const s = (i, v) => d.setUint16(i, v, true), l = (i, v) => d.setUint32(i, v, true);
    let i = 10;
    function tag(k, type, n, v) {
      s(i, k); s(i + 2, type); l(i + 4, n); l(i + 8, v); i += 12;
    }
    function resolution(pos, pixels, mm) {
      let units = Math.round(mm * 1000), scale = 10000;
      while (scale > 1 && units % 10 === 0) { units /= 10; scale /= 10; }
      l(pos, pixels * scale); l(pos + 4, units);
    }
    l(0, 0x2a4949); l(4, 8); s(8, nt);
    tag(256, 4, 1, w); tag(257, 4, 1, h); tag(258, 3, 1, 8); tag(259, 3, 1, 1);
    tag(262, 3, 1, 3); tag(273, 4, 1, start); tag(274, 3, 1, 1); tag(277, 3, 1, 1);
    tag(278, 4, 1, h); tag(279, 4, 1, w * h); tag(282, 5, 1, rat); tag(283, 5, 1, rat + 8);
    tag(284, 3, 1, 1); tag(296, 3, 1, 3); tag(320, 3, 768, colorMap);
    for (let z = 0; z < 256; z++) {
      const hex = colors[Math.min(z, colors.length - 1)];
      for (let c = 0; c < 3; c++) {
        const value = parseInt(hex.slice(1 + 2 * c, 3 + 2 * c), 16);
        s(colorMap + 2 * (c * 256 + z), 257 * value);
      }
    }
    resolution(rat, w, mmW); resolution(rat + 8, h, mmH);
    b.set(a, start);
    return b;
  }

  function pack(up, nx, ny, mmW, mmH) {
    physical(mmW, mmH);
    const ppmX = Math.round(nx / (mmW / 1000)), ppmY = Math.round(ny / (mmH / 1000));
    check(ppmX <= 0x7fffffff && ppmY <= 0x7fffffff, 'BMP resolution exceeds its format limit.');
    const stride = 4 * Math.ceil(nx / 32), b = new Uint8Array(62 + ny * stride);
    const d = new DataView(b.buffer), put = (i, v) => d.setUint32(i, v, true);
    b.set([66, 77]); put(2, b.length); put(10, 62); put(14, 40); put(18, nx); put(22, ny);
    put(26, 65537); put(34, ny * stride); put(38, ppmX); put(42, ppmY); put(46, 2);
    b.fill(255, 58, 61); // 0 = black, 1 = white. Padding stays zero.
    for (let y = 0; y < ny; y++) {
      const row = 62 + (ny - y - 1) * stride;
      for (let x = 0; x < nx; x++) if (!up[y * nx + x]) b[row + (x >> 3)] |= 128 >> (x & 7);
    }
    return b;
  }
  function bmp(up, nx, ny, mmW = 350, mmH = 350) {
    grid(up, nx, ny, 2);
    return pack(up, nx, ny, mmW, mmH);
  }
  function readBmp(input) {
    const b = byteView(input), d = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const s = i => d.getUint16(i, true), l = i => d.getUint32(i, true);
    check(b.length >= 54 && s(0) === 0x4d42 && l(14) >= 40 && s(26) === 1 &&
          s(28) === 1 && l(30) === 0, 'Use an uncompressed 1-bit Windows BMP.');
    const nx = d.getInt32(18, true), signedHeight = d.getInt32(22, true), ny = Math.abs(signedHeight);
    dimensions(nx, ny);
    const colors = 14 + l(14), offset = l(10), stride = 4 * Math.ceil(nx / 32);
    check(offset >= colors + 8 && offset + stride * ny <= b.length, 'Missing BMP palette or rows.');
    const light = i => b[i] * 114 + b[i + 1] * 587 + b[i + 2] * 299;
    const first = light(colors), second = light(colors + 4);
    check(first !== second, 'Cannot distinguish the two BMP colours.');
    const black = first < second ? 0 : 1, up = new Uint8Array(nx * ny);
    for (let y = 0; y < ny; y++) {
      const row = offset + (signedHeight > 0 ? ny - y - 1 : y) * stride;
      for (let x = 0; x < nx; x++) {
        const bit = (b[row + (x >> 3)] >> (7 - (x & 7))) & 1;
        up[y * nx + x] = bit === black ? 1 : 0;
      }
    }
    return {up, nx, ny};
  }

  // runs[0] is across ends, runs[1] down picks. In each pair count [white, black].
  // Merge trailing and leading runs only once. A uniform line never binds
  // when repeated. The start of the longest run is in top-left array space.
  function scan(up, nx, ny) {
    const runs = [[0, 0], [0, 0]];
    let longest = 0, index = 0, direction = 0;
    for (let axis = 0; axis < 2; axis++) {
      const line = axis ? ny : nx, lines = axis ? nx : ny;
      const step = axis ? nx : 1, both = runs[axis];
      for (let k = 0; k < lines; k++) {
        const origin = axis ? k : k * nx, first = up[origin];
        let prefix = 0, start = 0, last = first;
        for (let j = 1; j < line; j++) {
          const value = up[origin + j * step];
          if (value === last) continue;
          const length = j - start;
          if (start === 0) prefix = length;
          if (length > both[last]) both[last] = length;
          if (length > longest) {
            longest = length; index = origin + start * step; direction = axis;
          }
          start = j; last = value;
        }
        const length = start === 0 ? Infinity : line - start + (last === first ? prefix : 0);
        if (length > both[last]) both[last] = length;
        if (length > longest) {
          longest = length; index = origin + start * step; direction = axis;
        }
      }
    }
    const worst = {x: index % nx, y: Math.floor(index / nx), len: longest, axis: direction};
    return {runs, worst};
  }
  function floats(up, nx, ny) {
    grid(up, nx, ny, 2);
    return scan(up, nx, ny);
  }
  function compile(art, opts = {}) {
    const {nx = 1200, ny = 960, mmW = 350, mmH = 350, bindings = presets.slice(0, 3)} = opts;
    const {w, h, a} = art;
    dimensions(nx, ny);
    physical(mmW, mmH);
    check(Array.isArray(bindings) && bindings.length >= 1 && bindings.length <= 256,
          'Supply one binding per zone.');
    grid(a, w, h, bindings.length);
    const sizes = new Uint8Array(bindings.length), offsets = new Uint8Array(bindings.length);
    const tiles = [], counts = new Array(bindings.length).fill(0);
    for (let z = 0; z < bindings.length; z++) {
      const {size, bits} = bindings[z] || {};
      check(Number.isInteger(size) && size >= 1 && size <= 16 &&
            typeof bits === 'string' && bits.length === size * size && /^[01]+$/.test(bits),
            'Zone ' + z + ' needs a square binary binding, size 1 to 16.');
      sizes[z] = size;
      tiles.push(Uint8Array.from(bits, Number));
    }
    const zone = new Uint8Array(nx * ny), up = new Uint8Array(nx * ny);
    const column = new Uint16Array(nx);
    for (let x = 0; x < nx; x++) column[x] = Math.floor(w * (x + 0.5) / nx);
    let lifted = 0;
    for (let y = 0; y < ny; y++) {
      const row = w * Math.floor(h * (y + 0.5) / ny), pick = ny - 1 - y;
      for (let z = 0; z < sizes.length; z++) offsets[z] = (pick % sizes[z]) * sizes[z];
      for (let x = 0; x < nx; x++) {
        const i = y * nx + x, z = a[row + column[x]];
        zone[i] = z;
        counts[z]++;
        const lift = tiles[z][offsets[z] + x % sizes[z]];
        up[i] = lift;
        lifted += lift;
      }
    }
    const {runs, worst} = scan(up, nx, ny);
    const bytes = pack(up, nx, ny, mmW, mmH);
    return {bytes, zone, up, nx, ny, counts, lifted, runs, worst};
  }

  // One editable path per zone. Clockwise cell edges share a lattice, with a
  // separate directed edge for each side of every transition. Follow right
  // turns at diagonal contacts and emit commands only at actual corners.
  function svg(art, colors = art.palette || palette, mmW = 350, mmH = 350) {
    artwork(art, colors);
    physical(mmW, mmH);
    const {w, h, a} = art, stride = w + 1;
    const warning = 'Too many contours for SVG. Reduce speckle or resolution, or export indexed TIFF.';
    const edges = new Uint8Array(stride * (h + 1));
    let total = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, k = i + y, z = a[i];
      if (y === 0 || a[i - w] !== z) { edges[k] |= 1; total++; }
      if (x === w - 1 || a[i + 1] !== z) { edges[k + 1] |= 2; total++; }
      if (y === h - 1 || a[i + w] !== z) { edges[k + stride + 1] |= 4; total++; }
      if (x === 0 || a[i - 1] !== z) { edges[k + stride] |= 8; total++; }
      if (total > 3000000) throw new Error(warning);
    }
    const delta = [1, stride, -1, -stride], rightCell = [0, -1, -w - 1, -w];
    const paths = colors.map(() => []);
    const commands = [];
    let length = 0;
    function flush(z) {
      const section = commands.join('');
      commands.length = 0;
      length += section.length;
      if (length > 4000000) throw new Error(warning);
      paths[z].push(section);
    }
    for (let start = 0; start < edges.length; start++) while (edges[start]) {
      let k = start, dir = 31 - Math.clz32(edges[k]);
      const z = a[k - Math.floor(k / stride) + rightCell[dir]];
      let x = k % stride, y = Math.floor(k / stride);
      commands.push('M' + x + ' ' + y);
      do {
        edges[k] &= ~(1 << dir);
        k += delta[dir];
        if (k === start) break;
        const mask = edges[k], right = (dir + 1) & 3, left = (dir + 3) & 3;
        const next = mask & (1 << right) ? right : mask & (1 << dir) ? dir : left;
        check(mask & (1 << next), 'Broken SVG contour.');
        if (next !== dir) {
          if (dir & 1) {
            const v = Math.floor(k / stride);
            commands.push('v' + (v - y));
            y = v;
          } else {
            const u = k % stride;
            commands.push('h' + (u - x));
            x = u;
          }
          if (commands.length >= 2048) flush(z);
        }
        dir = next;
      } while (k !== start);
      commands.push('Z');
      flush(z);
    }
    const parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + mmW +
      'mm" height="' + mmH + 'mm" viewBox="0 0 ' + w + ' ' + h +
      '" preserveAspectRatio="none" shape-rendering="crispEdges" fill-rule="evenodd">\n'];
    for (let z = 0; z < colors.length; z++) if (paths[z].length) {
      parts.push('<path id="zone-' + z + '" fill="' + colors[z] + '" d="' + paths[z].join('') + '"/>\n');
    }
    parts.push('</svg>\n');
    return parts.join('');
  }

  const Engine = {presets, palette, tiff, indexed, compile, floats, bmp, readBmp, svg};
  if (typeof window !== 'undefined') window.Engine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})();
