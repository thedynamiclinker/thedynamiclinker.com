'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),http=require('node:http'),os=require('node:os');
const {spawn}=require('node:child_process'),{Worker:NodeWorker}=require('node:worker_threads'),{webcrypto}=require('node:crypto');
const apps=['mobile','cloud','health','board','weather','ancestral','optimal','nostalgia'].filter(app=>!process.env.APP_ID||process.env.APP_ID===app);
function instrument(src){
 const marker='return {setup,open,back,refresh};';
 if(src.split(marker).length!==2)throw Error('Unexpected editor export');
 return src.replace(marker,'return {setup,open,back,refresh,testPreflight:FeaturePages.preflight};');
}
async function check(){
 const tests=[
  ['valid', '<script>const base=2; console.log(base*3);<\/script>',true],
  ['multiple-inline', '<script>throw new Error("feature body ran");<\/script><script>let counter=1;<\/script>',true],
  ['invalid-later-script','<script>const good=1;<\/script><script>let broken=;<\/script>',false],
  ['invalid-strict','<script>"use strict"; with ({a:1}) {}<\/script>',false],
  ['non-JavaScript','<script type="application/json">{"enabled":true}<\/script>',true]
 ];
 for(const [name,html,valid] of tests){
  let error;
  try{await window.Workshop.testPreflight([{type:'page',key:'actual',html}])}catch(e){error=e}
  if(!!error===valid)throw Error(name+': '+(error?.message||'accepted invalid source'));
 }
 return tests.length;
}
function local(){
 const blobs=new Map();
 class Blob{constructor(parts){this.source=parts.join('')}}
 class Worker {
  constructor(url){
   const worker=this.worker=new NodeWorker(blobs.get(url),{eval:true});
   worker.on('error',e=>this.onerror?.({message:e?.message||String(e),preventDefault(){}}));
  }
  terminate(){this.worker.terminate()}
 }
 const document={createElement(){return {set innerHTML(html){this.content={querySelectorAll:()=>Array.from(html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi),m=>({src:'',type:/type="([^"]+)"/.exec(m[1])?.[1]||'',textContent:m[2]}))}}}}};
 const ctx={Worker,Blob,TextEncoder,Uint32Array,crypto:webcrypto,setTimeout,clearTimeout,document,URL:{
  createObjectURL(blob){const key=String(Math.random());blobs.set(key,blob.source);return key},revokeObjectURL(url){blobs.delete(url)}
 }};
 ctx.window=ctx;return vm.createContext(ctx);
}
async function chrome(sources){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'page-contract-'));
 let resolve,reject,browser,index=0,timer;
 const done=new Promise((ok,bad)=>{resolve=ok;reject=bad});
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/result'){
   const err=u.searchParams.get('error'),name=u.searchParams.get('app');
   if(err||name!==apps[index]){reject(Error(name+': '+err));return res.end();}
   console.log(name+': five preflight cases passed under real Chrome workshop CSP');
   index++;
   if(index===apps.length){resolve();return res.end('Finished');}
   res.writeHead(302,{Location:'/'});return res.end();
  }
  const current=apps[index];
  if(!current){res.writeHead(404);return res.end();}
  if(u.pathname==='/editor.js'){res.writeHead(200,{'Content-Type':'application/javascript'});return res.end(sources[current]);}
  if(u.pathname==='/test.js'){res.writeHead(200,{'Content-Type':'application/javascript'});return res.end(
    '('+check.toString()+')().then(()=>location.replace("/result?app='+current+'")).catch(e=>location.replace("/result?app='+current+'&error="+encodeURIComponent(String(e))));');}
  res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self'; worker-src blob:; base-uri 'none'; form-action 'none'"});res.end('<!doctype html><script src="/editor.js"></script><script defer src="/test.js"></script>');
 });
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  browser=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--user-data-dir='+profile,'http://127.0.0.1:'+server.address().port],{stdio:'ignore'});
  browser.once('error',reject);browser.once('exit',code=>{if(index<apps.length)reject(Error('Chrome exited '+code))});
  timer=setTimeout(()=>reject(Error('Chrome preflight timeout at '+apps[index])),120000);
  await done;
 }finally{clearTimeout(timer);browser?.kill();server.close();setTimeout(()=>fs.rmSync(profile,{recursive:true,force:true}),750);}
}
(async()=>{
 const folder=process.argv[2],sources={};
 for(const app of apps)sources[app]=instrument(fs.readFileSync(path.join(folder,app+'.js'),'utf8'));
 if(process.argv.includes('--chrome'))return chrome(sources);
 for(const app of apps){
  const ctx=local();vm.runInContext(sources[app],ctx);
  const n=await vm.runInContext('('+check.toString()+')()',ctx);
  console.log(app+': '+n+' generated-page script pass/fail cases in real JS workers');
 }
})().catch(e=>{console.error(e);process.exitCode=1});
