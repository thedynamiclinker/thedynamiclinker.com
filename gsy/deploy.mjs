// Runs from this directory. Only .web/public is uploaded as static content.
import {execFileSync} from 'node:child_process';
import {readdirSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, lstatSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const gateway = process.argv[2] === 'domain';
const host = gateway ? 'gostrokeyourself.com' : 'stroke.thedynamiclinker.com';
const zoneName = host === 'stroke.thedynamiclinker.com' ? 'thedynamiclinker.com' : host;
const name = gateway ? 'go-stroke-yourself-domain' : 'go-stroke-yourself';
const out = '.web/public';
const config = gateway ? '.web/domain.json' : '.web/wrangler.json';
const revision = process.env.GSY_REVISION || 'local';
const migrations = ['schema.sql', 'billing.sql'];
const read = path => readFileSync(path, 'utf8');
const check = (ok, msg) => { if (!ok) throw new Error(msg); };

function configure() {
  writeFileSync(config, JSON.stringify({
    name, main: '../worker.mjs', compatibility_date: '2026-12-01',
    compatibility_flags: ['nodejs_compat'], limits: {cpu_ms: 5000},
    vars: {PUBLIC_HOST:host, GSY_SUPPORT:'live-links'}, workers_dev: false, preview_urls: false,
    assets: {directory: './public', binding: 'ASSETS', run_worker_first: ['/api', '/api/*']},
    durable_objects: {bindings:[{name:'GSY_STORE', class_name:'GsyStore'}]},
    migrations: [{tag:'v1',new_sqlite_classes:['GsyStore']}],
    rules: [{type:'Text',globs:['**/*.sql'],fallthrough:true}]
  }, null, 2));
}

async function build() {
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  // Both initial and repeat deployments must work without resetting data.
  for (let i=0; i<2; i++) for (const file of migrations) db.exec(read(file));
  db.close();
  rmSync('.web', {force:true, recursive:true});
  mkdirSync(out, {recursive:true});
  const noLinks = path => {
    check(!lstatSync(path).isSymbolicLink(), 'Unexpected asset link');
    return true;
  };
  cpSync('../site/go-stroke-yourself', out, {recursive:true, filter:noLinks});
  cpSync('client', out, {recursive:true, filter:noLinks});
  const index = out+'/index.html';
  writeFileSync(index, read(index)
    .replace('<meta name="robots" content="noindex,nofollow,noarchive">', '<meta name="description" content="Life after a stroke. A few laughs, a little George Carlin, and a look at what people are trying now."><link rel="canonical" href="https://gostrokeyourself.com/">')
    .replace('https://gostrokeyourself.com/', 'https://'+host+'/')
    .replace('<script src="./app.js"', '<script src="./strength.js" defer></script>\n<script src="./app.js"'));
  copyFileSync('node_modules/zxcvbn/dist/zxcvbn.js', out+'/strength.js');
  copyFileSync('node_modules/zxcvbn/LICENSE.txt', out+'/strength-LICENSE.txt');
  writeFileSync(out+'/gsy-source.json', JSON.stringify({commit:revision}));
  // The short link is often opened while another tab still controls the
  // offline cache. Give this entry point fresh asset paths on the same
  // origin, keeping accounts, notes, the install manifest and SW shared.
  const live = out+'/live';
  mkdirSync(live);
  for (const file of readdirSync(out)) {
    if (/^[\w.-]+\.(?:css|js|woff2|jpg|png|webp|svg|mp3)$/.test(file) && file !== 'sw.js')
      copyFileSync(out+'/'+file, live+'/'+file);
  }
  const html = read(index).replace('href="./manifest.webmanifest"', 'href="/manifest.webmanifest"');
  const app = read(live+'/app.js').replace("serviceWorker.register('./sw.js'", "serviceWorker.register('/sw.js'");
  check(html.includes('href="/manifest.webmanifest"') && app.includes("serviceWorker.register('/sw.js'"),
    'The live link must share the main install and offline scope.');
  writeFileSync(live+'/index.html', html);
  writeFileSync(live+'/app.js', app);
  // Web-only updates must also invalidate the shell cached by the shared app.
  const sw = read(out+'/sw.js');
  const tagged = sw.replace(/name=prefix\+'([^']+)'/, "name=prefix+'$1-web-"+revision+"'");
  check(tagged !== sw, 'Check the new service worker cache version format.');
  writeFileSync(out+'/sw.js', tagged);
  configure();
  execFileSync('wrangler', ['deploy','--dry-run','--config',config], {stdio:'inherit'});
}

