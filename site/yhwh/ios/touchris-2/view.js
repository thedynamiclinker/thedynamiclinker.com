import { W, H, fallingCells } from './engine.js';

const CELL = 20;
const COLORS = [
  { name: 'red bolt', ink: '#561421', shade: '#aa232f', face: '#f44a48', light: '#ffb397' },
  { name: 'mint cross', ink: '#073938', shade: '#137b67', face: '#35d79b', light: '#b9ffd2' },
  { name: 'amber ring', ink: '#63370c', shade: '#ad6410', face: '#ffbb38', light: '#fff29e' }
];

function rect(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function stamp(ctx, rows, palette, x = 0, y = 0, size = 1) {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const color = palette[row[dx]];
      if (color) rect(ctx, color, x + dx * size, y + dy * size, size, size);
    }
  });
}

// A pixel panorama of the harbor where the lanterns are made. Draw once at its native resolution.
function drawHarbor(canvas) {
  const ctx = canvas.getContext('2d');
  const box = (color, x, y, w, h) => rect(ctx, color, x, y, w, h);
  const bands = [[0,'#342737'],[23,'#56313f'],[46,'#794044'],[70,'#ab5447'],[88,'#d2704e'],[100,'#ed9861'],[114,'#f5bd77']];
  for (const [y,color] of bands) box(color,0,y,320,148-y);
  // Broken cloud bands and a low, faceted sun.
  stamp(ctx,['...oooo...','..oooooo..','.oooooooo.','oooooooooo','oooooooooo','oooooooooo','.oooooooo.','..oooooo..'],{o:'#ffd590'},257,27,2);
  for (const [x,y,w] of [[0,29,65],[31,26,23],[49,31,29],[193,40,56],[215,37,23],[267,64,42],[243,68,28],[4,80,33],[9,76,13]]) {
    box('#97504c',x,y,w,2);
  }
  for (const [x,y] of [[44,15],[106,12],[276,17],[151,24],[28,53],[206,9],[222,30],[92,34]]) box('#ebc898',x,y,1,1);
  // Stepped ridgelines and brick chimneys give the sunset its scale.
  function ridge(points, color) {
    for (let i=1;i<points.length;i++) {
      const [x0,y0]=points[i-1], [x1,y1]=points[i];
      for (let x=x0;x<x1;x+=2) {
        const y=Math.round((y0+(y1-y0)*(x-x0)/(x1-x0))/2)*2;
        box(color,x,y,2,148-y);
      }
    }
  }
  ridge([[0,102],[31,91],[49,98],[83,84],[108,97],[141,89],[165,99],[193,80],[214,90],[249,73],[268,86],[292,76],[320,92]],'#91504b');
  ridge([[0,108],[30,100],[57,106],[94,95],[129,111],[156,101],[181,108],[205,96],[233,104],[271,91],[293,95],[320,83]],'#603d45');
  for (const [x,y,w,h] of [[0,114,31,16],[31,111,17,19],[51,117,22,13],[83,108,22,22],[107,116,15,14],[180,109,23,21],[204,116,25,14],[243,111,26,19],[285,106,35,24]]) {
    box('#352f3b',x,y,w,h); box('#493541',x-2,y-2,w+4,2);
    for (let k=4;k<w-2;k+=7) box('#dd935d',x+k,y+4,2,3);
  }
  for (const [x,y,h] of [[14,103,12],[88,91,20],[96,96,16],[187,97,15],[257,99,15],[291,90,18]]) {
    box('#493541',x,y,4,h); box('#493541',x-1,y-1,6,2);
  }
  box('#352f3b',0,126,320,3); box('#59424a',0,129,320,19);
  for (let i=0;i<42;i++) box(i%3?'#986353':'#ed9f67',(i*47+7)%320,130+(i*17)%16,3+(i*11)%14,1);
  // Foreground lantern cables bow between the quay posts.
  for (let x=0;x<320;x++) {
    const y=Math.round(5+Math.sin(x*Math.PI/320)*16);
    box('#2b242d',x,y,1,2);
  }
  const lantern=['...ww...','..wwww..','.wwwwww.','drggggrd','drgyygrd','drgyygrd','drggggrd','.wwwwww.','...rr...','...rr...'];
  for (const [x,drop,scale] of [[12,7,2],[52,2,1],[105,3,1],[158,4,1],[210,3,1],[264,2,1],[294,7,2]]) {
    const y=Math.round(5+Math.sin((x+4*scale)*Math.PI/320)*16);
    box('#33272d',x+4*scale-1,y,2,drop);
    stamp(ctx,lantern,{w:'#49303a',r:'#d96146',d:'#77403e',g:'#f69c55',y:'#ffdc82'},x,y+drop,scale);
  }
}

