// Render the included performance with two deliberate, human-played splices.
// The account is simulated. Actual PCM processing, storage and file export are local.
const assert=require('node:assert/strict');
const {chromium}=require('playwright'),{pathToFileURL}=require('node:url'),path=require('node:path'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 const p=await browser.newPage({viewport:{width:375,height:760},hasTouch:true,isMobile:true});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(13000);
 const tap=id=>p.tap('#'+id);
 const shot=async name=>{if(process.env.PICTURES)await p.screenshot({path:process.env.PICTURES+'/proj-'+name+'.png'});};
 const save=async id=>{
   const [dl]=await Promise.all([p.waitForEvent('download'),tap(id)]);
   return fs.readFileSync(await dl.path());
 };
 try{
  await p.addInitScript(()=>{
    window.sent=[];
    window.TabulatePlan={command(type,s){
      const data=JSON.parse(s);sent.push([type,data]);
      const reply={type,requestId:data.requestId,accounts:[{email:'test',connected:true,signedIn:true}],selected:0,
        textModels:[{slug:'test',display:'Test model'}]};
      if(type==='review')reply.result=JSON.stringify({mode:'fit',start:0,end:6,gain:100,fade:35,offset:0});
      setTimeout(()=>window.dispatchEvent(new CustomEvent('plan-result',{detail:reply})),2);
    }};
  });
  await p.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href+'#moonlight');
  await tap('startDemo');await p.waitForSelector('#original[data-saved=yes]');await tap('endTour');
  await p.evaluate(()=>document.getElementById('sheet').scrollIntoView());
  await shot('start');await tap('tracks');await p.waitForTimeout(450);await shot('tracks');
  assert.equal(await p.inputValue('.tl-start'),'21');
  await tap('mixEdit');await tap('mixReplace');await tap('mixExample');
  await p.waitForSelector('#mixApply');await shot('review');
  await tap('mixSmart');await p.fill('.request','Blend the clip in smoothly and keep the same pace.');
  await tap('mixPlan');
  await p.waitForSelector('#mixApply');
  const request=await p.evaluate(()=>JSON.parse(sent.find(s=>s[0]==='review')[1].input));
  assert.deepEqual(request.selection,[21,27]);
  assert.deepEqual(Object.keys(request).sort(),['existingNotes','instructions','modes','newLength','newNotes','selection','settings']);
  assert.equal(await p.inputValue('#mixFade'),'35');
  await tap('mixApply');await tap('mixFiles');await shot('recordings');await tap('mixBack');
  await tap('mixExport');await shot('export');
  assert.equal(await p.inputValue('#mixOutput'),'');
  const xml=(await save('mixXml')).toString();
  assert.ok(xml.includes('<score-partwise') && xml.includes('<note>'));
  const wav=await save('mixWav');
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  const channels=wav.readUInt16LE(22),rate=wav.readUInt32LE(24),len=(wav.length-44)/(2*channels*rate);
  assert.ok(Math.abs(len-40.29)<.08);
  const raw=await p.evaluate(async()=>{
    const t=JSON.parse(localStorage['tabulate.v1']).takes.find(t=>t.demo);
    const ac=new AudioContext();
    const audio=await ac.decodeAudioData(await Originals.read(t.audioId));
    const samples=audio.getChannelData(0);
    const points=sec=>Array.from({length:120},(_,i)=>samples[sec*ac.sampleRate+17*i]);
    return {clean:points(3),original:points(15),noise:points(22),sources:t.arrangement.sources.length};
  });
  function correlation(arr,sec){
    const test=arr.map((_,i)=>wav.readInt16LE(44+2*channels*(sec*rate+17*i))/32768);
    const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
    return dot(arr,test)/Math.sqrt(dot(arr,arr)*dot(test,test));
  }
  assert.equal(raw.sources,2);
  assert.ok(correlation(raw.original,15)>.998,'Unselected playing should survive');
  assert.ok(correlation(raw.clean,22)>.998,'The recorded piano should replace the speech');
  assert.ok(correlation(raw.noise,22)<.95,'The spoken section should change');
  if(process.env.PICTURES)fs.writeFileSync(process.env.PICTURES+'/splice.wav',wav);
  await tap('mixBack');await tap('mixScore');await shot('score');
  await tap('mixBack');await tap('mixSettings');await shot('settings');
  assert.deepEqual(errors,[]);
  console.log('Moonlight, approved edit plan, WAV and MusicXML passed. Sample correlation at unchanged and replaced points',correlation(raw.original,15),correlation(raw.clean,22));
 }catch(e){console.error(e,errors,await p.locator('body').innerText());process.exitCode=1;}
 finally{await browser.close();}
})();
