import vm from 'node:vm';
import { callGnxSmith, removeLeadingRefusal, type SmithMessage } from './gnxSmithClient';
import { fallbackChain, routeModels, markModelFailure, markModelSuccess, recoverGnxSmith, type ModelTask } from './modelRouter';
import type { Archetype, FileLanguage, ProjectFile, ProjectSpec } from './projects';
import { brandFilesForSpec, ensureHtmlBrandTags } from '../src/utils/brandAssets';
import { safeLog } from './config';

export type Palette = ProjectSpec['palette'];
export type ProjectKind = 'game' | 'website' | 'app';

export const SMITH_PALETTES: Record<Palette, { primary: string; accent: string }> = {
  violet: { primary: '#7C3AED', accent: '#A855F7' },
  blue: { primary: '#2563EB', accent: '#38BDF8' },
  emerald: { primary: '#059669', accent: '#34D399' },
  rose: { primary: '#E11D48', accent: '#FB7185' },
  amber: { primary: '#D97706', accent: '#FBBF24' },
  slate: { primary: '#334155', accent: '#64748B' },
};

const PALETTE_NAMES: Palette[] = ['violet', 'blue', 'emerald', 'rose', 'amber', 'slate'];
const GAME_ARCHETYPES = new Set<Archetype>(['snake', '2048', 'memory', 'ttt', 'breakout', 'game']);
const WEBSITE_ARCHETYPES = new Set<Archetype>(['landing', 'portfolio', 'website']);
const SCRIPT_ORDER = ['store.js', 'api.js', 'game.js', 'app.js'];

export class SmithBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SmithBuildError';
  }
}

export function stripCodeFence(raw: string): string {
  let text = (raw || '').trim();
  const fence = text.match(/```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  return text.replace(/^```[a-zA-Z0-9_-]*\s*/i, '').replace(/```\s*$/i, '').trim();
}

export function projectKind(archetype: Archetype): ProjectKind {
  if (GAME_ARCHETYPES.has(archetype)) return 'game';
  if (WEBSITE_ARCHETYPES.has(archetype)) return 'website';
  return 'app';
}

function stripStringsAndComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/`(?:\\.|[^`\\])*`/g, '``');
}

function bracketBalance(text: string, open: string, close: string): number {
  const clean = stripStringsAndComments(text);
  let depth = 0;
  for (const ch of clean) {
    if (ch === open) depth += 1;
    else if (ch === close) depth -= 1;
  }
  return depth;
}

/**
 * True when a model answer stops in the middle of a file. Lurk then asks the
 * same model to continue from the exact stop point, so a build never ends
 * half written.
 */
export function looksTruncated(filePath: string, raw: string): boolean {
  const text = stripCodeFence(raw);
  if (!text) return true;
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html')) return !/<\/html\s*>/i.test(text);
  if (lower.endsWith('.css')) return bracketBalance(text, '{', '}') !== 0;
  if (lower.endsWith('.js')) {
    if (bracketBalance(text, '{', '}') !== 0) return true;
    if (bracketBalance(text, '(', ')') !== 0) return true;
    if (bracketBalance(text, '[', ']') !== 0) return true;
    const trimmed = text.trim();
    if (trimmed && !/[;}]$/.test(trimmed)) return true;
    return false;
  }
  return false;
}

function mergeContinuation(base: string, extraRaw: string): string {
  const extra = stripCodeFence(extraRaw)
    .replace(/^<script[^>]*>/i, '')
    .replace(/<\/script\s*>$/i, '')
    .trim();
  if (!extra) return base;
  // If the model restarted the file instead of continuing it, keep the new copy.
  if (extra.length > Math.max(400, base.length * 0.7)) return extra;
  return `${base.trimEnd()}\n${extra.trimStart()}`;
}

export function filesForSpec(spec: ProjectSpec): string[] {
  const kind = projectKind(spec.archetype);
  const brand = ['favicon.svg', 'icon.svg', 'og-image.svg'];
  if (kind === 'game') return ['index.html', 'styles.css', 'game.js', 'app.js', ...brand, 'README.md'];
  if (kind === 'website' || localOnlySpec(spec)) return ['index.html', 'styles.css', 'app.js', ...brand, 'README.md'];
  return ['index.html', 'styles.css', 'store.js', 'api.js', 'app.js', ...brand, 'README.md'];
}

function languageForPath(filePath: string): FileLanguage {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  return 'plaintext';
}

function scriptTagsFor(paths: string[]): string {
  return paths
    .filter((filePath) => filePath.endsWith('.js'))
    .sort((a, b) => {
      const ai = SCRIPT_ORDER.indexOf(a);
      const bi = SCRIPT_ORDER.indexOf(b);
      return (ai === -1 ? 50 : ai) - (bi === -1 ? 50 : bi);
    })
    .map((filePath) => `  <script src="${filePath}"${filePath === 'app.js' ? ' defer' : ''}></script>`)
    .join('\n');
}

export function ensureHtmlAssets(html: string, files: string[], spec?: Pick<ProjectSpec, 'name' | 'tagline' | 'prompt'>): string {
  let text = html;
  if (/<html[\s>]/i.test(text) && !/href=["']styles\.css["']/i.test(text)) {
    if (/<\/head\s*>/i.test(text)) text = text.replace(/<\/head\s*>/i, '  <link rel="stylesheet" href="styles.css">\n</head>');
    else text = text.replace(/<html([^>]*)>/i, '<html$1>\n<head>\n  <link rel="stylesheet" href="styles.css">\n</head>');
  }
  text = ensureHtmlBrandTags(text, spec || { name: 'App', tagline: '', prompt: '' });
  const jsFiles = files.filter((filePath) => filePath.endsWith('.js'));
  for (const filePath of jsFiles) {
    const pattern = new RegExp(`src=["']${filePath.replace('.', '\\.')}["']`, 'i');
    if (!pattern.test(text)) {
      const tag = `  <script src="${filePath}"${filePath === 'app.js' ? ' defer' : ''}></script>`;
      if (/<\/body\s*>/i.test(text)) text = text.replace(/<\/body\s*>/i, `${tag}\n</body>`);
      else text = `${text}\n${tag}`;
    }
  }
  text = ensureFormMessage(text);
  return text.trim();
}

/**
 * Every form gets one message element for its result text. The page prompts
 * ask for it, and this guarantees the element exists so app.js can write the
 * success text into #form-message without hitting a null element.
 */
export function ensureFormMessage(html: string): string {
  if (!/<form\b/i.test(html)) return html;
  if (/\bid\s*=\s*["']form-message["']/i.test(html)) return html;
  const tag = '<p id="form-message" role="status" aria-live="polite"></p>';
  const index = html.search(/<\/form\s*>/i);
  if (index >= 0) return `${html.slice(0, index)}${tag}\n${html.slice(index)}`;
  return html;
}

/** Close (or drop) surplus <div> tags so a good page is never left broken. */
export function balanceDivs(html: string): string {
  const opens = (html.match(/<div\b[^>]*>/gi) || []).length;
  const closes = (html.match(/<\/div\s*>/gi) || []).length;
  if (opens === closes) return html;
  let text = html;
  if (opens > closes) {
    const missing = '</div>'.repeat(opens - closes);
    if (/<\/body\s*>/i.test(text)) text = text.replace(/<\/body\s*>/i, `${missing}\n</body>`);
    else text = `${text}\n${missing}`;
  } else {
    let extra = closes - opens;
    while (extra > 0) {
      const idx = text.toLowerCase().lastIndexOf('</div>');
      if (idx < 0) break;
      text = text.slice(0, idx) + text.slice(idx + 6);
      extra -= 1;
    }
  }
  return text;
}

function extractHtml(raw: string): string {
  let text = stripCodeFence(raw);
  const start = text.search(/<!doctype\s+html|<html[\s>]/i);
  if (start > 0) text = text.slice(start);
  const endMatch = text.match(/<\/html\s*>/i);
  if (endMatch && endMatch.index !== undefined) text = text.slice(0, endMatch.index + endMatch[0].length);
  if (/<html[\s>]/i.test(text) && !/<!doctype\s+html>/i.test(text)) text = `<!DOCTYPE html>\n${text}`;
  if (/<html[\s>]/i.test(text) && !/<\/html\s*>/i.test(text)) text = `${text}\n</html>`;
  return text.trim();
}

export function extractCss(raw: string): string {
  let text = stripCodeFence(raw);
  text = text.replace(/^<\/?style[^>]*>/gi, '').replace(/<\/style\s*>/gi, '').trim();
  const firstBrace = text.indexOf('{');
  if (firstBrace > 0) {
    const before = text.slice(0, firstBrace).trim();
    const looksLikeCss = /[.#:[\]*>+~@]|^(html|body|:root)\b/i.test(before) || /[{};:]/.test(before);
    if (!looksLikeCss && before.length < 160) {
      const selectorStart = text.lastIndexOf('\n', firstBrace);
      text = text.slice(selectorStart >= 0 ? selectorStart + 1 : 0);
    }
  }
  return text.trim();
}

/**
 * Repairs missing or extra braces in model-written CSS. A small model often
 * closes a rule late or leaves the last rule open. Unclosed plain rules get a
 * closing brace before the next rule starts, and the file is closed at the
 * end. Stray closing braces with no open block are dropped. Strings and
 * comments are kept as they are.
 */
export function balanceCss(raw: string): string {
  const text = String(raw || '');
  let out = '';
  const stack: boolean[] = []; // true = block may hold nested rules (@media, @keyframes, nesting)
  let preludeStart = 0; // index in out where the current rule prelude starts
  let prelude = '';
  let i = 0;
  const pushPrelude = (part: string) => { prelude = (prelude + part).slice(-400); };
  const endPrelude = () => { prelude = ''; preludeStart = out.length; };
  while (i < text.length) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      const chunk = text.slice(i, stop);
      out += chunk;
      pushPrelude(chunk);
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === ch) { j += 1; break; }
        j += 1;
      }
      const chunk = text.slice(i, j);
      out += chunk;
      pushPrelude(chunk);
      i = j;
      continue;
    }
    if (ch === '{') {
      const head = prelude.trim();
      const atRule = head.startsWith('@');
      const nests = atRule || head.includes('&');
      // A plain rule cannot hold another rule. Close an open plain rule first.
      if (stack.length && stack[stack.length - 1] === false && !nests) {
        const ownPrelude = out.slice(preludeStart);
        stack.pop();
        out = out.slice(0, preludeStart).replace(/\s*$/, '') + '\n}\n' + ownPrelude.replace(/^\s+/, '');
      }
      stack.push(nests || !!stack[stack.length - 1]);
      out += ch;
      endPrelude();
      i += 1;
      continue;
    }
    if (ch === '}') {
      endPrelude();
      if (!stack.length) { i += 1; continue; } // stray closing brace
      stack.pop();
      out += ch;
      endPrelude();
      i += 1;
      continue;
    }
    out += ch;
    if (ch === ';') endPrelude();
    else pushPrelude(ch);
    i += 1;
  }
  if (stack.length) out = out.replace(/\s*$/, '') + '\n' + '}\n'.repeat(stack.length);
  return out;
}

function extractJs(raw: string): string {
  let text = stripCodeFence(raw);
  text = text.replace(/^<script[^>]*>/i, '').replace(/<\/script\s*>$/i, '').trim();
  const lines = text.split('\n');
  const looksLikeCode = (line: string) =>
    /^\s*(?:\/\/|\/\*|\*|const\b|let\b|var\b|function\b|async\b|document\b|window\b|'use strict'|"use strict"|class\b|export\b|import\b|\(|\{|\[|[a-zA-Z_$][\w$]*\s*=)/.test(line);
  while (lines.length && !looksLikeCode(lines[0]) && lines[0].trim().length > 0) lines.shift();
  text = lines.join('\n').trim();
  const endScript = text.search(/<\/script\s*>/i);
  if (endScript > 0) text = text.slice(0, endScript).trim();
  return text;
}

function extractBalancedObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return text.slice(start);
}

export function extractJsonObject(raw: string): any | null {
  const text = stripCodeFence(raw).replace(/```(?:json)?/gi, '').trim();
  const candidate = extractBalancedObject(text);
  if (!candidate) return null;
  try {
    return JSON.parse(candidate.replace(/,\s*}/g, '}').replace(/,\s*]/g, ']'));
  } catch {
    const pick = (key: string) => candidate.match(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`, 'i'))?.[1];
    const name = pick('name');
    const tagline = pick('tagline');
    const palette = pick('palette');
    const featureMatch = candidate.match(/"features"\s*:\s*\[([^\]]*)\]/i);
    if (!name && !tagline && !palette && !featureMatch) return null;
    const features = featureMatch ? Array.from(featureMatch[1].matchAll(/"([^"]+)"/g)).map((m) => m[1]) : [];
    return { name, tagline, palette, features };
  }
}