// Never follow redirects with a bearer token or print an API body on failure.
async function cloud(token, path, method='GET', body) {
  const response = await fetch('https://api.cloudflare.com/client/v4'+path, {
    method, redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+token, 'Content-Type':'application/json'},
    body:body && JSON.stringify(body)
  });
  const data = await response.json().catch(()=>null);
  check(response.ok && data?.success, 'Cloudflare '+method+' '+path.replace(/\/accounts\/[^/]+/, '/accounts/…')+
    ' failed (HTTP '+response.status+', code '+(Number(data?.errors?.[0]?.code)||'unknown')+').');
  return data.result;
}

async function target() {
  // Prefer an exact active zone match on the normal deployment path.
  const candidates = new Set([process.env.GSY_CLOUDFLARE_API_TOKEN,
    process.env.CLOUDFLARE_ALIAS_API_TOKEN, process.env.CLOUDFLARE_API_TOKEN].filter(Boolean));
  for (const token of candidates) {
    try {
      const zones = await cloud(token, '/zones?status=active&name='+zoneName);
      if (zones.length !== 1 || zones[0].name !== zoneName || zones[0].status !== 'active') continue;
      const zone = zones[0], account = zone.account.id;
      check([account,zone.id].every(id=>/^[a-f0-9]{32}$/.test(id)), 'Invalid zone metadata.');
      const api = (path,method,body) => cloud(token, '/accounts/'+account+path, method, body);
      const [domains, services] = await Promise.all([
        api('/workers/domains?hostname='+host), api('/workers/domains?service='+name)
      ]);
      check([...domains,...services].every(d=>d.hostname===host && d.service===name && d.zone_id===zone.id),
        'Conflicting Worker assignment. No custom domains will be moved.');
      return {api,token,account,zone,attached:domains.length>0};
    } catch (e) { console.warn(e.message); }
  }
  if (gateway && !process.env.GSY_CLOUDFLARE_API_TOKEN) {
    // The registrar also hosts our ld0.org alias. A Workers deploy token can
    // have Custom Domains access without listing all zones. Ask Workers to
    // validate the exact zone name under its own permissions, like Wrangler.
    // Never move a domain, replace a record, or deploy an extra account DB.
    // Same credential selection as the LD0 alias workflow.
    const token = process.env.CLOUDFLARE_ALIAS_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN;
    if (!token) return null;
    const account = '2ee45c470cb2be89e84790986ab373a5'; // wrangler.aliases.jsonc
    const api = (path,method,body) => cloud(token,'/accounts/'+account+path,method,body);
    try {
      const [domains, services] = await Promise.all([
        api('/workers/domains?hostname='+host), api('/workers/domains?service='+name)
      ]);
      check([...domains,...services].every(d=>d.hostname===host && d.service===name),
        'Conflicting Worker assignment. No custom domains will be moved.');
      return {api,token,account,zone:null,attached:domains.length>0};
    } catch (e) { console.warn(e.message); return null; }
  }
  throw new Error('No configured token has access to the active '+host+' zone and Worker. Check GSY_CLOUDFLARE_API_TOKEN (Zone Read, Workers Scripts Write, and domain permissions).');
}

