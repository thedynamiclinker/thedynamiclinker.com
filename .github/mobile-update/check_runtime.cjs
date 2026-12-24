// Regression checks for the workshop files packaged inside the eight APKs.
// node check_runtime.cjs [--chrome] workshop.js ...
const {readFileSync, mkdtempSync, rmSync, existsSync} = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {spawn} = require('node:child_process');
const {Worker: NodeWorker} = require('node:worker_threads');
const vm = require('node:vm');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// The same assertions run against the local worker harness or real Chrome.
// Only expose a test entry into the packaged private Plugins.bind; all
// validation, source construction, rendering, dispatch and write paths run.
function instrument(src) {
  const marker='return {setup,open,back,refresh};';
  if(src.split(marker).length!==2) throw Error('Workshop entry point changed.');
  return src.replace(marker,`
    window.testBind=(container,plugin,read,write)=>{
      cfg={name:'Test',places:{home:'Home'},actions:{},options:{},read:()=>({})};
      Plugins.validateBlock(plugin);
      return Plugins.bind(container,plugin,false,read,write);
    };
    ${marker}
  `);
}

async function checks() {
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  function check(ok,msg){if(!ok)throw Error(msg);}
  async function until(fn,msg){
    const limit=Date.now()+6000;
    while(Date.now()<limit){if(fn())return;await wait(10);}
    throw Error(typeof msg==='function'?msg():msg);
  }
  function fire(canvas,type,x,y,more={}){
    canvas.dispatchEvent(new PointerEvent(type,{
      pointerId:1,pointerType:'touch',isPrimary:true,button:0,buttons:1,
      clientX:x,clientY:y,bubbles:true,...more
    }));
  }
  const block={
    type:'plugin',key:'main',init:{n:0,hits:[]},
    code:`
      if(event.id==='plus')state.n++;
      if(event.id==='fail')throw Error("Deliberate fixture error");
      if(event.id==='surface')state.hits.push(event.value);
      return [
        {type:'button',label:'Add',id:'plus'},
        {type:'button',label:'Simulate failure',id:'fail'},
        {type:'text',text:String(state.n)},
        {type:'drawing',id:'surface',label:'Test surface',width:120,size:80,height:80,shapes:[]},
        {type:'drawing',label:'Read only',width:120,height:80,shapes:[]}
      ];`
  };
  let state=structuredClone(block.init),container,writes=0;
  function open(){
    container=document.createElement('section');
    document.body.append(container);
    const update=window.testBind(container,block,()=>state,v=>{state=v;writes++;update();});
    update();
  }
  open();
  await until(()=>container.querySelector('button'),'initial worker produced no UI');
  const buttons=container.querySelectorAll('button');
  for(let i=0;i<8;i++)buttons[0].click();
  await until(()=>state.n===8,()=>'Lost rapid taps: '+state.n+' of 8 when checked');
  check(writes===8,'Expected one durable write per event.');
  const after=container.querySelectorAll('button');
  after[1].click();after[0].click();
  await until(()=>state.n===9,'Failed event poisoned the queue');
  let canvas=container.querySelector('canvas');
  function bounds(c){
    Object.defineProperty(c,'getBoundingClientRect',{
      value:()=>({left:10,top:20,width:240,height:160}),configurable:true});
  }
  bounds(canvas);
  fire(canvas,'pointerdown',34,52);
  fire(canvas,'pointermove',130,100);
  fire(canvas,'pointerup',250,180);
  await until(()=>state.hits.length===1,'Stroke did not persist');
  const stroke=state.hits[0];
  check(stroke.x===119&&stroke.y===79,'Should clamp final point to drawing edges');
  check(JSON.stringify(stroke.points)===JSON.stringify([{x:12,y:16},{x:60,y:40},{x:119,y:79}]),'Wrong scaled coordinates or duplicate samples');
  canvas=container.querySelector('canvas');bounds(canvas);
  fire(canvas,'pointerdown',34,52);fire(canvas,'pointercancel',34,52);fire(canvas,'pointerup',34,52);
  fire(canvas,'pointerdown',60,60,{isPrimary:false});fire(canvas,'pointerup',60,60,{isPrimary:false});
  fire(canvas,'pointerdown',60,60,{button:2});fire(canvas,'pointerup',60,60,{button:2});
  const display=container.querySelectorAll('canvas')[1];bounds(display);
  fire(display,'pointerdown',10,20);fire(display,'pointerup',10,20);
  fire(canvas,'pointerdown',10,20);fire(canvas,'pointerup',10,20);
  await until(()=>state.hits.length>=2,'Tap was not delivered');
  await wait(60);
  check(state.hits.length===2&&state.hits[1].points.length===1,'Cancelled/secondary/readonly input generated a gesture');
  canvas=container.querySelector('canvas');bounds(canvas);
  fire(canvas,'pointerdown',10,20);
  for(let i=0;i<400;i++)fire(canvas,'pointermove',10+(i%120)*2,20+(i%80)*2);
  fire(canvas,'pointerup',200,150);
  await until(()=>state.hits.length===3,'Long stroke was not delivered');
  const points=state.hits[2].points;
  check(points.length<=128&&points[0].x===0&&points.at(-1).x===95,'Did not bound and preserve stroke endpoints');
  container.remove();
  open();
  await until(()=>container.querySelector('button'),'Restored tool did not render');
  container.querySelector('button').click();
  await until(()=>state.n===10,'Restored tool lost state');
  check(state.hits.length===3,'Restored tool lost strokes.');
  container.remove();
  return {count:state.n,strokes:state.hits.length,writes};
}

