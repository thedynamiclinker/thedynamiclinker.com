// Lanterns stay in place. Loose sparks fall independently, even when they landed as a pair.
export const W = 7;
export const H = 13;
const RIGHT_DOWN_LEFT_UP = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const INT32_RANGE = 4294967296;

function seedNumber(seed) {
  let value = 2166136261;
  for (const char of String(seed ?? 1)) {
    value = Math.imul(value ^ char.codePointAt(0), 16777619);
  }
  return value >>> 0;
}

function draw(game, stream, choices) {
  game[stream] = (Math.imul(1664525, game[stream]) + 1013904223) >>> 0;
  return Math.floor(game[stream] / INT32_RANGE * choices);
}

function shuffle(game, values) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = draw(game, 'layoutRng', i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

function nextPair(game) {
  return [draw(game, 'pieceRng', 3), draw(game, 'pieceRng', 3)];
}

function emptyGame(seed, goals, score = 0) {
  return {
    board: Array.from({ length: H }, () => Array(W).fill(null)),
    active: null,
    next: null,
    pieceRng: seedNumber('pairs/' + seed),
    layoutRng: seedNumber('lanterns/' + seed),
    pressureRng: seedNumber('pressure/' + seed),
    status: 'playing',
    goals,
    score,
    pieces: 0,
    chain: 0,
    pending: 0,
    outgoing: 0
  };
}

export function createGame(seed = 1) {
  const game = emptyGame(seed, 6);
  const columns = shuffle(game, Array.from({ length: W }, (_, x) => x));
  const colors = shuffle(game, [0, 0, 1, 1, 2, 2]);
  for (let i = 0; i < colors.length; i++) {
    const x = columns[i];
    const y = H - 1 - draw(game, 'layoutRng', 3);
    game.board[y][x] = { color: colors[i], goal: true };
    // A little kindling makes the opening move meaningful.
    if (i % 2 === 0) {
      game.board[y - 1][x] = { color: colors[i], goal: false };
      if (components(game.board).some(group => group.length >= 4)) {
        game.board[y - 1][x] = null;
      }
    }
  }
  // Only start with groups smaller than four, including after the final lantern was placed.
  for (const group of components(game.board).filter(group => group.length >= 4)) {
    for (const [x, y] of group) {
      if (!game.board[y][x].goal) game.board[y][x] = null;
    }
  }
  game.next = nextPair(game);
  spawn(game);
  return game;
}

// The harbor fills from the lower decks upward. Leave at least four rows of maneuvering room.
export function createSoloGame(seed, round = 1, score = 0) {
  const height = Math.min(H - 4, 2 + Math.ceil(round / 2));
  const goals = Math.min(32, 4 + round - 1);
  const game = emptyGame('solo/' + seed + '/' + round, goals, score);
  game.round = round;
  const slots = shuffle(game, Array.from({length: height * W}, (_, n) => n))
    .slice(0, goals).sort((a, b) => a - b);
  for (const slot of slots) {
    const y = H - height + Math.floor(slot / W);
    const x = slot % W;
    // In row order, only the cell above and the one to the left have been dealt.
    // At least one of the three colors can always be placed without an opening match.
    for (const color of shuffle(game, [0, 1, 2])) {
      game.board[y][x] = { color, goal: true };
      if (!components(game.board).some(group => group.length >= 4)) break;
    }
  }
  game.next = nextPair(game);
  spawn(game);
  return game;
}

export function soloFallInterval(round, pieces = 0) {
  return Math.max(300, 960 - (round - 1) * 38 - Math.min(pieces * 3, 90));
}

function cells(piece) {
  const [dx, dy] = RIGHT_DOWN_LEFT_UP[piece.rotation];
  return [
    { x: piece.x, y: piece.y, color: piece.colors[0] },
    { x: piece.x + dx, y: piece.y + dy, color: piece.colors[1] }
  ];
}

function fits(board, piece) {
  return cells(piece).every(({ x, y }) =>
    x >= 0 && x < W && y >= 0 && y < H && !board[y][x]);
}

function spawn(game) {
  const piece = { x: Math.floor(W / 2), y: 0, rotation: 0, colors: game.next };
  game.next = nextPair(game);
  if (fits(game.board, piece)) {
    game.active = piece;
  } else {
    game.status = 'lost';
    game.active = null;
  }
}

function landing(board, piece) {
  let y = piece.y;
  while (fits(board, { ...piece, y: y + 1 })) y++;
  return { ...piece, y };
}

export function fallingCells(game, ghost = false) {
  if (!game.active || game.status !== 'playing') return [];
  return cells(ghost ? landing(game.board, game.active) : game.active);
}

function shifted(board, piece, action) {
  switch (action) {
    case 'left':
    case 'right': {
      const position = { ...piece, x: piece.x + (action === 'left' ? -1 : 1) };
      return fits(board, position) ? position : null;
    }
    case 'rotate':
    case 'rotateBack': {
      const rotation = (piece.rotation + (action === 'rotate' ? 1 : 3)) % 4;
      // Kick away from a side wall, the floor or the ceiling.
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, -1], [0, 1]]) {
        const position = { ...piece, rotation, x: piece.x + dx, y: piece.y + dy };
        if (fits(board, position)) return position;
      }
      return null;
    }
    default: return null;
  }
}

