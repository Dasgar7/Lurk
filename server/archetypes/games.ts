import type { ProjectSpec } from '../projects';
import { appCss, esc, htmlDoc, jsPrelude, topbar, type TemplateParts } from './shared';

function snakeGame(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell game-shell">
  ${topbar(spec, 'Arcade')}
  <section class="page-head game-head">
    <div><span class="pill">Arcade</span><h1>${esc(spec.name)}</h1><p>${esc(spec.tagline)}</p></div>
    <div class="score-row"><div class="score-box"><span>Score</span><b id="snakeScore" data-testid="game-score">0</b></div><div class="score-box"><span>Best</span><b id="snakeBest">0</b></div></div>
  </section>
  <section class="card game-card">
    <div class="canvas-wrap snake-wrap">
      <canvas id="snakeCanvas" data-testid="game-canvas" width="420" height="420" aria-label="Snake game board"></canvas>
      <div class="game-overlay" id="snakeOverlay">
        <div class="overlay-emoji" aria-hidden="true">🐍</div>
        <h2 id="snakeOverlayTitle">Ready to play?</h2>
        <p class="muted" id="snakeOverlayText">Use arrow keys, WASD, swipe, or the buttons below.</p>
        <button class="btn btn-primary" id="snakeStart" data-testid="game-start" type="button">Start game</button>
      </div>
    </div>
    <div class="dpad" aria-label="Direction controls">
      <button type="button" class="dpad-btn up" data-dir="up" aria-label="Move up">▲</button>
      <button type="button" class="dpad-btn left" data-dir="left" aria-label="Move left">◀</button>
      <button type="button" class="dpad-btn pause" id="snakePause" type="button" aria-label="Pause or resume">❚❚</button>
      <button type="button" class="dpad-btn right" data-dir="right" aria-label="Move right">▶</button>
      <button type="button" class="dpad-btn down" data-dir="down" aria-label="Move down">▼</button>
    </div>
  </section>
  <p class="muted game-tip">Tip: on a phone, swipe on the board to change direction.</p>
</div>`,
    ''
  );
  const css = appCss(spec, `
.game-shell { max-width: 820px; }
.game-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.score-row { display: flex; gap: 10px; }
.score-box { min-width: 88px; padding: 10px 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); text-align: center; }
.score-box span { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
.score-box b { font-size: 24px; letter-spacing: -0.03em; }
.game-card { padding: 14px; display: flex; flex-direction: column; align-items: center; gap: 14px; }
.canvas-wrap { position: relative; width: 100%; max-width: 460px; aspect-ratio: 1; border-radius: 18px; overflow: hidden; background: var(--surface-2); touch-action: none; }
.canvas-wrap canvas { width: 100%; height: 100%; display: block; }
.game-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 20px; text-align: center; background: color-mix(in srgb, var(--surface) 88%, transparent); backdrop-filter: blur(7px); transition: opacity .2s ease; }
.game-overlay.hidden { opacity: 0; pointer-events: none; }
.game-overlay h2 { margin: 0; font-size: 26px; letter-spacing: -0.035em; }
.game-overlay p { margin: 0 0 8px; max-width: 34ch; }
.overlay-emoji { font-size: 48px; }
.dpad { display: grid; grid-template-columns: repeat(3, 56px); grid-template-rows: repeat(3, 48px); gap: 6px; }
.dpad-btn { border-radius: 13px; border: 1px solid var(--border); background: var(--surface); font-size: 15px; font-weight: 800; }
.dpad-btn:hover { background: var(--surface-2); }
.dpad-btn:active { transform: scale(0.95); }
.dpad-btn.up { grid-column: 2; grid-row: 1; }
.dpad-btn.left { grid-column: 1; grid-row: 2; }
.dpad-btn.pause { grid-column: 2; grid-row: 2; background: color-mix(in srgb, var(--primary) 12%, var(--surface)); color: var(--primary); font-size: 12px; }
.dpad-btn.right { grid-column: 3; grid-row: 2; }
.dpad-btn.down { grid-column: 2; grid-row: 3; }
.game-tip { font-size: 12px; text-align: center; margin-top: 14px; }
`);
  const js = `${jsPrelude(spec)}
  var canvas = $('#snakeCanvas');
  var ctx = canvas.getContext('2d');
  var CELL = 21;
  var COLS = 20;
  var ROWS = 20;
  var offset = (420 - COLS * CELL) / 2;
  var snake, dir, nextDir, food, score, best, timer, alive, started, paused;
  best = readStore('best', 0);
  $('#snakeBest').textContent = best;
  function reset() {
    snake = [{ x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }];
    dir = { x: 1, y: 0 };
    nextDir = { x: 1, y: 0 };
    score = 0;
    alive = true;
    paused = false;
    placeFood();
    updateScore();
    draw();
  }
  function updateScore() { $('#snakeScore').textContent = score; $('#snakeBest').textContent = best; }
  function placeFood() {
    do {
      food = { x: Math.floor(Math.random() * COLS), y: Math.floor(Math.random() * ROWS) };
    } while (snake.some(function (s) { return s.x === food.x && s.y === food.y; }));
  }
  function rounded(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function draw() {
    var styles = getComputedStyle(document.documentElement);
    var bg = styles.getPropertyValue('--surface-2').trim() || '#eef1f7';
    var surface = styles.getPropertyValue('--surface').trim() || '#fff';
    var primary = styles.getPropertyValue('--primary').trim() || '#7c3aed';
    var accent = styles.getPropertyValue('--accent').trim() || '#ec4899';
    var text = styles.getPropertyValue('--text').trim() || '#101322';
    ctx.clearRect(0, 0, 420, 420);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 420, 420);
    for (var gy = 0; gy < ROWS; gy++) {
      for (var gx = 0; gx < COLS; gx++) {
        if ((gx + gy) % 2 === 0) {
          ctx.fillStyle = surface;
          ctx.globalAlpha = 0.35;
          ctx.fillRect(offset + gx * CELL, offset + gy * CELL, CELL, CELL);
        }
      }
    }
    ctx.globalAlpha = 1;
    var fx = offset + food.x * CELL + CELL / 2;
    var fy = offset + food.y * CELL + CELL / 2;
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(fx, fy, CELL * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    ctx.beginPath(); ctx.arc(fx - 2, fy - 2, 1.8, 0, Math.PI * 2); ctx.fill();
    snake.forEach(function (seg, i) {
      ctx.fillStyle = i === 0 ? primary : (i % 2 === 0 ? primary : accent);
      ctx.globalAlpha = i === 0 ? 1 : Math.max(0.5, 1 - i / (snake.length + 5));
      rounded(offset + seg.x * CELL + 1.5, offset + seg.y * CELL + 1.5, CELL - 3, CELL - 3, 6);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    if (snake.length && snake[0]) {
      var head = snake[0];
      ctx.fillStyle = '#fff';
      var ex = offset + head.x * CELL + CELL / 2;
      var ey = offset + head.y * CELL + CELL / 2;
      var ox = dir.x !== 0 ? 2 : -3;
      var oy = dir.y !== 0 ? 2 : -3;
      ctx.beginPath(); ctx.arc(ex - Math.abs(ox), ey - Math.abs(oy) * 0 + (dir.x !== 0 ? -3 : -3), 1.7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(ex + Math.abs(ox), ey + (dir.x !== 0 ? -3 : 3), 1.7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = text;
    }
  }
  function step() {
    if (!alive || paused || !started) return;
    dir = nextDir;
    var head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
    if (head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= ROWS || snake.some(function (s) { return s.x === head.x && s.y === head.y; })) {
      gameOver(false);
      return;
    }
    snake.unshift(head);
    if (head.x === food.x && head.y === food.y) {
      score += 10;
      if (score > best) { best = score; writeStore('best', best); }
      updateScore();
      placeFood();
    } else {
      snake.pop();
    }
    draw();
    if (snake.length === COLS * ROWS) gameOver(true);
  }
  function gameOver(won) {
    alive = false;
    started = false;
    clearInterval(timer);
    timer = null;
    $('#snakeOverlayTitle').textContent = won ? 'You filled the board!' : 'Game over';
    $('#snakeOverlayText').textContent = 'You scored ' + score + ' points.' + (score >= best ? ' New best score!' : ' Try again and beat your best.');
    $('#snakeStart').textContent = 'Play again';
    $('#snakeOverlay').classList.remove('hidden');
  }
  function start() {
    reset();
    started = true;
    clearInterval(timer);
    timer = setInterval(step, 115);
    $('#snakeOverlay').classList.add('hidden');
  }
  function turn(dx, dy) {
    if (!started || paused || !alive) return;
    if (snake[0].x + dx === snake[1].x && snake[0].y + dy === snake[1].y) return;
    if (dir.x === -dx && dir.y === -dy) return;
    nextDir = { x: dx, y: dy };
  }
  function togglePause() {
    if (!started || !alive) return;
    paused = !paused;
    $('#snakePause').textContent = paused ? '▶' : '❚❚';
    if (paused) toast('Paused');
  }
  var keyMap = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] };
  document.addEventListener('keydown', function (event) {
    var k = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (keyMap[k]) { event.preventDefault(); turn(keyMap[k][0], keyMap[k][1]); }
    if (k === ' ') { event.preventDefault(); togglePause(); }
  });
  $$('.dpad-btn[data-dir]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var d = btn.getAttribute('data-dir');
      var map = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
      turn(map[d][0], map[d][1]);
    });
  });
  $('#snakeStart').addEventListener('click', start);
  $('#snakePause').addEventListener('click', togglePause);
  var touchStart = null;
  canvas.addEventListener('touchstart', function (event) { touchStart = event.touches[0]; }, { passive: true });
  canvas.addEventListener('touchend', function (event) {
    if (!touchStart) return;
    var t = event.changedTouches[0];
    var dx = t.clientX - touchStart.clientX;
    var dy = t.clientY - touchStart.clientY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    if (Math.abs(dx) > Math.abs(dy)) turn(dx > 0 ? 1 : -1, 0);
    else turn(0, dy > 0 ? 1 : -1);
    touchStart = null;
  }, { passive: true });
  $('#themeToggle').addEventListener('click', function () { setTimeout(draw, 20); });
  reset();
  ctx.fillStyle = '#101322';
})();
`;
  return { html, css, js };
}

function game2048(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell game-shell">
  ${topbar(spec, 'Puzzle')}
  <section class="page-head game-head">
    <div><span class="pill">Puzzle</span><h1>${esc(spec.name)}</h1><p>${esc(spec.tagline)}</p></div>
    <div class="score-row"><div class="score-box"><span>Score</span><b id="g2048Score" data-testid="game-score">0</b></div><div class="score-box"><span>Best</span><b id="g2048Best">0</b></div></div>
  </section>
  <section class="card game-card">
    <div class="board-2048-wrap">
      <div class="board-2048" id="board2048" data-testid="game-canvas" aria-label="2048 board"></div>
      <div class="game-overlay" id="overlay2048">
        <div class="overlay-emoji" aria-hidden="true">🔢</div>
        <h2 id="overlay2048Title">Join the numbers</h2>
        <p class="muted" id="overlay2048Text">Swipe or use arrow keys to move tiles. Merge equal numbers to reach 2048.</p>
        <button class="btn btn-primary" id="start2048" data-testid="game-start" type="button">New game</button>
      </div>
    </div>
    <div class="row game-buttons">
      <button class="btn btn-sm" id="new2048" type="button">Restart</button>
      <button class="btn btn-sm" id="undo2048" type="button">Undo</button>
    </div>
  </section>
  <p class="muted game-tip">Swipe on the board or use the arrow keys.</p>
</div>`,
    ''
  );
  const css = appCss(spec, `
.game-shell { max-width: 820px; }
.game-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.score-row { display: flex; gap: 10px; }
.score-box { min-width: 88px; padding: 10px 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); text-align: center; }
.score-box span { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
.score-box b { font-size: 24px; letter-spacing: -0.03em; }
.game-card { padding: 14px; display: flex; flex-direction: column; align-items: center; gap: 14px; }
.board-2048-wrap { position: relative; width: min(100%, 440px); aspect-ratio: 1; border-radius: 18px; overflow: hidden; background: var(--surface-2); touch-action: none; }
.board-2048 { position: absolute; inset: 10px; display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(4, 1fr); gap: 9px; }
.tile { border-radius: 13px; display: grid; place-items: center; font-size: clamp(24px, 7vw, 42px); font-weight: 800; letter-spacing: -0.04em; background: color-mix(in srgb, var(--surface) 55%, transparent); color: transparent; transition: transform .12s ease; }
.tile.filled { animation: pop .14s ease; }
@keyframes pop { from { transform: scale(.9); } to { transform: scale(1); } }
.tile.v2 { background: var(--surface); color: var(--text); }
.tile.v4 { background: color-mix(in srgb, var(--primary) 10%, var(--surface)); color: var(--text); }
.tile.v8 { background: color-mix(in srgb, var(--primary) 22%, var(--surface)); color: var(--text); }
.tile.v16 { background: color-mix(in srgb, var(--primary) 35%, var(--surface)); color: #fff; }
.tile.v32 { background: color-mix(in srgb, var(--primary) 50%, var(--surface)); color: #fff; }
.tile.v64 { background: var(--primary); color: #fff; }
.tile.v128 { background: color-mix(in srgb, var(--primary) 70%, var(--accent)); color: #fff; font-size: clamp(22px, 6vw, 36px); }
.tile.v256 { background: color-mix(in srgb, var(--primary) 45%, var(--accent)); color: #fff; font-size: clamp(22px, 6vw, 36px); }
.tile.v512 { background: var(--accent); color: #fff; font-size: clamp(22px, 6vw, 36px); }
.tile.v1024, .tile.v2048, .tile.vbig { background: #f59e0b; color: #fff; font-size: clamp(18px, 5vw, 30px); }
.game-buttons { gap: 8px; }
.game-tip { font-size: 12px; text-align: center; margin-top: 14px; }
`);
  const js = `${jsPrelude(spec)}
  var SIZE = 4;
  var grid = [];
  var score = 0;
  var best = readStore('best', 0);
  var previous = null;
  var won = false;
  var over = false;
  $('#g2048Best').textContent = best;
  function emptyGrid() { return Array.from({ length: SIZE }, function () { return [0, 0, 0, 0]; }); }
  function addTile() {
    var free = [];
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) if (!grid[r][c]) free.push([r, c]);
    if (!free.length) return;
    var spot = free[Math.floor(Math.random() * free.length)];
    grid[spot[0]][spot[1]] = Math.random() < 0.9 ? 2 : 4;
  }
  function newGame() {
    grid = emptyGrid();
    score = 0;
    previous = null;
    won = false;
    over = false;
    addTile(); addTile();
    $('#overlay2048').classList.add('hidden');
    render();
  }
  function render() {
    $('#g2048Score').textContent = score;
    if (score > best) { best = score; writeStore('best', best); }
    $('#g2048Best').textContent = best;
    var board = $('#board2048');
    var html = '';
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        var v = grid[r][c];
        var cls = v ? 'tile filled v' + (v > 2048 ? 'big' : v) : 'tile';
        html += '<div class="' + cls + '">' + (v || '') + '</div>';
      }
    }
    board.innerHTML = html;
  }
  function slide(row) {
    var arr = row.filter(function (v) { return v; });
    var out = [];
    var gained = 0;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] === arr[i + 1]) { out.push(arr[i] * 2); gained += arr[i] * 2; i++; }
      else out.push(arr[i]);
    }
    while (out.length < SIZE) out.push(0);
    return { row: out, gained: gained };
  }
  function rotate(g) {
    var out = emptyGrid();
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) out[c][SIZE - 1 - r] = g[r][c];
    return out;
  }
  function reverseRows(g) {
    var out = emptyGrid();
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) out[r][SIZE - 1 - c] = g[r][c];
    return out;
  }
  function canMove() {
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) {
      if (!grid[r][c]) return true;
      if (c < SIZE - 1 && grid[r][c] === grid[r][c + 1]) return true;
      if (r < SIZE - 1 && grid[r][c] === grid[r + 1][c]) return true;
    }
    return false;
  }
  function move(direction) {
    if (over) return;
    if (won) { won = false; $('#overlay2048').classList.add('hidden'); }
    var before = grid.map(function (row) { return row.slice(); });
    var moved = false;
    var gained = 0;
    function processLeft(g) {
      for (var r = 0; r < SIZE; r++) {
        var res = slide(g[r]);
        if (res.row.some(function (v, i) { return v !== g[r][i]; })) moved = true;
        g[r] = res.row;
        gained += res.gained;
      }
      return g;
    }
    if (direction === 'left') grid = processLeft(grid);
    else if (direction === 'right') grid = reverseRows(processLeft(reverseRows(grid)));
    else if (direction === 'up') grid = rotate(rotate(rotate(processLeft(rotate(grid)))));
    else if (direction === 'down') grid = rotate(processLeft(rotate(rotate(rotate(grid)))));
    if (moved) {
      previous = { grid: before, score: score };
      score += gained;
      addTile();
      if (grid.some(function (row) { return row.indexOf(2048) !== -1; }) && !won) {
        won = true;
        $('#overlay2048Title').textContent = 'You made 2048! 🎉';
        $('#overlay2048Text').textContent = 'Keep going for a higher score, or start a fresh game.';
        $('#start2048').textContent = 'Keep playing';
        $('#overlay2048').classList.remove('hidden');
      } else if (!canMove()) {
        over = true;
        $('#overlay2048Title').textContent = 'No moves left';
        $('#overlay2048Text').textContent = 'Final score: ' + score + '. Try again and beat your best.';
        $('#start2048').textContent = 'Try again';
        $('#overlay2048').classList.remove('hidden');
      }
      render();
    }
  }
  var keys = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down' };
  document.addEventListener('keydown', function (event) {
    var k = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (keys[k]) { event.preventDefault(); move(keys[k]); }
  });
  var start = null;
  var wrap = $('.board-2048-wrap');
  wrap.addEventListener('touchstart', function (event) { start = event.touches[0]; }, { passive: true });
  wrap.addEventListener('touchend', function (event) {
    if (!start) return;
    var t = event.changedTouches[0];
    var dx = t.clientX - start.clientX;
    var dy = t.clientY - start.clientY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) { start = null; return; }
    if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
    else move(dy > 0 ? 'down' : 'up');
    start = null;
  }, { passive: true });
  $('#start2048').addEventListener('click', function () {
    if (won && !over) { won = false; $('#overlay2048').classList.add('hidden'); return; }
    newGame();
  });
  $('#new2048').addEventListener('click', newGame);
  $('#undo2048').addEventListener('click', function () {
    if (!previous) return;
    grid = previous.grid.map(function (row) { return row.slice(); });
    score = previous.score;
    previous = null;
    over = false;
    won = false;
    $('#overlay2048').classList.add('hidden');
    render();
  });
  newGame();
})();
`;
  return { html, css, js };
}

