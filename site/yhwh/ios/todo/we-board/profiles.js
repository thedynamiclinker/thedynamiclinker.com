// Local packing for tools/ios_ci/release.py::profiles_for. The plist preview
// catches selection errors only. The hosted Mac verifies the original files.
'use strict';
(()=>{
  const app=document.getElementById('app'), keyboard=document.getElementById('keyboard');
  const copy=document.getElementById('copy'), note=document.getElementById('status');
  const id='org.weboard.ime', extension=id+'.keyboard';
  let value='', revision=0;

  function status(state,text){
    note.dataset.state=state;
    note.textContent=text;
    copy.disabled=!value;
  }
  function encode(bytes){
    let raw='';
    for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(raw);
  }
  function field(dict,key){
    return Array.from(dict.children).find(n=>n.tagName==='key'&&n.textContent===key)?.nextElementSibling;
  }
  function strings(list){
    if(list?.tagName!=='array')throw Error();
    return Array.from(list.children,n=>{
      if(n.tagName!=='string'||!n.textContent)throw Error();
      return n.textContent;
    }).sort();
  }
  async function read(file,bundle){
    if(!/\.mobileprovision$/i.test(file.name)||file.size>128*1024)throw Error();
    const bytes=new Uint8Array(await file.arrayBuffer());
    const text=new TextDecoder().decode(bytes);
    const xml=text.match(/<plist\b[\s\S]*?<\/plist>/)?.[0];
    if(!xml||xml.includes('<!')||xml.includes('<?'))throw Error();
    const plist=new DOMParser().parseFromString(xml,'application/xml').querySelector('plist > dict');
    const ent=field(plist,'Entitlements');
    const identifier=field(ent,'application-identifier').textContent;
    const team=field(ent,'com.apple.developer.team-identifier').textContent;
    const certs=Array.from(field(plist,'DeveloperCertificates').children,n=>n.textContent.replace(/\s/g,'')).filter(Boolean);
    const devices=strings(field(plist,'ProvisionedDevices'));
    if(!team||identifier!==team+'.'+bundle||!devices.length||!certs.length||
       !strings(field(plist,'Platform')).includes('iOS')||
       field(ent,'get-task-allow')?.tagName!=='false'||
       !strings(field(ent,'com.apple.security.application-groups')).includes('group.'+id)||
       !(Date.parse(field(plist,'ExpirationDate').textContent)>Date.now()))throw Error();
    return {team,certs,devices,data:encode(bytes)};
  }
  async function prepare(){
    const turn=++revision;
    value='';
    if(!app.files.length||!keyboard.files.length)return status('waiting','Choose both profiles to continue.');
    status('checking','Checking both profiles…');
    try{
      const [a,b]=await Promise.all([read(app.files[0],id),read(keyboard.files[0],extension)]);
      if(turn!==revision)return;
      if(a.team!==b.team||JSON.stringify(a.devices)!==JSON.stringify(b.devices)){
        return status('invalid','Both profiles need the same Apple team and the same devices.');
      }
      if(!a.certs.some(cert=>b.certs.includes(cert))){
        return status('invalid','Choose profiles that share the family distribution certificate.');
      }
      const packed=new Blob([JSON.stringify({[id]:a.data,[extension]:b.data})]);
      const stream=packed.stream().pipeThrough(new CompressionStream('gzip'));
      const encoded=encode(new Uint8Array(await new Response(stream).arrayBuffer()));
      if(turn!==revision)return;
      if(encoded.length>48*1024)return status('invalid','This pair is too large for a GitHub secret. Use the Apple team connection.');
      value=encoded;
      status('ready','The app and keyboard match. Ready for the family signer to verify.');
    }catch{
      if(turn===revision)status('invalid','Check the two Ad Hoc files, their App Group and expiry dates. Choose the app first and the keyboard second.');
    }
  }
  app.onchange=keyboard.onchange=prepare;
  copy.onclick=async()=>{
    const turn=revision;
    if(!value)return;
    try{
      await navigator.clipboard.writeText(value);
      if(turn!==revision)return;
      value=app.value=keyboard.value='';
      status('copied','Copied. Paste only into the We Board environment secret.');
    }catch{
      if(turn===revision)status('ready','Allow clipboard access, then tap Copy again.');
    }
  };
  window.addEventListener('pagehide',()=>{
    revision++;
    value=app.value=keyboard.value='';
    status('waiting','Choose both profiles to continue.');
  });
})();
