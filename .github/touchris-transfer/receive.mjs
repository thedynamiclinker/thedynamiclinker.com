// Ephemeral write-only inbox. No binding to any signed build or signing namespace.
const reply = (status,body=null)=>new Response(body,{status,headers:{"Cache-Control":"private, no-store","Content-Type":"text/plain"}});
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if (url.href!==env.URL || Date.now()>=Number(env.UNTIL)) return reply(404);
    if (request.method==="GET") return reply(200,env.CERT);
    if (request.method!=="POST") return reply(405);
    const proof=request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    if (!proof) return reply(403);
    const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(proof)));
    if (Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==env.PROOF) return reply(403);
    if (request.headers.get('Content-Type')!=="application/pkcs7-mime") return reply(415);
    const size=Number(request.headers.get("Content-Length"));
    if (!(size>1000 && size<16000)) return reply(413);
    const sealed=await request.arrayBuffer();
    if (sealed.byteLength!==size) return reply(400);
    if (await env.ONE.get("delivery")) return reply(409);
    await env.ONE.put("delivery",JSON.stringify({payload:btoa(String.fromCharCode(...new Uint8Array(sealed)))}),{expirationTtl:600});
    return reply(201);
  }
}
