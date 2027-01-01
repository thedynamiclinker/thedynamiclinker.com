import {explain} from "./stroke-highlights.mjs";

// The same public feed for every reader. No account, location or search parameters.
const sources = [
  ["https://newsroom.heart.org/cats/stroke_news.xml", "American Heart Association"],
  ["https://www.sciencedaily.com/rss/health_medicine/stroke.xml", "Science Daily"],
];
const states = ["North Carolina", "South Carolina"];
const localTerms = "rehabilitation OR recovery OR therapy OR arm OR walking OR gait OR exercise OR neuroplasticity OR aphasia OR training OR telerehabilitation";
const remoteTerms = 'telerehabilitation OR telehealth OR remote OR "home-based" OR "tele rehabilitation"';
const paperTerms = 'SRC:MED AND TITLE:(stroke OR poststroke) AND TITLE:(rehabilitation OR recovery OR neuroplasticity OR gait OR exercise OR aphasia) AND (PUB_TYPE:"Randomized Controlled Trial" OR PUB_TYPE:"Meta-Analysis" OR PUB_TYPE:"Systematic Review") sort_date:y';

async function read(url, xml = false) {
  const res = await fetch(url, {redirect:"manual", signal:AbortSignal.timeout(9000),
    headers:{"User-Agent":"LD0 Stroke Reader/1.0 (+https://ld0.org/)", Accept:xml ? "application/rss+xml, application/xml, text/xml" : "application/json"}});
  if (!res.ok) throw Error("Source unavailable");
  return xml ? res.text() : res.json();
}

function clean(value, limit = 350) {
  const entities = {amp:"&", quot:'"', apos:"'", lt:"<", gt:">", nbsp:" "};
  const str = String(value ?? "").slice(0, 5000).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(amp|quot|apos|lt|gt|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (_, code) =>
      entities[code.toLowerCase()] ?? String.fromCodePoint(Math.min(0x10ffff, Number(code.slice(1).replace(/^x/i, "0x")))))
    .replace(/<[^>]*>|[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").replace(/\s+/g," ").trim();
  return str.length <= limit ? str : str.slice(0,limit).replace(/\s+\S*$/, "") + "…";
}

function day(value) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0,10) : "";
}

async function headlines([url, source]) {
  const xml = await read(url, true);
  if (!/<rss\b/i.test(xml)) throw Error("Invalid news feed");
  const items = [];
  for (const [item] of xml.matchAll(/<item\b[^>]*>[\s\S]*?<\/item>/gi)) {
    const tag = name => clean(item.match(new RegExp("<"+name+">([\\s\\S]*?)</"+name+">", "i"))?.[1], 1200);
    const title = tag("title"), link = tag("link"), date = day(tag("pubDate"));
    const summary = tag("description").replace(/^Research Highlights:\s*/,"");
    if (!title || !date || !/^https:\/\/(newsroom\.heart\.org\/news|www\.sciencedaily\.com\/releases)\/[a-z0-9_./-]+$/i.test(link)) continue;
    if (new URL(link).origin !== new URL(url).origin) continue;
    if (!/stroke/i.test(title) || !/rehab|recover|survivor|post[- ]?stroke|after (?:a )?stroke|neuroplastic|aphasia|restor.*movement/i.test(title+" "+summary)) continue;
    items.push({id:"news-"+link.split("/").pop(), title, source, url:link, date, summary});
  }
  return items;
}

async function papers() {
  const data = await read("https://www.ebi.ac.uk/europepmc/webservices/rest/search?" +
    new URLSearchParams({query:paperTerms, pageSize:25, format:"json"}));
  return data.resultList.result.flatMap(p => {
    const id = p.pmid, title = clean(p.title), date = day(p.firstPublicationDate);
    if (!/^\d+$/.test(id) || !title || !date || /\b(protocol|retraction|erratum|corrigendum|heat stroke|mice|rats)\b/i.test(title)) return [];
    const kind = /meta.analysis|systematic review/i.test(p.pubType) ? "A review of studies" : "A research paper";
    const topic = [
      [/upper (extremit|limb)|\b(arm|hand)\b/i,"using the hand or arm"],
      [/balance|gait|lower[- ]limb|walking/i,"walking, balance or leg movement"],
      [/aphasia|speech|language/i,"speech and language"],
      [/cogniti|memory|attention/i,"thinking and memory"],
      [/quality of life|activities of daily living/i,"day-to-day life"],
      [/motor|movement/i,"getting movement back"],
      [/neuroplastic/i,"how the brain adapts"]
    ].find(([pattern]) => pattern.test(title))?.[1] || "stroke rehab";
    const summary = kind+" about "+topic+". Check who took part and what changed for them.";
    const simpleSummary = (kind === "A review of studies" ? "This looks at several studies on " : "This paper looks at ") +
      topic+". Who took part? What got easier for them, if anything?";
    return [{id:"pmid-"+id,title,simpleSummary,source:"PubMed · "+clean(p.journalTitle || "Europe PMC",100),
      url:"https://pubmed.ncbi.nlm.nih.gov/"+id+"/",date,summary}];
  });
}

