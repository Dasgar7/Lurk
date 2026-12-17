import type { ProjectSpec } from '../projects';

export interface TemplateParts {
  html: string;
  css: string;
  js: string;
}

export function esc(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const PALETTES: Record<ProjectSpec['palette'], { primary: string; accent: string; primaryDark: string }> = {
  violet: { primary: '#7c3aed', accent: '#ec4899', primaryDark: '#8b5cf6' },
  blue: { primary: '#2563eb', accent: '#06b6d4', primaryDark: '#60a5fa' },
  emerald: { primary: '#059669', accent: '#84cc16', primaryDark: '#34d399' },
  rose: { primary: '#e11d48', accent: '#f97316', primaryDark: '#fb7185' },
  amber: { primary: '#d97706', accent: '#ef4444', primaryDark: '#fbbf24' },
  slate: { primary: '#334155', accent: '#7c3aed', primaryDark: '#94a3b8' },
};

export function appCss(spec: ProjectSpec, extra: string): string {
  const pal = PALETTES[spec.palette];
  return `:root {
  --primary: ${pal.primary};
  --primary-hover: ${pal.primaryDark};
  --accent: ${pal.accent};
  --bg: #f6f7fb;
  --surface: #ffffff;
  --surface-2: #eef1f7;
  --text: #101322;
  --muted: #5d6478;
  --border: rgba(16, 19, 34, 0.12);
  --shadow: 0 18px 50px -28px rgba(16, 19, 34, 0.38);
  --radius: 18px;
  --danger: #dc2626;
  --ok: #059669;
  --header: rgba(255, 255, 255, 0.82);
}
[data-theme="dark"] {
  --bg: #0c0e16;
  --surface: #151925;
  --surface-2: #1d2232;
  --text: #f3f5fb;
  --muted: #9aa3b8;
  --border: rgba(255, 255, 255, 0.1);
  --shadow: 0 22px 60px -30px rgba(0, 0, 0, 0.85);
  --primary: ${pal.primaryDark};
  --primary-hover: ${pal.primary};
  --header: rgba(12, 14, 22, 0.82);
  --danger: #fb7185;
  --ok: #34d399;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; min-height: 100%; }
body {
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  transition: background .2s ease, color .2s ease;
}
button, input, textarea, select { font: inherit; color: inherit; }
button { cursor: pointer; }
a { color: var(--primary); }
.app-shell { max-width: 1080px; margin: 0 auto; padding: 0 18px 56px; }
.topbar {
  position: sticky; top: 0; z-index: 20;
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 16px 0; margin-bottom: 12px;
  background: linear-gradient(to bottom, var(--header) 70%, transparent);
  backdrop-filter: blur(14px);
}
.brand { display: flex; align-items: center; gap: 10px; min-width: 0; font-weight: 800; letter-spacing: -0.02em; font-size: 18px; }
.brand-mark {
  width: 34px; height: 34px; border-radius: 11px; display: grid; place-items: center; flex: none;
  background: linear-gradient(135deg, var(--primary), var(--accent)); color: #fff; font-weight: 800;
  box-shadow: 0 8px 20px -8px var(--primary);
}
.brand-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.top-actions { display: flex; align-items: center; gap: 8px; flex: none; }
.icon-btn {
  width: 40px; height: 40px; border-radius: 12px; border: 1px solid var(--border);
  background: var(--surface); display: inline-grid; place-items: center; transition: transform .12s ease, background .15s ease;
}
.icon-btn:hover { background: var(--surface-2); }
.icon-btn:active { transform: scale(0.95); }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 44px; padding: 0 18px; border-radius: 13px; border: 1px solid var(--border);
  background: var(--surface); font-weight: 650; text-decoration: none; transition: transform .12s ease, background .15s ease, box-shadow .15s ease;
}
.btn:hover { background: var(--surface-2); }
.btn:active { transform: scale(0.98); }
.btn-primary { background: var(--primary); border-color: transparent; color: #fff; box-shadow: 0 12px 24px -14px var(--primary); }
.btn-primary:hover { background: var(--primary-hover); }
.btn-ghost { background: transparent; }
.btn-danger { color: var(--danger); }
.btn-sm { min-height: 36px; padding: 0 12px; border-radius: 10px; font-size: 13px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); }
.input, textarea.input, select.input {
  width: 100%; min-height: 46px; padding: 10px 14px; border-radius: 13px;
  border: 1px solid var(--border); background: var(--surface); outline: none; transition: border-color .15s ease, box-shadow .15s ease;
}
.input:focus { border-color: var(--primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 18%, transparent); }
.input::placeholder { color: var(--muted); }
.muted { color: var(--muted); }
.pill {
  display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 0 11px; border-radius: 999px;
  background: color-mix(in srgb, var(--primary) 12%, transparent); color: var(--primary); font-size: 12px; font-weight: 700;
}
.page-head { padding: 20px 0 18px; }
.page-head h1 { margin: 0 0 6px; font-size: clamp(28px, 5vw, 42px); line-height: 1.08; letter-spacing: -0.04em; }
.page-head p { margin: 0; color: var(--muted); max-width: 62ch; }
.row { display: flex; align-items: center; gap: 10px; }
.wrap { flex-wrap: wrap; }
.grow { flex: 1; min-width: 0; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); border: 0; }
.empty { padding: 34px 18px; text-align: center; color: var(--muted); }
.toast {
  position: fixed; left: 50%; bottom: 24px; transform: translate(-50%, 20px); z-index: 100;
  background: var(--text); color: var(--bg); padding: 11px 16px; border-radius: 12px; font-weight: 650; font-size: 14px;
  opacity: 0; pointer-events: none; transition: opacity .2s ease, transform .2s ease; max-width: calc(100vw - 32px);
}
.toast.show { opacity: 1; transform: translate(-50%, 0); }
@media (max-width: 640px) {
  .app-shell { padding: 0 14px 44px; }
  .topbar { padding: 12px 0; }
  .brand { font-size: 16px; }
  .hide-mobile { display: none !important; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
}
${extra}
`;
}

export function htmlDoc(spec: ProjectSpec, body: string, extraHead = ''): string {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="${PALETTES[spec.palette].primary}">
  <meta name="description" content="${esc(spec.tagline)}">
  <title>${esc(spec.name)}</title>
  <link rel="stylesheet" href="styles.css">
  ${extraHead}
  <script src="app.js" defer></script>
</head>
<body data-lurk-app="${spec.archetype}">
${body}
<div class="toast" id="toast" role="status" aria-live="polite"></div>
</body>
</html>
`;
}

export function topbar(spec: ProjectSpec, subtitle = ''): string {
  const initial = esc(spec.name.trim().charAt(0).toUpperCase() || 'L');
  return `<header class="topbar">
  <div class="brand"><span class="brand-mark" aria-hidden="true">${initial}</span><span class="brand-name">${esc(spec.name)}</span>${subtitle ? `<span class="pill hide-mobile">${esc(subtitle)}</span>` : ''}</div>
  <div class="top-actions">
    <button class="icon-btn" id="themeToggle" type="button" aria-label="Switch color theme" title="Switch light or dark theme">◐</button>
  </div>
</header>`;
}

/** Shared browser-side helpers injected into every generated app.js. */
export function jsPrelude(spec: ProjectSpec): string {
  return `(function () {
  'use strict';
  var STORAGE_KEY = ${JSON.stringify(spec.storageKey)};
  var memoryStore = {};
  function readStore(key, fallback) {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY + ':' + key);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) {}
    return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : fallback;
  }
  function writeStore(key, value) {
    memoryStore[key] = value;
    try { window.localStorage.setItem(STORAGE_KEY + ':' + key, JSON.stringify(value)); } catch (e) {}
  }
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  var toastTimer = null;
  function toast(message) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  var themeBtn = $('#themeToggle');
  var savedTheme = readStore('theme', 'light');
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
  }
  applyTheme(savedTheme === 'dark' ? 'dark' : 'light');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      writeStore('theme', next);
    });
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function formatDate(value) {
    try { return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
    catch (e) { return ''; }
  }
  window.__LURK_APP__ = { name: ${JSON.stringify(spec.name)}, type: ${JSON.stringify(spec.archetype)} };
`;
}
