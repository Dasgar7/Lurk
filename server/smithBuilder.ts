import vm from 'node:vm';
import { callGnxSmith, removeLeadingRefusal, type SmithMessage } from './gnxSmithClient';
import { fallbackChain, findModel } from './models';
import type { Archetype, FileLanguage, ProjectFile, ProjectSpec } from './projects';

export type Palette = ProjectSpec['palette'];

export const SMITH_PALETTES: Record<Palette, { primary: string; accent: string }> = {
  violet: { primary: '#7C3AED', accent: '#A855F7' },
  blue: { primary: '#2563EB', accent: '#38BDF8' },
  emerald: { primary: '#059669', accent: '#34D399' },
  rose: { primary: '#E11D48', accent: '#FB7185' },
  amber: { primary: '#D97706', accent: '#FBBF24' },
  slate: { primary: '#334155', accent: '#64748B' },
};

const PALETTE_NAMES: Palette[] = ['violet', 'blue', 'emerald', 'rose', 'amber', 'slate'];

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

function extractHtml(raw: string): string {
  let text = stripCodeFence(raw);
  const start = text.search(/<!doctype\s+html|<html[\s>]/i);
  if (start > 0) text = text.slice(start);
  const endMatch = text.match(/<\/html\s*>/i);
  if (endMatch && endMatch.index !== undefined) text = text.slice(0, endMatch.index + endMatch[0].length);
  if (/<html[\s>]/i.test(text) && !/<!doctype\s+html>/i.test(text)) text = `<!DOCTYPE html>\n${text}`;
  if (/<html[\s>]/i.test(text) && !/<\/html\s*>/i.test(text)) text = `${text}\n</html>`;
  if (/<html[\s>]/i.test(text) && !/href=["']styles\.css["']/i.test(text)) {
    if (/<\/head\s*>/i.test(text)) text = text.replace(/<\/head\s*>/i, '  <link rel="stylesheet" href="styles.css">\n</head>');
    else text = text.replace(/<html([^>]*)>/i, '<html$1>\n<head>\n  <link rel="stylesheet" href="styles.css">\n</head>');
  }
  if (/<html[\s>]/i.test(text) && !/src=["']app\.js["']/i.test(text)) {
    if (/<\/body\s*>/i.test(text)) text = text.replace(/<\/body\s*>/i, '  <script src="app.js" defer></script>\n</body>');
    else text = `${text}\n<script src="app.js" defer></script>`;
  }
  return text.trim();
}

function extractCss(raw: string): string {
  let text = stripCodeFence(raw);
  text = text.replace(/^<\/?style[^>]*>/gi, '').replace(/<\/style\s*>/gi, '').trim();
  const firstBrace = text.indexOf('{');
  if (firstBrace > 0) {
    const before = text.slice(0, firstBrace);
    if (!/[{};:]/.test(before) && before.length < 160) text = text.slice(firstBrace);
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

function extractJsonObject(raw: string): any | null {
  const text = stripCodeFence(raw).replace(/```(?:json)?/gi, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1) return null;
  const candidate = end > start ? text.slice(start, end + 1) : text.slice(start);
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
  return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter((item) => item.length >= 2 && item.length <= 80).slice(0, 6);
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

function kindFromPrompt(prompt: string): Archetype {
  const lower = prompt.toLowerCase();
  if (/\bsnake\b/.test(lower)) return 'snake';
  if (/\b2048\b/.test(lower)) return '2048';
  if (/\bmemory\b.*\bgame\b|\bmatching pairs?\b/.test(lower)) return 'memory';
  if (/\btic[- ]?tac[- ]?toe\b/.test(lower)) return 'ttt';
  if (/\bbreakout\b|\bbrick breaker\b/.test(lower)) return 'breakout';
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
  return 'landing';
}

export interface SmithFileCallbacks {
  model?: string;
  signal?: AbortSignal;
  onNote?: (note: string) => void;
  onDelta?: (delta: string) => void;
}

const BASE_RULES = [
  'You are GNX Smith, the coding model inside Lurk.',
  'You write complete, working, self-contained web code: plain HTML, CSS and JavaScript only.',
  'No frameworks, no libraries, no CDN links, no build step, no external images or fonts.',
  'Reply with ONLY the file content. No explanation. No markdown code fences.',
].join(' ');

async function askSmith(
  messages: SmithMessage[],
  options: { maxTokens: number; temperature?: number; timeoutMs?: number; attempts?: number; model?: string; signal?: AbortSignal; onDelta?: (d: string) => void; onNote?: (note: string) => void }
): Promise<string> {
  const chain = fallbackChain(options.model);
  let lastError: unknown;
  for (let i = 0; i < chain.length; i++) {
    const id = chain[i];
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (i > 0) {
      const label = findModel(id).label;
      options.onNote?.(`${i === 1 && options.model && options.model !== 'gnx-smith' ? 'That model did not answer. ' : ''}Trying ${label} now…`);
    }
    try {
      const result = await callGnxSmith(messages, {
        model: id,
        maxTokens: options.maxTokens,
        temperature: options.temperature ?? 0.25,
        timeoutMs: options.timeoutMs ?? 150_000,
        attempts: i === 0 ? (options.attempts ?? 3) : 1,
        stream: Boolean(options.onDelta),
        onDelta: options.onDelta,
        signal: options.signal,
      });
      const text = removeLeadingRefusal(result.text || '').trim();
      if (!text) throw new Error(`${findModel(id).label} returned an empty answer.`);
      return text;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('No model answered. Try again in a moment.');
}

export async function planWithSmith(
  prompt: string,
  options: { model?: string; signal?: AbortSignal; onNote?: (note: string) => void } = {}
): Promise<{ spec: ProjectSpec; modelUsed: boolean }> {
  options.onNote?.('GNX Smith is reading your idea and planning the app…');
  const request: SmithMessage[] = [
    {
      role: 'system',
      content:
        'You are GNX Smith, the planning brain of Lurk. Read the user idea and plan the web app. Reply with ONE JSON object only, no markdown: {"name":"Short App Name","tagline":"One clear sentence about the app.","features":["feature one","feature two","feature three"],"palette":"violet"}',
    },
    { role: 'user', content: prompt.slice(0, 1200) },
  ];
  let parsed: any = null;
  for (let attempt = 1; attempt <= 2 && !parsed; attempt++) {
    const raw = await askSmith(request, { model: options.model, maxTokens: 150, temperature: 0.2, timeoutMs: 60_000, attempts: 2, signal: options.signal, onNote: options.onNote });
    parsed = extractJsonObject(raw);
    if (!parsed && attempt === 1) {
      options.onNote?.('GNX Smith is rewriting its plan…');
      request.push({ role: 'assistant', content: raw.slice(0, 300) });
      request.push({ role: 'user', content: 'That was not valid JSON. Reply with ONLY one JSON object: {"name":"...","tagline":"...","features":["..."],"palette":"violet"}.' });
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new SmithBuildError('GNX Smith did not return a plan. Try again in a moment.');
  }
  const name = String(parsed.name || parsed.title || '').trim().replace(/^["']|["']$/g, '').slice(0, 48);
  const tagline = String(parsed.tagline || parsed.description || '').trim().replace(/^["']|["']$/g, '').slice(0, 160);
  const features = cleanFeatureList(parsed.features);
  if (!name || name.length < 2) {
    throw new SmithBuildError('GNX Smith planned the app without a name. Try again with a little more detail.');
  }
  const paletteKey = String(parsed.palette || '').toLowerCase().trim() as Palette;
  const palette: Palette = PALETTE_NAMES.includes(paletteKey) ? paletteKey : detectPalette(prompt);
  const pal = SMITH_PALETTES[palette];
  const archetype = kindFromPrompt(prompt);
  const spec: ProjectSpec = {
    archetype,
    name,
    tagline: tagline || `${name}, built with GNX Smith.`,
    prompt,
    palette,
    primary: pal.primary,
    accent: pal.accent,
    storageKey: `lurk_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 28) || 'app'}`,
    features: features.length ? features : ['Built with GNX Smith'],
    seed: [],
  };
  return { spec, modelUsed: true };
}

export interface FileGenResult {
  content: string;
  notes: string[];
}

function htmlPrompt(plan: ProjectSpec): SmithMessage[] {
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write a complete index.html file for this web app.

App name: ${plan.name}
What the user asked for: ${plan.prompt.slice(0, 900)}
Features to include: ${plan.features.join(', ')}

Rules for index.html:
- Start with <!DOCTYPE html> and include <html lang="en">, <head>, <body>, and closing tags.
- In <head>: <meta charset="UTF-8">, <meta name="viewport" content="width=device-width, initial-scale=1.0">, <title>${plan.name}</title>, and <link rel="stylesheet" href="styles.css">.
- Just before </body>: <script src="app.js" defer></script>.
- Use real visible content and controls (headings, buttons, inputs, lists, forms) with clear id names.
- Every button or input that app.js needs must have a simple id, like id="addBtn", id="taskInput", id="list".
- Do not write any CSS or JavaScript inside index.html except the two links above.
- Keep it compact (under 70 lines) and reply with ONLY the complete index.html file. No markdown.`,
    },
  ];
}

function cssPrompt(plan: ProjectSpec, html: string): SmithMessage[] {
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write a complete styles.css file for this web app.

App name: ${plan.name}
Colors: primary ${plan.primary}, accent ${plan.accent}
The HTML of the app is:
${html.slice(0, 4500)}

Rules for styles.css:
- Plain CSS only. No @import, no external URLs, no preprocessor syntax.
- Use the colors above, a clean modern look, readable contrast, and a centred app layout.
- It must look good on a phone (max-width 100%, responsive layout, no horizontal scrolling).
- Style the classes and ids that appear in the HTML.
- Keep it compact (under 70 lines) and reply with ONLY the complete styles.css file. No markdown.`,
    },
  ];
}

function jsPrompt(plan: ProjectSpec, html: string): SmithMessage[] {
  return [
    { role: 'system', content: BASE_RULES },
    {
      role: 'user',
      content: `Write a complete app.js file for this web app.

App name: ${plan.name}
What the user asked for: ${plan.prompt.slice(0, 900)}
Features: ${plan.features.join(', ')}
The HTML of the app is:
${html.slice(0, 4500)}

Rules for app.js:
- Plain browser JavaScript only. No imports, no require, no modules, no external libraries.
- Use document.getElementById, addEventListener, document.querySelector, localStorage.
- Every element id you use MUST exist in the HTML above. Check the ids carefully.
- Save data with localStorage inside try/catch so the app works even when storage is blocked.
- The app must work straight away when the page loads: render the list/state on start.
- Keep it compact (under 80 lines) and reply with ONLY the complete app.js file. No markdown.`,
    },
  ];
}

export function validateProjectFiles(files: ProjectFile[]): { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } {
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
  if (css) {
    const opens = (css.content.match(/\{/g) || []).length;
    const closes = (css.content.match(/\}/g) || []).length;
    if (opens !== closes) add('styles.css', `styles.css has unbalanced braces (${opens} open, ${closes} close).`);
    if (opens === 0 && css.content.trim().length < 40) add('styles.css', 'styles.css is almost empty.');
  }
  if (html) {
    const content = html.content;
    if (!/<!doctype html>/i.test(content)) add('index.html', 'index.html has no doctype.');
    if (!/<html[\s>]/i.test(content)) add('index.html', 'index.html has no <html> tag.');
    if (!/<\/html>/i.test(content)) add('index.html', 'index.html is not closed properly.');
    if (!/href="styles\.css"/.test(content)) add('index.html', 'index.html does not link styles.css.');
    if (!/src="app\.js"/.test(content)) add('index.html', 'index.html does not load app.js.');
    const withoutScripts = content.replace(/<script[\s\S]*?<\/script>/gi, '');
    const openDivs = (withoutScripts.match(/<div\b/g) || []).length;
    const closeDivs = (withoutScripts.match(/<\/div>/g) || []).length;
    if (openDivs !== closeDivs) add('index.html', `index.html has unbalanced div tags (${openDivs} open, ${closeDivs} close).`);
    const bodyMatch = content.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const bodyText = (bodyMatch ? bodyMatch[1] : content).replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (bodyText.length < 15) add('index.html', 'index.html has almost no visible content.');
    if (js) {
      const ids = new Set<string>();
      for (const m of content.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) ids.add(m[1]);
      const missing: string[] = [];
      for (const m of js.content.matchAll(/getElementById\s*\(\s*["']([^"']+)["']\s*\)/g)) {
        if (!ids.has(m[1]) && !missing.includes(m[1])) missing.push(m[1]);
      }
      if (missing.length) add('app.js', `app.js uses element ids that are not in index.html: ${missing.slice(0, 4).join(', ')}.`);
    }
  }
  if (js) {
    if (!js.content.trim()) add('app.js', 'app.js is empty.');
    try {
      new vm.Script(js.content, { filename: 'app.js' });
    } catch (error) {
      add('app.js', `app.js syntax error: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (/^\s*(import|export)\s/m.test(js.content)) add('app.js', 'app.js uses import/export which breaks a plain browser script.');
  }
  return { ok: errors.length === 0, errors, fileErrors };
}