// Each tile uses a different silhouette and mark, readable even on the smaller rival board.
const SPARKS = [
  [
    '..lllfff.', '.llfffffs', 'llfffkkfs', 'lfffkkffs', 'lffkkkffs',
    'lfffkkffs', 'lffkkffss', '.ffkffssk', '..sssssk.'
  ],
  [
    '...llf...', '...lff...', '..llfff..', 'lllfffffs', 'lffkkkffs',
    'lfffkffss', '..sfkfs..', '...fss...', '...ssk...'
  ],
  [
    '..lllll..', '.llffffs.', 'llffkfffs', 'lffkkkffs', 'lfkkfkkfs',
    'lffkkkffs', 'sfffkffss', '.sffffsk.', '..sssssk.'
  ]
];
const LANTERN = [
  '...www...', '..wt.tw..', '.wwwwwww.', '..sfffs..', '.sfffffs.',
  '.sfffffs.', '.ssfffss.', '..sssss..', 'wwwwwwwww'
];
const MARKS = [
  ['..xx.', '.xx..', '.xxx.', '..xx.', '.xx..'],
  ['..x..', '..x..', 'xxxxx', '..x..', '..x..'],
  ['.xxx.', 'x...x', 'x...x', 'x...x', '.xxx.']
];
const tileSprites = new Map();

function tile(ctx, x, y, color, goal = false) {
  if (!COLORS[color]) return;
  const key = color + (goal ? 3 : 0);
  let sprite = tileSprites.get(key);
  if (!sprite) {
    const colors = COLORS[color];
    const palette = { k: colors.ink, s: colors.shade, f: colors.face, l: colors.light,
      w: '#e1ded5', t: '#748184' };
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = CELL;
    const art = sprite.getContext('2d');
    stamp(art, goal ? LANTERN : SPARKS[color], palette, 1, 1, 2);
    if (goal) stamp(art, MARKS[color], { x: colors.ink }, 7, 9);
    tileSprites.set(key, sprite);
  }
  ctx.drawImage(sprite, x, y);
}

// The two halves separate once they lock. Preview the split on uneven stacks.
function landingPreview(game) {
  const pair = fallingCells(game, true);
  if (pair.length === 2 && pair[0].x !== pair[1].x) {
    for (const cell of pair) {
      while (cell.y + 1 < H && !game.board[cell.y + 1][cell.x]) cell.y++;
    }
  }
  return pair;
}

function drawPreview(ctx, cell) {
  const x = cell.x * CELL, y = cell.y * CELL;
  const { face } = COLORS[cell.color];
  for (const [dx, dy] of [[2, 2], [12, 2], [2, 16], [12, 16]]) {
    rect(ctx, face, x + dx, y + dy, 6, 2);
  }
  for (const [dx, dy] of [[2, 4], [16, 4], [2, 12], [16, 12]]) {
    rect(ctx, face, x + dx, y + dy, 2, 4);
  }
}

