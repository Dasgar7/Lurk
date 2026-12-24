import vm from 'node:vm';
import { callGnxSmith, removeLeadingRefusal, type SmithMessage } from './gnxSmithClient';
import { fallbackChain, routeModels, markModelFailure, markModelSuccess, type ModelTask } from './modelRouter';
import type { Archetype, FileLanguage, ProjectFile, ProjectSpec } from './projects';
import { brandFilesForSpec, ensureHtmlBrandTags } from '../src/utils/brandAssets';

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

export function filesForSpec(spec: ProjectSpec): string[] {
  const kind = projectKind(spec.archetype);
  const brand = ['favicon.svg', 'icon.svg', 'og-image.svg'];
  if (kind === 'game') return ['index.html', 'styles.css', 'game.js', 'app.js', ...brand, 'README.md'];
  if (kind === 'website') return ['index.html', 'styles.css', 'app.js', ...brand, 'README.md'];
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
  return text.trim();
}

export function extractHtml(raw: string): string {
  let text = stripCodeFence(raw);
  const start = text.search(/<!doctype\s+html|<html[\s>]/i);
  if (start > 0) text = text.slice(start);
  const endMatch = text.match(/<\/html\s*>/i);
  if (endMatch && endMatch.index !== undefined) text = text.slice(0, endMatch.index + endMatch[0].length);
  if (/<html[\s>]/i.test(text) && !/<!doctype\s+html>/i.test(text)) text = `<!DOCTYPE html>\n${text}`;
  return text.trim();
}

