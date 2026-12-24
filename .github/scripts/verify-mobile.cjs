// Offline check of the signed apps' packaged Workshop JS. The model, native
// config and account are fixtures. No network, personal data or credits.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const root = process.argv[2] || __dirname;
const apps = {mobile:'YHWH Mobile',ancestral:'Ancestral',weather:'YHWH Weather',
  health:'YHWH Health',cloud:'YHWH Cloud',board:'We Board',optimal:'Optimal',nostalgia:'Nostalgia'};
const request = 'Sum the numbers I type, keep a running total and let me add more.';
const code = `
  if(event.id === "sum") {
    for (let n of event.fields.values.split(",")) state.total += Number(n);
  }
  return [
    {type:"input", id:"values", label:"Amounts",value:""},
    {type:"button", id:"sum",label:"Sum values"},
    "Saved total " + state.total
  ];
`;
const proposal = body => ({place:'home', title:'Adder', blocks:[
  {type:'plugin',key:'running',init:{total:0},code:body}
]});
function setup(name){
  window.calls = [];
  window.Plan = {command(type, raw){
    const payload = JSON.parse(raw);
    window.calls.push({type,payload,length:raw.length});
    const detail = {type, accounts:[{connected:true,signedIn:true}],selected:0,textModels:[{slug:'offline'}]};
    if(type === 'extend') Object.assign(detail, window.reply);
    setTimeout(()=>window.dispatchEvent(new CustomEvent('plan-result',{detail})), 10);
  }};
  window.Snippets = {exportFile(json){window.saved = json}};
  window.FamilyControls = {instructions:'',setConnection(){},reset(){},apply(){}};
  window.LoomControls = {instructions:'',clear(){},render(){}};
  window.LoomChanges = {instructions:''};
  Workshop.setup({name, places:{home:'Home'}, edits:{
    instructions:'', canUndo:()=>false,localAdd:()=>null,example:{title:'Example',ask:'Sample'}
  }});
}
async function verify(browser, key) {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  try {
    const dir = path.join(root,key);
    const csp = fs.readFileSync(path.join(dir,'index.html'),'utf8').match(/<meta [^>]*Content-Security-Policy[^>]*>/i)?.[0] || '';
    const html = '<!doctype html><html><head>'+csp+'</head><body><main id="main"><section data-workshop="home"></section></main><script src="workshop.js"></script></body></html>';
    await page.route('**/*', route=>{
      switch(route.request().url()) {
        case 'https://offline.test/': return route.fulfill({contentType:'text/html',body:html});
        case 'https://offline.test/workshop.js': return route.fulfill({contentType:'application/javascript',path:path.join(dir,'workshop.js')});
        default: return route.abort();
      }
    });
    const home = page.locator('[data-workshop=home]');
    const saved = n=>home.getByText('Saved total '+n,{exact:true}).waitFor();
    const open = ()=>page.evaluate(()=>Workshop.open());
    const back = ()=>page.evaluate(()=>Workshop.back());
    const send = async (reply,button='#ws-apply-chat')=>{
      await open();
      await page.evaluate(value=>{window.reply=value},reply);
      await page.locator('#ws-ask').fill(request);
      await page.locator(button).click();
      const call = await page.evaluate(()=>window.calls.at(-1));
      assert.equal(call.type,'extend');
      assert(call.payload.instructions.includes('plugin') && call.payload.instructions.includes('location'));
      assert(call.length<=150000 && call.payload.instructions.length<=49000 && call.payload.input.length<=74000);
      assert.equal(JSON.parse(call.payload.input).request,request);
    };
    await page.goto('https://offline.test/');
    await page.evaluate(setup, apps[key]);
    const ok = {result:JSON.stringify(proposal(code))};
    await send(ok,'#ws-send');
    await page.locator('#ws-preview').getByText('Saved total 0',{exact:true}).waitFor();
    assert.equal(await home.innerText(),'');
    await back();
    await send(ok);
    await saved(0);
    await home.locator('input').fill('5,9,13,-2');
    await home.getByText('Sum values',{exact:true}).click();
    await saved(25);
    await page.reload();
    await page.evaluate(setup,apps[key]);
    await saved(25);
    await send({result:JSON.stringify(proposal('while(true) {}'))});
    await page.locator('#ws-message').filter({hasText:'too long'}).waitFor();
    await back();
    await saved(25);
    await send({reason:'subscription_sharing_usage_limit_exceeded'});
    await page.locator('#ws-retry').waitFor();
    assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.type==='extend').length),2);
    await page.evaluate(()=>document.querySelector('#ws-export').click());
    const backup = await page.evaluate(()=>window.saved);
    assert.equal(JSON.parse(backup).items.length,1);
    await page.locator('#ws-undo').click();
    await page.waitForFunction(()=>!document.querySelector('[data-workshop=home]').children.length);
    await page.evaluate(json=>window.dispatchEvent(new CustomEvent('snippet-file',{detail:{json}})),backup);
    await page.locator('#ws-replace').click();
    await back();
    await saved(25);
    assert.deepEqual(errors,[]);
    console.log('PASS', key, 'mocked Preview, Apply with ChatGPT, loop, restart, timeout, limit, Undo, export and restore');
  } catch(e) {
    const detail = await page.evaluate(()=>['ws-message','ws-status','ws-preview'].map(id=>document.getElementById(id)?.innerText?.slice(0,130)));
    console.error(key,detail,errors.slice(0,2),e.message.slice(0,370));
    throw e;
  } finally {await page.close()}
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {
    const keys = Object.keys(apps);
    const results = await Promise.allSettled(keys.map(key=>verify(browser,key)));
    if(results.some(r=>r.status==='rejected')) process.exitCode=1;
  } finally {await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
