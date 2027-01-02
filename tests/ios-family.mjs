import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { familyRelease } from "../ios-family.mjs";

const prefix = "/yhwh/ios/family/";
const invite = "0123456789abcdef".repeat(2);
const bundle = `${invite}/ancestral/v1.2-3/app.ipa`;
const request = (path, options) => new Request(new URL(path, "https://example.com"), options);

const personal = "abc12345".repeat(4);
const privateBase = `https://yhwh-health-ios.rskottap.workers.dev/${personal}/`;
const build = { build: "19-r1", expires: "2099-01-01T00:00:00Z" };
const installer = readFileSync(new URL("../site/yhwh/ios/family-install.js", import.meta.url), "utf8");

async function openCOO(hash, { saved = new Map(), origin = "https://ld0.org", release = build } = {}) {
  const location = new URL(origin + "/yhwh/ios/" + hash);
  const elements = ["yhwh-journal", "ancestral", "wobot"].map(app => ({
    dataset: { app, updateLabel: app === "wobot" ? "Update Wobot" : "" },
    textContent: app === "wobot" ? "Install Wobot" : app,
    href: "todo/", addEventListener() {}, setAttribute() {},
    removeAttribute(name) { delete this[name]; },
  }));
  const calls = [];
  runInNewContext(installer, {
    location, window: { addEventListener() {} },
    history: { replaceState(_, __, path) { location.href = new URL(path, location); } },
    localStorage: { getItem: k => saved.get(k), setItem: (k, v) => saved.set(k, v) },
    document: {
      getElementById: () => ({ scrollIntoView() {} }),
      querySelectorAll: () => elements,
      querySelector: query => query.startsWith(".family-install") ? elements[0] : {},
    },
    async fetch(url, options) {
      calls.push({ url, options });
      const item = url.startsWith(privateBase) ? release : { ...build, build: "55-r5" };
      const apps = { "yhwh-journal": item, ancestral: build, wobot: build };
      return { ok: !!item, json: async () => ({ apps }) };
    },
  });
  await new Promise(resolve => setImmediate(resolve));
  return { hash: location.hash, calls, labels: elements.map(e => e.textContent),
    links: elements.map(e => decodeURIComponent(e.href || "")) };
}

test("Wobot uses the current signed family manifest for installs and updates", async () => {
  const saved = new Map();
  const guest = await openCOO("#wobot", { saved });
  assert.equal(guest.links[2], "todo/");
  const first = await openCOO("#family=" + invite, { saved });
  assert.equal(first.labels[2], "Install Wobot");
  const target = "itms-services://?action=download-manifest&url=https://ld0.org" + prefix + invite + "/wobot/19-r1/manifest.plist";
  assert.equal(first.links[2], target);
  saved.set("ld0.coo.requested.wobot", "18-r1");
  const next = await openCOO("#wobot", { saved });
  assert.equal(next.labels[2], "Update Wobot");
  assert.equal(next.links[2], target);
  saved.set("ld0.coo.requested.wobot", build.build);
  assert.equal((await openCOO("#wobot", { saved })).labels[2], "Install Wobot");
});

test("a journal invite is scrubbed, remembered and isolated from the family catalog", async () => {
  const saved = new Map([["ld0.coo.family", invite]]);
  for (const fragment of ["#journal=" + personal, "#yhwh-journal"]) {
    const { hash, calls, links } = await openCOO(fragment, { saved });
    assert.ok(!hash.includes(personal));
    assert.deepEqual(calls.map(c => c.url).sort(), [prefix + invite + "/releases.json", privateBase + "releases.json"]);
    const { credentials, redirect, referrerPolicy, cache } = calls.find(c => c.url.startsWith(privateBase)).options;
    assert.deepEqual([credentials, redirect, referrerPolicy, cache], ["omit", "error", "no-referrer", "no-store"]);
    assert.equal(links[0], "itms-services://?action=download-manifest&url=" + privateBase + "yhwh-journal/19-r1/manifest.plist");
    assert.ok(links[1].endsWith(prefix + invite + "/ancestral/19-r1/manifest.plist"));
    assert.equal(saved.get("ld0.coo.family"), invite);
  }
});

test("no public or shared install if the journal invite or signed release is unusable", async () => {
  for (const [fragment, origin] of [["#journal=" + personal.toUpperCase()], ["#journal=" + personal + "/extra"],
    ["#journal=" + personal, "https://thedynamiclinker.com"]]) {
    const page = await openCOO(fragment, { origin });
    assert.equal(page.hash, "");
    assert.equal(page.calls.length, 0);
    assert.equal(page.links[0], "");
  }
  const saved = new Map([["ld0.coo.family", invite]]);
  assert.equal((await openCOO("", { saved })).links[0], "todo/");
  for (const release of [null, { ...build, build: "19" }, { ...build, expires: "2020-01-01T00:00:00Z" }]) {
    const { links } = await openCOO("#journal=" + personal, { saved, release });
    assert.equal(links[0], "");
    assert.ok(links[1].startsWith("itms-services:"));
  }
});

