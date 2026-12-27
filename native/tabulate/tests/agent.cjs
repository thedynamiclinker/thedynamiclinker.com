// node tests/agent.cjs, Node 22+. Real multipart parsing and validation.
// All requests and responses stay in memory. No server, keys or credits needed.
'use strict';
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {existsSync}=require('node:fs');
const {resolve}=require('node:path');
const local=resolve(__dirname,'../agent/server.cjs');
const {createAgent}=require(existsSync(local)?local:resolve(__dirname,'../../site/native/tabulate/agent/server.cjs'));
const token=randomBytes(32).toString('hex'),key=randomBytes(32).toString('hex');
const origin='https://music.example',url='https://audio.example/edit';
const env={TABULATE_AGENT_TOKEN:token,OPENAI_API_KEY:key,TABULATE_WEB_ORIGIN:origin};
const auth='Bearer '+token;
const rhythm={instructions:'Make my taps a hi-hat',seconds:5.88,part:'rhythm',notes:[[.2,.1],[.7,.1]]};
const lead={...rhythm,part:'melody',notes:[[.2,.4,55],[.8,.2,60]]};
const hat={noise:0,gain:1,pitch:false,piano:false,timing:false,from:0,to:null,edits:[],drum:'hat',
  mix:1,pitches:[],description:'Use hi-hats on both taps.'};
