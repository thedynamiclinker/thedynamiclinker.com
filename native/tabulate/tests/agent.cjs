// node tests/agent.cjs, Node 22+. Real multipart parsing and validation.
// All requests and responses stay in memory. No server, keys or credits needed.
'use strict';
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {existsSync}=require('node:fs');
const {resolve}=require('node:path');
const soundPath=resolve(__dirname,'../web/sound.js');
const sound=existsSync(soundPath)?require(soundPath):null;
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

  // A never-before-seen sound with a longer render, a melody, percussion,
  // custom notes and an independent continuous layer. No preset identifiers.
  const custom={title:'月光汽笛 · Moonlit glass kettle',description:'A clear ringing melody over breathy pulses.',
    duration:20,space:.3,echo:.125,feedback:.4,fadeIn:.02,fadeOut:.5,
    voices:[
      {events:'notes',partials:[1,-.25,.07],ratios:[1,2.01,4.97],flutter:3,flutterDepth:.2},
      {events:'hits',partials:[],noise:.25,highpass:3300,decay:.1,sustain:0,length:.1},
      {events:[[0,.2,62,.7],[.3,.5,70]],vibrato:4.2,depth:15},
      {events:'once',noise:.15,lowpass:2200,pan:-.25}
    ]};
  const compose={...lead,instructions:'Play it on a moonlit glass kettle, then extend to 20 seconds.'};
  const prompt=[compose.instructions,sound?.instructions||'Design custom voices.',JSON.stringify(compose)].join('\n\n');
  reply=()=>envelope(custom);
  const generated=await expect(request({text:prompt}),200,true);
  assert.deepEqual(generated.body,custom);
  assert.match(sent.messages[0].content,/voices/);
  assert.doesNotMatch(sent.messages[0].content,/drum|supported instruments|choose from/i);
  assert.equal(sent.messages[1].content[0].text.replace(/\r\n/g,'\n'),prompt);
  if(sound){
    const design=sound.parse(generated.body,lead.seconds);
    assert.equal(design.duration,20);assert.equal(design.voices.length,4);
    const ac={createBuffer(numberOfChannels,length,sampleRate){
      const channels=Array.from({length:numberOfChannels},()=>new Float32Array(length));
      return {numberOfChannels,length,sampleRate,duration:length/sampleRate,getChannelData:c=>channels[c]};
    }};
    const input=ac.createBuffer(1,8000*lead.seconds,8000);
    const notes=lead.notes.map(([start,duration,midi])=>({start,duration,midi}));
    const out=await sound.render(ac,input,design,notes,notes,{});
    assert.equal(out.duration,20);assert.equal(out.numberOfChannels,2);
    assert.ok(out.getChannelData(0).every(Number.isFinite));
    assert.ok(out.getChannelData(0).subarray(-8000).some(v=>Math.abs(v)>.001));
  }
  const effects={title:'A longer echo',duration:20,loop:1.2,voices:[],reverse:true,echo:.3,gain:1.2};
  reply=()=>envelope(effects);
  assert.deepEqual((await expect(request(),200,true)).body,effects);
  for(const change of [
    {title:key},{title:token},{description:key},{duration:301},{duration:-5},{to:30},
    {reverse:1},{feedback:1},{constructor:'invalid'},{voices:null},{voices:Array(25).fill({})},
    {voices:[{events:'invalid'}]},{voices:[{events:[[0,1,130]]}]},{voices:[{events:[[0,1,60,1.5]]}]},
    {voices:[{partials:[1,0],ratios:[1]}]},{voices:[{partials:[]}]},{voices:[{partials:[null]}]},
    {voices:[{noise:-1}]},{voices:[{pan:2}]},{voices:[{hz:48000}]},{voices:[{code:'reject'}]},
    {voices:[{url:'https://example.com/sample.wav'}]}
  ]){
    reply=()=>envelope({...custom,...change});await expect(request({score:lead}),502,true);
  }
  reply=()=>envelope(hat);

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
  console.log('Audio relay passed authorization, CORS, WAV and MP3, 20-second original timbre, effects, legacy edits, limits and provider errors.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