function settle(board) {
  for (let x = 0; x < W; x++) {
    let floor = H - 1;
    for (let y = H - 1; y >= 0; y--) {
      const cell = board[y][x];
      if (!cell) continue;
      if (cell.goal) {
        floor = y - 1;
      } else {
        if (y !== floor) {
          board[floor][x] = cell;
          board[y][x] = null;
        }
        floor--;
      }
    }
  }
}

function components(board) {
  const visited = new Uint8Array(W * H);
  const groups = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!board[y][x] || visited[y * W + x]) continue;
      const color = board[y][x].color;
      const group = [[x, y]];
      visited[y * W + x] = 1;
      for (let i = 0; i < group.length; i++) {
        const [a, b] = group[i];
        for (const [dx, dy] of RIGHT_DOWN_LEFT_UP) {
          const cx = a + dx, cy = b + dy;
          if (board[cy]?.[cx]?.color !== color || visited[cy * W + cx]) continue;
          visited[cy * W + cx] = 1;
          group.push([cx, cy]);
        }
      }
      groups.push(group);
    }
  }
  return groups;
}

function resolve(game, sendPressure) {
  let chain = 0;
  while (true) {
    settle(game.board);
    const matches = components(game.board).filter(group => group.length >= 4);
    if (matches.length === 0) break;
    chain++;
    let cleared = 0, goals = 0;
    for (const group of matches) {
      for (const [x, y] of group) {
        if (game.board[y][x].goal) goals++;
        game.board[y][x] = null;
      }
      cleared += group.length;
    }
    game.goals -= goals;
    game.score += (cleared * 10 + goals * 50) * chain;
    if (sendPressure) {
      game.outgoing += Math.max(0, cleared - 4) + (chain - 1) * 2;
    }
  }
  game.chain = Math.max(game.chain, chain);
  if (game.goals === 0) game.status = 'won';
}

export function addPressure(game, count) {
  if (game.status !== 'playing' || !Number.isSafeInteger(count) || count <= 0) return;
  game.pending = Math.min(game.pending + count, W * 4);
}

export function takeAttack(game) {
  const amount = game.outgoing;
  game.outgoing = 0;
  return amount;
}

function deliverPressure(game) {
  const count = Math.min(3, game.pending);
  if (count === 0) return;
  game.pending -= count;
  for (let n = 0; n < count; n++) {
    const open = Array.from({ length: W }, (_, x) => x).filter(x => !game.board[0][x]);
    if (!open.length) {
      game.status = 'lost';
      return;
    }
    const x = open[draw(game, 'pressureRng', open.length)];
    let y = 0;
    while (y + 1 < H && !game.board[y + 1][x]) y++;
    game.board[y][x] = { color: draw(game, 'pressureRng', 3), goal: false };
  }
  resolve(game, false);
}

