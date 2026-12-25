import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => readFileSync(new URL("../site/yhwh/ios/" + name, import.meta.url), "utf8");
const html = read("index.html");
const script = read("family-install.js");
const slugs = [...html.matchAll(/class="family-install" data-app="([^"]+)"/g)].map(m => m[1]);
const fixture = "b".repeat(32);
async function render(hash, expires) {
  const links = slugs.map(app => ({ dataset:{app}, href:"todo/", addEventListener(){} }));
  const base = "/yhwh/ios/family/" + fixture + "/";
  const apps = Object.fromEntries(slugs.map(app => [app, {build:"test-1", expires}]));
  const context = {
    document:{querySelectorAll:()=>links, querySelector:()=>({}), getElementById:()=>({})},
    window:{addEventListener(){}}, history:{replaceState(){}},
    location:{hash}, localStorage:{getItem(){},setItem(){}},
    fetch: async (url, options) => {
      assert.equal(url, base + "releases.json");
      assert.equal(options.redirect, "error");
      return {ok:true, json:async()=>({apps})};
    }
  };
  vm.runInNewContext(script, context, {timeout:1000});
  await new Promise(resolve => setImmediate(resolve));
  return links;
}

test("ten controls resolve to their own signed manifest with a synthetic catalog", async () => {
  assert.equal(new Set(slugs).size, 10);
  for (const {href, dataset} of await render("#family=" + fixture,"2099-01-01T00:00:00Z")) {
    const link = new URL(href);
    assert.equal(link.protocol,"itms-services:");
    assert.equal(link.searchParams.get("action"), "download-manifest");
    assert.equal(link.searchParams.get("url"),"https://ld0.org/yhwh/ios/family/" + fixture + "/" + dataset.app + "/test-1/manifest.plist");
  }
});
test("invalid, missing and expired invites never expose an install link", async () => {
  for (const hash of ["", "#family=invalid", "#family=" + fixture]) {
    for (const link of await render(hash, "2000-01-01T00:00:00Z")) assert.equal(link.href, "todo/");
  }
});