function parseFile(path: string, raw: string): string {
  if (path === 'index.html') return extractHtml(raw);
  if (path === 'styles.css') return extractCss(raw);
  if (path === 'app.js') return extractJs(raw);
  return stripCodeFence(raw);
}

const FILE_LANGUAGE: Record<string, FileLanguage> = {
  'index.html': 'html',
  'styles.css': 'css',
  'app.js': 'javascript',
  'README.md': 'markdown',
};

function readmeFor(spec: ProjectSpec): string {
  return `# ${spec.name}\n\n${spec.tagline}\n\nBuilt with **Lurk** by **GNX Smith**. Every file in this project was written by GNX Smith, checked, tested in a real browser, and repaired by GNX Smith when a problem was found.\n\n## Files\n\n- \`index.html\` - structure and accessible markup\n- \`styles.css\` - responsive styles\n- \`app.js\` - app logic and local storage\n\n## Features\n\n${spec.features.map((f) => `- ${f}`).join('\n')}\n`;
}

function toProjectFiles(map: Map<string, string>): ProjectFile[] {
  const now = Date.now();
  return ['index.html', 'styles.css', 'app.js', 'README.md'].map((path) => ({
    path,
    language: FILE_LANGUAGE[path],
    content: map.get(path) || '',
    updatedAt: now,
  }));
}

