// Optional EE Exclusives standard-width artwork proof, separate from the wrap RFQ.
// https://www.ee-exclusives.com/wp-content/uploads/2026/02/ee_exclusives_manual_2026_.pdf pp. 4–7, 11–12
;(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const E = node ? require('./engine.js') : window.Engine;
  const Pack = node ? require('./pack.js') : window.Pack;
  const panelWidth=9000; // 150 cm at 60 output samples per cm
  const tooLarge='These two TIFFs are too large to package on this phone. Try a smaller repeat.';
  const cm=microns=>String(microns/10000);
  function request(label,w,h,palette,names) {
    const colors=palette.map((c,i)=>'Index '+i+'    '+c.toUpperCase()).join('\n');
    return `${label}   /   Request for a woven artwork sample

Hello EE Exclusives,

Could you quote your smallest paid sample on the standard 150 cm Jacquard
setup with a stock black polyester warp? Please propose available weft colours
to match this design. We are evaluating motif detail and colour on a single
layer of cloth. Please quote development, weaving and shipping to Austin,
Texas, USA separately. Please send a digital proof and await written approval
before any production.

${names.tile}    Single repeat, ${cm(w)} × ${cm(h)} cm.
${names.panel}    Tiled across 150 × ${cm(h)} cm, starting at the left edge.
${names.svg ? names.svg + '    Supplemental vector outline of the single repeat.\n' : ''}
Please use the single repeat for tiling. The full-width view ends at the
right edge, including any partial repeat. Continue vertically as needed.

Indexed RGB artwork colours
${colors}

The two TIFFs are resampled to the specified physical size. Please review
narrow lines and joins before weaving. The colours are visual targets.
Please confirm yarn matches, repeat scale and suggested bindings and
develop the final weave on your equipment. This is an artwork proof only.
`;
  }

  // Classic TIFF PackBits, one strip per row. Permit literals of at most
  // 128 bytes and end packets at every scanline, even through solid fields.
  function encode(row, out) {
    let pos = 0, i = 0;
    while (i < row.length) {
      const from = i;
      while (i < row.length && i - from < 128 &&
        !(row[i] === row[i + 1] && row[i] === row[i + 2])) i++;
      if (i > from) {
        out[pos++] = i - from - 1;
        out.set(row.subarray(from, i), pos);
        pos += i - from;
      } else {
        const value = row[i++];
        while (i - from < 128 && row[i] === value) i++;
        out[pos++] = 257 - (i - from);
        out[pos++] = value;
      }
    }
    return out.slice(0, pos);
  }

  function tiff(art, width, h, cols, micronW, micronH, budget) {
    // Take the engine's palette/IFD, replacing its lone sample with strips.
    const head = E.indexed({w: 1, h: 1, a: new Uint8Array(1)}, art.palette, 1, 1).slice(0, -1);
    const view = new DataView(head.buffer), set = (at, v) => view.setUint32(at, v, true);
    const offsets = head.length, counts = offsets + 4 * h, first = counts + 4 * h;
    const fields = {256:width,257:h,259:32773,273:offsets,278:1,279:counts};
    for (let j = 0; j < view.getUint16(8,true); j++) {
      const at = 10 + 12 * j, tag = view.getUint16(at,true);
      if (tag === 273 || tag === 279) set(at + 4, h);
      if (tag in fields) set(at + 8, fields[tag]);
      if (tag === 282 || tag === 283) {
        const r = view.getUint32(at + 8,true);
        set(r,(tag===282?width:h)*10000); set(r + 4,tag===282?micronW:micronH);
      }
    }
    const row = new Uint8Array(width), scratch = new Uint8Array(2 * width);
    const rows = [];
    let bytes = first;
    let previous=-1, strip;
    for (let y = 0; y < h; y++) {
      const start = Math.floor((y+.5)*art.h/h)*art.w;
      if(start!==previous) {
        for (let x = 0; x < width; x++) row[x] = art.a[start+cols[x]];
        strip = encode(row, scratch);
        previous=start;
      }
      rows.push(strip);
      bytes += strip.length + (strip.length % 2);
      if(bytes>budget)throw Error(tooLarge);
    }
    const out = new Uint8Array(bytes), data = new DataView(out.buffer);
    out.set(head);
    let pos = first;
    rows.forEach((strip, y) => {
      data.setUint32(offsets + y*4, pos, true);
      data.setUint32(counts + y*4, strip.length, true);
      out.set(strip,pos);
      pos += strip.length + (strip.length % 2);
    });
    return out;
  }

  function make(p) {
    const a=p.art;
    if(!a||!Number.isInteger(a.w)||!Number.isInteger(a.h)||a.w<1||a.h<1||
       a.w>4096||a.h>4096||a.w*a.h>9000000||!(a.a instanceof Uint8Array)||a.a.length!==a.w*a.h||
       !Array.isArray(a.palette)||!a.palette.length||a.palette.length>8||
       !a.palette.every(c=>/^#[0-9a-f]{6}$/i.test(c))||a.a.some(i=>i>=a.palette.length))
      throw Error('Use a valid indexed design with up to eight colours.');
    if(![p.mmW,p.mmH].every(x=>Number.isFinite(x)&&x>=1&&x<=1500))
      throw Error('Set each side of this artwork proof between 1 and 1,500 mm.');
    // The physical grid is specified in micrometres. For fractional repeat
    // widths the panel samples by physical position, avoiding cumulative drift
    // from duplicating a rounded tile width. No interpolation between indices.
    const W=Math.round(p.mmW*1000), H=Math.round(p.mmH*1000);
    const w=Math.ceil(W*6/1000), h=Math.ceil(H*6/1000);
    const xTile=Uint16Array.from({length:w},(_,i)=>Math.floor((i+.5)*a.w/w));
    const period=2*panelWidth*W;
    const xPanel=Uint16Array.from({length:panelWidth},(_,i)=>
      Math.floor(((2*i+1)*1500000%period)*a.w/period));
    const tile=tiff(a,w,h,xTile,W,H,83000000);
    const panel=tiff(a,panelWidth,h,xPanel,1500000,H,83000000-tile.length);
    const label=String(p.name||'Artwork').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ').trim().slice(0,180)||'Artwork';
    const stem=(Array.from(label.replace(/[^\p{L}\p{N}]+/gu,'-')).slice(0,40).join('').replace(/^-+|-+$/g,'')||'Artwork')+'-';
    const key=stem+cm(W)+(W!==H?'x'+cm(H):'')+'cm';
    const names={tile:key+'.tif',panel:stem+(key===stem+'150cm'?'panel-':'')+'150cm.tif'};
    const files=[[names.tile,tile],[names.panel,panel]];
    // Keep raster proofs usable even where a contour map is impractical.
    if(w*h<=9000000 && tile.length+panel.length<79000000){
      const data=new Uint8Array(w*h);
      for(let y=0;y<h;y++){
        const start=Math.floor((y+.5)*a.h/h)*a.w;
        for(let x=0;x<w;x++)data[y*w+x]=a.a[start+xTile[x]];
      }
      try{
        const svg=E.svg({w,h,a:data},a.palette,W/1000,H/1000);
        names.svg=key+'.svg';files.push([names.svg,svg]);
      }catch(error){if(!/Too many contours/.test(error.message))throw error}
    }
    files.unshift(['REQUEST.txt',request(label,W,H,a.palette,names)]);
    return Pack.zip(files);
  }
  const EE = {make};
  if (typeof window !== 'undefined') window.EE = EE;
  if (node) module.exports = EE;
})();