async function publish() {
  check(/^[a-f0-9]{40}$/.test(revision) && JSON.parse(read(out+'/gsy-source.json')).commit===revision, 'Build the exact source revision before publishing.');
  const chosen = await target();
  if (!chosen) {
    console.warn('::warning::The registrar account has not granted access to gostrokeyourself.com. Primary site remains online.');
    return false;
  }
  const {api,token,account,zone,attached} = chosen;
  if (gateway) {
    writeFileSync(config, JSON.stringify({
      name, main:'../domain.mjs', compatibility_date:'2026-12-01', vars:{PUBLIC_HOST:host},
      workers_dev:false,preview_urls:false,
      ratelimits:[{name:'GSY_LIMIT',namespace_id:'70970',simple:{limit:12,period:60}}]
    }));
  }
  check(JSON.parse(read(config)).vars.PUBLIC_HOST===host, 'Host changed after build.');
  const run = (...args) => execFileSync('wrangler', [...args,'--config',config], {
    stdio:'inherit', env:{PATH:process.env.PATH, HOME:process.env.HOME, CI:'true',
      WRANGLER_SEND_METRICS:'false', CLOUDFLARE_ACCOUNT_ID:account, CLOUDFLARE_API_TOKEN:token}
  });
  const dir = mkdtempSync(join(tmpdir(),'gsy-'));
  try {
    const secrets = {};
    for (const key of ['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_PORTAL_CONFIGURATION']) {
      if (!gateway && process.env['GSY_'+key]) secrets[key] = process.env['GSY_'+key];
    }
    const args = ['deploy','--keep-vars','--message','Go Stroke Yourself '+revision];
    if (Object.keys(secrets).length) {
      const file = join(dir,'bindings.json');
      writeFileSync(file,JSON.stringify(secrets),{mode:0o600});
      args.push('--secrets-file',file);
    }
    run(...args);
  } finally { rmSync(dir,{recursive:true,force:true}); }
  // Wrangler deploy in CI silently overrides existing DNS records. Use its
  // domain endpoint directly with all overrides off, only on first setup.
  if (!attached) {
    const base = '/workers/scripts/'+name+'/domains/';
    const origins = [zone ? {hostname:host,zone_id:zone.id} : {hostname:host,zone_name:host}];
    try {
      if (!zone) {
        const plan = await api(base+'changeset?replace_state=true','POST',origins);
        check(plan.added?.length===1 && plan.added[0].hostname===host &&
          !plan.removed?.length && !plan.updated?.length && !plan.conflicting?.length,
          'Cloudflare did not confirm a single new, conflict-free custom domain.');
        console.log('Cloudflare validated the new custom domain for '+host+'.');
      }
      await api(base+'records','PUT',{origins,override_scope:false,
        override_existing_origin:false,override_existing_dns_record:false});
    } catch (e) {
      if (zone) throw e;
      console.warn('::warning::'+e.message+' Connect the registrar account to finish the short address.');
      return false;
    }
  }
  return true;
}

async function verify() {
  const get = path => fetch('https://'+host+path, {redirect:'error',signal:AbortSignal.timeout(10000)});
  for (let i=0; i<30; i++) {
    try {
      const marker = await get('/gsy-source.json?release='+revision);
      check(marker.ok && (await marker.json()).commit===revision, 'The new revision is not live yet.');
      const [home,api] = await Promise.all([get('/'), get('/api/config')]);
      check(home.ok && (await home.text()).includes('Go Stroke Yourself'), 'Missing website.');
      check(api.ok && (await api.json()).accounts === true, 'Public API check failed.');
      const [liveHome, liveApp] = await Promise.all([get('/live/'),get('/live/app.js')]);
      check(liveHome.ok && (await liveHome.text()).includes('href="/manifest.webmanifest"') &&
        liveApp.ok && (await liveApp.text()).includes("serviceWorker.register('/sw.js'"), 'Live link verification failed.');
      const me = await get('/api/account/me');
      check(me.ok && (await me.json()).user === null && me.headers.get('cache-control')?.includes('no-store'), 'Account endpoint failed.');
      const [member, strength] = await Promise.all([get('/account.js'),get('/strength.js')]);
      check(member.ok && strength.ok && (await member.text()).includes('Just a Little Stroke'), 'Missing sign-in or plan UI.');
      console.log('Verified https://'+host+'/ and its public API at '+revision);
      return;
    } catch (error) {
      if (i===29) throw error;
      await sleep(5000);
    }
  }
}

switch (process.argv[2]) {
  case 'domain': if (await publish()) await verify(); break;
  case 'build': await build(); break;
  case 'publish': await publish(); break;
  case 'verify': await verify(); break;
  default: throw new Error('Use build, publish or verify.');
}
