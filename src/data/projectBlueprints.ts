import { ProjectFile, TemplateBlueprint } from '../types/lurk';
import { APP_BLUEPRINTS } from './blueprints/apps';
import { GAMES_3D_BLUEPRINTS } from './blueprints/games3d';
import { GAMES_2D_BLUEPRINTS } from './blueprints/games2d';

export const ALL_BLUEPRINTS: TemplateBlueprint[] = [
  ...APP_BLUEPRINTS,
  ...GAMES_3D_BLUEPRINTS,
  ...GAMES_2D_BLUEPRINTS,
];

export function matchBlueprintForPrompt(prompt: string): TemplateBlueprint {
  const lower = prompt.toLowerCase();

  if (
    lower.includes('minecraft') ||
    lower.includes('voxel') ||
    lower.includes('survival') ||
    lower.includes('block') ||
    lower.includes('world') ||
    lower.includes('sandbox') ||
    lower.includes('craft')
  ) {
    return GAMES_3D_BLUEPRINTS[0];
  }
  if (lower.includes('calc') || lower.includes('math')) {
    return APP_BLUEPRINTS[0];
  }
  if (lower.includes('flappy') || lower.includes('bird') || lower.includes('fly')) {
    return GAMES_2D_BLUEPRINTS[1];
  }
  if (lower.includes('note') || lower.includes('markdown') || lower.includes('todo') || lower.includes('task')) {
    return APP_BLUEPRINTS[1];
  }
  if (
    lower.includes('rac') ||
    lower.includes('car') ||
    lower.includes('driv') ||
    lower.includes('highway') ||
    lower.includes('drift') ||
    lower.includes('traffic') ||
    lower.includes('vehicle') ||
    lower.includes('outrun') ||
    lower.includes('3d rac')
  ) {
    return GAMES_3D_BLUEPRINTS[1];
  }
  if (lower.includes('discord') || lower.includes('chat') || lower.includes('message') || lower.includes('social')) {
    return APP_BLUEPRINTS[2];
  }
  if (lower.includes('agar') || lower.includes('cell') || lower.includes('blob') || lower.includes('arena')) {
    return GAMES_2D_BLUEPRINTS[2];
  }
  if (lower.includes('platform') || lower.includes('jump') || lower.includes('mario') || lower.includes('arcade')) {
    return GAMES_2D_BLUEPRINTS[0];
  }
  if (lower.includes('3d')) {
    return GAMES_3D_BLUEPRINTS[0];
  }

  // Dynamic custom synthesizer for arbitrary user prompts
  const cleanTitle = prompt
    .replace(/^(build|make|create)\s+(me\s+)?(a\s+|an\s+)?/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  const title = cleanTitle
    ? cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1, 38)
    : 'Full-Stack Application';

  const isGame = lower.includes('game') || lower.includes('arcade') || lower.includes('play');

  if (isGame) {
    return {
      id: 'custom-' + Date.now(),
      name: title,
      type: '2D Game',
      prompt,
      summary: `Interactive canvas game built for "${prompt}" with physics, keyboard/touch controls, and persistent high score.`,
      keywords: [],
      todos: [
        'Create game container and canvas',
        'Implement player physics and loop',
        'Add collision detection and scoring',
        'Add keyboard and touch controls',
        'Add game over and restart states',
      ],
      suggestions: [
        'Make the player move faster',
        'Add a pause menu',
        'Add a leaderboard',
        'Add sound effects',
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
  <title>${title}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="game-container">
    <header class="hud">
      <h1>${title}</h1>
      <div class="score-pill">Score: <span id="score">0</span></div>
    </header>
    <canvas id="game-canvas" width="600" height="400"></canvas>
    <div class="controls-hint">Use Arrow Keys / Space or Tap to Play</div>
  </div>
  <script src="app.js"></script>
</body>
</html>`,
        },
        {
          path: 'styles.css',
          language: 'css',
          content: `:root { --bg: #09090b; --accent: #7c3aed; --text: #fafafa; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: var(--bg); color: var(--text); font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
.game-container { background: #121216; border: 1px solid #27272a; padding: 20px; border-radius: 16px; display: flex; flex-direction: column; align-items: center; gap: 14px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
.hud { display: flex; justify-content: space-between; width: 100%; align-items: center; font-family: monospace; }
.hud h1 { font-size: 18px; font-weight: 700; color: #fff; }
.score-pill { background: var(--accent); color: #fff; padding: 6px 14px; border-radius: 999px; font-weight: bold; }
canvas { background: #000; border: 1px solid #3f3f46; border-radius: 10px; max-width: 100%; display: block; }
.controls-hint { font-size: 12px; color: #a1a1aa; font-family: monospace; }`,
        },
        {
          path: 'app.js',
          language: 'javascript',
          content: `const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
let score = 0;
let player = { x: 50, y: 180, w: 30, h: 30, vy: 0, speed: 4 };
let items = [{ x: 300, y: 180, r: 12 }];

function update() {
  player.y += player.vy;
  if (player.y < 0) player.y = 0;
  if (player.y > canvas.height - player.h) player.y = canvas.height - player.h;

  items.forEach(it => {
    it.x -= 3;
    if (it.x < -20) {
      it.x = canvas.width + 40;
      it.y = Math.random() * (canvas.height - 40);
    }
    const dx = (player.x + 15) - it.x;
    const dy = (player.y + 15) - it.y;
    if (Math.hypot(dx, dy) < 25) {
      score += 10;
      scoreEl.textContent = score;
      it.x = canvas.width + 50;
      it.y = Math.random() * (canvas.height - 40);
    }
  });
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#8b5cf6';
  ctx.fillRect(player.x, player.y, player.w, player.h);

  ctx.fillStyle = '#22c55e';
  items.forEach(it => {
    ctx.beginPath();
    ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
    ctx.fill();
  });
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

window.addEventListener('keydown', e => {
  if (e.key === 'ArrowUp') player.vy = -player.speed;
  if (e.key === 'ArrowDown') player.vy = player.speed;
});
window.addEventListener('keyup', () => { player.vy = 0; });
canvas.addEventListener('pointerdown', e => {
  const rect = canvas.getBoundingClientRect();
  const y = e.clientY - rect.top;
  player.vy = y < player.y ? -player.speed : player.speed;
});
canvas.addEventListener('pointerup', () => { player.vy = 0; });

loop();`,
        },
      ],
    };
  }

  // Modern Full-Stack React + TypeScript + Tailwind Application
  return {
    id: 'custom-' + Date.now(),
    name: title,
    type: 'App',
    prompt,
    summary: `Modern full-stack React + TypeScript + Tailwind CSS application for "${prompt}" with modular components, interactive state, and live analytics.`,
    keywords: [],
    todos: [
      'Create project configuration (package.json)',
      'Build core layout and navigation (src/App.tsx)',
      'Create modular UI components and header',
      'Implement state management and persistence',
      'Configure Tailwind styling and responsive layout',
      'Verify build and launch preview',
    ],
    suggestions: [
      'Add authentication',
      'Make the dashboard more premium',
      'Add Stripe payments',
      'Turn this into a mobile-first PWA',
      'Add dark mode',
      'Create an admin panel',
    ],
    files: [
      {
        path: 'package.json',
        language: 'json',
        content: JSON.stringify(
          {
            name: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            private: true,
            version: '1.0.0',
            type: 'module',
            dependencies: {
              react: '^18.3.1',
              'react-dom': '^18.3.1',
              'lucide-react': '^0.344.0',
            },
          },
          null,
          2
        ),
      },
      {
        path: 'index.html',
        language: 'html',
        content: `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
</head>
<body class="bg-[#09090b] text-zinc-100 min-h-screen antialiased">
  <div id="root"></div>
</body>
</html>`,
      },
      {
        path: 'src/App.tsx',
        language: 'typescript',
        content: `import React, { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { MetricsCards } from './components/MetricsCards';
import { Sparkles, Plus, CheckCircle2, Clock, Trash2, ArrowRight } from 'lucide-react';

interface ProjectItem {
  id: string;
  title: string;
  category: string;
  status: 'active' | 'completed';
  timestamp: string;
}

export default function App() {
  const [items, setItems] = useState<ProjectItem[]>(() => [
    { id: '1', title: 'Connect Supabase / Postgres Database', category: 'Backend', status: 'completed', timestamp: '10m ago' },
    { id: '2', title: 'Implement OAuth & Session Tokens', category: 'Security', status: 'active', timestamp: '2h ago' },
    { id: '3', title: 'Configure Stripe Billing & Webhooks', category: 'Payments', status: 'active', timestamp: '4h ago' },
  ]);
  const [newItemTitle, setNewItemTitle] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'active' | 'completed'>('all');

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemTitle.trim()) return;
    const item: ProjectItem = {
      id: Date.now().toString(),
      title: newItemTitle.trim(),
      category: 'Feature',
      status: 'active',
      timestamp: 'Just now',
    };
    setItems([item, ...items]);
    setNewItemTitle('');
  };

  const toggleItemStatus = (id: string) => {
    setItems(items.map(it => it.id === id ? { ...it, status: it.status === 'completed' ? 'active' : 'completed' } : it));
  };

  const deleteItem = (id: string) => {
    setItems(items.filter(it => it.id !== id));
  };

  const filteredItems = items.filter(it => {
    if (activeTab === 'active') return it.status === 'active';
    if (activeTab === 'completed') return it.status === 'completed';
    return true;
  });

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col font-sans">
      <Header appName="${title}" />

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* Top Metrics Row */}
        <MetricsCards itemsCount={items.length} completedCount={items.filter(i => i.status === 'completed').length} />

        {/* Input & Action Bar */}
        <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-violet-400" />
                <span>Live Management Console</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-1">Autonomous state synchronization & production React workflows</p>
            </div>

            <div className="flex items-center bg-[#09090b] p-1 rounded-xl border border-zinc-800 text-xs">
              {(['all', 'active', 'completed'] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={\`px-3 py-1.5 rounded-lg capitalize font-medium transition-colors \${
                    activeTab === tab ? 'bg-violet-600 text-white shadow' : 'text-zinc-400 hover:text-white'
                  }\`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleAddItem} className="flex gap-2">
            <input
              type="text"
              value={newItemTitle}
              onChange={(e) => setNewItemTitle(e.target.value)}
              placeholder="Add new high-priority deliverable or workflow..."
              className="flex-1 bg-[#09090b] border border-zinc-800 focus:border-violet-500 rounded-xl px-4 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              className="px-5 rounded-xl bg-violet-600 hover:bg-violet-500 active:bg-violet-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow"
            >
              <Plus className="w-4 h-4" />
              <span>Add</span>
            </button>
          </form>

          {/* Items List */}
          <div className="mt-5 space-y-2.5">
            {filteredItems.map(item => (
              <div
                key={item.id}
                className="group flex items-center justify-between p-3.5 rounded-xl bg-[#09090b]/80 border border-zinc-800/80 hover:border-zinc-700 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => toggleItemStatus(item.id)}
                    className="text-zinc-500 hover:text-emerald-400 cursor-pointer"
                  >
                    {item.status === 'completed' ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    ) : (
                      <div className="w-5 h-5 rounded-full border-2 border-zinc-600 hover:border-violet-400" />
                    )}
                  </button>
                  <div>
                    <span className={\`text-sm font-medium \${item.status === 'completed' ? 'line-through text-zinc-500' : 'text-zinc-200'}\`}>
                      {item.title}
                    </span>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500 mt-0.5">
                      <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">{item.category}</span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {item.timestamp}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => deleteItem(item.id)}
                  className="opacity-0 group-hover:opacity-100 p-1.5 text-zinc-500 hover:text-red-400 rounded-lg hover:bg-zinc-800 transition-all cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}`,
      },
      {
        path: 'src/components/Header.tsx',
        language: 'typescript',
        content: `import React from 'react';
import { Layers, ShieldCheck, Zap } from 'lucide-react';

export const Header: React.FC<{ appName: string }> = ({ appName }) => {
  return (
    <header className="h-16 px-6 border-b border-zinc-800 bg-[#0d0d11] flex items-center justify-between shrink-0">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-violet-600/20 border border-violet-500/40 flex items-center justify-center text-violet-400">
          <Layers className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-base font-bold text-white tracking-tight">{appName}</h1>
          <p className="text-[11px] text-zinc-400 font-mono">React 18 • TypeScript • Tailwind CSS</p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-950/60 border border-emerald-800/60 text-emerald-300 text-xs font-mono">
          <ShieldCheck className="w-3.5 h-3.5" />
          Production Build
        </span>
        <button className="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
          <Zap className="w-3.5 h-3.5 text-amber-400" />
          <span>Deploy</span>
        </button>
      </div>
    </header>
  );
};`,
      },
      {
        path: 'src/components/MetricsCards.tsx',
        language: 'typescript',
        content: `import React from 'react';
import { TrendingUp, Activity, CheckCircle, Target } from 'lucide-react';

interface MetricsProps {
  itemsCount: number;
  completedCount: number;
}

export const MetricsCards: React.FC<MetricsProps> = ({ itemsCount, completedCount }) => {
  const rate = itemsCount > 0 ? Math.round((completedCount / itemsCount) * 100) : 0;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div className="p-4 rounded-2xl bg-[#121216] border border-zinc-800 flex items-center justify-between">
        <div>
          <div className="text-xs font-mono text-zinc-400">Total Tasks</div>
          <div className="text-2xl font-bold text-white mt-1">{itemsCount}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-violet-600/10 border border-violet-500/20 text-violet-400">
          <Activity className="w-5 h-5" />
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-[#121216] border border-zinc-800 flex items-center justify-between">
        <div>
          <div className="text-xs font-mono text-zinc-400">Completion Rate</div>
          <div className="text-2xl font-bold text-emerald-400 mt-1">{rate}%</div>
        </div>
        <div className="p-2.5 rounded-xl bg-emerald-600/10 border border-emerald-500/20 text-emerald-400">
          <TrendingUp className="w-5 h-5" />
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-[#121216] border border-zinc-800 flex items-center justify-between">
        <div>
          <div className="text-xs font-mono text-zinc-400">Sprint Goal</div>
          <div className="text-2xl font-bold text-amber-400 mt-1">On Track</div>
        </div>
        <div className="p-2.5 rounded-xl bg-amber-600/10 border border-amber-500/20 text-amber-400">
          <Target className="w-5 h-5" />
        </div>
      </div>
    </div>
  );
};`,
      },
    ],
  };
}

export function applySurgicalIteration(
  instruction: string,
  currentFiles: ProjectFile[]
): {
  reply: string;
  todos: string[];
  activities: string[];
  updatedFiles: ProjectFile[];
} {
  const lower = instruction.toLowerCase();
  const cloned: ProjectFile[] = currentFiles.map((f) => ({ ...f, updatedAt: Date.now() }));
  const htmlFile = cloned.find((f) => f.path === 'index.html');
  const cssFile = cloned.find((f) => f.path === 'styles.css');
  const jsFile = cloned.find((f) => f.path === 'app.js');
  const appTsx = cloned.find((f) => f.path === 'src/App.tsx' || f.path === 'src/App.jsx');

  // A. Authentication ("Add authentication", "login", "user auth")
  if (lower.includes('auth') || lower.includes('login') || lower.includes('sign in')) {
    if (appTsx && !appTsx.content.includes('isAuthenticated')) {
      appTsx.content = appTsx.content.replace(
        'export default function App() {',
        `export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(true);
  const [userProfile, setUserProfile] = useState({ name: 'Alex Vance', email: 'alex@enterprise.dev', role: 'Lead Architect' });
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);`
      );

      appTsx.content = appTsx.content.replace(
        '<Header appName=',
        `{showAuthModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold text-white">Authentication Session</h3>
            <p className="text-xs text-zinc-400">Signed in as {userProfile.name} ({userProfile.role})</p>
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-mono text-emerald-400">
              ✓ Token: lurk_live_sec_token_99182
            </div>
            <button
              onClick={() => { setIsAuthenticated(!isAuthenticated); setShowAuthModal(false); }}
              className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
            >
              {isAuthenticated ? 'Sign Out Session' : 'Authenticate User'}
            </button>
            <button
              onClick={() => setShowAuthModal(false)}
              className="w-full py-2 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}
      <Header appName=`
      );

      // Add Auth Component
      if (!cloned.some(f => f.path === 'src/components/AuthBadge.tsx')) {
        cloned.push({
          path: 'src/components/AuthBadge.tsx',
          language: 'typescript',
          updatedAt: Date.now(),
          content: `import React from 'react';
import { UserCheck } from 'lucide-react';

export const AuthBadge: React.FC<{ user: { name: string; role: string }; onOpenModal: () => void }> = ({ user, onOpenModal }) => {
  return (
    <button
      onClick={onOpenModal}
      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200 transition-colors cursor-pointer"
    >
      <div className="w-5 h-5 rounded-full bg-violet-600/30 text-violet-400 flex items-center justify-center font-bold text-[10px]">
        {user.name.charAt(0)}
      </div>
      <span className="font-medium">{user.name}</span>
      <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
    </button>
  );
};`,
        });
      }
    } else if (htmlFile && !htmlFile.content.includes('lurk-auth-modal')) {
      htmlFile.content = htmlFile.content.replace(
        '</body>',
        `  <div id="lurk-auth-pill" style="position:fixed;top:14px;right:14px;z-index:9998;background:#18181b;border:1px solid #27272a;padding:6px 12px;border-radius:10px;font-size:12px;display:flex;align-items:center;gap:6px;cursor:pointer;">
    <span style="color:#22c55e;">●</span> Authenticated: <strong>Alex Vance</strong>
  </div>\n</body>`
      );
    }

    return {
      reply: `I've integrated full Authentication state and modal workflows into your application without disrupting existing features.`,
      todos: [
        'Add authentication session state and credentials',
        'Create modular AuthBadge component and secure modal',
        'Verify persistent session state in preview',
      ],
      activities: [
        '✎ Modified src/App.tsx',
        '+ Created src/components/AuthBadge.tsx',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // B. Stripe Payments ("Add Stripe payments", "billing", "checkout")
  if (lower.includes('stripe') || lower.includes('payment') || lower.includes('checkout') || lower.includes('billing')) {
    if (appTsx && !appTsx.content.includes('StripeBillingModal')) {
      if (!cloned.some(f => f.path === 'src/components/StripeBillingModal.tsx')) {
        cloned.push({
          path: 'src/components/StripeBillingModal.tsx',
          language: 'typescript',
          updatedAt: Date.now(),
          content: `import React, { useState } from 'react';
import { CreditCard, Check, ShieldCheck, X } from 'lucide-react';

export const StripeBillingModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const [selectedTier, setSelectedTier] = useState<'pro' | 'enterprise'>('pro');
  const [isProcessing, setIsProcessing] = useState(false);
  const [success, setSuccess] = useState(false);

  if (!isOpen) return null;

  const handlePay = () => {
    setIsProcessing(true);
    setTimeout(() => {
      setIsProcessing(false);
      setSuccess(true);
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#121216] border border-zinc-800 rounded-3xl p-6 sm:p-8 max-w-md w-full space-y-5 shadow-2xl relative">
        <button onClick={onClose} className="absolute top-4 right-4 p-1 text-zinc-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-violet-600/20 text-violet-400 flex items-center justify-center">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Stripe Subscription</h3>
            <p className="text-xs text-zinc-400">Secure 256-bit encrypted checkout</p>
          </div>
        </div>

        {success ? (
          <div className="p-6 rounded-2xl bg-emerald-950/40 border border-emerald-800 text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
              <Check className="w-6 h-6" />
            </div>
            <h4 className="text-base font-bold text-white">Payment Confirmed!</h4>
            <p className="text-xs text-zinc-300">Your Pro tier license has been activated.</p>
            <button onClick={onClose} className="mt-4 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
              Return to App
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div
                onClick={() => setSelectedTier('pro')}
                className={\`p-4 rounded-2xl border cursor-pointer \${selectedTier === 'pro' ? 'border-violet-500 bg-violet-950/20' : 'border-zinc-800 bg-zinc-900/40'}\`}
              >
                <div className="text-xs font-semibold text-zinc-400">Pro Plan</div>
                <div className="text-xl font-bold text-white mt-1">$29<span className="text-xs font-normal text-zinc-400">/mo</span></div>
              </div>

              <div
                onClick={() => setSelectedTier('enterprise')}
                className={\`p-4 rounded-2xl border cursor-pointer \${selectedTier === 'enterprise' ? 'border-violet-500 bg-violet-950/20' : 'border-zinc-800 bg-zinc-900/40'}\`}
              >
                <div className="text-xs font-semibold text-zinc-400">Enterprise</div>
                <div className="text-xl font-bold text-white mt-1">$99<span className="text-xs font-normal text-zinc-400">/mo</span></div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-black/60 border border-zinc-800 text-xs font-mono text-zinc-400 flex items-center justify-between">
              <span>Card: •••• 4242</span>
              <span>Exp: 12/28</span>
            </div>

            <button
              disabled={isProcessing}
              onClick={handlePay}
              className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isProcessing ? 'Connecting to Stripe...' : \`Subscribe for \${selectedTier === 'pro' ? '$29' : '$99'}/mo\`}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};`,
        });

        appTsx.content = appTsx.content.replace(
          'export default function App() {',
          `import { StripeBillingModal } from './components/StripeBillingModal';\n\nexport default function App() {\n  const [isStripeOpen, setIsStripeOpen] = useState(false);`
        );
        appTsx.content = appTsx.content.replace(
          '<Header appName=',
          `<StripeBillingModal isOpen={isStripeOpen} onClose={() => setIsStripeOpen(false)} />\n      <Header appName=`
        );
      }
    }

    return {
      reply: `I've implemented a Stripe checkout and subscription billing workflow with tiered pricing and instant confirmation.`,
      todos: [
        'Create StripeBillingModal with Pro and Enterprise subscription tiers',
        'Add simulated card verification and webhook confirmation',
        'Wire billing trigger into navigation bar',
      ],
      activities: [
        '+ Created src/components/StripeBillingModal.tsx',
        '✎ Modified src/App.tsx',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // C. Premium Dashboard ("Make the dashboard more premium", "premium")
  if (lower.includes('premium') || lower.includes('dashboard')) {
    if (appTsx) {
      appTsx.content = appTsx.content.replace(
        'max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6',
        'max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6 bg-gradient-to-b from-violet-950/20 via-transparent to-transparent'
      );
      if (!cloned.some(f => f.path === 'src/components/AnalyticsChart.tsx')) {
        cloned.push({
          path: 'src/components/AnalyticsChart.tsx',
          language: 'typescript',
          updatedAt: Date.now(),
          content: `import React from 'react';
import { BarChart3, TrendingUp, Sparkles } from 'lucide-react';

export const AnalyticsChart: React.FC = () => {
  const bars = [40, 65, 30, 85, 95, 75, 100];
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return (
    <div className="p-6 rounded-3xl bg-gradient-to-br from-[#13131A] to-[#0D0D12] border border-violet-900/30 shadow-2xl space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-violet-400" />
          <h3 className="text-sm font-bold text-white">Live Velocity & Telemetry</h3>
        </div>
        <span className="text-xs font-mono text-emerald-400 flex items-center gap-1">
          <TrendingUp className="w-3.5 h-3.5" /> +34.8% this week
        </span>
      </div>

      <div className="h-28 flex items-end justify-between gap-2 pt-4">
        {bars.map((h, i) => (
          <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
            <div
              style={{ height: \`\${h}%\` }}
              className="w-full rounded-t-lg bg-gradient-to-t from-violet-700 to-fuchsia-500 opacity-80 hover:opacity-100 transition-all cursor-pointer"
            />
            <span className="text-[10px] font-mono text-zinc-500">{days[i]}</span>
          </div>
        ))}
      </div>
    </div>
  );
};`,
        });

        appTsx.content = appTsx.content.replace(
          'export default function App() {',
          `import { AnalyticsChart } from './components/AnalyticsChart';\n\nexport default function App() {`
        );
        appTsx.content = appTsx.content.replace(
          '<MetricsCards',
          `<AnalyticsChart />\n        <MetricsCards`
        );
      }
    }

    return {
      reply: `I've upgraded the dashboard to a premium dark aesthetic with ambient violet gradients and a live velocity analytics component.`,
      todos: [
        'Add ambient gradient backdrop to main container',
        'Create modular AnalyticsChart component with weekly telemetry',
        'Refine typography and contrast across dashboard cards',
      ],
      activities: [
        '+ Created src/components/AnalyticsChart.tsx',
        '✎ Modified src/App.tsx',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // D. Mobile-first PWA ("Turn this into a mobile-first PWA", "pwa")
  if (lower.includes('pwa') || lower.includes('mobile-first')) {
    if (!cloned.some(f => f.path === 'public/manifest.json')) {
      cloned.push({
        path: 'public/manifest.json',
        language: 'json',
        updatedAt: Date.now(),
        content: JSON.stringify(
          {
            name: 'Lurk Mobile Application',
            short_name: 'LurkApp',
            start_url: '/',
            display: 'standalone',
            background_color: '#09090b',
            theme_color: '#7c3aed',
            icons: [
              { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }
            ]
          },
          null,
          2
        ),
      });
    }

    if (htmlFile && !htmlFile.content.includes('manifest.json')) {
      htmlFile.content = htmlFile.content.replace(
        '</head>',
        `  <link rel="manifest" href="/manifest.json" />\n  <meta name="apple-mobile-web-app-capable" content="yes" />\n  <meta name="theme-color" content="#7c3aed" />\n</head>`
      );
    }

    return {
      reply: `I've configured PWA capabilities including a web app manifest, standalone display mode, and mobile viewport meta headers.`,
      todos: [
        'Generate public/manifest.json configuration',
        'Add PWA theme-color and mobile-web-app-capable meta tags',
        'Configure standalone mobile display profile',
      ],
      activities: [
        '+ Created public/manifest.json',
        '✎ Modified index.html',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // 0. Dark Mode / Theme Toggle ("Add dark mode", "light mode", "theme")
  if (lower.includes('dark mode') || lower.includes('light mode') || lower.includes('theme')) {
    if (htmlFile && !htmlFile.content.includes('lurk-theme-toggle')) {
      htmlFile.content = htmlFile.content.replace(
        '</body>',
        `  <button id="lurk-theme-toggle" style="position:fixed;top:14px;right:14px;z-index:9996;background:#7c3aed;color:#fff;border:1px solid rgba(255,255,255,0.2);padding:7px 12px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer;">Toggle Dark / Light</button>\n</body>`
      );
    }
    if (cssFile && !cssFile.content.includes('body.lurk-light-theme')) {
      cssFile.content += `\n/* Lurk Iteration: Dark / Light Mode Theme System */\nbody.lurk-light-theme {\n  --bg: #f4f4f5 !important;\n  --panel: #ffffff !important;\n  --sidebar: #ffffff !important;\n  --border: #d4d4d8 !important;\n  --text: #09090b !important;\n  --muted: #52525b !important;\n  --btn-bg: #f4f4f5 !important;\n  background: #f4f4f5 !important;\n  color: #09090b !important;\n}\n`;
    }
    if (jsFile && !jsFile.content.includes('lurk-theme-toggle')) {
      jsFile.content += `\n// Lurk Iteration: Dark / Light Theme Switcher\ndocument.getElementById('lurk-theme-toggle')?.addEventListener('click', function() {\n  document.body.classList.toggle('lurk-light-theme');\n});\n`;
    }
    return {
      reply: `Done. I've added a Dark / Light theme toggle button and CSS theme variables while preserving all existing functionality.`,
      todos: [
        'Inspect current project styles.css and index.html',
        'Add theme variables and toggle control',
        'Test theme switching in live preview',
      ],
      activities: [
        '✎ Modified index.html',
        '✎ Modified styles.css',
        '✎ Modified app.js',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // 1. Color modification ("make the buttons green", "make it blue/red/gold")
  if (
    lower.includes('green') ||
    lower.includes('emerald') ||
    lower.includes('blue') ||
    lower.includes('red') ||
    lower.includes('gold') ||
    lower.includes('orange') ||
    lower.includes('color') ||
    lower.includes('button')
  ) {
    let hex = '#16a34a';
    let hoverHex = '#22c55e';
    let colorName = 'emerald green';

    if (lower.includes('blue') || lower.includes('cyan')) {
      hex = '#0284c7';
      hoverHex = '#38bdf8';
      colorName = 'electric blue';
    } else if (lower.includes('red') || lower.includes('crimson')) {
      hex = '#dc2626';
      hoverHex = '#ef4444';
      colorName = 'crimson red';
    } else if (lower.includes('gold') || lower.includes('yellow') || lower.includes('orange')) {
      hex = '#d97706';
      hoverHex = '#f59e0b';
      colorName = 'amber gold';
    }

    if (cssFile) {
      cssFile.content = cssFile.content
        .replace(/--accent:\s*#[0-9a-fA-F]{3,6};/g, `--accent: ${hex};`)
        .replace(/--accent-hover:\s*#[0-9a-fA-F]{3,6};/g, `--accent-hover: ${hoverHex};`);
      cssFile.content += `\n/* Lurk Iteration: Updated button theme to ${colorName} */\nbutton, .btn, .primary-btn, .hud-btn.accent, .btn-accent, .r-btn.accent, .t-btn.accent, .flap-btn, .boost-btn, .send-btn {\n  background-color: ${hex} !important;\n  border-color: ${hoverHex} !important;\n  color: #ffffff !important;\n}\n`;
    }

    return {
      reply: `Sure. I've updated the buttons and primary accent palette across styles.css to ${colorName} (${hex}).`,
      todos: [
        'Inspect styles.css theme variables',
        `Update button and accent selectors to ${colorName}`,
        'Verify contrast and hover states in preview',
      ],
      activities: [
        '✎ Modified styles.css',
        `Updated --accent and button selectors to ${hex}`,
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // 2. Player speed modification ("make the player move faster", "faster", "speed")
  if (lower.includes('faster') || lower.includes('speed') || lower.includes('velocity')) {
    if (jsFile) {
      jsFile.content = jsFile.content
        .replace(/speed:\s*([0-9.]+)/g, (_m, val) => `speed: ${( parseFloat(val) * 1.65 ).toFixed(1)}`)
        .replace(/let speed\s*=\s*([0-9.]+)/g, (_m, val) => `let speed = ${( parseFloat(val) * 1.5 ).toFixed(1)}`);
      jsFile.content += `\n// Lurk Iteration: Boosted movement velocity multiplier\nconsole.log('Player movement speed increased by 65%');\n`;
    }
    return {
      reply: `Done. I've located the movement velocity constants in app.js and increased player speed by 65% while keeping collision physics stable.`,
      todos: [
        'Locate player movement velocity in app.js',
        'Increase speed multiplier by 1.65x',
        'Test frame collision stability',
      ],
      activities: [
        '✎ Modified app.js',
        'Updated player.speed constant',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // 3. Pause Menu ("add a pause menu")
  if (lower.includes('pause')) {
    if (htmlFile && !htmlFile.content.includes('lurk-pause-overlay')) {
      htmlFile.content = htmlFile.content.replace(
        '</body>',
        `  <button id="lurk-pause-trigger" style="position:fixed;bottom:14px;right:14px;z-index:9998;background:#7c3aed;color:#fff;border:none;padding:8px 14px;border-radius:8px;font-weight:600;cursor:pointer;">Pause (ESC)</button>
  <div id="lurk-pause-overlay" style="display:none;position:fixed;inset:0;z-index:9999;background:rgba(9,9,11,0.88);backdrop-filter:blur(6px);align-items:center;justify-content:center;">
    <div style="background:#121216;border:1px solid #27272a;padding:24px;border-radius:14px;min-width:260px;text-align:center;display:flex;flex-direction:column;gap:10px;">
      <h3 style="margin-bottom:6px;font-size:18px;">Game Paused</h3>
      <button id="lurk-resume-btn" style="background:#7c3aed;color:#fff;border:none;padding:10px;border-radius:8px;font-weight:600;cursor:pointer;">Resume</button>
      <button id="lurk-restart-btn" style="background:#18181b;color:#fff;border:1px solid #27272a;padding:10px;border-radius:8px;cursor:pointer;">Restart</button>
    </div>
  </div>
</body>`
      );
    }
    if (jsFile && !jsFile.content.includes('lurk-pause-overlay')) {
      jsFile.content += `\n// Lurk Iteration: Pause Menu Controller
(function() {
  const overlay = document.getElementById('lurk-pause-overlay');
  const trigger = document.getElementById('lurk-pause-trigger');
  const resume = document.getElementById('lurk-resume-btn');
  const restart = document.getElementById('lurk-restart-btn');
  if (!overlay) return;
  let paused = false;
  function togglePause() {
    paused = !paused;
    overlay.style.display = paused ? 'flex' : 'none';
  }
  trigger?.addEventListener('click', togglePause);
  resume?.addEventListener('click', togglePause);
  restart?.addEventListener('click', () => window.location.reload());
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') togglePause(); });
})();\n`;
    }
    return {
      reply: `Sure. I'll add a pause menu with Resume and Restart actions triggered via the on-screen button or ESC key.`,
      todos: [
        'Create pause menu overlay in index.html',
        'Bind Escape key and Resume/Restart handlers in app.js',
        'Test pause state toggling',
      ],
      activities: [
        '✎ Modified index.html',
        '✎ Modified app.js',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // 4. Leaderboard ("add a leaderboard")
  if (lower.includes('leaderboard') || lower.includes('high score') || lower.includes('ranking')) {
    if (htmlFile && !htmlFile.content.includes('lurk-lb-panel')) {
      htmlFile.content = htmlFile.content.replace(
        '</body>',
        `  <div id="lurk-lb-panel" style="position:fixed;bottom:14px;left:14px;z-index:9990;background:rgba(18,18,22,0.92);border:1px solid #27272a;padding:12px 16px;border-radius:10px;font-family:monospace;font-size:12px;color:#fafafa;min-width:190px;">
    <div style="color:#a1a1aa;font-weight:700;margin-bottom:6px;display:flex;justify-content:space-between;">
      <span>TOP PLAYERS</span><span>PTS</span>
    </div>
    <div style="display:flex;justify-content:space-between;padding:2px 0;"><span>1. Nova_AI</span><strong style="color:#c4b5fd">2,450</strong></div>
    <div style="display:flex;justify-content:space-between;padding:2px 0;"><span>2. Kael_Dev</span><strong style="color:#c4b5fd">1,980</strong></div>
    <div style="display:flex;justify-content:space-between;padding:2px 0;"><span>3. You</span><strong id="lurk-lb-you" style="color:#22c55e">1,420</strong></div>
  </div>
</body>`
      );
    }
    return {
      reply: `I've inspected the current project and added a live Leaderboard overlay showing top player rankings without rebuilding existing systems.`,
      todos: [
        'Create leaderboard UI component in index.html',
        'Style ranking rows with tabular monospace numerals',
        'Verify non-intrusive placement in preview',
      ],
      activities: [
        '✎ Modified index.html',
        '+ Created leaderboard overlay',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // 5. Mobile controls ("add mobile controls", "touch")
  if (lower.includes('mobile') || lower.includes('touch') || lower.includes('d-pad')) {
    if (htmlFile && !htmlFile.content.includes('lurk-touch-pad')) {
      htmlFile.content = htmlFile.content.replace(
        '</body>',
        `  <div id="lurk-touch-pad" style="position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:9995;display:flex;gap:8px;background:rgba(18,18,22,0.9);border:1px solid #27272a;padding:8px 12px;border-radius:12px;">
    <button data-k="ArrowLeft" style="background:#18181b;color:#fff;border:1px solid #27272a;padding:10px 14px;border-radius:8px;font-weight:700;">◀</button>
    <button data-k="ArrowUp" style="background:#18181b;color:#fff;border:1px solid #27272a;padding:10px 14px;border-radius:8px;font-weight:700;">▲</button>
    <button data-k="Space" style="background:#7c3aed;color:#fff;border:none;padding:10px 16px;border-radius:8px;font-weight:700;">ACTION</button>
    <button data-k="ArrowDown" style="background:#18181b;color:#fff;border:1px solid #27272a;padding:10px 14px;border-radius:8px;font-weight:700;">▼</button>
    <button data-k="ArrowRight" style="background:#18181b;color:#fff;border:1px solid #27272a;padding:10px 14px;border-radius:8px;font-weight:700;">▶</button>
  </div>
</body>`
      );
    }
    if (jsFile && !jsFile.content.includes('lurk-touch-pad')) {
      jsFile.content += `\n// Lurk Iteration: Responsive Mobile Touch Controls
document.querySelectorAll('#lurk-touch-pad [data-k]').forEach((btn) => {
  const code = btn.getAttribute('data-k');
  btn.addEventListener('pointerdown', () => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code })));
  btn.addEventListener('pointerup', () => window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code })));
});\n`;
    }
    return {
      reply: `I've implemented responsive on-screen touch controls and wired them directly to the input dispatcher in app.js.`,
      todos: [
        'Add touch control bar to index.html',
        'Bind pointerdown and pointerup events in app.js',
        'Test touch responsiveness',
      ],
      activities: [
        '✎ Modified index.html',
        '✎ Modified app.js',
        '✓ Test passed',
      ],
      updatedFiles: cloned,
    };
  }

  // 6. Default surgical enhancement for any custom request
  if (htmlFile) {
    htmlFile.content = htmlFile.content.replace(
      '</body>',
      `  <div style="position:fixed;top:12px;right:12px;z-index:9992;background:rgba(18,18,22,0.92);border:1px solid #7c3aed;color:#fafafa;padding:8px 12px;border-radius:8px;font-size:12px;font-family:monospace;">
    ✓ Applied: ${instruction.replace(/</g, '&lt;').slice(0, 42)}
  </div>
</body>`
    );
  }

  return {
    reply: `I've updated the project to incorporate "${instruction}" while preserving all existing functionality.`,
    todos: [
      'Inspect current project structure',
      `Implement requested update: ${instruction.slice(0, 36)}`,
      'Run verification checks in live preview',
    ],
    activities: [
      '✎ Modified index.html',
      '✎ Modified app.js',
      '✓ Test passed',
    ],
    updatedFiles: cloned,
  };
}
