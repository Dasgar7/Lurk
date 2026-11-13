import { TemplateBlueprint } from '../../types/lurk';

export const GAMES_2D_BLUEPRINTS: TemplateBlueprint[] = [
  {
    id: 'platformer',
    name: 'Cyber Strider Platformer',
    type: '2D Game',
    prompt: 'Create a playable platformer game.',
    summary: '2D side-scrolling platformer featuring double-jump physics, patrolling sentinel drones, collectible energy orbs, portal progression, and touch controls.',
    keywords: ['platformer', 'mario', 'jump', 'side scroller', '2d game', 'arcade'],
    todos: [
      'Create game canvas and HUD layout',
      'Implement player velocity, gravity, and double-jump physics',
      'Build multi-tier level platforms and hazard zones',
      'Add collectible energy orbs and score tracking',
      'Implement patrolling drone enemies',
      'Add level goal portal and stage progression',
      'Add mobile touch buttons',
      'Test collision bounds and launch preview',
    ],
    suggestions: [
      'Make the player move faster',
      'Add a pause menu',
      'Add a leaderboard',
      'Make the buttons green',
    ],
    files: [
      {
        path: 'index.html',
        language: 'html',
        content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Cyber Strider Platformer</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="hud">
    <div>LEVEL <strong id="lvl">1</strong></div>
    <div>SCORE <strong id="score">0</strong></div>
    <div>ORBS <strong id="orbs">0/5</strong></div>
    <button id="restart-btn" class="btn">Restart</button>
  </div>
  <canvas id="game"></canvas>
  <div class="touch-controls">
    <div class="left-pad">
      <button id="btn-left" class="t-btn">◀</button>
      <button id="btn-right" class="t-btn">▶</button>
    </div>
    <button id="btn-jump" class="t-btn accent">JUMP ▲</button>
  </div>
  <script src="app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        language: 'css',
        content: `:root { --accent: #7c3aed; }
* { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
body { background: #09090b; color: #fafafa; font-family: -apple-system, BlinkMacSystemFont, sans-serif; overflow: hidden; height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; }
canvas { background: #111116; border: 1px solid #27272a; border-radius: 12px; max-width: 96vw; max-height: 78vh; }
.hud { display: flex; gap: 22px; align-items: center; margin-bottom: 10px; font-family: monospace; font-size: 14px; background: #121217; border: 1px solid #27272a; padding: 8px 18px; border-radius: 10px; }
.hud strong { color: #c4b5fd; }
.btn { background: var(--accent); color: #fff; border: none; padding: 5px 12px; border-radius: 6px; cursor: pointer; font-weight: 600; }
.touch-controls { display: flex; justify-content: space-between; width: min(760px, 94vw); margin-top: 10px; }
.left-pad { display: flex; gap: 8px; }
.t-btn { background: #18181b; border: 1px solid #27272a; color: #fff; padding: 10px 20px; border-radius: 8px; font-weight: 700; cursor: pointer; }
.t-btn.accent { background: var(--accent); border-color: var(--accent); }`,
      },
      {
        path: 'app.js',
        language: 'javascript',
        content: `const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = 760;
canvas.height = 420;

let level = 1;
let score = 0;
const player = { x: 50, y: 310, w: 28, h: 34, vx: 0, vy: 0, speed: 4.6, jumps: 0 };
const keys = {};

let platforms = [];
let orbs = [];
let enemies = [];
const portal = { x: 700, y: 76, w: 32, h: 46 };

function buildLevel(lvl) {
  player.x = 42; player.y = 310; player.vx = 0; player.vy = 0;
  platforms = [
    { x: 0, y: 380, w: 760, h: 40 },
    { x: 140, y: 300, w: 130, h: 16 },
    { x: 320, y: 235, w: 140, h: 16 },
    { x: 510, y: 175, w: 130, h: 16 },
    { x: 650, y: 122, w: 95, h: 16 },
    { x: 120, y: 155, w: 140, h: 16 }
  ];
  orbs = [
    { x: 195, y: 275, taken: false },
    { x: 385, y: 210, taken: false },
    { x: 565, y: 150, taken: false },
    { x: 185, y: 130, taken: false },
    { x: 685, y: 95, taken: false }
  ];
  enemies = [
    { x: 330, y: 213, w: 24, h: 22, minX: 325, maxX: 435, vx: 1.5 + lvl * 0.3 },
    { x: 520, y: 153, w: 24, h: 22, minX: 515, maxX: 615, vx: -(1.6 + lvl * 0.3) }
  ];
  updateHud();
}

function updateHud() {
  const takenCount = orbs.filter((o) => o.taken).length;
  document.getElementById('lvl').textContent = level;
  document.getElementById('score').textContent = score;
  document.getElementById('orbs').textContent = \`\${takenCount}/\${orbs.length}\`;
}

function jump() {
  if (player.jumps < 2) {
    player.vy = -10.4;
    player.jumps += 1;
  }
}

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') jump();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

document.getElementById('btn-left').addEventListener('pointerdown', () => { keys['ArrowLeft'] = true; });
document.getElementById('btn-left').addEventListener('pointerup', () => { keys['ArrowLeft'] = false; });
document.getElementById('btn-right').addEventListener('pointerdown', () => { keys['ArrowRight'] = true; });
document.getElementById('btn-right').addEventListener('pointerup', () => { keys['ArrowRight'] = false; });
document.getElementById('btn-jump').addEventListener('pointerdown', jump);
document.getElementById('restart-btn').addEventListener('click', () => { score = 0; level = 1; buildLevel(1); });

buildLevel(1);

function loop() {
  const move = (keys['ArrowRight'] || keys['KeyD'] ? 1 : 0) - (keys['ArrowLeft'] || keys['KeyA'] ? 1 : 0);
  player.vx = move * player.speed;
  player.vy += 0.48;

  player.x = Math.max(0, Math.min(canvas.width - player.w, player.x + player.vx));
  player.y += player.vy;

  platforms.forEach((p) => {
    if (
      player.x + player.w > p.x &&
      player.x < p.x + p.w &&
      player.y + player.h >= p.y &&
      player.y + player.h <= p.y + p.h + 14 &&
      player.vy >= 0
    ) {
      player.y = p.y - player.h;
      player.vy = 0;
      player.jumps = 0;
    }
  });

  orbs.forEach((o) => {
    if (!o.taken && Math.hypot((player.x + 14) - o.x, (player.y + 17) - o.y) < 22) {
      o.taken = true;
      score += 100;
      updateHud();
    }
  });

  enemies.forEach((en) => {
    en.x += en.vx;
    if (en.x < en.minX || en.x > en.maxX) en.vx *= -1;
    if (
      player.x + player.w > en.x &&
      player.x < en.x + en.w &&
      player.y + player.h > en.y &&
      player.y < en.y + en.h
    ) {
      buildLevel(level);
    }
  });

  // Portal check
  if (
    player.x + player.w > portal.x &&
    player.x < portal.x + portal.w &&
    player.y + player.h > portal.y &&
    player.y < portal.y + portal.h
  ) {
    level += 1;
    score += 250;
    buildLevel(level);
  }

  // Draw
  ctx.fillStyle = '#0d0d12';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Platforms
  ctx.fillStyle = '#27272a';
  platforms.forEach((p) => {
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = '#7c3aed';
    ctx.fillRect(p.x, p.y, p.w, 3);
    ctx.fillStyle = '#27272a';
  });

  // Portal
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.strokeRect(portal.x, portal.y, portal.w, portal.h);

  // Orbs
  orbs.forEach((o) => {
    if (o.taken) return;
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.arc(o.x, o.y, 8, 0, Math.PI * 2);
    ctx.fill();
  });

  // Enemies
  ctx.fillStyle = '#ef4444';
  enemies.forEach((en) => ctx.fillRect(en.x, en.y, en.w, en.h));

  // Player
  ctx.fillStyle = '#8b5cf6';
  ctx.fillRect(player.x, player.y, player.w, player.h);

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);`,
      },
      {
        path: 'README.md',
        language: 'markdown',
        content: `# Cyber Strider Platformer\n\nCollect golden orbs, avoid red sentinel drones, and reach the blue portal!`,
      },
    ],
  },
  {
    id: 'flappy',
    name: 'Sky Wing Flyer',
    type: '2D Game',
    prompt: 'Create a Flappy Bird-style game.',
    summary: 'Original arcade obstacle flyer with responsive wing physics, procedural pipe gaps, high-score tracking, and one-tap controls.',
    keywords: ['flappy', 'bird', 'fly', 'pipes', 'obstacle'],
    todos: [
      'Create arcade viewport and score overlay',
      'Implement wing flap impulse and gravity physics',
      'Build procedural scrolling obstacle pillars',
      'Add collision detection and high-score persistence',
      'Add Spacebar, Click, and Touch controls',
      'Test gameplay loop and launch preview',
    ],
    suggestions: [
      'Make the player move faster',
      'Add a leaderboard',
      'Add a pause menu',
      'Make the buttons green',
    ],
    files: [
      {
        path: 'index.html',
        language: 'html',
        content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Sky Wing Arcade</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="top-bar">
    <span>SCORE: <strong id="score">0</strong></span>
    <span>BEST: <strong id="best">0</strong></span>
    <button id="flap-btn" class="flap-btn">FLAP (SPACE / CLICK)</button>
  </div>
  <canvas id="sky-canvas" width="480" height="520"></canvas>
  <script src="app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        language: 'css',
        content: `:root { --accent: #7c3aed; }
* { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
body { background: #09090b; color: #fff; font-family: -apple-system, BlinkMacSystemFont, sans-serif; height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; }
.top-bar { display: flex; gap: 18px; align-items: center; background: #121216; border: 1px solid #27272a; padding: 8px 16px; border-radius: 10px; font-family: monospace; }
.flap-btn { background: var(--accent); color: #fff; border: none; padding: 6px 12px; border-radius: 6px; font-weight: 700; cursor: pointer; }
canvas { background: #0f172a; border: 1px solid #27272a; border-radius: 12px; max-width: 95vw; max-height: 82vh; cursor: pointer; }`,
      },
      {
        path: 'app.js',
        language: 'javascript',
        content: `const canvas = document.getElementById('sky-canvas');
const ctx = canvas.getContext('2d');

let bird = { x: 110, y: 240, vy: 0, r: 15 };
let pipes = [];
let frame = 0;
let score = 0;
let best = Number(localStorage.getItem('lurk_skywing_best') || 0);
let speed = 2.7;

document.getElementById('best').textContent = best;

function reset() {
  bird = { x: 110, y: 240, vy: 0, r: 15 };
  pipes = [];
  score = 0;
  frame = 0;
  document.getElementById('score').textContent = '0';
}

function flap() {
  bird.vy = -6.8;
}

window.addEventListener('keydown', (e) => { if (e.code === 'Space') flap(); });
canvas.addEventListener('pointerdown', flap);
document.getElementById('flap-btn').addEventListener('click', flap);

function loop() {
  frame++;
  if (frame % 95 === 0) {
    const gap = 135;
    const topH = 60 + Math.random() * (canvas.height - gap - 140);
    pipes.push({ x: canvas.width, topH, gap, passed: false });
  }

  bird.vy += 0.34;
  bird.y += bird.vy;

  if (bird.y + bird.r > canvas.height || bird.y - bird.r < 0) reset();

  pipes.forEach((p) => {
    p.x -= speed;
    if (!p.passed && p.x + 52 < bird.x) {
      p.passed = true;
      score += 1;
      document.getElementById('score').textContent = score;
      if (score > best) {
        best = score;
        localStorage.setItem('lurk_skywing_best', best);
        document.getElementById('best').textContent = best;
      }
    }
    if (
      bird.x + bird.r > p.x &&
      bird.x - bird.r < p.x + 52 &&
      (bird.y - bird.r < p.topH || bird.y + bird.r > p.topH + p.gap)
    ) {
      reset();
    }
  });
  pipes = pipes.filter((p) => p.x > -60);

  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#22c55e';
  pipes.forEach((p) => {
    ctx.fillRect(p.x, 0, 52, p.topH);
    ctx.fillRect(p.x, p.topH + p.gap, 52, canvas.height - (p.topH + p.gap));
  });

  ctx.fillStyle = '#a855f7';
  ctx.beginPath();
  ctx.arc(bird.x, bird.y, bird.r, 0, Math.PI * 2);
  ctx.fill();

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);`,
      },
      {
        path: 'README.md',
        language: 'markdown',
        content: `# Sky Wing Arcade\n\nPress Space or Click anywhere to flap and navigate through the pillars.`,
      },
    ],
  },
  {
    id: 'cell-arena',
    name: 'Mitosis Cell Arena',
    type: '2D Game',
    prompt: 'Build me an Agar.io-style cell game.',
    summary: 'Original cell absorption arena with mouse cursor steering, AI rival cells, nutrient pellets, live mass leaderboard, and cell boost.',
    keywords: ['agar', 'agario', 'cell', 'blob', 'arena', 'multiplayer', 'io game'],
    todos: [
      'Create infinite grid arena and camera tracking',
      'Implement player cell cursor steering and mass scaling',
      'Spawn nutrient pellets across the world',
      'Implement AI rival cells with hunting behavior',
      'Add cell absorption and mass growth mechanics',
      'Build live top-5 mass leaderboard HUD',
      'Add speed boost ability (Spacebar / button)',
      'Test gameplay balance and launch preview',
    ],
    suggestions: [
      'Make the player move faster',
      'Add a pause menu',
      'Make the buttons green',
      'Increase starting cell mass',
    ],
    files: [
      {
        path: 'index.html',
        language: 'html',
        content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Mitosis Cell Arena</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="arena-hud">
    <div class="mass-badge">MASS: <strong id="mass-val">28</strong></div>
    <button id="boost-cell" class="boost-btn">SURGE BOOST (SPACE)</button>
  </div>
  <aside class="leaderboard">
    <h4>LEADERBOARD</h4>
    <ol id="lb-list"></ol>
  </aside>
  <canvas id="arena"></canvas>
  <script src="app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        language: 'css',
        content: `:root { --accent: #7c3aed; }
* { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
body { background: #09090b; color: #fff; font-family: -apple-system, BlinkMacSystemFont, sans-serif; overflow: hidden; height: 100vh; }
canvas { display: block; width: 100vw; height: 100vh; }
.arena-hud { position: fixed; top: 14px; left: 14px; display: flex; gap: 12px; align-items: center; }
.mass-badge { background: rgba(15,15,20,0.85); border: 1px solid #27272a; padding: 8px 14px; border-radius: 8px; font-family: monospace; }
.boost-btn { background: var(--accent); color: #fff; border: none; padding: 8px 14px; border-radius: 8px; font-weight: 700; cursor: pointer; }
.leaderboard { position: fixed; top: 14px; right: 14px; background: rgba(15,15,20,0.85); border: 1px solid #27272a; padding: 12px 16px; border-radius: 10px; min-width: 175px; font-family: monospace; font-size: 12px; }
.leaderboard h4 { color: #a1a1aa; margin-bottom: 8px; }
.leaderboard ol { padding-left: 16px; display: flex; flex-direction: column; gap: 4px; }`,
      },
      {
        path: 'app.js',
        language: 'javascript',
        content: `const canvas = document.getElementById('arena');
const ctx = canvas.getContext('2d');
function resize() { canvas.width = window.innerWidth; canvas.height = window.innerHeight; }
window.addEventListener('resize', resize);
resize();

const WORLD = 1600;
const player = { name: 'You', x: WORLD / 2, y: WORLD / 2, r: 28, color: '#8b5cf6', speed: 3.8, boost: 1 };
let mouse = { x: canvas.width / 2, y: canvas.height / 2 };

const pellets = Array.from({ length: 140 }, () => ({
  x: Math.random() * WORLD,
  y: Math.random() * WORLD,
  color: ['#22c55e', '#38bdf8', '#eab308', '#f43f5e'][Math.floor(Math.random() * 4)]
}));

const bots = [
  { name: 'Nova', x: 350, y: 400, r: 24, vx: 1.6, vy: 1.2, color: '#38bdf8' },
  { name: 'Vortex', x: 1150, y: 500, r: 34, vx: -1.4, vy: 1.5, color: '#f43f5e' },
  { name: 'Helix', x: 600, y: 1200, r: 21, vx: 1.5, vy: -1.6, color: '#22c55e' },
  { name: 'Pulse', x: 1100, y: 1100, r: 26, vx: -1.3, vy: -1.4, color: '#eab308' }
];

window.addEventListener('pointermove', (e) => { mouse = { x: e.clientX, y: e.clientY }; });
function triggerBoost() {
  if (player.r > 22) {
    player.boost = 2.1;
    player.r = Math.max(20, player.r - 1.5);
    setTimeout(() => { player.boost = 1; }, 450);
  }
}
window.addEventListener('keydown', (e) => { if (e.code === 'Space') triggerBoost(); });
document.getElementById('boost-cell').addEventListener('click', triggerBoost);

function updateLeaderboard() {
  const all = [player, ...bots].sort((a, b) => b.r - a.r);
  const lb = document.getElementById('lb-list');
  lb.innerHTML = all.map((c) => \`<li>\${c.name} (\${Math.round(c.r)})</li>\`).join('');
  document.getElementById('mass-val').textContent = Math.round(player.r);
}

function loop() {
  const dx = mouse.x - canvas.width / 2;
  const dy = mouse.y - canvas.height / 2;
  const dist = Math.hypot(dx, dy) || 1;
  const moveSpeed = player.speed * player.boost * Math.min(1, dist / 90);
  player.x = Math.max(20, Math.min(WORLD - 20, player.x + (dx / dist) * moveSpeed));
  player.y = Math.max(20, Math.min(WORLD - 20, player.y + (dy / dist) * moveSpeed));

  pellets.forEach((p) => {
    if (Math.hypot(player.x - p.x, player.y - p.y) < player.r) {
      player.r += 0.45;
      p.x = Math.random() * WORLD;
      p.y = Math.random() * WORLD;
    }
  });

  bots.forEach((b) => {
    b.x += b.vx; b.y += b.vy;
    if (b.x < 30 || b.x > WORLD - 30) b.vx *= -1;
    if (b.y < 30 || b.y > WORLD - 30) b.vy *= -1;

    const d = Math.hypot(player.x - b.x, player.y - b.y);
    if (d < Math.max(player.r, b.r)) {
      if (player.r > b.r * 1.05) {
        player.r += b.r * 0.22;
        b.r = 18 + Math.random() * 10;
        b.x = Math.random() * WORLD;
        b.y = Math.random() * WORLD;
      } else if (b.r > player.r * 1.05) {
        player.r = 26;
        player.x = WORLD / 2;
        player.y = WORLD / 2;
      }
    }
  });

  updateLeaderboard();

  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const camX = player.x - canvas.width / 2;
  const camY = player.y - canvas.height / 2;

  ctx.strokeStyle = '#18181b';
  for (let gx = 0; gx <= WORLD; gx += 60) {
    ctx.beginPath(); ctx.moveTo(gx - camX, -camY); ctx.lineTo(gx - camX, WORLD - camY); ctx.stroke();
  }
  for (let gy = 0; gy <= WORLD; gy += 60) {
    ctx.beginPath(); ctx.moveTo(-camX, gy - camY); ctx.lineTo(WORLD - camX, gy - camY); ctx.stroke();
  }

  pellets.forEach((p) => {
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x - camX, p.y - camY, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  [...bots, player].forEach((c) => {
    ctx.fillStyle = c.color;
    ctx.beginPath();
    ctx.arc(c.x - camX, c.y - camY, c.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(c.name, c.x - camX, c.y - camY + 4);
  });

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);`,
      },
      {
        path: 'README.md',
        language: 'markdown',
        content: `# Mitosis Cell Arena\n\nSteer with your cursor, absorb smaller cells and nutrient pellets, and press Space to surge!`,
      },
    ],
  },
];
