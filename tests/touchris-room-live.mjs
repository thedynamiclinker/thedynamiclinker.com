import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";

const [hostOrigin, guestOrigin = hostOrigin] = process.argv.slice(2);
if (!hostOrigin) throw new Error("Supply the two origins serving the hub.");
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const code = Array.from(randomBytes(8), byte => alphabet[byte % alphabet.length]).join("");
const endpoint = "/yhwh/ios/touchris-2/api/room";
const bare = {seen: 0, seenSnapshot: 0, messages: []};

function seat(origin) {
  const token = randomBytes(24).toString("hex");
  return async (action, fields = {}) => {
    const response = await fetch(new URL(endpoint, origin), {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({code, token, action, ...fields}),
      signal: AbortSignal.timeout(10000)
    });
    assert.equal(response.status, 200, `${origin} ${action}: ${response.status}`);
    return response.json();
  };
}
const host = seat(hostOrigin);
const guest = seat(guestOrigin);
const created = await host("create");
try {
  const joined = await guest("join");
  try {
    assert.equal(created.seat, 0);
    assert.equal(joined.seat, 1);
    assert.equal(joined.seed, created.seed);
    const messages = [{id: 1, data: {type: "attack", count: 2}}];
    const snapshot = {points: 8};
    const posted = await host("sync", {...bare, messages, revision: 1, snapshot});
    assert.equal(posted.accepted, 1);
    const received = await guest("sync", bare);
    assert.equal(received.peer, "connected");
    assert.deepEqual(received.messages, messages);
    assert.deepEqual(received.snapshot, {data: snapshot, revision: 1});
  } finally {
    await guest("leave");
  }
  assert.equal((await host("sync", bare)).peer, "left");
} finally {
  await host("leave");
}
console.log("Two seats paired, exchanged an attack and board snapshot, and left.");
