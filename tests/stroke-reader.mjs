import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync, readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const source = ["data.js", "app.js"].map(name =>
  readFileSync(new URL("../site/go-stroke-yourself/"+name, import.meta.url), "utf8")
).join("\n");

// Execute the shipped scripts and their event handlers. Keep the feed offline.
function reader(storage = new Map()) {
  const handlers = {}, location = {hash:""};
  const addEventListener = (name, fn) => { handlers[name] = fn; };
  const nodes = {page:{focus(){}}, tools:{}, nav:{}, notice:{}, memo:{id:"memo"}};
  const document = {
    addEventListener, getElementById:id=>nodes[id], querySelectorAll:()=>[],
    documentElement:{classList:{toggle(){}}}
  };
  const sandbox = {
    URL, AbortController, document, addEventListener, location, history:{replaceState(){}},
    navigator:{clipboard:{writeText(text){sandbox.copied=text;}}},
    localStorage:{getItem:k=>storage.get(k)??null, setItem:(k,v)=>storage.set(k,v)},
    fetch:async()=>({ok:false}), setTimeout(){}, clearTimeout(){}, setInterval(){},
    scrollY:0, scrollTo(){}
  };
  sandbox.window = sandbox;
  const app = runInNewContext(source+"\n;({ARTICLES, CONTACTS, plans, statuses, state, esc, jokes})",sandbox);
  function visit(path) {
    location.hash = "#"+path;
    handlers.hashchange();
    return nodes.page.innerHTML;
  }
  async function click(act) {
    assert.ok((nodes.tools.innerHTML+nodes.page.innerHTML).includes(`data-act="${act}"`), act);
    const button = {dataset:{act}};
    await handlers.click({target:{closest:selector=>selector==="a"?null:button}});
    return nodes.page.innerHTML;
  }
  function type(value) {
    nodes.memo.value = value;
    handlers.input({target:nodes.memo});
  }
  function setHelp(checked) {
    handlers.change({target:{dataset:{act:"show-help"},checked}});
    return nodes.page.innerHTML;
  }
  return {...app, visit, click, type, nodes, sandbox, setHelp};
}

test("each guide, contact and goal renders distinct copy in both modes", async () => {
  const r = reader();
  async function check(path, ...pairs) {
    const simple = r.visit(path);
    const standard = await r.click("simple");
    for (const pair of pairs) {
      assert.ok(Array.isArray(pair) && pair.length===2, path);
      assert.notEqual(pair[0],pair[1],path);
      for (const [i, value] of pair.entries()) {
        assert.ok(typeof value==="string" && value.trim(),path);
        for (const line of value.split(/\n+/))
          assert.ok([simple,standard][i].includes(r.esc(line)),path+" missing "+line);
      }
    }
    assert.equal(await r.click("simple"),simple,path);
  }
  for (const a of r.ARTICLES) {
    assert.ok(Array.isArray(a.dek) && a.dek.length===2 && a.dek.every(s=>s.trim()),a.id);
    assert.notEqual(a.dek[0],a.dek[1],a.id);
    // This one headline follows F$@K in both reading modes.
    const titles = a.id==="rewire" ? [] : [a.title];
    await check("article/"+a.id,...titles,a.ask,[a.simple,a.standard]);
  }
  for (const c of r.CONTACTS) await check("contact/"+c.id,c.headline,c.cost,[c.summary,c.details]);
  for (const p of r.plans) await check("plan/"+p.id,p.title,p.what,p.how);
});

test("Grug defaults on and the saved list follows the reader across reloads", async () => {
  const storage = new Map();
  let r = reader(storage);
  assert.equal(r.state.simple,true);
  const a = r.ARTICLES[0], c = r.CONTACTS[0], p = r.plans[0];
  r.visit("article/"+a.id);
  await r.click("question:"+a.id);
  await r.click("save:"+a.id);
  r.visit("plan/"+p.id);
  await r.click("goal:"+p.id);
  r.visit("contact/"+c.id);
  await r.click("mark:"+c.id+":1");
  const check = async i => {
    assert.equal(r.state.simple,i===0);
    assert.equal(r.state.progress[c.id],"I wrote them");
    for (const pair of [a.title,a.dek,a.ask,c.headline,p.title,r.statuses["I wrote them"]]) {
      const expected = Array.isArray(pair) ? pair[i] : pair;
      assert.ok(r.nodes.page.innerHTML.includes(r.esc(expected)),expected);
    }
    await r.click("copyqs");
    assert.equal(r.sandbox.copied,a.ask[i]);
  };
  r.visit("saved");
  await check(0);
  await r.click("simple");
  await check(1);
  r = reader(storage);
  r.visit("saved");
  await check(1);
  await r.click("simple");
  await check(0);
  assert.equal(reader(storage).state.simple,true);
});

