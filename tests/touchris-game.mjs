import assert from 'node:assert/strict';
import test from 'node:test';
import { makeController } from '../site/yhwh/ios/touchris-2/controller.js';

function player(options) {
  const screen = {};
  const idle = () => {};
  const view = {
    game(frame) { screen.frame = frame; },
    home: idle, lobby: idle, pause: idle, result: idle, message: idle
  };
  return { game: makeController(view, options), screen };
}

test('Practice and multiplayer apply the same inputs, gravity, scoring and next pieces', async () => {
  let handlers;
  let time = 0;
  const seed = 943;
  const room = { code: 'ABCDEFGH', seed, seat: 0, send() {}, snapshot() {}, close() {} };
  const options = { now: () => time, seed: () => seed, invite: code => '?room=' + code };
  const solo = player(options);
  const online = player({ ...options, transport: { async createRoom(h) { handlers = h; return room; } } });
  solo.game.solo();
  await online.game.create();
  handlers.onStatus('connected');
  assert.deepEqual(solo.screen.frame.you, online.screen.frame.you);
  for (const action of ['left', 'rotateBack', 'drop', 'right', 'rotate', 'down', 'drop']) {
    time += 1_000;
    for (const { game } of [solo, online]) { game.step(); game.input(action); }
    assert.deepEqual(solo.screen.frame.you, online.screen.frame.you, action);
    assert.equal(solo.screen.frame.speed, online.screen.frame.speed);
  }
  assert.equal(solo.screen.frame.you.pieces, 2);
  assert.equal(online.screen.frame.mode, 'online');
  assert.equal(solo.screen.frame.mode, 'solo');
});
