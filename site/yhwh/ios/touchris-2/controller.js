import { W, H, createGame, createSoloGame, soloFallInterval, act, tick, planBotTurn, addPressure, takeAttack } from './engine.js';
import { createRoom, joinRoom } from './net.js';

const baseFallInterval = 960;
const minFallInterval = 420;
const botStepInterval = 300;
const gravityInterval = pieces => Math.max(minFallInterval, baseFallInterval - pieces * 5);

const actions = new Set(['left', 'right', 'rotate', 'rotateBack', 'down', 'drop']);

function boardSnapshot(game) {
  return {
    tiles: game.board.map(row => row.map(cell => cell ? 1 + cell.color + (cell.goal ? 3 : 0) : 0).join('')).join(''),
    active: game.active, next: game.next, status: game.status, goals: game.goals, score: game.score,
    pieces: game.pieces, chain: game.chain, pending: game.pending
  };
}

function readBoard(data) {
  if (!data || typeof data.tiles !== 'string' || data.tiles.length !== W * H || /[^0-6]/.test(data.tiles)) return null;
  const palette = pair => Array.isArray(pair) && pair.length === 2 && pair.every(n => Number.isInteger(n) && n >= 0 && n < 3);
  if (!palette(data.next) || !['playing', 'won', 'lost'].includes(data.status)) return null;
  if (!['goals','score','pieces','chain','pending'].every(key => Number.isSafeInteger(data[key]) && data[key] >= 0)) return null;
  if (data.active && !(Number.isInteger(data.active.x) && data.active.x >= 0 && data.active.x < W &&
      Number.isInteger(data.active.y) && data.active.y >= 0 && data.active.y < H &&
      [0, 1, 2, 3].includes(data.active.rotation) && palette(data.active.colors))) return null;
  return { ...data, board: Array.from({length:H}, (_, y) => Array.from({length:W}, (_, x) => {
    const v = Number(data.tiles[y * W + x]);
    return v ? { color: (v - 1) % 3, goal: v > 3 } : null;
  })) };
}

