'use strict';
// Map public control names to packaged selectors. Generated text stays text.
const LoomControls=(()=>{
  const targets={agent:'#loom-agent',tutorial:'#panel [data-act="hello"]',front:'#backface',repeat:'[data-mode="art"]',cloth:'[data-mode="cloth"]',lift:'[data-mode="lift"]'};
  for(const tab of ['Design','Draw','Weave','Inspect','Export'])targets[tab]='nav [data-act="'+tab+'"]';
  for(const key of ['details','spec','help','factories','open','layout','new','study','palette','clean','flipart','yarn','jump','goto','auto','manual'])
    targets[key]='#panel [data-act="'+key+'"]';
  for(const tool of ['Pen','Line','Fill','Pick','Move'])targets[tool]='#panel [data-act="tool:'+tool+'"]';
  const specs={title:46,subtitle:64,icon:10,when:['connected','disconnected','always','portrait','landscape'],
    color:'color',subtitleColor:'color',background:'color',borderColor:'color',font:['monospace','serif','sans-serif'],
    bold:[true,false],align:['left','center','right'],size:{min:10,max:28},subtitleSize:{min:9,max:21},
    padding:{min:0,max:14},radius:{min:0,max:32},borderWidth:{min:0,max:5},order:{min:0,max:99}};
  function validate(rules){
    if(!Array.isArray(rules)||rules.length>32)throw Error('Use up to 32 control edits.');
    for(const r of rules){
      if(typeof r?.target!=='string'||!Object.hasOwn(targets,r.target)||!Object.keys(r).some(k=>k!=='target'&&k!=='when'))
        throw Error('Choose an existing control and at least one change.');
      for(const [k,v] of Object.entries(r)){
        if(k==='target')continue;
        const s=Object.hasOwn(specs,k)&&specs[k];
        if(!s || !(typeof s==='number'?typeof v==='string'&&v.length<=s&&(k!=='title'||v.trim())&&!/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(v):
          s==='color'?typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v):Array.isArray(s)?s.includes(v):Number.isInteger(v)&&v>=s.min&&v<=s.max))
          throw Error('Check '+k.slice(0,40)+' on '+r.target+'.');
      }
    }
  }
  function paint(el,r){
    const original=el.textContent.trim()||el.title;
    const main=document.createElement('span'),small=document.createElement('small');
    main.textContent=(r.icon?r.icon+' ':'')+(r.title||original);
    small.textContent=r.subtitle||'';
    main.className='loom-main';small.className='loom-sub';
    el.replaceChildren(main);if(r.subtitle)el.append(small);
    el.classList.add('loom-edited');
    el.setAttribute('aria-label',[main.textContent,r.subtitle].filter(Boolean).join(', '));
    const s=el.style;
    for(const k of ['color','background','borderColor','borderWidth','padding','order'])if(r[k]!=null)
      s[k]=r[k]+(['padding','borderWidth'].includes(k)?'px':'');
    if(r.borderColor||r.borderWidth){s.borderStyle='solid';s.borderWidth=(r.borderWidth??1)+'px'}
    if(r.radius!=null)s.borderRadius=r.radius+'px';
    if(r.font)s.fontFamily=small.style.fontFamily=r.font;
    if(r.bold!=null)s.fontWeight=r.bold?'700':'400';
    if(r.size)s.fontSize=r.size+'px';
    if(r.subtitleColor)small.style.color=r.subtitleColor;
    if(r.subtitleSize)small.style.fontSize=r.subtitleSize+'px';
    if(r.align){s.textAlign=r.align;s.alignItems=({left:'flex-start',right:'flex-end',center:'center'})[r.align]}
  }
  let rules=[],connected=false;
  const restore=[],checks=[];
  function clear(){checks.length=0;while(restore.length)restore.pop()()}
  function render(next=rules){
    clear();rules=next;
    const conditions={always:true,connected,disconnected:!connected,portrait:innerWidth<=innerHeight,landscape:innerWidth>innerHeight};
    const applied=new Map();
    if(connected)applied.set('agent',{target:'agent',title:'Talk to agent',subtitle:'ChatGPT connected'});
    for(const r of rules)if(conditions[r.when||'always'])applied.set(r.target,{...applied.get(r.target),...r});
    for(const [name,rule] of applied)for(const el of document.querySelectorAll(targets[name])){
      const children=[...el.childNodes],attrs=['aria-label','style'].map(k=>[k,el.getAttribute(k)]);
      restore.push(()=>{
        el.replaceChildren(...children);el.classList.remove('loom-edited');
        for(const [k,v] of attrs)if(v===null)el.removeAttribute(k);else el.setAttribute(k,v);
      });
      paint(el,rule);
      const label=el.getAttribute('aria-label'),style=el.style.cssText;
      checks.push(()=>el.isConnected&&el.getAttribute('aria-label')===label&&el.style.cssText===style&&
        (!rule.title||el.querySelector('.loom-main')?.textContent.endsWith(rule.title))&&
        (!rule.subtitle||el.querySelector('.loom-sub')?.textContent===rule.subtitle)&&
        (!rule.size||parseFloat(getComputedStyle(el).fontSize)===rule.size));
    }
  }
  function setup(){
    addEventListener('plan-result',({detail:d})=>{
      if(!Array.isArray(d?.accounts))return;
      const active=d.accounts[d.selected]?.connected===true;
      if(connected!==active){connected=active;render()}
    });
    addEventListener('resize',()=>{if(rules.length)render()});
    try{window.Plan?.command('status','{}')}catch{}
  }
  function preview(root,changes){
    for(const r of changes){
      const el=document.createElement('button'),hint=document.createElement('small');el.type='button';el.tabIndex=-1;
      el.textContent=document.querySelector(targets[r.target])?.textContent||r.target;
      paint(el,r);el.style.removeProperty('order');el.style.pointerEvents='none';
      hint.textContent=r.target+' · '+(r.when||'always')+(r.order!=null?' · position '+r.order:'');
      root.append(hint,el);
    }
  }
  const instructions=[
    'For persistent changes to built-in buttons use a normal snippet with ui:[{target,...changed properties}] alone or with options and blocks. Existing buttons keep their original actions. New shortcuts use a button block. ui targets (case sensitive) '+Object.keys(targets).join(', ')+'. agent is the real header button, tutorial is the Wrap guide, repeat/cloth/lift select views. Use when:"connected" for after sign-in, not a new button block.',
    'Control property choices (numbers without min/max are text length limits, color = #RRGGBB), all optional: '+JSON.stringify(specs)+". Each rule affects a built-in button. order is within its row. ",
    "For one-time edits return a title and a changes array. No place, options, ui or blocks. Make 1–32 operations in one batch. Never invent unstated measurements or replace a direct change with a tool button. All project values are private. Use only requested fields. The operations are:",
    'brief: name, product, width and length (cm), gsm, fiber, appendNote. yarns: warp, weft (#RRGGBB), warpSpec, weftSpec, or swap:true alone. repeat: mmW and mmH (repeat width and length in mm), nx and ny (ends and picks 10..12000, <=12 million crossings) OR endsPerCm, picksPerCm, maxFloat integer. One repeat op.',
    "region: region (1-based index or \"all\"), optional color (#RRGGBB artwork palette), weave (exact preset) OR rows array of 1..16 square binary strings from bottom pick up, 1 lifts warp. Presets "+Engine.presets.map(b=>b.name).join(', ')+'. Region color affects artwork, yarns control cloth. Use one region op per palette entry. Do not assume more than two regions unless stated.',
    "transform: kind flipX, flipY, cw or half. layout: layout tile, mirror, motif or stagger, optional columns and rows 1..32, offsetX and offsetY -100..100 percent. Only motif/stagger allow scale 1..100 percent and background (1-based region). Transform then layout, one each. Reshaping artwork or grid resets manual lifts. lift: end and pick (1-based from lower left), up 1 or 0. structure: kind single or pocket to open the Wrap guide review, pocket optionally front (array of region numbers facing A, otherwise auto). Pocket is a separate two-layer sample from the edited source, not a region weave. "
  ].join('\n');
  return {validate,render,clear,preview,setup,instructions,verified:()=>checks.every(check=>check())};
})();
