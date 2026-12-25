/* One-yard WOVNS Morris artwork, https://www.wovns.com/specs .
   The mill maps the artwork palette and decides the interlacing. This file
   is a visual proof only. Keep the lift plan separate. */
;(function () {
  'use strict';
  const W = 1600, H = 1059, PPM = Math.round(30 / 0.0254);

  // The mill specifies 54 × 36 inches, and nominal 30 dpi, but the actual
  // file grid is slightly different. Map each axis by the published extent.
  // Center one full motif and continue on all four sides, cropping only at
  // the yard boundary. Sample indexed cells without blending adjacent colors.
  function axis(count, inches, mm, source) {
    if (!Number.isFinite(mm) || mm < 0.001 || mm > 1000000)
      throw new Error('Set valid repeat dimensions in millimetres.');
    const span = inches * 25.4 / mm;
    const positions = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      const t = 0.5 + (i + 0.5 - count / 2) * span / count;
      positions[i] = Math.min(source - 1, Math.floor((t - Math.floor(t)) * source));
    }
    return positions;
  }
  function art(p) {
    const {a, w, h, palette} = p.art;
    if (!Number.isInteger(w) || w < 1 || !Number.isInteger(h) || h < 1 ||
        !(a instanceof Uint8Array) || a.length !== w * h || !Array.isArray(palette) ||
        !palette.length || palette.length > 256 || !palette.every(c => /^#[0-9a-f]{6}$/i.test(c)))
      throw new Error('Expected a flat indexed design with a valid palette.');
    const cols = axis(W, 54, p.mmW, w), rows = axis(H, 36, p.mmH, h);
    const pixels = new Uint8Array(W * H);
    for (let y = 0, i = 0; y < H; y++) {
      const base = w * rows[y];
      for (let x = 0; x < W; x++) {
        const idx = a[base + cols[x]];
        if (idx >= palette.length) throw new Error('A design color is missing.');
        pixels[i++] = idx;
      }
    }
    return {a: pixels, w: W, h: H, palette: palette.slice()};
  }

  const crc = new Uint32Array(256);
  for (let i = 0; i < crc.length; i++) {
    let v = i;
    for (let j = 0; j < 8; j++) v = (v >>> 1) ^ ((v & 1) ? 0xedb88320 : 0);
    crc[i] = v;
  }
  function make(p) {
    const {a, palette} = art(p);
    const raw = (W + 1) * H, idat = raw + 5 * Math.ceil(raw / 65535) + 6;
    const bytes = new Uint8Array(8 + 5 * 12 + 13 + 3 * palette.length + 9 + idat);
    const view = new DataView(bytes.buffer);
    let i = 0;
    const u32 = n => { view.setUint32(i, n); i += 4; };
    const u16le = n => { view.setUint16(i, n, true); i += 2; };
    function chunk(type, size, emit) {
      u32(size);
      const start = i;
      for (const c of type) bytes[i++] = c.charCodeAt(0);
      emit();
      if (i - start !== size + 4) throw new Error('Unexpected PNG chunk length.');
      let c = 0xffffffff;
      for (let j = start; j < i; j++) c = crc[(c ^ bytes[j]) & 255] ^ (c >>> 8);
      u32(~c);
    }
    u32(0x89504e47); u32(0x0d0a1a0a);
    chunk('IHDR', 13, () => {
      u32(W); u32(H); bytes[i++] = 8; bytes[i++] = 3; i += 3;
    });
    chunk('PLTE', 3 * palette.length, () => {
      for (const color of palette)
        for (let j = 1; j < 7; j += 2) bytes[i++] = parseInt(color.slice(j, j + 2), 16);
    });
    chunk('pHYs', 9, () => { u32(PPM); u32(PPM); bytes[i++] = 1; });
    chunk('IDAT', idat, () => {
      // zlib stream of stored DEFLATE blocks, filter 0, then Adler-32.
      bytes[i++] = 0x78; bytes[i++] = 1;
      let s1 = 1, s2 = 0, at = 0, column = 0;
      for (let left = raw; left > 0;) {
        const count = Math.min(left, 65535);
        left -= count;
        bytes[i++] = left ? 0 : 1;
        u16le(count); u16le(~count);
        for (let j = 0; j < count; j++) {
          const n = column === 0 ? 0 : a[at++];
          if (++column > W) column = 0;
          bytes[i++] = n;
          s1 += n; if (s1 >= 65521) s1 -= 65521;
          s2 += s1; if (s2 >= 65521) s2 -= 65521;
        }
      }
      u32((s2 << 16) | s1);
    });
    chunk('IEND', 0, () => {});
    return bytes;
  }
  const Yard = {art, make};
  if (typeof window !== 'undefined') window.Yard = Yard;
  if (typeof module !== 'undefined' && module.exports) module.exports = Yard;
})();
