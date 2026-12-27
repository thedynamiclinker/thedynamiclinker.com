// Simulate the WKScriptMessageHandler envelope. The actual recorder, storage,
// audio processor, account screen, edit form and playback run in Chromium.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const {capture,saved,checkFile,recording}=require('./original.cjs');

function tableTaps(rate){
  const wav=recording(rate,1,[60,60,60,60]).fill(0,44);
  for(let i=0;i<10;i++){
    const onset=Math.round(rate*(.1+i*.24));
    for(let j=0;j<rate*.15;j++){
      const t=j/rate;
      wav.writeInt16LE(Math.round(15000*Math.exp(-48*t)*Math.sin(2*Math.PI*143*t)),44+2*(onset+j));
    }
  }
  return wav;
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const p=await browser.newPage({viewport:{width:375,height:760},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(10000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('popup',()=>errors.push('Opened another app'));
  const tap=id=>p.tap('#'+id);
  const takes=()=>p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
  const prompt='Make my tabs sounds like a hi-hat.';
  const reply=JSON.stringify({noise:0,gain:1,pitch:false,piano:false,timing:false,from:0,to:null,edits:[],
    drum:'hat',mix:1,pitches:[],description:'Crisp closed cymbals on your ten taps.'});
  const models=[{slug:'a',display:'First model'},{slug:'b',display:'Second model'}];
  let sent=0;
  async function next(op){
    await p.waitForFunction(n=>calls.length>n,sent);
    const message=await p.evaluate(n=>calls[n],sent++);
    assert.equal(message.op,op);
    assert.ok(message.data.requestId);
    return message;
  }
  async function respond(message,extra={}){
    await p.evaluate(({message,extra,models})=>{
      const detail={type:message.op,requestId:message.data.requestId,selected:1,
        accounts:[{email:'first',connected:true,signedIn:true},{email:'second',connected:true,signedIn:true}],
        textModels:models,...extra};
      window.dispatchEvent(new CustomEvent('plan-result',{detail}));
    },{message,extra,models});
  }
  async function noHandoff(){
    assert.equal(await p.locator('#body a,#body textarea:not(.request),#fixPaste,#fixCopy,#planReply').count(),0);
    assert.doesNotMatch(await p.textContent('#body'),/\bJSON\b|\{\s*"|Copy request|Preview reply|Another app|Share recording|Paste .*reply/i);
  }
  try{
    await p.addInitScript(()=>{
      window.commands=[];window.calls=[];
      window.webkit={messageHandlers:{
        tabulatePlan:{postMessage:packet=>window.calls.push(packet)},
        tabulate:{postMessage:command=>window.commands.push(command)}
      }};
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){window.played=this.buffer;return start.apply(this,args);};
    });
    await p.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    await tap('rhythmMode');await tap('record');
    const wav=tableTaps(48000);
    await capture(p,wav);
    const source=await saved(p,'Take 1');
    assert.equal(source.notes.length,10);
    // A pre-upgrade receipt can contain raw agent fields. None belong in Activity.
    await p.evaluate(id=>{
      localStorage['tabulate.fix.log']=JSON.stringify([{owner:id,time:'Earlier',route:'Previous model',
        steps:['Sent'],rules:'Return JSON',input:'{"instructions":"old"}',reply:'{"gain":1}'}]);
    },source.id);
    await tap('ask');
    await respond(await next('status'),{textModels:[]});
    const lookup=await next('textModels');
    await p.fill('.request',prompt);
    assert.equal(await p.isDisabled('#planRequest'),true);
    await respond(lookup);
    assert.equal(await p.innerText('#planRequest'),'Submit');
    await p.click('#fixActivity > summary');await noHandoff();await p.click('#fixActivity > summary');
    await tap('fixSettings');await p.selectOption('#fixModel','b');
    await tap('fixConnect');await respond(await next('status'));
    assert.equal(await p.getByLabel(/^Model/).inputValue(),'b');
    await noHandoff();
    await p.getByRole('button',{name:'Back to Smart fix'}).tap();
    await respond(await next('status'));
    assert.equal(await p.inputValue('.request'),prompt);
    assert.equal(await p.inputValue('#fixModel'),'b');
    await tap('planRequest');
    const canceled=await next('review');
    assert.ok(await p.isDisabled('#planRequest'));
    assert.ok(await p.locator('.request').evaluate(field=>field.readOnly));
    await tap('close');await respond(await next('cancel'));
    await respond(canceled,{result:reply});
    assert.equal((await takes()).length,1);
    assert.ok(await p.isHidden('#shade'));

    // The late reply also must not complete a newer request for the same take.
    await tap('ask');await respond(await next('status'));
    await p.fill('.request',prompt);await tap('planRequest');
    const review=await next('review');
    assert.notEqual(review.data.requestId,canceled.data.requestId);
    assert.equal(review.data.account,1);assert.equal(review.data.email,'second');
    assert.equal(review.data.model,'b');
    const payload=JSON.parse(review.data.input);
    assert.equal(payload.instructions,prompt);assert.equal(payload.notes.length,10);
    await respond(canceled,{result:reply});
    assert.ok(await p.isDisabled('#planRequest'));
    await noHandoff();
    await respond(review,{result:reply});
    await p.waitForSelector('#fixResult');
    await respond(review,{result:reply});
    await p.click('#fixActivity > summary');await noHandoff();
    assert.match(await p.innerText('#fixActivity'),/Crisp closed cymbals/);
    await p.click('#fixActivity > summary');
    await tap('afterAudio');
    await p.waitForFunction(()=>window.played && !!document.querySelector('#previewScore .playing'));
    await tap('afterAudio');
    const list=await takes();
    assert.equal(list.length,2);assert.equal(list[0].sourceTake,source.id);
    assert.notEqual(list[0].audioId,source.audioId);
    assert.equal(list[0].notes.length,10);
    const same=await p.evaluate(async id=>{
      const stored=new Uint8Array(await Originals.read(id)),heard=new Uint8Array(Studio.wave(played,false));
      return stored.length===heard.length && stored.every((v,i)=>v===heard[i]);
    },list[0].audioId);
    assert.ok(same,'Playback matches the saved WAV');
    await checkFile(p,source,wav);
    assert.deepEqual(await p.evaluate(()=>commands),['start','stop']);
    assert.equal(await p.evaluate(()=>calls.length),sent);
    assert.deepEqual(errors,[]);
    console.log('iOS-style cold model discovery, account settings, cancellation, late replies, one Submit, History and playback passed.');
  }catch(e){
    console.error(e,errors,await p.locator('#body').innerText().catch(()=>''));
    process.exitCode=1;
  }finally{await browser.close();}
})();