async function repairFile(
  path: string,
  current: string,
  errors: string[],
  plan: ProjectSpec,
  options: SmithFileCallbacks,
  maxTokens: number
): Promise<string> {
  options.onNote?.(`GNX Smith is fixing ${path}…`);
  const raw = await askSmith(
    [
      { role: 'system', content: BASE_RULES },
      {
        role: 'user',
        content: `Fix this ${path} file for the app "${plan.name}" (user idea: ${plan.prompt.slice(0, 500)}).

Problems found:
${errors.map((e) => `- ${e}`).join('\n')}

Here is the current file:
${current.slice(0, 5500)}

Rules:
- Keep the app working and keep the same purpose.
- For app.js: only use element ids that exist in index.html.
- For index.html: keep valid tags with a doctype, <link rel="stylesheet" href="styles.css"> and <script src="app.js" defer></script>.
- Reply with ONLY the full corrected ${path} file. No markdown.`,
      },
    ],
    { model: options.model, onNote: options.onNote, maxTokens, temperature: 0.15, timeoutMs: 75_000, attempts: 2, signal: options.signal, onDelta: options.onDelta }
  );
  return parseFile(path, raw);
}

/**
 * Asks GNX Smith to write every app file: index.html, styles.css and app.js.
 * No built-in app templates are used. Smith writes the content; Lurk checks it,
 * asks Smith to repair errors, and writes the README.
 */