async function trials(remote) {
  const data = await read("https://clinicaltrials.gov/api/v2/studies?" + new URLSearchParams({
    "query.cond":"Stroke", "query.term":"AREA[BriefTitle]("+(remote ? remoteTerms : localTerms)+")",
    "query.locn":remote ? 'AREA[LocationCountry]"United States"' : 'AREA[LocationState]("North Carolina" OR "South Carolina")',
    "filter.overallStatus":"RECRUITING", sort:"LastUpdatePostDate:desc", pageSize:60,
    fields:"NCTId,BriefTitle,BriefSummary,EligibilityCriteria,LastUpdatePostDate,OverallStatus,CentralContactEMail,LocationCity,LocationState,LocationStatus,LocationContactEMail,LocationCountry"
  }));
  return data.studies.flatMap(({protocolSection:p}) => {
    const id = p?.identificationModule?.nctId, title = clean(p?.identificationModule?.briefTitle);
    if (!/^NCT\d{8}$/.test(id) || p?.statusModule?.overallStatus !== "RECRUITING" || !title) return [];
    if (remote ? !/tele[- ]?rehab|telehealth|remotely|home[- ]based|remote (monitoring|delivery|training|therapy)/i.test(title)
      : !/rehab|recover|aphasia|walking|gait|training|exercise|balance|mobility|neuroplastic|arm |upper (limb|extremity)/i.test(title)) return [];
    const group = p.contactsLocationsModule;
    const active = (group?.locations || []).filter(l => l.country === "United States" && l.status === "RECRUITING");
    const site = states.map(state=>active.find(l => l.state === state)).find(Boolean) || (remote && active[0]);
    if (!site) return [];
    // Some remote interventions still require living near the clinic.
    const eligibility = p.eligibilityModule?.eligibilityCriteria || "";
    if (remote && !states.includes(site.state) &&
      /\b(?:miles?|kilometers?|kilometres?|drive of|driving distance|transportation to)\b/i.test(eligibility)) return [];
    const email = [...(site.contacts || []), ...(group.centralContacts || [])].map(c => c.email)
      .find(e => typeof e === "string" && /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(e)) || "";
    const place = [clean(site.city),clean(site.state),"Recruiting"].filter(Boolean).join(" · ") +
      (remote ? " · Ask about travel" : "");
    return [{id,title,source:"ClinicalTrials.gov",url:"https://clinicaltrials.gov/study/"+id,
      date:day(p.statusModule.lastUpdatePostDateStruct?.date),summary:clean(p.descriptionModule?.briefSummary),place,email}];
  });
}

function unique(rows) {
  const ids = new Set();
  return rows.filter(row => {
    if (ids.has(row.id)) return false;
    ids.add(row.id);
    return true;
  });
}

export async function strokeFeed(request) {
  const headers = {"Access-Control-Allow-Origin":"*", "X-Content-Type-Options":"nosniff", "X-Robots-Tag":"noindex"};
  if (request.method !== "GET") return new Response(null,{status:405,headers:{...headers,Allow:"GET"}});
  const cache = globalThis.caches?.default;
  const key = new Request(new URL("/.stroke-feed-v3", request.url));
  const hit = await cache?.match(key).catch(()=>null);
  if (hit) return hit;

  const unavailable = new Set();
  const part = (section, task) => task.catch(() => {unavailable.add(section); return [];});
  const [aha, science, research, local, remote] = await Promise.all([
    ...sources.map(source => part("news",headlines(source))), part("papers",papers()),
    part("trials",trials(false)), part("trials",trials(true))
  ]);
  const newest = (a,b) => b.date.localeCompare(a.date);
  const news = unique([...aha,...science].sort(newest)).slice(0,10);
  const results = unique(research.sort(newest)).slice(0,10);
  const studies = unique([...local.slice(0,7),...remote,...local.slice(7)]).slice(0,10);
  headers["Cache-Control"] = "public, max-age=" + (unavailable.size ? 300 : 21600);
  const response = Response.json({updated:new Date().toISOString(),news:news.map(explain),papers:results.map(explain),trials:studies.map(explain),unavailable:[...unavailable]},{headers});
  await cache?.put(key,response.clone()).catch(()=>{});
  return response;
}
