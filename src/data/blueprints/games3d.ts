import { TemplateBlueprint } from '../../types/lurk';

export const GAMES_3D_BLUEPRINTS: TemplateBlueprint[] = [
  {
    id: 'voxel-survival',
    name: 'Voxel Craft 3D Survival',
    type: '3D Game',
    prompt: 'Build me a playable Minecraft-style survival game.',
    summary: 'Original 3D first-person voxel survival game featuring procedural block terrain, mining & building, hotbar inventory, day/night cycle, hostile slimes, health system, world saving, and mobile touch controls.',
    keywords: ['minecraft', 'voxel', 'survival', 'block', 'craft', 'sandbox', '3d world'],
    todos: [
      '3D world',
      'First-person camera',
      'Block-based terrain',
      'Player movement',
      'Jumping',
      'Block interaction',
      'Inventory',
      'Resource collection',
      'Day/night cycle',
      'Enemies',
      'Health system',
      'Saving',
      'Mobile controls',
      'Performance optimization',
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
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Voxel Craft 3D — Full 3D Sandbox</title>
  <link rel="stylesheet" href="styles.css" />
  <script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
</head>
<body>
  <div id="game-container">
    <canvas id="world-canvas"></canvas>

    <header class="hud-top">
      <div class="hud-group">
        <div class="hud-card">
          <span class="hud-label">HEALTH</span>
          <div class="hp-track"><div id="hp-bar" class="hp-fill"></div></div>
          <span id="hp-num" class="hud-val">100</span>
        </div>
        <div class="hud-card">
          <span class="hud-label">TIME</span>
          <span id="time-val" class="hud-val">Day 1 · 12:00</span>
        </div>
      </div>

      <div class="hud-group">
        <button id="sound-btn" class="hud-btn" type="button" aria-label="Toggle Sound">🔊</button>
        <button id="save-btn" class="hud-btn" type="button" aria-label="Save World">💾 Save</button>
      </div>
    </header>

    <div class="crosshair">+</div>

    <div id="hint-toast" class="hint-toast">
      Click to lock view · WASD to move · Left-click: Mine · Right-click: Place
    </div>

    <footer class="hud-bottom">
      <div id="hotbar" class="hotbar"></div>
    </footer>

    <div class="touch-bar">
      <div class="touch-dpad">
        <button id="t-fwd" class="touch-btn">▲</button>
        <div class="dpad-row">
          <button id="t-left" class="touch-btn">◀</button>
          <button id="t-jump" class="touch-btn jump-btn">JUMP</button>
          <button id="t-right" class="touch-btn">▶</button>
        </div>
        <button id="t-back" class="touch-btn">▼</button>
      </div>
      <div class="touch-actions">
        <button id="t-mine" class="touch-action-btn">MINE</button>
        <button id="t-place" class="touch-action-btn accent">PLACE</button>
      </div>
    </div>
  </div>

  <script src="app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        language: 'css',
        content: `* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  user-select: none;
  -webkit-user-select: none;
}

body {
  background: #09090b;
  color: #f4f4f5;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  overflow: hidden;
  height: 100vh;
  width: 100vw;
}

#game-container {
  position: relative;
  width: 100%;
  height: 100%;
}

canvas#world-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: crosshair;
}

/* Minimal HUD */
.hud-top {
  position: absolute;
  top: 14px;
  left: 14px;
  right: 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  pointer-events: none;
  z-index: 10;
}

.hud-group {
  display: flex;
  align-items: center;
  gap: 8px;
  pointer-events: auto;
}

.hud-card {
  background: rgba(15, 15, 18, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  padding: 6px 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}

.hud-label {
  color: #71717a;
  font-weight: 600;
  font-size: 10px;
  letter-spacing: 0.5px;
}

.hud-val {
  color: #f4f4f5;
  font-weight: 700;
}

.hp-track {
  width: 72px;
  height: 7px;
  background: #27272a;
  border-radius: 4px;
  overflow: hidden;
}

.hp-fill {
  width: 100%;
  height: 100%;
  background: #ef4444;
  transition: width 0.15s ease-out;
}

.hud-btn {
  background: rgba(15, 15, 18, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #f4f4f5;
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background 0.15s;
}

.hud-btn:hover {
  background: #27272a;
}

.crosshair {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  font-size: 20px;
  font-weight: 300;
  font-family: monospace;
  color: rgba(255, 255, 255, 0.85);
  pointer-events: none;
  z-index: 10;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
}

.hint-toast {
  position: absolute;
  top: 56px;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(15, 15, 18, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.1);
  padding: 5px 14px;
  border-radius: 6px;
  font-size: 11px;
  color: #a1a1aa;
  pointer-events: none;
  z-index: 10;
  white-space: nowrap;
}

/* Minimal Hotbar */
.hud-bottom {
  position: absolute;
  bottom: 14px;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  z-index: 10;
}

.hotbar {
  display: flex;
  gap: 6px;
  background: rgba(15, 15, 18, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.14);
  padding: 6px;
  border-radius: 10px;
}

.slot {
  width: 48px;
  height: 48px;
  background: #18181b;
  border: 1.5px solid rgba(255, 255, 255, 0.1);
  border-radius: 7px;
  position: relative;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  transition: border-color 0.15s, background 0.15s;
}

.slot.active {
  border-color: #8b5cf6;
  background: #221c35;
}

.slot-num {
  position: absolute;
  top: 2px;
  left: 4px;
  font-size: 9px;
  font-family: ui-monospace, monospace;
  color: #71717a;
}

.slot-count {
  position: absolute;
  bottom: 2px;
  right: 4px;
  font-size: 10px;
  font-family: ui-monospace, monospace;
  color: #f4f4f5;
  font-weight: 700;
}

.slot-icon {
  width: 22px;
  height: 22px;
  border-radius: 3px;
  border: 1px solid rgba(0, 0, 0, 0.35);
}

/* Touch controls for mobile */
.touch-bar {
  display: none;
  position: absolute;
  bottom: 74px;
  left: 14px;
  right: 14px;
  justify-content: space-between;
  align-items: flex-end;
  pointer-events: none;
  z-index: 10;
}

@media (max-width: 768px), (pointer: coarse) {
  .touch-bar {
    display: flex;
  }
}

.touch-dpad, .touch-actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  pointer-events: auto;
}

.dpad-row {
  display: flex;
  gap: 4px;
}

.touch-btn {
  background: rgba(24, 24, 27, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #f4f4f5;
  min-width: 44px;
  height: 40px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.jump-btn {
  background: #27272a;
}

.touch-action-btn {
  background: #27272a;
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #f4f4f5;
  width: 64px;
  height: 42px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.touch-action-btn.accent {
  background: #7c3aed;
  border-color: #8b5cf6;
}`,
      },
      {
        path: 'app.js',
        language: 'javascript',
        content: `(() => {
  // --- Procedural Web Audio Engine ---
  let audioCtx = null;
  let isMuted = false;

  function initAudio() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) audioCtx = new AudioContextClass();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  function playBreakSound() {
    if (isMuted || !audioCtx) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(45, audioCtx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.09);
    } catch (_) {}
  }

  function playPlaceSound() {
    if (isMuted || !audioCtx) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(110, audioCtx.currentTime + 0.07);
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.07);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.08);
    } catch (_) {}
  }

  function playJumpSound() {
    if (isMuted || !audioCtx) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(320, audioCtx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.13);
    } catch (_) {}
  }

  function playHurtSound() {
    if (isMuted || !audioCtx) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(180, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(70, audioCtx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.22, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.14);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.15);
    } catch (_) {}
  }

  // --- Three.js Setup ---
  const canvas = document.getElementById('world-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x38bdf8);
  scene.fog = new THREE.Fog(0x38bdf8, 22, 48);

  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 100);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.55);
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight(0xfffbeb, 0.85);
  sunLight.position.set(20, 40, 15);
  scene.add(sunLight);

  // --- Procedural Voxel Texture Generation ---
  function makeVoxelTexture(primaryHex, detailHex, pattern) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    ctx.fillStyle = primaryHex;
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = detailHex;

    if (pattern === 'grass') {
      for (let x = 0; x < 16; x += 2) {
        for (let y = 0; y < 16; y += 2) {
          if ((x + y * 3) % 4 === 0) ctx.fillRect(x, y, 1, 1);
        }
      }
    } else if (pattern === 'stone') {
      for (let i = 0; i < 24; i++) {
        const rx = (i * 7) % 16;
        const ry = (i * 11) % 16;
        ctx.fillRect(rx, ry, 1, 1);
      }
    } else if (pattern === 'wood') {
      for (let y = 0; y < 16; y++) {
        ctx.fillRect(4, y, 1, 1);
        ctx.fillRect(11, y, 1, 1);
      }
    } else if (pattern === 'leaves') {
      for (let x = 0; x < 16; x += 2) {
        for (let y = 0; y < 16; y += 2) {
          if ((x + y) % 3 === 0) ctx.fillRect(x, y, 2, 2);
        }
      }
    } else if (pattern === 'brick') {
      for (let y = 0; y < 16; y += 4) {
        ctx.fillRect(0, y, 16, 1);
      }
      ctx.fillRect(8, 0, 1, 4);
      ctx.fillRect(4, 4, 1, 4);
      ctx.fillRect(12, 4, 1, 4);
      ctx.fillRect(8, 8, 1, 4);
      ctx.fillRect(4, 12, 1, 4);
      ctx.fillRect(12, 12, 1, 4);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    return tex;
  }

  const BLOCK_TYPES = [
    { id: 1, name: 'Grass', color: '#22c55e', count: 32, tex: makeVoxelTexture('#22c55e', '#15803d', 'grass') },
    { id: 2, name: 'Stone', color: '#71717a', count: 24, tex: makeVoxelTexture('#71717a', '#3f3f46', 'stone') },
    { id: 3, name: 'Wood', color: '#b45309', count: 18, tex: makeVoxelTexture('#b45309', '#78350f', 'wood') },
    { id: 4, name: 'Leaves', color: '#16a34a', count: 20, tex: makeVoxelTexture('#16a34a', '#14532d', 'leaves') },
    { id: 5, name: 'Brick', color: '#dc2626', count: 16, tex: makeVoxelTexture('#dc2626', '#7f1d1d', 'brick') },
  ];

  const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  const materials = {};
  BLOCK_TYPES.forEach(b => {
    materials[b.id] = new THREE.MeshLambertMaterial({ map: b.tex });
  });

  const world = new Map();
  function blockKey(x, y, z) { return \`\${x},\${y},\${z}\`; }

  function addBlock(x, y, z, typeId) {
    const k = blockKey(x, y, z);
    if (world.has(k)) return;
    const mat = materials[typeId] || materials[1];
    const mesh = new THREE.Mesh(boxGeometry, mat);
    mesh.position.set(x, y, z);
    mesh.userData = { x, y, z, typeId };
    scene.add(mesh);
    world.set(k, { typeId, mesh });
  }

  function removeBlock(x, y, z) {
    const k = blockKey(x, y, z);
    const item = world.get(k);
    if (!item) return null;
    scene.remove(item.mesh);
    world.delete(k);
    return item.typeId;
  }

  function buildTerrain() {
    const saved = localStorage.getItem('lurk_voxel_save');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        parsed.forEach(p => addBlock(p.x, p.y, p.z, p.typeId));
        return;
      } catch (_) {}
    }

    const RADIUS = 11;
    for (let x = -RADIUS; x <= RADIUS; x++) {
      for (let z = -RADIUS; z <= RADIUS; z++) {
        const height = Math.floor(Math.sin(x * 0.28) * 1.5 + Math.cos(z * 0.28) * 1.5);
        addBlock(x, height, z, 1);
        addBlock(x, height - 1, z, 2);
        addBlock(x, height - 2, z, 2);

        if ((x === -4 && z === 3) || (x === 5 && z === -4) || (x === -2 && z === -6)) {
          for (let ty = 1; ty <= 3; ty++) {
            addBlock(x, height + ty, z, 3);
          }
          for (let lx = -1; lx <= 1; lx++) {
            for (let lz = -1; lz <= 1; lz++) {
              addBlock(x + lx, height + 4, z + lz, 4);
              if (Math.abs(lx) + Math.abs(lz) <= 1) {
                addBlock(x + lx, height + 5, z + lz, 4);
              }
            }
          }
        }
      }
    }
  }
  buildTerrain();

  const outlineGeo = new THREE.EdgesGeometry(boxGeometry);
  const outlineMat = new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 2 });
  const highlightBox = new THREE.LineSegments(outlineGeo, outlineMat);
  highlightBox.visible = false;
  scene.add(highlightBox);

  const slimeGroup = new THREE.Group();
  const slimeMat = new THREE.MeshLambertMaterial({ color: 0x8b5cf6 });
  const slimeBody = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), slimeMat);
  slimeGroup.add(slimeBody);

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x111115 });
  const leftEye = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.05), eyeMat);
  leftEye.position.set(-0.2, 0.1, 0.41);
  const leftPupil = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), pupilMat);
  leftPupil.position.set(-0.2, 0.1, 0.42);
  const rightEye = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.05), eyeMat);
  rightEye.position.set(0.2, 0.1, 0.41);
  const rightPupil = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), pupilMat);
  rightPupil.position.set(0.2, 0.1, 0.42);
  slimeGroup.add(leftEye, leftPupil, rightEye, rightPupil);

  slimeGroup.position.set(3, 2, 3);
  scene.add(slimeGroup);
  let slimeHopTimer = 0;
  let slimeVelY = 0;

  const player = {
    x: 0,
    y: 4.5,
    z: 5,
    yaw: 0,
    pitch: -0.15,
    speed: 5.2,
    vy: 0,
    onGround: false,
    hp: 100,
  };

  let selectedSlot = 0;
  const keys = {};

  const raycaster = new THREE.Raycaster();
  let currentTarget = null;

  const hotbarEl = document.getElementById('hotbar');
  function renderHotbar() {
    hotbarEl.innerHTML = '';
    BLOCK_TYPES.forEach((b, idx) => {
      const slot = document.createElement('div');
      slot.className = 'slot' + (idx === selectedSlot ? ' active' : '');
      slot.innerHTML = \`
        <span class="slot-num">\${idx + 1}</span>
        <div class="slot-icon" style="background:\${b.color}"></div>
        <span class="slot-count">\${b.count}</span>
      \`;
      slot.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedSlot = idx;
        renderHotbar();
      });
      hotbarEl.appendChild(slot);
    });
  }
  renderHotbar();

  let isPointerLocked = false;
  let isMouseDown = false;
  let lastMouseX = 0;
  let lastMouseY = 0;

  canvas.addEventListener('click', () => {
    initAudio();
    if (canvas.requestPointerLock) {
      canvas.requestPointerLock();
    }
  });

  document.addEventListener('pointerlockchange', () => {
    isPointerLocked = document.pointerLockElement === canvas;
  });

  window.addEventListener('mousemove', (e) => {
    if (isPointerLocked) {
      player.yaw -= e.movementX * 0.0024;
      player.pitch = Math.max(-1.4, Math.min(1.4, player.pitch - e.movementY * 0.0024));
    } else if (isMouseDown) {
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      player.yaw -= dx * 0.0035;
      player.pitch = Math.max(-1.4, Math.min(1.4, player.pitch - dy * 0.0035));
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    }
  });

  canvas.addEventListener('mousedown', (e) => {
    initAudio();
    if (!isPointerLocked) {
      isMouseDown = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    }
  });

  window.addEventListener('mouseup', () => {
    isMouseDown = false;
  });

  function triggerMine() {
    initAudio();
    if (!currentTarget) return;
    const { blockPos } = currentTarget;
    const minedId = removeBlock(blockPos.x, blockPos.y, blockPos.z);
    if (minedId) {
      playBreakSound();
      const bData = BLOCK_TYPES.find(b => b.id === minedId);
      if (bData) bData.count++;
      renderHotbar();
    }
  }

  function triggerPlace() {
    initAudio();
    if (!currentTarget) return;
    const { blockPos, normal } = currentTarget;
    const px = blockPos.x + normal.x;
    const py = blockPos.y + normal.y;
    const pz = blockPos.z + normal.z;

    const distToPlayer = Math.hypot(px - player.x, py - (player.y - 0.7), pz - player.z);
    if (distToPlayer < 0.85) return;

    const bData = BLOCK_TYPES[selectedSlot];
    if (bData && bData.count > 0) {
      addBlock(px, py, pz, bData.id);
      bData.count--;
      playPlaceSound();
      renderHotbar();
    }
  }

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    triggerPlace();
  });

  canvas.addEventListener('mousedown', (e) => {
    if (isPointerLocked) {
      if (e.button === 0) triggerMine();
      else if (e.button === 2) triggerPlace();
    }
  });

  window.addEventListener('keydown', (e) => {
    initAudio();
    keys[e.code] = true;

    if (e.key >= '1' && e.key <= '5') {
      selectedSlot = parseInt(e.key) - 1;
      renderHotbar();
    }
    if (e.code === 'KeyQ') triggerMine();
    if (e.code === 'KeyE') triggerPlace();
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  const touchMap = {
    't-fwd': 'KeyW',
    't-back': 'KeyS',
    't-left': 'KeyA',
    't-right': 'KeyD',
    't-jump': 'Space',
  };
  Object.keys(touchMap).forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const code = touchMap[id];
    el.addEventListener('touchstart', (e) => { e.preventDefault(); initAudio(); keys[code] = true; });
    el.addEventListener('touchend', (e) => { e.preventDefault(); keys[code] = false; });
  });

  const tMine = document.getElementById('t-mine');
  if (tMine) tMine.addEventListener('click', () => { triggerMine(); });
  const tPlace = document.getElementById('t-place');
  if (tPlace) tPlace.addEventListener('click', () => { triggerPlace(); });

  const soundBtn = document.getElementById('sound-btn');
  if (soundBtn) {
    soundBtn.addEventListener('click', () => {
      initAudio();
      isMuted = !isMuted;
      soundBtn.textContent = isMuted ? '🔇' : '🔊';
    });
  }

  const saveBtn = document.getElementById('save-btn');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      const list = [];
      world.forEach(v => {
        list.push({ x: v.mesh.position.x, y: v.mesh.position.y, z: v.mesh.position.z, typeId: v.typeId });
      });
      localStorage.setItem('lurk_voxel_save', JSON.stringify(list));
      saveBtn.textContent = '✓ Saved!';
      setTimeout(() => { saveBtn.textContent = '💾 Save'; }, 1600);
    });
  }

  let timeOfDay = 0.35;
  const timeValEl = document.getElementById('time-val');
  const hpBarEl = document.getElementById('hp-bar');
  const hpNumEl = document.getElementById('hp-num');

  let lastTime = performance.now();

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    timeOfDay = (timeOfDay + dt * 0.006) % 1;
    const hours = Math.floor(timeOfDay * 24);
    const mins = Math.floor((timeOfDay * 24 - hours) * 60);
    if (timeValEl) timeValEl.textContent = \`Day 1 · \${String(hours).padStart(2, '0')}:\${String(mins).padStart(2, '0')}\`;

    const sunAngle = timeOfDay * Math.PI * 2 - Math.PI / 2;
    sunLight.position.set(Math.cos(sunAngle) * 35, Math.sin(sunAngle) * 35, 12);
    const isDay = Math.sin(sunAngle) > 0;
    const dayFactor = Math.max(0.12, Math.sin(sunAngle));

    if (isDay) {
      scene.background.set(0x38bdf8);
      scene.fog.color.set(0x38bdf8);
      ambientLight.intensity = 0.45 + dayFactor * 0.3;
      sunLight.intensity = dayFactor * 0.85;
    } else {
      scene.background.set(0x090d16);
      scene.fog.color.set(0x090d16);
      ambientLight.intensity = 0.18;
      sunLight.intensity = 0.05;
    }

    if (keys['ArrowLeft']) player.yaw += 1.8 * dt;
    if (keys['ArrowRight']) player.yaw -= 1.8 * dt;
    if (keys['ArrowUp']) player.pitch = Math.min(1.4, player.pitch + 1.4 * dt);
    if (keys['ArrowDown']) player.pitch = Math.max(-1.4, player.pitch - 1.4 * dt);

    let moveFwd = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
    let moveSide = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0);

    if (moveFwd !== 0 || moveSide !== 0) {
      const len = Math.hypot(moveFwd, moveSide);
      moveFwd /= len;
      moveSide /= len;
      const sin = Math.sin(player.yaw);
      const cos = Math.cos(player.yaw);

      const dx = (-sin * moveFwd + cos * moveSide) * player.speed * dt;
      const dz = (-cos * moveFwd - sin * moveSide) * player.speed * dt;

      const targetX = player.x + dx;
      const targetZ = player.z + dz;
      const checkBlock = world.get(blockKey(Math.round(targetX), Math.floor(player.y - 0.5), Math.round(targetZ)));
      if (!checkBlock) {
        player.x = targetX;
        player.z = targetZ;
      }
    }

    if (keys['Space'] && player.onGround) {
      player.vy = 6.4;
      player.onGround = false;
      playJumpSound();
    }

    player.vy -= 16.5 * dt;
    player.y += player.vy * dt;

    const gx = Math.round(player.x);
    const gz = Math.round(player.z);
    let topBlockY = -10;
    for (let checkY = Math.ceil(player.y); checkY >= -10; checkY--) {
      if (world.has(blockKey(gx, checkY, gz))) {
        topBlockY = checkY;
        break;
      }
    }

    const groundLevel = topBlockY + 1.8;
    if (player.y <= groundLevel) {
      player.y = groundLevel;
      player.vy = 0;
      player.onGround = true;
    }

    camera.position.set(player.x, player.y, player.z);
    const euler = new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler);

    raycaster.setFromCamera({ x: 0, y: 0 }, camera);
    const meshes = Array.from(world.values()).map(v => v.mesh);
    const intersects = raycaster.intersectObjects(meshes, false);

    if (intersects.length > 0 && intersects[0].distance < 6.5) {
      const hit = intersects[0];
      const pos = hit.object.position;
      highlightBox.position.copy(pos);
      highlightBox.visible = true;
      currentTarget = {
        blockPos: { x: pos.x, y: pos.y, z: pos.z },
        normal: hit.face.normal,
      };
    } else {
      highlightBox.visible = false;
      currentTarget = null;
    }

    slimeHopTimer += dt;
    if (slimeHopTimer > 1.8) {
      slimeHopTimer = 0;
      slimeVelY = 4.2;
    }
    slimeVelY -= 14 * dt;
    slimeGroup.position.y += slimeVelY * dt;
    if (slimeGroup.position.y < 1.4) {
      slimeGroup.position.y = 1.4;
      slimeVelY = 0;
    }

    const sDx = player.x - slimeGroup.position.x;
    const sDz = player.z - slimeGroup.position.z;
    const sDist = Math.hypot(sDx, sDz) || 1;
    if (sDist > 0.8 && sDist < 12) {
      slimeGroup.position.x += (sDx / sDist) * 1.2 * dt;
      slimeGroup.position.z += (sDz / sDist) * 1.2 * dt;
      slimeGroup.lookAt(player.x, slimeGroup.position.y, player.z);
    }

    if (sDist < 1.1) {
      player.hp = Math.max(10, player.hp - 10 * dt);
      if (hpBarEl) hpBarEl.style.width = player.hp + '%';
      if (hpNumEl) hpNumEl.textContent = Math.round(player.hp);
      if (Math.random() < 0.05) playHurtSound();
    }

    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
})();
`,
      },
      {
        path: 'README.md',
        language: 'markdown',
        content: `# Voxel Craft 3D Survival\n\nFull 3D first-person voxel survival sandbox powered by Three.js and procedural Web Audio.\n\n### Controls\n- **Click Canvas**: Lock mouse view\n- **WASD / Arrows**: Move player\n- **Space**: Jump\n- **Left-Click / Q**: Mine targeted block\n- **Right-Click / E**: Place selected block\n- **1-5**: Select Hotbar Slot\n- **💾 Save**: Persist world to local storage`,
      },
    ],
  },
  {
    id: 'racing-3d',
    name: 'Horizon Apex 3D Racer',
    type: '3D Game',
    prompt: 'Make a 3D racing game.',
    summary: 'High-speed 3D perspective highway outrun racing game with curved road segments, rival AI drivers, nitro boost gauge, and live lap telemetry.',
    keywords: ['3d racing', 'racing', 'car', 'driving', 'race', 'outrun', '3d game', 'speed'],
    todos: [
      'Create 3D perspective road projection engine',
      'Build highway curves and horizon scenery',
      'Implement player sports car physics and steering',
      'Add Nitro boost system and speedometer HUD',
      'Spawn rival AI traffic vehicles',
      'Add collision slowdown and off-road rumble',
      'Implement mobile touch steering controls',
      'Test 60fps frame pacing and launch preview',
    ],
    suggestions: [
      'Make the player move faster',
      'Add a pause menu',
      'Make the buttons green',
      'Add a leaderboard',
    ],
    files: [
      {
        path: 'index.html',
        language: 'html',
        content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Apex Horizon 3D — Full 3D Synth Racer</title>
  <link rel="stylesheet" href="styles.css" />
  <script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
</head>
<body>
  <div id="game-container">
    <canvas id="race-canvas"></canvas>

    <header class="hud-top">
      <div class="hud-group">
        <div class="hud-chip">
          <span class="hud-label">SPEED</span>
          <span id="speed-val" class="hud-value">0</span>
          <span class="hud-unit">KM/H</span>
        </div>
        <div class="hud-chip">
          <span class="hud-label">DISTANCE</span>
          <span id="distance-val" class="hud-value">0</span>
          <span class="hud-unit">M</span>
        </div>
      </div>

      <div class="hud-group">
        <div class="hud-chip nitro-chip">
          <span class="hud-label">NITRO</span>
          <div class="nitro-track"><div id="nitro-bar" class="nitro-fill"></div></div>
        </div>
        <button id="mute-btn" class="hud-btn" type="button" aria-label="Toggle Sound">🔊</button>
        <button id="pause-btn" class="hud-btn" type="button" aria-label="Pause Game">⏸</button>
      </div>
    </header>

    <div id="start-modal" class="overlay-modal">
      <div class="modal-card">
        <h1 class="game-title">APEX HORIZON 3D</h1>
        <p class="game-subtitle">Full 3D Cyber Highway Racer</p>
        <div class="controls-guide">
          <div><kbd>A</kbd> / <kbd>D</kbd> or <kbd>◀</kbd> <kbd>▶</kbd> Steer</div>
          <div><kbd>W</kbd> / <kbd>▲</kbd> Accelerate · <kbd>S</kbd> / <kbd>▼</kbd> Brake</div>
          <div><kbd>Shift</kbd> or <kbd>Space</kbd> Nitro Boost</div>
        </div>
        <div class="high-score-line">Best Distance: <strong id="best-dist-label">0 M</strong></div>
        <button id="start-btn" class="primary-btn" type="button">START RACE</button>
      </div>
    </div>

    <div id="pause-modal" class="overlay-modal hidden">
      <div class="modal-card">
        <h2 style="font-size:20px; font-weight:700; margin-bottom:16px;">RACE PAUSED</h2>
        <button id="resume-btn" class="primary-btn" type="button">RESUME</button>
        <button id="restart-pause-btn" class="secondary-btn" type="button">RESTART</button>
      </div>
    </div>

    <div id="gameover-modal" class="overlay-modal hidden">
      <div class="modal-card">
        <h2 style="font-size:20px; font-weight:700; margin-bottom:8px;">RACE FINISHED</h2>
        <div class="results-grid">
          <div><span style="color:#a1a1aa; font-size:11px; display:block;">Distance</span> <strong id="final-dist" style="font-size:16px;">0 M</strong></div>
          <div><span style="color:#a1a1aa; font-size:11px; display:block;">Top Speed</span> <strong id="final-speed" style="font-size:16px;">0 KM/H</strong></div>
        </div>
        <button id="restart-btn" class="primary-btn" type="button">RACE AGAIN</button>
      </div>
    </div>

    <div class="touch-controls">
      <div class="touch-cluster">
        <button id="touch-left" class="touch-button" type="button">◀</button>
        <button id="touch-right" class="touch-button" type="button">▶</button>
      </div>
      <div class="touch-cluster">
        <button id="touch-brake" class="touch-button brake-btn" type="button">BRAKE</button>
        <button id="touch-nitro" class="touch-button nitro-btn" type="button">NITRO ⚡</button>
      </div>
    </div>
  </div>
  <script src="app.js"></script>
</body>
</html>`,
      },
      {
        path: 'styles.css',
        language: 'css',
        content: `:root {
  --bg: #09090b;
  --surface: #121217;
  --border: rgba(255, 255, 255, 0.12);
  --text: #f4f4f5;
  --muted: #a1a1aa;
  --accent: #8b5cf6;
  --accent-light: #a78bfa;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  user-select: none;
  -webkit-user-select: none;
}

body {
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  overflow: hidden;
  height: 100vh;
  width: 100vw;
}

#game-container {
  position: relative;
  width: 100%;
  height: 100%;
}

#race-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.hud-top {
  position: absolute;
  top: 14px;
  left: 14px;
  right: 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  pointer-events: none;
  z-index: 10;
}

.hud-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.hud-chip {
  background: rgba(18, 18, 23, 0.88);
  border: 1px solid var(--border);
  padding: 6px 12px;
  border-radius: 8px;
  display: flex;
  align-items: baseline;
  gap: 6px;
  backdrop-filter: blur(8px);
}

.hud-label {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.05em;
  color: var(--muted);
}

.hud-value {
  font-size: 18px;
  font-weight: 700;
  color: #fff;
  font-family: monospace;
}

.hud-unit {
  font-size: 10px;
  color: var(--muted);
}

.nitro-chip {
  align-items: center;
  gap: 8px;
}

.nitro-track {
  width: 90px;
  height: 8px;
  background: #27272a;
  border-radius: 4px;
  overflow: hidden;
}

.nitro-fill {
  width: 100%;
  height: 100%;
  background: var(--accent);
  transition: width 0.08s linear;
}

.hud-btn {
  background: rgba(18, 18, 23, 0.88);
  border: 1px solid var(--border);
  color: var(--text);
  width: 34px;
  height: 34px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  pointer-events: auto;
  font-size: 14px;
  transition: background 0.15s;
}

.hud-btn:hover {
  background: #27272a;
}

.overlay-modal {
  position: absolute;
  inset: 0;
  background: rgba(9, 9, 11, 0.82);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 20;
}

.overlay-modal.hidden {
  display: none !important;
}

.modal-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 28px 32px;
  max-width: 420px;
  width: 90%;
  text-align: center;
}