test("switching modes preserves typed text, the current joke and each email draft", async () => {
  const r = reader();
  const note = "I asked for help & tried <something>.";
  r.visit("wins");
  r.type(note);
  assert.ok((await r.click("simple")).includes(r.esc(note)));
  await r.click("win:4");
  assert.ok((await r.click("simple")).includes(r.esc(note)));
  assert.equal(r.state.log[0][1],note);
  r.visit("laugh");
  await r.click("joke");
  const joke = r.esc(r.jokes[r.state.joke]);
  assert.ok((await r.click("simple")).includes(joke));
  for (const c of r.CONTACTS) {
    const link = html => html.match(/href="(mailto:[^"]+)"/)?.[1];
    const before = link(r.visit("draft/"+c.id));
    assert.ok(before?.startsWith("mailto:"+c.email+"?"),c.id);
    assert.equal(link(await r.click("simple")),before);
  }
});

test("swearing starts on, is independent of Grug and never edits personal notes",async () => {
  const storage = new Map(), r = reader(storage);
  assert.equal(r.state.swear,true);
  const routes = ["home","saved","try","revue","help","about","doctors","theology","people","read",
    ...r.plans.map(a=>"plan/"+a.id),...r.ARTICLES.map(a=>"article/"+a.id),
    ...r.CONTACTS.map(a=>"contact/"+a.id)];
  const swears = /\b(?:dumbass|assholes?|ass|fuck\w*|shit|goddamn|damn|bitch|dick|hell)\b/i;
  for (const simple of [true,false]) {
    assert.equal(r.state.simple,simple);
    for(const path of ["home","article/rewire"])assert.match(r.visit(path),/Your brain still learns, dumb ass\./);
    await r.click("swear");
    assert.equal(reader(storage).state.swear,false);
    for (const path of routes) assert.doesNotMatch(r.visit(path)+r.nodes.nav.innerHTML,swears,path);
    assert.match(r.visit("article/rewire"),/Your brain still learns/);
    for (let i=0;i<r.jokes.length;i++) {
      r.state.joke=i;
      assert.doesNotMatch(r.visit("laugh"),swears);
    }
    await r.click("swear");
    await r.click("simple");
  }
  r.visit("wins");
  r.type("My own damn note");
  await r.click("win:4");
  assert.match(await r.click("swear"),/My own damn note/);
});

