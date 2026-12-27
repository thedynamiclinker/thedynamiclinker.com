// Upgrade with a ChatGPT session, a separate API key, and old local-render preferences.
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openRecorder,recording,capture,checkFile}=require('./original.cjs');

async function exercise(browser,platform){
  const page=await browser.newPage({viewport:{width:360,height:760},isMobile:true,hasTouch:true});
  const errors=[];
  page.setDefaultTimeout(8500);
  page.on('pageerror',err=>errors.push(err.message));
  page.on('popup',()=>errors.push('Unexpected handoff'));
  await page.addInitScript(platform=>{
    localStorage.setItem('tabulate.audio.engine','design');
    localStorage.setItem('tabulate.audio.upload','off');
    localStorage.setItem('tabulate.audio.agent','https://old.invalid/');
    localStorage.setItem('tabulate.model','old-chat-model');
    window.calls=[];
    window.hasKey=true;
    window.answer=(type,requestId,detail={})=>window.dispatchEvent(new CustomEvent('plan-result',{detail:{
      type,requestId,accounts:[{connected:true,email:'test@example.org'}],selected:0,apiConnected:window.hasKey,...detail
    }}));
    const send=({op,data})=>{
      window.calls.push({op,data});
      if(op==='status')setTimeout(()=>window.answer(op,data.requestId),10);
    };
    if(platform==='Android')window.TabulatePlan={command:(op,data)=>send({op,data:JSON.parse(data)})};
    else window.webkit={messageHandlers:{tabulatePlan:{postMessage:send}}};
  },platform);
  const rate=await openRecorder(page),source=recording(rate,1,[60,65,64]),wav=recording(24000,2,[68,72,62,75]);
  const result='data:audio/wav;base64,'+wav.toString('base64');
  const taps=id=>page.tap('#'+id);
  const history=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes);
  await taps('record');
  await capture(page,source);
  await page.waitForSelector('#original[data-saved=yes]');
  const take=(await history())[0];
  await taps('ask');
  await page.waitForSelector('#planRequest:enabled');
  assert.equal(await page.isVisible('#audioKey'),false);
  assert.equal(await page.innerText('#planRequest'),'Submit');
  assert.match(await page.innerText('.fixStatus'),/entire clip.*OpenAI/);
  assert.doesNotMatch(await page.innerText('#panel'),/Instruments|on this device|No upload|Share recording|Try an idea/i);
  const prompts=['Make this sound like a real tuba.', 'Make this a hi-hat and extend it to 20 seconds.',
    'Preserve the feel and remove the hum.', '   ⏱ Reverse only the last breath.\n接着加上一片落叶的声音。  '];
  for(const [i,input] of prompts.entries()){
    await page.fill('.request',input);
    if(!i && process.env.PICTURES)await page.screenshot({path:process.env.PICTURES+'/fix-'+platform+'.png'});
    await taps('planRequest');
    await page.waitForFunction(i=>window.calls.filter(c=>c.op==='apiRender').length===i+1,i);
    const {data}=await page.evaluate(()=>window.calls.at(-1));
    assert.equal(data.input,input);
    assert.equal(data.effort,'max');
    assert.ok(data.audioUrl==='data:audio/wav;base64,'+source.toString('base64'));
    assert.doesNotMatch(data.instructions,/tuba|hi-hat|preset|JSON|schema|supported instruments/i);
    assert.equal(await page.isDisabled('#planRequest'),true);
    const reply=i===0?{message:'The service is unavailable.'}:i===1?{result:'{"drum":"hat"}'}:i===2?{result:data.audioUrl}:{result};
    await page.evaluate(([id,reply])=>window.answer('apiRender',id,reply),[data.requestId,reply]);
    if(i<3){
      await page.waitForSelector('.fixStatus.danger');
      if(i===2){assert.match(await page.innerText('.fixStatus'),/identical audio/);assert.ok(await page.isVisible('#exportReturned'));}
      assert.equal(await page.inputValue('.request'),input);
      assert.equal((await history()).length,1);
      assert.equal(await page.isEnabled('#planRequest'),true);
    }
  }
  await page.waitForSelector('#fixResult');
  assert.deepEqual(await page.evaluate(()=>window.calls.map(c=>c.op)),['status','apiRender','apiRender','apiRender','apiRender']);
  assert.equal((await history()).length,2);
  await checkFile(page,(await history())[0],wav);
  await checkFile(page,take,source);
  await taps('editAgain');
  await page.waitForSelector('#planRequest:enabled');
  await page.fill('.request','Repeat with a longer tail');
  await taps('planRequest');
  await page.waitForFunction(()=>window.calls.at(-1).op==='apiRender');
  const pending=await page.evaluate(()=>window.calls.at(-1).data);
  assert.ok(pending.audioUrl===result);
  await taps('close');
  assert.equal(await page.evaluate(()=>window.calls.at(-1).op),'cancel');
  await page.evaluate(()=>window.hasKey=false);
  await taps('ask');
  await page.waitForSelector('#audioKey:visible');
  await page.evaluate(([id,result])=>window.answer('apiRender',id,{result}),[pending.requestId,result]);
  assert.ok(await page.isDisabled('#planRequest'));
  assert.equal((await history()).length,2);
  assert.equal(await page.isVisible('#fixResult'),false);
  // A stereo recording larger than the old 9 MiB cutoff must be transferred
  // intact, including both channels and the original sample rate.
  if(platform==='Android'){
    await taps('close');
    await page.evaluate(()=>{
      window.hasKey=true;
      window.uploadParts=[];
      window.TabulatePlan.commandAudio=(meta,piece,final)=>{
        if(piece.length>262144 || (window.uploadMeta && window.uploadMeta!==meta))return false;
        window.uploadMeta=meta;window.uploadParts.push(piece);
        if(final)window.answer('apiRender',JSON.parse(meta).requestId,{message:'Upload test complete.'});
        return true;
      };
    });
    const large=recording(48000,2,Array.from({length:90},(_,i)=>60+i%5));
    assert.ok(large.length>9*1024*1024);
    await page.setInputFiles('#file',{name:'large.wav',mimeType:'audio/wav',buffer:large});
    await page.waitForFunction(()=>JSON.parse(localStorage['tabulate.v1']).takes[0].audioLength>50);
    await page.waitForSelector('#original[data-saved=yes]');
    await taps('ask');
    await page.waitForSelector('#planRequest:enabled');
    await page.fill('.request','Make the left channel much louder.');
    await taps('planRequest');
    await page.waitForSelector('.fixStatus.danger');
    const upload=await page.evaluate(()=>({meta:JSON.parse(window.uploadMeta),url:window.uploadParts.join('')}));
    assert.equal(upload.meta.input,'Make the left channel much louder.');
    assert.equal(upload.meta.audioUrl,undefined);
    assert.ok(upload.url==='data:audio/wav;base64,'+large.toString('base64'));
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(platform+' upgrade, both accounts, exact prompt and clip, failed and invalid replies, re-edit, cancellation and missing key passed.');
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{for(const platform of ['Android','iOS'])await exercise(browser,platform);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
