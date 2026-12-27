// Browser transport contract. No account, credentials or outbound traffic.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const code=fs.readFileSync(path.join(__dirname,'../web/browser-audio.js'),'utf8');
const host='https://api.openai.com/v1',key='sk-'+'test'.repeat(12);
const container='cntr_example',route='/containers/'+container,files=route+'/files';
const uploaded={id:'cfile_input',container_id:container,path:'/mnt/data/9ac-recording.txt',source:'user'};
const generated={id:'cfile_output',container_id:container,path:'/mnt/data/edited.wav',source:'assistant'};
const resultURL=files+'/'+generated.id+'/content';
function wave(hz){
  const a=Buffer.alloc(44+16000*2);
  a.write('RIFF');a.writeUInt32LE(a.length-8,4);a.write('WAVEfmt ',8);a.writeUInt32LE(16,16);
  a.writeUInt16LE(1,20);a.writeUInt16LE(1,22);a.writeUInt32LE(16000,24);a.writeUInt32LE(32000,28);
  a.writeUInt16LE(2,32);a.writeUInt16LE(16,34);a.write('data',36);a.writeUInt32LE(a.length-44,40);
  for(let i=0;i<16000;i++)a.writeInt16LE(Math.round(15000*Math.sin(2*Math.PI*hz*i/16000)),44+2*i);
  return a;
}
const prefix='data:audio/wav;base64,',source=wave(330),edited=wave(550);
const request={instructions:'Create an edited WAV.',input:'Turn this into a toy train.',
  audioUrl:prefix+source.toString('base64'),effort:'max'};
