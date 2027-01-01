import {database} from './storage.mjs';
export {GsyStore} from './storage.mjs';
import {auth, publicOrigin} from './auth.mjs';
import {billing, hostedSupport} from './billing.mjs';
import {strokeFeed} from '../stroke-feed.mjs';

const reply = (data, status = 200) => Response.json(data, {
  status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}
});
export default {
  async fetch(request, env) {
    const {pathname, origin} = new URL(request.url);
    if (pathname !== '/api' && !pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (origin !== publicOrigin(env)) return reply({error:'unknown_host'}, 404);
    if (pathname === '/api/go-stroke-yourself/feed') return strokeFeed(request);
    if (env.GSY_STORE) env = {...env, DB: database(env.GSY_STORE)};
    if (pathname === '/api/config' && request.method === 'GET') {
      try {
        await env.DB.prepare('SELECT 1 FROM users LEFT JOIN gsy_billing ON 0 LIMIT 1').first();
        return reply({app:'Go Stroke Yourself',accounts:true,
          billing:hostedSupport(env) || /^(sk|rk)_(live|test)_/.test(env.STRIPE_SECRET_KEY || ''),
          hostedSupport:hostedSupport(env)});
      } catch { return reply({error:'unavailable'}, 503); }
    }
    if (pathname.startsWith('/api/account/')) return auth(request, env);
    if (pathname.startsWith('/api/billing/')) return billing(request, env);
    return reply({error:'not_found'}, 404);
  }
};
