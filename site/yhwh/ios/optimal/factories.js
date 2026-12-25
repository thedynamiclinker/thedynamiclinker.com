'use strict';
const Factories=(()=>{
 const rows=[
   ["matex", "Matex", "Karur, Tamil Nadu, India", "info@matexexports.com", "wrap", "Makes cotton Jacquard baby wraps and carriers. Ask for a custom sample and minimum order.", "https://matexexport.com/contact/"],
   ["velora", "Velorafabric", "Shengzhou, Zhejiang, China", "warren@velorafabric.com", "mill", "Weaves apparel Jacquard from artwork. Custom sampling starts at 5 metres.", "https://velorafabric.com/"],
   ["lenny", "LennyLamb", "Kłudzice, Poland", "contact@lennylamb.com", "wrap", "Makes Jacquard baby wraps and takes wholesale inquiries. Check if they can weave your artwork.", "https://en.lennylamb.com/baby-sling-wholesale"],
   ["jacquard", "Jacquard Works", "Jiaxing, Zhejiang, China", "contact@jacquardworks.com", "mill", "Accepts sketches and AI artwork for small runs. Sample yardage is available on request.", "https://jacquardworks.com/pages/contact"],
   ["ee", "EE Exclusives", "Heeze, Netherlands", "exclusives@eelabels.nl", "mill", "Custom Jacquard samples on stock warps. A good place to ask for a woven proof of the picture.", "https://www.ee-exclusives.com/contact/"],
   ["vanamo", "Vanamo · Liinalapsi", "Turku, Finland", "niina@liinalapsi.fi", "wrap", "Custom wrap runs can start at 6–8 wraps with stock yarns. Ask if they can use a new motif.", "https://wearababy.com/page/45/custom-made-vanamo"],
   ["qifu", "Zhejiang Zhongcai · Qifu Textile", "Shaoxing, Zhejiang, China", "textile430@qifu2023.com", "mill", "Develops woven Jacquard fabrics from references. Offers sampling and cotton options.", "https://qifu2023.com/contact/"],
   ["joy", "Joy & Joe", "St Helens, England, UK", "info@joyandjoebaby.co.uk", "wrap", "Wrap brand with experience in double weave and sateen Jacquard. Ask if weaving commissions are open.", "https://www.joyandjoebaby.com/contact-us.html"],
   ["cedl", "CEDL", "Shanghai, China", "hello@cedlfabric.com", "supplier", "Fabric supplier with custom patterns and material samples. Ask about Jacquard development.", "https://en.cedlfabric.com/contact_us.html"],
   ["ferguson", "Ferguson’s Irish Linen", "Banbridge, Northern Ireland, UK", "info@fergusonsirishlinen.com", "mill", "Bespoke linen and damask weaving. Accepts TIFF artwork for design review.", "https://fergusonsirishlinen.com/pages/bespoke-services"]
 ];
 const labels={wrap:'Wrap maker',mill:'Weaving mill',supplier:'Fabric supplier'};
 const contacts=rows.map(([id,name,place,email,type,description,url])=>({id,name,place,email,type,description,url}));
 const chosen=new Set();
 const selected=()=>contacts.filter(m=>chosen.has(m.id));
 const recipients=()=>selected().map(m=>m.email).join(', ');
 function mount(container,foot,back,esc){
   let expanded=false;
   const shown=()=>contacts.filter((c,i)=>i<5||expanded||chosen.has(c.id));
   container.innerHTML=`<section class="factory-list">
      <h1>Choose factories</h1>
      <p>Pick any combination, then paste into Gmail’s To, Cc or Bcc field. Bcc keeps addresses private.</p>
      <div class="mill-tools"><button data-mill="more" aria-controls="mill-results">Add more</button><button class="link" data-mill="all">Select shown</button><button class="link" data-mill="clear">Clear all</button></div>
      <div id="mill-results"></div>
      <p class="gfootnote">Contact locations and public sales emails were checked in December 2026. Confirm custom sampling, prices and pocket weave with each supplier.</p></section>`;
   foot.innerHTML=`<div class="factory-actions">
     <div role="status" aria-live="polite" id="mill-status"></div>
     <textarea readonly rows="2" id="mill-text" placeholder="Select one or more contacts" aria-label="Comma-separated Gmail recipients"></textarea>
     <div class="gpair"><button data-mill="return">Back</button><button data-mill="copy" class="primary">Copy for Gmail</button></div></div>`;
   const root=container.firstElementChild,panel=foot.firstElementChild;
   const result=root.querySelector('#mill-results'),status=panel.querySelector('#mill-status'),clipboard=panel.querySelector('#mill-text');
   const copy=panel.querySelector('[data-mill="copy"]');
   function update(){
     const count=selected().length;
     clipboard.value=recipients();copy.disabled=count===0;
     status.textContent=count===1?'1 address selected':`${count} addresses selected`;
     const more=root.querySelector('[data-mill="more"]');
     more.textContent=expanded?'Show fewer':'Add more';
     more.setAttribute('aria-expanded',String(expanded));
     more.disabled=!expanded&&shown().length===contacts.length;
     root.querySelector('[data-mill="all"]').disabled=shown().every(c=>chosen.has(c.id));
     root.querySelector('[data-mill="clear"]').disabled=!count;
     for(const box of result.querySelectorAll('input')){
       box.checked=chosen.has(box.value);box.closest('.mill-entry').classList.toggle('picked',box.checked);
     }
   }
   function render(){
     result.innerHTML=shown().map(m=>`<div class="mill-entry">
       <label><input type="checkbox" value="${m.id}" aria-label="${esc(m.name)}"><span>
       <strong>${esc(m.name)}</strong><small>${esc(m.place)}</small>
       <span class="mill-address">${esc(m.email)}</span><span class="mill-detail">${esc(m.description)}</span>
       </span></label><div class="mill-type">${labels[m.type]}<button data-site="${m.id}" class="link" aria-label="${esc(m.name)} website">Website ↗</button></div></div>`).join('');
     update();
   }
   result.onchange=e=>{
     const box=e.target;if(box.type!=='checkbox')return;
     if(box.checked)chosen.add(box.value);else chosen.delete(box.value);
     if(!expanded&&!box.checked)render();else update();
   };
   root.onclick=e=>{
     const b=e.target.closest('button');if(!b)return;
     if(b.dataset.mill==='more'){expanded=!expanded;render();return}
     if(b.dataset.site){
       const m=contacts.find(q=>q.id===b.dataset.site);
       if(window.Native)Native.reference('mill-'+m.id);else window.open(m.url,'_blank','noopener,noreferrer');
       return;
     }
     if(b.dataset.mill==='all')shown().forEach(m=>chosen.add(m.id));
     if(b.dataset.mill==='clear'){chosen.clear();render();return}
     update();
   };
   panel.querySelector('[data-mill="return"]').onclick=back;
   copy.onclick=async()=>{
     const text=recipients(),n=selected().length;if(!n)return;
     let ok=false;
     try{
       if(window.Native?.copyRecipients)ok=Native.copyRecipients(text);
       else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);ok=true}
     }catch{}
     if(!ok){
       clipboard.focus();clipboard.select();
       try{ok=document.execCommand('copy')}catch{}
     }
     if(clipboard.value!==text)return;
     status.textContent=ok?(n===1?'Copied 1 address':`Copied ${n} addresses`)+' · Paste in Gmail':'Select Copy, then paste in Gmail.';
   };
   render();
 }
 return {mount};
})();
