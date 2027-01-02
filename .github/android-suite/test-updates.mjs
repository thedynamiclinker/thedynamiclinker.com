import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

// The publisher injects these two modules at build time.
const code = readFileSync(new URL("./catalog.mjs", import.meta.url), "utf8");
async function load(additionalApps) {
  const source = code.replace('import releases from "./updates.json";',
    "const releases = " + JSON.stringify({schema:1, apps:[], additionalApps}) + ";")
    .replace('import catalog from "./index.html";', 'const catalog = "Android";');
  const {default:worker} = await import("data:text/javascript," + encodeURIComponent(source));
  return (path, method="GET") => worker.fetch(new Request("https://ld0.org/yhwh/android/mobile/" + path, {method}));
}

for (const [slug,packageName] of [["abc-house","org.ld0.abchouse"],["lutube","org.ld0.lutube"]]) {
  const app = {packageName,versionCode:12,versionName:"1.6.0",url:"https://ld0.org/yhwh/android/"+slug+".apk"};
  const route = "update/"+slug+"/";
  test(slug+" offers only a newer build from the fixed download path",async()=>{
    const fetch = await load([app]);
    for (const method of ["GET","HEAD"]) {
      const upgrade = fetch(route+"9?url=https://example.org/untrusted.apk",method);
      assert.equal(upgrade.status,302);
      assert.equal(upgrade.headers.get("Location"),app.url);
      assert.equal(upgrade.headers.get("Cache-Control"),"no-store");
      for (const code of [12,13]) {
        const current = fetch(route+code,method);
        assert.equal(current.status,200);
        assert.equal(current.headers.get("Location"),null);
        if (method==="GET") assert.match(await current.text(),code===12?/up to date/:/newer/);
        else assert.equal(current.body,null);
      }
    }
    for (const bad of ["0","-1","abc","1/2",""]) assert.equal(fetch(route+bad).status,404);
    assert.equal(fetch(route+"1","POST").status,405);
    assert.equal(fetch("update/unknown/1").status,404);
    assert.equal((await fetch("updates.json").json()).additionalApps[0].url,app.url);
    assert.equal(await fetch("").text(),"Android");
  });
  test(slug+" rejects missing, ambiguous or incorrect packages",async()=>{
    for (const apps of [[],[app,app],[{...app,url:"https://example.org/other.apk"}],[{...app,versionCode:"12"}]]) {
      assert.equal((await load(apps))(route+"3").status,503);
    }
  });
}