const json=data=>new Response(JSON.stringify(data));
function page(location='https://ld0.org',intercept){
  const calls=[],events={},timers=new Map();
  const window={
    location:new URL(location),AbortController,Blob,FormData,TextDecoder,ReadableStream,btoa,
    setTimeout(fn,ms){timers.set(ms,fn);return ms;},clearTimeout(ms){timers.delete(ms);},
    addEventListener(name,fn){events[name]=fn;},
    async fetch(url,options){
      const op=options.method+' '+url.slice(host.length);
      calls.push({url,op,options});
      const alternative=intercept && intercept(op,options);
      if(alternative)return alternative;
      if(op==='POST /containers')return json({id:container});
      if(op==='POST '+files)return json(uploaded);
      if(op==='POST /responses')return json({status:'completed',output:[
        {type:'reasoning',summary:[]},{type:'message',role:'assistant',content:[
          {type:'output_text',text:'{"gain":'},{type:'output_text',text:'1.25}'}
        ]}
      ]});
      if(op==='GET '+files)return json({data:[
        {...uploaded,path:'/mnt/data/edited.wav'},
        {...generated,id:'cfile_fake',source:'user'},
        {...generated,id:'cfile_fake',container_id:'cntr_unrelated'},
        {...generated,id:'cfile_fake',path:'/mnt/data/unedited.wav'},generated
      ]});
      if(op==='GET '+resultURL)return new Response(edited);
      if(op==='DELETE '+route)return new Response(null,{status:204});
      throw Error('Unexpected request');
    }
  };
  vm.runInNewContext(code,{window});
  return {command:window.BrowserAudio?.command,calls,events,timers};
}
function verify(page){
  for(const {url,options:o} of page.calls){
    assert.ok(url.startsWith(host+'/'));
    assert.ok(!url.includes(key));
    assert.equal(o.headers.Authorization,'Bearer '+key);
    assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');
    assert.equal(o.referrerPolicy,'no-referrer');assert.equal(o.cache,'no-store');
    if(typeof o.body==='string')assert.ok(!o.body.includes(key));
  }
  assert.equal(page.timers.size,0);
}
async function connect(p){assert.equal((await p.command('apiConnect',{key})).apiConnected,true);}
async function run(){
  for(const origin of ['file:///tmp/page','http://ld0.org','http://localhost.example.org'])
    assert.equal(page(origin).command,undefined);
  for(const origin of ['http://localhost:8080','http://127.0.0.1','http://[::1]'])
    assert.equal(typeof page(origin).command,'function');
  const p=page();
  assert.equal((await p.command('status')).apiConnected,false);
  assert.ok((await p.command('apiConnect',{key:'bad'})).message);
  assert.ok((await p.command('apiRender',request)).message);
  await connect(p);
  for(const fields of [{audioUrl:'https://untrusted.example.org/foo.wav'},{audioUrl:prefix+'!wrong=='},{effort:'unlisted'},{input:''}]){
    assert.ok((await p.command('apiRender',{...request,...fields})).message);
  }
  assert.equal(p.calls.length,0);
  const review=await p.command('apiReview',request);
  assert.equal(review.result,'{"gain":1.25}');
  const reviewData=JSON.parse(p.calls[0].options.body);
  assert.deepEqual(reviewData.input[0].content,[
    {type:'input_audio',audio_url:request.audioUrl},{type:'input_text',text:request.input}
  ]);
  assert.equal(reviewData.store,false);assert.equal(reviewData.reasoning.effort,request.effort);
  const result=await p.command('apiRender',request);
  assert.equal(result.result,prefix+edited.toString('base64'));
  assert.deepEqual(p.calls.map(c=>c.op),['POST /responses','POST /containers','POST '+files,'POST /responses',
    'GET '+files,'GET '+resultURL,'DELETE '+route]);
  const payload=n=>JSON.parse(p.calls[n].options.body);
  assert.deepEqual(payload(1),{name:'Tabulate',memory_limit:'1g',expires_after:{anchor:'last_active_at',minutes:20}});
  const form=p.calls[2].options.body;
  assert.deepEqual([...form.keys()],['file']);
  const file=form.get('file');
  assert.equal(file.name,'recording.txt');assert.equal(file.type,'text/plain');
  assert.equal(await file.text(),source.toString('base64'));
  assert.deepEqual(payload(3),{model:'gpt-6.3-astra',instructions:request.instructions,input:request.input,
    store:false,reasoning:{effort:'max'},tools:[{type:'code_interpreter',container}],tool_choice:'required'});
  assert.equal((await p.command('apiDisconnect')).apiConnected,false);
  await connect(p);p.events.pagehide();
  assert.equal((await p.command('status')).apiConnected,false);verify(p);
  for(const [phase,wrong] of [
    ['POST '+files,()=>json({...uploaded,container_id:'cntr_other'})],
    ['POST /responses',()=>new Response(key,{status:401})],
    ['POST /responses',()=>new Response(key,{status:429})],
    ['POST /responses',()=>json({status:'incomplete'})],
    ['GET '+files,()=>json({data:[{...generated,id:'cfile_../other'}]})],
    ['GET '+files,()=>json({data:[{...generated,path:'/mnt/data/wrong.wav'}]})],
    ['GET '+resultURL,()=>new Response('wrong audio')],
    ['GET '+resultURL,()=>new Response(edited,{headers:{'Content-Length':String(8*1024*1024+1)}})],
    ['GET '+resultURL,()=>new Response(new ReadableStream({start(c){
      c.enqueue(new Uint8Array(8*1024*1024));c.enqueue(new Uint8Array([1]));c.close();
    }}))]
  ]){
    const q=page(undefined,op=>op===phase && wrong());
    await connect(q);const failure=await q.command('apiRender',request);
    assert.ok(failure.message && !failure.result && !failure.message.includes(key));
    assert.equal(q.calls.at(-1).op,'DELETE '+route);
    assert.equal(q.calls.at(-2).op,phase);verify(q);
  }
  const malicious=page(undefined,()=>json({id:'cntr_a/../../other'}));
  await connect(malicious);assert.ok((await malicious.command('apiRender',request)).message);
  assert.equal(malicious.calls.length,1);verify(malicious);
  for(const action of ['cancel','apiDisconnect','timeout']){
    let started;
    const pending=new Promise(resolve=>started=resolve);
    const q=page(undefined,(op,options)=>op==='POST /responses' && new Promise((resolve,reject)=>{
      options.signal.addEventListener('abort',()=>reject(Error('Aborted')));
      started();
    }));
    await connect(q);const operation=q.command('apiRender',request);
    await pending;
    assert.match((await q.command('apiReview',request)).message,/already running/);
    if(action==='timeout')q.timers.get(600000)();
    else await q.command(action);
    const reply=await operation;
    assert.match(reply.message,action==='timeout'?/timed out/:/Canceled/);
    assert.equal(reply.apiConnected,action!=='apiDisconnect');
    assert.equal(q.calls.at(-1).op,'DELETE '+route);
    assert.equal(q.calls.at(-1).options.signal.aborted,false);verify(q);
  }
  const interrupted=page(undefined,op=>op==='DELETE '+route && Promise.reject(Error(key)));
  await connect(interrupted);assert.equal((await interrupted.command('apiRender',request)).result,result.result);
  verify(interrupted);
  console.log('Browser audio passed session isolation, full upload, model request, WAV return, limits, cancellation and cleanup.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