function memoryGame(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell game-shell">
  ${topbar(spec, 'Memory')}
  <section class="page-head game-head">
    <div><span class="pill">Memory game</span><h1>${esc(spec.name)}</h1><p>${esc(spec.tagline)}</p></div>
    <div class="score-row"><div class="score-box"><span>Moves</span><b id="memMoves" data-testid="game-score">0</b></div><div class="score-box"><span>Pairs</span><b id="memPairs">0/6</b></div></div>
  </section>
  <section class="card game-card">
    <div class="memory-grid" id="memoryGrid" data-testid="game-canvas"></div>
    <button class="btn btn-primary" id="memRestart" data-testid="game-start" type="button">New game</button>
  </section>
  <p class="muted game-tip">Flip two cards. If they match, they stay open.</p>
</div>`,
    ''
  );
  const css = appCss(spec, `
.game-shell { max-width: 760px; }
.game-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.score-row { display: flex; gap: 10px; }
.score-box { min-width: 88px; padding: 10px 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); text-align: center; }
.score-box span { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
.score-box b { font-size: 24px; letter-spacing: -0.03em; }
.game-card { padding: 16px; display: flex; flex-direction: column; align-items: center; gap: 16px; }
.memory-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 9px; width: min(100%, 480px); }
.mem-card { aspect-ratio: 1; border: 0; padding: 0; background: transparent; perspective: 700px; }
.mem-inner { position: relative; width: 100%; height: 100%; transition: transform .32s cubic-bezier(.2,.8,.2,1); transform-style: preserve-3d; }
.mem-card.flipped .mem-inner, .mem-card.matched .mem-inner { transform: rotateY(180deg); }
.mem-face { position: absolute; inset: 0; border-radius: 15px; display: grid; place-items: center; backface-visibility: hidden; -webkit-backface-visibility: hidden; font-size: clamp(28px, 8vw, 42px); }
.mem-back { background: linear-gradient(135deg, var(--primary), var(--accent)); color: rgba(255,255,255,.85); font-size: 24px; font-weight: 800; }
.mem-front { background: var(--surface-2); border: 1px solid var(--border); transform: rotateY(180deg); }
.mem-card.matched .mem-front { border-color: var(--ok); background: color-mix(in srgb, var(--ok) 13%, var(--surface)); }
.game-tip { font-size: 12px; text-align: center; margin-top: 14px; }
`);
  const js = `${jsPrelude(spec)}
  var baseIcons = ${JSON.stringify(spec.seed.length >= 4 ? spec.seed.slice(0, 6) : ['🚀', '🎧', '🌙', '🔥', '🍀', '🎲'])};
  while (baseIcons.length < 6) baseIcons.push('✨');
  var deck = [];
  var first = null;
  var second = null;
  var lock = false;
  var moves = 0;
  var matched = 0;
  var timer = null;
  var seconds = 0;
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function restart() {
    clearInterval(timer);
    seconds = 0; moves = 0; matched = 0; first = null; second = null; lock = false;
    deck = shuffle(baseIcons.concat(baseIcons).map(function (icon, i) { return { id: i, icon: icon, matched: false }; }));
    $('#memMoves').textContent = '0';
    $('#memPairs').textContent = '0/6';
    render();
  }
  function render() {
    $('#memoryGrid').innerHTML = deck.map(function (c, i) {
      var flipped = first === i || second === i || c.matched;
      return '<button type="button" class="mem-card' + (flipped ? ' flipped' : '') + (c.matched ? ' matched' : '') + '" data-index="' + i + '" data-testid="memory-card" aria-label="Card ' + (i + 1) + (c.matched ? ' matched' : '') + '"><div class="mem-inner"><div class="mem-face mem-back">?</div><div class="mem-face mem-front">' + c.icon + '</div></div></button>';
    }).join('');
  }
  function flip(i) {
    if (lock || deck[i].matched || i === first || i === second) return;
    if (first === null) first = i;
    else if (second === null) second = i;
    if (first !== null && second !== null) {
      moves++;
      $('#memMoves').textContent = String(moves);
      render();
      var a = first, b = second;
      if (deck[a].icon === deck[b].icon) {
        deck[a].matched = true; deck[b].matched = true;
        matched++;
        first = null; second = null;
        $('#memPairs').textContent = matched + '/6';
        render();
        if (matched === 6) {
          writeStore('bestMoves', Math.min(readStore('bestMoves', 999), moves));
          toast('You matched all pairs in ' + moves + ' moves!');
        }
      } else {
        lock = true;
        setTimeout(function () {
          first = null; second = null; lock = false; render();
        }, 750);
      }
      return;
    }
    render();
  }
  $('#memoryGrid').addEventListener('click', function (event) {
    var card = event.target.closest('.mem-card');
    if (card) flip(parseInt(card.getAttribute('data-index'), 10));
  });
  $('#memRestart').addEventListener('click', restart);
  restart();
})();
`;
  return { html, css, js };
}

function tttGame(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell game-shell">
  ${topbar(spec, 'Tic Tac Toe')}
  <section class="page-head game-head">
    <div><span class="pill">Classic game</span><h1>${esc(spec.name)}</h1><p>${esc(spec.tagline)}</p></div>
    <div class="score-row"><div class="score-box"><span>Wins</span><b id="tttWins">0</b></div><div class="score-box"><span>Losses</span><b id="tttLosses">0</b></div></div>
  </section>
  <section class="card game-card">
    <div class="ttt-status" id="tttStatus" data-testid="ttt-status" role="status">Your turn — you are X</div>
    <div class="ttt-board" id="tttBoard" data-testid="game-canvas"></div>
    <button class="btn btn-primary" id="tttReset" data-testid="game-start" type="button">New round</button>
  </section>
  <p class="muted game-tip">You are X. The computer plays O. Get three in a row to win.</p>
</div>`,
    ''
  );
  const css = appCss(spec, `
.game-shell { max-width: 720px; }
.game-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.score-row { display: flex; gap: 10px; }
.score-box { min-width: 88px; padding: 10px 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); text-align: center; }
.score-box span { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
.score-box b { font-size: 24px; letter-spacing: -0.03em; }
.game-card { padding: 18px; display: flex; flex-direction: column; align-items: center; gap: 16px; }
.ttt-status { font-weight: 750; font-size: 17px; min-height: 26px; text-align: center; }
.ttt-status.win { color: var(--ok); }
.ttt-status.lose { color: var(--danger); }
.ttt-board { display: grid; grid-template-columns: repeat(3, 1fr); gap: 9px; width: min(100%, 360px); }
.ttt-cell { aspect-ratio: 1; border-radius: 18px; border: 1px solid var(--border); background: var(--surface-2); font-size: clamp(44px, 13vw, 68px); font-weight: 800; line-height: 1; display: grid; place-items: center; transition: transform .12s ease, background .15s ease; }
.ttt-cell:hover:not(:disabled) { background: color-mix(in srgb, var(--primary) 10%, var(--surface-2)); transform: translateY(-2px); }
.ttt-cell.x { color: var(--primary); }
.ttt-cell.o { color: var(--accent); }
.ttt-cell.winner { background: color-mix(in srgb, var(--ok) 18%, var(--surface-2)); border-color: var(--ok); }
.ttt-cell:disabled { cursor: default; }
.game-tip { font-size: 12px; text-align: center; margin-top: 14px; }
`);
  const js = `${jsPrelude(spec)}
  var board = ['', '', '', '', '', '', '', '', ''];
  var playerTurn = true;
  var finished = false;
  var wins = readStore('wins', 0);
  var losses = readStore('losses', 0);
  var lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  function updateScores() { $('#tttWins').textContent = wins; $('#tttLosses').textContent = losses; }
  function winnerFor(b) {
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { mark: b[l[0]], line: l };
    }
    return null;
  }
  function render(winner) {
    $('#tttBoard').innerHTML = board.map(function (v, i) {
      var cls = 'ttt-cell' + (v ? ' ' + v.toLowerCase() : '') + (winner && winner.line.indexOf(i) !== -1 ? ' winner' : '');
      return '<button type="button" class="' + cls + '" data-index="' + i + '" data-testid="ttt-cell" ' + (v || finished ? 'disabled' : '') + ' aria-label="Cell ' + (i + 1) + (v ? ' ' + v : ' empty') + '">' + v + '</button>';
    }).join('');
  }
  function setStatus(text, cls) {
    var el = $('#tttStatus');
    el.textContent = text;
    el.className = 'ttt-status' + (cls ? ' ' + cls : '');
  }
  function finish(result, winner) {
    finished = true;
    if (result === 'win') { wins++; writeStore('wins', wins); setStatus('You win! Great move.', 'win'); }
    else if (result === 'lose') { losses++; writeStore('losses', losses); setStatus('Computer wins this round. Try again!', 'lose'); }
    else setStatus("It's a draw. Nice defense.", '');
    updateScores();
    render(winner);
  }
  function checkEnd() {
    var w = winnerFor(board);
    if (w) { finish(w.mark === 'X' ? 'win' : 'lose', w); return true; }
    if (board.every(function (v) { return v; })) { finish('draw', null); return true; }
    return false;
  }
  function computerMove() {
    var empty = board.map(function (v, i) { return v ? -1 : i; }).filter(function (i) { return i >= 0; });
    if (!empty.length) return;
    function findLine(mark) {
      for (var i = 0; i < lines.length; i++) {
        var vals = lines[i].map(function (idx) { return board[idx]; });
        var countMark = vals.filter(function (v) { return v === mark; }).length;
        var empties = vals.filter(function (v) { return !v; }).length;
        if (countMark === 2 && empties === 1) return lines[i][vals.indexOf('')];
      }
      return -1;
    }
    var move = findLine('O');
    if (move === -1) move = findLine('X');
    if (move === -1 && !board[4]) move = 4;
    if (move === -1) {
      var corners = [0, 2, 6, 8].filter(function (i) { return !board[i]; });
      if (corners.length) move = corners[Math.floor(Math.random() * corners.length)];
    }
    if (move === -1) move = empty[Math.floor(Math.random() * empty.length)];
    board[move] = 'O';
    if (checkEnd()) return;
    playerTurn = true;
    setStatus('Your turn — you are X');
    render(null);
  }
  function play(i) {
    if (!playerTurn || finished || board[i]) return;
    board[i] = 'X';
    if (checkEnd()) return;
    playerTurn = false;
    setStatus('Computer is thinking…');
    render(null);
    setTimeout(computerMove, 320);
  }
  function reset() {
    board = ['', '', '', '', '', '', '', '', ''];
    playerTurn = true;
    finished = false;
    setStatus('Your turn — you are X');
    render(null);
  }
  $('#tttBoard').addEventListener('click', function (event) {
    var cell = event.target.closest('.ttt-cell');
    if (cell) play(parseInt(cell.getAttribute('data-index'), 10));
  });
  $('#tttReset').addEventListener('click', reset);
  updateScores();
  reset();
})();
`;
  return { html, css, js };
}

