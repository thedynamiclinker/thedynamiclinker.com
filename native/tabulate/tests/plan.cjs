// Exercise receipts, explicit consent and audio-only takes without an account.
const assert=require('node:assert/strict'),{chromium}=require('playwright'),{pathToFileURL}=require('url'),path=require('path');
const pageURL=pathToFileURL(path.resolve(__dirname,'../web/index.html')).href;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const p=await browser.newPage({viewport:{width:375,height:780}});
 p.setDefaultTimeout(10000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const act=name=>p.locator('#panel').getByRole('button',{name}).click();
 try{
  await p.addInitScript(()=>{
   window.sent=[];
   window.TabulateAndroid={postMessage(){}};
   window.TabulatePlan={command(type,string){
    const data=JSON.parse(string);
    window.sent.push([type,data]);
    const reply={type,requestId:data.requestId,accounts:[{email:'local-test',connected:true,signedIn:true}],selected:0,
     textModels:[{slug:'model1',display:'First'},{slug:'model2',display:'Second'}]};
    if(type==='review')reply.result=JSON.stringify({piano:false,noise:.65,gain:1,pitch:false,timing:false,from:0,to:null,edits:[]});
    setTimeout(()=>window.dispatchEvent(new CustomEvent('plan-result',{detail:reply})),1);
   }};
  });
  await p.goto(pageURL+'#moonlight');await p.locator('#startDemo').waitFor();await p.click('#close');
  await p.click('#record');
  const bytes=Buffer.alloc(48000*2);
  for(let i=0;i<48000;i++)bytes.writeInt16LE(i%2?500:-500,i*2);
  await p.evaluate(audio=>{tabulateInput('start',48000);tabulateInput('pcm',audio);tabulateInput('stop','');},bytes.toString('base64'));
  await p.locator('#original[data-saved=yes]').waitFor();
  assert.equal(await p.locator('#play').isDisabled(),true);
  assert.equal(await p.locator('#share').isDisabled(),false);
  await p.click('#ask');await p.fill('.request','Make the background quieter.');await p.click('#fixSettings');
  await p.getByLabel(/^Model/).selectOption('model2');
  assert.deepEqual(await p.evaluate(()=>sent.map(x=>x[0])),['status']);
  await p.click('#planRequest');
  await p.locator('#fixResult').waitFor();
  const calls=await p.evaluate(()=>sent);
  assert.equal(calls.length,2);
  const d=calls[1][1];
  assert.equal(d.model,'model2');assert.equal(d.account,0);
  const request=JSON.parse(d.input);
  assert.equal(request.instructions,'Make the background quieter.');
  assert.deepEqual(request.notes,[]);
  assert.ok(d.input.length<300);
  await p.locator('#saveWav').waitFor();
  assert.equal(await p.locator('#renderAudio').count(),0);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes.length),2);
  assert.deepEqual(errors,[]);
  console.log('Passed demo link, audio-only take, deliberate request, selected model, plan and local rendering.');
 }catch(e){console.error(e,errors,await p.locator('body').innerText());process.exitCode=1;}
 finally{await browser.close();}
})();
