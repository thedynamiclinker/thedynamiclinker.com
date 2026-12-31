// Send unlabelled PCM through the native bridge and retry the saved recording.
// The score must be derived from audio even when the app is outside its tour.
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openRecorder}=require('./original.cjs');
const Music=require('../web/music.js');
const Tab=require('../web/tab.js');
const near=(x,y)=>assert.ok(Math.abs(x-y)<.001,x+' != '+y);
const note=(midi,i)=>({midi,start:i/2,duration:.49});
for(const shift of [0,1,3,4,5,7,10]){
  const upper=Array.from({length:24},(_,i)=>note([56,61,64][i%3]+shift,i));
  const lower=[37,35,33,30].map((m,i)=>note(m+shift,i));
  const key=Music.signature(upper,lower);
  assert.equal(key.minor,true);
  assert.equal((7*key.fifths+93)%12,(1+shift)%12);
}
assert.deepEqual(Music.signature([58,60,62,63,65,67,69,70].map(note)),{fifths:-2,minor:false});
assert.equal(Music.signature([60,61,62,63,64,65,66,67,68,69,70,71].map(note)).fifths,0);
const octave=Tab.fit([{midi:21,chord:[33],start:1,duration:2}]);
assert.deepEqual(Tab.decode(Tab.encode(octave)),octave);
assert.throws(()=>Tab.decode(Buffer.from([230,33,0,0,0]).toString('base64url')));

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const p=await browser.newPage({viewport:{width:354,height:768},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
  const takes=()=>p.evaluate(()=>JSON.parse(localStorage['tabulate.v1']).takes);
  const tap=id=>p.tap('#'+id);
  const action=name=>p.locator('#body').getByRole('button',{name,exact:true}).click();
  try{
    await openRecorder(p);
    await p.addScriptTag({url:'demo-audio.js'});
    await tap('record');
    await p.evaluate(async()=>{
      const context=new AudioContext();
      const clip=await context.decodeAudioData(Uint8Array.from(atob(moonlightAudio),v=>v.charCodeAt(0)).buffer);
      const data=clip.getChannelData(0);
      tabulateInput('start',clip.sampleRate);
      for(let i=0;i<data.length;i+=4096){
        const pcm=Int16Array.from(data.subarray(i,i+4096),v=>Math.max(-32768,Math.min(32767,Math.round(v*32768))));
        tabulateInput('pcm',btoa(String.fromCharCode(...new Uint8Array(pcm.buffer))));
        if(i<clip.sampleRate*16 && i+4096>=clip.sampleRate*16)await new Promise(done=>setTimeout(done,200));
      }
      await context.close();
    });
    assert.ok(await p.locator('#score .brace').count()>0,'Live preview should detect both hands');
    await tap('record');await p.evaluate(()=>tabulateInput('stop',''));
    await p.waitForSelector('#original[data-saved=yes]');
    const [take]=await takes();
    assert.ok(!take.demo && take.bpm>=33 && take.bpm<=38);
    assert.ok(take.notation.triplets && take.notation.piano && take.notation.minor);
    assert.equal(take.notation.fifths,4);
    const top=take.parts.voice.notes, low=take.parts.guitar.notes;
    assert.deepEqual(top.slice(0,27).map(n=>n.midi),Array(7).fill([56,61,64]).flat().concat([57,61,64,57,61,64]));
    assert.deepEqual(low.slice(0,4).map(n=>[n.midi,...n.chord]),[[37,49],[35,47],[33,45],[30,42]]);
    near(low[1].duration,240/take.bpm);
    near(low[2].duration,120/take.bpm);
    near(top[9].start,low[1].start);
    near(top[21].start,low[2].start);
    assert.ok(Math.abs(top[21].sourceStart-top[21].start)>.15);
    const check=async()=>{
      assert.ok(await p.locator('#score .key-signature[data-fifths="4"]').count()>=4);
      assert.ok(await p.locator('#score .tuplet').count()>=9);
      assert.ok(await p.locator('#score .chord').count()>=4);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    };
    await check();
    await tap('share');await action('Export MusicXML');
    const xml=await p.evaluate(()=>commands.find(v=>v.startsWith('xml:')));
    assert.match(xml,/<fifths>4<\/fifths><mode>minor/);
    assert.match(xml,/<staves>2<\/staves>/);
    assert.match(xml,/<actual-notes>3<\/actual-notes>/);
    assert.match(xml,/<chord\/>/);
    await tap('close');await tap('share');await action('Share a link');
    const hash=await p.evaluate(()=>commands.find(v=>v.startsWith('share:')).split('#')[1]);
    await tap('close');await tap('fix');
    await p.selectOption('#keySignature','-2');
    await p.selectOption('#timingGrid','16');await action('Apply');
    assert.equal(await p.locator('#score .tuplet').count(),0);
    assert.deepEqual((await takes())[0].parts.voice.notes.map(n=>n.midi),top.map(n=>n.midi));
    await tap('fix');await action('Restore original');await check();
    await tap('recheck');await tap('retryPiano');
    await p.waitForFunction(()=>JSON.parse(localStorage['tabulate.v1']).takes.length===2);
    const [copy,orig]=await takes();
    assert.equal(copy.audioId,take.audioId);
    assert.deepEqual(orig.parts,take.parts);
    assert.deepEqual(copy.notation,take.notation);
    await check();
    await p.evaluate(fragment=>location.hash=fragment,hash);
    await p.waitForFunction(()=>document.querySelector('#kind').textContent==='Shared');
    await check();
    await tap('guitarPart');await tap('play');
    await p.waitForSelector('#tone0.playing');await tap('followStop');
    assert.deepEqual(errors,[]);
    console.log('Passed native PCM preview, piano transcription, export, manual changes, audio retry, shared score and playback.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
