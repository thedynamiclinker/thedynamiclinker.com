import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { upload } from "./worker.mjs";

test("Only the release workflow can stage its own current file", async () => {
  const repo = "notarealdeveloper/nostalgia", ref = "refs/heads/master";
  const key = "nostalgia.zip", url = "https://thedynamiclinker.com/api/mobile-builds/" + key;
  const payload = {repository:repo, repository_id:"1489565628", ref, event_name:"workflow_run",
    workflow_ref:repo + "/.github/workflows/ld-downloads.yml@" + ref, sub:"repo:notarealdeveloper@28633680/nostalgia@1489565628:ref:" + ref};
  const body = "data", digest = "a".repeat(64), sha = "1".repeat(40);
  const request = new Request(url, {method:"PUT", body, headers:{"Content-Length":"4",
    Authorization:"Bearer test", "X-Content-Sha256":digest, "X-Source-Sha":sha, "X-Source-Run":"123", "X-Source-Number":"2"}});
  let item;
  const bucket = {head:async () => item, put:async (_, __, opt) => item = {size:4,...opt}};
  const put = (changes, file = key) => upload(request, bucket, file, async (_, __, options) => {
    if (file === key) assert.equal(options.audience, [url, sha, "2", "123", digest].join(":"));
    return {payload:{...payload,...changes}};
  });
  for (const invalid of [{ref:"refs/heads/other"}, {repository_id:"9"}, {workflow_ref:"x"}, {event_name:"pull_request"}])
    assert.equal((await put(invalid)).status,403);
  assert.equal((await put({}, "loom.apk")).status,403);
  assert.equal((await put({})).status,201);
  assert.equal(item.sha256,digest);
  assert.equal((await put({})).status,200);
  const head = await worker.fetch(new Request(url,{method:"HEAD"}),{BUILDS:bucket});
  assert.equal(head.headers.get("etag"), '"sha256-' + digest + '"');
  item.customMetadata.number = "3";
  item.customMetadata.digest = "b".repeat(64);
  assert.equal((await put({})).status,409);
});

for (const key of ["helth.apk", "helth.ipa"]) test(key + " requires the Helth release workflow on master", async () => {
  const repo = "new-human-shell/yhwh-helth", ref = "refs/heads/master";
  const url = "https://thedynamiclinker.com/api/mobile-builds/" + key;
  const payload = {repository:repo, repository_id:"1516209664", ref, event_name:"workflow_run",
    workflow_ref:repo + "/.github/workflows/ld-downloads.yml@" + ref, sub:"repo:new-human-shell@360067922/yhwh-helth@1516209664:ref:" + ref};
  const request = new Request(url,{method:"PUT",body:"test",headers:{"Content-Length":"4",
    Authorization:"Bearer test","X-Content-Sha256":"a".repeat(64),"X-Source-Sha":"1".repeat(40),"X-Source-Run":"1","X-Source-Number":"1"}});
  const put = changes => upload(request,{head:async()=>null,put:async()=>true},key,async()=>({payload:{...payload,...changes}}));
  assert.equal((await put({})).status,201);
  const old = "refs/heads/main";
  const workflow_ref = payload.workflow_ref.replace(ref, old);
  const sub = payload.sub.replace(ref, old);
  for (const invalid of [{ref:old}, {workflow_ref}, {sub}, {ref:old, workflow_ref, sub}])
    assert.equal((await put(invalid)).status,403);
  assert.equal((await put({sub:"repo:new-human-shell/yhwh-helth:ref:"+ref})).status,403);
});
