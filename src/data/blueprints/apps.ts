import { TemplateBlueprint } from '../../types/lurk';

export const APP_BLUEPRINTS: TemplateBlueprint[] = [
  {
    id: 'ai-saas-platform',
    name: 'Next-Gen AI SaaS Platform',
    type: 'App',
    prompt: 'Build a next-generation AI app builder and SaaS analytics platform.',
    summary: 'Full-stack React application with TypeScript, Tailwind CSS, modular component architecture, and live analytics telemetry.',
    keywords: ['saas', 'react', 'dashboard', 'ai', 'analytics', 'platform', 'fullstack'],
    todos: [
      'Initialize package.json with React and Lucide dependencies',
      'Create modern HTML5 root container',
      'Build core React container with state management',
      'Implement modular Header and Metrics cards',
      'Verify build and launch live preview',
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
            name: 'ai-saas-platform',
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
  <title>Next-Gen AI SaaS Platform</title>
</head>
<body class="bg-[#09090b] text-zinc-100 min-h-screen antialiased selection:bg-violet-600/40">
  <div id="root"></div>
</body>
</html>`,
      },
      {
        path: 'src/App.tsx',
        language: 'typescript',
        content: `import React, { useState } from 'react';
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
  const [items, setItems] = useState<ProjectItem[]>([
    { id: '1', title: 'Connect Cloud SQL / PostgreSQL Database', category: 'Backend', status: 'completed', timestamp: '12m ago' },
    { id: '2', title: 'Implement OAuth & Multi-Role RBAC Security', category: 'Security', status: 'active', timestamp: '1h ago' },
    { id: '3', title: 'Deploy Stripe Billing & Metered Subscriptions', category: 'Billing', status: 'active', timestamp: '3h ago' },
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
      <Header appName="Next-Gen AI SaaS Platform" />

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        <MetricsCards itemsCount={items.length} completedCount={items.filter(i => i.status === 'completed').length} />

        <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-violet-400" />
                <span>Production Workflows & Architecture</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-1">Autonomous state synchronization & modular React components</p>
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
          <div className="text-xs font-mono text-zinc-400">Total Workflows</div>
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
          <div className="text-xs font-mono text-zinc-400">SaaS Health</div>
          <div className="text-2xl font-bold text-amber-400 mt-1">Optimal</div>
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
  },
  {
    id: 'calculator',
    name: 'Precision Calculator',
    type: 'App',
    prompt: 'Make me a calculator app.',
    summary: 'Responsive standard and scientific calculator with live expression evaluation, keyboard bindings, and persistent history tape.',
    keywords: ['calculator', 'calc', 'math', 'scientific', 'arithmetic'],
    todos: [
      'Create application structure',
      'Build calculator interface',
      'Add number and operator buttons',
      'Implement calculation logic',
      'Add keyboard support',
      'Add clear/delete functionality',
      'Make interface responsive',
      'Test calculator',
      'Launch preview',
    ],
    suggestions: [
      'Make the buttons green',
      'Add a unit converter tab',
      'Add sound effects on button press',
      'Add memory buttons (M+, MR, MC)',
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
  <title>Precision Calculator</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="calc-shell">
    <div class="calc-main">
      <header class="calc-header">
        <span class="calc-title">Precision Calc</span>
        <div class="mode-switch">
          <button id="mode-std" class="mode-btn active" type="button">Standard</button>
          <button id="mode-sci" class="mode-btn" type="button">Scientific</button>
        </div>
      </header>

      <section class="display-box" aria-live="polite">
        <div id="expression" class="expr-line">0</div>
        <div id="result" class="result-line">0</div>
      </section>

      <div id="sci-pad" class="sci-grid hidden">
        <button data-sci="sin" class="btn btn-sci">sin</button>
        <button data-sci="cos" class="btn btn-sci">cos</button>
        <button data-sci="tan" class="btn btn-sci">tan</button>
        <button data-sci="sqrt" class="btn btn-sci">√x</button>
        <button data-sci="sq" class="btn btn-sci">x²</button>
        <button data-sci="pi" class="btn btn-sci">π</button>
        <button data-sci="ln" class="btn btn-sci">ln</button>
        <button data-sci="inv" class="btn btn-sci">1/x</button>
      </div>

      <div class="keypad">
        <button data-action="clear" class="btn btn-fn">AC</button>
        <button data-action="delete" class="btn btn-fn">DEL</button>
        <button data-action="percent" class="btn btn-fn">%</button>
        <button data-op="/" class="btn btn-op">÷</button>

        <button data-num="7" class="btn">7</button>
        <button data-num="8" class="btn">8</button>
        <button data-num="9" class="btn">9</button>
        <button data-op="*" class="btn btn-op">×</button>

        <button data-num="4" class="btn">4</button>
        <button data-num="5" class="btn">5</button>
        <button data-num="6" class="btn">6</button>
        <button data-op="-" class="btn btn-op">−</button>

        <button data-num="1" class="btn">1</button>
        <button data-num="2" class="btn">2</button>
        <button data-num="3" class="btn">3</button>
        <button data-op="+" class="btn btn-op">+</button>

        <button data-action="negate" class="btn">±</button>
        <button data-num="0" class="btn">0</button>
        <button data-num="." class="btn">.</button>
        <button data-action="equals" class="btn btn-accent">=</button>
      </div>
    </div>

    <aside class="history-panel">
      <div class="history-header">
        <span>History Tape</span>
        <button id="clear-history" class="text-btn" type="button">Clear</button>
      </div>
      <ul id="history-list" class="history-list"></ul>
    </aside>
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
  --panel: #121216;
  --border: #27272a;
  --text: #fafafa;
  --muted: #a1a1aa;
  --accent: #7c3aed;
  --accent-hover: #8b5cf6;
  --btn-bg: #18181b;
  --btn-hover: #27272a;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.calc-shell {
  display: grid;
  grid-template-columns: 360px 240px;
  gap: 16px;
  max-width: 100%;
}

@media (max-width: 660px) {
  .calc-shell {
    grid-template-columns: 1fr;
    width: 100%;
    max-width: 380px;
  }
}

.calc-main, .history-panel {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 18px;
}

.calc-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
}

.calc-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
}

.mode-switch {
  display: flex;
  background: #09090b;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 2px;
}

.mode-btn {
  background: transparent;
  border: none;
  color: var(--muted);
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 6px;
  cursor: pointer;
}

.mode-btn.active {
  background: var(--accent);
  color: #fff;
}

.display-box {
  background: #09090b;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  text-align: right;
  margin-bottom: 14px;
  min-height: 92px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.expr-line {
  font-size: 14px;
  color: var(--muted);
  font-family: monospace;
  min-height: 20px;
  word-break: break-all;
}

.result-line {
  font-size: 32px;
  font-weight: 700;
  font-family: monospace;
  word-break: break-all;
}

.sci-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-bottom: 8px;
}

.hidden {
  display: none;
}

.keypad {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}

.btn {
  background: var(--btn-bg);
  border: 1px solid var(--border);
  color: var(--text);
  font-size: 18px;
  font-weight: 500;
  height: 54px;
  border-radius: 10px;
  cursor: pointer;
  transition: background 0.12s ease, transform 0.08s ease;
}

.btn:hover {
  background: var(--btn-hover);
}

.btn:active {
  transform: scale(0.97);
}

.btn-sci {
  height: 40px;
  font-size: 13px;
  color: #c4b5fd;
}

.btn-fn {
  color: #d4d4d8;
  background: #1f1f25;
}

.btn-op {
  color: #c4b5fd;
  background: #1e1b2e;
  border-color: #3b2d64;
}

.btn-accent {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
  font-weight: 700;
}

.btn-accent:hover {
  background: var(--accent-hover);
}

.history-panel {
  display: flex;
  flex-direction: column;
}

.history-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: var(--muted);
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 10px;
}

.text-btn {
  background: none;
  border: none;
  color: var(--accent-hover);
  font-size: 12px;
  cursor: pointer;
}

.history-list {
  list-style: none;
  overflow-y: auto;
  max-height: 360px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.history-item {
  padding: 8px 10px;
  background: #09090b;
  border: 1px solid var(--border);
  border-radius: 8px;
  cursor: pointer;
  text-align: right;
  font-family: monospace;
}

.history-item small {
  display: block;
  color: var(--muted);
  font-size: 11px;
}

.history-item strong {
  font-size: 15px;
}`,
      },
      {
        path: 'app.js',
        language: 'javascript',
        content: `const exprEl = document.getElementById('expression');
const resultEl = document.getElementById('result');
const historyListEl = document.getElementById('history-list');
const sciPad = document.getElementById('sci-pad');
const modeStdBtn = document.getElementById('mode-std');
const modeSciBtn = document.getElementById('mode-sci');

let currentInput = '0';
let previousInput = '';
let operator = null;
let resetNext = false;
let history = JSON.parse(localStorage.getItem('lurk_calc_history') || '[]');

function updateDisplay() {
  resultEl.textContent = currentInput;
  const opSymbol = { '/': '÷', '*': '×', '-': '−', '+': '+' }[operator] || '';
  exprEl.textContent = previousInput ? \`\${previousInput} \${opSymbol}\` : '0';
}

function renderHistory() {
  historyListEl.innerHTML = '';
  if (history.length === 0) {
    const empty = document.createElement('li');
    empty.style.color = '#71717a';
    empty.style.fontSize = '12px';
    empty.textContent = 'No calculations yet.';
    historyListEl.appendChild(empty);
    return;
  }
  history.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'history-item';
    li.innerHTML = \`<small>\${item.expr} =</small><strong>\${item.res}</strong>\`;
    li.addEventListener('click', () => {
      currentInput = String(item.res);
      updateDisplay();
    });
    historyListEl.appendChild(li);
  });
}

function pushHistory(expr, res) {
  history.unshift({ expr, res });
  if (history.length > 20) history.pop();
  localStorage.setItem('lurk_calc_history', JSON.stringify(history));
  renderHistory();
}

function inputDigit(d) {
  if (resetNext) {
    currentInput = d === '.' ? '0.' : d;
    resetNext = false;
    updateDisplay();
    return;
  }
  if (d === '.' && currentInput.includes('.')) return;
  currentInput = currentInput === '0' && d !== '.' ? d : currentInput + d;
  updateDisplay();
}

function setOperator(op) {
  if (operator && !resetNext) {
    calculate();
  }
  previousInput = currentInput;
  operator = op;
  resetNext = true;
  updateDisplay();
}

function formatNumber(n) {
  if (!Number.isFinite(n)) return 'Error';
  return String(Number(n.toPrecision(12)));
}

function calculate() {
  if (!operator || !previousInput) return;
  const a = parseFloat(previousInput);
  const b = parseFloat(currentInput);
  let res = 0;
  switch (operator) {
    case '+': res = a + b; break;
    case '-': res = a - b; break;
    case '*': res = a * b; break;
    case '/': res = b === 0 ? NaN : a / b; break;
  }
  const opSymbol = { '/': '÷', '*': '×', '-': '−', '+': '+' }[operator];
  const formatted = formatNumber(res);
  pushHistory(\`\${previousInput} \${opSymbol} \${currentInput}\`, formatted);
  currentInput = formatted;
  previousInput = '';
  operator = null;
  resetNext = true;
  updateDisplay();
}

function applySci(fn) {
  const x = parseFloat(currentInput);
  let res = x;
  if (fn === 'sin') res = Math.sin(x);
  if (fn === 'cos') res = Math.cos(x);
  if (fn === 'tan') res = Math.tan(x);
  if (fn === 'sqrt') res = Math.sqrt(x);
  if (fn === 'sq') res = x * x;
  if (fn === 'pi') res = Math.PI;
  if (fn === 'ln') res = Math.log(x);
  if (fn === 'inv') res = 1 / x;
  const formatted = formatNumber(res);
  pushHistory(\`\${fn}(\${currentInput})\`, formatted);
  currentInput = formatted;
  resetNext = true;
  updateDisplay();
}

document.querySelectorAll('[data-num]').forEach((btn) => {
  btn.addEventListener('click', () => inputDigit(btn.dataset.num));
});

document.querySelectorAll('[data-op]').forEach((btn) => {
  btn.addEventListener('click', () => setOperator(btn.dataset.op));
});

document.querySelectorAll('[data-sci]').forEach((btn) => {
  btn.addEventListener('click', () => applySci(btn.dataset.sci));
});

document.querySelectorAll('[data-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const act = btn.dataset.action;
    if (act === 'clear') {
      currentInput = '0';
      previousInput = '';
      operator = null;
    } else if (act === 'delete') {
      currentInput = currentInput.length > 1 ? currentInput.slice(0, -1) : '0';
    } else if (act === 'percent') {
      currentInput = formatNumber(parseFloat(currentInput) / 100);
    } else if (act === 'negate') {
      currentInput = formatNumber(parseFloat(currentInput) * -1);
    } else if (act === 'equals') {
      calculate();
      return;
    }
    updateDisplay();
  });
});

modeStdBtn.addEventListener('click', () => {
  sciPad.classList.add('hidden');
  modeStdBtn.classList.add('active');
  modeSciBtn.classList.remove('active');
});

modeSciBtn.addEventListener('click', () => {
  sciPad.classList.remove('hidden');
  modeSciBtn.classList.add('active');
  modeStdBtn.classList.remove('active');
});

document.getElementById('clear-history').addEventListener('click', () => {
  history = [];
  localStorage.removeItem('lurk_calc_history');
  renderHistory();
});

window.addEventListener('keydown', (e) => {
  if (e.key >= '0' && e.key <= '9') inputDigit(e.key);
  if (e.key === '.') inputDigit('.');
  if (['+', '-', '*', '/'].includes(e.key)) setOperator(e.key);
  if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); calculate(); }
  if (e.key === 'Backspace') {
    currentInput = currentInput.length > 1 ? currentInput.slice(0, -1) : '0';
    updateDisplay();
  }
  if (e.key === 'Escape') {
    currentInput = '0';
    previousInput = '';
    operator = null;
    updateDisplay();
  }
});

renderHistory();
updateDisplay();`,
      },
      {
        path: 'README.md',
        language: 'markdown',
        content: `# Precision Calculator\n\nBuilt by Lurk AI Agent.\n\n### Features\n- Standard & Scientific calculation modes\n- Full keyboard input support\n- Persistent calculation history tape in LocalStorage`,
      },
    ],
  },
  {
    id: 'notes-app',
    name: 'Slate Notes Workspace',
    type: 'App',
    prompt: 'Build me a notes app.',
    summary: 'Full-featured markdown note-taking studio with notebook folders, live search, tag filters, word counters, and LocalStorage persistence.',
    keywords: ['notes', 'note', 'markdown', 'notebook', 'writing', 'todo', 'memo'],
    todos: [
      'Create application layout and sidebar',
      'Implement notebook and tag filtering',
      'Build real-time note editor with word count',
      'Add instant search across all notes',
      'Connect LocalStorage auto-save',
      'Add pin and delete note actions',
      'Test note creation and persistence',
      'Launch preview',
    ],
    suggestions: [
      'Make the buttons green',
      'Add markdown preview mode',
      'Add an export note as .txt button',
      'Add a checklist quick-insert button',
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
  <title>Slate Notes</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="notes-app">
    <aside class="sidebar">
      <div class="sidebar-top">
        <h1 class="brand">Slate Notes</h1>
        <button id="new-note-btn" class="primary-btn">+ New Note</button>
      </div>
      <input id="search-input" class="search-box" type="text" placeholder="Search notes..." />
      <div class="folder-tabs">
        <button data-folder="all" class="folder-btn active">All</button>
        <button data-folder="work" class="folder-btn">Work</button>
        <button data-folder="ideas" class="folder-btn">Ideas</button>
      </div>
      <div id="notes-list" class="notes-list"></div>
    </aside>

    <main class="editor-pane">
      <div class="editor-toolbar">
        <input id="note-title" class="title-input" type="text" placeholder="Note title..." />
        <div class="toolbar-actions">
          <select id="note-folder" class="folder-select">
            <option value="work">Work</option>
            <option value="ideas">Ideas</option>
          </select>
          <button id="delete-note-btn" class="danger-btn">Delete</button>
        </div>
      </div>
      <textarea id="note-body" class="body-textarea" placeholder="Write your thoughts..."></textarea>
      <footer class="editor-footer">
        <span id="word-count">0 words · 0 chars</span>
        <span id="save-status">Saved locally</span>
      </footer>
    </main>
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
  --panel: #121216;
  --border: #27272a;
  --text: #fafafa;
  --muted: #a1a1aa;
  --accent: #7c3aed;
}

* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, sans-serif; height: 100vh; overflow: hidden; }

.notes-app { display: grid; grid-template-columns: 280px 1fr; height: 100vh; }
@media (max-width: 680px) { .notes-app { grid-template-columns: 210px 1fr; } }

.sidebar { background: var(--panel); border-right: 1px solid var(--border); display: flex; flex-direction: column; padding: 16px; gap: 12px; }
.sidebar-top { display: flex; justify-content: space-between; align-items: center; }
.brand { font-size: 16px; font-weight: 700; }

.primary-btn { background: var(--accent); color: #fff; border: none; padding: 7px 12px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; }
.primary-btn:hover { opacity: 0.92; }

.search-box { background: #09090b; border: 1px solid var(--border); color: var(--text); padding: 8px 10px; border-radius: 8px; font-size: 13px; }
.folder-tabs { display: flex; gap: 6px; }
.folder-btn { flex: 1; background: #09090b; border: 1px solid var(--border); color: var(--muted); padding: 5px; border-radius: 6px; font-size: 12px; cursor: pointer; }
.folder-btn.active { background: var(--accent); border-color: var(--accent); color: #fff; }

.notes-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
.note-card { padding: 10px; border-radius: 8px; background: #09090b; border: 1px solid var(--border); cursor: pointer; }
.note-card.active { border-color: var(--accent); background: #191528; }
.note-card h4 { font-size: 13px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.note-card p { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.editor-pane { display: flex; flex-direction: column; height: 100vh; }
.editor-toolbar { display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; border-bottom: 1px solid var(--border); gap: 12px; }
.title-input { flex: 1; background: transparent; border: none; color: var(--text); font-size: 20px; font-weight: 700; outline: none; }
.toolbar-actions { display: flex; gap: 8px; align-items: center; }
.folder-select { background: var(--panel); color: var(--text); border: 1px solid var(--border); padding: 6px 10px; border-radius: 6px; font-size: 12px; }
.danger-btn { background: #271215; color: #f87171; border: 1px solid #5c1d24; padding: 6px 10px; border-radius: 6px; font-size: 12px; cursor: pointer; }

.body-textarea { flex: 1; background: transparent; border: none; color: #e4e4e7; padding: 24px; font-size: 15px; line-height: 1.65; resize: none; outline: none; }
.editor-footer { padding: 10px 24px; border-top: 1px solid var(--border); display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); font-family: monospace; }`,
      },
      {
        path: 'app.js',
        language: 'javascript',
        content: `const defaultNotes = [
  { id: '1', title: 'Product Roadmap Q4', folder: 'work', body: '1. Launch AI game builder preview\\n2. Add real-time code editor sync\\n3. Ship custom shader templates', updatedAt: Date.now() },
  { id: '2', title: 'Survival Game Mechanics', folder: 'ideas', body: '- Day/night lighting transitions\\n- Crafting bench recipe tree\\n- Procedural terrain chunks', updatedAt: Date.now() - 3600000 }
];

let notes = JSON.parse(localStorage.getItem('lurk_slate_notes') || 'null') || defaultNotes;
let activeId = notes[0]?.id || null;
let currentFolder = 'all';
let searchQuery = '';

const listEl = document.getElementById('notes-list');
const titleEl = document.getElementById('note-title');
const bodyEl = document.getElementById('note-body');
const folderEl = document.getElementById('note-folder');
const wordCountEl = document.getElementById('word-count');
const saveStatusEl = document.getElementById('save-status');

function saveNotes() {
  localStorage.setItem('lurk_slate_notes', JSON.stringify(notes));
  saveStatusEl.textContent = 'Saved just now';
}

function updateWordCount(text) {
  const words = text.trim() ? text.trim().split(/\\s+/).length : 0;
  wordCountEl.textContent = \`\${words} words · \${text.length} chars\`;
}

function renderList() {
  listEl.innerHTML = '';
  const filtered = notes.filter((n) => {
    const matchFolder = currentFolder === 'all' || n.folder === currentFolder;
    const matchSearch = (n.title + ' ' + n.body).toLowerCase().includes(searchQuery.toLowerCase());
    return matchFolder && matchSearch;
  });

  filtered.forEach((n) => {
    const card = document.createElement('div');
    card.className = 'note-card' + (n.id === activeId ? ' active' : '');
    card.innerHTML = \`<h4>\${n.title || 'Untitled Note'}</h4><p>\${n.body || 'Empty note...'}</p>\`;
    card.addEventListener('click', () => {
      activeId = n.id;
      loadActiveNote();
      renderList();
    });
    listEl.appendChild(card);
  });
}

function loadActiveNote() {
  const note = notes.find((n) => n.id === activeId);
  if (!note) {
    titleEl.value = '';
    bodyEl.value = '';
    updateWordCount('');
    return;
  }
  titleEl.value = note.title;
  bodyEl.value = note.body;
  folderEl.value = note.folder;
  updateWordCount(note.body);
}

titleEl.addEventListener('input', () => {
  const note = notes.find((n) => n.id === activeId);
  if (!note) return;
  note.title = titleEl.value;
  note.updatedAt = Date.now();
  saveNotes();
  renderList();
});

bodyEl.addEventListener('input', () => {
  const note = notes.find((n) => n.id === activeId);
  if (!note) return;
  note.body = bodyEl.value;
  note.updatedAt = Date.now();
  updateWordCount(note.body);
  saveNotes();
  renderList();
});

folderEl.addEventListener('change', () => {
  const note = notes.find((n) => n.id === activeId);
  if (!note) return;
  note.folder = folderEl.value;
  saveNotes();
  renderList();
});

document.getElementById('new-note-btn').addEventListener('click', () => {
  const newNote = {
    id: String(Date.now()),
    title: 'New Note',
    folder: currentFolder === 'all' ? 'work' : currentFolder,
    body: '',
    updatedAt: Date.now(),
  };
  notes.unshift(newNote);
  activeId = newNote.id;
  saveNotes();
  loadActiveNote();
  renderList();
  titleEl.focus();
});

document.getElementById('delete-note-btn').addEventListener('click', () => {
  if (notes.length <= 1) return;
  notes = notes.filter((n) => n.id !== activeId);
  activeId = notes[0]?.id || null;
  saveNotes();
  loadActiveNote();
  renderList();
});

document.getElementById('search-input').addEventListener('input', (e) => {
  searchQuery = e.target.value;
  renderList();
});

document.querySelectorAll('.folder-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.folder-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentFolder = btn.dataset.folder;
    renderList();
  });
});

loadActiveNote();
renderList();`,
      },
      {
        path: 'README.md',
        language: 'markdown',
        content: `# Slate Notes Workspace\n\nFast local note-taking web application with folders, search, and live word counters.`,
      },
    ],
  },
  {
    id: 'chat-app',
    name: 'GuildChat UI',
    type: 'App',
    prompt: 'Create a Discord-style chat UI.',
    summary: 'Real-time multi-channel community chat workspace with servers, channels, interactive bot teammates, reactions, and slash commands.',
    keywords: ['discord', 'chat', 'messenger', 'slack', 'channels', 'community'],
    todos: [
      'Create multi-column Discord-inspired layout',
      'Build server rail and channel navigation',
      'Implement message feed with reactions',
      'Add message composer with slash commands (/roll, /shrug)',
      'Implement simulated online bot responses',
      'Add member presence sidebar',
      'Test channel switching and live messages',
      'Launch preview',
    ],
    suggestions: [
      'Make the buttons green',
      'Add a voice channel connected bar',
      'Add message pinning',
      'Add a status selector for the user',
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
  <title>GuildChat</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="chat-layout">
    <nav class="channels-sidebar">
      <div class="server-header">Lurk Devs Guild</div>
      <div class="channel-group">Text Channels</div>
      <button data-channel="general" class="channel-btn active"># general</button>
      <button data-channel="showcase" class="channel-btn"># showcase</button>
      <button data-channel="gamedev" class="channel-btn"># gamedev</button>
      <div class="user-bar">
        <div class="avatar">Y</div>
        <div class="user-meta">
          <strong>You</strong>
          <span>Online</span>
        </div>
      </div>
    </nav>

    <main class="chat-main">
      <header class="chat-header">
        <span id="active-channel-title"># general</span>
        <span class="topic">Try /roll or /shrug in chat</span>
      </header>

      <div id="messages" class="messages-feed"></div>

      <form id="chat-form" class="chat-input-bar">
        <input id="chat-input" type="text" placeholder="Message #general..." autocomplete="off" />
        <button type="submit" class="send-btn">Send</button>
      </form>
    </main>

    <aside class="members-sidebar">
      <div class="channel-group">Online — 3</div>
      <div class="member-row"><span class="dot online"></span>Aria (Shader Bot)</div>
      <div class="member-row"><span class="dot online"></span>Kael (Engine Dev)</div>
      <div class="member-row"><span class="dot online"></span>You</div>
    </aside>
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
  --sidebar: #121216;
  --border: #27272a;
  --text: #fafafa;
  --muted: #a1a1aa;
  --accent: #7c3aed;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, sans-serif; height: 100vh; overflow: hidden; }
.chat-layout { display: grid; grid-template-columns: 220px 1fr 190px; height: 100vh; }
@media (max-width: 720px) { .chat-layout { grid-template-columns: 180px 1fr; } .members-sidebar { display: none; } }

.channels-sidebar, .members-sidebar { background: var(--sidebar); border-right: 1px solid var(--border); display: flex; flex-direction: column; padding: 14px; gap: 6px; }
.members-sidebar { border-right: none; border-left: 1px solid var(--border); }
.server-header { font-weight: 700; font-size: 15px; padding-bottom: 12px; border-bottom: 1px solid var(--border); margin-bottom: 6px; }
.channel-group { font-size: 11px; color: var(--muted); margin-top: 8px; margin-bottom: 4px; font-weight: 600; }
.channel-btn { text-align: left; background: transparent; border: none; color: var(--muted); padding: 8px 10px; border-radius: 6px; cursor: pointer; font-size: 14px; }
.channel-btn.active, .channel-btn:hover { background: #1f1f26; color: var(--text); }

.user-bar { margin-top: auto; display: flex; align-items: center; gap: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
.avatar { width: 32px; height: 32px; border-radius: 50%; background: var(--accent); display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 13px; }
.user-meta strong { display: block; font-size: 13px; }
.user-meta span { font-size: 11px; color: #22c55e; }

.chat-main { display: flex; flex-direction: column; height: 100vh; }
.chat-header { padding: 14px 20px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; font-weight: 600; }
.topic { font-size: 12px; color: var(--muted); font-weight: 400; }

.messages-feed { flex: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 14px; }
.msg { display: flex; gap: 12px; }
.msg-body strong { font-size: 14px; margin-right: 8px; }
.msg-body small { font-size: 11px; color: var(--muted); }
.msg-body p { font-size: 14px; color: #e4e4e7; margin-top: 4px; line-height: 1.45; }
.react-btn { margin-top: 6px; background: #18181b; border: 1px solid var(--border); color: var(--text); border-radius: 6px; padding: 2px 8px; font-size: 12px; cursor: pointer; }

.chat-input-bar { padding: 14px 20px; border-top: 1px solid var(--border); display: flex; gap: 10px; }
.chat-input-bar input { flex: 1; background: var(--sidebar); border: 1px solid var(--border); color: var(--text); padding: 10px 14px; border-radius: 8px; outline: none; }
.send-btn { background: var(--accent); color: #fff; border: none; padding: 0 18px; border-radius: 8px; font-weight: 600; cursor: pointer; }
.member-row { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); padding: 4px 0; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: #22c55e; }`,
      },
      {
        path: 'app.js',
        language: 'javascript',
        content: `const channels = {
  general: [
    { author: 'Aria (Shader Bot)', time: '10:14 AM', text: 'Welcome to the Lurk Devs Guild! Drop a message or test a slash command.', likes: 2 },
    { author: 'Kael (Engine Dev)', time: '10:16 AM', text: 'Just shipped the new 60fps WebGL voxel chunk renderer.', likes: 4 }
  ],
  showcase: [
    { author: 'Kael (Engine Dev)', time: 'Yesterday', text: 'Check out my procedural island generator built in 30 seconds!', likes: 7 }
  ],
  gamedev: [
    { author: 'Aria (Shader Bot)', time: '09:40 AM', text: 'Tip: Use requestAnimationFrame with delta time clamping for smooth physics.', likes: 5 }
  ]
};

let activeChannel = 'general';
const feedEl = document.getElementById('messages');
const inputEl = document.getElementById('chat-input');
const titleEl = document.getElementById('active-channel-title');

function renderMessages() {
  feedEl.innerHTML = '';
  (channels[activeChannel] || []).forEach((m) => {
    const div = document.createElement('div');
    div.className = 'msg';
    div.innerHTML = \`
      <div class="avatar">\${m.author[0]}</div>
      <div class="msg-body">
        <div><strong>\${m.author}</strong><small>\${m.time}</small></div>
        <p>\${m.text}</p>
        <button class="react-btn">👍 \${m.likes}</button>
      </div>
    \`;
    div.querySelector('.react-btn').addEventListener('click', () => {
      m.likes += 1;
      renderMessages();
    });
    feedEl.appendChild(div);
  });
  feedEl.scrollTop = feedEl.scrollHeight;
}

document.querySelectorAll('[data-channel]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-channel]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeChannel = btn.dataset.channel;
    titleEl.textContent = '# ' + activeChannel;
    inputEl.placeholder = 'Message #' + activeChannel + '...';
    renderMessages();
  });
});

document.getElementById('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  let txt = inputEl.value.trim();
  if (!txt) return;
  if (txt === '/roll') txt = '🎲 Rolled a ' + (Math.floor(Math.random() * 100) + 1) + ' (1-100)';
  if (txt === '/shrug') txt = '¯\\\\_(ツ)_/¯';

  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  channels[activeChannel].push({ author: 'You', time: now, text: txt, likes: 1 });
  inputEl.value = '';
  renderMessages();

  setTimeout(() => {
    const replies = [
      'That looks awesome! Let us test it in the live preview.',
      'Nice! Have you tried adding keyboard shortcuts to that?',
      'Clean implementation. Frame timing stays locked at 60fps.'
    ];
    const reply = replies[Math.floor(Math.random() * replies.length)];
    channels[activeChannel].push({ author: 'Aria (Shader Bot)', time: now, text: reply, likes: 1 });
    renderMessages();
  }, 900);
});

renderMessages();`,
      },
      {
        path: 'README.md',
        language: 'markdown',
        content: `# GuildChat UI\n\nMulti-channel community chat app with interactive bots, reactions, and slash commands.`,
      },
    ],
  },
];
