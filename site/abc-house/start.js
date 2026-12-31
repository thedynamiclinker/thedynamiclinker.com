/* A small local host for the same games that run in Ancestral. */
'use strict';
window.ABCStandalone=true;
(()=>{
  const {base,home,styles,scripts,latest}=ABCBundle;
  const entry=document.querySelector('#entry'),label=document.querySelector('#loading');
  const retry=document.querySelector('#retry');
  retry.onclick=()=>location.reload();
  const store='abc-house.luna.v1.';
  const session=new Map();
  window.FarmLife={
    role:'luna',profile:'luna',names:{luna:'Luna'},keyFor:()=>'luna',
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
  async function getAssets(){
    // A native wrapper can serve the very same two directories from its
    // read-only Android asset loader. Its signed package is the snapshot.
    if(location.origin==='https://appassets.androidplatform.net'){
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
      if(worker&&!registration.active){
        await new Promise(resolve=>{
          function check(){
            if(worker.state==='activated'||worker.state==='redundant'){
              worker.removeEventListener('statechange',check);resolve();
            }
          }
          worker.addEventListener('statechange',check);check();
        });
      }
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
  async function launch(){
    const {files}=await getAssets();
    await Promise.all([...styles,...scripts].filter(key=>files[key]).map(key=>load(key,files[key])));
    await ABCHouse.open();
    const dialog=document.getElementById('abc-house');
    // Some browsers require a tap before they will play Everly's hello.
    // Use the vacant yard control to replay it whenever the child wants.
    const hello=document.createElement('button');
    hello.id='abc-hello';
    hello.setAttribute('aria-label','Hear Everly say hello');
    hello.innerHTML='<svg viewBox="0 0 32 32" width="28" height="28" fill="none" aria-hidden="true"><path d="M3 11h6l8-7v24l-8-7H3Z" fill="currentColor"/><path d="M21 11q5 5 0 10M25 6q10 10 0 20" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
    hello.onclick=()=>ABCHouse.say(['everly','welcome']);
    dialog.querySelector('.abc-top').prepend(hello);
    dialog.querySelector('button:focus')?.blur();
    // There is no enclosing game beneath the standalone yard.
    dialog.addEventListener('cancel',event=>{
      if(dialog.dataset.page==='yard'&&!dialog.querySelector('#abc-cats')){event.preventDefault();event.stopImmediatePropagation();}
    },true);
    dialog.addEventListener('close',()=>ABCHouse.open());
    entry.hidden=true;
  }
  launch().catch(error=>{
    console.warn('ABC House',error.message);
    label.textContent='We couldn’t open the house. Check your connection and try again.';
    retry.hidden=false;
  });
})();
