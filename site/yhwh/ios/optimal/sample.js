/* The lesson builds a separate review draft. It never modifies the source
   project. Image arrays run top to bottom. Pick 1 is the bottom row. */
;(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const E = node ? require('./engine.js') : window.Engine;
  const P = node ? require('./project.js') : window.Project;
  const zip = node ? require('./pack.js').zip : window.Pack.zip;
  const cad = node ? require('./adacad.js') : window.AdaCad;
  const number = v => Number.isFinite(v) ? String(+v.toPrecision(10)) : 'unbound';
  const clean = s => String(s).replace(/[\x00-\x1f\x7f]+/g,' ').trim();
  function slug(s) {
    const word = clean(s).replace(/[^\p{L}\p{N}_.-]+/gu,'-').replace(/^[.-]+|[.-]+$/g,'');
    return Array.from(word).slice(0,48).join('') || 'Optimal';
  }
  // A/B systems alternate in both axes. Each pair is one artwork sample.
  // Even pair counts keep plain weave in phase through the repeat seam.
  function pairs(p) {
    const even=n=>Math.max(2,Math.floor(n/2)*2);
    const scale=Math.min(1,Math.sqrt(cad.MAX/(4*p.nx*p.ny)));
    const dim=(n,mm)=>even(Math.min(6000, n*scale, 0x7fffffff*mm/2000));
    return [dim(p.nx,p.mmW),dim(p.ny,p.mmH)];
  }
  function separate(p) {
    const [w,h]=pairs(p), art=p.art;
    const zone=new Uint8Array(w*h), counts=new Array(art.palette.length).fill(0);
    const col=Uint16Array.from({length:w},(_,x)=>Math.floor(art.w*(x+.5)/w));
    for(let y=0,k=0;y<h;y++){
      const row=art.w*Math.floor(art.h*(y+.5)/h);
      for(let x=0;x<w;x++){
        const index=art.a[row+col[x]];
        zone[k++]=index;
        counts[index]++;
      }
    }
    return {w,h,zone,counts};
  }
  // Use actual sampled regions so an unused palette color cannot be the
  // sole member of one layer. A is the current warp color, B the weft.
  function groups(p,counts) {
    const rgb=c=>c.slice(1).match(/../g).map(v=>parseInt(v,16));
    const a=rgb(p.warp),b=rgb(p.weft);
    const ranked=p.art.palette.map((color,i)=>{
      const c=rgb(color);
      const score=c.reduce((s,t,j)=>s+(t-b[j])**2-(t-a[j])**2,0);
      const light=c[0]*.2126+c[1]*.7152+c[2]*.0722;
      return {i,score,light};
    }).filter(x=>counts[x.i]).sort((x,y)=>y.score-x.score || x.light-y.light || x.i-y.i);
    let n=ranked.filter(item=>item.score>=0).length;
    if((!n || n===ranked.length)&&ranked.length>1){
      // Both yarns may be far from a pencil sketch. Split on the largest
      // color difference, including a tie-break for similar gray values.
      let best=-1;
      for(let i=1;i<ranked.length;i++){
        const x=ranked[i-1],y=ranked[i];
        const gap=x.score-y.score+Math.abs(x.light-y.light)/512;
        if(gap>best){n=i;best=gap}
      }
    }
    return ranked.slice(0,n).map(r=>r.i).sort((a,b)=>a-b);
  }
  function regions(p) {
    P.validate(p);
    return groups(p,separate(p).counts);
  }
  function doubleCloth(p, choices, changes) {
    const {w,h,zone,counts}=separate(p);
    if(counts.filter(Boolean).length<2)
      throw Error('Pocket weave needs two visible regions. Increase the contrast or enlarge the motif, then try again.');
    if(choices==null)choices=groups(p,counts);
    if(!Array.isArray(choices)||choices.some(i=>!Number.isInteger(i)||i<0||i>=counts.length))
      throw Error('Select existing artwork colors for the front layer.');
    const layer=Uint8Array.from(counts,(_,i)=>+choices.includes(i));
    const pocketRegions=counts.map((_,i)=>i).filter(i=>layer[i]);
    if(!counts.some((v,i)=>v&&layer[i])||!counts.some((v,i)=>v&&!layer[i]))
      throw Error('Choose at least one visible region for each layer.');
    if(w!==p.nx||h!==p.ny)
      changes.push('Adjusted the layer grid from '+p.nx+' × '+p.ny+' to '+w+' × '+h+' pairs so the repeat joins evenly and fits AdaCAD.');
    if(Object.keys(p.overrides).length)
      changes.push('The two layers use new crossings. Your hand edits remain in the single-layer design.');
    if(counts.filter(Boolean).length>2)
      changes.push('Grouped the artwork into two yarn systems. Each region chooses which layer faces up.');
    p.overrides={};
    p.nx=2*w; p.ny=2*h;
    const up=new Uint8Array(p.nx*p.ny), face=new Uint8Array(w*h);
    let lifted=0;
    for(let y=0;y<h;y++){
      const pick=h-1-y;
      for(let x=0;x<w;x++){
        const i=y*w+x, j=2*y*p.nx+2*x;
        const aTop=face[i]=layer[zone[i]];
        const plain=1-((x+pick)&1);
        up[j]=aTop;             // A warp, B pick
        up[j+1]=plain;          // B warp, B pick
        up[j+p.nx]=plain;       // A warp, A pick
        up[j+p.nx+1]=1-aTop;   // B warp, A pick
        lifted+=1+2*plain;
      }
    }
    const m={nx:p.nx,ny:p.ny,up,face,faceW:w,faceH:h,zone,counts,lifted,
      bytes:E.bmp(up,p.nx,p.ny,p.mmW,p.mmH),...E.floats(up,p.nx,p.ny)};
    return {m,pocketRegions};
  }
  function from(source,pocket=false,faceIndices) {
    P.validate(source);
    const p={...source,pocket:!!pocket},changes=[],warnings=[];
    const {m,pocketRegions}=pocket?doubleCloth(p,faceIndices,changes):
      {m:P.compile(p),pocketRegions:[]};
    // Read back the delivered polarity and row order, independently of
    // float checks. Even a non-weavable draft can be reviewed by a mill.
    const read=E.readBmp(m.bytes);
    if(read.nx!==m.nx||read.ny!==m.ny||read.up.some((v,i)=>v!==m.up[i]))
      throw Error('The saved chart does not match the design. Please rebuild the grid.');
    if(!Number.isFinite(m.worst.len))
      warnings.push('At least one thread never binds. Correct the draft before sampling.');
    else if(m.worst.len>p.maxFloat)
      warnings.push('The longest run is '+m.worst.len+' crossings, above the limit of '+p.maxFloat+'.');
    if(!pocket&&p.bindings.some((b,i)=>m.counts[i]&&(p.nx%b.size||p.ny%b.size)))
      warnings.push('A weave restarts out of phase at the repeat edge. Check the join.');
    const lost=m.counts.map((v,i)=>!v&&p.art.a.includes(i)?i+1:null).filter(Boolean);
    if(lost.length)warnings.push('Region '+lost.join(', ')+' disappeared on this grid. Enlarge fine details or increase the grid size.');
    if(p.warp.toLowerCase()===p.weft.toLowerCase())warnings.push('Both yarns have the same display color. Confirm the contrast with the mill.');
    const repeats=p.width*10/p.mmW, n=Math.round(repeats);
    let bodyRepeats=0;
    if(n<1||!Number.isSafeInteger(n)||Math.abs(n-repeats)>1e-8)
      changes.push('The width includes a partial repeat. The mill will position the edges from one repeat.');
    else if(n*p.nx>65535||n*m.up.length>25000000||p.width*10>1000000)
      changes.push('The full width exceeds the bitmap limit. The mill can tile the supplied repeat across the width.');
    else bodyRepeats=n;
    const hasCAD=cad.supported(m);
    if(!hasCAD)changes.push('This grid exceeds AdaCAD’s 6,250,000 crossings. The full lift bitmap is included.');
    return {p,m,source,pocketRegions,changes,warnings,bodyRepeats,cad:hasCAD,
      tag:slug(p.name)+(pocket?'-Pocket':'-Single')};
  }
  function design(raw,pocket=false,faceIndices) {
    const source=P.newProject(E.tiff(raw),'Ice Plum');
    if(source.art.w!==2800||source.art.h!==2800||source.art.palette.length!==3)
      throw Error('The Ice Plum master is missing. Reopen the example.');
    return {...from(source,pocket,faceIndices),raw};
  }
  function width(d) {
    const {p,m,bodyRepeats:n}=d;
    if(!n)return null;
    if(n===1)return m.bytes;
    const w=n*p.nx,a=new Uint8Array(w*p.ny);
    for(let y=0;y<p.ny;y++){
      const row=m.up.subarray(y*p.nx,(y+1)*p.nx);
      for(let i=0;i<n;i++)a.set(row,w*y+i*p.nx);
    }
    return E.bmp(a,w,p.ny,p.mmW*n,p.mmH);
  }
  const run=v=>Number.isFinite(v)?v:'unbound';
  function info(d) {
    const {p,m,pocketRegions,bodyRepeats:n}=d;
    const yarns=[{system:'A',color:p.warp,description:p.warpSpec},{system:'B',color:p.weft,description:p.weftSpec}];
    const direction=p.pocket?'A on odd threads and B on even threads':null;
    return {
      name:p.name,product:p.product,notes:p.notes,
      purpose:'Sampling feasibility and quotation only. No production controls.',
      structure:p.pocket?'Double cloth with layer exchange, experimental':'Single cloth Jacquard',
      finishedTarget:{widthCm:p.width,lengthCm:p.length,gsm:p.gsm,fiber:p.fiber},
      repeatMm:[p.mmW,p.mmH],ends:p.nx,picks:p.ny,bodyEnds:n?n*p.nx:null,bodyRepeats:n||null,
      finishedEndsPerCm:p.nx*10/p.mmW,finishedPicksPerCm:p.ny*10/p.mmH,
      location:'Front. First end at left. First pick at bottom. Black raises warp.',
      yarns,warp:direction||p.warpSpec,weft:direction||p.weftSpec,
      liftCount:m.lifted,cyclicMaxima:m.runs.map(row=>row.map(run)),longestRun:run(m.worst.len),reviewLimit:p.maxFloat,
      runs:'[[horizontal white, horizontal black], [vertical white, vertical black]] in the composite lift chart',
      artwork:{file:'repeat.tif',width:p.art.w,height:p.art.h,palette:p.art.palette},
      files:{draft:'lift.bmp',cad:d.cad?'draft.ada':null,body:n?'body.bmp':null,map:p.pocket?'exchange.tif':'zones.tif'},
      regionIndexBase:0,regions:p.pocket?p.art.palette.map((_,i)=>pocketRegions.includes(i)?'A facing':'B facing'):p.bindings,
      map:p.pocket?{w:m.faceW,h:m.faceH,indices:['A facing','B facing'],pairing:'Two ends × two picks per cell'}:
        {w:p.nx,h:p.ny,indices:'Matches artwork palette',overrides:p.overrides,manualEdits:'Indexed from top left by row × ends + column. Already in the final lifts.'},
      bindingOrder:p.pocket?'Paired ends and picks AB. On own picks use plain, odd pair up on odd pick pair. On opposite picks lift the facing system.':
        'Lower left first. Read each binding left to right, then upward. The size gives both dimensions.',
      changes:d.changes,warnings:d.warnings,
      edgeAllowance:'Body only. Add selvedges, finishing shrinkage and hem allowance at the mill.'
    };
  }
  function brief(d) {
    const {p,m,bodyRepeats:n}=d,s=info(d);
    const sample=clean(p.product)||'woven fabric';
    const a=clean(p.warpSpec)+' '+p.warp, b=clean(p.weftSpec)+' '+p.weft;
    const width=number(p.width),length=number(p.length),weight=number(p.gsm);
    const size=number(p.mmW)+' × '+number(p.mmH)+' mm';
    const method=p.pocket ?
      'Experimental pocket study. Alternate A and B in both directions. Odd ends and odd picks are A. Each system is plain weave on its own picks. On opposite-system picks raise only the facing system. In exchange.tif black = A facing, white = B facing. Each cell covers 2 ends × 2 picks. See specs.json for the source region assignments. Please review open areas, joins, ties and yarn counts.\n双层换层试样。经纬均按 A、B 交替排列，奇数经纬为 A。两层均用平纹。换层图黑色为 A 层在上，白色为 B 层在上，每格两经两纬。请核对袋区大小、接结、换层和纱支。' :
      'Single-layer Jacquard. A is warp and B is weft. Each index in zones.tif selects a binding in specs.json. All bindings start at the lower left. Hand edits are included in the final draft.\n单层提花。A 为经纱，B 为纬纱。分区图的索引对应 specs.json 中的基础组织，均以左下角为起点。最终纹版草图已包含手工改点。';
    const body=n?'body.bmp   '+s.bodyEnds+' ends × '+p.ny+' picks. '+n+' repeat(s) across the body width, without edges. Use either BMP on its own.\n成品净幅参考图含 '+n+' 个横向花回，不含布边。两份位图择一使用。':
      'Only a single repeat is supplied. Please plan placement and edges at the requested width.\n仅附一个完整花回，请按目标门幅排花并处理布边。';
    const wrap=/wrap|babywearing|sling|背巾|婴儿/.test(sample.toLowerCase());
    return [
      'OPTIMAL    /    '+(clean(p.name)||'Untitled')+'    /    '+(p.pocket?'DOUBLE CLOTH':'SINGLE CLOTH'),
      'SAMPLE INQUIRY ONLY    ·    仅供打样询价',
      'Please quote one woven prototype, with no bulk commitment. A strike-off showing one full repeat is an alternative. Please wait for written approval.\n请报一件机织设计样的费用，暂不承诺大货。如不便，请另报一个完整花回的试织价。书面确认前请勿开机。',
      '01    FINISHED TARGETS    /    成品参考',
      'Product 产品    '+sample+'\nFiber 材质    '+(clean(p.fiber)||'Please advise 请建议')+'\nWidth × length 净宽 × 长    '+width+' × '+length+' cm\nWeight 目标克重    '+weight+' g/m²\nYarn A 纱线 A    '+a+'\nYarn B 纱线 B    '+b,
      'Confirm feasibility, dimensional change and measurement method. Colors are visual targets. Please propose stock yarns and shade references.\n请确认可行性、缩率及量法，并提供在机纱线、色卡及工艺建议。',
      clean(p.notes)?'Design notes 设计备注\n'+clean(p.notes):'',
      '02    STRUCTURE    /    组织',
      method,
      '03    OPEN THE DRAFT    /    读图',
      'Start with front.png and reverse.png for a visual guide. Check colors and handle on a physical sample. repeat.tif is the indexed artwork for one '+size+' repeat.\n正反面效果图仅供参考。原稿 repeat.tif 为 '+size+' 的单花回分色图。',
      'lift.bmp   '+p.nx+' ends × '+p.ny+' picks. One repeat.\n单花回共 '+p.nx+' 经 × '+p.ny+' 纬。\n'+body,
      'In the ArahWeave weave editor use File → Load weave. Preserve pixel dimensions. Black = warp up. One pixel per crossing. End 1 at left, pick 1 at bottom. Verify orientation and polarity before mapping.\n纹版草图请勿缩放。每像素一个交织点。黑为经浮点。左起第一根经纱，下起第一纬。请核对正反、方向及起点。',
      d.cad?'draft.ada is an editable AdaCAD copy of lift.bmp.\ndraft.ada 为可在 AdaCAD 中编辑的单花回组织图。':'',
      'Finished density targets 成品参考密度    '+s.finishedEndsPerCm.toFixed(2)+' ends/cm × '+s.finishedPicksPerCm.toFixed(2)+' picks/cm.\nWarp-up pixels per repeat 经浮点数    '+m.lifted+' / '+m.up.length+'. Longest like-bit run across joins 最长连续同色格数    '+s.longestRun+'. This is a digital check only.\n已进行数字检查，仍需实物测试。',
      d.warnings.length?'Review before sampling 打样前请核对\n'+d.warnings.join('\n'):'',
      d.changes.length?'Preparation notes 制图说明\n'+d.changes.join('\n'):'',
      '04    MILL REVIEW    /    织厂复核',
      'Continue the repeat along the warp to reach the target length. Please allow for edges, hems and shrinkage. If a different grid is needed, please redraft from repeat.tif. Confirm yarn counts, loom width, ends and picks per repeat, hook mapping, controls, weft selection and controller format. Please return your proof and quote before weaving.\n沿经向连续循环，请另计布边、卷边、尾端及缩率。需要调整时请从原稿重新制版。请确认纱支、门幅、每花经纬数、穿综通丝、辅助针、选纬及机型格式。请先回传意匠图及报价。',
      'Design draft only. Please advise on finished-product testing.\n仅供设计评审，非上机纹版。请说明成品检测方案。',
      wrap?'Please verify the finished product is safe before carrying a baby.\n使用前请先确认成品符合婴儿背巾的安全要求。':''
    ].filter(Boolean).join('\n\n')+'\n';
  }

  // Lossless PackBits keeps the indexed artwork small enough for sharing
  // when it has large solid areas. Never grow a file or cross scanlines.
  function indexed(art,palette,p) {
    const raw=E.indexed(art,palette,p.mmW,p.mmH), {a,w,h}=art;
    if(a.length<4096)return raw;
    const start=raw.length-a.length;
    const output=new Uint8Array(raw.length);
    output.set(raw.subarray(0,start));
    let pos=start;
    for(let y=0;y<h;y++){
      const end=(y+1)*w;
      for(let i=end-w;i<end;){
        const begin=i;
        while(i<end&&i-begin<128&&!(i+2<end&&a[i]===a[i+1]&&a[i]===a[i+2]))i++;
        if(i>begin){
          if(pos+1+i-begin>=output.length)return raw;
          output[pos++]=i-begin-1;
          output.set(a.subarray(begin,i),pos);
          pos+=i-begin;
        }else{
          const v=a[i++];
          while(i<end&&i-begin<128&&a[i]===v)i++;
          if(pos+2>=output.length)return raw;
          output[pos++]=257-(i-begin);
          output[pos++]=v;
        }
      }
    }
    // Engine.indexed emits one little-endian strip, with no trailing metadata.
    const view=new DataView(output.buffer);
    if(view.getUint16(0,true)!==0x4949||view.getUint32(4,true)!==8)return raw;
    let mask=0;
    for(let j=0;j<view.getUint16(8,true);j++){
      const at=10+j*12, tag=view.getUint16(at,true);
      if(tag===259){view.setUint16(at+8,32773,true);mask|=1}
      if(tag===273&&view.getUint32(at+8,true)===start&&view.getUint32(at+4,true)===1)mask|=2;
      if(tag===279&&view.getUint32(at+4,true)===1){view.setUint32(at+8,pos-start,true);mask|=4}
    }
    return mask===7?output.slice(0,pos):raw;
  }
  function make(d,front,reverse) {
    const {p,m}=d;
    const map=p.pocket ?
      ['exchange.tif',indexed({a:Uint8Array.from(m.face,x=>1-x),w:m.faceW,h:m.faceH},['#000000','#ffffff'],p)] :
      ['zones.tif',indexed({a:m.zone,w:p.nx,h:p.ny},p.art.palette,p)];
    const files=[['START-HERE.txt',brief(d)],['front.png',front],['reverse.png',reverse],
      ['repeat.tif',d.raw||indexed(p.art,p.art.palette,p)],['lift.bmp',m.bytes],map,
      ['specs.json',JSON.stringify(info(d),null,2)]];
    if(d.bodyRepeats)files.push(['body.bmp',width(d)]);
    if(d.cad)files.push(['draft.ada',cad.make(p,m)]);
    return zip(files);
  }
  const api={design,from,regions,width,make,info,brief};
  if(node)module.exports=api;
  else window.Sample=api;
})();
