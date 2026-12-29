import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { familyRelease } from "../ios-family.mjs";

const prefix = "/yhwh/ios/family/";
const invite = "0123456789abcdef".repeat(2);
const bundle = `${invite}/ancestral/v1.2-3/app.ipa`;
const request = (path, options) => new Request(new URL(path, "https://example.com"), options);

const apps = [
  "tabulate",
  "touchris-2", "ancestral", "dos-loom", "yhwh-mobile", "yhwh-helth", "yhwh-journal", "yhwh-health",
  "yhwh-weather", "yhwh-cloud", "we-board", "nostalgia", "optimal",
];

test("listed iOS apps have install controls and signing identifiers", () => {
  const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
  const ios = read("site/yhwh/ios/index.html");
  const validator = read("tools/ios-family-manifest.py");
  const cards = Array.from(ios.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g), match => match[1]);
  assert.equal(cards.length, apps.length);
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
  assert.ok(ios.includes('href="https://yhwh-health.rskottap.workers.dev/"'));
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
