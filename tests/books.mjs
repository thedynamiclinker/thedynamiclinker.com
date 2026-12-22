import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.mjs";
import alias from "../alias.mjs";

const home = "https://thedynamiclinker.com";
const ld = "https://ld0.org";
const token = "a".repeat(64);
const post = {method:"POST", headers:{Origin:ld, "Content-Type":"application/json",
  Cookie:"omit", Authorization:"omit"}, body:'{"book":"samuel"}', duplex:"half"};

test("both domains reach only the customer routes, without forwarding cookies or credentials", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url instanceof Request) return worker.fetch(url, {});
    assert.equal(init.redirect, "manual");
    calls.push({url, init});
    return Response.json({mode:"sandbox"});
  });
  for (const route of ["catalog",token,"start",...["quote","checkout","support"].map(a=>token+"/"+a)]) {
    const read = route==="catalog" || route===token;
    const request = new Request(ld+"/api/books/"+route+"?ignore=yes",read?{}:post);
    const result = await alias.fetch(request, {HUB_ORIGIN:home});
    assert.equal((await result.json()).mode,"sandbox");
    const {url, init} = calls.at(-1);
    assert.equal(url,"https://history.dog/api/order/ld/"+route);
    assert.deepEqual([...init.headers.keys()],read?[]:["content-type","origin"]);
    if (!read) assert.equal(await new Response(init.body).text(),post.body);
  }
  assert.equal(calls.length,6);
});

test("reject privileged, unknown and cross-origin requests before contacting the press", async t => {
  t.mock.method(globalThis,"fetch",()=>assert.fail("unexpected network request"));
  const call = (route,init)=>worker.fetch(new Request(home+"/api/books/"+route,init),{});
  for (const route of ["admin/orders","stripe","print/"+token+"/cover.pdf","runner/sample",token+"/reading.pdf","start"])
    assert.equal((await call(route)).status,404);
  assert.equal((await call("start",{...post,headers:{...post.headers,Origin:"https://example.com"}})).status,403);
});
