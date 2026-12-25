// Draft the message from the exported sample, including any changes to its grid.
;(function () {
  'use strict';
  function clean(value, limit=120) {
    const t=String(value||'').replace(/[\s\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g,' ').trim();
    if(t.length<=limit)return t;
    return t.slice(0,limit-1).replace(/[\ud800-\udbff]$/,'').trimEnd()+'…';
  }
  const density=n=>n<.01?Number(n.toPrecision(3)):n.toFixed(2);
  function review(d,zh) {
    // All originals and full details remain in START-HERE.txt and specs.json.
    const messages=[];
    for(const warning of d.warnings){
      const n=warning.match(/\d+/g)||[];
      let detail=clean(warning,160);
      if(zh){
        if(/never binds/.test(warning))detail='有纱线全程未交织，请先修正组织。';
        else if(/longest run/.test(warning))detail='最长连续同色格数为 '+n[0]+'，超过目标上限 '+n[1]+'。';
        else if(/out of phase/.test(warning))detail='花回边缘的组织可能错位，请核对接花。';
        else if(/disappeared/.test(warning))detail='第 '+n.join('、')+' 区在当前网格中丢失，请核对细节。';
        else if(/same display color/.test(warning))detail='两种纱线的参考色相同，请核对色差。';
      }
      messages.push(detail);
    }
    if(messages.length)messages.unshift(zh?'试织前请先核对以下问题。':'Please resolve these issues before sampling.');
    if(d.changes.length){
      if(!d.bodyRepeats)messages.push(zh?'请按目标门幅排花并处理布边。':'Please plan repeat placement and edges across the width.');
      if(d.pocketRegions.length&&d.source&&(d.source.nx*2!==d.p.nx||d.source.ny*2!==d.p.ny))
        messages.push(zh?'换层网格已调至 '+d.m.faceW+' × '+d.m.faceH+' 格。':'We adjusted the layer map to '+d.m.faceW+' × '+d.m.faceH+' pairs.');
      if(d.changes.some(t=>/Grouped the artwork/.test(t)))
        messages.push(zh?'原图分区已归为两组，请按 exchange.tif 核对各区的表层。':'We grouped the artwork into two yarn systems. Please check the facing layers in exchange.tif.');
      if(d.changes.some(t=>/hand edits/.test(t)))
        messages.push(zh?'双层组织已重新生成，手工改点仅保留在单层版本中。':'The pocket draft uses new crossings. Our manual edits apply only to the single layer version.');
      if(!d.cad)messages.push(zh?'网格超出 AdaCAD 的容量，完整组织图见 lift.bmp。':'The grid exceeds the AdaCAD limit. The complete draft is in lift.bmp.');
    }
    return messages.join(zh?'':' ');
  }
  function make(d,zh=false) {
    const {p}=d;
    const name=clean(p.name)|| (zh?'未命名花型':'Untitled design');
    let product=clean(p.product)|| (zh?'机织面料':'woven fabric');
    const wrap=/^baby(?:wearing)? wrap$/i.test(product);
    if(wrap)product=zh?'婴儿背巾':'baby wrap';
    const type=p.pocket?(zh?'双层换层提花（袋组织）':'two-layer pocket weave'):(zh?'单层提花':'single-layer Jacquard');
    let fibre=clean(p.fiber);
    if(zh&&/^100% cotton$/i.test(fibre))fibre='纯棉';
    const yarn=(spec,color)=>{
      let label=clean(spec);
      if(zh&&/^navy$/i.test(label))label='藏蓝';
      if(zh&&/^pale gold$/i.test(label))label='浅金';
      return label&&label.toLowerCase()!==color.toLowerCase()?label+' ('+color+')':color;
    };
    const a=yarn(p.warpSpec,p.warp),b=yarn(p.weftSpec,p.weft);
    const size=p.width+' × '+p.length+' cm',repeat=p.mmW+' × '+p.mmH+' mm';
    const ends=density(p.nx*10/p.mmW),picks=density(p.ny*10/p.mmH);
    const notes=clean(p.notes,480);
    const details=review(d,zh);
    const title=clean(name,85)+' · '+clean(product,72)+' · '+type;
    if(zh)return {subject:title+'打样询价',message:[
      '您好！',
      '想请贵厂按附件花型「'+name+'」付费试织'+(wrap?'一条':'一件')+product+'样品。烦请提供打样报价，暂不承诺大货订单。如只做面料，请报含一个完整花回的最小试样价。',
      [
        '目标为'+type+'，成品宽 × 长约 '+size+'，克重 '+p.gsm+' g/m²'+(fibre?'，材质为'+fibre:'，请推荐材质')+'。',
        (p.pocket?'经纬均按 A、B 交替排列，奇数为 A，偶数为 B。A 为 '+a+'，B 为 '+b:'经纱为 '+a+'，纬纱为 '+b)+'。色号仅供参考，可优先选用现有纱线。',
        '每花 '+repeat+'，共 '+p.nx+' 经 × '+p.ny+' 纬。成品参考经密约 '+ends+' 根/cm，纬密约 '+picks+' 根/cm。',
        notes?'补充要求为「'+notes+'」。':''
      ].filter(Boolean).join('\n'),
      '请先看 START-HERE.txt。贵厂能否导入 lift.bmp'+(d.cad?' 或 draft.ada':'')+'，或按 repeat.tif 重新制版？请告知纱支、密度、组织、布边和上机格式需要如何调整，并在试织前回传意匠图。',
      details,
      '烦请列明制版、打样、后整理及寄往美国得州奥斯汀的费用，并注明交期、起订量和成品检测支持。样品仅供设计评审。现阶段仅询价，请等我们书面确认后再开工。',
      '谢谢！'
    ].filter(Boolean).join('\n\n')};
    return {subject:title+' sample quote',message:[
      'Hello,',
      'Could you quote one paid '+product+' sample using the attached design “'+name+'”, with no bulk commitment? If you supply fabric only, please quote your smallest woven sample showing a complete repeat.',
      [
        'We are aiming for '+type+', about '+size+' finished (width × length) at '+p.gsm+' g/m².'+(fibre?' Our target fibre is '+fibre+'.':' Please recommend a fibre.'),
        (p.pocket?'Odd ends and picks use yarn A, '+a+'. Even ends and picks use yarn B, '+b:'Warp '+a+', weft '+b)+'. Colours are approximate. Stock yarns are welcome.',
        'Each '+repeat+' repeat has '+p.nx+' ends and '+p.ny+' picks, about '+ends+' ends/cm and '+picks+' picks/cm finished.',
        notes?'Design notes from our team — '+notes:''
      ].filter(Boolean).join('\n'),
      'Please start with START-HERE.txt. Can you import lift.bmp'+(d.cad?' or draft.ada':'')+', or adapt repeat.tif to your loom? Please flag changes to yarn, density, binding, edges and loom format. We would like a digital proof before weaving.',
      details,
      'Could you itemize setup, sampling, finishing and shipping to Austin, Texas, USA, along with lead time, production minimums and available finished-product testing?',
      'The prototype is for design review. This is a quote request only. Please wait for written approval before starting work.',
      'Thank you!'
    ].filter(Boolean).join('\n\n')};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={make};
  else window.Letter={make};
})();
