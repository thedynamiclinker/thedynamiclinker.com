/* The app and worker agree on a single snapshot of the published ABC files.
   The rest of Ancestral, including photos, is never added to this cache. */
'use strict';
self.ABCBundle=(()=>{
  // Both a document and its scoped worker use their own location, never
  // the base URL of the shared Ancestral assets.
  const bts=self.location.pathname.startsWith('/bts-house/');
  const base='/yhwh/ios/ancestral/',home=bts?'/bts-house/':'/abc-house/';
  const styles=['house','puppies','build','cats','duel','porch','dress','picnic','music','garden','discover','family-art','family','scripts']
    .map(name=>'abc-'+name+'.css');
  // The avatar presets supply Luna's colors and FarmArt supplies the block brush.
  const scripts=['farm-age.js','avatar.js','farm-art.js',...[
    'cards','build','cats-engine','cats-art','cats','puppies','play','traditional',
    'alphabet','korean','band','duel','porch','dress','picnic','music','garden','family-art','family','scripts','house'
  ].map(name=>'abc-'+name+'.js')];
  if(!bts)scripts.unshift('lutube/parent-voices.js');
  const fonts=['Jersey10-Regular.ttf','Nunito-Bold.woff',...[
    'Alphabet','Hebrew','Phoenician','Practice','Traditional','Hangul','World','Proto'
  ].map(n=>'Ancestral-'+n+'.woff')].map(file=>'fonts/'+file);
  const voices=['celebrate','directions','english','everly','mandarin','pup-voice','family-voice']
    .map(name=>'abc-'+name+'.js');
  const artwork=[
    ...['friends','hop','icons','meadow','pig','wave','words','yard'].map(name=>'art/abc-'+name+'.webp'),
    ...['baby','blue-pup','blue','collie','cow','dachshund','dalmatian','duck','floppy','kelpie',
      'labrador','lamb','pig','pointy','pomeranian','poodle','red-pup','red','sheep','terrier']
      .map(name=>'art/pup-'+name+'.webp')
  ];
  const allowed=path=>scripts.includes(path)||fonts.includes(path)||
    /^abc-[a-z0-9-]+\.(?:css|js)$/.test(path)||/^art\/(?:abc|pup)-[a-z0-9-]+\.webp$/.test(path);
  async function sha(bytes){
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function latest(){
    const response=await fetch(base+'coo-release.json',{cache:'no-store',redirect:'error'});
    if(!response.ok)throw Error('No release available');
    const {webAssets}=await response.json();
    const files={};
    for(const path of Object.keys(webAssets).filter(allowed).sort()){
      const digest=webAssets[path];
      if(!/^[0-9a-f]{64}$/.test(digest))throw Error('Invalid asset digest');
      files[path]=digest;
    }
    // A deployment can still be serving the previous complete edition while
    // the family game and its new narration travel through the two publishers.
    const family=/^abc-(?:family|discover)/;
    const hasFamily=Object.keys(files).some(path=>family.test(path));
    const concert=['abc-korean.js','abc-band.js','fonts/Ancestral-Hangul.woff'];
    const hasConcert=concert.some(path=>files[path]);
    if(bts&&!hasConcert)throw Error('Concert not published yet');
    // A snapshot must contain the complete writing room or predate it.
    const writing=['abc-scripts.css','abc-scripts.js','fonts/Ancestral-World.woff','fonts/Ancestral-Proto.woff'];
    const hasWriting=writing.some(path=>files[path]);
    for(const path of [...styles,...scripts,...fonts,...voices,...artwork]){
      if(path==='lutube/parent-voices.js'&&!files[path])continue;
      if(!hasConcert&&concert.includes(path))continue;
      if(!hasWriting&&writing.includes(path))continue;
      if(!files[path]&&(hasFamily||!family.test(path)))throw Error('Missing '+path);
    }
    const id=await sha(new TextEncoder().encode(JSON.stringify(files)));
    return {id,files};
  }
  return {base,home,bts,styles,scripts,latest,sha};
})();
