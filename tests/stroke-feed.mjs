import test from "node:test";
import assert from "node:assert/strict";
import {strokeFeed} from "../stroke-feed.mjs";

const request = (method="GET") => new Request("https://thedynamiclinker.com/api/stroke-feed?name=secret", {
  method, headers:{Cookie:"secret",Authorization:"secret"}
});
const item = (title, url) => `<item><title>${title}</title><link>${url}</link><description><![CDATA[<b>Time</b> &amp; care]]></description><pubDate>Wed, 30 Dec 2026 12:30:00 GMT</pubDate></item>`;
const nc = {city:"Durham",state:"North Carolina",country:"United States",status:"RECRUITING",
  contacts:[{email:"lab@example.org"}]};
const study = (n, locations, overallStatus="RECRUITING") => ({protocolSection:{
  identificationModule:{nctId:"NCT0000000"+n,briefTitle:"Telerehabilitation for stroke"},
  statusModule:{overallStatus,lastUpdatePostDateStruct:{date:"2026-10-31"}},
  contactsLocationsModule:{locations,centralContacts:[{email:"central@example.org"}]},
  descriptionModule:{briefSummary:"<script>Do not run.</script> A team tests a new way to train at home."}
}});

function fixture(input, init) {
  assert.doesNotMatch(String(input)+JSON.stringify(init),/secret/);
  assert.equal(init.redirect,"manual");
  assert.ok(init.signal instanceof AbortSignal);
  const url = new URL(input);
  if (url.hostname === "www.sciencedaily.com") return new Response("<rss><channel/></rss>");
  if (url.hostname === "newsroom.heart.org") {
    const link = "https://newsroom.heart.org/news/a";
    return new Response("<rss><channel>"+item("Stroke recovery &#38; daily life",link)
      +item("Stroke recovery","https://newsroom.heart.org.example.org/news/b")
      +item("Stroke rehab","javascript:alert(1)")+item("An unrelated study",link+"2")+"</channel></rss>");
  }
  if (url.hostname === "www.ebi.ac.uk") return Response.json({resultList:{result:[
    {pmid:"12345",title:"Stroke rehabilitation",firstPublicationDate:"2026-11-01",pubType:"systematic review"},
    {pmid:"555",title:"Protocol for rehab",firstPublicationDate:"2026-11-01"},
    {pmid:"../abc",title:"Stroke",firstPublicationDate:"2026-11-01"}
  ]}});
  assert.equal(url.hostname,"clinicaltrials.gov");
  assert.equal(url.searchParams.get("filter.overallStatus"),"RECRUITING");
  const closed = {...nc,status:"COMPLETED",contacts:[{email:"closed@example.org"}]};
  if (url.searchParams.get("query.locn").includes("LocationCountry")) {
    const mn = {...nc,state:"Minnesota",city:"Minneapolis",contacts:[]};
    const limited = study(7,[mn]);
    limited.protocolSection.eligibilityModule = {eligibilityCriteria:"Must live within 50 miles of Minneapolis"};
    return Response.json({studies:[study(1,[nc]),study(2,[mn]),limited]});
  }
  return Response.json({studies:[study(1,[closed,nc]),study(3,[closed]),study(4,[nc],"COMPLETED"),
    study(5,[{...nc,state:"Florida"}]),study(6,[{...nc,contacts:[{email:"a@example.org?bcc=bad@example.org"}]}])]});
}

test("GET alone can reach upstreams",async t => {
  t.mock.method(globalThis,"fetch",()=>assert.fail("unexpected call"));
  for (const method of ["POST","PUT","DELETE","HEAD"]) {
    const response = await strokeFeed(request(method));
    assert.equal(response.status,405);
    assert.equal(response.headers.get("Allow"),"GET");
  }
});