function localContext(){
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.style={};this.parent=null;this.isRoot=false;}
    append(...children){for(const c of children){c.parent=this;this.children.push(c);}}
    replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);this.parent=null;}
    get isConnected(){return this.isRoot||!!this.parent?.isConnected;}
    setAttribute(){}
    getContext(){return {};}
    querySelectorAll(tag){return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.querySelectorAll(tag)]);}
    querySelector(tag){return this.querySelectorAll(tag)[0]||null;}
    dispatchEvent(e){this['on'+e.type]?.(e);}
    click(){this.onclick?.();}
  }
  const body=new Element('body');body.isRoot=true;
  class Source {constructor(parts){this.text=parts.join('');}}
  class Worker {
    constructor(source){
      this.w=new NodeWorker(`
        const {parentPort}=require('node:worker_threads');
        globalThis.self=globalThis;
        globalThis.postMessage=value=>parentPort.postMessage(value);
        ${source}
        parentPort.on('message',data=>self.onmessage({data}));
      `,{eval:true});
      this.w.on('message',data=>this.onmessage?.({data}));
      this.w.on('error',e=>this.onerror?.({message:e.message,preventDefault(){}}));
    }
    postMessage(value){this.w.postMessage(value);}
    terminate(){this.w.terminate();}
  }
  const window={};
  return vm.createContext({window,document:{body,createElement:tag=>new Element(tag)},
    console,structuredClone,TextEncoder,setTimeout,clearTimeout,Worker,Blob:Source,
    URL:{createObjectURL:blob=>blob.text,revokeObjectURL(){}},
    PointerEvent:class {constructor(type,v){Object.assign(this,{type},v);}}});
}

async function chromeRunner(){
  const dir=mkdtempSync(join(tmpdir(),'workshop-browser-'));
  const proc=spawn(process.env.CHROME_BIN||'google-chrome',[
    '--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu',
    '--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'
  ],{stdio:'ignore'});
  let startupError;
  proc.on('error',e=>{startupError=e;});
  let socket;
  async function close(){
    if(socket)socket.close();
    if(proc.exitCode===null)proc.kill();
    await sleep(200);
    rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:70});
  }
  try {
    const portFile=join(dir,'DevToolsActivePort');
    for(let i=0;i<100&&!existsSync(portFile)&&!startupError&&proc.exitCode===null;i++)await sleep(100);
    if(startupError)throw startupError;
    const port=Number(readFileSync(portFile,'utf8').split('\n')[0]);
    const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    let next=0;
    const pending=new Map();
    socket.onmessage=e=>{
      const m=JSON.parse(e.data);
      if(!pending.has(m.id))return;
      const {resolve,reject}=pending.get(m.id);
      pending.delete(m.id);
      if(m.error)reject(Error(m.error.message));else resolve(m.result);
    };
    function call(method,params={}){
      const id=++next;
      const response=new Promise((resolve,reject)=>pending.set(id,{resolve,reject}));
      socket.send(JSON.stringify({id,method,params}));return response;
    }
    return {close,run:async source=>{
      const out=await call('Runtime.evaluate',{
        expression:'(async()=>{'+source+'; return ('+checks.toString()+')()})()',
        awaitPromise:true,returnByValue:true});
      if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description||out.exceptionDetails.text);
      return out.result.value;
    }};
  } catch(error){await close();throw error;}
}

(async()=>{
  const args=process.argv.slice(2),useChrome=args[0]==='--chrome';
  if(useChrome)args.shift();
  if(!args.length)throw Error('Pass at least one packaged workshop JS asset');
  const browser=useChrome?await chromeRunner():null;
  try{
    for(const file of args){
      const source=instrument(readFileSync(file,'utf8'));
      let result;
      if(browser)result=await browser.run(source);
      else{
        const context=localContext();
        vm.runInContext(source,context);
        result=await vm.runInContext('('+checks.toString()+')()',context);
      }
      console.log(file,JSON.stringify(result));
    }
  }finally{if(browser)await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
