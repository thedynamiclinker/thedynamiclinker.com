/* Offline quotation handoff. No executable content or remote resources in
   the mill sheet. All archive member names are independent of project text. */
(function () {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : window.Engine;
  const Cad = typeof module !== 'undefined' && module.exports ? require('./adacad.js') : window.AdaCad;
  const encoder = new TextEncoder(), MAX_BYTES = 84000000;
  const tooLarge = 'The quotation package is too large. Reduce image resolution or export the files separately.';
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let n = i;
    for (let j = 0; j < 8; j++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    table[i] = n;
  }
  function crc32(bytes) {
    let crc = -1;
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
    return (crc ^ -1) >>> 0;
  }
  function binary(value) {
    if (typeof value === 'string') return encoder.encode(value);
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    throw new Error('Missing file data in the quotation package.');
  }

  // ZIP32, STORE, UTF-8 filenames. Compute sizes first and allocate the
  // final archive once. Large indexed TIFFs are generated one at a time.
  function archive(entries) {
    if (entries.length > 65535) throw new Error(tooLarge);
    let length = 22;
    const names = new Set();
    const files = entries.map(([path, data, deferredSize]) => {
      if (typeof path !== 'string' || names.has(path) || /[\\:\x00-\x1f]/.test(path) ||
          path.split('/').some(p => !p || p === '.' || p === '..'))
        throw new Error('Invalid or duplicate ZIP filename.');
      names.add(path);
      const name = encoder.encode(path);
      const payload = typeof data === 'function' ? data : binary(data);
      const size = typeof data === 'function' ? deferredSize : payload.length;
      if (name.length > 65535 || !Number.isSafeInteger(size) || size < 0) throw new Error(tooLarge);
      length += 76 + name.length * 2 + size;
      if (length > MAX_BYTES) throw new Error(tooLarge);
      return {name, payload, size};
    });
    const out = new Uint8Array(length), d = new DataView(out.buffer);
    let pos = 0;
    const short = n => { d.setUint16(pos, n, true); pos += 2; };
    const long = n => { d.setUint32(pos, n, true); pos += 4; };
    const put = a => { out.set(a, pos); pos += a.length; };
    const now = new Date();
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    function header(file) {
      short(20); short(0x0800); short(0); short(time); short(date);
      long(file.crc); long(file.size); long(file.size); short(file.name.length); short(0);
    }
    for (const file of files) {
      const bytes = typeof file.payload === 'function' ? binary(file.payload()) : file.payload;
      if (bytes.length !== file.size) throw new Error('Unexpected ZIP member size.');
      file.offset = pos;
      file.crc = crc32(bytes);
      long(0x04034b50); header(file); put(file.name); put(bytes);
    }
    const start = pos;
    for (const file of files) {
      long(0x02014b50); short(20); header(file);
      short(0); short(0); short(0); long(0); long(file.offset); put(file.name);
    }
    const centralSize = pos - start;
    long(0x06054b50); short(0); short(0); short(files.length); short(files.length);
    long(centralSize); long(start); short(0);
    return out;
  }
  function zip(entries) {
    return archive(Array.isArray(entries) ? entries : Object.entries(entries));
  }

  const htmlChars = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => htmlChars[c]);
  const show = value => esc(value) || '—';
  const color = value => /^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : '#808080';
  const num = value => Number.isFinite(+value) && value !== '' && value != null ? String(+value) : '—';
  const pct = v => (100 * v).toFixed(1) + '%';
  const measure = v => v === Infinity ? 'Unbound 未交织' : num(v);
  const bindingName = i => 'bindings/' + String(i).padStart(3, '0') + '.bmp';
  const purpose = 'Quotation only. No order or production commitment. No machine controls. For design review.';
  const purposeZh = '仅供询价，不构成订单或生产承诺。未包含织机控制信息。不得用于承载婴幼儿。';
  function details(p, m) {
    const nx = m.nx, ny = m.ny, max = Math.max(...m.runs[0], ...m.runs[1]);
    const limit = Number(p.maxFloat), changes = Object.keys(p.overrides || {}).length;
    const warn = [];
    if (!Number.isFinite(max)) {
      warn.push('An entire row or column never changes sides. Review unbound threads. 整行或整列无交织，请检查。');
    } else if (limit > 0 && max > limit) {
      warn.push('The longest float exceeds the requested limit. 最长浮线超过设定上限。');
    }
    const slipped = [];
    const bindings = p.bindings.map((b, i) => {
      if (!b || !Number.isInteger(b.size) || b.size < 1 || b.size > 16 ||
          typeof b.bits !== 'string' || b.bits.length !== b.size * b.size || /[^01]/.test(b.bits))
        throw new Error('Invalid binding for zone ' + i + '.');
      const aligned = nx % b.size === 0 && ny % b.size === 0;
      if (!aligned && m.counts[i]) slipped.push(i);
      return {zone: i, name: String(b.name || 'Zone ' + i), file: bindingName(i),
        color: color(p.art.palette[i]), size: b.size, bits: b.bits, aligned, count: m.counts[i]};
    });
    if (slipped.length) warn.push('Binding phase resets at the repeat edge in zone(s) ' + slipped.join(', ') +
      '. Check the join. 以上分区的组织循环在花回边界重置，请核对接缝。');
    if (changes) warn.push('Manual lift edits are in lift.bmp. Apply the edits in specs.json if rebuilding from zones and bindings. ' +
      '手工改点已计入 lift.bmp，仅靠分区图和组织图无法还原全部改点。');
    return {bindings, changes, warnings: warn, max, endsPerCm: nx * 10 / p.mmW, picksPerCm: ny * 10 / p.mmH};
  }
  function specs(p, m, info, hasSVG) {
    const {art} = p;
    return {
      format: 'Optimal Jacquard quotation v1',
      purpose, purposeZh,
      name: p.name, product: p.product, width: p.width, length: p.length,
      gsm: p.gsm, fiber: p.fiber, warp: p.warp, weft: p.weft,
      warpSpec: p.warpSpec, weftSpec: p.weftSpec, notes: p.notes,
      units: {width: 'finished cm', length: 'finished cm', gsm: 'g/m²', mmW: 'mm', mmH: 'mm',
        maxFloat: 'consecutive crossings', nx: 'ends', ny: 'picks'},
      mmW: p.mmW, mmH: p.mmH, nx: m.nx, ny: m.ny, maxFloat: p.maxFloat,
      endsPerCm: info.endsPerCm, picksPerCm: info.picksPerCm,
      art: {w: art.w, h: art.h, palette: art.palette, indexed: 'repeat.tif', png: 'repeat.png',
        vector: hasSVG ? 'repeat.svg' : null},
      files: {sheet: 'mill-sheet.html', preview: 'preview.png', map: 'zones.tif', finalLifts: 'lift.bmp', cad: info.cad ? 'draft.ada' : null},
      conventions: {
        orientation: 'Front face. End 1 left, pick 1 bottom. Black = 1 = warp up. White = 0 = weft up.',
        bindings: 'Tile from the lower left. Bits start with bottom row, left to right, then upward.',
        overrides: 'Final lift values keyed by zero-based top-down row * nx + column. Already in lift.bmp.',
        runs: 'Cyclic maxima [[across white, across black], [down white, down black]]. Unbound = uniform line.',
        worst: 'Top-left zero-based start. Axis 0 across ends, 1 down picks.',
        preview: 'Approximate face colours only. The artwork palette identifies zones, not yarn colours.'
      },
      bindings: info.bindings, overrides: p.overrides || {}, overrideCount: info.changes,
      counts: m.counts, lifted: m.lifted, runs: m.runs, worst: m.worst,
      longestFloat: info.max, warnings: info.warnings
    };
  }
  function chip(hex) {
    return '<span class="chip" style="background:' + color(hex) + '"></span>' + show(hex);
  }
  function swatch(b) {
    const n = b.size;
    let marks = '', grid = '';
    for (let i = 1; i < n; i++) grid += 'M0 ' + i + 'h' + n + 'M' + i + ' 0v' + n;
    for (let p = 0; p < n; p++) for (let x = 0; x < n; x++) {
      if (b.bits[p * n + x] === '1') marks += 'M' + x + ' ' + (n - p - 1) + 'h1v1h-1Z';
    }
    return '<svg viewBox="0 0 ' + n + ' ' + n + '" role="img" aria-label="Zone ' + b.zone + '">' +
      '<rect width="' + n + '" height="' + n + '" fill="#fff"/><path d="' + marks + '"/>' +
      '<path d="' + grid + '" stroke="#9aa4a3" stroke-width="' + n / 260 + '"/></svg>';
  }

  const styles = `
    *{box-sizing:border-box}
    @page{size:A4 portrait;margin:12mm}
    body{margin:0;color:#172f34;background:#e4e9e9;font:10pt/1.42 Arial,"Noto Sans CJK SC","Microsoft YaHei",sans-serif;
         overflow-wrap:anywhere;font-variant-numeric:tabular-nums;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    article{background:white;width:min(100%,210mm);margin:16px auto;padding:12mm}
    header,footer,figcaption,.split{display:flex;justify-content:space-between;align-items:center;gap:3mm}
    header{border-top:2.4mm solid #153b3e;padding:4mm 0 2mm;color:#205759;font-size:9pt;font-weight:700}
    .brand{letter-spacing:.15em}.tag{color:#8a421c}
    h1,h2,p,figure{margin:0}h1{font:normal 25pt/1.15 Georgia,serif;letter-spacing:-.025em;margin:1mm 0 3mm}
    h2{font-size:11pt;margin:5mm 0 2.2mm;border-top:.4mm solid #236865;padding-top:2.4mm}
    .zh,small,.sub{font-size:8.5pt;color:#4a6364;font-weight:400}
    .pair,.stats,.cards{display:grid;gap:3mm;grid-template-columns:1fr 1fr;margin:3.5mm 0}
    figure{min-width:0}
    .image{height:52mm;background:#f0f3f1;border:1px solid #d5dfdc;padding:1.8mm;
           display:grid;place-items:center;grid-template:minmax(0,1fr)/minmax(0,1fr)}
    .image>div{min-width:0;min-height:0}
    img{display:block;width:100%;height:100%;object-fit:fill}
    figcaption{margin-top:1.3mm;font-size:8.6pt}
    .stats{grid-template-columns:repeat(3,1fr);background:#eef4ef;padding:3mm}
    .stats b{display:block;font-size:13pt;line-height:1.35}
    table{width:100%;border-collapse:collapse;font-size:9.5pt}
    td,th{text-align:left;vertical-align:top;padding:1.9mm 2mm;border-bottom:1px solid #cfdbd7}
    th{font-weight:600;color:#214d4e}tr>*:first-child{padding-left:0}
    .chip{display:inline-block;width:4mm;height:4mm;margin-right:1.5mm;border:1px solid #758989;vertical-align:-.75mm}
    .notes{white-space:pre-line}.spec{min-width:25%}
    .notice,.warn{font-size:9pt;padding:2.5mm 3mm;margin:3mm 0;background:#eef4ef;border-left:1mm solid #378378}
    .warn{background:#fff0db;color:#753615;border-color:#b95f2c}
    .warn p+p{margin-top:1.3mm}
    .cards{grid-template-columns:repeat(3,minmax(0,1fr));margin:2mm 0}
    .card{border:1px solid #c5d2cf;padding:2.2mm;font-size:8.4pt}
    .card b{display:block;font-size:9.4pt;margin-bottom:1.6mm}
    .card svg{width:15mm;height:15mm;flex:none;border:1px solid #455f5e}
    .card .split{justify-content:flex-start;gap:2mm}
    .card small{display:block;margin-top:1.5mm;font-size:8pt}
    .guide p+p{margin-top:1.8mm}code{font-size:9pt}
    footer{border-top:1px solid #8ea5a0;padding-top:2.3mm;margin-top:4mm;font-size:8pt;color:#506161}
    footer b{color:#73361b}
    header,h1,h2{break-after:avoid}
    tr,.card,.stats,figure,.notice,.warn,footer{break-inside:avoid}
    @media print{body{background:white}article{margin:0;padding:0;width:100%}article+article{break-before:page}}
    @media screen and (max-width:600px){
      article{padding:5mm;margin:2mm auto}header{font-size:7.4pt}
      .cards,.stats{grid-template-columns:1fr}.pair{grid-template-columns:1fr}
      .split,figcaption{flex-wrap:wrap}td,th{padding:1.7mm .7mm}
    }`;

  function sheet(p, m, hasSVG, hasCAD=false) {
    const info = details(p, m), n = m.nx * m.ny;
    const heading = text => `<header><span class="brand">OPTIMAL</span><span>${text}</span>
      <span class="tag">QUOTE ONLY · 仅供询价</span></header><h1>${show(p.name)}</h1>`;
    const footer = `<footer><div><b>${purpose}</b><br><span lang="zh-Hans">${purposeZh}</span></div></footer>`;
    const cards = info.bindings.map(b => `<div class="card">
      <b>${b.zone} · ${show(b.name)}</b>
      <div class="split">${swatch(b)}<div>${chip(b.color)}<br>
      ${b.size} × ${b.size} · ${pct(b.count / n)}<br>${num(b.count)} cells</div></div>
      <small>${b.file} ${b.aligned || !b.count ? '' : '· Check seam 核对接缝'}</small></div>`).join('');
    const warnings = info.warnings.length
      ? '<div class="warn">' + info.warnings.map(w => '<p>' + esc(w) + '</p>').join('') + '</div>' : '';
    const located = m.worst && m.worst.len === info.max ?
      `End ${num(m.worst.x + 1)} · Pick ${num(m.ny - m.worst.y)} · ${m.worst.axis === 0 ? 'across 横向' : 'down 纵向'}` : '—';
    const vector = hasSVG === true ? ' · repeat.svg' : '';
    // Both thumbnails use the physical repeat ratio, even when the pixel
    // artwork has a different aspect ratio from the requested dimensions.
    const ratio = p.mmW / p.mmH;
    const frame = 'width:min(100%,' + num(47 * ratio) + 'mm);aspect-ratio:' + num(ratio);
    const img = (src, caption, zh) => `<figure><div class="image"><div style="${frame}"><img src="${src}" alt="${caption}"></div></div>
      <figcaption><b>${caption}</b><span class="zh">${zh}</span></figcaption></figure>`;
    const yarn = (name, hex, spec) => `<tr><th>${name}</th><td>${chip(hex)}</td>
      <td class="spec">${show(spec)}</td></tr>`;
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${show(p.name)} · Mill quotation / 织厂询价</title>
<style>${styles}</style></head><body>
<article>
  ${heading('Jacquard quotation · 提花询价')}
  <div class="sub">${show(p.product)} &nbsp; / &nbsp; Finished targets for mill review · 成品目标待织厂确认</div>
  <div class="pair">
    ${img('preview.png', 'Face colour study', '正面模拟，仅供参考')}
    ${img('repeat.png', 'Artwork repeat', '花回分区图')}
  </div>
  <p class="sub">The artwork colours identify zones. Check yarn shades against physical samples. 图稿颜色代表分区，纱线颜色请以实样为准。</p>
  <div class="stats">
    <div><small>Width × length · 成品宽 × 长</small><b>${num(p.width)} × ${num(p.length)} cm</b></div>
    <div><small>Fabric weight · 目标克重</small><b>${num(p.gsm)} g/m²</b></div>
    <div><small>Repeat · 花回宽 × 高</small><b>${num(p.mmW)} × ${num(p.mmH)} mm</b></div>
  </div>
  <h2>Yarn request <span class="zh">纱线要求</span></h2>
  <p><b>Fibre 成分</b> &nbsp; ${show(p.fiber)}</p>
  <table><thead><tr><th>Direction 方向</th><th>Colour 色值</th><th>Specification 规格</th></tr></thead>
    <tbody>${yarn('Warp 经纱', p.warp, p.warpSpec)}${yarn('Weft 纬纱', p.weft, p.weftSpec)}</tbody>
  </table>
  <h2>Project notes <span class="zh">项目备注</span></h2>
  <p class="notes">${show(p.notes)}</p>
  <h2>Please confirm with your quote <span class="zh">请随报价确认</span></h2>
  <div class="guide">
    <p>Confirm available yarns, construction, loom width, selvedges, finishing and shrinkage. List any changes to dimensions, density, binding or colours.</p>
    <p lang="zh-Hans">请确认可用纱线、织物结构、织机门幅、布边、后整理及缩率，并注明尺寸、密度、组织或颜色的调整建议。</p>
  </div>
  <div class="notice">Please quote sampling cost, unit price, minimum quantity and lead time.<br>请提供打样费、单价、起订量和交期。</div>
  ${footer}
</article>
<article>
  ${heading('Draft review · 组织核对')}
  <div class="sub">One front-face repeat · 正面单花回 &nbsp; / &nbsp; ${num(p.mmW)} × ${num(p.mmH)} mm</div>
  <div class="stats">
    <div><small>Ends × picks · 经根 × 纬数</small><b>${num(m.nx)} × ${num(m.ny)}</b></div>
    <div><small>Ends/cm · 经密 (根/cm)</small><b>${info.endsPerCm.toFixed(2)}</b></div>
    <div><small>Picks/cm · 纬密 (根/cm)</small><b>${info.picksPerCm.toFixed(2)}</b></div>
  </div>
  <p class="sub">Densities use the requested repeat size. Confirm loom settings and shrinkage separately. 密度按目标花回计算，上机参数及缩率另行确认。</p>
  <h2>Binding key <span class="zh">分区组织 · 按分区索引排列</span></h2>
  <div class="cards">${cards}</div>
  <div class="notice"><b>End 1 at left · Pick 1 at bottom · Black = warp up · White = weft up</b>
    <br>左侧为第 1 根经纱，底部为第 1 纬。黑为经浮点，白为纬浮点。各组织共用左下角起点。</div>
  <h2>Float review <span class="zh">浮线核对 · Opposite edges joined 两端循环相接</span></h2>
  <table>
    <thead><tr><th>Direction 方向</th><th>White 白</th><th>Black 黑</th></tr></thead>
    <tbody>
      <tr><th>Across ends 横向</th><td>${measure(m.runs[0][0])}</td><td>${measure(m.runs[0][1])}</td></tr>
      <tr><th>Along picks 纵向</th><td>${measure(m.runs[1][0])}</td><td>${measure(m.runs[1][1])}</td></tr>
    </tbody>
  </table>
  <p><b>Longest 最长</b> ${measure(info.max)} &nbsp; / &nbsp; <b>Review limit 核对上限</b> ${num(p.maxFloat)} &nbsp; · &nbsp; ${located}</p>
  <p class="sub">Counts are consecutive crossings. They do not establish physical suitability. 数值为连续交织点数，不能据此判定实物适用性。</p>
  ${warnings}
  <h2>Files and checks <span class="zh">交付文件与核对事项</span></h2>
  <div class="guide">
    ${hasCAD ? '<p><b>draft.ada</b> · Editable AdaCAD Jacquard draft including hand edits. 可编辑的提花组织图，含手工改点。</p>' : ''}
    <p><b>lift.bmp</b> · Final draft at native resolution. Keep one bit per crossing. 最终纹版草图，每交叉点一位，请勿缩放。
    <br><small>${num(m.lifted)} / ${num(n)} warp lifts 经浮点 (${pct(m.lifted / n)}) &nbsp; · &nbsp; ${info.changes} manual edits 手工改点</small></p>
    <p><b>zones.tif + bindings/</b> · Thread-grid indices and base weaves, before manual edits. Use a common lower-left origin. 经、纬网格分区及改点前的基础组织，起点统一在左下角。</p>
    <p><b>repeat.tif${vector}</b> · Artwork 图稿 (${num(p.art.w)} × ${num(p.art.h)}) &nbsp; · &nbsp; <b>specs.json</b> · Data and edits 参数与改点</p>
  </div>
  ${footer}
</article></body></html>`;
  }

  function make(p, m, previewPNG, repeatPNG) {
    const {art, mmW, mmH} = p, {palette} = art;
    if (m.nx !== p.nx || m.ny !== p.ny || m.zone.length !== p.nx * p.ny ||
        m.counts.length !== p.bindings.length) throw new Error('Refresh the lift plan before exporting.');
    previewPNG = binary(previewPNG);
    repeatPNG = binary(repeatPNG);
    const info = details(p, m);
    const tiffHeader = E.indexed({a: [0], w: 1, h: 1}, palette).length - 1;
    const estimate = art.w * art.h + m.zone.length + 2 * tiffHeader +
        m.bytes.length + previewPNG.length + repeatPNG.length;
    if (estimate > MAX_BYTES) throw new Error(tooLarge);
    let vector = '';
    try { vector = E.svg(art, palette, mmW, mmH); }
    catch (error) { if (!/Too many contours/.test(error.message)) throw error; }
    const hasSVG = vector.length > 0 && estimate + vector.length < MAX_BYTES;
    // Keep the ordinary export usable with very large drafts even when the
    // optional CAD project would push the archive past its memory budget.
    const room = MAX_BYTES - estimate - (hasSVG ? vector.length : 0);
    info.cad = Cad.supported(m) && room > m.up.length * 2 + 5500000;
    const json = JSON.stringify(specs(p, m, info, hasSVG),
      (key, value) => value === Infinity ? 'unbound' : value, 2);
    const entries = [
      ['mill-sheet.html', sheet(p, m, hasSVG, info.cad)],
      ['specs.json', json],
      ['preview.png', previewPNG],
      ['repeat.png', repeatPNG],
      ['repeat.tif', () => E.indexed(art, palette, mmW, mmH), tiffHeader + art.w * art.h],
      ['zones.tif', () => E.indexed({a: m.zone, w: m.nx, h: m.ny}, palette, mmW, mmH),
        tiffHeader + m.zone.length],
      ['lift.bmp', m.bytes]
    ];
    if (info.cad) entries.push(['draft.ada', Cad.make(p,m)]);
    if (hasSVG) entries.push(['repeat.svg', vector]);
    for (const b of info.bindings) {
      const n = b.size, up = new Uint8Array(n * n);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
        up[y * n + x] = Number(b.bits[(n - 1 - y) * n + x]);
      const tile = E.bmp(up, n, n);
      // Keep the exact physical density of the final grid, including
      // extremely small individual bindings on large repeat grids.
      tile.set(m.bytes.subarray(38, 46), 38);
      entries.push([b.file, tile]);
    }
    return archive(entries);
  }

  const Pack = {make, sheet, zip};
  if (typeof window !== 'undefined') window.Pack = Pack;
  if (typeof module !== 'undefined' && module.exports) module.exports = Pack;
})();
