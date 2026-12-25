// Only numbers and named, bounded operations cross the extension boundary.
// Neither the project, artwork, manual edits, nor file and sharing APIs do.
'use strict';
const LoomAgent=(()=>{
  const panels={Design:'home',Draw:'draw',Weave:'weave',Inspect:'inspect',Export:'export'};
  const places={home:'Design',draw:'Draw',weave:'Weave',inspect:'Inspect',export:'Export'};
  const metrics={
    width:'Finished width in cm',length:'Finished length in cm',gsm:'Fabric weight in g/m²',
    mmW:'Repeat width in mm',mmH:'Repeat length in mm',nx:'Warp ends per repeat',ny:'Weft picks per repeat',
    regions:'Artwork color regions',pixelsWide:'Artwork width in px',pixelsHigh:'Artwork height in px',
    longest:'Longest float, or 0 if unbound',unbound:'1 if an unbound thread exists, 0 otherwise',
    maxFloat:'Float warning limit',lifted:'Warp lifts per repeat',manualEdits:'Hand-edited crossings'
  };


  function install({current,edit,act,changeTab,message,review}){
    function read(){
      const {p,plan}=current();
      if(!p)return {};
      const {width,length,gsm,mmW,mmH,nx,ny,maxFloat,art}=p;
      const unbound=Number(!Number.isFinite(plan.worst.len));
      return {width,length,gsm,mmW,mmH,nx,ny,maxFloat,regions:art.palette.length,pixelsWide:art.w,pixelsHigh:art.h,
        lifted:plan.lifted,manualEdits:Object.keys(p.overrides).length,unbound,longest:unbound?0:plan.worst.len};
    }
    const go=(label,key)=>({label,run:()=>act(key)});
    const actions={
      tab:{label:'Open editor tab',args:{tab:Object.keys(panels)},run:({tab})=>{
        if(Object.keys(panels).includes(tab))changeTab(tab);
      }},
      view:{label:'Inspect repeat or cloth',args:{mode:['repeat','front','back','lift']},run:({mode})=>{
        if(mode==='repeat')changeTab('Design','art');
        else if(mode==='lift')changeTab('Inspect','lift',false);
        else if(mode==='front'||mode==='back')changeTab('Inspect','cloth',mode==='back');
      }},
      details:go('Edit dimensions and weight','details'),density:go('Edit repeat and density','spec'),
      layout:go('Open layout editor','layout'),palette:go('Choose yarns','yarn'),
      longestFloat:{label:'Jump to longest float',run:()=>{changeTab('Inspect');act('jump')}},
      factories:go('Browse mill contacts','factories'),
      tutorial:go('Start Hello World','hello'),
      yarns:{label:'Apply warp and weft display colors',args:{warp:'color',weft:'color'},run:({warp,weft})=>{
        if(![warp,weft].every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)))return;
        edit({warp,weft,warpSpec:warp,weftSpec:weft},'cloth');
      }},
      swapYarns:{label:'Swap warp and weft colors and descriptions',run:()=>{
        const {warp,weft,warpSpec,weftSpec}=current().p;
        edit({warp:weft,weft:warp,warpSpec:weftSpec,weftSpec:warpSpec},'cloth');
      }},
      dimensions:{label:'Set width and length in cm and weight in g/m²',
        args:{width:{min:1,max:1000},length:{min:1,max:100000},gsm:{min:1,max:5000}},
        run:({width,length,gsm})=>edit({width,length,gsm})},
      binding:{label:'Assign a weave to one numbered region',args:{
        region:{min:1,max:8},weave:Engine.presets.map(p=>p.name)
      },run:({region,weave})=>{
        const bindings=current().p.bindings.slice(),preset=Engine.presets.find(p=>p.name===weave);
        if(!preset||!Number.isInteger(region)||region<1||region>bindings.length)return message('Choose an existing region from 1 to '+bindings.length+'.');
        bindings[region-1]={...preset};edit({bindings},'cloth');
      }}
    };


    function commit({source,p,sample,changed,review:show}){
      if(current().p!==source)throw Error('Your project changed. Preview the proposal again.');
      if(changed){
        edit(p,'cloth');
        const actual=current();
        const matches=Object.keys(p).every(k=>p[k]===actual.p[k])&&actual.plan.nx===p.nx&&actual.plan.ny===p.ny&&
          (sample.p.pocket||actual.plan.up.every((bit,i)=>bit===sample.m.up[i]));
        if(!matches)throw Error('Editor and preview differ. Use the top Undo arrow before continuing.');
        message('Project changes verified. Undo restores the previous version.');
      }
      if(show)review(sample);
    }
    let ready=false;
    return {mount(panel,tab){
      if(!ready){
        Workshop.setup({name:'Optimal',places,metrics,read,actions,
          propose:t=>LoomChanges.plan(current().p,t),commit,notify:message});
        LoomControls.setup();
        const launcher=document.getElementById('loom-agent');
        launcher.onclick=()=>Workshop.open();launcher.disabled=false;ready=true;
      }
      const slot=document.createElement('div');
      slot.dataset.workshop=panels[tab];
      if(tab==='Design')panel.querySelector('.hello').after(slot);
      else panel.prepend(slot);
      Workshop.refresh();
    }};
  }
  return {install};
})();