.game-title {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #fff;
  margin-bottom: 4px;
}

.game-subtitle {
  font-size: 12px;
  color: var(--muted);
  margin-bottom: 20px;
}

.controls-guide {
  background: #18181b;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  margin-bottom: 18px;
  font-size: 12px;
  color: var(--muted);
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-align: left;
}

.controls-guide kbd {
  background: #27272a;
  color: #fafafa;
  padding: 2px 6px;
  border-radius: 4px;
  font-family: monospace;
  font-size: 11px;
}

.high-score-line {
  font-size: 12px;
  color: var(--muted);
  margin-bottom: 20px;
}

.primary-btn {
  background: var(--accent);
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 12px 24px;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.04em;
  cursor: pointer;
  width: 100%;
  transition: background 0.15s;
}

.primary-btn:hover {
  background: var(--accent-light);
}

.secondary-btn {
  background: transparent;
  color: var(--muted);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 20px;
  font-size: 12px;
  cursor: pointer;
  width: 100%;
  margin-top: 8px;
}

.secondary-btn:hover {
  color: #fff;
  border-color: #52525b;
}

.results-grid {
  display: flex;
  justify-content: space-around;
  margin: 16px 0 24px;
  font-size: 13px;
}

.touch-controls {
  position: absolute;
  bottom: 20px;
  left: 20px;
  right: 20px;
  display: flex;
  justify-content: space-between;
  pointer-events: none;
  z-index: 10;
}

