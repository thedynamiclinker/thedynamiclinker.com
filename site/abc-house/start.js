/* A small local host for the same games that run in Ancestral. */
'use strict';
window.ABCStandalone=true;
(()=>{
  const {base,home,bts,styles,scripts,latest}=ABCBundle;
  const entry=document.querySelector('#entry'),label=document.querySelector('#loading');
  const retry=document.querySelector('#retry'),resume=document.querySelector('#resume');
  const native=location.origin==='https://appassets.androidplatform.net';
  const ancestral=document.querySelector('#ancestral');
  ancestral.hidden=native;
  retry.onclick=()=>location.reload();
  // A launcher, new tab or outside link has no trusted page to return to.
  // Leave a local landing screen in that case, including when offline.
  function canReturn(){
    if(native||history.length<2)return false;
    const nav=window.navigation;
    const from=nav?nav.entries()[nav.currentEntry.index-1]?.url:document.referrer;
    if(!from)return false;
    const url=new URL(from);
    return url.origin===location.origin&&!/^\/(abc|bts)-house(\/|$)/.test(url.pathname);
  }
  if(canReturn()){
    ancestral.textContent='Back';
    ancestral.onclick=event=>{event.preventDefault();history.back();};
  }
  // Native Back returns false on the landing screen so the host can exit.
  window.handleBack=()=>window.ABCHouse?.back()??false;
  const store=bts?'bts-house.player.v1.':'abc-house.luna.v1.';
  const player=bts?'fan':'luna';
  const session=new Map();
  window.FarmLife={
    role:player,profile:player,names:{[player]:bts?'You':'Luna'},keyFor:()=>player,
    get(key,fallback){
      if(session.has(key))return session.get(key);
      try{return JSON.parse(localStorage.getItem(store+key))??fallback;}
      catch{return fallback;}
    },
    set(key,value){
      session.set(key,value);
      try{localStorage.setItem(store+key,JSON.stringify(value));}
      catch{/* Keep the game usable if persistent storage is unavailable. */}
    }
  };
  window.FarmGame={pause(){},isOpen:()=>false};
  window.FarmFoosball={raceOffer:()=>null};
  window.FarmTogether={active:()=>false,members:()=>[]};
  window.esc=text=>{
    const node=document.createElement('span');node.textContent=String(text);return node.innerHTML;
  };

  async function register(snapshot){
    return navigator.serviceWorker.register(home+'sw.js?set='+snapshot.id,{scope:home,updateViaCache:'none'});
  }
  function waitForWorker(worker,allowWaiting=false){
    return new Promise(resolve=>{
      function check(){
        if(worker.state==='activated'||worker.state==='redundant'||(allowWaiting&&worker.state==='installed')){
          worker.removeEventListener('statechange',check);resolve();
        }
      }
      worker.addEventListener('statechange',check);check();
    });
  }
  function applyUpdate(worker){
    return new Promise((resolve,reject)=>{
      const channel=new MessageChannel();
      const timer=setTimeout(()=>{channel.port1.close();reject(Error('Update timed out'));},10000);
      channel.port1.onmessage=e=>{
        clearTimeout(timer);channel.port1.close();resolve(e.data==='applying');
      };
      worker.postMessage({kind:'abc-apply'},[channel.port2]);
    });
  }
  function setupUpdates(){
    const box=document.querySelector('#abc-update');
    if(!box||bts)return;
    const status=box.querySelector('p'),button=box.querySelector('button');
    if(native){
      const link=box.querySelector('a'),progress=document.createElement('progress');
      progress.max=100;
      progress.setAttribute('aria-label','ABC House download');
      box.append(progress);
      link.hidden=false;
      // A trusted tap on the local link is the only install request. The
      // native host owns the package, release URL, verification and installer.
      link.addEventListener('click',e=>{
        if(link.getAttribute('aria-disabled')==='true')e.preventDefault();
      });
      window.abcUpdateStatus=(phase,version,percent)=>{
        const ready=phase==='ready',downloading=phase==='downloading';
        const busy=downloading||phase==='checking'||phase==='installing';
        const edition=version?'Version '+version:'Update';
        document.body.classList.toggle('abc-update-ready',ready);
        link.setAttribute('aria-disabled',String(busy));
        link.textContent=ready?'Update ABC House':downloading?'Downloading…':
          phase==='checking'?'Checking for updates…':phase==='installing'?'Installing…':'Check for updates';
        progress.hidden=!downloading;
        if(percent>=0)progress.value=percent;
        else progress.removeAttribute('value');
        status.textContent=ready?edition+' is ready.':
          downloading?edition+(percent>=0?' · '+percent+'%':''):
          phase==='current'?'ABC House is up to date.':
          phase==='failed'?'Couldn’t update. Try again later.':'';
      };
      window.abcUpdateStatus('checking','',-1);
      return box;
    }
    if(!('serviceWorker' in navigator))return;
    button.hidden=false;
    button.onclick=async()=>{
      button.disabled=true;
      status.textContent='Checking for updates…';
      try{
        const registration=await register(await latest());
        // A launcher change can share the same game snapshot.
        if(!registration.installing&&!registration.waiting)await registration.update();
        const worker=registration.installing||registration.waiting;
        if(!worker){status.textContent='ABC House is up to date.';return;}
        status.textContent='Preparing games for offline play…';
        await waitForWorker(worker,true);
        if(worker.state==='redundant')throw Error('Incomplete update');
        // A player who resumed during the download can finish playing.
        if(entry.hidden){status.textContent='Update ready. Tap Update ABC House to finish.';return;}
        resume.disabled=true;
        if(worker.state==='installed'&&!await applyUpdate(worker)){
          status.textContent='Close other ABC House windows, then try again.';return;
        }
        await waitForWorker(worker);
        if(worker.state!=='activated')throw Error('Activation failed');
        location.reload();
      }catch{
        status.textContent='Couldn’t update. Check your connection and try again.';
      }finally{button.disabled=false;resume.disabled=false;}
    };
    return box;
  }
  async function getAssets(){
    // A native wrapper can serve the very same two directories from its
    // read-only Android asset loader. Its signed package is the snapshot.
    if(native){
      return {files:Object.fromEntries([...styles,...scripts].map(key=>[key,true]))};
    }
    if(!('serviceWorker' in navigator))return latest();
    const sw=navigator.serviceWorker;
    const controlling=sw.controller?.scriptURL;
    if(controlling&&new URL(controlling).pathname===home+'sw.js'){
      // Start from one known good edition, even when offline. Stage newer
      // assets for activation after the last window closes.
      const running=await fetch(home+'snapshot.json');
      if(running.ok){
        const snapshot=await running.json();
        if(navigator.onLine)latest().then(next=>{
          if(next.id!==snapshot.id)return register(next);
        }).catch(()=>{});
        return snapshot;
      }
    }
    const snapshot=await latest();
    const progress=e=>{
      if(e.data?.kind==='abc-install')label.textContent='Packing games to play offline… '+Math.round(100*e.data.done/e.data.count)+'%';
    };
    sw.addEventListener('message',progress);
    try{
      const registration=await register(snapshot);
      const worker=registration.installing;
      if(worker&&!registration.active)await waitForWorker(worker);
    }catch{/* Private browsers may still play online using integrity-checked scripts. */}
    finally{sw.removeEventListener('message',progress);}
    return snapshot;
  }
  function load(name,hash){
    return new Promise((resolve,reject)=>{
      const css=name.endsWith('.css');
      const node=document.createElement(css?'link':'script');
      if(typeof hash==='string'){
        node.integrity='sha256-'+btoa(hash.match(/../g).map(pair=>String.fromCharCode(parseInt(pair,16))).join(''));
      }
      if(css){node.rel='stylesheet';node.href=base+name;}
      else{node.async=false;node.src=base+name;}
      node.onload=resolve;node.onerror=()=>reject(Error('Could not load '+name));
      document.head.append(node);
    });
  }
  function openHouse(){
    entry.hidden=true;
    ABCHouse.open(bts?'btsHouse':'abcHouse').catch(failed);
  }
  // Keep a single browser Back step inside activities. The house itself
  // remembers the screens, drawings and choices. The yard needs no step.
  function browserBack(dialog){
    const caption=document.getElementById('abc-caption');
    const nested=()=>dialog.open&&(dialog.dataset.page!=='yard'||!caption.hidden||
      document.querySelector('#abc-cats, #abc-sudoku, dialog[open]:not(#abc-house)'));
    let armed=false,clearing=false;
    function sync(){
      if(clearing)return;
      try{
        if(nested()){
          if(!history.state?.houseMenu)history.pushState({houseMenu:true},'');
          armed=true;
        }else if(armed&&history.state?.houseMenu){
          armed=false;clearing=true;history.back();
        }
      }catch{clearing=false;} // Keep the visible controls in restricted browsers.
    }
    window.addEventListener('popstate',event=>{
      if(clearing){clearing=false;sync();return;}
      if(!armed||event.state?.houseMenu)return;
      armed=false;
      if(nested())ABCHouse.back();
      sync();
    });
    const watch=new MutationObserver(sync);
    watch.observe(document.body,{subtree:true,attributeFilter:['open','data-page']});
    watch.observe(dialog,{childList:true}); // Cutie Sort and Cat Sudoku open above the yard.
    watch.observe(caption,{attributeFilter:['hidden']});
  }
  async function launch(){
    // Install the status handler before the async game modules. The Android
    // check can finish while the yard is still loading.
    const updateBox=setupUpdates();
    const {files}=await getAssets();
    const modules=[...styles,...scripts];
    // The Seoul booth links here too. Keep older offline snapshots playable.
    const stage=['abc-angry.css','abc-matter.js','abc-angry-engine.js','abc-angry.js'];
    if(bts&&stage.every(key=>files[key]))modules.push(...stage);
    const sudoku=['abc-sudoku.css','abc-sudoku-engine.js','abc-sudoku.js'];
    // The Android catalog already includes Sudoku. Both web editions load it here.
    if(sudoku.every(key=>files[key]))modules.push(...sudoku.filter(key=>!modules.includes(key)));
    await Promise.all(modules.filter(key=>files[key]).map(key=>load(key,files[key])));
    resume.onclick=openHouse;
    if(updateBox)updateBox.hidden=false;
    openHouse();
    const dialog=document.getElementById('abc-house');
    if(!native)browserBack(dialog);
    dialog.addEventListener('close',()=>{
      if(dialog.open)return;
      entry.hidden=false;resume.hidden=false;
      label.hidden=!native;
      if(native)label.textContent='Press Back or Home to leave.';
      resume.focus({preventScroll:true});
      if(canReturn())history.back();
    });
    // Some browsers require a tap before they will play Everly's hello.
    const hello=document.createElement('button');
    hello.id='abc-hello';
    hello.setAttribute('aria-label',bts?'Hear the band welcome':'Hear Everly say hello');
    hello.innerHTML='<svg viewBox="0 0 32 32" width="28" height="28" fill="none" aria-hidden="true"><path d="M3 11h6l8-7v24l-8-7H3Z" fill="currentColor"/><path d="M21 11q5 5 0 10M25 6q10 10 0 20" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
    hello.onclick=()=>bts?ABCHouse.speak('Welcome to BTS House! Pick a game to play together.'):
      ABCHouse.say(['everly','welcome']);
    dialog.querySelector('#abc-exit').after(hello);
    dialog.querySelector('button:focus')?.blur();
  }
  function failed(error){
    console.warn(document.title,error.message);
    entry.hidden=false;resume.hidden=true;label.hidden=false;
    label.textContent=error.message==='Concert not published yet'?
      'The band is still setting up. Try again in a little while.':
      'We couldn’t open the house. Check your connection and try again.';
    retry.hidden=false;
  }
  launch().catch(failed);
})();
