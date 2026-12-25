/* Offline, indexed artwork. The source, its palette and the supplied options
   are read-only. Coordinates address pixel centres, with (0,0) at top left. */
;(function () {
  'use strict';

  const INK = ['#11253F', '#354F71', '#E7C977'];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const number = (v, fallback) => Number.isFinite(+v) ? +v : fallback;
  const mod = (v, n) => ((v % n) + n) % n;

  function area(w, h) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 ||
        !Number.isSafeInteger(w * h)) throw RangeError('Invalid image dimensions.');
    if (w > 4096 || h > 4096 || w * h > 9000000)
      throw RangeError('Artwork must be at most 4,096 pixels per side and 9 million pixels total.');
    return w * h;
  }

  function checkArt(art) {
    if (art.a.length !== area(art.w, art.h) || !art.palette.length || art.palette.length > 8)
      throw RangeError('Invalid indexed artwork.');
  }

  // Invert the visible image before compositing so transparent pixels always
  // behave like blank paper, even when scanning white lines on black.
  function rgb(data, i, invert) {
    const alpha = data[i + 3];
    let r = data[i], g = data[i + 1], b = data[i + 2];
    if (invert) { r = 255 - r; g = 255 - g; b = 255 - b; }
    if (alpha !== 255) {
      r = 255 - Math.round((255 - r) * alpha / 255);
      g = 255 - Math.round((255 - g) * alpha / 255);
      b = 255 - Math.round((255 - b) * alpha / 255);
    }
    return (r << 16) | (g << 8) | b;
  }

  function luminance(c) {
    return (.2126 * (c >> 16) + .7152 * ((c >> 8) & 255) + .0722 * (c & 255));
  }

  function ordered(a, colors) {
    // Keep a second, unused swatch on a solid input for editing.
    if (colors.length === 1) colors.push(luminance(colors[0]) < 128 ? 0xffffff : 0);
    const order = colors.map((_, i) => i);
    order.sort((i, j) => luminance(colors[i]) - luminance(colors[j]) || colors[i] - colors[j]);
    const remap = new Uint8Array(order.length);
    order.forEach((old, i) => { remap[old] = i; });
    for (let i = 0; i < a.length; i++) a[i] = remap[a[i]];
    return order.map(i => '#' + colors[i].toString(16).padStart(6, '0').toUpperCase());
  }

  const bin = c => ((c >> 9) & 0x7c00) | ((c >> 6) & 0x3e0) | ((c >> 3) & 31);
  function linear(v) {
    v /= 255;
    return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4);
  }

  // OKLab distances let a saturated accent compete with differences in lightness.
  function lab(rgbSum, count, at, points) {
    const r = linear(rgbSum[at] / count);
    const g = linear(rgbSum[at + 1] / count);
    const b = linear(rgbSum[at + 2] / count);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
    const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
    const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    points[at]     = .2104542553 * l + .7936177850 * m - .0040720468 * s;
    points[at + 1] = 1.9779984951 * l - 2.4285922050 * m + .4505937099 * s;
    points[at + 2] = .0259040371 * l + .7827717662 * m - .8086757660 * s;
  }

  function distance(p, i, q, j) {
    const dl = p[i] - q[j], da = p[i + 1] - q[j + 1], db = p[i + 2] - q[j + 2];
    return dl * dl + da * da + db * db;
  }

  function quantize(data, a, k, invert) {
    // Preserve already indexed drawings exactly, including very close swatches.
    const seen = new Map();
    for (let i = 0; i < a.length; i++) {
      const c = rgb(data, 4 * i, invert);
      if (!seen.has(c)) {
        if (seen.size === k) return reduceColors(data, a, k, invert);
        seen.set(c, seen.size);
      }
      a[i] = seen.get(c);
    }
    return ordered(a, Array.from(seen.keys()));
  }

  function reduceColors(data, a, k, invert) {
    // Cluster a 5-bit/channel histogram. Storage and iteration count for
    // clustering stay bounded even when every source pixel differs.
    const bins = 32768, count = new Uint32Array(bins);
    const sums = new Uint32Array(3 * bins), points = new Float32Array(3 * bins);
    const keys = new Uint16Array(bins), label = new Uint8Array(bins);
    for (let i = 0; i < a.length; i++) {
      const c = rgb(data, 4 * i, invert), j = bin(c);
      count[j]++;
      sums[3 * j] += c >> 16;
      sums[3 * j + 1] += (c >> 8) & 255;
      sums[3 * j + 2] += c & 255;
    }
    let n = 0, seed = 0;
    for (let j = 0; j < bins; j++) if (count[j]) {
      keys[n++] = j;
      if (count[j] > count[seed]) seed = j;
      lab(sums, count[j], 3 * j, points);
    }
    k = Math.min(k, n);
    const centers = new Float64Array(3 * k), nearest = new Float64Array(n).fill(Infinity);
    // Deterministic farthest-point seeding with a softer weight for rare colors.
    for (let c = 0; c < k; c++) {
      const at = 3 * seed;
      centers.set(points.subarray(at, at + 3), 3 * c);
      let best = -1;
      for (let i = 0; i < n; i++) {
        const j = keys[i];
        nearest[i] = Math.min(nearest[i], distance(points, 3 * j, points, at));
        const score = nearest[i] * Math.sqrt(count[j]);
        if (score > best) { best = score; seed = j; }
      }
    }
    const total = new Float64Array(3 * k), mass = new Uint32Array(k);
    for (let pass = 0; pass < 12; pass++) {
      mass.fill(0); total.fill(0);
      let changed = false;
      for (let i = 0; i < n; i++) {
        const j = keys[i], pos = 3 * j;
        let win = 0, best = Infinity;
        for (let c = 0; c < k; c++) {
          const d = distance(points, pos, centers, 3 * c);
          if (d < best) { best = d; win = c; }
        }
        if (label[j] !== win) changed = true;
        label[j] = win;
        mass[win] += count[j];
        for (let p = 0; p < 3; p++) total[3 * win + p] += count[j] * points[pos + p];
      }
      if (!changed) break;
      for (let c = 0; c < k; c++) if (mass[c])
        for (let p = 0; p < 3; p++) centers[3 * c + p] = total[3 * c + p] / mass[c];
    }
    // Return the mean of the actual source channels, not rounded bin centres.
    total.fill(0);
    for (let i = 0; i < n; i++) {
      const j = keys[i];
      for (let p = 0; p < 3; p++) total[3 * label[j] + p] += sums[3 * j + p];
    }
    const colors = [], used = new Uint8Array(k);
    for (let c = 0; c < k; c++) if (mass[c]) {
      const channel = p => Math.round(total[3 * c + p] / mass[c]);
      used[c] = colors.length;
      colors.push((channel(0) << 16) | (channel(1) << 8) | channel(2));
    }
    for (let i = 0; i < a.length; i++) a[i] = used[label[bin(rgb(data, 4 * i, invert))]];
    return ordered(a, colors);
  }

  function paper(hist, n) {
    let remain = Math.ceil(n * .06);
    for (let i = 255; i >= 0; i--) if ((remain -= hist[i]) <= 0) return i;
    return 0;
  }

  function scanInk(a, w, h, faint, solid) {
    // Estimate the paper from the lightest 6% of each patch. Restrict how
    // fast illumination can fall so a filled shape cannot erase its centre.
    const nx = clamp(Math.floor(w / 72), 1, 16), ny = clamp(Math.floor(h / 72), 1, 16);
    const hist = new Uint32Array(256), all = new Uint32Array(256);
    const levels = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x0 = Math.floor(i * w / nx), x1 = Math.floor((i + 1) * w / nx);
      const y0 = Math.floor(j * h / ny), y1 = Math.floor((j + 1) * h / ny);
      hist.fill(0);
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) hist[a[y * w + x]]++;
      levels[j * nx + i] = paper(hist, (x1 - x0) * (y1 - y0));
      for (let t = 0; t < 256; t++) all[t] += hist[t];
    }
    const floor = paper(all, a.length) - 80;
    const slopeX = Math.min(22, 144 / nx), slopeY = Math.min(22, 144 / ny);
    for (let i = 0; i < levels.length; i++) {
      levels[i] = Math.max(floor, levels[i],
        i % nx ? levels[i - 1] - slopeX : 0, i >= nx ? levels[i - nx] - slopeY : 0);
    }
    for (let i = levels.length - 1; i >= 0; i--) {
      levels[i] = Math.max(levels[i],
        (i + 1) % nx ? levels[i + 1] - slopeX : 0,
        i + nx < levels.length ? levels[i + nx] - slopeY : 0);
    }
    // Bilinear interpolation of this small surface avoids visible patch edges.
    const x0 = new Uint8Array(w), x1 = new Uint8Array(w), dx = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const u = clamp((x + .5) * nx / w - .5, 0, nx - 1);
      x0[x] = Math.floor(u); x1[x] = Math.ceil(u); dx[x] = u - x0[x];
    }
    const row = new Float32Array(nx);
    for (let y = 0; y < h; y++) {
      const v = clamp((y + .5) * ny / h - .5, 0, ny - 1);
      const top = Math.floor(v), bottom = Math.ceil(v), dy = v - top;
      for (let j = 0; j < nx; j++)
        row[j] = levels[top * nx + j] * (1 - dy) + levels[bottom * nx + j] * dy;
      for (let x = 0; x < w; x++) {
        const base = row[x0[x]] + (row[x1[x]] - row[x0[x]]) * dx[x];
        const i = y * w + x, ink = Math.max(0, base - a[i]);
        a[i] = ink < faint ? 1 : ink < solid ? 0 : 2;
      }
    }
  }

  function convert(image, options = {}) {
    const {width: w, height: h, data} = image, size = area(w, h);
    if (!data || data.length !== size * 4) throw RangeError('Expected one RGBA pixel per image cell.');
    const a = new Uint8Array(size), invert = !!options.invert, mode = options.mode || 'color';
    let palette;
    if (mode === 'color') {
      palette = quantize(data, a, clamp(Math.round(number(options.colors, 3)), 2, 8), invert);
    } else if (mode === 'ink' || mode === 'tone') {
      const ink = mode === 'ink';
      const faint = clamp(number(options.faint, ink ? 33 : 85), 0, 254);
      const solid = clamp(number(options.solid, ink ? 125 : 170), faint + 1, 255);
      palette = INK.slice();
      for (let i = 0; i < size; i++) {
        const v = Math.round(luminance(rgb(data, 4 * i, invert)));
        a[i] = ink ? v : 255 - v < faint ? 2 : 255 - v < solid ? 1 : 0;
      }
      if (ink) scanInk(a, w, h, faint, solid);
    } else throw RangeError('Unknown tracing mode.');
    const art = {a, w, h, palette};
    const clean = number(options.clean, 1);
    return clean > 0 ? cleanup(art, clean) : art;
  }

  function cleanup(art, level = 1) {
    checkArt(art);
    const {a: src, w, h} = art, palette = art.palette.slice();
    const limit = [0, 1, 4, 12][clamp(Math.round(number(level, 1)), 0, 3)];
    if (!limit) return {a: src.slice(), w, h, palette};

    // Bounded 8-connected flood fill retains thin and diagonal lines. An
    // unfinished patch touching a previously visited like-colored pixel is
    // necessarily part of a larger component. The output doubles as state.
    const unseen = 255, active = 254, a = new Uint8Array(src.length).fill(unseen);
    const queue = new Uint32Array(limit + 1), votes = new Uint16Array(palette.length);
    for (let i = 0; i < src.length; i++) {
      if (a[i] !== unseen) continue;
      const z = src[i];
      if ((i % w && src[i - 1] === z) || (i >= w && src[i - w] === z)) {
        a[i] = z;
        continue;
      }
      let n = 1, large = false, total = 0, winner = 0;
      votes.fill(0); queue[0] = i; a[i] = active;
      flood: for (let k = 0; k < n; k++) {
        const p = queue[k], x = p % w;
        const left = x > 0 ? -1 : 0, right = x < w - 1 ? 1 : 0;
        const top = p >= w ? p - w : p, bottom = p + w < src.length ? p + w : p;
        for (let row = top; row <= bottom; row += w) for (let dx = left; dx <= right; dx++) {
          const q = row + dx, v = src[q];
          if (v !== z) {
            total++;
            votes[v]++;
            if (votes[v] > votes[winner]) winner = v;
          } else if (a[q] !== active) {
            if (a[q] !== unseen) { large = true; break flood; }
            queue[n++] = q; a[q] = active;
            if (n > limit) { large = true; break flood; }
          }
        }
      }
      const replacement = !large && votes[winner] >= 2 && votes[winner] * 2 > total ? winner : z;
      for (let k = 0; k < n; k++) a[queue[k]] = replacement;
    }
    return {a, w, h, palette};
  }

  function replace(art, from, to) {
    checkArt(art);
    for (const z of [from, to]) if (!Number.isInteger(z) || z < 0 || z >= art.palette.length)
      throw RangeError('Unknown swatch.');
    const {w, h} = art, a = art.a.slice();
    for (let i = 0; i < a.length; i++) if (a[i] === from) a[i] = to;
    return {a, w, h, palette: art.palette.slice()};
  }

  function layout(art, options = {}) {
    checkArt(art);
    const w = options.w == null ? art.w : options.w, h = options.h == null ? art.h : options.h;
    const a = new Uint8Array(area(w, h)), palette = art.palette.slice();
    const mode = options.layout || 'tile';
    if (!['tile', 'mirror', 'motif', 'stagger'].includes(mode)) throw RangeError('Unknown repeat style.');
    const stagger = mode === 'stagger', motif = stagger || mode === 'motif';
    const columns = Math.max(1, Math.round(number(options.columns, 1)));
    let rows = Math.max(1, Math.round(number(options.rows, 1)));
    if (stagger && rows % 2) rows++;  // The following repeat begins on an unshifted row.
    const bg = clamp(Math.round(number(options.bg, 1)), 0, palette.length - 1);
    const mx = Math.max(.001, number(options.mmW, 350)) / columns;
    const my = Math.max(.001, number(options.mmH, 350)) / rows;
    const fit = Math.min(mx / art.w, my / art.h) * clamp(number(options.scale, 88), 0, 100) / 100;
    const sx = motif ? fit * art.w / mx : 1, sy = motif ? fit * art.h / my : 1;
    const ox = Math.round(w * number(options.offsetX, 0) / 100);
    const oy = Math.round(h * number(options.offsetY, 0) / 100);

    // Twice the coordinate of the output pixel centre, in integer units.
    // Mirror folds a complete forward/backward pair into each cell.
    function sample(phase, size, sourceSize, fraction) {
      if (mode === 'mirror') phase = 2 * Math.min(phase, 2 * size - phase);
      if (motif) {
        if (!fraction) return -1;
        phase = size + (phase - size) / fraction;
        if (phase < 0 || phase >= 2 * size) return -1;
      }
      return Math.min(sourceSize - 1, Math.floor(phase * sourceSize / (2 * size)));
    }
    function across(shift) {
      const map = new Int32Array(w);
      for (let x = 0; x < w; x++) {
        const phase = mod((2 * (x - ox) + 1) * columns + shift, 2 * w);
        map[x] = sample(phase, w, art.w, sx);
      }
      return map;
    }
    const even = across(0), odd = stagger ? across(w) : even;
    for (let y = 0; y < h; y++) {
      const v = (2 * mod(y - oy, h) + 1) * rows;
      const row = Math.floor(v / (2 * h)), j = sample(v % (2 * h), h, art.h, sy);
      const out = y * w;
      if (j < 0) { a.fill(bg, out, out + w); continue; }
      const map = row % 2 ? odd : even, start = j * art.w;
      for (let x = 0; x < w; x++) a[out + x] = map[x] < 0 ? bg : art.a[start + map[x]];
    }
    return {a, w, h, palette};
  }

  const api = {convert, layout, cleanup, replace};
  if (typeof window !== 'undefined') window.Trace = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