.touch-cluster {
  display: flex;
  gap: 10px;
  pointer-events: auto;
}

.touch-button {
  background: rgba(18, 18, 23, 0.88);
  border: 1px solid var(--border);
  color: #fff;
  width: 58px;
  height: 58px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 18px;
  cursor: pointer;
  touch-action: manipulation;
  backdrop-filter: blur(4px);
}

.touch-button:active {
  background: #27272a;
}

.nitro-btn {
  width: 82px;
  font-size: 11px;
  background: rgba(139, 92, 246, 0.85);
  border-color: var(--accent);
}

.brake-btn {
  width: 70px;
  font-size: 11px;
}

@media (min-width: 900px) {
  .touch-controls {
    display: none;
  }
}`,
      },
      {
        path: 'app.js',
        language: 'javascript',
        content: `// ============================================================================
// APEX HORIZON 3D — FULL 3D SYNTH RACER (THREE.JS + PROCEDURAL WEB AUDIO)
// ============================================================================
(function() {
  const canvas = document.getElementById('race-canvas');
  const speedEl = document.getElementById('speed-val');
  const distEl = document.getElementById('distance-val');
  const nitroEl = document.getElementById('nitro-bar');
  const startModal = document.getElementById('start-modal');
  const pauseModal = document.getElementById('pause-modal');
  const gameoverModal = document.getElementById('gameover-modal');
  const bestDistLabel = document.getElementById('best-dist-label');
  const finalDist = document.getElementById('final-dist');
  const finalSpeed = document.getElementById('final-speed');
  const muteBtn = document.getElementById('mute-btn');
  const pauseBtn = document.getElementById('pause-btn');

  let gameState = 'ready'; // 'ready' | 'playing' | 'paused' | 'gameover'
  let isMuted = localStorage.getItem('apex_muted') === 'true';
  let bestDistance = parseInt(localStorage.getItem('apex_best_dist') || '0', 10);
  bestDistLabel.textContent = bestDistance + ' M';
  updateMuteUi();

  // 1. PROCEDURAL WEB AUDIO ENGINE
  let audioCtx = null;
  let engineOsc = null;
  let engineGain = null;
  let musicGain = null;
  let arpeggioStep = 0;
  let nextNoteTime = 0;
  const synthScale = [130.81, 146.83, 155.56, 174.61, 196.0, 220.0, 233.08, 261.63];

  function initAudio() {
    if (audioCtx) return;
    try {
      const AudioClass = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioClass();

      // Engine drone
      engineOsc = audioCtx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.setValueAtTime(65, audioCtx.currentTime);

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(450, audioCtx.currentTime);

      engineGain = audioCtx.createGain();
      engineGain.gain.setValueAtTime(isMuted ? 0 : 0.08, audioCtx.currentTime);

      engineOsc.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(audioCtx.destination);
      engineOsc.start();

      musicGain = audioCtx.createGain();
      musicGain.gain.setValueAtTime(isMuted ? 0 : 0.05, audioCtx.currentTime);
      musicGain.connect(audioCtx.destination);
    } catch (e) {
      console.warn('Web Audio not supported:', e);
    }
  }

  function playCrashSound() {
    if (!audioCtx || isMuted) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(30, audioCtx.currentTime + 0.35);
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.36);
    } catch (e) {}
  }

  function playNitroSound() {
    if (!audioCtx || isMuted) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(80, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(320, audioCtx.currentTime + 0.25);
      gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.3);
    } catch (e) {}
  }

  function updateMuteUi() {
    muteBtn.textContent = isMuted ? '🔇' : '🔊';
    if (engineGain && audioCtx) {
      engineGain.gain.setValueAtTime(isMuted ? 0 : 0.08, audioCtx.currentTime);
    }
    if (musicGain && audioCtx) {
      musicGain.gain.setValueAtTime(isMuted ? 0 : 0.05, audioCtx.currentTime);
    }
  }

  muteBtn.addEventListener('click', () => {
    isMuted = !isMuted;
    localStorage.setItem('apex_muted', String(isMuted));
    updateMuteUi();
  });

  // 2. THREE.JS 3D WORLD SETUP
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x09090f);
  scene.fog = new THREE.FogExp2(0x09090f, 0.009);

  const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 800);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  // Lighting
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.55);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0xa78bfa, 0.85);
  dirLight.position.set(0, 40, 20);
  scene.add(dirLight);

  // 3. TRACK & ENVIRONMENT (Dynamic continuous curved highway)
  const TRACK_WIDTH = 24;
  const SEGMENT_COUNT = 30;
  const SEGMENT_LENGTH = 35;
  const trackGroup = new THREE.Group();
  scene.add(trackGroup);

  const roadMaterial = new THREE.MeshStandardMaterial({ color: 0x141418, roughness: 0.8 });
  const curbMaterial = new THREE.MeshBasicMaterial({ color: 0x7c3aed });
  const lineMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const archMaterial = new THREE.MeshBasicMaterial({ color: 0xa855f7 });

  const segments = [];
  for (let i = 0; i < SEGMENT_COUNT; i++) {
    const segGroup = new THREE.Group();
    // Asphalt road surface
    const roadGeom = new THREE.PlaneGeometry(TRACK_WIDTH, SEGMENT_LENGTH);
    roadGeom.rotateX(-Math.PI / 2);
    const roadMesh = new THREE.Mesh(roadGeom, roadMaterial);
    segGroup.add(roadMesh);

    // Glowing left/right curbs
    const curbGeom = new THREE.BoxGeometry(0.8, 0.3, SEGMENT_LENGTH);
    const curbL = new THREE.Mesh(curbGeom, curbMaterial);
    curbL.position.set(-TRACK_WIDTH / 2, 0.15, 0);
    const curbR = new THREE.Mesh(curbGeom, curbMaterial);
    curbR.position.set(TRACK_WIDTH / 2, 0.15, 0);
    segGroup.add(curbL);
    segGroup.add(curbR);

    // Dashed center line
    if (i % 2 === 0) {
      const lineGeom = new THREE.PlaneGeometry(0.4, SEGMENT_LENGTH * 0.6);
      lineGeom.rotateX(-Math.PI / 2);
      const lineMesh = new THREE.Mesh(lineGeom, lineMaterial);
      lineMesh.position.y = 0.02;
      segGroup.add(lineMesh);
    }

    // Overhead cyber arch every 6 segments
    if (i % 6 === 0) {
      const archGeom = new THREE.BoxGeometry(TRACK_WIDTH + 2, 0.6, 0.6);
      const archMesh = new THREE.Mesh(archGeom, archMaterial);
      archMesh.position.set(0, 7.5, 0);
      segGroup.add(archMesh);
    }

    segGroup.position.z = -i * SEGMENT_LENGTH;
    trackGroup.add(segGroup);
    segments.push({ group: segGroup, index: i });
  }

  // 4. 3D SPORTS CAR MODEL
  function buildCarMesh(bodyColorHex) {
    const car = new THREE.Group();

    // Main chassis
    const bodyGeom = new THREE.BoxGeometry(2.4, 0.65, 4.6);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: bodyColorHex,
      metalness: 0.6,
      roughness: 0.3,
    });
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    body.position.y = 0.55;
    car.add(body);

    // Cabin glass canopy
    const cabinGeom = new THREE.BoxGeometry(1.9, 0.65, 2.2);
    const cabinMat = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.1,
      metalness: 0.9,
    });
    const cabin = new THREE.Mesh(cabinGeom, cabinMat);
    cabin.position.set(0, 1.1, -0.2);
    car.add(cabin);

    // Rear wing spoiler
    const wingGeom = new THREE.BoxGeometry(2.4, 0.1, 0.6);
    const wing = new THREE.Mesh(wingGeom, bodyMat);
    wing.position.set(0, 1.25, 1.9);
    car.add(wing);

    // Headlights
    const lightGeom = new THREE.BoxGeometry(0.5, 0.15, 0.1);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const headL = new THREE.Mesh(lightGeom, lightMat);
    headL.position.set(-0.85, 0.6, -2.32);
    const headR = new THREE.Mesh(lightGeom, lightMat);
    headR.position.set(0.85, 0.6, -2.32);
    car.add(headL);
    car.add(headR);

    // Red tail lights
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const tailL = new THREE.Mesh(lightGeom, tailMat);
    tailL.position.set(-0.85, 0.6, 2.32);
    const tailR = new THREE.Mesh(lightGeom, tailMat);
    tailR.position.set(0.85, 0.6, 2.32);
    car.add(tailL);
    car.add(tailR);

    // 4 Wheels
    const wheelGeom = new THREE.CylinderGeometry(0.42, 0.42, 0.35, 16);
    wheelGeom.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.9 });
    const wheels = [];
    const positions = [
      [-1.3, 0.42, -1.4],
      [1.3, 0.42, -1.4],
      [-1.3, 0.42, 1.4],
      [1.3, 0.42, 1.4],
    ];
    positions.forEach(([wx, wy, wz]) => {
      const wheel = new THREE.Mesh(wheelGeom, wheelMat);
      wheel.position.set(wx, wy, wz);
      car.add(wheel);
      wheels.push(wheel);
    });

    return { group: car, wheels };
  }

  const playerCarData = buildCarMesh(0x8b5cf6);
  scene.add(playerCarData.group);
  playerCarData.group.position.set(0, 0, 0);

  // 5. 3D RIVALS
  const rivals = [
    { ...buildCarMesh(0xec4899), x: -4, z: -100, speed: 180, laneTarget: -5 },
    { ...buildCarMesh(0x06b6d4), x: 3, z: -180, speed: 195, laneTarget: 4 },
    { ...buildCarMesh(0xf59e0b), x: 0, z: -270, speed: 170, laneTarget: 0 },
    { ...buildCarMesh(0x10b981), x: -6, z: -360, speed: 210, laneTarget: -6 },
  ];
  rivals.forEach((r) => scene.add(r.group));

  // 6. SPEED LINES PARTICLES
  const lineCount = 140;
  const lineGeom = new THREE.BufferGeometry();
  const linePositions = new Float32Array(lineCount * 6);
  for (let i = 0; i < lineCount; i++) {
    const rx = (Math.random() - 0.5) * 45;
    const ry = Math.random() * 12 + 1;
    const rz = Math.random() * 120 - 60;
    linePositions[i * 6] = rx;
    linePositions[i * 6 + 1] = ry;
    linePositions[i * 6 + 2] = rz;
    linePositions[i * 6 + 3] = rx;
    linePositions[i * 6 + 4] = ry;
    linePositions[i * 6 + 5] = rz - 6;
  }
  lineGeom.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  const speedLinesMesh = new THREE.LineSegments(
    lineGeom,
    new THREE.LineBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.35 })
  );
  scene.add(speedLinesMesh);

  // 7. GAME STATE & INPUT
  let speed = 0;
  let maxSpeed = 295;
  let distance = 0;
  let nitro = 100;
  let carX = 0;
  let roadCurve = 0;
  let targetRoadCurve = 0;
  let curveTimer = 0;
  const keys = {};

  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
    if (e.code === 'KeyM') {
      isMuted = !isMuted;
      localStorage.setItem('apex_muted', String(isMuted));
      updateMuteUi();
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  function bindTouch(id, code) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); keys[code] = true; });
    el.addEventListener('pointerup', (e) => { e.preventDefault(); keys[code] = false; });
    el.addEventListener('pointerleave', (e) => { e.preventDefault(); keys[code] = false; });
  }
  bindTouch('touch-left', 'ArrowLeft');
  bindTouch('touch-right', 'ArrowRight');
  bindTouch('touch-brake', 'ArrowDown');
  bindTouch('touch-nitro', 'Space');

  function startGame() {
    initAudio();
    gameState = 'playing';
    startModal.classList.add('hidden');
    pauseModal.classList.add('hidden');
    gameoverModal.classList.add('hidden');
    speed = 90;
    distance = 0;
    nitro = 100;
    carX = 0;
    playerCarData.group.position.set(0, 0, 0);
  }

  function togglePause() {
    if (gameState === 'playing') {
      gameState = 'paused';
      pauseModal.classList.remove('hidden');
      if (engineGain) engineGain.gain.setValueAtTime(0, audioCtx.currentTime);
    } else if (gameState === 'paused') {
      gameState = 'playing';
      pauseModal.classList.add('hidden');
      updateMuteUi();
    }
  }

  function gameOver() {
    gameState = 'gameover';
    playCrashSound();
    if (engineGain) engineGain.gain.setValueAtTime(0, audioCtx.currentTime);
    finalDist.textContent = Math.floor(distance) + ' M';
    finalSpeed.textContent = Math.round(speed) + ' KM/H';
    if (distance > bestDistance) {
      bestDistance = Math.floor(distance);
      localStorage.setItem('apex_best_dist', String(bestDistance));
      bestDistLabel.textContent = bestDistance + ' M';
    }
    gameoverModal.classList.remove('hidden');
  }

  document.getElementById('start-btn').addEventListener('click', startGame);
  document.getElementById('resume-btn').addEventListener('click', togglePause);
  document.getElementById('restart-pause-btn').addEventListener('click', startGame);
  document.getElementById('restart-btn').addEventListener('click', startGame);
  pauseBtn.addEventListener('click', togglePause);

  // 8. GAME LOOP
  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.06, (now - lastTime) / 1000);
    lastTime = now;

    if (gameState !== 'playing') {
      renderer.render(scene, camera);
      return;
    }

    // Road curve progression
    curveTimer -= dt;
    if (curveTimer <= 0) {
      curveTimer = 3.5 + Math.random() * 4;
      targetRoadCurve = (Math.random() - 0.5) * 1.8;
    }
    roadCurve += (targetRoadCurve - roadCurve) * 0.8 * dt;

    // Controls & Physics
    const isAccelerating = keys['ArrowUp'] || keys['KeyW'] || !keys['ArrowDown'];
    const isBraking = keys['ArrowDown'] || keys['KeyS'];
    const isNitro = (keys['ShiftLeft'] || keys['ShiftRight'] || keys['Space']) && nitro > 1;

    let targetSpeed = 0;
    if (isAccelerating) {
      targetSpeed = isNitro ? maxSpeed * 1.35 : maxSpeed;
    }
    if (isBraking) {
      targetSpeed = Math.min(targetSpeed, 60);
    }

    if (isNitro) {
      nitro = Math.max(0, nitro - 26 * dt);
      playNitroSound();
    } else {
      nitro = Math.min(100, nitro + 9 * dt);
    }

    speed += (targetSpeed - speed) * 1.8 * dt;

    // Lateral Steering
    let steerDir = 0;
    if (keys['ArrowLeft'] || keys['KeyA']) steerDir -= 1;
    if (keys['ArrowRight'] || keys['KeyD']) steerDir += 1;

    carX += steerDir * 18 * dt;
    carX -= roadCurve * (speed / maxSpeed) * 14 * dt;
    carX = Math.max(-TRACK_WIDTH / 2 + 1.6, Math.min(TRACK_WIDTH / 2 - 1.6, carX));

    // Off-road penalty
    if (Math.abs(carX) > TRACK_WIDTH / 2 - 2.8) {
      speed *= (1 - 0.8 * dt);
    }

    distance += (speed * 0.278) * dt;

    // UI Updates
    speedEl.textContent = Math.round(speed);
    distEl.textContent = Math.floor(distance);
    nitroEl.style.width = Math.round(nitro) + '%';

    // Engine Audio Pitch
    if (engineOsc && audioCtx) {
      const pitch = 65 + (speed / maxSpeed) * 320;
      engineOsc.frequency.setValueAtTime(pitch, audioCtx.currentTime);
    }

    // Procedural Synth Music Step
    if (audioCtx && !isMuted && now >= nextNoteTime) {
      nextNoteTime = now + 180;
      arpeggioStep = (arpeggioStep + 1) % synthScale.length;
      try {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(synthScale[arpeggioStep], audioCtx.currentTime);
        g.gain.setValueAtTime(0.04, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.16);
        osc.connect(g);
        g.connect(musicGain);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.17);
      } catch (e) {}
    }

    // Move Road Segments (Infinite Scrolling Highway)
    const moveZ = (speed * 0.278) * dt * 1.5;
    segments.forEach((seg) => {
      seg.group.position.z += moveZ;
      if (seg.group.position.z > 20) {
        seg.group.position.z -= SEGMENT_COUNT * SEGMENT_LENGTH;
      }
    });

    // Update Player Car Model
    playerCarData.group.position.x = carX;
    playerCarData.group.rotation.y = -steerDir * 0.18;
    playerCarData.group.rotation.z = -steerDir * 0.08;
    playerCarData.wheels.forEach((w) => {
      w.rotation.x += (speed * 0.04) * dt;
    });

    // Update Rivals
    rivals.forEach((r) => {
      r.z += ((speed - r.speed) * 0.278) * dt * 1.5;
      r.x += (r.laneTarget - r.x) * 1.2 * dt;

      // Respawn ahead or behind
      if (r.z > 25) {
        r.z = -320 - Math.random() * 120;
        r.laneTarget = (Math.random() - 0.5) * (TRACK_WIDTH - 6);
      } else if (r.z < -450) {
        r.z = 15;
      }

      r.group.position.set(r.x, 0, r.z);

      // Collision Check
      const dx = Math.abs(playerCarData.group.position.x - r.x);
      const dz = Math.abs(playerCarData.group.position.z - r.z);
      if (dx < 2.2 && dz < 4.2) {
        speed = Math.max(40, speed * 0.45);
        r.z -= 18;
        playCrashSound();
      }
    });

    // Dynamic Camera Follow & Nitro FOV
    const targetFov = isNitro ? 76 : 65;
    camera.fov += (targetFov - camera.fov) * 5 * dt;
    camera.updateProjectionMatrix();

    camera.position.x += (carX * 0.7 - camera.position.x) * 6 * dt;
    camera.position.y = 3.8;
    camera.position.z = 7.5;
    camera.lookAt(carX * 0.4, 1.2, -30);

    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);

  // Resize Handler
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
})();`,
      },
      {
        path: 'README.md',
        language: 'markdown',
        content: `# Apex Horizon 3D — Full 3D Synth Racer\n\nFull 3D highway racer built with Three.js and procedural Web Audio engine.\n\n### Controls\n- **A / D or Left / Right Arrows**: Steer car\n- **W / Up Arrow**: Accelerate\n- **S / Down Arrow**: Brake\n- **Shift / Space**: Nitro Boost\n- **P / Esc**: Pause\n- **M**: Mute Audio`,
      },
    ],
  },
];