const ICONS = {
  left: ['....x....','...xx....','..xxx....','.xxxxxxx.','.xxxxxxx.','..xxx....','...xx....','....x....'],
  right:['....x....','....xx...','....xxx..','.xxxxxxx.','.xxxxxxx.','....xxx..','....xx...','....x....'],
  down: ['...xx....','...xx....','...xx....','.xxxxxx.','..xxxx..','...xx...'],
  drop: ['...xx....','...xx....','.xxxxxx.','..xxxx..','...xx...','........','.xxxxxx.','.xxxxxx.'],
  rotate: ['...xxx...', '..xxxxx..', '.xx...xx.', '.x.....x.', '.......x.', '.....xxxx', '......xx.', '.......x.'],
  pause:['..xx.xx..','..xx.xx..','..xx.xx..','..xx.xx..','..xx.xx..','..xx.xx..']
};

function icon(ctx, name) {
  const ink = '#473346', cream = '#ffe8bc', pink = '#eb9180', mint = '#9dd1c1', brass = '#f0ba83';
  const r = (c,x,y,w,h) => rect(ctx,c,x,y,w,h);
  if (ICONS[name]) {
    stamp(ctx, ICONS[name], { x:name === 'drop' ? brass : name === 'rotate' ? mint : cream }, 3, 5, 2);
  } else if (name === 'lantern') {
    tile(ctx, 2, 2, 2, true);
  } else if (name === 'duel') {
    stamp(ctx, [
      '...xxxx............','..x....x...........', '..x....x...........',
      '.xxxxxxxx..........', 'xxxxxxxxxx...xxx...', '.xbbbbbx....x...x..',
      '.xbccbbx....x...x..','..xbbbxx...xxxxxxx.', '..xbbbxx..xxxxxxxxx',
      '.xxxxxxxx..xmmmmmx.', '..xxxxxx...xmaammx.', '............xmmmx..',
      '............xmmmx..','...........xxxxxxx.', '............xxxxx..'
    ], {x:ink,b:'#c67264',c:'#fff0bd',m:'#619c91',a:'#dcf6d9'},2,4);
  } else if (name === 'ticket') {
    stamp(ctx, ['..mmmmmmmmmmmmm..','..mnnnnnnnnnnnm..','.mmnnkkknnknnnmm.',
      '.mnnknnnknknnnnm.','..mnknnnknknnnm..','...mnnknnnknnm...',
      '..mnknnnknknnnm..','.mnnnkkknnknnnnm.','.mmnnnnnnnnnnnmm.','..mmmmmmmmmmmmm..'],
      {m:'#b0dfc8',n:'#74ae9e',k:'#3e6b6e'},3,7);
  } else if (name === 'fox') {
    stamp(ctx, ['.rr.........rr.','.ror.......ror.','.roorrrrrrroor.','.rrrorooroorrr.',
      '..rooooooooor..','.rooooooooooor.','roowwwoowwwwoor','rwwkwwwwwwwkwwr',
      '.rwwwwwwwwwwwr.','..rwwwwkkwwwr..','....rwwkkwwr...','.....rwwwrr....'],
      {r:'#a2605e',o:'#e69469',w:cream,k:ink},4,6);
  } else if (name === 'book') {
    stamp(ctx, ['xxxxxxxx.xxxxxxxx','xmmmmmxxxxmmmmmmx','xmmmmmmxxmmmmmmmx',
      'xmmxxxmxxmxxxmmmx','xmmmmmmxxmmmmmmmx','xmmxxxmxxmxxxxmmx',
      'xmmmmmmxxmmmmmmmx','xxxxxxxxxxxxxxxxx','.......xx........'],
      {x:'#d4b498',m:'#806978'},3,8);
  } else if (name === 'match') {
    r(pink,3,3,8,8); r(pink,13,3,8,8); r(pink,3,13,8,8); r(pink,13,13,8,8);
    for (const [x,y] of [[5,5],[15,5],[5,15],[15,15]]) r(cream,x,y,3,2);
  } else if (name === 'spark') {
    stamp(ctx,['.....x.','....xx.','...xx..','..xxxx.','.xxxxx.','...xx..','..xx...','.x.....'],
      {x:brass},5,4,2);
  }
}

