import assert from 'node:assert/strict';
import test from 'node:test';
import {
  W, H, act, createGame, createSoloGame, fallingCells, soloFallInterval, takeAttack
} from '../site/yhwh/ios/touchris-2/engine.js';
import { makeController } from '../site/yhwh/ios/touchris-2/controller.js';

function player(options) {
  const screen = {};
  const idle = () => {};
  const view = {
    game(frame) { screen.frame = frame; },
    home: idle, lobby: idle, pause: idle, result(info) { screen.result = info; }, message: idle
  };
  return { game: makeController(view, options), screen };
}

test('Computer and multiplayer apply the same inputs, gravity, scoring and next pieces', async () => {
  let handlers;
  let time = 0;
  const seed = 943;
  const room = { code: 'ABCDEFGH', seed, seat: 0, send() {}, snapshot() {}, close() {} };
  const options = { now: () => time, seed: () => seed, invite: code => '?room=' + code };
  const computer = player(options);
  const online = player({ ...options, transport: { async createRoom(h) { handlers = h; return room; } } });
  computer.game.computer();
  await online.game.create();
  handlers.onStatus('connected');
  assert.deepEqual(computer.screen.frame.you, online.screen.frame.you);
  for (const action of ['left', 'rotateBack', 'drop', 'right', 'rotate', 'down', 'drop']) {
    time += 1_000;
    for (const { game } of [computer, online]) { game.step(); game.input(action); }
    assert.deepEqual(computer.screen.frame.you, online.screen.frame.you, action);
    assert.equal(computer.screen.frame.speed, online.screen.frame.speed);
  }
  assert.equal(computer.screen.frame.you.pieces, 2);
  assert.equal(online.screen.frame.mode, 'online');
  assert.equal(computer.screen.frame.mode, 'computer');
});

test('solo rounds carry scores forward, award no pressure and restart at round one on loss', () => {
  let time = 0;
  const records = [];
  const { game, screen } = player({
    now: () => time, seed: () => 784, best: 700, soloBest: 15,
    recordBest: (score, mode) => records.push([score, mode])
  });
  game.solo();
  const first = screen.frame.you;
  assert.equal(screen.frame.mode, 'solo');
  assert.equal(screen.frame.best, 15);
  assert.equal(screen.frame.rival, null);
  const originalGoals = first.goals;
  // Leave one lantern directly under the falling pair, with two matching neighbors.
  first.board.forEach(row => row.fill(null));
  const floor = first.board.at(-1);
  for (let x = 0; x < 3; x++) floor[x] = { color: 0, goal: x === 0 };
  first.goals = 1;
  first.active.x = 3;
  first.active.colors = [0, 1];
  game.input('drop');
  const clearedScore = first.score;
  assert.ok(clearedScore > 15);
  assert.equal(first.status, 'won');
  assert.equal(screen.result.rematchLabel, 'Next round');
  assert.deepEqual(records.at(-1), [clearedScore, 'solo']);
  game.rematch();
  const second = screen.frame.you;
  assert.equal(screen.frame.round, 2);
  assert.equal(screen.frame.best, clearedScore);
  assert.equal(second.score, clearedScore);
  assert.ok(second.goals > originalGoals);
  assert.equal(screen.frame.rival, null);
  game.pause();
  const y = second.active.y;
  time += 10_000;
  game.step();
  assert.equal(second.active.y, y);
  game.resume();
  second.board.forEach(row => row.fill(null));
  second.board[1].forEach((_, x, row) => { row[x] = { color: x % 3, goal: true }; });
  second.goals = second.board[1].length;
  second.active.colors = [2, 0];
  game.input('drop');
  assert.equal(second.status, 'lost');
  assert.equal(screen.result.rematchLabel, 'Play again');
  game.rematch();
  assert.equal(screen.frame.round, 1);
  assert.equal(screen.frame.you.score, 0);
  assert.ok(screen.frame.best >= clearedScore);
});

test('solo rounds deal reproducible lantern layouts with room to play', () => {
  for (const seed of [1, 2, 159, 324, 9482]) {
    for (const round of [1, 2, 6, 15, 35, 74]) {
      const game = createSoloGame(seed, round, 1200);
      assert.deepEqual(game, createSoloGame(seed, round, 1200));
      assert.equal(game.score, 1200);
      assert.equal(game.round, round);
      assert.equal(game.goals, game.board.flat().filter(cell => cell?.goal).length);
      assert.ok(game.board.slice(0, 4).flat().every(cell => cell === null));
      assert.equal(fallingCells(game).length, 2);
      assert.equal(game.next.length, 2);
      // Lock two loose sparks of a fourth color. They cannot clear any preseeded lanterns.
      game.active.colors = [3, 3];
      act(game, 'drop');
      assert.equal(game.score, 1200);
      assert.equal(game.status, 'playing');
    }
  }
  const opening = createSoloGame(93);
  const later = createSoloGame(93, 10);
  assert.ok(opening.goals < later.goals);
  assert.ok(opening.board.findIndex(row => row.some(Boolean)) > later.board.findIndex(row => row.some(Boolean)));
  assert.ok(soloFallInterval(1) > soloFallInterval(2));
  assert.ok(soloFallInterval(2) >= soloFallInterval(2, 45));
  assert.ok(soloFallInterval(74, 500) > 0);
});

test('clearing the last solo lantern scores the round and generates no pressure', () => {
  for (const game of [createSoloGame(21), createGame(21)]) {
    game.board = Array.from({length: H}, () => Array(W).fill(null));
    game.goals = 1;
    game.active = { x: 3, y: 0, rotation: 0, colors: [1, 1] };
    for (let x = 0; x < 3; x++) game.board[H - 1][x] = { color: 1, goal: x === 0 };
    act(game, 'drop');
    assert.equal(game.score, 100);
    assert.equal(game.status, 'won');
    assert.equal(takeAttack(game), game.round ? 0 : 1);
  }
});

test('solo top-out ends the current run', () => {
  const game = createSoloGame(9);
  game.active = { x: 0, y: 0, rotation: 0, colors: [0, 1] };
  game.board[0][Math.floor(W / 2)] = { color: 1, goal: true };
  game.goals++;
  act(game, 'drop');
  assert.equal(game.status, 'lost');
  assert.equal(game.active, null);
});
