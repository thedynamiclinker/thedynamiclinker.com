// Exercise actual capture, detection, Smart fix submission, save and replay.
// FIX_SOUND writes requests for an independent model and reads its responses.
'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {chromium}=require('playwright');
const {openRecorder,recording,capture,saved,checkFile}=require('./original.cjs');
const Sound=require('../web/sound.js');
const Tab=require('../web/tab.js');
const dir=process.env.FIX_SOUND;
const requests={
 flute:'Take this audio clip and make it sound like it was played by a flute',
 recorder:"Play this melody on a child’s plastic recorder.",
 hat:'Make this sound like a hi-hat. And then also expand it to 20 seconds.',
 other:'Make it sound like Mozart is farting the song in a giant concert hall. Keep the tune but get creative.'
};
const tune=[64,62,60,62,64,64,64,62,62,62,64,67,67];
const unusual={title:'Soap bubbles in orbit',space:.4,voices:[
 {partials:[.9,.15,.35],ratios:[1,1.27,2],attack:.02,decay:.29,sustain:.1,bend:-3,glide:.12,vibrato:4,depth:18},
 {noise:.08,highpass:4800,level:.6,pan:.5},
 {events:[[.1,.31,90,.5],[.6,.52,93,.4]],partials:[1,.2],pan:-.6}
]};
const whole=Tab.fit(Array.from({length:128},(_,midi)=>({midi,start:midi,duration:.5})));
assert.deepEqual(Tab.decode(Tab.encode(whole)),whole);
assert.throws(()=>Sound.parse({voices:[{partials:['oops']}]},4));
assert.throws(()=>Sound.parse({voices:[],duration:1e6},4));
assert.throws(()=>Sound.parse({voices:[{events:'constructor'}]},4));
assert.equal(Sound.duration(requests.hat),20);
assert.equal(Sound.duration('Make a 2 second echo and give me a very slow fade.'),null);
assert.equal(Sound.duration('Stretch the echo to 3 seconds.'),null);
assert.equal(Sound.duration('Make it last 1.5 minutes'),90);
const shortcuts=['flute','hat'];
for(const name of shortcuts)assert(Sound.fallback(requests[name],5));
async function run(){
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 const errors=[];
 async function test(name,mode){
  const p=await b.newPage({isMobile:true,hasTouch:true,viewport:{width:360,height:765}});
  p.on('pageerror',e=>errors.push(e));p.on('popup',()=>errors.push('popup'));p.setDefaultTimeout(20000);
  if(mode!=='offline')await p.addInitScript(()=>{
    window.full=false;window.calls=[];
    window.TabulatePlan={command(type,str){
      const data=JSON.parse(str);calls.push({type,data});
      if(type==='review'||type==='apiReview')return;
      if(type==='apiConnect')full=true;if(type==='apiDisconnect')full=false;
      const detail={type,requestId:data.requestId,apiConnected:full,selected:0,accounts:[{connected:true,email:'test'}],
        textModels:[{slug:'gpt-6.3-astra',display:'My account'}]};
      setTimeout(()=>dispatchEvent(new CustomEvent('plan-result',{detail})),5);
    }};
  });
  const tap=id=>p.tap('#'+id);
  const state=()=>p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
  try{
    const rate=await openRecorder(p),wav=recording(rate,1,tune);
    if(name==='hat'){
      wav.fill(0,44);
      for(const t of [.22,.41,1.1,1.33,2.4,3.45,4.03,4.61,5.52,6.29,7.04]){
        for(let i=0;i<rate*.09;i++)wav.writeInt16LE(Math.round(10500*Math.exp(-59*i/rate)*Math.sin(2*Math.PI*141*i/rate)),44+2*(Math.round(t*rate)+i));
      }
    }
    await tap('record');await capture(p,wav);
    const take=await saved(p,'Take 1');
    if(name!=='hat')assert.deepEqual(take.notes.map(n=>n.midi),tune);
    await tap('ask');await p.fill('.request',requests[name]);
    if(mode==='api'){
      await tap('fixSettings');await p.tap('.audioConnection summary');
      await p.selectOption('#audioEngine','design');
      await p.fill('#audioKey','sk-'+'x'.repeat(22));await tap('connectAudio');
      await p.waitForSelector('#forgetAudio:visible');await tap('fixSettings');
      assert.match(await p.innerText('.fixStatus'),/full recording/i);
    }
    if(dir)await p.screenshot({path:path.join(dir,name+'-before.png')});
    await tap('planRequest');
    if(mode!=='offline'){
      await p.waitForFunction(()=>calls.some(c=>c.type==='review'||c.type==='apiReview'));
      const {type,data}=await p.evaluate(()=>calls.at(-1));
      const input=JSON.parse(data.input);
      assert.equal(input.instructions,requests[name]);
      assert.equal(data.effort,'max');
      assert.doesNotMatch(data.instructions,/one of:|supported instruments|drum to|hat means/);
      if(mode==='api'){
        assert.equal(type,'apiReview');assert.deepEqual(Buffer.from(data.audioUrl.split(',')[1],'base64'),wav);
        assert(!data.account && !data.key);
      }else{assert.equal(type,'review');assert(!data.audioUrl);}
      let reply=JSON.stringify(name==='other'?unusual:Sound.fallback(requests[name],take.audioLength));
      if(dir){
        fs.writeFileSync(path.join(dir,name+'-input.wav'),wav);
        fs.writeFileSync(path.join(dir,name+'-request.txt'),data.instructions+'\n\n'+data.input);
        const dest=path.join(dir,name+'-reply.json');
        if(!fs.existsSync(dest))return;
        reply=fs.readFileSync(dest,'utf8');
      }
      await p.evaluate(detail=>dispatchEvent(new CustomEvent('plan-result',{detail})),{type,requestId:data.requestId,result:reply});
    }
    await p.waitForSelector('#fixResult');
    const [edit,original]=await state();
    assert.equal(original.audioId,take.audioId);
    assert.equal(edit.sourceTake,take.id);
    assert.notEqual(edit.audioId,take.audioId);
    if(name==='hat'){
      assert.equal(edit.audioLength,20);assert.equal(edit.mode,'percussion');
      assert(edit.notes.at(-1).start>18);
    }else{
      assert.equal(edit.mode,'sheet');assert.equal(edit.notes.length,tune.length);
      assert(Math.abs(edit.audioLength-take.audioLength)<.001);
    }
    if(dir)await p.screenshot({path:path.join(dir,name+'-after.png')});
    await tap('afterAudio');await p.waitForFunction(()=>window.lastBuffer && document.querySelector('#previewScore .playing'));await tap('afterAudio');
    await p.tap('#fixActivity>summary');
    const info=await p.innerText('#body');
    if(mode==='api')assert.match(info,/Uploaded .*OpenAI API/);
    if(mode!=='offline')assert.doesNotMatch(info,/Edited on this device/);
    assert.doesNotMatch(info,/\{|\}|partials|sk-xxx|data:audio|JSON/i);
    const output=Buffer.from(await p.evaluate(async id=>{
      const w=new Uint8Array(await Originals.read(id));let s='';
      for(let j=0;j<w.length;j+=4096)s+=String.fromCharCode(...w.subarray(j,j+4096));
      return btoa(s);
    },edit.audioId),'base64');
    assert.notDeepEqual(output,wav);assert(output.length>44);
    if(dir)fs.writeFileSync(path.join(dir,name+'-output.wav'),output);
    assert(!await p.evaluate(()=>JSON.stringify(localStorage).includes('sk-xxxx')));
    await tap('openEdit');await p.waitForSelector('#shade',{state:'hidden'});
    await p.waitForFunction(id=>document.querySelector('#original').dataset.saved==='yes' && JSON.parse(localStorage['tabulate.v1']).takes[0].id===id,edit.id);
    await p.reload();await p.waitForSelector('#original[data-saved=yes]');
    await checkFile(p,edit,output);await checkFile(p,take,wav);
    if(mode==='offline' && name==='hat'){
      // Emulate an empty file-origin local storage view for a single reload.
      // A normal reload above must pass before testing recovery.
      await p.addInitScript(()=>{
        const memory=new Map();
        Object.defineProperty(window,'localStorage',{value:{
          get length(){return memory.size;},
          getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)
        }});
      });
      await p.reload();await p.waitForSelector('#original[data-saved=yes]');
      await p.tap('#takes');
      assert.equal(await p.locator('#take-'+edit.id).count(),1);
      assert.equal(await p.locator('#take-'+take.id).count(),1);
      await checkFile(p,edit,output);await checkFile(p,take,wav);
      console.log('Recovered original and edited WAV and scores during empty file-origin reload.');
    }
    console.log(mode,name,edit.title,edit.audioLength,'s',edit.notes.length,'events. Render, compare, score, save and reload passed.');
  }catch(e){console.error(name,mode,(await p.innerText('body')).slice(-600));throw e;}
  finally{await p.close();}
 }
 try{
   for(const key of (dir?Object.keys(requests):['flute','hat','other']))await test(key,key==='flute'?'api':'plan');
   if(!dir)for(const key of shortcuts)await test(key,'offline');
   assert.deepEqual(errors,[]);
 }finally{await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
