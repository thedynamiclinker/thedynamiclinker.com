// Walk the on-device tour like a new user, including a detour into History.
const {chromium}=require('playwright');
const assert=require('assert/strict'), path=require('path'),{pathToFileURL}=require('url');
const url=pathToFileURL(path.resolve(__dirname,'../web/index.html')).href;
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const p=await browser.newPage({viewport:{width:320,height:568},hasTouch:true,isMobile:true});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(15000);
  const click=id=>p.click('#'+id), next=()=>click('tourNext'), act=()=>click('tourAction');
  const takes=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes);
  const shoot=async name=>{
    if(process.env.PICTURES)await p.screenshot({path:process.env.PICTURES+'/tour-'+name+'.png'});
  };
  const check=async (step,target)=>{
    if(target)await p.locator(target+'.tourTarget').waitFor();
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await p.textContent('#tourStep'),step+' / 12');
    const result=await p.evaluate(selector=>{
      const bounds=id=>document.querySelector(id).getBoundingClientRect();
      const card=bounds('#tour');
      const check=id=>{
        const n=document.querySelector(id), b=bounds(id);
        return n.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
      };
      return {
        fits:card.top>0 && card.bottom<=innerHeight && card.left>=0 && card.right<=innerWidth &&
          document.documentElement.scrollWidth<=innerWidth,
        buttons:['#tourMore','#endTour','#tourBack','#tourAction','#tourNext'].every(check),
        panel:document.querySelector('#shade').hidden || bounds('#panel').bottom<=card.top,
        target:!selector || check(selector)
      };
    },target);
    assert.deepEqual(result,{fits:true,buttons:true,panel:true,target:true},'Guidance should stay visible with '+target);
  };
  try{
    await p.goto(url);await click('settings');await p.selectOption('#guideLanguage','en-zh');await click('close');
    await click('demo');await click('startDemo');await p.locator('#original[data-saved=yes]').waitFor();
    await check(1,'#original');await shoot('start');
    await p.evaluate(()=>scrollTo(0,0));await check(1);
    await click('tourMore');assert.equal(await p.isVisible('#tourDetail'),true);
    await p.evaluate(()=>scrollTo(0,document.body.scrollHeight));await check(1);
    await click('tourMore');await click('takes');await check(1,'#studioTab');
    await act();await check(1,'#original');
    await act();await p.waitForSelector('#playHead:not([hidden])');
    await p.waitForFunction(()=>{
      const mark=document.querySelector('#score .current-beat');
      if(!mark)return false;
      const b=mark.getBoundingClientRect();
      return b.top>=document.querySelector('#workspaces').getBoundingClientRect().bottom &&
        b.bottom<=document.querySelector('#tour').getBoundingClientRect().top;
    });
    await shoot('playing');
    await next();await check(2,'#play');await next();await act();await check(3,'#score');
    await next();await check(4,'#tone0');await act();await check(4,'#body select');
    await click('tourMore');await check(4,'#body select');await shoot('edit');
    const original=(await takes())[0];
    await p.getByLabel(/^Pitch/).selectOption(String(original.parts.voice.notes[0].midi+1));
    await check(4,'#body .primary');await act();await check(4,'#play');
    assert.equal((await takes())[0].parts.voice.notes[0].midi,original.parts.voice.notes[0].midi+1);
    await next();await act();await check(5,'#body .primary');
    await click('tourBack');await check(4,'#tone0');
    await next();await next();await act();await check(6,'#body > label select');
    await next();await act();await check(7,'#body .request');
    await next();await act();await check(8,'#historyContent');
    await next();await act();await check(9,'#body button');
    await next();await act();await check(10,'#historyContent .take-star');
    await p.fill('#takeSearch','nothing here');await check(10,'#takeSearch');
    await act();await check(10,'#historyContent .take-star');
    await act();await check(10,'#historyContent .take-project');
    await act();await check(10,'#historyContent .take-versions');await shoot('history');
    assert.ok((await takes())[0].star && (await takes())[0].project);
    await next();await check(11,'#mixed');await act();await check(11,'#partSetup');
    await act();await check(11,'#partCount');await shoot('parts');
    assert.equal(await p.inputValue('#partCount'),'0');
    await p.selectOption('#partCount','2');await check(11,'#hint0');
    await act();
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem('tabulate.v1')).takes.length===2,null,{timeout:60000});
    const [variant,first]=await takes();
    assert.equal(variant.audioId,first.audioId);
    assert.notEqual(variant.id,first.id);
    if(variant.parts)await check(11,'#parts');
    else await check(11,'#recheck');
    await next();await check(12,'#record');
    await p.setViewportSize({width:768,height:1024});await check(12);
    await shoot('tablet');await next();
    assert.equal(await p.isVisible('#tour'),false);
    assert.equal(await p.locator('.tourTarget').count(),0);
    assert.equal(await p.evaluate(()=>Tour.inset()),0);
    assert.deepEqual(errors,[]);
    console.log('Passed all 12 guided steps on a narrow bilingual screen, follow, dialog edits, History, retry and completion.');
  }catch(e){
    console.error(e,errors,(await p.locator('body').innerText()).slice(-650));
    await shoot('failure');process.exitCode=1;
  }finally{await browser.close();}
})();
