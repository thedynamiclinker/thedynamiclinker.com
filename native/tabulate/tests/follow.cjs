// Follow the actual device audio clock and the real piano transcription.
// Playback can move inside the notation pane, never move the reader's page.
'use strict';
const {chromium}=require('playwright');
const path=require('node:path');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const p=await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(12000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const active='#score .tone.playing,#tab .note.playing,#score .current-beat,#sheet [aria-current=true]';
  async function visible(id,at){
    // Tied notes can span multiple systems. Check for a visible notehead,
    // not the bounding box of the whole SVG group.
    await p.waitForFunction(({id,at})=>{
      const note=document.getElementById(id);
      if(!note || !note.classList.contains('playing') || note.getAttribute('aria-current')!=='true')return false;
      const position=document.getElementById('currentNumber').textContent;
      const number=Number(id.replace(/^\D+/,''))+1;
      if(!position.includes(' '+number+' / ') || document.getElementById('playHead').hidden)return false;
      if(at){
        const pos=Number(document.getElementById('seek').value);
        if(pos<at.start-.08 || pos>at.start+at.duration+.08)return false;
      }
      const clip=note.closest('#score,#tab').getBoundingClientRect();
      const mark=note.matches('.tone')?note.querySelector('.current-beat'):note;
      if(!mark)return false;
      const box=mark.getBoundingClientRect();
      const y=(box.top+box.bottom)/2;
      return box.width>0 && box.height>0 && y>clip.top+5 &&
        y<clip.bottom-5 && box.left>=clip.left-1 && box.right<=clip.right+1;
    },{id,at},{timeout:4500});
  }
  async function seek(note){
    await p.evaluate(time=>{
      const slider=document.getElementById('seek');
      slider.value=String(time);
      for(const type of ['input','change'])slider.dispatchEvent(new Event(type,{bubbles:true}));
    },note.start);
  }
  async function stop(button){
    await p.tap(button);
    await p.waitForFunction(s=>!document.querySelector(s) && document.getElementById('playHead').hidden,active);
  }
  try{
    await p.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    await p.tap('#demo');await p.tap('#startDemo');
    await p.locator('#original[data-saved=yes]').waitFor();
    await p.tap('#endTour');
    await p.tap('#voicePart');
    const notes=await p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes[0].parts.voice.notes.map(n=>({
      midi:n.midi,start:n.sourceStart,duration:n.sourceEnd-n.sourceStart
    })));
    const late=notes.findIndex(n=>n.start>30 && n.duration>.5);
    assert.ok(late>20,'Expected the saved demo to contain several systems');
    // Play from far below the first system, then move to the end and back.
    await p.evaluate(()=>{const s=document.getElementById('score');s.scrollTop=s.scrollHeight;});
    await p.tap('#original');
    await visible('tone0',notes[0]);
    const startScroll=await p.locator('#score').evaluate(s=>s.scrollTop);
    const beforeSeek=await p.evaluate(()=>scrollY);
    await seek(notes[late]);
    await visible('tone'+late,notes[late]);
    const endScroll=await p.locator('#score').evaluate(s=>s.scrollTop);
    assert.ok(endScroll>startScroll+100,'Original should advance the notation pane');
    assert.equal(await p.evaluate(()=>scrollY),beforeSeek);
    await seek(notes[0]);await visible('tone0',notes[0]);
    assert.ok((await p.locator('#score').evaluate(s=>s.scrollTop))<endScroll);
    // Looking ahead pauses only the motion. The current note keeps lighting up.
    await p.locator('#score').evaluate(s=>s.scrollTop=s.scrollHeight);
    await p.waitForSelector('#followToggle.paused');
    const manual=await p.locator('#score').evaluate(s=>s.scrollTop);
    await p.waitForFunction(()=>document.querySelector('#score .playing:not(#tone0)'));
    assert.equal(await p.locator('#score').evaluate(s=>s.scrollTop),manual);
    assert.equal(await p.getAttribute('#followToggle','aria-pressed'),'false');
    await p.tap('#followToggle');
    await p.waitForFunction(top=>document.getElementById('score').scrollTop<top-100,manual);
    assert.equal(await p.getAttribute('#followToggle','aria-pressed'),'true');
    await stop('#followStop');
    assert.equal(await p.getAttribute('#original','aria-pressed'),'false');

    // Start score playback at half speed. The written melody
    // should stay visible inside the notation even when the player reads
    // another part of the app. Never pull the viewport or keyboard focus back.
    await p.tap('#speed');await p.tap('#speed');
    await p.tap('#play');
    await p.evaluate(()=>{document.getElementById('settings').focus();scrollTo(0,0);});
    await visible('tone0');
    await visible('tone1');
    assert.deepEqual(await p.evaluate(()=>[scrollY,document.activeElement.id]),[0,'settings']);
    await stop('#play');

    // Transpose the piano line into the six-string range for tab playback.
    await p.tap('#guitarMode');
    if(notes.some(n=>n.midi<40)){
      await p.tap('#fix');
      await p.getByRole('button',{name:'Raise one octave'}).tap();
    }
    await p.tap('#original');await seek(notes[late]);
    await visible('n'+late,notes[late]);
    const tab=await p.locator('#tab').evaluate(s=>({height:s.clientHeight,top:s.scrollTop,total:s.scrollHeight}));
    if(tab.total>tab.height*1.5)assert.ok(tab.top>0,'Long guitar tab should scroll to the later frets');
    await stop('#original');
    await p.tap('#play');await visible('n0');await stop('#play');

    // Deliberately switching it off persists across takes and reloads.
    await p.tap('#original');
    await p.tap('#followToggle');
    assert.equal(await p.getAttribute('#followToggle','aria-pressed'),'false');
    await stop('#followStop');
    await p.reload();
    await p.tap('#voicePart');
    await p.tap('#settings');
    assert.equal(await p.isChecked('#autoFollow'),false);
    await p.tap('#close');
    await p.tap('#original');await seek(notes[late]);
    await p.waitForSelector('#sheet .playing');
    assert.equal(await p.getAttribute('#followToggle','aria-pressed'),'false');
    assert.equal(await p.locator('#score').evaluate(s=>s.scrollTop),0);
    assert.equal(await p.locator('#tab').evaluate(s=>s.scrollTop),0);
    await stop('#followStop');
    await p.tap('#settings');await p.tap('#autoFollow');await p.tap('#close');
    await p.tap('#original');await seek(notes[late]);
    await p.waitForSelector('#playHead:not([hidden])');
    assert.equal(await p.getAttribute('#followToggle','aria-pressed'),'true');
    await p.waitForFunction(()=>document.querySelector('#score').scrollTop>0 || document.querySelector('#tab').scrollTop>0);
    await stop('#original');

    // Project and preview scores share the pane controller. Respect reduced
    // motion immediately, and allow a manual scroll even with that setting.
    await p.emulateMedia({reducedMotion:'reduce'});
    const preview=await p.evaluate(async ({notes,late})=>{
      const tab=document.getElementById('score').hidden;
      const box=document.getElementById(tab?'tab':'score');
      const f=Follow.create({box,notes,tab,local:true,events:[{index:late,start:1,duration:10}]});
      box.scrollTop=0;
      f.update(1);
      const instant=box.scrollTop;
      box.scrollTop=0;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      f.update(2);
      const manual=box.scrollTop;
      const resume=document.querySelector('.resumeScore');
      if(resume)resume.click();
      const resumed=box.scrollTop;
      f.stop();
      return {instant,manual,resumed,clean:!document.querySelector('.resumeScore')};
    },{notes,late});
    assert.ok(preview.instant>0 && preview.manual===0 && preview.resumed===preview.instant && preview.clean);
    assert.deepEqual(errors,[]);
    console.log('Pane-only follow passed original and arranged audio, seek, manual browsing, resume, keyboard focus, preferences and guitar tab.');
  }catch(e){
    console.error(errors,await p.evaluate(s=>({
      mode:document.getElementById('source').textContent,seek:document.getElementById('seek').value,
      screen:scrollY,score:document.getElementById('score').scrollTop,tab:document.getElementById('tab').scrollTop,
      playing:Array.from(document.querySelectorAll(s)).map(n=>n.id)
    }),active));throw e;
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