test("the serious page is opt-in and an explicit request opens help directly",async () => {
  const storage=new Map(), r=reader(storage);
  const off=r.visit("help");
  assert.match(off,/Depressing shit is disabled by default\. I mean Christ, why would we do that to you unless you were asking for it\?/);
  assert.doesNotMatch(off,/checked|tel:|sms:|suicide/i);
  assert.match(r.setHelp(true),/href="tel:911"/);
  assert.equal(reader(storage).state.showHelp,true);
  await r.click("simple");
  assert.match(r.nodes.page.innerHTML,/href="sms:/);
  assert.doesNotMatch(r.setHelp(false),/tel:|sms:/);
  assert.match(r.visit("article/rough-day"),/#help\/now/);
  assert.match(r.visit("help/now"),/href="tel:911"/);
  assert.equal(reader(storage).state.showHelp,false);
});

test("bookmarks preserve jokes, unrelated material is gone, and study links work offline",async () => {
  const storage=new Map(), r=reader(storage);
  assert.match(r.visit("laugh"),/Life After a Stroke.*put my pants back on and make a sandwich/);
  await r.click("favorite:0");
  assert.match(reader(storage).visit("saved"),/Life After a Stroke/);
  assert.doesNotMatch(await r.click("simple"),/dirty thirty|stroke of genius|airline announcements/i);
  assert.match(r.visit("theology"),/Inc\.©®™/);
  assert.match(r.visit("theology"),/Swearing on the Bible/);
  assert.match(r.visit("home"),/#live\/trials/);
  assert.match(r.visit("live/trials"),/#people\/research/);
  assert.match(r.visit("article/rewire"),/#contact\/restore/);
});

test("About us credits the fictional ward and points to public Ancestral downloads",async () => {
  const r=reader();
  for (const mode of ["simple","swear","simple","swear"]) {
    assert.match(r.visit("home"),/href="#about">About us</);
    const page=r.visit("about"), text=page.replace(/<[^>]+>/g,"");
    assert.match(text,/Wilkes and Son Stroke Materials/);
    assert.match(text,/Resources for stroking and what to do after\./);
    assert.match(text,/With the help of our lovely assistants/);
    for(const name of ["Anita Handy, RN Head of Stroke","Ophelia Cox","Mona Little",
      "Jackie Offerman","Anita Johnson","Rhoda Dickson","Felicia Goodhead"]) {
      assert.equal(text.split(name).length,2,name);
    }
    assert.match(text,/Visit the Stroke Ward/);
    assert.match(text,/New Hanover Regional Medical Center.*elevator to Head.*signs for Stroke/i);
    assert.match(text,/Coming soon.*any hospital/i);
    assert.match(page,/href="https:\/\/ld0.org\/ancestral\/about\/"/);
    assert.match(page,/href="https:\/\/ancestral.run\/"/);
    assert.doesNotMatch(page,/#letter|mailto:|\/yhwh\//);
    await r.click(mode);
  }
});

test("Strokeaholics Anonymous opens from Home and stays a placeholder in every reading mode",async () => {
  const r=reader();
  for (const toggle of ["simple","swear","simple","swear"]) {
    assert.match(r.visit("home"),/href="#strokeaholics"/);
    const page=r.visit("strokeaholics");
    assert.match(page.replace(/<[^>]+>/g,""),/Strokeaholics Anonymous/);
    assert.match(page,/Okay, look, this isn’t a group yet, but I feel like it sort of should be\./);
    assert.match(page,/Fill in the details here later\./);
    assert.doesNotMatch(page,/<form|<input|mailto:|href=|data-member=/);
    await r.click(toggle);
  }
});

test("each act is optional, reversible, local and fresh each day, with old shirt saves intact",async()=>{
  const storage=new Map(),r=reader(storage);
  assert.match(r.visit("home"),/href="#revue"/);
  assert.match(r.visit("plan/shirt"),/The Slow Stroke Revue/);
  await r.click("goal:shirt");
  await r.click("act:on");
  await r.click("act:off");
  await r.click("act:off");
  const next=reader(storage);
  assert.match(next.visit("saved"),/href="#revue"/);
  assert.match(next.visit("revue"),/Did that today/);
  assert.deepEqual([...next.state.revue.marks],["on"]);
  next.state.revue.day="1999-12-31";
  assert.doesNotMatch(next.visit("revue"),/Did that today/);
  await next.click("act:shirt");
  assert.deepEqual([...next.state.revue.marks],["shirt"]);
  assert.equal(next.state.goal,"shirt");
});

test("Listen ignores old voice choices and keeps other preferences",async()=>{
  for (const narrator of ["regular","her","him",undefined]) {
    const storage=new Map([["gsy.v1.state",JSON.stringify({narrator,big:true})]]);
    const r=reader(storage);
    r.visit("home");
    assert.equal(r.state.narrator,undefined);
    assert.equal(r.state.big,true);
    assert.doesNotMatch(r.nodes.tools.innerHTML+r.visit("about"),/For him|For her|voice-bar|voice:|Regular uses/i);
    assert.match(r.nodes.tools.innerHTML,/data-act="listen"/);
    r.visit("home");
    r.nodes.page.querySelector=()=>({innerText:"Go Stroke Yourself"});
    r.nodes.page.querySelectorAll=()=>[];
    assert.equal(runInNewContext("readingList()[0].file",r.sandbox),"him-home.mp3");
    assert.equal(runInNewContext('browserVoice([{name:"Daniel",lang:"en-US",default:true},{name:"Samantha",lang:"en-US"}],false).name',r.sandbox),"Samantha");
  }
});

test("one narrator, uncensored recordings and alternate text read on device",async()=>{
  const r=reader();
  r.visit("revue");
  r.nodes.page.querySelector=selector=>({
    innerText:selector,closest:()=>({querySelectorAll:()=>[{innerText:selector}]})
  });
  const files=()=>Array.from(runInNewContext("readingList()",r.sandbox),part=>part.file);
  assert.deepEqual(files(),["revue","stage","shirt","off","on"].map(part=>"him-"+part+".mp3"));
  await r.click("swear");
  assert.equal(files()[3],"him-off.mp3");
  await r.click("simple");
  assert.ok(files().every(file=>!file));
  await r.click("simple");
  assert.equal(files()[0],"him-revue.mp3");
});

test("offline reader preloads just the woman’s performance and serves valid audio byte ranges",async()=>{
  const sw=readFileSync(new URL("../site/go-stroke-yourself/sw.js",import.meta.url),"utf8");
  const scope="https://stroke.thedynamiclinker.com/";
  let audio;
  const ctx={self:{registration:{scope},addEventListener(){}},URL,Response,
    caches:{open:async()=>({match:async()=>new Response(audio)})}};
  const {recordings:files,cachedResponse}=runInNewContext(sw+"\n;({recordings,cachedResponse})",ctx);
  const names=files.filter(n=>n.endsWith(".mp3"));
  assert.deepEqual(names.sort().join(","),readdirSync(new URL("../site/go-stroke-yourself/",import.meta.url)).filter(name=>name.endsWith(".mp3")).sort().join(","));
  for(const name of names){
    assert.match(name,/^him-/);
    audio=readFileSync(new URL("../site/go-stroke-yourself/"+name,import.meta.url));
    assert.ok(audio.length>1024);
  }
  const url=new URL(names.at(-1),scope);
  const get=range=>cachedResponse(new Request(url,{headers:{Range:range}}),url);
  const start=await get("bytes=0-1");
  assert.equal(start.status,206);
  assert.equal(start.headers.get("Content-Range"),"bytes 0-1/"+audio.length);
  assert.deepEqual(Buffer.from(await start.arrayBuffer()),audio.subarray(0,2));
  assert.deepEqual(Buffer.from(await (await get("bytes=-45")).arrayBuffer()),audio.subarray(-45));
  assert.equal((await get("bytes="+audio.length+"-")).status,416);
});

test("Carlin stays on the program and only the chosen clip loads a player",()=>{
  const r=reader();
  const home=r.visit("home");
  assert.match(home,/<a class="poster" href="#watch\/stroke">/);
  assert.doesNotMatch(home,/<iframe/);
  assert.match(r.visit("watch/stroke"),/youtube-nocookie\.com\/embed\/g8BFRuKt6t0\?[^"]*start=532"/);
  const theology=r.visit("theology");
  assert.match(theology,/href="#watch\/parents"/);
  assert.doesNotMatch(theology,/<iframe/);
  const film=r.visit("watch/parents");
  assert.match(film,/youtube-nocookie\.com\/embed\/OxmiSRD0ZqU\?[^"]*start=1047&amp;end=1270"/);
  assert.match(film,/www\.youtube\.com\/watch\?v=OxmiSRD0ZqU&amp;t=1047s/);
  assert.match(film,/data-act="back"/);
  for(const name of ["__proto__","constructor","other.invalid","OxmiSRD0ZqU"])
    assert.doesNotMatch(r.visit("watch/"+name),/<iframe|data-act="film:/);
});

test("the last word on the home page is the book, even with simpler words off",async()=>{
  const r=reader();
  for (const home of [r.visit("home"),await r.click("simple")]) {
    assert.ok(home.indexOf('href="#about"')>0);
    assert.ok(home.indexOf('class="last-word"')>home.indexOf('href="#about"'));
    assert.match(home,/href="https:\/\/the-book-of-we\.org\/"[^>]*>\s*<div class="book-cover"><h2>Christ, I’m dying!<\/h2>\s*<svg class="bible"/);
    assert.match(home,/Uh-oh\. None of that worked\.[\s\S]*We’ve got you covered\.[\s\S]*Come read the Bible\. And the best translation and commentary ever written, courtesy of the team of experts here at <i>Go Stroke Yourself<\/i>\.[\s\S]*Read We The Nameless [\s\S]*<\/span><\/div><\/a>\s*$/);
    assert.doesNotMatch(home,/Time to meet your maker|the best Bible ever written/i);
    assert.doesNotMatch(home,/amazon\.com/i);
  }
  const revue=reader().visit("revue");
  assert.match(revue.replace(/<\/?b>/g,""),/That’s called foreplay\.<\/p>\s*<p>You know who likes foreplay\?<\/p>\s*<p>The ladies\./);
  assert.doesNotMatch(revue,/wasp in his pants|That’s hot/i);
});