const apps = [
  "wobot", "ytdl", "tabulate",
  "touchris-2", "ancestral", "bts-house", "bts-ideas", "go-stroke-yourself", "dos-loom", "yhwh-mobile", "yhwh-helth", "yhwh-journal", "yhwh-health",
  "yhwh-weather", "yhwh-cloud", "we-board", "nostalgia", "optimal",
];

test("ABC House and BTS House open independently and family builds are distinct from personal downloads", () => {
  const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
  const ios = read("site/yhwh/ios/index.html");
  const validator = read("tools/ios-family-manifest.py");
  const cards = Array.from(ios.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g), match => match[1]);
  assert.equal(cards.length, apps.length + 2);
  const personal = cards.filter(html => html.includes('href="/yhwh/ios/LuTube-unsigned.ipa"'));
  assert.equal(personal.length, 1);
  assert.doesNotMatch(personal[0], /data-app=|class="family-install"|itms-services:/);
  const web = cards.filter(html => html !== personal[0] && !html.includes('class="family-install"'));
  assert.equal(web.length, 1);
  assert.ok(web[0].includes('class="app" href="/abc-house/"'));
  assert.ok(web[0].includes('src="/abc-house/icon-192.png"'));
  assert.match(web[0], /Share → Add to Home Screen/);
  assert.doesNotMatch(web[0], /data-app=|itms-services:|\.ipa\b/);
  const bts = cards.find(html => html.includes('data-app="bts-house"'));
  assert.match(bts, /class="app" href="\/bts-house\/"/);
  assert.match(bts, /src="\/bts-house\/icon-192\.png"/);
  assert.match(bts, /Share → Add to Home Screen/);
  assert.match(bts, /data-signed-only hidden>\s*<a class="family-install" data-app="bts-house"/);
  assert.match(validator, /"bts-house": "org\.rootenterprise\.btshouse"/);
  const ideas = cards.find(html => html.includes('data-app="bts-ideas"'));
  assert.ok(ideas.includes('href="/bts-ideas/"'));
  assert.ok(ideas.includes('/yhwh/ios/BTSIdeas-unsigned.ipa'));
  assert.ok(validator.includes('"bts-ideas": "org.rootenterprise.btsideas"'));
  const stroke = cards.find(html => html.includes('data-app="go-stroke-yourself"'));
  assert.ok(stroke.includes('href="/go-stroke-yourself/"'));
  assert.ok(stroke.includes('/yhwh/ios/GoStrokeYourself-unsigned.ipa'));
  assert.ok(validator.includes('"go-stroke-yourself": "org.rootenterprise.gostrokeyourself"'));
  for (const app of apps) {
    const card = cards.find(html => html.includes('class="family-install" data-app="' + app + '"'));
    assert.ok(card, app + " has an install card");
    assert.ok(card.includes('data-install-status="' + app + '"'));
    assert.match(validator, new RegExp('"' + app + '": "[a-z][a-zA-Z0-9.-]+"'));
  }
});

test("all app manifests and the release index have private typed responses", async () => {
  const files = apps.map(app => [app + "/1_B-2/manifest.plist", "text/xml"]);
  files.push(["releases.json", "application/json"]);
  for (const [file, type] of files) {
    const key = `${invite}/${file}`;
    const bucket = {
      async get(readKey) {
        assert.equal(readKey, key);
        return { size: 3, body: "abc" };
      },
    };
    const response = await familyRelease(request(prefix + key), bucket);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "abc");
    assert.equal(response.headers.get("content-type").split(";")[0], type);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  }
});

test("bucket initialization and unpublished or unrecognized release paths fail closed", async () => {
  for (const bucket of [undefined, { get: async () => null }]) {
    assert.equal((await familyRelease(request(prefix + bundle), bucket)).status, 404);
  }
  for (const path of [
    "/elsewhere", prefix, prefix + invite + "/", prefix + bundle + "/",
    prefix + bundle.replace(invite, "aaaa"), prefix + bundle.replace(invite, invite.toUpperCase()),
    prefix + bundle.replace("ancestral", "other"), prefix + bundle.replace("app.ipa", "private.txt"),
    prefix + bundle.replace("v1.2-3", "_1"), prefix + bundle.replace("v1.2-3", "v1..2"),
    prefix + bundle.replace("v1.2-3", "a".repeat(65)), prefix + bundle.replace("app.ipa", "%2Fapp.ipa"),
  ]) {
    const response = await familyRelease(request(path), {});
    assert.equal(response.status, 404, path);
  }
  const response = await familyRelease(request(prefix + bundle, { method: "POST" }), {});
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, HEAD");
});