function cleanFeatureList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter((item) => item.length >= 2 && item.length <= 80).slice(0, 8);
}

function detectPalette(prompt: string): Palette {
  const lower = prompt.toLowerCase();
  if (/\b(blue|ocean|sky|cyan|aqua)\b/.test(lower)) return 'blue';
  if (/\b(green|emerald|mint|forest|nature|eco)\b/.test(lower)) return 'emerald';
  if (/\b(pink|rose|red|crimson|love)\b/.test(lower)) return 'rose';
  if (/\b(orange|yellow|amber|gold|warm|sunset)\b/.test(lower)) return 'amber';
  if (/\b(black|white|gray|grey|minimal|monochrome)\b/.test(lower)) return 'slate';
  return 'violet';
}

export function kindFromPrompt(prompt: string): Archetype {
  const lower = prompt.toLowerCase();
  if (/\bsnake\b/.test(lower)) return 'snake';
  if (/\b2048\b/.test(lower)) return '2048';
  if (/\bmemory\b.*\bgame\b|\bmatching pairs?\b/.test(lower)) return 'memory';
  if (/\btic[- ]?tac[- ]?toe\b/.test(lower)) return 'ttt';
  if (/\bbreakout\b|\bbrick breaker\b/.test(lower)) return 'breakout';
  // Games people ask for by name, without the word "game".
  if (/\b(minecraft|roblox|terraria|fortnite|among us|voxel|block[- ]?building|block[- ]?world|block world|survival craft|crafting game)\b/.test(lower)) return 'game';
  if (/\b(game|arcade|platformer|shooter|puzzle game|canvas game|html5 game|3d (game|world|scene)|racing game|fps|sandbox game)\b/.test(lower)) return 'game';
  if (/\blanding page\b/.test(lower)) return 'landing';
  if (/\btodo\b|\bto-do\b|\btask (manager|list|app)\b/.test(lower)) return 'todo';
  if (/\bnotes?\b|\bnotebook\b|\bjournal\b/.test(lower)) return 'notes';
  if (/\bexpense\b|\bbudget\b|\bfinance\b/.test(lower)) return 'expense';
  if (/\bstore\b|\bshop\b|\becommerce\b|\bmarketplace\b/.test(lower)) return 'store';
  if (/\bportfolio\b|\bresume\b/.test(lower)) return 'portfolio';
  if (/\bquiz\b|\btrivia\b|\bflash ?cards?\b/.test(lower)) return 'quiz';
  if (/\bcalculator\b|\bconverter\b/.test(lower)) return 'calculator';
  if (/\bpomodoro\b|\btimer\b/.test(lower)) return 'pomodoro';
  if (/\bhabit\b|\bwater tracker\b/.test(lower)) return 'habit';
  if (/\bweather\b|\bforecast\b/.test(lower)) return 'weather';
  if (/\brecipe\b|\bcookbook\b/.test(lower)) return 'recipe';
  if (/\bevent\b|\bbooking\b|\bappointment\b|\bcalendar\b/.test(lower)) return 'events';
  if (/\binstagram\b|\bphoto (feed|app|share)|\bsocial (app|network|feed)|\bpinterest\b|\bfeed app\b/.test(lower)) return 'app';
  if (/\byoutube\b|\bvideo (app|site|platform|clone)|\bstreaming (app|site|platform)/.test(lower)) return 'app';
  if (/\bclone\b/.test(lower) && /\b(app|tool|site|platform|service)\b/.test(lower)) return 'app';
  if (/\bchat\b|\bmessenger\b/.test(lower)) return 'chat';
  if (/\b(website|web site|marketing site|homepage|home page)\b/.test(lower)) return 'website';
  if (/\b(full[- ]?stack|dashboard|saas|crm|admin panel|workspace app)\b/.test(lower)) return 'app';
  if (/\b(app|application|tool|tracker|manager)\b/.test(lower)) return 'app';
  return 'landing';
}

