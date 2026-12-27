// Exercise the offline path in the real editor, with a connected account
// and without one. No user audio, network, API key or private fixture.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {capture,recording,openRecorder,checkFile}=require('./original.cjs');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:360,height:760}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const state=()=>page.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
  const tap=id=>page.tap('#'+id);
  page.setDefaultTimeout(12000);
  try{
    await page.addInitScript(()=>{
      window.calls=[];
      window.TabulatePlan={command(type,data){
        calls.push(type);
        const detail={type,requestId:JSON.parse(data).requestId,selected:0,accounts:[{connected:true}],
          textModels:[{slug:'a',display:'Account'}],apiConnected:true};
        setTimeout(()=>dispatchEvent(new CustomEvent('plan-result',{detail})),5);
      }};
      localStorage.setItem('tabulate.audio.upload','on');
    });
    const rate=await openRecorder(page);
    const pitches=[41,46,48,48,50,53];
    const input=recording(rate,1,pitches);
    await tap('record');await capture(page,input);
    await page.waitForSelector('#original[data-saved=yes]');
    const source=(await state())[0];
    const invalid=await page.evaluate(()=>{
      const failures=[];
      for(const name of Object.keys(SampleBanks)){
        const p=Instruments.plan('Make it sound like a real '+name+'.');
        if(!p||p.repeat!==1||p.sample!==name)failures.push(name);
      }
      for(const q of ['Do not make this a violin','Make it flute or piano','Remove the guitar','Make this a violin and a cello','Mute the tuba','Keep the piano']){
        if(Instruments.plan(q))failures.push(q);
      }
      for(const p of [{sample:'../unknown'},{sample:'Piano',seconds:999},{sample:'Violin',repeat:-1},{sample:'Tuba',url:'a'}]){
        try{Instruments.parse(p);failures.push(p);}catch(e){}
      }
      return failures;
    });
    assert.deepEqual(invalid,[]);
    const render=async(prompt,label)=>{
      await tap('ask');await page.fill('.request',prompt);
      assert.match(await page.innerText('.fixStatus'),/No upload/);
      await tap('planRequest');await page.waitForSelector('#fixResult');
      const item=(await state())[0];assert.equal(item.sourceTake,source.id);
      assert(item.title.includes(label));
      const result=await page.evaluate(async id=>{
        const data=await Originals.read(id),ctx=new AudioContext(),clip=await ctx.decodeAudioData(data);
        const x=clip.getChannelData(0);
        let peak=0,energy=0;
        for(const v of x){peak=Math.max(peak,Math.abs(v));energy+=v*v;}
        await ctx.close();
        return {peak,energy,channels:clip.numberOfChannels,length:clip.length};
      },item.audioId);
      assert.equal(result.channels,2);
      assert(result.peak<.99&&result.peak>.1&&result.energy>1);
      await tap('close');return item;
    };
    const triple=await render('Switch my voice into a real live tuba. Keep the notes and timing. Make it three times as long.','Tuba');
    assert.equal(Math.round(triple.audioLength*rate),Math.round(source.audioLength*rate)*3);
    assert.deepEqual(triple.notes.map(n=>n.midi),[...pitches,...pitches,...pitches]);
    triple.notes.forEach((n,i)=>assert(Math.abs(n.start-(Math.floor(i/6)*source.audioLength+.1+.6*(i%6)))<.025));
    for(const name of ['Flute','Cello','Acoustic guitar','Double bass']){
      const edit=await render('Play this on a '+name+'.',name);
      assert.equal(edit.audioLength,source.audioLength);
      assert.deepEqual(edit.notes.map(n=>n.midi),pitches);
    }
    await tap('ask');
    await page.tap('.localInstruments > summary');await page.tap('.localInstruments details summary');
    await page.fill('[aria-label="Instrument name"]','Glass jar');
    await page.setInputFiles('[aria-label="Sample recording"]',{name:'note.wav',mimeType:'audio/wav',buffer:recording(rate,1,[57])});
    await page.getByRole('button',{name:'Save instrument'}).tap();
    await page.waitForFunction(()=>!!Instruments.custom('Glass jar'));
    assert.deepEqual(await page.evaluate(()=>calls.filter(c=>c!=='status')),[]);
    await tap('close');
    // Force the bundled WebView's transient missing preference reads.
    await page.evaluate(()=>Instruments.preference('tabulate.model','chosen'));
    await page.addInitScript(()=>{
      const get=Storage.prototype.getItem;
      Storage.prototype.getItem=function(k){
        if(this===localStorage && (k==='tabulate.local-instruments.v1'||k==='tabulate.model'))return null;
        return get.call(this,k);
      };
    });
    await page.reload();await page.waitForSelector('#original[data-saved=yes]');
    assert.equal(await page.evaluate(()=>Instruments.preference('tabulate.model')),'chosen');
    await page.evaluate(()=>window.calls=[]);
    const saved=await page.evaluate(()=>Instruments.custom('Glass jar'));
    assert(Math.abs(saved.key-57)<.1);
    await tap('ask');await page.fill('.request','Turn this into a glass jar.');
    await tap('planRequest');await page.waitForSelector('#fixResult');
    assert((await state())[0].title.includes('Glass jar'));
    await checkFile(page,source,input);
    assert.deepEqual(await page.evaluate(()=>calls.filter(c=>c!=='status')),[]);
    assert.deepEqual(errors,[]);
    console.log('Passed local sampled instruments, duration, timing, saved notes, custom import, reload and original integrity.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