function decorate(node = document) {
  for (const holder of node.querySelectorAll('.glyph[data-icon]')) {
    if (holder.dataset.drawn === holder.dataset.icon) continue;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    icon(canvas.getContext('2d'), holder.dataset.icon);
    holder.replaceChildren(canvas);
    holder.dataset.drawn = holder.dataset.icon;
  }
}

function makeBoard(canvas, ghost) {
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const label = canvas.getAttribute('aria-label');
  const backdrop = document.createElement('canvas');
  backdrop.width = W * CELL; backdrop.height = H * CELL;
  const base = backdrop.getContext('2d');
  rect(base, '#090b13', 0, 0, backdrop.width, backdrop.height);
  for (let x = 0; x < W; x++) {
    if (x % 2) rect(base, '#0c0e16', x * CELL, 0, CELL, backdrop.height);
    for (let y = 1; y < H; y++) rect(base, '#25242c', x * CELL, y * CELL, 1, 1);
  }
  for (let y = 1; y < H; y++) {
    rect(base, '#584443', 0, y * CELL, 2, 1);
    rect(base, '#584443', backdrop.width - 2, y * CELL, 2, 1);
  }
  let model, oldTiles, score, frame, sparks = [];
  function paint(time) {
    frame = 0;
    if (!model) return;
    ctx.drawImage(backdrop, 0, 0);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const item = model.board[y][x];
      if (item) tile(ctx, x * CELL, y * CELL, item.color, item.goal);
    }
    const active = fallingCells(model);
    if (ghost) {
      for (const cell of landingPreview(model)) {
        if (!active.some(part => part.x === cell.x && part.y === cell.y)) drawPreview(ctx, cell);
      }
    }
    for (const cell of active) tile(ctx, cell.x * CELL, cell.y * CELL, cell.color);
    sparks = sparks.filter(s => time < s.start + 270);
    for (const s of sparks) {
      const t = Math.max(0,(time-s.start)/270);
      ctx.globalAlpha = 1-t;
      for (const [dx,dy] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
        const step = Math.round(3 + 7*t);
        rect(ctx,s.light,s.x*CELL+9+dx*step,s.y*CELL+9+dy*step,2,2);
      }
      ctx.globalAlpha = 1;
    }
    if (sparks.length) frame = requestAnimationFrame(paint);
  }
  return {
    update(game) {
      if (!game) return;
      const description = `${label}, ${game.pieces} ${game.pieces === 1 ? 'pair' : 'pairs'} placed, ${game.goals} ${game.goals === 1 ? 'lantern' : 'lanterns'} left`;
      if (canvas.getAttribute('aria-label') !== description) canvas.setAttribute('aria-label', description);
      const time = performance.now();
      if (!reduced.matches && oldTiles && game.score > score) {
        for (let y=0;y<H;y++) for (let x=0;x<W;x++) {
          const was = oldTiles[y][x], now = game.board[y][x];
          if (was && (!now || was.color !== now.color || was.goal !== now.goal)) {
            sparks.push({ x, y, start:time, light:COLORS[was.color].light });
          }
        }
      }
      model = game; score = game.score;
      oldTiles = game.board.map(row=>row.slice());
      cancelAnimationFrame(frame);
      paint(time);
    },
    setGuide(on) { ghost = on; if (model) this.update(model); },
    reset() { cancelAnimationFrame(frame); model = oldTiles = null; sparks = []; score = 0; canvas.setAttribute('aria-label', label); }
  };
}

