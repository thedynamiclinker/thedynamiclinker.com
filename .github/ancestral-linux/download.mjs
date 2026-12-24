import manifest from "./manifest.json";
const prefix = "/yhwh/linux/ancestral/";
const privateHeaders = { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" };
const label = { gui: "Electron desktop · AppImage", tty: "C terminal · tar.gz" };

export default {
  async fetch(request, env, ctx) {
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, {status:405,headers:{Allow:"GET, HEAD"}});
    const url = new URL(request.url);
    if (!url.pathname.startsWith(prefix)) return new Response(null,{status:404});
    const path = url.pathname.slice(prefix.length);
    if (!path) {
      const links = Object.values(manifest).map(f => `<li><a href="./${f.name}">${label[f.type]}</a> · ${Math.ceil(f.size / 1048576)} MB</li>`).join("");
      const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ancestral for Linux</title><style>body{background:#f7e7bc;color:#453323;font:1.2rem/1.55 Georgia,serif;max-width:38rem;margin:9vh auto;padding:1.4rem}h1{color:#345038}a{color:#254827}li{margin:.8rem 0}</style><h1>Ancestral for Linux</h1><p>Choose a download for x86-64 Linux. Both open the same homestead.</p><ul>${links}</ul><p>Make the AppImage executable and open it, or extract the terminal download and run <code>./ancestral</code>.</p><p><a href="./SHA256SUMS">SHA-256 checksums</a> · <a href="/yhwh/android/mobile/">Android downloads</a></p></html>`;
      return new Response(request.method==="HEAD"?null:html,{headers:{...privateHeaders,"Content-Type":"text/html; charset=utf-8"}});
    }
    if (path === "SHA256SUMS") return new Response(request.method==="HEAD"?null:Object.values(manifest).map(f=>`${f.sha}  ${f.name}\n`).join(""),{headers:{...privateHeaders,"Content-Type":"text/plain"}});
    const f = Object.values(manifest).find(item => item.name === path);
    if (!f) return new Response(null,{status:404,headers:privateHeaders});
    const headers = {...privateHeaders,"Content-Type":"application/octet-stream","Content-Disposition":`attachment; filename="${f.name}"`,"Accept-Ranges":"bytes","ETag":`"${f.sha}"`};
    let start=0, end=f.size-1, status=200;
    const range=request.headers.get("Range");
    if (range && (!request.headers.has("If-Range") || request.headers.get("If-Range")===headers.ETag)) {
      const m=/^bytes=(\d*)-(\d*)$/.exec(range);
      if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{"Content-Range":`bytes */${f.size}`}});
      if(m[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
      else start=Math.max(0,f.size-Number(m[2]));
      if(start>end||start<0)return new Response(null,{status:416,headers:{"Content-Range":`bytes */${f.size}`}});
      status=206;headers["Content-Range"]=`bytes ${start}-${end}/${f.size}`;
    }
    headers["Content-Length"]=String(end-start+1);
    if(request.method==="HEAD")return new Response(null,{status,headers});
    const stream=new FixedLengthStream(end-start+1);
    const writer=stream.writable.getWriter();
    ctx.waitUntil((async()=>{
      try {
        for(let pos=start;pos<=end;){
          const i=Math.floor(pos/f.chunkSize), base=i*f.chunkSize;
          const chunk=await env.FILES.fetch(new Request(new URL(`/chunks/${f.type}-${i}.bin`,url.origin)));
          if(!chunk.ok)throw Error("Missing release chunk");
          const bytes=new Uint8Array(await chunk.arrayBuffer());
          if(bytes.length!==Math.min(f.chunkSize,f.size-base))throw Error("Incorrect chunk size");
          const stop=Math.min(end+1,base+bytes.length);
          await writer.write(bytes.subarray(pos-base,stop-base));pos=stop;
        }
        await writer.close();
      } catch(e){await writer.abort(e);}
    })());
    return new Response(stream.readable,{status,headers});
  }
}