test("fixed sources, dates, plain text, site-level recruitment, safe email, shared six-hour cache",async t => {
  const calls = t.mock.method(globalThis,"fetch",fixture);
  const cache = new Map();
  globalThis.caches = {default:{
    async match(k) { return cache.get(k.url); },
    async put(k,v) { cache.set(k.url,v); }
  }};
  t.after(()=>delete globalThis.caches);
  const r = await strokeFeed(request());
  assert.equal(r.headers.get("Access-Control-Allow-Origin"),"*");
  assert.equal(r.headers.get("Cache-Control"),"public, max-age=21600");
  const body = await r.json();
  assert.equal(body.news.length,1);
  assert.equal(body.news[0].title,"Stroke recovery & daily life");
  assert.equal(body.news[0].summary,"Time & care");
  assert.equal(body.news[0].date,"2026-12-30");
  assert.deepEqual(body.papers.map(p=>p.url),["https://pubmed.ncbi.nlm.nih.gov/12345/"]);
  assert.deepEqual(body.trials.map(s=>s.id),["NCT00000001","NCT00000006","NCT00000002"]);
  assert.equal(body.trials[0].email,"lab@example.org");
  assert.equal(body.trials[1].email,"central@example.org");
  assert.match(body.trials[2].place,/Minnesota.*Ask about travel/);
  assert.doesNotMatch(JSON.stringify(body),/[<>]|secret|closed@|bcc=/);
  assert.deepEqual(body.unavailable,[]);
  assert.deepEqual(await (await strokeFeed(new Request("https://thedynamiclinker.com/api/stroke-feed"))).json(),body);
  assert.equal(calls.mock.calls.length,5);
  assert.doesNotMatch([...cache.keys()].join(),/secret/);
});

test("failed sources leave usable sections and retry sooner",async t => {
  t.mock.method(globalThis,"fetch",(url,init)=>{
    if (url.includes("ebi.ac.uk")) throw new DOMException("Timed out","TimeoutError");
    if (url.includes("heart.org")) return new Response(null,{status:503});
    return fixture(url,init);
  });
  const res = await strokeFeed(request());
  const data = await res.json();
  assert.equal(res.headers.get("Cache-Control"),"public, max-age=300");
  assert.deepEqual(data.unavailable.sort(),["news","papers"]);
  assert.deepEqual(data.papers,[]);
  assert.ok(data.trials.length);
});

test("reader notes keep live contacts and expire when a registry record changes", async () => {
  const {explain} = await import("../stroke-highlights.mjs");
  const record = {id:"NCT06682429", date:"2026-12-09", title:"Current registry title", email:"new@example.org", url:"https://clinicaltrials.gov/study/NCT06682429",place:"Chapel Hill"};
  const reviewed = explain(record);
  assert.match(reviewed.title,/games/);
  assert.match(reviewed.summary,/90-minute/);
  assert.notEqual(reviewed.simpleTitle,reviewed.title);
  assert.notEqual(reviewed.simpleSummary,reviewed.summary);
  for (const detail of ["18–85","90–270","four visits","one MRI","90-minute"]) {
    assert.ok(reviewed.simpleSummary.includes(detail),detail);
  }
  for (const field of ["email","place","id","url","date"]) assert.equal(reviewed[field],record[field]);
  const fresh = {...record,date:"2027-02-04"};
  assert.deepEqual(explain(fresh),fresh);
  const other = {...record,id:"NCT00000000"};
  assert.deepEqual(explain(other),other);
  const news = explain({id:"news-261209060232.htm",date:"2026-12-11"});
  assert.match(news.title,/24 hours/);
  assert.match(news.simpleSummary,/614 .*24 hours.*90 days.*weeks or months later/);
  const paper = explain({id:"pmid-43221747",date:"2026-12-01"});
  assert.match(paper.simpleSummary,/six months.*30 minutes.*We can’t tell/);
});

test("both animal warnings keep the original news text", async () => {
  const {explain} = await import("../stroke-highlights.mjs");
  const study={id:"news-other",title:"Study of stroke rehab",summary:"Researchers tested this in mice."};
  const note=explain(study);
  assert.match(note.title,/Animal research/);
  assert.match(note.simpleTitle,/Tested in animals/);
  for (const field of ["title","simpleTitle"]) assert.ok(note[field].endsWith(study.title));
  for (const field of ["summary","simpleSummary"]) {
    assert.match(note[field],/animals.*people/);
    assert.ok(note[field].endsWith(study.summary));
  }
});