function fallbackName(prompt: string): string {
  const quoted = prompt.match(/\bcalled\s+["“']?([^"”'\n.,]{2,42})/i) || prompt.match(/\bnamed\s+["“']?([^"”'\n.,]{2,42})/i);
  if (quoted) return quoted[1].trim().slice(0, 48);
  const cleaned = prompt
    .replace(/^(please\s+)?(build|create|make|design|develop|generate|code|implement)\s+(me\s+)?(a|an|the|my|our)?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = (cleaned || 'New project').split(' ').slice(0, 4).join(' ');
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 48);
}

export interface SmithStreamMeta {
  path?: string;
  stepId?: string;
}

export interface SmithFileCallbacks {
  model?: string;
  task?: ModelTask;
  signal?: AbortSignal;
  /** Epoch ms. Model calls stop when the build runs past this time. */
  deadline?: number;
  onNote?: (note: string) => void;
  onDelta?: (delta: string, meta?: SmithStreamMeta) => void;
  onFile?: (path: string, content: string) => void;
  /** Called with the catalog id of each model that answered. */
  onModelUsed?: (id: string) => void;
  /** Called before Smith starts writing or editing a file. */
  onFileStart?: (path: string) => void | Promise<void>;
  /** Called before Smith starts repairing a file. */
  onRepairStart?: (path: string) => void | Promise<void>;
  onRepairDone?: (path: string) => void;
  /** Called when a new attempt starts so the live code preview can clear. */
  onStreamReset?: (path: string, stepId?: string) => void;
}

const BASE_RULES = [
  'You are the coding engine inside Lurk.',
  'You write complete, production-quality multi-file web projects that a total beginner can use with no setup.',
  'Choose the design system, palette, typography, layout, motion, and aesthetic specifically for what the user asked for. Do not reuse a generic violet theme.',
  'Prefer plain HTML, CSS, and JavaScript. Three.js from a CDN is allowed when the user asks for 3D or WebGL.',
  'Every app is full-stack when it needs accounts or shared data: the page, the interface logic, and the data layer. A simple landing page or local-only tool uses plain DOM code and localStorage. Use window.LurkApp only when the project needs accounts, shared data, or a server. Never put secret values in client code; call window.LurkApp.secrets.fetch so the server uses the stored secret.',
  'window.LurkApp.db is the database with these methods: db.list(collection), db.get(collection, id), db.create(collection, item), db.update(collection, id, patch), db.remove(collection, id); kv.get(key), kv.set(key, value), kv.del(key); auth.register, auth.login, auth.me, auth.logout; secrets.fetch(url, options). There is no db.fetch. window.LurkApp.auth is real sign up, login, me, and logout. For a simple page form, window.LurkApp.db.create(collection, item) or localStorage is enough.',
  'Write short, simple code. Build only what the user asked for. Do not add extra features, extra database calls, or repeated blocks. Each block of code must appear once.',
  'For a simple tool or landing page that does not need accounts or shared server data, use localStorage and plain DOM code. Use window.LurkApp only when the user asks for accounts, shared data, or a server.',
  'Every form must have a <button type="submit"> inside it and an empty message element for the result, for example <p id="form-message" role="status"></p>. A submit handler with event.preventDefault() writes a clear success message into #form-message. Never use alert() or confirm(), and never put action= or method= on a form. Handle the form fully in the page: do not call fetch() or post to a server address.',
  'Guard optional elements: const el = document.querySelector(...); if (el) { ... }. Only use element ids and classes that exist in index.html.',
  'Never leave placeholder text, TODO comments, lorem ipsum, or unfinished stubs. Every button must do something real.',
  'Write content specific to the user idea: real headings, copy, menu items, prices, sections, labels, and working controls. Never output a generic template or a list of placeholder items.',
  'Reply with ONLY the file content. No explanation. No markdown code fences.',
].join(' ');

/** Keeps long prompts whole. Only very large prompts are trimmed, and both ends stay. */
export function promptBrief(prompt: string, max = 9000): string {
  const text = String(prompt || '').trim();
  if (text.length <= max) return text;
  const head = text.slice(0, Math.floor(max * 0.65));
  const tail = text.slice(-Math.floor(max * 0.3));
  return `${head}\n...\n${tail}`;
}

async function askSmith(
  messages: SmithMessage[],
  options: { maxTokens: number; temperature?: number; timeoutMs?: number; attempts?: number; model?: string; task?: ModelTask; signal?: AbortSignal; deadline?: number; onDelta?: (d: string) => void; onNote?: (note: string) => void; onModelUsed?: (id: string) => void }
): Promise<string> {
  const task = options.task || 'code';
  const chain = options.model ? fallbackChain(options.model, task) : routeModels(task);
  // At most three models per call, so a build never sits on a long chain of
  // slow free models. After that the caller's local fallback finishes the job.
  const fallback = (chain.length ? chain : fallbackChain(undefined, task)).slice(0, 3);
  let lastError: unknown;
  const skipped = new Set<string>();
  let smithRecovered = false;
  for (let i = 0; i < fallback.length; i++) {
    const id = fallback[i];
    if (skipped.has(id)) continue;
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (options.deadline && Date.now() > options.deadline) {
      throw new Error('The build reached its time budget for this file.');
    }
    if (i > 0) options.onNote?.('Trying another free model…');
    const startedAt = Date.now();
    try {
      const result = await callGnxSmith(messages, {
        model: id,
        maxTokens: options.maxTokens,
        temperature: options.temperature ?? 0.25,
        // Smith runs on a slow free CPU. Give it the full time we budgeted for
        // the file instead of the smaller cap used for external models.
        timeoutMs: i === 0 ? (id === 'gnx-smith' ? (options.timeoutMs ?? 120_000) : Math.min(options.timeoutMs ?? 120_000, 90_000)) : Math.min(options.timeoutMs ?? 45_000, 40_000),
        // Smith can be waking up. Wait for it instead of falling back to a template.
        attempts: i === 0 ? (id === 'gnx-smith' ? 3 : (options.attempts ?? 2)) : 1,
        // Smith's tunnel drops silent requests after about 100 seconds. Streaming
        // keeps tokens flowing, so one slow Smith file can finish.
        stream: id === 'gnx-smith' ? true : Boolean(options.onDelta),
        onDelta: options.onDelta,
        signal: options.signal,
      });
      const text = removeLeadingRefusal(result.text || '').trim();
      if (!text) throw new Error('The model returned an empty answer.');
      markModelSuccess(id, Date.now() - startedAt);
      options.onModelUsed?.(id);
      return text;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      // Smith on a slow CPU can take minutes for one file. A timeout does not
      // mean the server is broken. Do not retry at once and do not switch to
      // another model. The file writer starts a fresh try with its full budget.
      if (id === 'gnx-smith' && /timed out|aborted/i.test(message)) {
        safeLog('[smith] gnx-smith timed out. Wait for a new try instead of switching models.');
        throw error;
      }
      const status = /\b429\b/.test(message) ? 429 : /\b5\d\d\b/.test(message) ? 503 : undefined;
      safeLog(`[smith] ${id} failed: ${message.slice(0, 180)}`);
      markModelFailure(id, status);
      // Smith failed. Refresh its address from url.json and try it once more
      // before moving to an external fallback model.
      if (id === 'gnx-smith' && !smithRecovered) {
        smithRecovered = true;
        options.onNote?.('Refreshing the Smith address and trying again…');
        const healthy = await recoverGnxSmith();
        if (healthy) {
          try {
            const retry = await callGnxSmith(messages, {
              model: 'gnx-smith',
              maxTokens: options.maxTokens,
              temperature: options.temperature ?? 0.25,
              timeoutMs: options.timeoutMs ?? 120_000,
              attempts: 2,
              stream: true,
              onDelta: options.onDelta,
              signal: options.signal,
            });
            const text = removeLeadingRefusal(retry.text || '').trim();
            if (text) {
              markModelSuccess('gnx-smith');
              options.onModelUsed?.('gnx-smith');
              return text;
            }
          } catch (retryError) {
            if (retryError instanceof DOMException && retryError.name === 'AbortError') throw retryError;
            lastError = retryError;
            markModelFailure('gnx-smith');
          }
        }
      }
      if (status === 429 && id.startsWith('ovh-')) {
        for (const other of fallback) {
          if (other.startsWith('ovh-')) skipped.add(other);
        }
        options.onNote?.('A free model is busy. Trying the next available model…');
      }
    }
  }
  const primary = fallback[0];
  if (primary && !(primary === 'gnx-smith' && smithRecovered) && !(options.deadline && Date.now() > options.deadline)) {
    try {
      options.onNote?.('Trying again…');
      const result = await callGnxSmith(messages, {
        model: primary,
        maxTokens: options.maxTokens,
        temperature: options.temperature ?? 0.25,
        timeoutMs: primary === 'gnx-smith' ? (options.timeoutMs ?? 120_000) : Math.max(options.timeoutMs ?? 90_000, 90_000),
        attempts: 1,
        stream: primary === 'gnx-smith' ? true : Boolean(options.onDelta),
        onDelta: options.onDelta,
        signal: options.signal,
      });
      const text = removeLeadingRefusal(result.text || '').trim();
      if (text) {
        markModelSuccess(primary);
        options.onModelUsed?.(primary);
        return text;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      lastError = error;
      markModelFailure(primary);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Lurk could not finish this step. Try again in a moment.');
}

/**
 * Asks Smith for one file and keeps asking it to continue when the answer stops
 * at a token limit. This is the automatic continuation that keeps long builds
 * complete on the first prompt.
 */
async function askComplete(
  filePath: string,
  messages: SmithMessage[],
  options: { maxTokens: number; temperature?: number; timeoutMs?: number; attempts?: number; model?: string; task?: ModelTask; signal?: AbortSignal; deadline?: number; onDelta?: (d: string) => void; onNote?: (note: string) => void; onModelUsed?: (id: string) => void }
): Promise<string> {
  let text = await askSmith(messages, {
    maxTokens: options.maxTokens,
    temperature: options.temperature,
    timeoutMs: options.timeoutMs,
    attempts: options.attempts,
    model: options.model,
    task: options.task,
    signal: options.signal,
    deadline: options.deadline,
    onNote: options.onNote,
    onModelUsed: options.onModelUsed,
    onDelta: options.onDelta,
  });
  let continuation = 0;
  while (continuation < 3 && looksTruncated(filePath, text)) {
    continuation += 1;
    options.onNote?.(`Continuing ${filePath}, part ${continuation + 1}…`);
    try {
      const extra = await askSmith(
        [
          ...messages,
          { role: 'assistant', content: text.slice(-3000) },
          {
            role: 'user',
            content: `Continue the ${filePath} file from the exact character where it stopped. Do not repeat earlier lines. Do not start over. Reply with only the remaining content.`,
          },
        ],
        {
          maxTokens: options.maxTokens,
          temperature: options.temperature ?? 0.15,
          timeoutMs: options.timeoutMs,
          attempts: 1,
          model: options.model,
          task: options.task,
          signal: options.signal,
          deadline: options.deadline,
          onNote: options.onNote,
          onModelUsed: options.onModelUsed,
          onDelta: options.onDelta,
        }
      );
      const next = mergeContinuation(text, extra);
      if (next === text) break;
      text = next;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      options.onNote?.(`The model stopped again, so Lurk kept what it wrote for ${filePath}.`);
      break;
    }
  }
  return text;
}

function specFromParsed(prompt: string, parsed: any): ProjectSpec {
  const name = String(parsed?.name || parsed?.title || fallbackName(prompt)).trim().replace(/^["']|["']$/g, '').slice(0, 48) || fallbackName(prompt);
  const tagline = String(parsed?.tagline || parsed?.description || '').trim().replace(/^["']|["']$/g, '').slice(0, 160);
  const features = cleanFeatureList(parsed?.features);
  const paletteKey = String(parsed?.palette || '').toLowerCase().trim() as Palette;
  const palette: Palette = PALETTE_NAMES.includes(paletteKey) ? paletteKey : detectPalette(prompt);
  const pal = SMITH_PALETTES[palette];
  const archetype = kindFromPrompt(prompt);
  return {
    archetype,
    name,
    tagline: tagline || `${name}, built with Lurk.`,
    prompt,
    palette,
    primary: pal.primary,
    accent: pal.accent,
    storageKey: `lurk_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 28) || 'app'}`,
    features: features.length ? features : defaultFeatures(archetype),
    seed: [],
  };
}

function defaultFeatures(archetype: Archetype): string[] {
  const kind = projectKind(archetype);
  if (kind === 'game') return ['Playable game loop', 'Keyboard and touch controls', 'Score and restart'];
  if (kind === 'website') return ['Responsive layout', 'Polished sections', 'Clear calls to action'];
  return ['Working interface', 'Saved data', 'Create, edit, and delete items'];
}

export async function planWithSmith(
  prompt: string,
  options: { model?: string; signal?: AbortSignal; deadline?: number; onNote?: (note: string) => void; onModelUsed?: (id: string) => void; onDelta?: (delta: string) => void } = {}
): Promise<{ spec: ProjectSpec; modelUsed: boolean }> {
  options.onNote?.('Thinking...');
  const request: SmithMessage[] = [
    {
      role: 'system',
      content:
        'You are the planning engine of Lurk. Read the user idea and plan a complete app, game, or website. Choose a design direction that fits the request. Reply with ONE JSON object only, no markdown: {"name":"Short App Name","tagline":"One clear sentence about the project.","features":["feature one","feature two","feature three","feature four"],"palette":"custom"}',
    },
    { role: 'user', content: promptBrief(prompt, 6000) },
  ];
  let parsed: any = null;
  let modelUsed = true;
  try {
    for (let attempt = 1; attempt <= 2 && !parsed; attempt++) {
      const raw = await askSmith(request, { model: options.model, task: 'plan', maxTokens: 220, temperature: 0.2, timeoutMs: 150_000, attempts: 2, signal: options.signal, deadline: options.deadline, onNote: options.onNote, onModelUsed: options.onModelUsed, onDelta: options.onDelta });
      parsed = extractJsonObject(raw);
      if (!parsed && attempt === 1) {
        options.onNote?.('Rewriting the plan…');
        request.push({ role: 'assistant', content: raw.slice(0, 300) });
        request.push({ role: 'user', content: 'That was not valid JSON. Reply with ONLY one JSON object: {"name":"...","tagline":"...","features":["..."],"palette":"violet"}.' });
      }
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    options.onNote?.('Planning fell back to a local plan so the build can continue.');
    modelUsed = false;
  }
  if (!parsed || typeof parsed !== 'object') {
    options.onNote?.('Using a local plan so the build can continue.');
    parsed = { name: fallbackName(prompt), tagline: promptBrief(prompt, 140), features: [], palette: detectPalette(prompt) };
    modelUsed = false;
  }
  return { spec: specFromParsed(prompt, parsed), modelUsed };
}

export interface FileGenResult {
  content: string;
  notes: string[];
}

function htmlAssetRules(spec: ProjectSpec): string {
  const files = filesForSpec(spec).filter((filePath) => filePath.endsWith('.js'));
  return [
    '- In <head>: <meta charset="UTF-8">, <meta name="viewport" content="width=device-width, initial-scale=1.0">, a real <title>, <link rel="stylesheet" href="styles.css">, <link rel="icon" href="favicon.svg" type="image/svg+xml">, <link rel="apple-touch-icon" href="icon.svg">, and Open Graph tags for og:title, og:description, og:image=og-image.svg, twitter:card=summary_large_image, and twitter:image=og-image.svg.',
    `- Just before </body>, load these scripts in this order:\n${scriptTagsFor(files)}`,
    '- Do not write CSS or JavaScript inside index.html except those links.',
  ].join('\n');
}

function localOnlySpec(spec: ProjectSpec): boolean {
  const text = String(spec.prompt || '').toLowerCase();
  if (/\b(login|log in|sign in|sign up|signup|register|account|accounts|users?|shared|team|multiplayer|chat|comments?|posts?|feed|profile|cloud|server|database)\b/.test(text)) return false;
  if (/local\s*storage|localstorage|offline|in the browser|no (backend|server|login)/.test(text)) return true;
  return spec.archetype === 'todo';
}

function kindHtmlRules(spec: ProjectSpec): string {
  const kind = projectKind(spec.archetype);
  if (kind === 'game') {
    return [
      '- Include a <canvas id="game"> playfield, a scoreboard, a high-score display, a start button, a pause button, a restart button, and on-screen touch controls.',
      '- Add a main menu overlay with Play, How to play, and pause overlay markup.',
      '- Show the game title, short instructions, and current score in visible HTML.',
      '- Every control app.js or game.js needs must have a simple id.',
    ].join('\n');
  }
  if (kind === 'website') {
    return [
      '- Build a complete marketing or content website: sticky nav, hero, at least four real sections, one form, and a footer.',
      '- Do not add login, sign-up, logout, or account buttons. This is a simple page with no accounts.',
      '- Give the form and each field a simple id, for example id="order-form", id="name", id="email".',
      '- Use real copy that matches the user request. No lorem ipsum and no empty sections.',
      '- Match the subject: for a coffee shop show the drinks menu, prices, opening hours, location, and a booking or order form.',
      '- Include working buttons or links that scroll to sections and a form that shows a clear success message. Give important elements ids.',
      '- Never put action= or method= on a <form>. Leave the form with no action attribute and handle its submit event in app.js with event.preventDefault(), then show a visible success message in a page element.',
      '- Put a <button type="submit"> inside the form and an empty message element for the result, for example <p id="form-message" role="status"></p>. Never use alert().',
      '- Nav and section links must point to real section ids, for example href="#menu" or href="#order-form". Never use href="#".',
    ].join('\n');
  }
  const localOnly = localOnlySpec(spec);
  if (localOnly) {
    return [
      '- Build a clear single-page app UI: header, a form to add items, filter buttons, a list, an empty state, and a status message.',
      '- Do not add sign-in, sign-up, or account panels. This app stores its data in the browser with localStorage.',
      '- For a to-do app: add, complete, filter (All, Active, Done), and delete items. Keep the HTML simple.',
      '- Write the filters as exactly three buttons in one group: <div id="filters"><button type="button" class="filter" data-filter="all" id="filter-all">All</button><button type="button" class="filter" data-filter="active" id="filter-active">Active</button><button type="button" class="filter" data-filter="done" id="filter-done">Done</button></div>. Never use checkboxes or radio inputs for filters.',
      '- Give the task list a plain <ul id="todo-list"></ul>. The script fills it with <li> task rows.',
      '- Every button, input, list, and message that JavaScript needs must have a simple id.',
      '- Use real copy that matches the user request. No lorem ipsum.',
    ].join('\n');
  }
  return [
    '- Build a complete full-stack app UI: header, main workspace, forms, lists, detail views, empty states, and status messages.',
    '- Include auth-ready structure: a signed-out panel and a signed-in workspace. Use window.LurkApp.auth for register, login, me, and logout.',
    '- Add a settings or data screen where the user can see and edit saved records, plus search or filter when the app has lists.',
    '- For social or media apps (for example an Instagram or YouTube style app): a feed, a create or upload form, likes, comments, and a profile view. For a to-do app: add, complete, edit, filter, and delete.',
    '- Every button, input, list, and panel that JavaScript needs must have a simple id.',
  ].join('\n');
}

function htmlOutline(html: string): string {
  const ids: string[] = [];
  for (const m of html.matchAll(/<([a-zA-Z][\w-]*)\b([^>]*)>/g)) {
    const id = m[2].match(/\bid\s*=\s*["']([^"']+)["']/i)?.[1];
    if (id) ids.push(`${m[1].toLowerCase()}#${id}`);
  }
  const classes = new Set<string>();
  for (const m of html.matchAll(/class\s*=\s*["']([^"']+)["']/gi)) {
    for (const name of m[1].split(/\s+/)) if (name) classes.add(name);
  }
  const headings = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
    .map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 10);
  return `Elements with ids: ${ids.slice(0, 80).join(', ') || 'none'}\nClasses: ${[...classes].slice(0, 60).join(', ') || 'none'}\nHeadings: ${headings.join(' | ') || 'none'}`;
}

function htmlPrompt(plan: ProjectSpec): SmithMessage[] {
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write a complete index.html file for this project.

Project name: ${plan.name}
Kind: ${projectKind(plan.archetype)} (${plan.archetype})
What the user asked for: ${promptBrief(plan.prompt, 6000)}
Features to include: ${plan.features.join(', ')}

Rules for index.html:
- Start with <!DOCTYPE html> and include <html lang="en">, <head>, <body>, and closing tags.
${htmlAssetRules(plan)}
${kindHtmlRules(plan)}
- Use semantic tags, accessible labels, and real visible content.
- Make the page complete enough to look finished before CSS is applied.
- Reply with ONLY the complete index.html file. No markdown.`,
    },
  ];
}

function cssPrompt(plan: ProjectSpec, html: string): SmithMessage[] {
  const kind = projectKind(plan.archetype);
  const extra =
    kind === 'game'
      ?       '- Design the canvas, HUD, menus, lighting, and motion to match the game the user asked for. Keep the playfield sharp on phones. Support smooth animation and, for 3D, a WebGL scene.'
      : kind === 'website'
        ? '- Invent a distinctive visual system for this site: typography, spacing, hero, and motion that fit the subject. Do not fall back to a generic template look.'
        : '- Design a product UI that fits this app. Choose hierarchy, tap targets, and focus states that match the requested aesthetic.';
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write a complete styles.css file for this project.

Project name: ${plan.name}
Kind: ${kind}
What the user asked for: ${promptBrief(plan.prompt, 1000)}
HTML outline:
${htmlOutline(html)}

Rules for styles.css:
- Plain CSS only. No preprocessor syntax.
- Choose colors, type, spacing, and motion that fit this specific project. Do not apply a default violet theme.
- Use strong contrast and a finished visual design. No unstyled browser defaults.
- Start with *, *::before, *::after { box-sizing: border-box; } and set img, svg, video, canvas { max-width: 100%; } so nothing overflows on phones.
- It must look excellent on desktop, tablet, and phone. No horizontal scrolling.
- Style every class and id that appears in the HTML.
${extra}
- Include hover, focus, empty, and mobile states where they matter.
- Keep the stylesheet complete but efficient, ideally under 140 lines.
- Reply with ONLY the complete styles.css file. No markdown.`,
    },
  ];
}

/** Second try for styles.css: a shorter sheet finishes sooner on a slow CPU. */
function cssRetryPrompt(plan: ProjectSpec, html: string): SmithMessage[] {
  const base = cssPrompt(plan, html);
  const last = base[base.length - 1];
  return [
    ...base.slice(0, -1),
    {
      role: 'user',
      content: `${last.content}\n\n- This is a second try, so write a compact sheet: about 60 short rules and no comments. Shared classes may be grouped. Cover every class and id in the HTML.`,
    },
  ];
}

function supportPrompt(path: string, plan: ProjectSpec, html: string): SmithMessage[] {
  if (path === 'store.js') {
    return [
      { role: 'system', content: BASE_RULES },
      {
        role: 'user',
        content: `Write store.js for "${plan.name}".

User request: ${promptBrief(plan.prompt, 3000)}
Storage key: ${plan.storageKey}
HTML:
${promptBrief(html, 7000)}

Rules:
- Plain browser JavaScript. No imports.
- If window.LurkApp is missing, define a localStorage fallback on window.LurkApp with db.list/get/create/update/remove, kv.get/set/del, and auth.register/login/me/logout. All of those methods must return Promises.
- Define window.LurkStore with load(), save(data), and clear() that can still cache a snapshot under "${plan.storageKey}".
- Prefer window.LurkApp for persistent multi-user data. Use localStorage only as the offline fallback.
- If storage is empty, return a sensible default object for this app.
- Reply with ONLY the complete store.js file.`,
      },
    ];
  }
  if (path === 'api.js') {
    return [
      { role: 'system', content: BASE_RULES },
      {
        role: 'user',
        content: `Write api.js for "${plan.name}".

User request: ${promptBrief(plan.prompt, 3000)}
Features: ${plan.features.join(', ')}
HTML:
${promptBrief(html, 7000)}

Rules:
- Plain browser JavaScript. No imports. Use window.LurkApp when it exists, otherwise window.LurkStore.
- Define window.LurkAPI with async list(), get(id), create(item), update(id, patch), remove(id), and session helpers signIn(profile), signOut(), currentUser(), register(profile).
- Persist records with window.LurkApp.db against collection "items". Use window.LurkApp.auth for real register/login/me/logout.
- Return copies, not live references. Every LurkAPI method must return a Promise.
- Reply with ONLY the complete api.js file.`,
      },
    ];
  }
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write game.js for the game "${plan.name}".

User request: ${promptBrief(plan.prompt, 5000)}
Features: ${plan.features.join(', ')}
HTML:
${promptBrief(html, 8000)}

Rules:
- Plain browser JavaScript. No imports.
- Define window.LurkGame with start(), pause(), restart(), and a 60 FPS requestAnimationFrame loop.
- Read input from keyboard (arrows/WASD/space/Escape) and the on-screen touch controls in the HTML with pointer events.
- Draw on canvas#game or a WebGL canvas. Keep score, high score, win/lose, pause, and restart working.
- Use a real animation loop with delta time, smooth motion, and collision or physics when the game needs it.
- Add Web Audio sound effects for actions, wins, and losses. Procedural audio is preferred.
- For any 3D game use Three.js r160 from https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js loaded in index.html, with a real scene: PerspectiveCamera, WebGLRenderer with shadows, HemisphereLight plus a DirectionalLight with a shadow map, fog, a ground and a sky, textured materials, and animated models. Do not use plain colored cubes for characters or scenery. Use GLTFLoader or procedural geometry with detail, and animate with requestAnimationFrame or AnimationMixer.
- Only use element ids that exist in the HTML.
- Reply with ONLY the complete game.js file.`,
    },
  ];
}

function jsPrompt(plan: ProjectSpec, html: string, extras: string[]): SmithMessage[] {
  const kind = projectKind(plan.archetype);
  const extraRules =
    kind === 'game'
      ? `- Call window.LurkGame for the loop, score, and restart. Wire the menu, pause button, keyboard help, touch controls, and the HUD.
- The game must be playable immediately after Start, Pause must freeze it, and Restart must fully reset state.
- Desktop controls: arrows, WASD, Space, and Escape for pause. Mobile controls: real touch buttons or a drag zone that work with pointer events.
- Save the high score with window.LurkStore or localStorage.`
      : kind === 'website'
        ? `- Write only two things: smooth scrolling for nav links, and one submit handler for the form.
- The submit handler must call event.preventDefault(), accept the fields the user filled (only require fields with the required attribute), save the request in localStorage under the key ${plan.storageKey}, reset the form, and write a clear success message into the #form-message element. Do not call window.LurkApp, do not call fetch(), and never use alert().
- Do not write login, logout, sign-up, account, or mobile menu code. Do not add a fake backend or extra pages. Keep app.js under 50 lines.`
        : localOnlySpec(plan)
          ? `- Use plain DOM code and localStorage under the key ${plan.storageKey}. Do not call window.LurkApp, do not call any db method, and do not use a bare db variable. Do not write login, logout, or account code.
- Put all code inside document.addEventListener('DOMContentLoaded', function () { ... }) so the elements exist when the code runs. Do not read input values at the top level.
- Make the task list an array of objects like { id, text, done }. On page load read localStorage.getItem('${plan.storageKey}'), parse it with JSON.parse, and render every saved task, including done tasks. After every add, toggle, and delete, save the whole array with localStorage.setItem('${plan.storageKey}', JSON.stringify(tasks)).
- Wire adding items from the form submit button, toggling done, deleting items, and the filter buttons. Show status and messages in page elements, never with alert(). Update the visible count or status message.
- When the user adds a task, the submit handler must call event.preventDefault(), push the new task onto the array, save it, clear the input, and call render() right away. The new task must appear in the list at once, and the page must not reload when Add is clicked.
- Every task row is an <li> in the list. In render(), create each row with document.createElement('li') and append it to the list <ul>. Never use span, div, or a table row as the task row. Set li.className = task.done ? 'task done' : 'task', put the task text in a span inside the li, then append a toggle control (a checkbox input with checked = task.done, or a Toggle button) and a Delete button inside the same li. A done task must have the class done so it looks different.
- Attach each click handler once. Either add a click listener to each button when you create it, or add one click listener on the list, never both. A toggle click must run once, and a Delete click must remove only that one task.
- Use only the ids, classes, and data attributes that exist in index.html. If the filter buttons in index.html use data-filter, read data-filter in app.js. Do not add a second set of filter buttons.
- The All, Active and Done filter buttons only show and hide the list items, for example with li.style.display = 'none' or a hide class. Never change the tasks array, never call tasks.filter, and never remove items from the list or from storage when a filter is clicked. Keep every task in the array and render from the same array.
- Save every task, including done tasks, in localStorage. A done task must still be in the list after a page reload.
- Keep app.js short, under 100 lines. Do not repeat blocks.`
          : `- Use window.LurkApp for all data: db for collections, kv for settings, auth for real accounts, and secrets.fetch for third-party APIs.
- Render lists on load. Support create, edit, delete, search or filter, empty states, and register/login/logout through LurkApp.auth.
- Await every LurkApp call and show a clear error message when one fails. Save with the storage key ${plan.storageKey} only as an offline cache.
- Every button, form, and menu item must be wired. No dead controls.`;
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write a complete app.js file for this project.

Project name: ${plan.name}
Kind: ${kind} (${plan.archetype})
What the user asked for: ${promptBrief(plan.prompt, 2000)}
Features: ${plan.features.join(', ')}
Other script files already written: ${extras.join(', ') || 'none'}
HTML outline:
${htmlOutline(html)}

Element ids that exist in the HTML (use ONLY these ids, never invent an id):
${[...collectIds(html)].join(', ') || 'none'}

Rules for app.js:
- Plain browser JavaScript. ES modules are allowed. Three.js is allowed for 3D scenes.
- Use document.getElementById or querySelector, addEventListener, localStorage, and window.LurkApp only when these rules say so.
- Every element id and class you use MUST exist in the HTML above. Never invent a new id. Guard optional elements with if (el) { ... }.
- The project must work straight away when the page loads.
- Write each block of code once. Keep the file short and complete. Do not repeat code.
${extraRules}
- Every <form> needs a submit handler: form.addEventListener('submit', (event) => { event.preventDefault(); ... }). Never let a form navigate away.
- A submit handler writes its success text into the element with id form-message. Never set textContent or innerText on a querySelector result unless you checked it is not null.
- Never declare a variable named location at the top level. The browser already has window.location. Use a name like place or address instead.
- Handle the form fully in the page. Do not call fetch() and do not post to any server address such as /submit-order.
- Never call methods that do not exist on window.LurkApp. Use only db.list, db.get, db.create, db.update, db.remove, kv.get, kv.set, kv.del, auth.register, auth.login, auth.me, auth.logout, and secrets.fetch.
- Reply with ONLY the complete app.js file. No markdown.`,
    },
  ];
}

function collectIds(html: string): Set<string> {
  const ids = new Set<string>();
  for (const match of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) ids.add(match[1]);
  return ids;
}

export function normalizeProjectPath(filePath: string): string {
  return String(filePath || '')
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/^\/+/, '');
}

export function isIgnoredHtmlRef(raw: string): boolean {
  const value = String(raw || '').trim();
  if (!value) return true;
  if (/^https?:\/\//i.test(value)) return true;
  if (value.startsWith('//')) return true;
  if (/^data:/i.test(value)) return true;
  if (value.startsWith('#')) return true;
  if (value.startsWith('/api/')) return true;
  return false;
}

export function localHtmlRefPath(raw: string): string | null {
  const value = String(raw || '').trim();
  if (isIgnoredHtmlRef(value)) return null;
  const withoutHash = value.split('#')[0];
  const withoutQuery = withoutHash.split('?')[0];
  const cleaned = normalizeProjectPath(withoutQuery);
  if (!cleaned || cleaned === '.' || cleaned.startsWith('..')) return cleaned || null;
  return cleaned;
}

export function collectLocalHtmlRefs(html: string): string[] {
  const refs: string[] = [];
  const patterns = [
    /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi,
    /<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) {
      const local = localHtmlRefPath(match[1]);
      if (local && !refs.includes(local)) refs.push(local);
    }
  }
  return refs;
}

function missingIds(js: string, ids: Set<string>): string[] {
  const missing: string[] = [];
  const patterns = [
    /getElementById\s*\(\s*["']([^"']+)["']\s*\)/g,
    /querySelector(?:All)?\s*\(\s*["']#([A-Za-z][\w:-]*)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of js.matchAll(pattern)) {
      const id = match[1];
      if (ids.has(id) || missing.includes(id)) continue;
      const index = match.index ?? 0;
      const before = js.slice(Math.max(0, index - 90), index);
      const after = js.slice(index + match[0].length, index + match[0].length + 24);
      // Optional chaining (el?.textContent) handles a missing element safely.
      if (/^\s*\?\./.test(after)) continue;
      const decl = before.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:document\.)?\s*$/);
      if (decl) {
        const name = decl[1].replace(/[$]/g, '\\$&');
        const guarded = new RegExp(
          `(?:if\\s*\\(\\s*!?\\s*${name}\\b|\\b${name}\\s*(?:&&|\\?\\.)|\\b${name}\\s*\\?)`
        ).test(js);
        if (guarded) continue;
      }
      missing.push(id);
    }
  }
  return missing;
}

export function validateProjectFiles(files: ProjectFile[], spec?: ProjectSpec): { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } {
  const errors: string[] = [];
  const fileErrors: Record<string, string[]> = {};
  const add = (path: string, message: string) => {
    errors.push(message);
    (fileErrors[path] ||= []).push(message);
  };
  const map = new Map(files.map((f) => [f.path, f]));
  const html = map.get('index.html');
  const js = map.get('app.js');
  const css = map.get('styles.css');
  if (!html) add('index.html', 'index.html is missing.');
  if (!js) add('app.js', 'app.js is missing.');
  if (!css) add('styles.css', 'styles.css is missing.');
  if (css) {
    const opens = (css.content.match(/\{/g) || []).length;
    const closes = (css.content.match(/\}/g) || []).length;
    if (opens !== closes) add('styles.css', `styles.css has unbalanced braces (${opens} open, ${closes} close).`);
    if (opens === 0 || css.content.trim().length < 40) add('styles.css', 'styles.css is almost empty.');
  }
  const jsFiles = files.filter((file) => file.path.endsWith('.js'));
  if (html) {
    const content = html.content;
    if (!/<!doctype html>/i.test(content)) add('index.html', 'index.html has no doctype.');
    if (!/<html[\s>]/i.test(content)) add('index.html', 'index.html has no <html> tag.');
    if (!/<\/html>/i.test(content)) add('index.html', 'index.html is not closed properly.');
    if (!/href=["']styles\.css["']/.test(content)) add('index.html', 'index.html does not link styles.css.');
    if (!/src=["']app\.js["']/.test(content)) add('index.html', 'index.html does not load app.js.');
    for (const file of jsFiles) {
      if (file.path === 'app.js') continue;
      const pattern = new RegExp(`src=["']${file.path.replace('.', '\\.')}["']`);
      if (!pattern.test(content)) add('index.html', `index.html does not load ${file.path}.`);
    }
    const badForm = content.match(/<form\b[^>]*\baction=["']([^"']*)["']/i);
    if (badForm && badForm[1] && !/^(#|javascript:)/i.test(badForm[1])) {
      add('index.html', `index.html has a form with action="${badForm[1]}" that does not exist, so the form navigates to a 404 page. Remove the action and handle submit in app.js with event.preventDefault().`);
    }
    if (/<form\b/i.test(content) && !jsFiles.some((file) => /addEventListener\s*\(\s*['"]submit['"]|\.onsubmit\s*=/.test(file.content))) {
      add('app.js', 'index.html has a form, but app.js never handles its submit event. Add form.addEventListener("submit", ...) with event.preventDefault() and show a success message.');
    }
    for (const formMatch of content.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/gi)) {
      const inner = formMatch[1];
      const hasSubmit = /<button\b(?![^>]*\btype\s*=\s*["']?(?:button|reset)\b)/i.test(inner) || /<input\b[^>]*\btype\s*=\s*["']?submit\b/i.test(inner);
      if (!hasSubmit) add('index.html', 'index.html has a form but no submit button. Add a <button type="submit"> inside the form so a user can send it.');
    }
    if (/<a\b[^>]*href=["']#["']/i.test(content)) {
      add('index.html', 'index.html has links with href="#" that go nowhere. Point each link to a real section id such as href="#menu".');
    }
    if (spec && spec.archetype === 'todo') {
      const todoHtml = content.replace(/<script[\s\S]*?<\/script>/gi, '');
      const filterButtons = [...todoHtml.matchAll(/<button\b[^>]*\bdata-filter\s*=\s*["']?(all|active|done)["']?[^>]*>([\s\S]*?)<\/button>/gi)];
      const haveFilters = ['all', 'active', 'done'].every((name) => filterButtons.some((m) => m[1].toLowerCase() === name));
      if (!haveFilters) {
        add('index.html', 'The todo filters must be three <button> elements in index.html with data-filter="all", data-filter="active" and data-filter="done" (labels All, Active, Done). Do not use checkboxes or radio inputs for filters.');
      }
      if (!/<ul\b[^>]*\bid\s*=\s*["'][^"']+["']/i.test(todoHtml)) {
        add('index.html', 'The todo list must be a <ul> with an id, for example <ul id="todo-list"></ul>. The script fills it with <li> task rows.');
      }
    }
    const knownPaths = new Set(files.map((file) => normalizeProjectPath(file.path)));
    for (const ref of collectLocalHtmlRefs(content)) {
      if (!knownPaths.has(ref)) add('index.html', `index.html references missing local file "${ref}".`);
    }
    const withoutScripts = content.replace(/<script[\s\S]*?<\/script>/gi, '');
    const openDivs = (withoutScripts.match(/<div\b/g) || []).length;
    const closeDivs = (withoutScripts.match(/<\/div>/g) || []).length;
    if (openDivs !== closeDivs) add('index.html', `index.html has unbalanced div tags (${openDivs} open, ${closeDivs} close).`);
    const bodyMatch = content.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const bodyText = (bodyMatch ? bodyMatch[1] : content).replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (bodyText.length < 15) add('index.html', 'index.html has almost no visible content.');
    const ids = collectIds(content);
    for (const file of jsFiles) {
      const missing = missingIds(file.content, ids);
      if (missing.length) add(file.path, `${file.path} uses element ids that are not in index.html: ${missing.slice(0, 4).join(', ')}.`);
      const badDb = [...file.content.matchAll(/LurkApp\.db\.([A-Za-z_$][\w$]*)\s*\(/g)]
        .map((m) => m[1])
        .filter((name) => !['list', 'get', 'create', 'update', 'remove'].includes(name));
      if (badDb.length) add(file.path, `${file.path} calls LurkApp.db.${badDb[0]} which does not exist. Use only db.list, db.get, db.create, db.update, or db.remove.`);
      if (spec && localOnlySpec(spec) && /(?<![.\w$])db\.(?:list|get|create|update|remove)\s*\(/.test(file.content) && !/(?:const|let|var)\s+db\s*=/.test(file.content)) {
        add(file.path, `${file.path} calls db but db is not defined. This app is local-only, so use plain DOM code and localStorage.`);
      }
      if (/^(?:const|let|var)\s+location\b/m.test(file.content)) {
        add(file.path, `${file.path} declares a variable named location. The browser already uses that name, so the script stops with an error. Rename it, for example to place.`);
      }
      if (spec && (projectKind(spec.archetype) === 'website' || localOnlySpec(spec)) && /(?<![.\w$])fetch\s*\(/.test(file.content)) {
        add(file.path, `${file.path} calls fetch() to reach a server, but this app has no server endpoint. Handle the form in the page with plain JavaScript and localStorage.`);
      }
      if (spec && localOnlySpec(spec) && file.path === 'app.js' && file.content.trim()) {
        if (!/getItem\s*\(/.test(file.content)) {
          add(file.path, 'app.js never reads the saved tasks from localStorage. On page load, read the saved task list with localStorage.getItem and render every saved task, including done tasks.');
        }
        if (!/addEventListener\s*\(/.test(file.content)) {
          add(file.path, 'app.js attaches no event handlers. Wire the form, the toggle and Delete buttons, and the filter buttons with addEventListener.');
        }
        if (!/createElement\s*\(\s*['"]li['"]\s*\)/.test(file.content)) {
          add(file.path, 'app.js does not create the task rows as <li> elements. In render(), create each row with document.createElement(\'li\') and append it to the task list <ul>. Do not use span rows.');
        }
        if (!/(?:classList\.(?:add|toggle)\s*\([^)]*(?:done|completed)|className\s*=[^;]*(?:done|completed))/i.test(file.content)) {
          add(file.path, 'A done task has no visible done state. Give the task <li> the class done when task.done is true, for example li.className = task.done ? \'task done\' : \'task\'.');
        }
      }
    }
    if (spec && projectKind(spec.archetype) === 'game') {
      const combined = `${content}\n${jsFiles.map((file) => file.content).join('\n')}`;
      if (!/<canvas\b/i.test(content) && !/getContext\s*\(\s*['"]2d['"]/.test(combined)) {
        add('index.html', 'This game needs a canvas playfield.');
      }
    }
  }
  for (const file of files) {
    if (!file.path.endsWith('.js')) continue;
    const repeated = repeatedBlock(file.content);
    if (repeated) add(file.path, `${file.path} repeats the same block of code many times ("${repeated.slice(0, 40)}"). Write each block once and keep the file short.`);
    if (looksTruncated(file.path, file.content)) add(file.path, `${file.path} looks cut off or unfinished. Write the complete file and end with the last statement.`);
    if (/\balert\s*\(/.test(file.content)) add(file.path, `${file.path} uses alert(). Show messages in a visible element on the page instead of an alert box.`);
  }
  for (const file of jsFiles) {
    if (!file.content.trim()) add(file.path, `${file.path} is empty.`);
    try {
      new vm.Script(file.content, { filename: file.path });
    } catch (error) {
      add(file.path, `${file.path} syntax error: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (/^\s*(import|export)\s/m.test(file.content)) add(file.path, `${file.path} uses import/export which breaks a plain browser script.`);
  }
  return { ok: errors.length === 0, errors, fileErrors };
}

function repeatedBlock(content: string): string | null {
  const lines = content.split('\n').map((line) => line.trim()).filter((line) => line.length > 0 && line.length < 200);
  const counts = new Map<string, number>();
  for (let i = 0; i + 3 < lines.length; i++) {
    const key = lines.slice(i, i + 4).join('\n');
    if (key.length < 80) continue;
    const count = (counts.get(key) || 0) + 1;
    if (count >= 3) return lines[i];
    counts.set(key, count);
  }
  return null;
}

function parseFile(path: string, raw: string): string {
  if (path === 'index.html' || path.endsWith('.html')) return extractHtml(raw);
  if (path === 'styles.css' || path.endsWith('.css')) return balanceCss(extractCss(raw));
  if (path.endsWith('.js')) return extractJs(raw);
  return stripCodeFence(raw);
}

function readmeFor(spec: ProjectSpec, files: string[]): string {
  const kind = projectKind(spec.archetype);
  const descriptions: Record<string, string> = {
    'index.html': 'structure and accessible markup',
    'styles.css': 'responsive visual design',
    'store.js': 'LurkApp persistence with a localStorage fallback',
    'api.js': 'in-app API and LurkApp auth helpers',
    'game.js': 'game loop, input, drawing, and sound',
    'app.js': 'interface logic',
    'favicon.svg': 'custom app icon',
    'icon.svg': 'apple touch icon',
    'og-image.svg': 'social preview image',
    'og-image.png': 'social preview image',
    'README.md': 'project notes',
  };
  return `# ${spec.name}

${spec.tagline}

Built with **Lurk**. This is a complete ${kind} project. Every file was written, checked, tested in a real browser, and repaired when a problem was found.

## Files

${files.map((filePath) => `- \`${filePath}\` - ${descriptions[filePath] || 'project file'}`).join('\n')}

## Features

${spec.features.map((feature) => `- ${feature}`).join('\n')}

## Run

Open \`index.html\` in a browser, or use the Lurk preview. In Lurk preview, apps can use the hosted \`/api/app\` backend. Exported copies fall back to localStorage. There is no build step.

## Deploy

This is a static site. Drag the folder onto Netlify Drop, or import it in Vercel as a static project with no build command and output directory \`.\`.
`;
}

function toProjectFiles(map: Map<string, string>, order: string[]): ProjectFile[] {
  const now = Date.now();
  const paths = [...order];
  for (const filePath of map.keys()) {
    if (!paths.includes(filePath)) paths.push(filePath);
  }
  return paths.map((filePath) => ({
    path: filePath,
    language: languageForPath(filePath),
    content: map.get(filePath) || '',
    updatedAt: now,
  }));
}

function orderFromContents(contents: Map<string, string>, spec: ProjectSpec, keepExistingShape: boolean): string[] {
  if (!keepExistingShape) return filesForSpec(spec);
  const preferred = ['index.html', 'styles.css', 'store.js', 'api.js', 'game.js', 'app.js', 'favicon.svg', 'icon.svg', 'og-image.svg', 'og-image.png', 'README.md'];
  const paths = preferred.filter((filePath) => contents.has(filePath) || filePath === 'README.md' || filePath === 'index.html' || filePath === 'styles.css' || filePath === 'app.js');
  for (const filePath of contents.keys()) {
    if (!paths.includes(filePath)) paths.push(filePath);
  }
  return paths;
}

export function fallbackHtml(plan: ProjectSpec): string {
  const kind = projectKind(plan.archetype);
  const featureList = (plan.features.length ? plan.features : defaultFeatures(plan.archetype))
    .map((feature) => `        <li>${escapeHtml(feature)}</li>`)
    .join('\n');
  const body =
    kind === 'game'
      ? `    <header class="app-head">
      <h1>${escapeHtml(plan.name)}</h1>
      <p>${escapeHtml(plan.tagline)}</p>
    </header>
    <main class="app-main">
      <div class="scoreboard"><span>Score <strong id="score">0</strong></span><span>Best <strong id="highScore">0</strong></span></div>
      <canvas id="game" width="640" height="420" aria-label="${escapeHtml(plan.name)} game area"></canvas>
      <div class="game-actions">
        <button id="startBtn" type="button">Start</button>
        <button id="restartBtn" type="button">Restart</button>
      </div>
      <p id="gameStatus" class="muted">Press Start to play.</p>
    </main>`
      : kind === 'website'
        ? `    <header class="site-head">
      <a class="brand" href="#top">${escapeHtml(plan.name)}</a>
      <nav class="site-nav"><a href="#features">Features</a><a href="#about">About</a><a href="#contact">Contact</a></nav>
    </header>
    <main id="top" class="app-main">
      <section class="hero">
        <h1>${escapeHtml(plan.name)}</h1>
        <p>${escapeHtml(plan.tagline)}</p>
        <a class="cta" href="#features">See what it does</a>
      </section>
      <section id="features">
        <h2>Features</h2>
        <ul class="feature-list">\n${featureList}\n        </ul>
      </section>
      <section id="about"><h2>About</h2><p>${escapeHtml(plan.prompt.slice(0, 240))}</p></section>
      <section id="contact"><h2>Contact</h2><p>Reach out any time and we will reply soon.</p></section>
    </main>
    <footer class="site-foot">Built with Lurk.</footer>`
        : localOnlySpec(plan)
          ? `    <header class="app-head">
      <h1>${escapeHtml(plan.name)}</h1>
      <p>${escapeHtml(plan.tagline)}</p>
    </header>
    <main class="app-main">
      <form id="todo-form">
        <label for="new-todo">New task</label>
        <input id="new-todo" type="text" placeholder="What needs to be done?" required />
        <button id="addBtn" type="submit">Add</button>
      </form>
      <div id="filters" class="filters" role="group" aria-label="Filter tasks">
        <button type="button" class="filter" data-filter="all" id="filter-all">All</button>
        <button type="button" class="filter" data-filter="active" id="filter-active">Active</button>
        <button type="button" class="filter" data-filter="done" id="filter-done">Done</button>
      </div>
      <ul id="todo-list" class="item-list" aria-live="polite"></ul>
      <p id="emptyState" class="muted">No tasks yet. Add your first task.</p>
      <p id="status-message" class="muted" role="status"></p>
    </main>`
          : `    <header class="app-head">
      <h1>${escapeHtml(plan.name)}</h1>
      <p>${escapeHtml(plan.tagline)}</p>
    </header>
    <main class="app-main">
      <section class="auth-panel" id="authPanel">
        <h2>Sign in</h2>
        <form id="authForm">
          <label for="authName">Name</label>
          <input id="authName" type="text" autocomplete="name" required />
          <button id="signInBtn" type="submit">Continue</button>
        </form>
        <p id="authStatus" class="muted">Use your name to start. Your data stays on this device or in your Lurk account.</p>
      </section>
      <section class="workspace" id="appWorkspace" hidden>
        <form id="itemForm">
          <label for="itemInput">New item</label>
          <input id="itemInput" type="text" placeholder="Add something…" required />
          <button id="addBtn" type="submit">Add</button>
        </form>
        <ul id="list" class="item-list" aria-live="polite"></ul>
        <p id="emptyState" class="muted">Nothing here yet. Add your first item.</p>
        <button id="signOutBtn" type="button">Sign out</button>
      </section>
    </main>`;
  return stripCodeFence(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(plan.name)}</title>
    <meta name="description" content="${escapeHtml(plan.tagline)}.">
    <link rel="stylesheet" href="styles.css">
    <link rel="icon" href="favicon.svg" type="image/svg+xml">
    <link rel="apple-touch-icon" href="icon.svg">
    <meta property="og:title" content="${escapeHtml(plan.name)}">
    <meta property="og:description" content="${escapeHtml(plan.tagline)}.">
    <meta property="og:image" content="og-image.svg">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="og-image.svg">
  </head>
  <body>
${body}
    <script src="app.js" defer></script>
  </body>
</html>`);
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fallbackCss(plan: ProjectSpec): string {
  return `:root{--primary:${plan.primary};--accent:${plan.accent};--bg:#0b1220;--card:#121a2b;--text:#f8fafc;--muted:#94a3b8}
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{font-family:Georgia,"Times New Roman",serif;background:radial-gradient(circle at top,#1e293b,var(--bg));color:var(--text);line-height:1.55}
main,.app,body>div{max-width:920px;margin:0 auto;padding:28px 18px}
h1,h2,h3{letter-spacing:-0.03em}p{color:var(--muted)}
button,input,select,textarea{font:inherit;border-radius:12px;border:1px solid rgba(255,255,255,.12);padding:10px 12px}
button{background:var(--primary);color:#fff;cursor:pointer}button:hover{filter:brightness(1.08)}
input,select,textarea{background:#0f172a;color:var(--text);width:100%}
canvas{width:100%;max-width:640px;background:#020617;border-radius:16px;display:block;margin:16px auto}
a{color:var(--accent)}ul{padding-left:18px}
@media (max-width:720px){main,.app,body>div{padding:18px 12px}button,input{width:100%;margin-top:8px}}
`;
}

function fallbackStore(plan: ProjectSpec): string {
  return `(function () {
  if (!window.LurkApp) {
    var ns = ${JSON.stringify(plan.storageKey)};
    function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch (e) { return fallback; } }
    function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
    function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
    window.LurkApp = {
      db: {
        list: function (collection, query) {
          var rows = read(ns + ':db:' + collection, []);
          if (query) rows = rows.filter(function (row) { return Object.keys(query).every(function (key) { return key === 'limit' || String(row[key]) === String(query[key]); }); });
          return Promise.resolve(rows);
        },
        get: function (collection, id) { return Promise.resolve(read(ns + ':db:' + collection, []).filter(function (row) { return String(row.id) === String(id); })[0] || null); },
        create: function (collection, item) {
          var rows = read(ns + ':db:' + collection, []); var now = Date.now();
          var record = Object.assign({}, item || {}, { id: uid(), createdAt: now, updatedAt: now });
          rows.push(record); write(ns + ':db:' + collection, rows); return Promise.resolve(record);
        },
        update: function (collection, id, patch) {
          var next = null; var rows = read(ns + ':db:' + collection, []).map(function (row) {
            if (String(row.id) !== String(id)) return row;
            next = Object.assign({}, row, patch || {}, { id: row.id, createdAt: row.createdAt, updatedAt: Date.now() }); return next;
          });
          write(ns + ':db:' + collection, rows); return Promise.resolve(next);
        },
        remove: function (collection, id) {
          write(ns + ':db:' + collection, read(ns + ':db:' + collection, []).filter(function (row) { return String(row.id) !== String(id); }));
          return Promise.resolve(true);
        }
      },
      kv: {
        get: function (key) { var store = read(ns + ':kv', {}); return Promise.resolve(Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null); },
        set: function (key, value) { var store = read(ns + ':kv', {}); store[key] = value; write(ns + ':kv', store); return Promise.resolve(value); },
        del: function (key) { var store = read(ns + ':kv', {}); delete store[key]; write(ns + ':kv', store); return Promise.resolve(true); }
      },
      auth: {
        register: function (profile) {
          profile = profile || {};
          var users = read(ns + ':users', []);
          var user = { id: uid(), email: profile.email || null, username: profile.username || null, createdAt: Date.now() };
          users.push(user); write(ns + ':users', users); write(ns + ':user', user); return Promise.resolve(user);
        },
        login: function (profile) {
          var users = read(ns + ':users', []);
          var login = String((profile && (profile.login || profile.email || profile.username)) || '');
          var user = users.filter(function (entry) { return entry.email === login || entry.username === login; })[0] || { id: uid(), email: login, username: login, createdAt: Date.now() };
          write(ns + ':user', user); return Promise.resolve(user);
        },
        me: function () { return Promise.resolve(read(ns + ':user', null)); },
        logout: function () { try { localStorage.removeItem(ns + ':user'); } catch (e) {} return Promise.resolve(true); }
      }
    };
  }
})();
window.LurkStore = {
  key: ${JSON.stringify(plan.storageKey)},
  load: function () {
    try { return JSON.parse(localStorage.getItem(this.key) || 'null') || { items: [], user: null }; }
    catch (e) { return { items: [], user: null }; }
  },
  save: function (data) {
    try { localStorage.setItem(this.key, JSON.stringify(data)); } catch (e) {}
    return data;
  },
  clear: function () { try { localStorage.removeItem(this.key); } catch (e) {} }
};
`;
}

function fallbackApi(): string {
  return `window.LurkAPI = {
  data: function () { return window.LurkStore ? window.LurkStore.load() : { items: [], user: null }; },
  persist: function (data) { if (window.LurkStore) window.LurkStore.save(data); return data; },
  list: function () {
    if (window.LurkApp && window.LurkApp.db) return window.LurkApp.db.list('items');
    return Promise.resolve((this.data().items || []).slice());
  },
  get: function (id) {
    if (window.LurkApp && window.LurkApp.db) return window.LurkApp.db.get('items', id);
    return this.list().then(function (items) { return items.find(function (item) { return String(item.id) === String(id); }) || null; });
  },
  create: function (item) {
    if (window.LurkApp && window.LurkApp.db) return window.LurkApp.db.create('items', item || {});
    var data = this.data(); data.items = data.items || [];
    var next = Object.assign({ id: String(Date.now()) }, item); data.items.push(next); this.persist(data); return Promise.resolve(next);
  },
  update: function (id, patch) {
    if (window.LurkApp && window.LurkApp.db) return window.LurkApp.db.update('items', id, patch || {});
    var data = this.data(); data.items = (data.items || []).map(function (item) { return String(item.id) === String(id) ? Object.assign({}, item, patch) : item; });
    this.persist(data); return this.get(id);
  },
  remove: function (id) {
    if (window.LurkApp && window.LurkApp.db) return window.LurkApp.db.remove('items', id);
    var data = this.data(); data.items = (data.items || []).filter(function (item) { return String(item.id) !== String(id); });
    this.persist(data); return Promise.resolve(true);
  },
  register: function (profile) { return window.LurkApp && window.LurkApp.auth ? window.LurkApp.auth.register(profile || {}) : Promise.resolve(profile || { name: 'Guest' }); },
  signIn: function (profile) {
    if (window.LurkApp && window.LurkApp.auth) return window.LurkApp.auth.login(profile || {});
    var data = this.data(); data.user = profile || { name: 'Guest' }; this.persist(data); return Promise.resolve(data.user);
  },
  signOut: function () {
    if (window.LurkApp && window.LurkApp.auth) return window.LurkApp.auth.logout();
    var data = this.data(); data.user = null; this.persist(data); return Promise.resolve(true);
  },
  currentUser: function () {
    if (window.LurkApp && window.LurkApp.auth) return window.LurkApp.auth.me();
    return Promise.resolve(this.data().user || null);
  }
};
`;
}

function fallbackApp(plan: ProjectSpec, html: string): string {
  const kind = projectKind(plan.archetype);
  if (kind === 'game') {
    return `document.addEventListener('DOMContentLoaded', function () {
  if (window.LurkGame && typeof window.LurkGame.start === 'function') window.LurkGame.start();
  var restart = document.getElementById('restartBtn') || document.querySelector('button');
  if (restart) restart.addEventListener('click', function () { if (window.LurkGame) window.LurkGame.restart(); });
});
`;
  }
  if (kind === 'app' && localOnlySpec(plan)) {
    return `document.addEventListener('DOMContentLoaded', function () {
  var key = '${plan.storageKey}';
  var form = document.querySelector('form');
  var input = document.querySelector('form input[type="text"], form input:not([type]), input[type="text"], input:not([type])');
  var list = document.getElementById('todo-list') || document.querySelector('ul');
  var tasks = [];
  try { tasks = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { tasks = []; }
  if (!Array.isArray(tasks)) tasks = [];
  function save() { try { localStorage.setItem(key, JSON.stringify(tasks)); } catch (e) {} }
  function render() {
    if (!list) return;
    list.innerHTML = '';
    tasks.forEach(function (task) {
      var li = document.createElement('li');
      var span = document.createElement('span');
      span.textContent = task.text;
      li.appendChild(span);
      var toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = !!task.done;
      toggle.setAttribute('aria-label', 'Mark done');
      toggle.addEventListener('change', function () { task.done = toggle.checked; save(); render(); });
      li.appendChild(toggle);
      var del = document.createElement('button');
      del.type = 'button';
      del.textContent = 'Delete';
      del.addEventListener('click', function () { tasks = tasks.filter(function (t) { return t.id !== task.id; }); save(); render(); });
      li.appendChild(del);
      li.className = task.done ? 'task done' : 'task';
      list.appendChild(li);
    });
  }
  if (form) form.addEventListener('submit', function (event) {
    event.preventDefault();
    var text = input ? String(input.value || '').trim() : '';
    if (!text) return;
    tasks.push({ id: String(Date.now()) + Math.random(), text: text, done: false });
    if (input) input.value = '';
    save();
    render();
  });
  render();
});
`;
  }
  if (kind === 'website') {
    return `document.addEventListener('DOMContentLoaded', function () {
  document.querySelectorAll('a[href^="#"]').forEach(function (link) {
    link.addEventListener('click', function (event) {
      var id = link.getAttribute('href').slice(1);
      var target = id && document.getElementById(id);
      if (!target) return;
      event.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
});
`;
  }
  return `document.addEventListener('DOMContentLoaded', function () {
  var api = window.LurkAPI;
  var list = document.getElementById('list') || document.querySelector('ul,ol');
  var input = document.getElementById('itemInput') || document.querySelector('#taskInput, input[type="text"], input:not([type])');
  var form = document.getElementById('itemForm') || document.querySelector('form');
  var authForm = document.getElementById('authForm');
  var authPanel = document.getElementById('authPanel');
  var workspace = document.getElementById('appWorkspace');
  var authName = document.getElementById('authName');
  var emptyState = document.getElementById('emptyState');
  var signOutBtn = document.getElementById('signOutBtn');
  function showWorkspace() {
    if (authPanel) authPanel.hidden = true;
    if (workspace) workspace.hidden = false;
  }
  function render() {
    if (!list || !api) return;
    Promise.resolve(api.list()).then(function (items) {
      list.innerHTML = '';
      (items || []).forEach(function (item) {
        var li = document.createElement('li');
        li.textContent = item.title || item.text || item.name || 'Untitled';
        var del = document.createElement('button');
        del.type = 'button';
        del.textContent = 'Delete';
        del.addEventListener('click', function () { Promise.resolve(api.remove(item.id)).then(render); });
        li.appendChild(del);
        list.appendChild(li);
      });
      if (emptyState) emptyState.hidden = (items || []).length > 0;
    });
  }
  function addItem(event) {
    if (event) event.preventDefault();
    if (!api || !input) return;
    var value = String(input.value || '').trim();
    if (!value) return;
    Promise.resolve(api.create({ title: value })).then(function () {
      input.value = '';
      render();
    });
  }
  function signIn(event) {
    if (event) event.preventDefault();
    var name = authName && String(authName.value || '').trim();
    if (!name) return;
    var done = function () { showWorkspace(); render(); };
    if (api && api.signIn) Promise.resolve(api.signIn({ username: name, email: name })).then(done, done);
    else done();
  }
  if (authForm) authForm.addEventListener('submit', signIn);
  if (signOutBtn) signOutBtn.addEventListener('click', function () {
    var done = function () { if (workspace) workspace.hidden = true; if (authPanel) authPanel.hidden = false; };
    if (api && api.signOut) Promise.resolve(api.signOut()).then(done, done);
    else done();
  });
  if (form) form.addEventListener('submit', addItem);
  var addBtn = document.getElementById('addBtn');
  if (addBtn) addBtn.addEventListener('click', addItem);
  if (api && api.currentUser) Promise.resolve(api.currentUser()).then(function (user) { if (user) { showWorkspace(); render(); } });
});
`;
}

function fallbackGame(): string {
  return `window.LurkGame = {
  start: function () {},
  pause: function () {},
  restart: function () { window.location.reload(); }
};
`;
}

async function writeGeneratedFile(
  path: string,
  writer: (signal: AbortSignal) => Promise<string>,
  options: SmithFileCallbacks & { retryWriter?: (signal: AbortSignal) => Promise<string> }
): Promise<string> {
  const note = options.onNote;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt > 1) options.onStreamReset?.(path, `write:${path}`);
    const run = attempt === 1 ? writer : options.retryWriter || writer;
    // One timer owns the whole try. When it fires, the model request is
    // aborted, so an old try never keeps the CPU busy during the next one.
    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onParentAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), fileBudget(path));
    try {
      const raw = await run(controller.signal);
      if (!raw.trim()) throw new Error(`${path} came back empty.`);
      const content = parseFile(path, raw);
      // Reject tiny half answers that would look like a real file but do nothing.
      if (content.trim().length >= minFileLength(path)) return content;
      throw new Error(`${path} came back too short.`);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError' && options.signal?.aborted) throw error;
      note?.(`Writing ${path} did not finish on try ${attempt}. Retrying…`);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onParentAbort);
    }
  }
  // Never hand the user a template. Fail the job with a clear retry message.
  throw new SmithBuildError(`The model could not write ${path} after two tries. Please try again.`);
}

function minFileLength(path: string): number {
  if (path === 'index.html') return 600;
  if (path === 'styles.css') return 300;
  if (path === 'game.js') return 900;
  if (path === 'app.js') return 220;
  return 150;
}

function tokenLimit(path: string): number {
  // GNX Smith writes about 3 to 6 tokens a second. On CPU it is near 3, so
  // these caps keep one file inside the time budget for that file.
  if (path === 'index.html') return 1200;
  if (path === 'styles.css') return 850;
  if (path === 'game.js') return 1600;
  if (path === 'app.js') return 1000;
  if (path === 'api.js' || path === 'store.js') return 900;
  return 1000;
}

/**
 * How long Lurk waits for one whole file. Smith on a free CPU writes about 3
 * tokens a second and must read the prompt first, so a full file needs
 * several minutes. The token cap fits inside this time.
 */
function fileBudget(path: string): number {
  if (path === 'index.html') return 480_000;
  if (path === 'styles.css') return 420_000;
  return 480_000;
}

/** A repair rewrites a file, and CSS repairs allow more tokens than a write. */
function repairBudget(path: string): number {
  if (path === 'styles.css' || path.endsWith('.js')) return 540_000;
  return fileBudget(path);
}

async function repairFile(
  path: string,
  current: string,
  errors: string[],
  plan: ProjectSpec,
  html: string,
  options: SmithFileCallbacks,
  fresh = false
): Promise<string> {
  options.onNote?.(`Fixing ${path}…`);
  options.onStreamReset?.(path, `repair:${path}`);
  // A long or broken script is easier to rebuild short than to patch. Showing
  // the old file again makes a small model copy its mistakes and repeat blocks.
  const rewrite = path.endsWith('.js') && (fresh || current.length > 4000 || /todo|localStorage|reload|toggle|filter|delete/i.test(errors.join(' ')));
  const raw = await askComplete(path, 
    [
      { role: 'system', content: BASE_RULES },
      {
        role: 'user',
        content: `Fix this ${path} file for the project "${plan.name}" (user idea: ${promptBrief(plan.prompt, 3000)}).

Problems found:
${errors.map((e) => `- ${e}`).join('\n')}

Element ids that exist in index.html (use ONLY these ids):
${[...collectIds(html)].join(', ') || 'none'}

${path === 'index.html' ? `Current index.html:\n${promptBrief(html, 8000)}` : `HTML outline:\n${htmlOutline(html)}`}

${rewrite ? `Write a new, short, complete ${path} from scratch that fixes every problem above. Do not copy the old file. Keep it under 50 lines.` : `Here is the current file:\n${promptBrief(current, 8000)}`}

Rules:
- Keep the project working and keep the same purpose.
- Fix every problem listed above. You MUST make a real change, not the same file again.
- Write the file once from start to finish. Do not repeat blocks. Keep it short. The last line must be complete.
- If a problem says an id is not in index.html, replace it with one of the ids listed above, or guard it with if (element) { ... }. A form success message goes into #form-message, which exists in index.html.
- Only use element ids that exist in index.html. Never invent a new id. Never set textContent or innerText on a querySelector result unless you checked it is not null.
- Never declare a top-level variable named location, because the browser already uses that name.
- Never call fetch() or post to a server address. Handle the form in the page with plain JavaScript.
- For a todo app: each task li needs its own toggle control and Delete button inside it. The All, Active and Done filters show and hide tasks only. Save every task, including done tasks, in localStorage so they survive a reload.
- Do not add login, logout, sign-up, or account code that the user did not ask for.
${path === 'app.js' && localOnlySpec(plan) ? `- This app is local-only. Use plain DOM code and localStorage under the key ${plan.storageKey}. Do not use window.LurkApp and do not call any db method. There is no global db variable.` : ''}
- For index.html: keep a doctype, the stylesheet link, and every required script tag.
- Reply with ONLY the full corrected ${path} file. No markdown.`,
      },
    ],
    { model: options.model, task: 'repair', onNote: options.onNote, onModelUsed: options.onModelUsed, onDelta: (delta: string) => options.onDelta?.(delta, { path, stepId: `repair:${path}` }), maxTokens: path.endsWith('.js') ? Math.max(tokenLimit(path), 1300) : path.endsWith('.css') ? Math.max(tokenLimit(path), 1400) : tokenLimit(path), temperature: 0.15, timeoutMs: repairBudget(path), attempts: 2, signal: options.signal, deadline: options.deadline }
  );
  const fixed = parseFile(path, raw);
  if (looksTruncated(path, fixed)) throw new Error(`${path} came back cut off.`);
  if (path.endsWith('.js') && repeatedBlock(fixed)) throw new Error(`${path} repeated the same code.`);
  return fixed;
}

async function repairUntilValid(
  contents: Map<string, string>,
  spec: ProjectSpec,
  options: SmithFileCallbacks & { onFile?: (path: string, content: string) => void },
  keepExistingShape = false
): Promise<{ files: ProjectFile[]; validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } }> {
  for (const file of brandFilesForSpec(spec)) {
    if (!contents.get(file.path)?.trim()) contents.set(file.path, file.content);
  }
  let order = orderFromContents(contents, spec, keepExistingShape);
  const htmlFiles = order.filter((filePath) => filePath !== 'README.md');
  contents.set('index.html', ensureHtmlAssets(contents.get('index.html') || '', htmlFiles, spec));
  contents.set('index.html', ensureHtmlBrandTags(contents.get('index.html') || '', spec));
  contents.set('README.md', readmeFor(spec, order));
  guardFormSubmit(contents);
  let validation = validateProjectFiles(toProjectFiles(contents, order), spec);
  for (let round = 1; round <= 3 && !validation.ok; round++) {
    for (const path of Object.keys(validation.fileErrors)) {
      if (path === 'README.md') continue;
      const current = contents.get(path) || '';
      try {
        await options.onRepairStart?.(path);
        const repaired = await repairFile(path, current, validation.fileErrors[path], spec, contents.get('index.html') || '', options, round >= 2);
        if (repaired.trim()) {
          contents.set(path, repaired);
          options.onRepairDone?.(path);
          options.onFile?.(path, repaired);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        options.onNote?.(`Could not repair ${path} on this pass.`);
      }
    }
    for (const file of brandFilesForSpec(spec)) {
      if (!contents.get(file.path)?.trim()) contents.set(file.path, file.content);
    }
    order = orderFromContents(contents, spec, keepExistingShape);
    contents.set('index.html', ensureHtmlAssets(contents.get('index.html') || '', order.filter((filePath) => filePath !== 'README.md'), spec));
    contents.set('index.html', ensureHtmlBrandTags(contents.get('index.html') || '', spec));
    contents.set('README.md', readmeFor(spec, order));
    guardFormSubmit(contents);
    validation = validateProjectFiles(toProjectFiles(contents, order), spec);
  }
  return { files: toProjectFiles(contents, order), validation };
}

const FORM_SUBMIT_GUARD =
  "\n// Keep forms from reloading the page. The app's own handlers still run.\ndocument.addEventListener('submit', function (event) {\n  if (event.target && event.target.tagName === 'FORM') event.preventDefault();\n});\n";

/**
 * A <form> with no submit handler reloads the page and wipes the app state.
 * Small models often wire the button's click instead of the form, so Lurk adds
 * one shared guard instead of spending a repair round on it.
 */
function guardFormSubmit(contents: Map<string, string>): void {
  const html = contents.get('index.html') || '';
  if (!/<form\b/i.test(html)) return;
  const jsPaths = [...contents.keys()].filter((path) => path.endsWith('.js'));
  const handlesSubmit = jsPaths.some((path) =>
    /addEventListener\s*\(\s*['"]submit['"]|\.onsubmit\s*=/.test(contents.get(path) || '')
  );
  if (handlesSubmit) return;
  const host = jsPaths.includes('app.js') ? 'app.js' : jsPaths[0];
  if (!host) return;
  contents.set(host, `${(contents.get(host) || '').replace(/\s*$/, '')}\n${FORM_SUBMIT_GUARD}`);
}

/**
 * Asks GNX Smith to write a complete multi-file project.
 * No built-in app templates are used. Smith writes the content; Lurk checks it,
 * asks Smith to repair errors, and writes the README.
 */
function fallbackForPath(path: string, plan: ProjectSpec): string {
  if (path === 'index.html') return fallbackHtml(plan);
  if (path === 'styles.css') return fallbackCss(plan);
  if (path === 'store.js') return fallbackStore(plan);
  if (path === 'api.js') return fallbackApi();
  if (path === 'game.js') return fallbackGame();
  return fallbackApp(plan, '');
}

/**
 * Last line of defence. If a model still leaves a broken file after repairs,
 * Lurk swaps in a runnable file of the same purpose instead of failing the
 * whole build. The browser test then checks the result.
 */
export function hardenProjectFiles(
  files: ProjectFile[],
  plan: ProjectSpec
): { files: ProjectFile[]; validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } } {
  // This only wires required asset tags, balances divs, and validates. It
  // never swaps in a fallback template, so every file the user sees came from
  // the model.
  const paths = files.map((file) => file.path);
  const next = files.map((file) => {
    if (file.path === 'index.html') {
      return { ...file, content: balanceDivs(ensureHtmlBrandTags(ensureHtmlAssets(file.content, paths, plan), plan)) };
    }
    const cssBalanced = (file.content.match(/\{/g) || []).length === (file.content.match(/\}/g) || []).length;
    if (file.path === 'styles.css' && cssBalanced && !/box-sizing\s*:\s*border-box/i.test(file.content)) {
      return { ...file, content: `*,*::before,*::after{box-sizing:border-box}\nimg,svg,video,canvas{max-width:100%}\n${file.content}` };
    }
    return file;
  });
  const validation = validateProjectFiles(next, plan);
  return { files: next, validation };
}

/** A complete, runnable project with no model calls. Used only as a safety net. */
export function fallbackProjectFiles(plan: ProjectSpec): {
  files: ProjectFile[];
  validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> };
} {
  const order = filesForSpec(plan);
  const contents = new Map<string, string>();
  contents.set('index.html', fallbackHtml(plan));
  for (const path of order) {
    if (path.endsWith('.js') || path === 'styles.css') contents.set(path, fallbackForPath(path, plan));
  }
  for (const file of brandFilesForSpec(plan)) contents.set(file.path, file.content);
  contents.set('README.md', readmeFor(plan, order));
  return hardenProjectFiles(toProjectFiles(contents, order), plan);
}

export async function generateProjectFilesWithSmith(
  plan: ProjectSpec,
  options: SmithFileCallbacks & { onFile?: (path: string, content: string) => void } = {}
): Promise<{ files: ProjectFile[]; validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } }> {
  const contents = new Map<string, string>();
  const order = filesForSpec(plan);
  options.onNote?.('Writing index.html…');
  await options.onFileStart?.('index.html');
  options.onStreamReset?.('index.html', 'write:index.html');
  const html = await writeGeneratedFile(
    'index.html',
    (fileSignal) => askComplete('index.html', htmlPrompt(plan), { model: options.model, task: 'code', onNote: options.onNote, onModelUsed: options.onModelUsed, onDelta: (delta: string) => options.onDelta?.(delta, { path: 'index.html', stepId: 'write:index.html' }), maxTokens: tokenLimit('index.html'), temperature: 0.3, timeoutMs: fileBudget('index.html'), attempts: 2, signal: fileSignal, deadline: options.deadline }),
    options
  );
  contents.set('index.html', html);
  options.onFile?.('index.html', html);

  for (const path of order) {
    if (!['store.js', 'api.js', 'game.js'].includes(path)) continue;
    options.onNote?.(`Writing ${path}…`);
    await options.onFileStart?.(path);
    options.onStreamReset?.(path, `write:${path}`);
    const content = await writeGeneratedFile(
      path,
      (fileSignal) => askComplete(path, supportPrompt(path, plan, html), { model: options.model, task: 'code', onNote: options.onNote, onModelUsed: options.onModelUsed, onDelta: (delta: string) => options.onDelta?.(delta, { path, stepId: `write:${path}` }), maxTokens: tokenLimit(path), temperature: 0.25, timeoutMs: fileBudget(path), attempts: 1, signal: fileSignal, deadline: options.deadline }),
      options
    );
    contents.set(path, content);
    options.onFile?.(path, content);
  }

  options.onNote?.('Writing styles.css…');
  await options.onFileStart?.('styles.css');
  options.onStreamReset?.('styles.css', 'write:styles.css');
  const css = await writeGeneratedFile(
    'styles.css',
    (fileSignal) => askComplete('styles.css', cssPrompt(plan, html), { model: options.model, task: 'style', onNote: options.onNote, onModelUsed: options.onModelUsed, onDelta: (delta: string) => options.onDelta?.(delta, { path: 'styles.css', stepId: 'write:styles.css' }), maxTokens: tokenLimit('styles.css'), temperature: 0.3, timeoutMs: fileBudget('styles.css'), attempts: 1, signal: fileSignal, deadline: options.deadline }),
    {
      ...options,
      retryWriter: (fileSignal) =>
        askComplete('styles.css', cssRetryPrompt(plan, html), { model: options.model, task: 'style', onNote: options.onNote, onModelUsed: options.onModelUsed, onDelta: (delta: string) => options.onDelta?.(delta, { path: 'styles.css', stepId: 'write:styles.css' }), maxTokens: Math.min(tokenLimit('styles.css'), 600), temperature: 0.25, timeoutMs: fileBudget('styles.css'), attempts: 1, signal: fileSignal, deadline: options.deadline }),
    }
  );
  contents.set('styles.css', css);
  options.onFile?.('styles.css', css);

  options.onNote?.('Writing app.js…');
  await options.onFileStart?.('app.js');
  options.onStreamReset?.('app.js', 'write:app.js');
  const extras = order.filter((path) => path.endsWith('.js') && path !== 'app.js');
  const js = await writeGeneratedFile(
    'app.js',
    (fileSignal) => askComplete('app.js', jsPrompt(plan, contents.get('index.html')!, extras), { model: options.model, task: 'code', onNote: options.onNote, onModelUsed: options.onModelUsed, onDelta: (delta: string) => options.onDelta?.(delta, { path: 'app.js', stepId: 'write:app.js' }), maxTokens: tokenLimit('app.js'), temperature: 0.25, timeoutMs: fileBudget('app.js'), attempts: 1, signal: fileSignal, deadline: options.deadline }),
    options
  );
  contents.set('app.js', js);
  options.onFile?.('app.js', js);

  const result = await repairUntilValid(contents, plan, options);
  if (!result.validation.ok) {
    throw new SmithBuildError(`The model's files still had problems after 3 fix rounds: ${result.validation.errors.slice(0, 3).join(' ')} Please try again.`);
  }
  return result;
}

function editablePaths(existing: ProjectFile[], plan: ProjectSpec): string[] {
  const present = existing.filter((file) => /\.(html|css|js)$/i.test(file.path)).map((file) => file.path);
  if (present.length) return present;
  return filesForSpec(plan).filter((filePath) => filePath !== 'README.md');
}

export function selectFilesForChange(message: string, files: ProjectFile[]): string[] {
  const text = message.toLowerCase();
  const paths = files.map((file) => file.path);
  const mentioned = paths.filter((filePath) => text.includes(filePath.toLowerCase()));
  if (mentioned.length) return mentioned;
  const styleOnly = /\b(background|color|colour|font|padding|margin|dark mode|black|white|theme|css|style)\b/.test(text)
    && !/\b(button|click|score|login|save|add|delete|gameplay|physics|route|api)\b/.test(text);
  if (styleOnly && paths.includes('styles.css')) return ['styles.css'];
  return paths.filter((filePath) => /\.(html|css|js)$/i.test(filePath));
}

/**
 * Applies a change request to existing files using GNX Smith. Each file is
 * rewritten by the model with the user's change in mind, then checked and repaired.
 */
export async function editProjectFilesWithSmith(
  existing: ProjectFile[],
  message: string,
  plan: ProjectSpec,
  options: SmithFileCallbacks & { onFile?: (path: string, content: string) => void } = {}
): Promise<{ files: ProjectFile[]; validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } }> {
  const contents = new Map<string, string>();
  for (const file of existing) contents.set(file.path, file.content);
  const targets = selectFilesForChange(message, existing);
  options.onNote?.(`Read ${existing.length} files`);
  for (const path of targets) {
    const current = contents.get(path) || '';
    options.onNote?.(`Updating ${path}…`);
    await options.onFileStart?.(path);
    options.onStreamReset?.(path, `edit:${path}`);
    const html = contents.get('index.html') || '';
    try {
      const updatable = (text: string) =>
        Boolean(text.trim()) && !looksTruncated(path, text) && !(path.endsWith('.js') && repeatedBlock(text));
      const askUpdate = async (rewrite: boolean): Promise<string> => {
        const messages: SmithMessage[] = [
          { role: 'system', content: BASE_RULES },
          {
            role: 'user',
            content: `Update the ${path} file for the project "${plan.name}".

User change request: ${message.slice(0, 1800)}
${path !== 'index.html' ? `\nThe current index.html is:\n${promptBrief(html, 8000)}\n` : ''}
${rewrite ? `Write a new, short, complete ${path} from scratch that does the same job and fixes every problem in the request. Do not copy the old file. Keep JavaScript under 70 lines.` : `The current ${path} is:\n${promptBrief(current, 14000)}`}

Rules:
- Apply the user change request and keep everything else working.
- Change only what this request needs. Do not rebuild unrelated parts of the file.
- You MUST make a real change. Never return the same file again.
- Keep the file short and complete. No placeholders. Write each block once. Do not repeat code.
- For JavaScript: only use ids that exist in index.html. Write form success messages into the element with id form-message. Never set textContent or innerText on a querySelector result unless you checked it is not null. Never declare a top-level variable named location. Never call fetch().
- For complete JavaScript behavior, rewrite from scratch when needed. Attach each handler once. Read saved data with localStorage.getItem on page load.
- Do not add login, logout, sign-up, or account code that the user did not ask for.
- For index.html: keep the doctype, stylesheet, and script tags.
- Reply with ONLY the complete updated ${path} file. No markdown.`,
          },
        ];
        const raw = await askComplete(path, messages, {
          model: options.model,
          task: path.endsWith('.css') ? 'style' : 'code',
          onNote: options.onNote,
          onModelUsed: options.onModelUsed,
          onDelta: (delta: string) => options.onDelta?.(delta, { path, stepId: `edit:${path}` }),
          maxTokens: rewrite && path.endsWith('.js') ? Math.max(tokenLimit(path), 1300) : tokenLimit(path),
          temperature: 0.25,
          timeoutMs: 420_000,
          attempts: 2,
          signal: options.signal,
          deadline: options.deadline,
        });
        return parseFile(path, raw);
      };
      let next = await askUpdate(false);
      if (!updatable(next) || next.trim() === current.trim()) {
        options.onNote?.(`The update to ${path} did not change the file, so Lurk asks again for a fresh file.`);
        options.onStreamReset?.(path, `edit:${path}`);
        next = await askUpdate(true);
      }
      if (updatable(next)) {
        contents.set(path, next);
        options.onFile?.(path, next);
      } else {
        options.onNote?.(`The update to ${path} came back incomplete, so Lurk kept the current file.`);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      options.onNote?.(`The model did not answer for ${path}, so Lurk kept the current file and will keep going.`);
    }
  }
  const specForRepair = { ...plan, prompt: `${plan.prompt}\n${message}`.slice(0, 2000) };
  const result = await repairUntilValid(contents, specForRepair, options, true);
  if (!result.validation.ok) {
    throw new SmithBuildError(`The model could not apply the change cleanly: ${result.validation.errors.slice(0, 3).join(' ')} Please try again.`);
  }
  return result;
}

/**
 * Asks Smith for one short spoken line about the current step. Tokens stream to
 * the caller as they arrive. If Smith fails or returns nothing, the caller gets
 * an empty string and shows the step alone, never a canned sentence.
 */
export async function narrateWithSmith(
  context: string,
  options: { signal?: AbortSignal; deadline?: number; onDelta?: (delta: string) => void } = {}
): Promise<string> {
  if (options.deadline && Date.now() > options.deadline - 60_000) return '';
  let streamed = '';
  const push = (delta: string) => {
    let piece = delta.replace(/\r/g, '').replace(/\n+/g, ' ');
    if (!streamed) piece = piece.replace(/^[\s"'`*]+/, '');
    if (!piece) return;
    streamed += piece;
    options.onDelta?.(piece);
  };
  try {
    const result = await callGnxSmith(
      [
        {
          role: 'system',
          content:
            'You narrate the work of a coding agent. Reply with ONE short plain sentence of 10 to 20 words in first person about what you are doing now. No quotes, no markdown, no lists, no emoji.',
        },
        { role: 'user', content: context.slice(0, 600) },
      ],
      {
        model: 'gnx-smith',
        maxTokens: 64,
        temperature: 0.45,
        timeoutMs: 120_000,
        attempts: 1,
        stream: true,
        onDelta: push,
        signal: options.signal,
      }
    );
    const line = removeLeadingRefusal(result.text || streamed)
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/^[\s"'`*>\-]+/, '')
      .replace(/[\s"'`*]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const sentence = (line.split(/(?<=[.!?])\s+/)[0] || line).slice(0, 180).trim();
    if (!streamed.trim() && sentence) options.onDelta?.(sentence);
    return sentence;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    return '';
  }
}