function lock(game) {
  for (const { x, y, color } of cells(game.active)) game.board[y][x] = { color, goal: false };
  game.active = null;
  game.pieces++;
  game.chain = 0;
  resolve(game, !game.round);
  if (game.status === 'playing') deliverPressure(game);
  if (game.status === 'playing') spawn(game);
}

export function act(game, action) {
  if (game.status !== 'playing' || !game.active) return false;
  if (action === 'drop') {
    game.active = landing(game.board, game.active);
    lock(game);
    return true;
  }
  if (action === 'down') {
    const below = { ...game.active, y: game.active.y + 1 };
    if (fits(game.board, below)) game.active = below;
    else lock(game);
    return true;
  }
  const position = shifted(game.board, game.active, action);
  if (!position) return false;
  game.active = position;
  return true;
}

export function tick(game) {
  return act(game, 'down');
}

function evaluate(game, oldScore, oldGoals) {
  if (game.status === 'won') return Infinity;
  if (game.status === 'lost') return -Infinity;
  let heightCost = 0;
  for (let x = 0; x < W; x++) {
    const top = game.board.findIndex(row => row[x]);
    if (top >= 0) heightCost += (H - top) ** 2;
  }
  let promise = 0;
  for (const group of components(game.board)) {
    const anchored = group.some(([x,y]) => game.board[y][x].goal);
    promise += (group.length - 1) ** 2 * (anchored ? 7 : 2);
  }
  return (oldGoals - game.goals) * 120 + (game.score - oldScore) * 0.45 + promise - heightCost * 0.8;
}

// Keep the route to each reachable placement so Practice can show every move.
export function planBotTurn(game) {
  if (game.status !== 'playing') return [];
  const reachable = [{ piece: game.active, parent: -1, action: null }];
  const key = p => (p.y * W + p.x) * 4 + p.rotation;
  const visited = new Set([key(game.active)]);
  const tested = new Set();
  let best = 0, bestScore = -Infinity;
  let runnerUp = 0, runnerUpScore = -Infinity;
  for (let i = 0; i < reachable.length; i++) {
    const position = reachable[i].piece;
    const landed = landing(game.board, position);
    if (!tested.has(key(landed))) {
      tested.add(key(landed));
      // Cells are immutable. Copying the rows isolates every simulated placement.
      const trial = { ...game, active: landed, board: game.board.map(row => row.slice()) };
      lock(trial);
      const score = evaluate(trial, game.score, game.goals);
      if (score > bestScore) {
        runnerUp = best;
        runnerUpScore = bestScore;
        best = i;
        bestScore = score;
        if (score === Infinity) break;
      } else if (score < bestScore && score > runnerUpScore) {
        runnerUp = i;
        runnerUpScore = score;
      }
    }
    for (const action of ['left', 'right', 'rotate']) {
      const moved = shifted(game.board, position, action);
      if (!moved || visited.has(key(moved))) continue;
      visited.add(key(moved));
      reachable.push({ piece: moved, parent: i, action });
    }
  }
  // Fox sometimes settles for the next-best safe landing. Always take an immediate win.
  const relaxedTurn = game.pieces % 6 === 5 && Number.isFinite(runnerUpScore) && bestScore !== Infinity;
  const target = relaxedTurn ? runnerUp : best;
  const moves = [];
  for (let node = reachable[target]; node.parent >= 0; node = reachable[node.parent]) {
    moves.push(node.action);
  }
  moves.reverse();
  const piece = reachable[target].piece;
  const distance = landing(game.board, piece).y - piece.y;
  // One last down at the landing row locks this pair and spawns the next.
  for (let i = 0; i <= distance; i++) moves.push('down');
  return moves;
}

export function botTurn(game) {
  const moves = planBotTurn(game);
  for (const action of moves) act(game, action);
  return moves.length > 0;
}