export function createView(handlers) {
  const get = id => document.getElementById(id);
  const screen = {home:get('home'),match:get('match'),room:get('room')};
  const panel = get('panel'), panelTitle = get('panel-title'), content = get('panel-content');
  const myBoard = makeBoard(get('my-board'),true), otherBoard = makeBoard(get('their-board'),false);
  const next = get('next-pair').getContext('2d');
  let scene = 'home', overlay = '', overlayKey = '', closeAction, toastTimer;
  const held = new Map();
  let showGuide = true;
  drawHarbor(get('lantern-harbor'));
  decorate();

  function releasePointer(id) {
    const press = held.get(id);
    if (!press) return;
    clearTimeout(press.timer);
    held.delete(id);
    press.button?.classList.remove('held');
  }
  function release() {
    for (const id of held.keys()) releasePointer(id);
  }
  function change(which) {
    release();
    scene = which; document.body.dataset.screen = which;
    for (const [id,element] of Object.entries(screen)) element.hidden = id !== which;
    window.scrollTo(0,0);
  }
  function dismiss() {
    overlay = ''; overlayKey = ''; closeAction = null;
    if (panel.open) panel.close();
  }
  function dismissOverlay() {
    if (!panel.open) return false;
    closeAction?.();
    return true;
  }
  function dialog(kind, key, title, symbol, canDismiss, fill) {
    if (overlay === kind && key === overlayKey && panel.open) return;
    release();
    overlay = kind; overlayKey = key; closeAction = canDismiss;
    panelTitle.textContent = title;
    get('panel-icon').dataset.icon = symbol;
    get('close-panel').hidden = !canDismiss;
    content.replaceChildren();
    fill();
    decorate(panel);
    if (!panel.open) panel.showModal();
  }
  function action(label, primary, onClick) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = label;
    button.className = 'action ' + (primary ? 'primary' : 'secondary');
    if (onClick) button.addEventListener('click',onClick);
    return button;
  }
  function textLine(text) {
    const p = document.createElement('p'); p.textContent = text; content.append(p);
  }
  function actions(...buttons) {
    const row = document.createElement('div'); row.className='panel-actions';
    row.append(...buttons); content.append(row);
  }
  const validRoomCode = /^[A-HJ-NP-Z2-9]{8}$/;
  function humanMenu() {
    dialog('human','','Versus human','duel',dismiss,() => {
      const create = action('Play with a friend',true);
      const join = action('Join a room',false);
      create.dataset.do = 'create';
      join.dataset.do = 'joinForm';
      actions(create,join);
    });
  }
  function joinForm(code = '') {
    dialog('join',code,'Join a room','ticket',code ? dismiss : humanMenu,() => {
      textLine(code ? 'Your invitation is ready. Join when you want to play.' : 'Enter the eight-character code from your friend.');
      const form = document.createElement('form');
      const input = document.createElement('input');
      input.id='join-code'; input.name='room'; input.type='text'; input.required=true;
      input.autocomplete='off'; input.autocapitalize='characters'; input.spellcheck=false;
      input.setAttribute('aria-label','Room code'); input.placeholder='Room code'; input.value=code;
      const join = action('Join room',true,()=>{}); join.type='submit'; join.classList.add('wide');
      form.append(input,join); content.append(form);
      const mobile = /Android|iPhone|iPod|iPad/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const native = /(?:LanternDuelNative|TouchRis2Native)\//i.test(navigator.userAgent);
      if (validRoomCode.test(code) && mobile && !native && ['http:', 'https:'].includes(location.protocol)) {
        const open = document.createElement('a');
        open.className = 'open-native'; open.textContent = 'Open in TouchRis 2';
        open.href = 'touchris2://room/' + code;
        content.append(open);
      }
      input.addEventListener('input',()=>input.setCustomValidity(''));
      form.addEventListener('submit',event => {
        event.preventDefault();
        let value=input.value.trim().toUpperCase();
        try {value = new URL(input.value).searchParams.get('room')?.toUpperCase() || value;} catch {}
        if (!validRoomCode.test(value)) {
          input.setCustomValidity('Enter an eight-character room code.'); input.reportValidity(); return;
        }
        dismiss(); handlers.join(value);
      });
      if (code) join.autofocus = true; else input.autofocus = true;
    });
  }
  function rules() {
    dialog('rules','', 'How to play','book',dismiss,()=>{
      content.innerHTML = '<ul class="rules-list"><li><i class="glyph" data-icon="match" aria-hidden="true"></i><span><strong>Connect four sparks</strong>Turn and drop each pair. Four or more of one color touching along their edges clear together. After landing, the two halves can fall apart.</span></li><li><i class="glyph" data-icon="lantern" aria-hidden="true"></i><span><strong>Clear the lanterns</strong>Lanterns stay anchored until you include them in matching groups. In single player, clear the board’s lanterns to reach the next round. Your score carries over.</span></li><li><i class="glyph" data-icon="spark" aria-hidden="true"></i><span><strong>Win a duel</strong>Against a friend or the computer, clear your six lanterns first or outlast your rival. Big groups and chains send extra sparks to their board.</span></li></ul><p class="keyboard-note"><strong>D-pad</strong> · Left/right move, down lowers, up drops instantly. <strong>A / B</strong> · Turn clockwise / counterclockwise. <strong>Start</strong> pauses. <strong>Select</strong> toggles the landing guide.</p><p class="keyboard-note">Keyboard · Arrows move or turn, Z/X turn, Space drops, Enter pauses.</p>';
      const done=action('Got it',true,dismiss); done.classList.add('wide'); content.append(done);
    });
  }
  get('close-panel').addEventListener('click',dismissOverlay);
  panel.addEventListener('cancel',e=>{e.preventDefault();dismissOverlay();});
  panel.addEventListener('click', e => {
    // A modal receives backdrop taps. Keep Start reachable with the same thumb while paused.
    if (e.target !== panel || overlay !== 'pause' || !closeAction) return;
    const start = document.querySelector('.system-keys [data-do="pause"]').getBoundingClientRect();
    if (e.clientX >= start.left && e.clientX <= start.right && e.clientY >= start.top && e.clientY <= start.bottom) dismissOverlay();
  });
  document.addEventListener('click',event=>{
    const el=event.target.closest('button[data-do]'); if (!el || el.disabled) return;
    const what=el.dataset.do;
    if (what==='guide') {
      showGuide = !showGuide;
      myBoard.setGuide(showGuide);
      el.setAttribute('aria-pressed',String(showGuide));
      return;
    }
    if (what==='human') humanMenu(); else if (what==='joinForm') joinForm(); else if (what==='rules') rules(); else handlers[what]?.();
  });
  function move(value) {
    if (scene==='match' && !panel.open) handlers.input(value);
  }
  const pad = document.querySelector('.dpad');
  const directions = new Map([...pad.querySelectorAll('button')].map(button => [button.dataset.input, button]));
  function pressButton(id, button) {
    releasePointer(id);
    const press = {button, timer:0};
    held.set(id,press);
    if (!button) return;
    const value = button.dataset.input;
    button.classList.add('held');
    move(value);
    if (!['left','right','down'].includes(value) || !held.has(id)) return;
    function repeat() {
      if (held.get(id) !== press) return;
      move(value);
      if (held.get(id) === press) press.timer = setTimeout(repeat, value === 'down' ? 75 : 90);
    }
    press.timer = setTimeout(repeat, 220);
  }
  function directionAt(e) {
    const bounds = pad.getBoundingClientRect();
    const x = (e.clientX - bounds.left) / bounds.width - .5;
    const y = (e.clientY - bounds.top) / bounds.height - .5;
    if (Math.max(Math.abs(x),Math.abs(y)) > .58 || Math.hypot(x,y) < .12) return null;
    const direction = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'drop' : 'down');
    return directions.get(direction);
  }
  for (const button of document.querySelectorAll('[data-input]')) {
    button.addEventListener('pointerdown', e => {
      if (e.button !== 0 || scene !== 'match' || panel.open) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      pressButton(e.pointerId, button);
    });
    button.addEventListener('pointermove', e => {
      if (!pad.contains(button) || !held.has(e.pointerId)) return;
      const nextButton = directionAt(e);
      if (nextButton !== held.get(e.pointerId).button) pressButton(e.pointerId,nextButton);
    });
    for (const event of ['lostpointercapture','pointerup','pointercancel']) {
      button.addEventListener(event, e => releasePointer(e.pointerId));
    }
    button.addEventListener('click', e => {
      // Keyboard and assistive clicks have no preceding pointer press.
      if (e.detail === 0) move(button.dataset.input);
    });
    button.addEventListener('contextmenu',e => e.preventDefault());
  }
  window.addEventListener('blur',release);
  document.addEventListener('keydown',e=>{
    if (scene!=='match' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (panel.open) return;
    if (e.code==='Escape' || (e.code==='Enter' && !e.target.closest('button'))) {
      e.preventDefault(); if (!e.repeat) handlers.pause(); return;
    }
    if (e.code === 'Space' && e.target.closest('button')) return;
    const value={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'rotate',ArrowDown:'down',
      KeyZ:'rotateBack',KeyX:'rotate',Space:'drop'}[e.code];
    if (!value) return;
    e.preventDefault();
    if (e.repeat && ['drop','rotate','rotateBack'].includes(value)) return;
    move(value);
  });
  return {
    home() {dismiss(); change('home'); myBoard.reset(); otherBoard.reset();},
    setLinkCode:joinForm, dismissOverlay, rules,
    lobby({code,link,status,canShare}) {
      dismiss();
      if(scene!=='room') change('room');
      get('room-status').textContent=status;
      get('invite-details').hidden=!code; get('room-code').textContent=code;
      get('room-link').value=link;
      get('share-room').disabled=get('copy-room').disabled=!canShare;
    },
    game({you,rival,rivalName,status,mode,round=1,speed=1,best=0}) {
      screen.match.dataset.mode = mode;
      get('match-mode').textContent = { solo:'1 PLAYER', online:'1P VS 2P', computer:'1P VS COM' }[mode];
      if(panel.open) dismiss();
      if(scene!=='match') change('match');
      myBoard.update(you);
      if (rival) otherBoard.update(rival);
      get('rival-name').textContent=rivalName;
      get('my-goals').textContent=you.goals; get('their-goals').textContent=rival?.goals ?? '—';
      get('round').textContent = round;
      get('speed').textContent = speed;
      get('best').textContent = best.toLocaleString();
      get('score').textContent = you.score.toLocaleString();
      get('game-status').textContent=status || (you.pending ? 'Incoming sparks: ' + you.pending : you.chain>1 ? 'Chain ×' + you.chain : '');
      next.clearRect(0,0,40,20); you.next.forEach((color,i)=>tile(next,i*20,0,color));
      next.canvas.setAttribute('aria-label','Next pair: '+you.next.map(c=>COLORS[c].name).join(' and '));
    },
    pause({title,detail,canResume=true}) {
      dialog('pause',JSON.stringify([title,detail,canResume]),title,'pause',canResume ? ()=>handlers.resume() : null,()=>{
        textLine(detail);
        const leave=action('Main menu',false,handlers.leave);
        if(canResume) actions(action('Resume',true,handlers.resume),leave); else actions(leave);
      });
    },
    result({title,detail,rematchLabel='Play again',canRematch=true}) {
      dialog('result',JSON.stringify([title,detail,rematchLabel,canRematch]),title,'lantern',null,()=>{
        textLine(detail);
        const again=action(rematchLabel,true,handlers.rematch); again.disabled=!canRematch;
        actions(again,action('Main menu',false,handlers.leave));
      });
    },
    message(text) {
      const toast=get('toast'); clearTimeout(toastTimer);
      toast.textContent=text; toast.hidden=false; toastTimer=setTimeout(()=>{toast.hidden=true;},4400);
    }
  };
}