test("HEAD retrieves IPA metadata without opening a body", async () => {
  const response = await familyRelease(request(prefix + bundle, { method: "HEAD" }), {
    head: async key => {
      assert.equal(key, bundle);
      return { size: 42, httpEtag: '"example"' };
    },
  });
  assert.equal(response.status, 200);
  assert.equal(response.body, null);
  assert.equal(response.headers.get("content-type"), "application/octet-stream");
  assert.equal(response.headers.get("content-length"), "42");
  assert.equal(response.headers.get("accept-ranges"), "bytes");
  assert.equal(response.headers.get("etag"), '"example"');
});

test("IPA delivery streams full and partial bodies and reports invalid ranges", async () => {
  const bucket = {
    head: async () => ({ size: 6 }),
    async get(key, { range }) {
      assert.equal(key, bundle);
      if (!range) return { size: 6, body: "abcdef" };
      switch (range.get("Range")) {
        case "bytes=2-3": return { size: 6, body: "cd", range: { offset: 2, length: 2 } };
        case "bytes=7-": throw new Error("range not satisfiable (10039)");
        default: assert.fail("unexpected range");
      }
    },
  };
  const serve = headers => familyRelease(request(prefix + bundle, { headers }), bucket);
  const partial = await serve({ Range: "bytes=2-3" });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get("content-range"), "bytes 2-3/6");
  assert.equal(partial.headers.get("content-length"), "2");
  assert.equal(await partial.text(), "cd");
  const outside = await serve({ Range: "bytes=7-" });
  assert.equal(outside.status, 416);
  assert.equal(outside.headers.get("content-range"), "bytes */6");
  for (const headers of [{}, { Range: "bytes=2-3", "If-Range": '"previous"' }]) {
    const full = await serve(headers);
    assert.equal(full.status, 200);
    assert.equal(await full.text(), "abcdef");
  }
});

test("journal downloads and original Health installs have independent routes", () => {
  const read = path => readFileSync(new URL("../site/" + path, import.meta.url), "utf8");
  const ios = read("yhwh/ios/index.html");
  const android = read("yhwh/android/mobile/index.html");
  for (const page of [ios, android]) {
    assert.ok(page.includes('content="noindex, nofollow"'));
    assert.equal(page.split('id="yhwh-helth"').length, 2);
    assert.ok(page.includes('src="/yhwh/icons/yhwh-helth.png"'));
    assert.equal(page.split('id="yhwh-journal"').length, 2);
  }
  assert.ok(ios.includes('href="https://hlth.fit/"'));
  const helth = ios.split('<article id="yhwh-helth"')[1].split('</article>')[0];
  assert.ok(helth.includes('href="https://ld-yhwh-helth.beforeweknowhow.workers.dev/"'));
  assert.ok(helth.includes('href="/yhwh/ios/yhwh-helth-unsigned.ipa"'));
  assert.match(helth, /Apple signing required/);
  assert.ok(ios.includes('href="/yhwh/ios/yhwh-journal-unsigned.ipa"'));
  assert.ok(ios.includes('href="/yhwh/ios/yhwh-health-unsigned.ipa"'));
  assert.ok(read("_redirects").includes("yhwhs-sacred-landfill/yhwh-health/releases/download/ios-build/"));
  for (const name of ["yhwh-helth", "yhwh-journal", "yhwh-health"]) {
    assert.ok(android.includes('href="/yhwh/android/' + name + '.apk"'));
  }
});

test("family invite is isolated to the COO origin, remembered and stripped from navigation", async () => {
  const saved = new Map();
  const opened = await openCOO("#family=" + invite, { saved });
  assert.equal(opened.hash, "");
  assert.equal(saved.get("ld0.coo.family"), invite);
  assert.equal(opened.calls.length, 1);
  assert.equal(opened.calls[0].options.credentials, "omit");
  assert.equal(opened.calls[0].options.referrerPolicy, "no-referrer");
  assert.equal(opened.links[0], "todo/");
  assert.ok(opened.links[1].endsWith("/ancestral/19-r1/manifest.plist"));
  assert.equal((await openCOO("", {saved})).links[1], opened.links[1]);
  for (const origin of ["https://thedynamiclinker.com", "http://ld0.org"]) {
    const other = await openCOO("#family=" + invite, {saved, origin});
    assert.equal(other.hash, "");
    assert.equal(other.calls.length, 0);
  }
});

test("organizer help links to cloud signing and accepts no keys or commands", () => {
  const html = readFileSync(new URL("../site/yhwh/ios/todo/index.html", import.meta.url), "utf8");
  assert.match(html, /actions\/workflows\/coo-family\.yml/);
  assert.match(html, /ld-coo-publisher/);
  assert.doesNotMatch(html, /curl |bash|setup\.sh|original computer|<pre|<(?:input|form|textarea)\b/i);
});
