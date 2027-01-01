// The registrar and application may be in different Cloudflare accounts.
// Keep a single account store, including for existing mobile installations.
const home = 'https://gostrokeyourself.com';
const backend = 'https://stroke.thedynamiclinker.com';
const deny = status => new Response(null,{status,headers:{'Cache-Control':'no-store'}});
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.host !== 'gostrokeyourself.com') return deny(404);
    if (url.origin !== home) {
      if (request.method !== 'GET') return deny(403);
      url.protocol = 'https:';
      return Response.redirect(url.href,308);
    }
    const {pathname,search} = url;
    const api = pathname.startsWith('/api/');
    const write = request.method === 'POST';
    if (!['GET','HEAD'].includes(request.method) && !(api && write)) return deny(405);
    const origin = request.headers.get('Origin');
    const headers = new Headers();
    if (api) {
      if (pathname === '/api/billing/webhook') {
        if (!write) return deny(405);
        headers.set('Stripe-Signature',request.headers.get('Stripe-Signature') || '');
      } else {
        const site = request.headers.get('Sec-Fetch-Site');
        if ((write || origin) && origin !== home || site && !['same-origin','none'].includes(site))
          return deny(403);
        if (write && env.GSY_LIMIT) {
          const key = request.headers.get('CF-Connecting-IP') || 'unknown';
          if (!(await env.GSY_LIMIT.limit({key})).success)
            return Response.json({error:'rate_limited'}, {status:429,headers:{'Cache-Control':'no-store'}});
        }
        const cookie = (request.headers.get('Cookie') || '').split(';').map(s=>s.trim())
          .filter(s=>/^__Host-gsy=[a-f0-9]{64}$/.test(s));
        if (cookie.length === 1) headers.set('Cookie',cookie[0]);
        if (origin) headers.set('Origin',backend);
        headers.set('X-GSY-Public-Host', 'gostrokeyourself.com');
      }
      if (write) headers.set('Content-Type', request.headers.get('Content-Type') || '');
    }
    // Assign the hostname on the parsed URL. Even a double slash in the path
    // can never send credentials to another destination.
    url.host = new URL(backend).host;
    url.search = api ? '' : search;
    const result = await fetch(url, {method:request.method,headers,redirect:'manual',body:write?request.body:null});
    if (result.status>=300 && result.status<400) {
      const target = new URL(result.headers.get('Location') || '/',url);
      if (api || target.origin!==backend) return deny(502);
      target.host = new URL(home).host;
      return Response.redirect(target.href,result.status);
    }
    if (result.headers.get('Content-Type')?.startsWith('text/html') && !api)
      return new HTMLRewriter().on('link[rel=canonical]',{element(el){el.setAttribute('href',home+'/');}}).transform(result);
    return result;
  }
};