const plain={...hat,drum:'original',description:'Play the original sound.'};
function instructions(score){return score.instructions+'\n\nReturn a Tabulate edit plan.\n\n'+JSON.stringify(score);}
function wave(){
  const b=Buffer.alloc(1644);
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);
  b.writeInt16LE(18130,120);return b;
}
const wav=wave();
const mp3=Buffer.alloc(417);
mp3.set([255,251,144,100]);
function request({score=rhythm,text=instructions(score),path=url,audio=wav,type='audio/wav',
    token=auth,endpoint=origin,extra,headers={},signal}={}){
  const body=new FormData();
  if(text!=null)body.set('instructions',text);
  if(audio!=null)body.set('audio',new Blob([audio],{type}),type==='audio/wav'?'tap.wav':'tap.mp3');
  if(extra)body.append(extra,'extra');
  if(endpoint)headers.Origin=endpoint;
  if(token)headers.Authorization=token;
  return new Request(path,{method:'POST',headers,body,signal});
}
function envelope(plan=hat){
  return Response.json({choices:[{finish_reason:'stop',message:{content:typeof plan==='string'?plan:JSON.stringify(plan)}}]});
}
async function run(){
  for(const invalid of [{OPENAI_API_KEY:''},{TABULATE_AGENT_TOKEN:'short'},{TABULATE_AGENT_TOKEN:key},
      {TABULATE_WEB_ORIGIN:'*'},{TABULATE_WEB_ORIGIN:'http://music.example'}])
    assert.throws(()=>createAgent({...env,...invalid}));
  let calls=0,sent,reply=()=>envelope();
  const handle=createAgent(env,async(endpoint,opt)=>{
    calls++;
    assert.equal(endpoint,'https://api.openai.com/v1/chat/completions');
    assert.equal(opt.headers.Authorization,'Bearer '+key);
    assert.equal(opt.headers['Content-Type'],'application/json');
    assert.equal(opt.method,'POST');assert.equal(opt.redirect,'error');
    assert.ok(!opt.body.includes(token) && !opt.body.includes(key));
    assert.ok(!opt.body.includes('tap.wav'));
    sent=JSON.parse(opt.body);return reply(opt.signal);
  });
  async function expect(req,status,forwarded=false){
    const start=calls,response=await handle(req),text=await response.text();
    assert.equal(response.status,status,text);assert.equal(calls,start+(forwarded?1:0));
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.ok(!text.includes(token) && !text.includes(key),'response leaked a credential');
    if(status!==204)assert.match(response.headers.get('content-type'),/^application\/json/);
    if(status>=400)assert.deepEqual(Object.keys(JSON.parse(text)),['error']);
    return {body:text?JSON.parse(text):null,headers:response.headers};
  }
  await expect(request({token:null}),401);
  await expect(request({token:'Bearer '+randomBytes(32).toString('hex')}),401);
  await expect(request({endpoint:'https://other.example'}),403);
  await expect(request({path:'http://audio.example/edit'}),404);
  await expect(request({path:url+'?token=ignored'}),404);
  await expect(new Request(url),405);
  const preflight=await expect(new Request(url,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST'}}),204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  const first=await expect(request(),200,true);
  assert.deepEqual(first.body,hat);
  assert.equal(first.headers.get('access-control-allow-origin'),origin);
  assert.equal(sent.model,'gpt-audio-1.5');assert.equal(sent.store,false);
  assert.deepEqual(sent.modalities,['text']);
  const msg=sent.messages.find(m=>m.role==='user');
  assert.equal(msg.content[0].text.replace(/\r\n/g,'\n'),instructions(rhythm));
  assert.deepEqual(msg.content[1],{type:'input_audio',input_audio:{data:wav.toString('base64'),format:'wav'}});

  // Native clients omit Origin and send UTF-8 instructions as a text part.
  const boundary='Tabulate-'+randomBytes(12).toString('hex');
  const blob=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="instructions"\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n'+instructions(rhythm)+
    '\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="audio"; filename="audio.mp3"\r\nContent-Type: audio/mpeg\r\n\r\n'),
    mp3,Buffer.from('\r\n--'+boundary+'--\r\n')]);
  const bass={...hat,drum:'bass',pitches:[40,47]};
  reply=()=>envelope(bass);
  const native=await expect(new Request(url,{method:'POST',headers:{Authorization:auth,'Content-Type':'multipart/form-data; boundary='+boundary},body:blob}),200,true);
  assert.deepEqual(native.body,bass);
  assert.equal(native.headers.get('access-control-allow-origin'),null);
  assert.deepEqual(sent.messages[1].content[1].input_audio,{data:mp3.toString('base64'),format:'mp3'});

  for(const [opts,status] of [
    [{text:null},400],[{text:' '},400],[{audio:null},400],[{extra:'audio'},400],[{extra:'unexpected'},400],
    [{text:key},400],[{text:token},400],[{type:'audio/mp4'},415],[{audio:mp3},415],[{audio:Buffer.from('not audio')},415],
    [{text:'a'.repeat(74001)},413],[{headers:{'Content-Length':String(26*1024*1024)}},413]
  ])await expect(request(opts),status);
  await expect(request({audio:Buffer.alloc(24*1024*1024+1)}),413);
  await expect(request({text:'a'.repeat(74000)}),200,true);
  await expect(new Request(url,{method:'POST',headers:{Authorization:auth},body:'hello'}),415);

  const edits=[{note:2,midi:66,shiftMs:-100}];
  const adjusted={...plain,edits};
  reply=()=>envelope(adjusted);
  assert.deepEqual((await expect(request({score:lead}),200,true)).body,adjusted);
  await expect(request(),502,true); // no pitch changes on taps
  for(const bad of [[],null,'bad JSON','x'.repeat(32001),{...hat,noise:1.01},{...hat,gain:2.1},{...hat,pitch:1},
    {...hat,drum:'unknown'},{...hat,mix:-1},{...hat,pitches:[27]},{...hat,pitches:Array(129).fill(60)},
    {...hat,extra:'field'},{...hat,edits},{...hat,from:6},{...hat,from:3,to:2},{...hat,to:40},
    {...hat,description:key},{...hat,description:token},{...hat,description:'x'.repeat(601)},
    {...plain,edits:[{note:3,midi:56}]},{...plain,edits:[{note:1,shiftMs:-400}]},
    {...plain,edits:[{note:1,midi:89}]},{...plain,edits:[{note:1,shiftMs:501}]},
    {...plain,edits:edits.concat(edits)},{...plain,edits:[{note:1,midi:60,code:'no'}]},
    {unsupported:'No',other:true}
  ]){
    reply=()=>envelope(bad);await expect(request({score:lead}),502,true);
  }
  const unsupported={unsupported:'Choose one part.'};
  reply=()=>envelope(unsupported);
  assert.deepEqual((await expect(request(),200,true)).body,unsupported);
  reply=()=>new Response(key,{status:429});await expect(request(),429,true);
  reply=()=>new Response(token,{status:500});await expect(request(),502,true);
  reply=()=>new Response(' '.repeat(300000));await expect(request(),502,true);
  reply=()=>{throw Error(key);};await expect(request(),502,true);
  reply=()=>{throw new DOMException('Timed out','TimeoutError');};await expect(request(),504,true);
  reply=()=>Response.json({choices:[{finish_reason:'length',message:{content:JSON.stringify(hat)}}]});
  await expect(request(),502,true);

  const release=[];
  let ready;
  const started=new Promise(resolve=>{ready=resolve;});
  reply=()=>new Promise(resolve=>{
    release.push(()=>resolve(envelope()));
    if(release.length===2)ready();
  });
  const pending=[handle(request()),handle(request())];
  await expect(request(),429);
  const timer=setTimeout(()=>ready(),5000);
  await started;
  clearTimeout(timer);
  assert.equal(release.length,2);
  release.forEach(done=>done());
  for(const response of await Promise.all(pending))assert.equal(response.status,200);
  console.log('Audio relay passed offline authorization, CORS, multipart WAV and MP3, limits, plan checks and provider error tests.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
