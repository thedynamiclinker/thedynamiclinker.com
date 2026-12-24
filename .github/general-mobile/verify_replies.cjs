'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const apps={mobile:'YHWH Mobile',weather:'YHWH Weather',cloud:'YHWH Cloud',health:'YHWH Health',board:'We Board',ancestral:'Ancestral',optimal:'Optimal',nostalgia:'Nostalgia'};
if(process.env.APP_ID){
  if(!Object.hasOwn(apps,process.env.APP_ID))throw Error('Unknown app selection');
  for(const key of Object.keys(apps))if(key!==process.env.APP_ID)delete apps[key];
}
const dir=process.argv[2] || path.join(__dirname,'reply-patched');
const classic=process.argv.includes('--baseline');
const sparse=process.argv.includes('--sparse');
const result=[];
class Element {
  constructor(dom,tag) {
    this.dom=dom; this.tag=tag; this.children=[]; this.dataset={}; this.value=''; this.textContent='';
    this.classList={add(){},toggle(){},remove(){}}; this.style={setProperty(){},getPropertyValue(){return ''}};
  }
  set id(v) {this.dom.set(v,this);this._id=v}
  get id(){return this._id||''}
  set innerHTML(v) {
    for(const match of v.matchAll(/<(\w+)\b([^>]*?)\bid="([^"]+)"([^>]*)>/g)){
      const e=new Element(this.dom,match[1]); e.id=match[3]; e.hidden=/\bhidden\b/.test(match[2]+match[4]);
    }
  }
  querySelector(selector){if(selector.startsWith('#'))return this.dom.get(selector.slice(1))||null;return null}
  querySelectorAll(){return []}
  append(...nodes){for(const n of nodes){this.children.push(n);if(n && typeof n==='object')n.parentNode=this}}
  appendChild(n){this.append(n);return n}
  insertAdjacentElement(after,n){this.append(n)}
  after(n){this.parentNode?.append(n)}
  prepend(...nodes){this.children.unshift(...nodes)}
  replaceChildren(...nodes){this.children=nodes;if(this.tag==='select')this.value=nodes[0]?.value||''}
  setAttribute(name,val){this[name]=val}
  removeAttribute(name){delete this[name]}
  remove(){}
  get length(){return this.children.length}
  get selectedOptions(){return this.children.filter(o=>o.value===this.value)}
  set hidden(v){this._hidden=v}
  get hidden(){return !!this._hidden}
  click(){if(!this.disabled)this.onclick?.({preventDefault(){}})}
  showModal(){this.open=true} close(){this.open=false} scrollIntoView(){} focus(){} addEventListener(){}
}
function start(which,source,persisted=new Map()) {
  const dom=new Map(), listeners=new Map(), requests=[];
  const body=new Element(dom,'body');
  const element=id=>dom.get(id)||null;
  const home=new Element(dom,'section');home.dataset.workshop='home';body.append(home);
  const document={body,documentElement:new Element(dom,'html'),getElementById:element,querySelector:()=>null,querySelectorAll:selector=>selector==='[data-workshop]'?[home]:[],createElement:tag=>new Element(dom,tag)};
  new Element(dom,'main').id='main';
  const store={getItem:k=>persisted.get(k)??null,setItem:(k,v)=>persisted.set(k,v),removeItem:k=>persisted.delete(k)};
  const localControls={instructions:'',preview(){},apply:()=>new Set(),reset(){},render(){},setConnection(){},clear(){},validate(){}};
  const context={document,TextEncoder,Uint32Array,crypto:webcrypto,console,localStorage:store,structuredClone,
    setTimeout:()=>0,clearTimeout(){},FamilyControls:localControls,LoomControls:localControls,LoomChanges:localControls,
    Option:class extends Element {constructor(label,value){super(dom,'option');this.textContent=label;this.value=value}},
    addEventListener:(key,fn)=>{if(!listeners.has(key))listeners.set(key,[]);listeners.get(key).push(fn)},
    Plan:{command:(op,raw)=>requests.push({op,payload:JSON.parse(raw)})}
  };
  context.window=context;
  vm.runInNewContext(source,context,{filename:which+'.js'});
  const cfg={name:apps[which],places:{home:'Home'},check:{},read:()=>({}),options:{},actions:{done:{label:'Done',run(){}}},
    propose:()=>({review:true,changed:true}),examples:[],edits:{preview:()=>({summary:['Add Susie'],label:'Add person',save(){throw Error('Record unexpectedly saved')}}),instructions:'',localAdd:()=>null,canUndo:()=>false,example:{tool:{title:'Add person'},ask:'Add person'}}};
  context.Workshop.setup(cfg);
  const emit=d=>(listeners.get('plan-result')||[]).forEach(fn=>fn({detail:d}));
  const base={selected:0,accounts:[{email:'release-test@example.invalid',connected:true,signedIn:true}],textModels:[{slug:'fixture-model',display:'Fixture model'}]};
  function open(id){context.Workshop.open(id);assert.equal(requests.at(-1).op,'status');emit({...base,type:'status'})}
  function submit(mode='apply-chat',prompt='Build a local packing list'){
    const field=element('ws-ask');field.value=prompt;field.oninput();
    const button=element('ws-'+mode);assert.equal(button.hidden,false);
    button.click();
    const entry=requests.at(-1);
    assert.equal(entry.op,'extend',element('ws-message').textContent);
    assert.equal(entry.payload.model,'fixture-model');
    assert.ok(entry.payload.instructions.length>50);
    assert.equal(JSON.parse(entry.payload.input).request,field.value);
  }
  const savedKey='workshop.v1.'+cfg.name;
  function clickIncrease(){
    function find(e){if(e['aria-label']==='Increase Count')return e;for(const child of e.children||[]){const found=find(child);if(found)return found}}
    const found=find(home);assert.ok(found,'Expected installed Increase Count button');found.click();
  }
  return {open,submit,clickIncrease,persisted,read:()=>JSON.parse(store.getItem(savedKey)||'{"items":[]}').items,
    reply:(body,override={})=>emit({...base,type:'extend',result:body,...override}),
    get:element,requests,context};
}
const tool={title:'Packing List',place:'home',blocks:[{type:'list',key:'packing',label:'Pack items'}]};
const json=JSON.stringify(tool);
const fence=json=>'\x60\x60\x60json\n'+json+'\n\x60\x60\x60';
const samples=[
 {name:'raw',str:json,saves:true},
 {name:'fence',str:fence(json),saves:true},
 {name:'proseFence',str:'Here is the change.\n\n'+fence(json)+'\n\nUse it from Home.',saves:!classic},
 {name:'truncated',str:json.slice(0,-2)},
 {name:'multiple',str:'First:\n'+fence(json)+'\nSecond:\n'+fence(json)},
 {name:'wrongType',str:'null'},
 {name:'preview',str:json,mode:'send'},
 {name:'wrongAccountIndex',str:json,override:{selected:1,accounts:[{}, {email:'other@example.invalid',connected:true}]},discard:true},
 {name:'changedAccountInSameSlot',str:json,override:{accounts:[{email:'other@example.invalid',connected:true}]},saves:classic,discard:true},
 {name:'disconnected',str:json,override:{accounts:[{email:'release-test@example.invalid',connected:false}]},saves:classic,discard:true},
 {name:'limit',str:json,override:{reason:'subscription_sharing_usage_limit_exceeded'}},
 {name:'rejectedConcurrentStatus',str:json,reentrant:true,saves:!classic}
];
module.exports={start,apps};
if(require.main===module){
for(const [app] of Object.entries(apps)){
 const source=fs.readFileSync(path.join(dir,app+'.js'),'utf8');
 for(const s of samples){
  const test=start(app,source);
  try{
   test.open();test.submit(s.mode);
   if(s.reentrant)test.get('ws-reload').onclick();
   test.reply(s.str,s.override);
   assert.equal(test.read().length,s.saves?1:0,test.get('ws-message').textContent);
   if(s.saves){
    assert.deepEqual(test.read()[0].tool,tool);
    const reopened=start(app,source,test.persisted);reopened.open();
    assert.equal(reopened.get('ws-count').textContent,'1');
   }
   if(s.mode==='send')assert.equal(test.get('ws-proposal').hidden,false);
   if(s.name==='limit'){
     assert.equal(test.get('ws-credits').open,true);
     assert.equal(test.get('ws-retry').hidden,false);
     assert.match(test.get('ws-status').textContent,/plan or app limit/i);
   }
   if(s.discard&&!classic)assert.equal(test.get('ws-proposal').hidden,true);
   assert.equal(test.requests.filter(x=>x.op==='extend').length,1);
   result.push({app,scenario:s.name,pass:true});
  }catch(error){console.error(app,s.name,error.stack);process.exit(1)}
 }
}
if(sparse){
 const check=require('./sparse_reply_cases.cjs');
 for(const app of Object.keys(apps)){const source=fs.readFileSync(path.join(dir,app+'.js'),'utf8');const state=new Map();check(()=>start(app,source,state),app);}
 console.log('Sparse revision, retained state, invalid-revision rollback, native-action review and reopen passed across 8.');
}
console.log(JSON.stringify({apps:Object.keys(apps),scenarios:samples.map(s=>s.name),passed:result.length}));
}