function breakoutGame(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="app-shell game-shell">
  ${topbar(spec, 'Breakout')}
  <section class="page-head game-head">
    <div><span class="pill">Arcade</span><h1>${esc(spec.name)}</h1><p>${esc(spec.tagline)}</p></div>
    <div class="score-row"><div class="score-box"><span>Score</span><b id="brScore" data-testid="game-score">0</b></div><div class="score-box"><span>Lives</span><b id="brLives">3</b></div></div>
  </section>
  <section class="card game-card">
    <div class="canvas-wrap breakout-wrap">
      <canvas id="breakoutCanvas" data-testid="game-canvas" width="420" height="520" aria-label="Breakout game board"></canvas>
      <div class="game-overlay" id="brOverlay">
        <div class="overlay-emoji" aria-hidden="true">🧱</div>
        <h2 id="brTitle">Break every brick</h2>
        <p class="muted" id="brText">Move the paddle with your mouse, finger, or arrow keys.</p>
        <button class="btn btn-primary" id="brStart" data-testid="game-start" type="button">Start game</button>
      </div>
    </div>
  </section>
  <p class="muted game-tip">Drag on the board or use the left and right arrow keys.</p>
</div>`,
    ''
  );
  const css = appCss(spec, `
.game-shell { max-width: 760px; }
.game-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.score-row { display: flex; gap: 10px; }
.score-box { min-width: 88px; padding: 10px 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); text-align: center; }
.score-box span { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
.score-box b { font-size: 24px; letter-spacing: -0.03em; }
.game-card { padding: 14px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
.canvas-wrap { position: relative; width: 100%; max-width: 440px; aspect-ratio: 420 / 520; border-radius: 18px; overflow: hidden; background: var(--surface-2); touch-action: none; }
.canvas-wrap canvas { width: 100%; height: 100%; display: block; }
.game-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 20px; text-align: center; background: color-mix(in srgb, var(--surface) 88%, transparent); backdrop-filter: blur(7px); transition: opacity .2s ease; }
.game-overlay.hidden { opacity: 0; pointer-events: none; }
.game-overlay h2 { margin: 0; font-size: 26px; letter-spacing: -0.035em; }
.game-overlay p { margin: 0 0 8px; max-width: 34ch; }
.overlay-emoji { font-size: 48px; }
.game-tip { font-size: 12px; text-align: center; margin-top: 14px; }
`);
  const js = `${jsPrelude(spec)}
  var canvas = $('#breakoutCanvas');
  var ctx = canvas.getContext('2d');
  var W = 420, H = 520;
  var paddle = { w: 88, h: 13, x: W / 2 - 44, speed: 7 };
  var ball = { x: W / 2, y: H - 64, r: 7, dx: 3.4, dy: -4.1 };
  var bricks = [];
  var score = 0;
  var lives = 3;
  var level = 1;
  var running = false;
  var raf = null;
  var keys = { left: false, right: false };
  function makeBricks() {
    bricks = [];
    var rows = 5, cols = 7, pad = 8, bw = (W - pad * 2 - (cols - 1) * 6) / cols, bh = 20, top = 54;
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      bricks.push({ x: pad + c * (bw + 6), y: top + r * (bh + 6), w: bw, h: bh, alive: true, hp: r < 1 ? 2 : 1, hue: r });
    }
  }
  function resetBall() {
    paddle.x = W / 2 - paddle.w / 2;
    ball.x = W / 2;
    ball.y = H - 64;
    ball.dx = (Math.random() > 0.5 ? 1 : -1) * (3.2 + level * 0.25);
    ball.dy = -(3.9 + level * 0.25);
  }
  function resetGame() {
    score = 0;
    lives = 3;
    level = 1;
    makeBricks();
    resetBall();
    updateHud();
  }
  function updateHud() { $('#brScore').textContent = score; $('#brLives').textContent = lives; }
  function colors() {
    var s = getComputedStyle(document.documentElement);
    return {
      bg: s.getPropertyValue('--surface-2').trim() || '#eef1f7',
      primary: s.getPropertyValue('--primary').trim() || '#7c3aed',
      accent: s.getPropertyValue('--accent').trim() || '#ec4899',
      text: s.getPropertyValue('--text').trim() || '#101322',
      surface: s.getPropertyValue('--surface').trim() || '#fff'
    };
  }
  function draw() {
    var c = colors();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, W, H);
    var palette = [c.primary, c.accent, '#0ea5e9', '#10b981', '#f59e0b'];
    bricks.forEach(function (b) {
      if (!b.alive) return;
      ctx.globalAlpha = b.hp === 2 ? 1 : 0.82;
      ctx.fillStyle = palette[b.hue % palette.length];
      var r = 5;
      ctx.beginPath();
      ctx.moveTo(b.x + r, b.y);
      ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, r);
      ctx.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, r);
      ctx.arcTo(b.x, b.y + b.h, b.x, b.y, r);
      ctx.arcTo(b.x, b.y, b.x + b.w, b.y, r);
      ctx.closePath();
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    var grad = ctx.createLinearGradient(paddle.x, 0, paddle.x + paddle.w, 0);
    grad.addColorStop(0, c.primary);
    grad.addColorStop(1, c.accent);
    ctx.fillStyle = grad;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(paddle.x, H - 30, paddle.w, paddle.h, 7); else ctx.rect(paddle.x, H - 30, paddle.w, paddle.h);
    ctx.fill();
    ctx.fillStyle = c.text;
    ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c.surface;
    ctx.beginPath(); ctx.arc(ball.x - 2, ball.y - 2, 2, 0, Math.PI * 2); ctx.fill();
  }
  function endGame(won) {
    running = false;
    cancelAnimationFrame(raf);
    $('#brOverlay').classList.remove('hidden');
    $('#brTitle').textContent = won ? 'You cleared the level!' : 'Game over';
    $('#brText').textContent = won ? 'Great control! Ready for a faster round?' : 'You scored ' + score + ' points. Give it another go.';
    $('#brStart').textContent = 'Play again';
  }
  function tick() {
    if (!running) return;
    if (keys.left) paddle.x -= paddle.speed;
    if (keys.right) paddle.x += paddle.speed;
    paddle.x = Math.max(0, Math.min(W - paddle.w, paddle.x));
    ball.x += ball.dx;
    ball.y += ball.dy;
    if (ball.x - ball.r < 0) { ball.x = ball.r; ball.dx = Math.abs(ball.dx); }
    if (ball.x + ball.r > W) { ball.x = W - ball.r; ball.dx = -Math.abs(ball.dx); }
    if (ball.y - ball.r < 0) { ball.y = ball.r; ball.dy = Math.abs(ball.dy); }
    if (ball.dy > 0 && ball.y + ball.r >= H - 30 && ball.y - ball.r <= H - 17 && ball.x >= paddle.x && ball.x <= paddle.x + paddle.w) {
      var hit = (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2);
      ball.dx = hit * 5.2;
      ball.dy = -Math.abs(ball.dy);
      ball.y = H - 31 - ball.r;
    }
    if (ball.y - ball.r > H) {
      lives--;
      updateHud();
      if (lives <= 0) { endGame(false); return; }
      resetBall();
    }
    bricks.forEach(function (b) {
      if (!b.alive) return;
      if (ball.x + ball.r > b.x && ball.x - ball.r < b.x + b.w && ball.y + ball.r > b.y && ball.y - ball.r < b.y + b.h) {
        b.hp--;
        if (b.hp <= 0) { b.alive = false; score += 10; }
        else score += 5;
        var overlapX = Math.min(ball.x + ball.r - b.x, b.x + b.w - (ball.x - ball.r));
        var overlapY = Math.min(ball.y + ball.r - b.y, b.y + b.h - (ball.y - ball.r));
        if (overlapX < overlapY) ball.dx = -ball.dx; else ball.dy = -ball.dy;
        updateHud();
      }
    });
    if (bricks.every(function (b) { return !b.alive; })) { endGame(true); return; }
    draw();
    raf = requestAnimationFrame(tick);
  }
  function start() {
    cancelAnimationFrame(raf);
    resetGame();
    running = true;
    $('#brOverlay').classList.add('hidden');
    raf = requestAnimationFrame(tick);
  }
  document.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowLeft' || event.key === 'a') keys.left = true;
    if (event.key === 'ArrowRight' || event.key === 'd') keys.right = true;
    if (event.key === ' ' && !running) { event.preventDefault(); start(); }
  });
  document.addEventListener('keyup', function (event) {
    if (event.key === 'ArrowLeft' || event.key === 'a') keys.left = false;
    if (event.key === 'ArrowRight' || event.key === 'd') keys.right = false;
  });
  function movePaddle(clientX) {
    var rect = canvas.getBoundingClientRect();
    var x = ((clientX - rect.left) / rect.width) * W;
    paddle.x = Math.max(0, Math.min(W - paddle.w, x - paddle.w / 2));
    if (!running) draw();
  }
  canvas.addEventListener('mousemove', function (event) { movePaddle(event.clientX); });
  canvas.addEventListener('touchmove', function (event) { if (event.touches[0]) { event.preventDefault(); movePaddle(event.touches[0].clientX); } }, { passive: false });
  canvas.addEventListener('touchstart', function (event) { if (event.touches[0]) movePaddle(event.touches[0].clientX); }, { passive: true });
  $('#brStart').addEventListener('click', start);
  $('#themeToggle').addEventListener('click', function () { setTimeout(draw, 30); });
  resetGame();
  draw();
})();
`;
  return { html, css, js };
}

export function buildGameTemplate(spec: ProjectSpec): TemplateParts {
  switch (spec.archetype) {
    case '2048': return game2048(spec);
    case 'memory': return memoryGame(spec);
    case 'ttt': return tttGame(spec);
    case 'breakout': return breakoutGame(spec);
    default: return snakeGame(spec);
  }
}
