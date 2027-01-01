// Only unfurl a link from a message the caller can read. Network work runs
// outside the family lock. Never pass the chat request, cookies or referrer.
function publicUrl(raw,base){
  if(!raw||raw.length>2048||/[\x00-\x20\\]/.test(raw))return null;
  try{
    const u=new URL(raw,base);
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>2048)return null;
    // Workers also refuses private DNS targets. Exclude this Worker's own
    // origin zone because it routes same-zone requests directly to origin.
    if(!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(u.hostname)||
       /(?:^|\.)(?:local|internal|lan|localhost|home|arpa|onion|thedynamiclinker\.com|ancestral\.run)$/.test(u.hostname))return null;
    u.hash='';
    return u;
  }catch{return null;}
}
function firstLink(body){
  const m=body.match(/\b(?:https?:\/\/|www\.)[^\s<>"'\x60]+/i);
  if(!m)return null;
  return publicUrl(m[0].replace(/[.,;:!?\]})。，、！？）]+$/u,'').replace(/^http:\/\//i,'https://').replace(/^www\./i,'https://www.'));
}
async function read(url,signal,image=false){
  for(let hop=0;url&&hop<3;hop++){
    const res=await fetch(url.href,{signal,redirect:'manual',headers:{
      Accept:image?'image/jpeg,image/png,image/webp':'text/html,image/jpeg,image/png,image/webp',
      'User-Agent':'Ancestral-LinkPreview/1.0'
    }});
    if([301,302,303,307,308].includes(res.status)){
      void res.body?.cancel();
      url=publicUrl(res.headers.get('location'),url);
      continue;
    }
    const type=res.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const raster=['image/jpeg','image/png','image/webp'].includes(type);
    if(!res.ok||!res.body||!(raster||!image&&type==='text/html')){
      void res.body?.cancel();return null;
    }
    const limit=raster?156000:98304,reader=res.body.getReader(),bytes=new Uint8Array(limit);
    let n=0;
    try{
      while(n<limit){
        const {value,done}=await reader.read();
        if(done)break;
        bytes.set(value.subarray(0,limit-n),n);
        n+=value.length;
      }
    }finally{void reader.cancel().catch(()=>{});}
    if(raster&&n>=limit)return null;
    return {url,type,bytes:bytes.subarray(0,n)};
  }
  return null;
}
function entities(s){
  const names={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  return s.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[a-f\d]{1,6});/gi,(_,key)=>{
    if(key[0]!=='#')return names[key.toLowerCase()];
    const n=Number(key.slice(1).replace(/^x/i,'0x'));
    return n<=0x10ffff?String.fromCodePoint(n):'';
  });
}
function text(s){
  return entities(s||'').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,150);
}
// Extract just plain text and candidate image URLs from a bounded head.
// No remote HTML or executable content ever goes to a phone.
function metadata(bytes){
  const head=new TextDecoder().decode(bytes).split(/<\/head\b|<body\b/i,1)[0];
  const meta=new Map();
  for(const [tag] of head.matchAll(/<(?:meta|link)\s[^<>]{1,4096}>/gi)){
    const a=Object.create(null);
    for(const [,name,d,s,raw] of tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
      a[name.toLowerCase()]=d??s??raw;
    const key=(a.property||a.name||a.rel||'').toLowerCase();
    if(key&&!meta.has(key))meta.set(key,a.content||a.href);
  }
  const title=text(meta.get('og:title')||meta.get('twitter:title')||/<title\b[^>]*>([^<]*)/i.exec(head)?.[1]);
  const images=['og:image:secure_url','og:image','og:image:url','twitter:image','twitter:image:src','image_src','apple-touch-icon','icon']
    .map(k=>meta.get(k)).filter(Boolean).map(entities);
  return {title,site:text(meta.get('og:site_name')).slice(0,60),images:[...new Set(images)]};
}
function rasterUrl(file){
  const {bytes,type}=file;
  let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  const content=btoa(binary);
  if(!(type==='image/jpeg'&&content.startsWith('/9j/')||
       type==='image/png'&&content.startsWith('iVBORw0KGgo')||
       type==='image/webp'&&binary.startsWith('RIFF')&&binary.slice(8,12)==='WEBP'))return null;
  return 'data:'+type+';base64,'+content;
}
async function load(url){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),5200);
  try{
    const page=await read(url,ctrl.signal);
    if(!page)return {};
    if(page.type!=='text/html')return {image:rasterUrl(page)};
    const {title,site,images}=metadata(page.bytes),result={title,site};
    for(const raw of images.slice(0,2)){
      try{
        const file=await read(publicUrl(raw,page.url),ctrl.signal,true);
        if(!file)continue;
        const image=rasterUrl(file);
        if(!image)continue;
        result.image=image;
        break;
      }catch{}
    }
    return result;
  }catch{return {};}
  finally{clearTimeout(timer);}
}
export async function previewFor(family,self,body){
  const url=firstLink(body);
  if(!url)return {};
  const cache=family.linkCards??=new Map(),now=Date.now();
  const hit=cache.get(url.href);
  if(hit?.until>now)return hit.value;
  const rates=family.linkRates??=new Map();
  const recent=(rates.get(self)||[]).filter(t=>t>now-60000);
  if(recent.length>=24)return {};
  rates.set(self,[...recent,now]);
  if(cache.size>=32)cache.delete(cache.keys().next().value);
  const value=load(url);
  cache.set(url.href,{value,until:now+900000});
  return value;
}
