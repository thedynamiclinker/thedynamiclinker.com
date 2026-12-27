// CHROME_PATH=/path/to/chrome node tests/project.cjs
// The microphone and the API bridge are simulated. Imports, detection, editing, rendering,
// playback, local storage and IndexedDB all use the bundled application.
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openRecorder,recording,capture,saved,checkFile}=require('./original.cjs');
const wav=(name,buffer)=>({name,mimeType:'audio/wav',buffer});
const pitches=track=>track.notes.map(n=>n.midi);
const near=(actual,expected,tolerance=.002)=>assert.ok(Math.abs(actual-expected)<tolerance,
  'Expected '+expected+' ± '+tolerance+', got '+actual);

async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(9000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const takes=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1') || sessionStorage.getItem('tabulate.v1')).takes);
  const owner=async()=> (await takes()).find(t=>t.id===1);
  const arrangement=async()=> (await owner()).arrangement;
  const title=async expected=>{
    await p.locator('#panelTitle').filter({hasText:expected}).waitFor();
    assert.equal(await p.innerText('#panelTitle'),expected);
  };
  async function tracks(count){
    await title('Project tracks');
    await p.locator('.tl-row').nth(count-1).waitFor();
    assert.equal(await p.locator('.tl-row').count(),count);
    assert.ok(await p.locator('#panel').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Project controls should fit a phone screen');
  }
  async function range(index,from,to){
    await p.click('.tl-row[data-track="'+index+'"] .tl-track');
    for(const [field,value] of [['.tl-start',from],['.tl-end',to]]){
      await p.fill(field,String(value));await p.press(field,'Tab');
    }
    near(+await p.inputValue('.tl-start'),from);
    near(+await p.inputValue('.tl-end'),to);
    await p.click('#mixEdit');await title('Edit passage');
    await p.click('#mixReplace');await title('Replace passage');
  }
  async function apply(){
    await p.click('#mixApply');
    await tracks(2);
    return arrangement();
  }
  // Compare the actual PCM presented to the audio output, not just labels.
  async function preview(selector){
    await p.evaluate(()=>{window.lastBuffer=null;});
    await p.click(selector);
    await p.waitForFunction(()=>window.lastBuffer && window.lastBuffer.duration>.1);
    const info=await p.evaluate(()=>{
      const b=window.lastBuffer;
      let energy=0,signature=0;
      for(let channel=0;channel<b.numberOfChannels;channel++){
        const samples=b.getChannelData(channel);
        for(let i=0;i<samples.length;i++){
          energy+=samples[i]*samples[i];
          signature=(Math.imul(31,signature)+Math.round(samples[i]*32767))|0;
        }
      }
      return {duration:b.duration,energy,signature};
    });
    assert.ok(info.energy>1,'The preview should contain audible, finite samples');
    return info;
  }
  async function removeSource(take){
    const row=p.locator('#take-'+take.id);
    await row.locator('.take-delete').click();
    assert.match(await p.innerText('#body'),/stay on this device|still use/);
    await p.locator('#panel').getByRole('button',{name:/^Delete take$/i}).click();
    await row.waitFor({state:'detached'});
    assert.ok(!(await takes()).some(t=>t.id===take.id));
  }
  try{
    await p.addInitScript(()=>{
      window.editUploads=[];
      window.TabulatePlan={command(type,packed){
        const data=JSON.parse(packed);
        const reply={type,requestId:data.requestId,apiConnected:true};
        if(type==='apiRender'){
          editUploads.push(data);
          reply.result=window.responseWav;
        }
        setTimeout(()=>dispatchEvent(new CustomEvent('plan-result',{detail:reply})),5);
      }};
    });
    const rate=await openRecorder(p);
    const main=recording(rate,2,[60,62,64,65,67,69]);
    const harmony=recording(rate,1,[48,50,52,53,55]);
    const patch=recording(rate,2,[73,74,76]);
    await p.setInputFiles('#file',wav('lead.wav',main));
    const first=await saved(p,'Take 1');
    assert.deepEqual(pitches(first),[60,62,64,65,67,69]);
    await p.click('#tracks');
    await tracks(1);
    assert.ok((await owner()).project);
    await p.click('#mixAdd');
    await title('Add a track');
    await p.setInputFiles('#mixFile',wav('bass.wav',harmony));
    await title('Review track');
    const initial=await apply();
    const second=(await takes()).find(t=>t.id!==first.id);
    assert.ok(second.audioId && second.audioId!==first.audioId);
    assert.equal(initial.tracks.length,2);
    assert.deepEqual(initial.tracks.map(t=>t.clips[0].audioId),[first.audioId,second.audioId]);
    assert.deepEqual(pitches(initial.tracks[1]),[48,50,52,53,55]);
    await checkFile(p,second,harmony);

    // The two staves must map back to the right timelines when tapped or
    // dragged, without conflicting with the editor under the dialog.
    await p.click('#mixScore');await title('Project score');
    const tones=p.locator('#mixStaff .tone');
    assert.equal(await tones.count(),first.notes.length+second.notes.length);
    assert.ok(await tones.evaluateAll(nodes=>nodes.every(n=>document.getElementById(n.id)===n)));
    await tones.nth(first.notes.length+1).locator('rect[data-units]').first().tap();
    await title('Edit passage');
    await p.click('#mixBack');await tracks(2);
    near(+await p.inputValue('.tl-start'),second.notes[1].start);
    near(+await p.inputValue('.tl-end'),second.notes[1].start+second.notes[1].duration);
    await p.click('#mixScore');
    await p.locator('#mixStaff').scrollIntoViewIfNeeded();
    async function point(i){
      const r=await tones.nth(i).locator('rect[data-units]').first().boundingBox();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    }
    const a=await point(0),b=await point(1);
    await p.mouse.move(a.x,a.y);await p.mouse.down();await p.mouse.move(b.x,b.y,{steps:10});await p.mouse.up();
    await title('Edit passage');await p.click('#mixBack');await tracks(2);
    near(+await p.inputValue('.tl-start'),first.notes[0].start);
    near(+await p.inputValue('.tl-end'),first.notes[1].start+first.notes[1].duration);

    // Both waveform rows have one time axis. A drag on the shorter row
    // must yield project seconds rather than a fraction of its own duration.
    const wave=p.locator('.tl-row[data-track="1"] .tl-stage');
    await wave.click();
    const row=await wave.boundingBox();
    await p.mouse.move(row.x+row.width*.4,row.y+row.height/2);
    await p.mouse.down();
    await p.mouse.move(row.x+row.width*.6,row.y+row.height/2,{steps:8});
    await p.mouse.up();
    near(+await p.inputValue('.tl-start'),first.audioLength*.4,.03);
    near(+await p.inputValue('.tl-end'),first.audioLength*.6,.03);

    // Replace one phrase with actual recorded audio. The original project
    // is unchanged until approval, and the other track stays intact.
    await range(0,.65,1.25);
    await p.setInputFiles('#mixFile',wav('new-phrase.wav',patch));
    await title('Review splice');
    await p.selectOption('#mixMode','fit');
    assert.deepEqual((await arrangement()).tracks,initial.tracks);
    const before=await preview('#mixBefore');
    const after=await preview('#mixAfter');
    assert.notEqual(before.signature,after.signature,'Before and after must play different audio');
    const fitted=await apply();
    const imported=(await takes()).find(t=>t.id!==1 && t.id!==second.id);
    await checkFile(p,imported,patch);
    assert.deepEqual(fitted.tracks[1],initial.tracks[1]);
    const lead=fitted.tracks[0];
    assert.deepEqual(lead.clips.map(c=>c.audioId),[first.audioId,imported.audioId,first.audioId]);
    near(lead.clips[1].start,.65);near(lead.clips[1].duration,.6);
    near(lead.clips[1].sourceDuration,imported.audioLength);
    near(lead.clips[2].offset,1.25);
    near(lead.length,initial.tracks[0].length);
    assert.deepEqual(pitches(lead).slice(1,4),[73,74,76]);
    for(const t of [first,second,imported])assert.ok(fitted.sources.some(s=>s.audioId===t.audioId));
    assert.deepEqual((await owner()).notes,first.notes);

    // A microphone take can patch the written notes without inserting
    // the singer's voice in the rendered recording.
    await range(1,.65,1.25);
    await p.click('#mixRecord');
    const microphone=recording(rate,1,[67,69]);
    await capture(p,microphone);
    await title('Review splice');
    await p.selectOption('#mixMode','score');
    const scored=await apply();
    assert.deepEqual(scored.tracks[1].clips,fitted.tracks[1].clips,'A score edit must leave the recording alone');
    assert.deepEqual(pitches(scored.tracks[1]).slice(1,3),[67,69]);
    assert.deepEqual(scored.tracks[0],lead);
    const singer=(await takes()).find(t=>![first.id,second.id,imported.id].includes(t.id));
    await checkFile(p,singer,microphone);
    await p.click('#mixUndo');await tracks(2);
    assert.deepEqual((await arrangement()).tracks,fitted.tracks);

    // History is also a valid splice source. Reusing audio should not
    // create another capture or duplicate its stored data.
    const count=(await takes()).length;
    await range(1,1.25,1.85);
    const options=await p.locator('#mixSource option').evaluateAll(nodes=>nodes.map(n=>({value:n.value,label:n.textContent})));
    const selected=options.find(o=>o.label.includes(imported.title));
    assert.ok(selected,JSON.stringify(options));
    await p.selectOption('#mixSource',selected.value);
    await p.click('#mixUse');await title('Review splice');
    await p.selectOption('#mixMode','fit');
    const reused=await apply();
    assert.equal((await takes()).length,count);
    assert.ok(reused.tracks[1].clips.some(c=>c.audioId===imported.audioId));
    const mixed=await preview('#mixPlay');
    near(mixed.duration,first.audioLength);

    await p.click('#close');await p.click('#takes');
    await removeSource(second);
    await removeSource(imported);
    await p.reload();
    await p.click('#takes');await p.click('#take-1 .take-mix');await tracks(2);
    assert.deepEqual(await arrangement(),reused);
    await checkFile(p,first,main);
    await checkFile(p,second,harmony);
    await checkFile(p,imported,patch);
    await p.click('#mixScore');await title('Project score');
    assert.equal(await tones.count(),reused.tracks.reduce((total,t)=>total+t.notes.length,0));
    const reopened=await preview('#mixPlay');
    assert.equal(reopened.signature,mixed.signature,'Reopened mix should contain the identical samples');
    await p.locator('#mixStaff .tone.playing').nth(1).waitFor();
    assert.equal(await p.locator('#score .tone.playing').count(),0);
    await p.click('#mixPlay');

    // Editing notation preserves the underlying recorded clips.
    await tones.nth(0).locator('rect[data-units]').first().tap();
    await p.selectOption('#mixPitch','61');
    assert.equal(await p.locator('#mixPitchFix').count(),0);
    await p.click('#mixWrite');await tracks(2);
    const written=await arrangement();
    assert.equal(written.tracks[0].notes[0].midi,61);
    assert.deepEqual(written.tracks[0].clips,reused.tracks[0].clips);
    assert.deepEqual(written.tracks[1],reused.tracks[1]);

    // This source is kept only by the project after its History entry
    // was deleted. Smart fix must send the original patch, never the mix.
    await p.click('#mixFiles');
    await p.locator('.mixFile').filter({hasText:imported.title}).locator('.mixSmartFix').click();
    await title('Smart fix');
    const request='Move every other gesture behind a passing freight train.';
    const returned=recording(16000,1,[59,63,66,70,74]);
    await p.evaluate(payload=>window.responseWav=payload,'data:audio/wav;base64,'+returned.toString('base64'));
    await p.fill('.request',request);
    await p.click('#planRequest');
    await p.waitForSelector('#openEdit');
    assert.equal(await p.evaluate(()=>editUploads.length),1);
    const [sent]=await p.evaluate(()=>editUploads);
    assert.equal(sent.input,request);
    assert.ok(sent.audioUrl==='data:audio/wav;base64,'+patch.toString('base64'),'Smart fix must upload the selected project recording byte for byte');
    const result=(await takes())[0];
    assert.notEqual(result.id,first.id);
    await checkFile(p,result,returned);
    await checkFile(p,imported,patch);
    assert.deepEqual(await arrangement(),written);
    await checkFile(p,first,main);
    assert.deepEqual(errors,[]);
    console.log('Project tracks, score gestures, microphone and file splices, previews, undo, reuse, History deletion and exact project Smart fix source passed.');
  }catch(error){
    console.error(await p.locator('body').innerText({timeout:1000}).catch(()=>''),errors);
    throw error;
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
