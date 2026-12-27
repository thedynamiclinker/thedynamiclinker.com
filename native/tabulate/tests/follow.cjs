// Follow the actual device audio clock and the real piano transcription.
// Check visibility inside the notation pane *and* on the phone screen.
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
      const tabs=document.getElementById('workspaces').getBoundingClientRect();
      const mark=note.matches('.tone')?note.querySelector('.current-beat'):note;
      if(!mark)return false;
      const box=mark.getBoundingClientRect();
      const y=(box.top+box.bottom)/2;
      return box.width>0 && box.height>0 && y>Math.max(tabs.bottom,clip.top)+5 &&
        y<Math.min(innerHeight,clip.bottom)-5 && box.left>=clip.left-1 && box.right<=clip.right+1;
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
    const {notes}=await p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes[0]);
    const late=notes.findIndex(n=>n.start>30 && n.duration>.5);
    assert.ok(late>20,'Expected the saved demo to contain several systems');
    // Play from far below the first system, then move to the end and back.
    await p.evaluate(()=>{const s=document.getElementById('score');s.scrollTop=s.scrollHeight;});
    await p.tap('#original');
    await visible('tone0',notes[0]);
    const startScroll=await p.locator('#score').evaluate(s=>s.scrollTop);
    await seek(notes[late]);
    await visible('tone'+late,notes[late]);
    const endScroll=await p.locator('#score').evaluate(s=>s.scrollTop);
    assert.ok(endScroll>startScroll+100,'Original should advance the notation pane');
    await seek(notes[0]);await visible('tone0',notes[0]);
    assert.ok((await p.locator('#score').evaluate(s=>s.scrollTop))<endScroll);
    await stop('#followStop');
    assert.equal(await p.getAttribute('#original','aria-pressed'),'false');

    // Start a style with accompaniment at half speed. The written melody
    // should stay in focus even when the player moves the viewport away.
    await p.tap('#speed');await p.tap('#speed');
    await p.tap('#instrument');await p.tap('[data-instrument=chamber]');
    await p.evaluate(()=>scrollTo(0,0));
    await visible('tone0');
    await visible('tone1');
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
    assert.deepEqual(errors,[]);
    console.log('Followed original and arranged audio, seek in both directions, half speed, page and score scrolling, guitar tab and stop.');
  }catch(e){
    console.error(errors,await p.evaluate(s=>({
      mode:document.getElementById('source').textContent,seek:document.getElementById('seek').value,
      screen:scrollY,score:document.getElementById('score').scrollTop,tab:document.getElementById('tab').scrollTop,
      playing:Array.from(document.querySelectorAll(s)).map(n=>n.id)
    }),active));throw e;
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