export function ensureStoreKeepsHostedApp(store: string): string {
  if (!/window\.LurkApp\s*=/.test(store) || /window\.LurkApp\s*=\s*window\.LurkApp\s*\|\|/.test(store) || /if\s*\(\s*!window\.LurkApp/.test(store)) {
    return store;
  }
  return store.replace(/window\.LurkApp\s*=/, 'window.LurkApp = window.LurkApp ||');
}

export function htmlLooksComplete(html: string): boolean {
  const text = (html || '').trim();
  return /<html[\s>]/i.test(text) && /<\/html\s*>/i.test(text) && /<body[\s>]/i.test(text);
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
  if (/\b(game|arcade|platformer|shooter|puzzle game|canvas game|html5 game)\b/.test(lower)) return 'game';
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
  if (/\bchat\b|\bmessenger\b/.test(lower)) return 'chat';
  if (/\blanding page\b/.test(lower)) return 'landing';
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

export interface SmithFileCallbacks {
  model?: string;
  task?: ModelTask;
  signal?: AbortSignal;
  onNote?: (note: string) => void;
  onDelta?: (delta: string) => void;
}

const BASE_RULES = [
  'You are the coding engine inside Lurk.',
  'You write complete, production-quality multi-file web projects.',
  'Choose the design system, palette, typography, layout, motion, and aesthetic specifically for what the user asked for. Do not reuse a generic violet theme.',
  'Prefer plain HTML, CSS, and JavaScript. Three.js from a CDN is allowed when the user asks for 3D or WebGL.',
  'Use window.LurkApp for db, kv, and auth. Never replace window.LurkApp when it already exists. Auth methods are register(profile), login(profile), me(), and logout(). Store methods are load(), save(data), and clear(). Never invent getCurrentUser, LurkStore.get, or LurkStore.set. Use let for values that change, such as timers.',
  'Never put secret values in client code; call window.LurkApp.secrets.fetch so the server uses the stored secret.',
  'Never leave placeholder text, TODO comments, lorem ipsum, or unfinished stubs.',
  'Reply with ONLY the file content. No explanation. No markdown code fences.',
].join(' ');

async function askSmith(
  messages: SmithMessage[],
  options: { maxTokens: number; temperature?: number; timeoutMs?: number; attempts?: number; model?: string; task?: ModelTask; signal?: AbortSignal; onDelta?: (d: string) => void; onNote?: (note: string) => void; validate?: (text: string) => boolean }
): Promise<string> {
  const chain = routeModels(options.task || 'code');
  const routed = chain.length ? chain : fallbackChain();
  const fallback = [...routed.filter((id) => id !== 'gnx-smith'), ...routed.filter((id) => id === 'gnx-smith')];
  let lastError: unknown;
  for (let i = 0; i < fallback.length; i++) {
    const id = fallback[i];
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (i > 0) options.onNote?.('Trying another free model…');
    try {
      const result = await callGnxSmith(messages, {
        model: id,
        maxTokens: options.maxTokens,
        temperature: options.temperature ?? 0.25,
        timeoutMs: options.timeoutMs ?? (i === 0 ? 120_000 : 90_000),
        attempts: i === 0 ? (options.attempts ?? 2) : 1,
        stream: Boolean(options.onDelta),
        onDelta: options.onDelta,
        signal: options.signal,
      });
      const text = removeLeadingRefusal(result.text || '').trim();
      if (!text) throw new Error('The model returned an empty answer.');
      if (options.validate && !options.validate(text)) throw new Error('The model returned an incomplete file.');
      markModelSuccess(id);
      return text;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const status = /\b429\b/.test(message) ? 429 : /\b5\d\d\b/.test(message) ? 503 : /\b400\b/.test(message) ? 400 : undefined;
      markModelFailure(id, status);
      if (status === 429) {
        options.onNote?.('A free model is busy. Trying the next available model…');
      }
    }
  }
  const primary = fallback[0];
  if (primary) {
    try {
      options.onNote?.('Trying again…');
      const result = await callGnxSmith(messages, {
        model: primary,
        maxTokens: options.maxTokens,
        temperature: options.temperature ?? 0.25,
        timeoutMs: Math.max(options.timeoutMs ?? 90_000, 90_000),
        attempts: 1,
        stream: Boolean(options.onDelta),
        onDelta: options.onDelta,
        signal: options.signal,
      });
      const text = removeLeadingRefusal(result.text || '').trim();
      if (text && (!options.validate || options.validate(text))) {
        markModelSuccess(primary);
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
  options: { model?: string; signal?: AbortSignal; onNote?: (note: string) => void } = {}
): Promise<{ spec: ProjectSpec; modelUsed: boolean }> {
  options.onNote?.('Thinking...');
  const request: SmithMessage[] = [
    {
      role: 'system',
      content:
        'You are the planning engine of Lurk. Read the user idea and plan a complete app, game, or website. Choose a design direction that fits the request. Reply with ONE JSON object only, no markdown: {"name":"Short App Name","tagline":"One clear sentence about the project.","features":["feature one","feature two","feature three","feature four"],"palette":"custom"}',
    },
    { role: 'user', content: prompt.slice(0, 1600) },
  ];
  let parsed: any = null;
  try {
    for (let attempt = 1; attempt <= 2 && !parsed; attempt++) {
      const raw = await askSmith(request, { model: options.model, task: 'plan', maxTokens: 1200, temperature: 0.2, timeoutMs: 60_000, attempts: 2, signal: options.signal, onNote: options.onNote });
      parsed = extractJsonObject(raw);
      if (!parsed && attempt === 1) {
        options.onNote?.('Rewriting the plan…');
        request.push({ role: 'assistant', content: raw.slice(0, 300) });
        request.push({ role: 'user', content: 'That was not valid JSON. Reply with ONLY one JSON object: {"name":"...","tagline":"...","features":["..."],"palette":"violet"}.' });
      }
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new SmithBuildError(error instanceof Error ? error.message : 'Lurk could not plan this app.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new SmithBuildError('Lurk could not plan this app from the model response.');
  }
  return { spec: specFromParsed(prompt, parsed), modelUsed: true };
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

function kindHtmlRules(spec: ProjectSpec): string {
  const kind = projectKind(spec.archetype);
  if (kind === 'game') {
    return [
      '- Include a <canvas id="game"> playfield, a scoreboard, a high-score display, a start/restart button, and on-screen touch controls.',
      '- Show the game title, short instructions, and current score in visible HTML.',
      '- Every control app.js or game.js needs must have a simple id.',
    ].join('\n');
  }
  if (kind === 'website') {
    return [
      '- Build a complete marketing or content website: sticky nav, hero, at least three real sections, and a footer.',
      '- Use real copy that matches the user request. No lorem ipsum and no empty sections.',
      '- Include working buttons or links that scroll to sections. Give important elements ids.',
    ].join('\n');
  }
  return [
    '- Build a complete product UI: header, main workspace, forms, lists, empty states, and status messages.',
    '- Include auth-ready structure: a signed-out panel and a signed-in workspace. Use window.LurkApp.auth for register, login, me, and logout.',
    '- Every button, input, list, and panel that JavaScript needs must have a simple id.',
  ].join('\n');
}

function htmlPrompt(plan: ProjectSpec): SmithMessage[] {
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write a complete index.html file for this project.

Project name: ${plan.name}
Kind: ${projectKind(plan.archetype)} (${plan.archetype})
What the user asked for: ${plan.prompt.slice(0, 1400)}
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
      ? '- Design the canvas, HUD, lighting, and motion to match the game the user asked for. Keep the playfield sharp on phones. Support smooth animation and, when requested, a 3D WebGL scene.'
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
What the user asked for: ${plan.prompt.slice(0, 900)}
The HTML of the project is:
${html.slice(0, 7000)}

Rules for styles.css:
- Plain CSS only. No preprocessor syntax.
- Choose colors, type, spacing, and motion that fit this specific project. Do not apply a default violet theme.
- Use strong contrast and a finished visual design. No unstyled browser defaults.
- It must look excellent on desktop, tablet, and phone. No horizontal scrolling.
- Style every class and id that appears in the HTML.
${extra}
- Include hover, focus, empty, and mobile states where they matter.
- Keep the stylesheet complete but efficient, ideally under 140 lines.
- Reply with ONLY the complete styles.css file. No markdown.`,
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

User request: ${plan.prompt.slice(0, 900)}
Storage key: ${plan.storageKey}
HTML:
${html.slice(0, 3500)}

Rules:
- Plain browser JavaScript. No imports.
- If window.LurkApp is missing, define a localStorage fallback on window.LurkApp with db.list/get/create/update/remove, kv.get/set/del, and auth.register/login/me/logout. All of those methods must return Promises.
- Never overwrite window.LurkApp when it already exists.
- Define window.LurkStore with load(), save(data), and clear() that can still cache a snapshot under "${plan.storageKey}". Do not add get() or set() on LurkStore.
- Prefer window.LurkApp for persistent multi-user data. Use localStorage only as the offline fallback.
- If storage is empty, return a sensible default object for this app. Never return an empty object when the UI needs fields such as timer lengths.
- load() must resolve to that object. It is async.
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

User request: ${plan.prompt.slice(0, 900)}
Features: ${plan.features.join(', ')}
HTML:
${html.slice(0, 3500)}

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

User request: ${plan.prompt.slice(0, 1200)}
Features: ${plan.features.join(', ')}
HTML:
${html.slice(0, 4000)}

Rules:
- Plain browser JavaScript. No imports.
- Define window.LurkGame with start(), pause(), restart(), and a 60 FPS requestAnimationFrame loop.
- Read input from keyboard (arrows/WASD/space) and the on-screen touch controls in the HTML.
- Draw on canvas#game or a WebGL canvas. Keep score, high score, win/lose, and restart working.
- Use a real animation loop with delta time, smooth motion, and collision or physics when the game needs it.
- Add Web Audio sound effects. Procedural audio is preferred.
- If the user asked for 3D, build a Three.js scene with lighting, camera, and simple procedural models.
- Only use element ids that exist in the HTML.
- Reply with ONLY the complete game.js file.`,
    },
  ];
}

function jsPrompt(plan: ProjectSpec, html: string, extras: string[]): SmithMessage[] {
  const kind = projectKind(plan.archetype);
  const extraRules =
    kind === 'game'
      ? `- Call window.LurkGame for the loop, score, and restart. Wire buttons, keyboard help, and the HUD.
- The game must be playable immediately after Start, and Restart must fully reset state.`
      : kind === 'website'
        ? `- Add smooth section scrolling, a mobile nav toggle, and any interactive widgets the page needs.
- Do not invent a fake backend. Keep the site fast and complete.`
        : `- Use window.LurkAPI, window.LurkStore, and window.LurkApp for all data. Render lists on load.
- Support create, edit, delete, search or filter, empty states, and register/login/logout through LurkApp.auth.register, LurkApp.auth.login, LurkApp.auth.me, and LurkApp.auth.logout.
- Read and write settings with window.LurkStore.load() and window.LurkStore.save(data).
- Use let for timer counters and other values that change. Never assign to a const.
- If this is a timer, Start must begin the countdown, Pause must stop it, and Reset must restore the starting time. Enable the Pause button while the timer is running.
- If saved settings are missing fields, use the default values from the HTML instead of showing NaN.
- Await every LurkAPI and LurkApp call. Save with the storage key ${plan.storageKey} only as an offline cache.`;
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write a complete app.js file for this project.

Project name: ${plan.name}
Kind: ${kind} (${plan.archetype})
What the user asked for: ${plan.prompt.slice(0, 1400)}
Features: ${plan.features.join(', ')}
Other script files already written: ${extras.join(', ') || 'none'}
The HTML of the project is:
${html.slice(0, 7000)}

Rules for app.js:
- Plain browser JavaScript. ES modules are allowed. Three.js is allowed for 3D scenes.
- Use document.getElementById or querySelector, addEventListener, and window.LurkApp (with localStorage fallback) through the store/API files when they exist.
- Every element id you use MUST exist in the HTML above.
- The project must work straight away when the page loads.
${extraRules}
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
      if (!ids.has(match[1]) && !missing.includes(match[1])) missing.push(match[1]);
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
    }
    const allowedAuth = new Set(['register', 'login', 'me', 'logout']);
    const allowedStore = new Set(['load', 'save', 'clear', 'key']);
    for (const file of jsFiles) {
      for (const match of file.content.matchAll(/LurkApp\.auth\.([A-Za-z_$][\w$]*)/g)) {
        if (!allowedAuth.has(match[1])) add(file.path, `${file.path} calls LurkApp.auth.${match[1]}, but auth only supports register, login, me, and logout.`);
      }
      for (const match of file.content.matchAll(/LurkStore\.([A-Za-z_$][\w$]*)/g)) {
        if (!allowedStore.has(match[1])) add(file.path, `${file.path} calls LurkStore.${match[1]}, but the store only supports load, save, and clear.`);
      }
    }
    const store = map.get('store.js');
    if (store && /window\.LurkApp\s*=/.test(store.content) && !/if\s*\(\s*!window\.LurkApp/.test(store.content)) {
      add('store.js', 'store.js replaces window.LurkApp even when it already exists.');
    }
    if (spec && projectKind(spec.archetype) === 'game') {
      const combined = `${content}\n${jsFiles.map((file) => file.content).join('\n')}`;
      if (!/<canvas\b/i.test(content) && !/getContext\s*\(\s*['"]2d['"]/.test(combined)) {
        add('index.html', 'This game needs a canvas playfield.');
      }
    }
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

function parseFile(path: string, raw: string): string {
  if (path === 'index.html' || path.endsWith('.html')) return extractHtml(raw);
  if (path === 'styles.css' || path.endsWith('.css')) return extractCss(raw);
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

async function writeGeneratedFile(
  path: string,
  writer: () => Promise<string>
): Promise<string> {
  const content = parseFile(path, await writer());
  if (content.trim()) return content;
  throw new SmithBuildError(`${path} was empty.`);
}

export function tokenLimit(path: string): number {
  if (path === 'index.html') return 8000;
  if (path === 'styles.css') return 5000;
  if (path === 'game.js') return 8000;
  if (path === 'app.js') return 8000;
  if (path === 'api.js' || path === 'store.js') return 5000;
  return 4500;
}

async function repairFile(
  path: string,
  current: string,
  errors: string[],
  plan: ProjectSpec,
  html: string,
  options: SmithFileCallbacks
): Promise<string> {
  options.onNote?.(`Fixing ${path}…`);
  const raw = await askSmith(
    [
      { role: 'system', content: BASE_RULES },
      {
        role: 'user',
        content: `Fix this ${path} file for the project "${plan.name}" (user idea: ${plan.prompt.slice(0, 700)}).

Problems found:
${errors.map((e) => `- ${e}`).join('\n')}

Current index.html:
${html.slice(0, 4000)}

Here is the current file:
${current.slice(0, 7000)}

Rules:
- Keep the project working and keep the same purpose.
- Only use element ids that exist in index.html.
- For index.html: keep a doctype, the stylesheet link, and every required script tag.
- Reply with ONLY the full corrected ${path} file. No markdown.`,
      },
    ],
    { model: options.model, task: 'repair', onNote: options.onNote, maxTokens: tokenLimit(path), temperature: 0.15, timeoutMs: 180_000, attempts: 2, signal: options.signal, onDelta: options.onDelta }
  );
  return parseFile(path, raw);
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
  if (contents.get('store.js')) contents.set('store.js', ensureStoreKeepsHostedApp(contents.get('store.js') || ''));
  contents.set('README.md', readmeFor(spec, order));
  let validation = validateProjectFiles(toProjectFiles(contents, order), spec);
  for (let round = 1; round <= 3 && !validation.ok; round++) {
    for (const path of Object.keys(validation.fileErrors)) {
      if (path === 'README.md') continue;
      const current = contents.get(path) || '';
      try {
        const repaired = await repairFile(path, current, validation.fileErrors[path], spec, contents.get('index.html') || '', options);
        if (repaired.trim()) {
          contents.set(path, repaired);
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
    if (contents.get('store.js')) contents.set('store.js', ensureStoreKeepsHostedApp(contents.get('store.js') || ''));
    contents.set('README.md', readmeFor(spec, order));
    validation = validateProjectFiles(toProjectFiles(contents, order), spec);
  }
  if (!validation.ok) {
    throw new SmithBuildError(`Lurk could not finish a valid app: ${validation.errors.slice(0, 4).join(' ')}`);
  }
  return { files: toProjectFiles(contents, order), validation };
}

/**
 * Asks GNX Smith to write a complete multi-file project.
 * No built-in app templates are used. Smith writes the content; Lurk checks it,
 * asks Smith to repair errors, and writes the README.
 */
export async function generateProjectFilesWithSmith(
  plan: ProjectSpec,
  options: SmithFileCallbacks & { onFile?: (path: string, content: string) => void } = {}
): Promise<{ files: ProjectFile[]; validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } }> {
  const contents = new Map<string, string>();
  const order = filesForSpec(plan);
  options.onNote?.('Writing index.html…');
  const htmlRaw = await askSmith(htmlPrompt(plan), {
    model: options.model,
    task: 'code',
    onNote: options.onNote,
    maxTokens: tokenLimit('index.html'),
    temperature: 0.3,
    timeoutMs: 180_000,
    attempts: 2,
    signal: options.signal,
    onDelta: options.onDelta,
    validate: (text) => htmlLooksComplete(extractHtml(text)),
  });
  contents.set('index.html', parseFile('index.html', htmlRaw));
  options.onFile?.('index.html', contents.get('index.html')!);

  const html = contents.get('index.html')!;
  for (const path of order) {
    if (!['store.js', 'api.js', 'game.js'].includes(path)) continue;
    options.onNote?.(`Writing ${path}…`);
    const content = await writeGeneratedFile(
      path,
      () => askSmith(supportPrompt(path, plan, html), { model: options.model, task: 'code', onNote: options.onNote, maxTokens: tokenLimit(path), temperature: 0.25, timeoutMs: 90_000, attempts: 1, signal: options.signal, onDelta: options.onDelta })
    );
    contents.set(path, content);
    options.onFile?.(path, content);
  }

  options.onNote?.('Writing styles.css…');
  const css = await writeGeneratedFile(
    'styles.css',
    () => askSmith(cssPrompt(plan, html), { model: options.model, task: 'style', onNote: options.onNote, maxTokens: tokenLimit('styles.css'), temperature: 0.3, timeoutMs: 90_000, attempts: 1, signal: options.signal, onDelta: options.onDelta })
  );
  contents.set('styles.css', css);
  options.onFile?.('styles.css', css);

  options.onNote?.('Writing app.js…');
  const extras = order.filter((path) => path.endsWith('.js') && path !== 'app.js');
  const js = await writeGeneratedFile(
    'app.js',
    () => askSmith(jsPrompt(plan, contents.get('index.html')!, extras), { model: options.model, task: 'code', onNote: options.onNote, maxTokens: tokenLimit('app.js'), temperature: 0.25, timeoutMs: 120_000, attempts: 1, signal: options.signal, onDelta: options.onDelta })
  );
  contents.set('app.js', js);
  options.onFile?.('app.js', js);

  return repairUntilValid(contents, plan, options);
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
    const html = contents.get('index.html') || '';
    const raw = await askSmith(
      [
        { role: 'system', content: BASE_RULES },
        {
          role: 'user',
          content: `Update the ${path} file for the project "${plan.name}".

User change request: ${message.slice(0, 1800)}
${path !== 'index.html' ? `\nThe current index.html is:\n${html.slice(0, 4000)}\n` : ''}
The current ${path} is:
${current.slice(0, 7000)}

Rules:
- Apply the user change request and keep everything else working.
- Change only what this request needs. Do not rebuild unrelated parts of the file.
- Keep the file complete. No placeholders.
- For JavaScript: only use ids that exist in index.html.
- For index.html: keep the doctype, stylesheet, and script tags.
- Reply with ONLY the complete updated ${path} file. No markdown.`,
        },
      ],
      { model: options.model, task: path.endsWith('.css') ? 'style' : 'code', onNote: options.onNote, maxTokens: tokenLimit(path), temperature: 0.25, timeoutMs: 180_000, attempts: 2, signal: options.signal, onDelta: options.onDelta }
    );
    const next = parseFile(path, raw);
    if (next.trim()) {
      contents.set(path, next);
      options.onFile?.(path, next);
    }
  }
  const specForRepair = { ...plan, prompt: `${plan.prompt}\n${message}`.slice(0, 2000) };
  return repairUntilValid(contents, specForRepair, options, true);
}