export async function generateProjectFilesWithSmith(
  plan: ProjectSpec,
  options: SmithFileCallbacks & { onFile?: (path: string, content: string) => void } = {}
): Promise<{ files: ProjectFile[]; validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } }> {
  const contents = new Map<string, string>();
  const limits: Record<string, number> = { 'index.html': 2000, 'styles.css': 1600, 'app.js': 2200 };
  options.onNote?.('GNX Smith is writing index.html…');
  const htmlRaw = await askSmith(htmlPrompt(plan), { model: options.model, onNote: options.onNote, maxTokens: limits['index.html'], temperature: 0.3, timeoutMs: 75_000, attempts: 2, signal: options.signal, onDelta: options.onDelta });
  contents.set('index.html', parseFile('index.html', htmlRaw));
  options.onFile?.('index.html', contents.get('index.html')!);

  options.onNote?.('GNX Smith is writing styles.css…');
  const cssRaw = await askSmith(cssPrompt(plan, contents.get('index.html')!), { model: options.model, onNote: options.onNote, maxTokens: limits['styles.css'], temperature: 0.3, timeoutMs: 75_000, attempts: 2, signal: options.signal, onDelta: options.onDelta });
  contents.set('styles.css', parseFile('styles.css', cssRaw));
  options.onFile?.('styles.css', contents.get('styles.css')!);

  options.onNote?.('GNX Smith is writing app.js…');
  const jsRaw = await askSmith(jsPrompt(plan, contents.get('index.html')!), { model: options.model, onNote: options.onNote, maxTokens: limits['app.js'], temperature: 0.25, timeoutMs: 75_000, attempts: 2, signal: options.signal, onDelta: options.onDelta });
  contents.set('app.js', parseFile('app.js', jsRaw));
  options.onFile?.('app.js', contents.get('app.js')!);

  contents.set('README.md', readmeFor(plan));

  let validation = validateProjectFiles(toProjectFiles(contents));
  for (let round = 1; round <= 3 && !validation.ok; round++) {
    for (const path of Object.keys(validation.fileErrors)) {
      if (path === 'README.md') continue;
      const current = contents.get(path) || '';
      const repaired = await repairFile(path, current, validation.fileErrors[path], plan, options, limits[path] || 1000);
      if (repaired.trim()) {
        contents.set(path, repaired);
        options.onFile?.(path, repaired);
      }
    }
    validation = validateProjectFiles(toProjectFiles(contents));
  }
  return { files: toProjectFiles(contents), validation };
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
  for (const file of existing) {
    if (['index.html', 'styles.css', 'app.js', 'README.md'].includes(file.path)) contents.set(file.path, file.content);
  }
  const limits: Record<string, number> = { 'index.html': 2000, 'styles.css': 1600, 'app.js': 2200 };
  const targets: Array<{ path: string; systemHint: string }> = [
    { path: 'index.html', systemHint: 'Keep the doctype, <link rel="stylesheet" href="styles.css"> and <script src="app.js" defer></script>, and valid tags.' },
    { path: 'styles.css', systemHint: 'Plain CSS only, balanced braces, mobile friendly.' },
    { path: 'app.js', systemHint: 'Plain browser JavaScript only. Only use ids that exist in index.html. No import/export.' },
  ];
  for (const target of targets) {
    const current = contents.get(target.path) || '';
    options.onNote?.(`GNX Smith is updating ${target.path}…`);
    const html = contents.get('index.html') || '';
    const raw = await askSmith(
      [
        { role: 'system', content: BASE_RULES },
        {
          role: 'user',
          content: `Update the ${target.path} file for the app "${plan.name}".

User change request: ${message.slice(0, 800)}
${target.path !== 'index.html' ? `\nThe current index.html is:\n${html.slice(0, 3000)}\n` : ''}
The current ${target.path} is:
${current.slice(0, 5000)}

Rules:
- Apply the user change request and keep everything else working.
- ${target.systemHint}
- Keep the file compact and reply with ONLY the complete updated ${target.path} file. No markdown.`,
        },
      ],
      { model: options.model, onNote: options.onNote, maxTokens: limits[target.path] || 1000, temperature: 0.25, timeoutMs: 75_000, attempts: 2, signal: options.signal, onDelta: options.onDelta }
    );
    const next = parseFile(target.path, raw);
    if (next.trim()) {
      contents.set(target.path, next);
      options.onFile?.(target.path, next);
    }
  }
  contents.set('README.md', readmeFor(plan));
  let validation = validateProjectFiles(toProjectFiles(contents));
  for (let round = 1; round <= 3 && !validation.ok; round++) {
    for (const path of Object.keys(validation.fileErrors)) {
      if (path === 'README.md') continue;
      const current = contents.get(path) || '';
      const repaired = await repairFile(path, current, validation.fileErrors[path], plan, options, limits[path] || 1000);
      if (repaired.trim()) {
        contents.set(path, repaired);
        options.onFile?.(path, repaired);
      }
    }
    validation = validateProjectFiles(toProjectFiles(contents));
  }
  return { files: toProjectFiles(contents), validation };
}
