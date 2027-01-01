// Public assets and fixed-town weather only. No household storage,
// invitations, payments or live players.
import {weather} from './weather.mjs';
const file=/^\/(?:(?:app|homestead|browser-bridge|desktop)\.js|(?:handoff|homestead|desktop|farm-bts-ideas)\.css|manifest\.webmanifest|ancestral-checkpoint\.json|(?:apple-touch-icon|icon-192|icon-512)\.png|art\/[\w.-]+\.png|fonts\/[\w.-]+\.(?:woff2?|ttf|txt))$/;
const gameMedia=/^\/(?:six-music\/[a-z-]+\.opus|art\/(?:abc|pup|puppy-love|manila-folder|six|side-b|sunrise)-[\w-]+\.webp)$/;
const historyDog=/^\/art\/(?:dog-[a-z-]+|dynasty-[0-8])\.webp$/;
const creatorPoster=/^\/art\/creator-(?:(?:chandelier|church)-[123]|milk-honey-[1234]|100-years-[12]|bound-2-1|elastic-heart-[12]|gods-perspective-1|milkshake-[12]|my-eyes-1)\.webp$/;
const creatorFilms=[
  'https://ld0.org/ancestral/tubes/v4/Chandelier-Yahweh.mp4',
  'https://ld0.org/ancestral/tubes/v5/Chandelier-Yahweh-V2.mp4',
  'https://ld0.org/ancestral/tubes/v12/Chandelier-Yahweh-V3.mp4',
  'https://ld0.org/ancestral/tubes/v4/Take-Me-to-Church-Yahweh.mp4',
  'https://ld0.org/ancestral/tubes/v5/Take-Me-to-Church-Yahweh-V2.mp4',
  'https://ld0.org/ancestral/tubes/v12/Take-Me-to-Church-Yahweh-V3.mp4',
  'https://ld0.org/ancestral/tubes/v6/Bound-2-Yahweh.mp4',
  'https://ld0.org/ancestral/tubes/v7/100-Years-Yahweh.mp4',
  'https://ld0.org/ancestral/tubes/v15/100-Years-Yahweh-V2.mp4',
  'https://ld0.org/ancestral/tubes/v7/Milk-and-Honey-Yahweh.mp4',
  'https://ld0.org/ancestral/tubes/v15/Milk-and-Honey-Yahweh-V2.mp4',
  'https://ld0.org/ancestral/tubes/v19/Milk-and-Honey-Yahweh-V3.mp4',
  'https://ld0.org/ancestral/tubes/v20/Milk-and-Honey-Yahweh-V4.mp4',
  'https://ld0.org/ancestral/tubes/v8/Elastic-Heart-Yahweh.mp4',
  'https://ld0.org/ancestral/tubes/v11/Elastic-Heart-YHWH-Abraham-V2.mp4',
  'https://ld0.org/ancestral/tubes/v9/From-Gods-Perspective-YHWH.mp4',
  'https://ld0.org/ancestral/tubes/v10/I-Drink-Your-Milkshake-YHWH.mp4',
  'https://ld0.org/ancestral/tubes/v16/I-Drink-Your-Milkshake-YHWH-V2.mp4',
  'https://ld0.org/ancestral/tubes/v14/My-Eyes.mp4'
].join(' ');
const security={
  'Cache-Control':'no-cache, must-revalidate',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; manifest-src 'self'; media-src 'self' blob: https://raw.githubusercontent.com/new-human-shell/yhwh-el/ "+creatorFilms+"; connect-src https://ancestral.run/ancestral-checkpoint.json https://ancestral.run/weather/; frame-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; worker-src blob:",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(), bluetooth=()',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow'
};
// The public game requests the same six tracks as the native media bridge.
// Resolve only literal soundtrack URLs. Do not forward player headers, URLs
// or credentials. A single byte range supports mobile seeking.
async function soundtrack(request,index){
  const headers=new Headers();
  const range=request.headers.get('Range');
  if(range&&/^bytes=(?:\d{1,10}-\d{0,10}|-\d{1,10})$/.test(range))headers.set('Range',range);
  let res;
  try{
    res=await fetch('https://thedynamiclinker.com/bts-house/score/v1/'+index+'.mp3',{
      method:request.method,redirect:'manual',headers
    });
  }catch{return new Response(null,{status:502});}
  if(res.status===416)return new Response(null,{status:416});
  if(![200,206].includes(res.status)||!/^audio\/mpeg(?:;|$)/i.test(res.headers.get('Content-Type')||''))
    return new Response(null,{status:502});
  const out=new Headers(security);
  out.set('Content-Type','audio/mpeg');
  out.set('Cache-Control','public, max-age=86400');
  for(const field of ['Content-Length','Content-Range','Accept-Ranges','ETag'])
    if(res.headers.has(field))out.set(field,res.headers.get(field));
  return new Response(request.method==='HEAD'?null:res.body,{status:res.status,headers:out});
}
export async function explore(request,assets) {
  const url=new URL(request.url);
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  if(url.protocol!=='https:')return Response.redirect('https://ancestral.run/',308);
  let path=url.pathname;
  const music=!url.search&&/^\/bts-score\/([0-5])\.mp3$/.exec(path);
  if(music)return soundtrack(request,music[1]);
  if(request.method==='GET'&&!url.search&&/^\/weather\/[a-z]{3,16}$/.test(path)){
    return weather(new Request('https://ancestral.run'+path));
  }
  if(path==='/index.html')path='/';
  if(path!=='/'&&!file.test(path)&&!gameMedia.test(path)&&!historyDog.test(path)&&!creatorPoster.test(path))return new Response(null,{status:404});
  // Always start with an empty request. Never carry a cookie, a token or
  // query string from a visitor into the asset selector.
  const src=new URL('/yhwh/ios/ancestral'+path,'https://thedynamiclinker.com');
  const asset=await assets.fetch(new Request(src,{method:request.method}));
  if(asset.status!==200)return new Response(null,{status:404});
  const headers=new Headers(security);
  headers.set('Content-Type',asset.headers.get('Content-Type')||'application/octet-stream');
  return new Response(request.method==='HEAD'?null:asset.body,{headers});
}
