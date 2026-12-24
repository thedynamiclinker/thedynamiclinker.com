const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const bundle=process.argv[2], suiteRoot=path.resolve(__dirname,'..');
const apps={mobile:['target ID map','extra8','showClock'],cloud:['Target ID map','Box','editorSize'],health:['historyFirst','steps','controls'],board:['options.rows','options.ui','custom keys'],weather:['options.order','city','current'],ancestral:['addPerson','updateAppearance','ageDelta','navHome','records'],optimal:['yarns','region','transform','pattern','draft'],nostalgia:['anotherLabel','maxStars','memoryOrder']};
if(process.env.APP_ID){
  if(!Object.hasOwn(apps,process.env.APP_ID))throw Error('Unknown app selection');
  for(const key of Object.keys(apps))if(key!==process.env.APP_ID)delete apps[key];
}
function asset(app,key){
  if(key==='workshop.js' && process.env.CONTRACT_EDITOR_DIR)return fs.readFileSync(path.join(process.env.CONTRACT_EDITOR_DIR,app+'.js'),'utf8');
  if(bundle)return fs.readFileSync(path.join(bundle,app,key),'utf8');
  if(key==='workshop.js')return fs.readFileSync(path.join(suiteRoot,'general-engine/out',app,key),'utf8');
  const dirs={ancestral:'ancestral/app/src/main/assets',optimal:'optimal/assets'};
  if(['avatar.js','engine.js'].includes(key))return fs.readFileSync(path.join(suiteRoot,'general-release/sources',dirs[app],key),'utf8');
  const compiled=app==='nostalgia'?'res/raw/agent_native_agent_js.txt':(['ancestral','optimal'].includes(app)?'assets/':'assets/agent/')+key;
  return fs.readFileSync(path.join(suiteRoot,'open-ui/output',app,compiled),'utf8');
}
for(const [app,required] of Object.entries(apps)){
  const ctx={window:null,console,addEventListener(){},setInterval(){},stages:[],todayIso:()=> '2027-01-01',SettingsHost:{name:()=>app,read:()=>'{}'}};
  ctx.window=ctx;vm.createContext(ctx);
  const exec=(s,key)=>vm.runInContext(s,ctx,{filename:key,timeout:2500});
  const read=key=>exec(asset(app,key),key);
  const original=asset(app,'workshop.js');
  const hook='return {setup,open,back,refresh};';
  assert.equal(original.split(hook).length,2);
  exec(original.replace(hook,'return {setup:config=>{cfg={options:{},actions:{},metrics:{},...config};window.promptInstructions=instructions();throw new Error("test planner captured")}};'),'workshop.js');
  try {
    if(app==='ancestral'){
      for(const key of ['avatar.js','family-changes.js','family-controls.js','family-agent.js'])read(key);
      exec('createFamilyAgent().setup()','family setup');
    }else if(app==='optimal'){
      for(const key of ['engine.js','loom-controls.js','loom-changes.js','loom-agent.js'])read(key);
      exec("LoomAgent.install({}).mount({},'Design')",'loom setup');
    }else read('native-agent.js');
    throw Error('Editor did not configure its planner');
  }catch(e){if(e.message!=='test planner captured')throw e;}
  const prompt=ctx.promptInstructions;
  for(const x of required)assert.ok(prompt.toLowerCase().includes(x.toLowerCase()),app+' missing '+x);
  for(const x of ['Try offline','/mnt/sinai','Talk to YHWH','Scorekeeper','template buttons','Example: {'])assert.ok(!prompt.includes(x),app+' preset '+x);
  assert.ok(prompt.length<32000,app+' planner prompt is '+prompt.length+' characters');
  console.log(app+': packaged adapter contracts verified ('+prompt.length+' characters)');
}