export function makeController(view, options = {}) {
  const transport = options.transport || { createRoom, joinRoom };
  const now = options.now || (() => performance.now());
  const seed = options.seed || (() => crypto.getRandomValues(new Uint32Array(1))[0]);
  const invite = options.invite || (code => new URL('./?room=' + code, location.href).href);
  let best = Number.isSafeInteger(options.best) && options.best > 0 ? options.best : 0;
  let soloBest = Number.isSafeInteger(options.soloBest) && options.soloBest > 0 ? options.soloBest : 0;
  let generation = 0, mode = '', scene = 'home', room = null, round = 0;
  let you, rival, result, locallyPaused, peerPaused, linkStatus, readyLocal, readyPeer;
  let disconnectEnd = false, lastGravity, nextBot, reported;
  let botMoves = [];

  function send(message) {
    room?.send({ ...message, round });
  }
  function snapshot() {
    if (room && you) room.snapshot({ round, board: boardSnapshot(you) });
  }
  function blocked() {
    return locallyPaused || peerPaused || (mode === 'online' && linkStatus !== 'connected');
  }
  function resetClocks() {
    lastGravity = now();
    nextBot = lastGravity + botStepInterval;
  }
  function fallInterval() {
    return mode === 'solo' ? soloFallInterval(round, you.pieces) : gravityInterval(you.pieces);
  }
  function render() {
    if (scene === 'game') {
      if (blocked()) {
        const info = locallyPaused ? ['Paused', 'Resume when you’re ready.'] :
          peerPaused ? ['Rival paused', 'The duel resumes when your rival is ready.'] :
          ['Reconnecting', 'The boards are paused while both phones reconnect.'];
        view.pause({title:info[0], detail:info[1], canResume:!!locallyPaused});
        return;
      }
      const speed = 1 + Math.floor((baseFallInterval - fallInterval()) / 60);
      view.game({ you, rival, mode, round, speed, best:mode === 'solo' ? soloBest : best, rivalName:mode === 'computer' ? 'Fox' : 'Rival', status:'' });
    } else if (scene === 'lobby') {
      view.lobby({code:room?.code || '', link:room ? invite(room.code) : '',
        status:room ? (linkStatus === 'reconnecting' ? 'Reconnecting to the room…' : 'Waiting for your rival…') : 'Opening the room…',
        canShare:!!room});
    } else if (scene === 'result' && mode === 'solo') {
      view.result(result);
    } else if (scene === 'result') {
      view.result({ ...result, rematchLabel:readyLocal ? 'Waiting for rival…' : readyPeer ? 'Accept rematch' : 'Play again',
        canRematch:!disconnectEnd && !readyLocal });
    }
  }
  function start(index, roundSeed, score = 0) {
    round = index;
    you = mode === 'solo' ? createSoloGame(roundSeed, round, score) : createGame(roundSeed);
    rival = mode === 'solo' ? null : createGame(roundSeed);
    botMoves = [];
    readyLocal = readyPeer = locallyPaused = peerPaused = reported = false;
    disconnectEnd = false;
    scene = 'game';
    resetClocks();
    snapshot();
    render();
  }
  function finish(winner, reason) {
    if (scene !== 'game') return;
    const won = winner === (room?.seat ?? 0);
    const rivalName = mode === 'computer' ? 'Fox' : 'Your rival';
    result = { title:won ? 'You won!' : rivalName + ' won!',
      detail:reason === 'cleared' ? (won ? 'You cleared your last lantern.' : rivalName + ' cleared the last lantern.')
           : (won ? rivalName + ' ran out of space.' : 'Your board ran out of space.') };
    scene = 'result';
    render();
  }
  function adjudicate(player, status) {
    const winner = status === 'won' ? player : 1 - player;
    const reason = status === 'won' ? 'cleared' : 'full';
    if (room) send({type:'result', winner, reason});
    finish(winner, reason);
  }
  function afterMove(game, side) {
    if (mode === 'solo') {
      if (you.score > soloBest) {
        soloBest = you.score;
        options.recordBest?.(soloBest, mode);
      }
      render();
      if (you.status === 'playing') return;
      const cleared = you.status === 'won';
      result = {
        title: cleared ? 'Round ' + round + ' clear!' : 'Game over',
        detail: cleared ? 'All lanterns cleared. Score ' + you.score.toLocaleString() + '.'
                        : 'Round ' + round + ' · Score ' + you.score.toLocaleString(),
        rematchLabel: cleared ? 'Next round' : 'Play again'
      };
      scene = 'result';
      render();
      return;
    }
    if (game === you && you.score > best) {
      best = you.score;
      options.recordBest?.(best, mode);
    }
    const amount = takeAttack(game);
    if (amount > 0) {
      if (room) send({type:'pressure', amount});
      else addPressure(side === 0 ? rival : you, amount);
    }
    snapshot();
    if (game.status !== 'playing' && !reported) {
      reported = true;
      if (!room || room.seat === 0) adjudicate(side, game.status);
      else send({type:'finish', status:game.status});
    }
    if (scene === 'game') render();
  }
  function newRematch() {
    if (!room || room.seat !== 0 || !readyLocal || !readyPeer) return;
    const id = seed();
    send({type:'restart', next:round + 1, seed:id});
    start(round + 1, id);
  }
  function receive(msg) {
    if (!room || !msg || msg.round !== round || !round || disconnectEnd) return;
    if (msg.type === 'restart' && scene === 'result' && room.seat === 1 && readyLocal && msg.next === round + 1 && Number.isSafeInteger(msg.seed)) {
      start(msg.next, msg.seed);
    } else if (msg.type === 'again' && scene === 'result') {
      readyPeer = true;
      render();
      newRematch();
    } else if (scene === 'game') {
      if (msg.type === 'pressure') addPressure(you, msg.amount);
      if (msg.type === 'pause') {peerPaused = msg.on === true; resetClocks();}
      if (msg.type === 'finish' && room.seat === 0 && ['won','lost'].includes(msg.status)) adjudicate(1, msg.status);
      if (msg.type === 'result' && room.seat === 1 && [0,1].includes(msg.winner) && ['cleared','full'].includes(msg.reason)) finish(msg.winner, msg.reason);
      if (scene === 'game') render();
    }
  }
  function depart() {
    ++generation;
    const old = room;
    room = null;
    old?.close();
    mode = '';
    scene = 'home';
    round = 0;
    you = rival = null;
    view.home();
  }
  async function connect(code = '') {
    if (code && !/^[A-Z0-9]{8}$/.test(code)) {view.message('Enter the eight-character room code.'); return;}
    depart();
    const gen = generation;
    mode = 'online';
    scene = 'lobby';
    linkStatus = 'waiting';
    render();
    function status(s) {
      if (gen !== generation || disconnectEnd && scene === 'result') return;
      linkStatus = s;
      if (['left','expired','closed'].includes(s)) {
        disconnectEnd = true;
        result = {title:s === 'expired' ? 'Room expired' : 'Rival left', detail:'Start a new room to play together again.'};
        readyLocal = readyPeer = false;
        scene = 'result';
      } else if (s === 'connected' && scene === 'lobby' && room) {
        start(1, room.seed);
        return;
      }
      resetClocks();
      render();
    }
    const handlers = {
      onPeer(connected) { if (connected) status('connected'); },
      onStatus:status,
      onMessage(m) { if (gen === generation) receive(m); },
      onSnapshot(m) {
        if (gen !== generation || scene !== 'game' || m?.round !== round) return;
        const other = readBoard(m.board);
        if (other) { rival = other; render(); }
      }
    };
    try {
      const opened = code ? await transport.joinRoom(code, handlers) : await transport.createRoom(handlers);
      if (gen !== generation) {opened.close(); return;}
      room = opened;
      if (linkStatus === 'connected' && scene === 'lobby') start(1, room.seed);
      else render();
    } catch (err) {
      if (gen !== generation) return;
      depart();
      view.message(err?.message || 'Couldn’t reach the room. Try again.');
    }
  }
  function pause(on) {
    if (scene !== 'game' || locallyPaused === on) return;
    locallyPaused = on;
    if (room) send({type:'pause', on});
    resetClocks();
    render();
  }
  return {
    solo() {depart(); mode = 'solo'; start(1, seed());},
    computer() {depart(); mode = 'computer'; start(1, seed());},
    create() {return connect();},
    join(value) {const code = String(value).trim().toUpperCase(); if (code) return connect(code); view.message('Enter your room code.');},
    input(action) {
      if (scene !== 'game' || blocked() || !actions.has(action) || !act(you, action)) return;
      if (action === 'drop' || action === 'down') lastGravity = now();
      afterMove(you, room?.seat ?? 0);
    },
    step() {
      if (scene !== 'game' || blocked() || reported) return;
      const t = now();
      if (t - lastGravity >= fallInterval()) {
        lastGravity = t;
        tick(you);
        afterMove(you, room?.seat ?? 0);
      }
      if (scene === 'game' && mode === 'computer' && t >= nextBot) {
        nextBot += botStepInterval;
        if (nextBot <= t) nextBot = t + botStepInterval;
        if (!botMoves.length) botMoves = planBotTurn(rival);
        act(rival, botMoves.shift());
        afterMove(rival, 1);
      }
    },
    pause() {pause(true);}, resume() {pause(false);},
    rematch() {
      if (scene !== 'result' || disconnectEnd || readyLocal) return;
      if (mode === 'solo') {
        if (you.status === 'won') start(round + 1, seed(), you.score);
        else start(1, seed());
        return;
      }
      if (!room) {start(round + 1, seed()); return;}
      readyLocal = true; send({type:'again'}); render(); newRematch();
    },
    leave:depart,
    shareInfo() {return room ? {code:room.code, url:invite(room.code)} : null;},
    back() {
      if (scene === 'home') return false;
      if (scene === 'game' && !locallyPaused) pause(true);
      else depart();
      return true;
    }
  };
}
