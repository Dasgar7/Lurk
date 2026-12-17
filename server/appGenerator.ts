import vm from 'node:vm';
import { callGnxSmith } from './gnxSmithClient';
import type { Archetype, FileLanguage, ProjectFile, ProjectSpec } from './projects';
import { PALETTES } from './archetypes/shared';
import { buildAppTemplate, buildGameTemplate, buildSiteTemplate } from './archetypes';

const ARCHETYPE_KEYWORDS: Array<{ type: Archetype; re: RegExp }> = [
  { type: 'snake', re: /\bsnake\b/i },
  { type: '2048', re: /\b2048\b/i },
  { type: 'memory', re: /\b(memory|matching pairs?|concentration)\s*(game|cards?)?\b/i },
  { type: 'ttt', re: /\b(tic[- ]?tac[- ]?toe|noughts and crosses|xs and os)\b/i },
  { type: 'breakout', re: /\b(breakout|brick breaker|paddle ball|arkanoid)\b/i },
  { type: 'todo', re: /\b(todo|to-do|task (manager|list|app)|kanban|crm|checklist|project tracker|chore)\b/i },
  { type: 'notes', re: /\b(notes?|notebook|journal|diary|blog|wiki|writing app)\b/i },
  { type: 'expense', re: /\b(expense|budget|finance|money tracker|spending|income|bills?)\b/i },
  { type: 'store', re: /\b(store|storefront|ecommerce|e-commerce|online shop|product catalog|products?|marketplace|shopping cart|merch)\b/i },
  { type: 'portfolio', re: /\b(portfolio|resume|cv|personal (site|website|page)|photographer|designer (site|portfolio)|freelancer)\b/i },
  { type: 'landing', re: /\b(landing|website|web site|business site|agency|startup|saas|restaurant|coffee shop|gym|salon|clinic|real estate|nonprofit)\b/i },
  { type: 'quiz', re: /\b(quiz|trivia|flash ?cards?|test app|exam|learning app|study)\b/i },
  { type: 'calculator', re: /\b(calculator|unit converter|converter|math tool|tip calculator)\b/i },
  { type: 'pomodoro', re: /\b(pomodoro|focus timer|countdown|study timer|timer app)\b/i },
  { type: 'habit', re: /\b(habit|streak|daily tracker|routine|water tracker)\b/i },
  { type: 'weather', re: /\b(weather|forecast|temperature app)\b/i },
  { type: 'recipe', re: /\b(recipe|cookbook|meal planner|food blog)\b/i },
  { type: 'events', re: /\b(event|booking|appointment|schedule|calendar|ticket)\b/i },
  { type: 'chat', re: /\b(chat|messenger|messaging|chatbot|support inbox)\b/i },
  { type: 'landing', re: /\b(site|page|app|tool)\b/i },
];

/** Returns the archetype only when the prompt clearly names one (not the generic fallback). */
export function detectSpecificArchetype(prompt: string): Archetype | null {
  for (const item of ARCHETYPE_KEYWORDS.slice(0, -1)) {
    if (item.re.test(prompt)) return item.type;
  }
  return null;
}

export function detectArchetype(prompt: string): Archetype {
  return detectSpecificArchetype(prompt) || 'landing';
}

export function detectPalette(prompt: string): ProjectSpec['palette'] {
  const lower = prompt.toLowerCase();
  if (/\b(blue|ocean|sky|cyan|aqua)\b/.test(lower)) return 'blue';
  if (/\b(green|emerald|mint|forest|nature|eco)\b/.test(lower)) return 'emerald';
  if (/\b(pink|rose|red|crimson|love)\b/.test(lower)) return 'rose';
  if (/\b(orange|yellow|amber|gold|warm|sunset)\b/.test(lower)) return 'amber';
  if (/\b(black|white|gray|grey|minimal|monochrome)\b/.test(lower)) return 'slate';
  return 'violet';
}

function cleanPromptName(prompt: string): string {
  const quoted = prompt.match(/called\s+["“']?([^"”'\n.,]{2,42})/i) || prompt.match(/named\s+["“']?([^"”'\n.,]{2,42})/i);
  if (quoted) return quoted[1].trim();
  const forMatch = prompt.match(/\bfor\s+(?:a|an|my|our)\s+([a-z0-9 &'-]{3,34})/i);
  const fallback: Record<Archetype, string> = {
    todo: 'TaskFlow',
    notes: 'Notebook',
    expense: 'MoneyMate',
    landing: 'Lumen Studio',
    portfolio: 'Studio Folio',
    store: 'Nova Market',
    quiz: 'QuizSpark',
    calculator: 'CalcKit',
    pomodoro: 'FocusFlow',
    habit: 'HabitLoop',
    weather: 'SkyCast',
    recipe: 'Pantry',
    events: 'Gatherly',
    chat: 'Chatter',
    snake: 'Neon Snake',
    '2048': 'Merge 2048',
    memory: 'Memory Match',
    ttt: 'Tic Tac Toe',
    breakout: 'Brick Bounce',
  };
  const base = fallback[detectArchetype(prompt)];
  if (forMatch && !/^(a|an|the|my|our)$/i.test(forMatch[1].trim())) {
    return forMatch[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return base;
}

function defaultTagline(type: Archetype): string {
  const lines: Record<Archetype, string> = {
    todo: 'Organize tasks, beat deadlines, and get things done.',
    notes: 'Capture ideas and keep your thoughts in one calm place.',
    expense: 'See where your money goes and plan what comes next.',
    landing: 'A clear, modern website that turns visitors into customers.',
    portfolio: 'Selected work, skills, and a simple way to get in touch.',
    store: 'A clean storefront with a cart that works.',
    quiz: 'Short quizzes that make learning feel like a game.',
    calculator: 'A fast calculator and converter for everyday numbers.',
    pomodoro: 'Focused work sessions with simple, calm breaks.',
    habit: 'Build small daily habits and watch your streak grow.',
    weather: 'Live weather and a clear 5-day forecast for any city.',
    recipe: 'Save recipes, follow steps, and plan meals.',
    events: 'Plan events, track guests, and keep every detail organized.',
    chat: 'A lightweight team chat with channels and local history.',
    snake: 'Eat, grow, and beat your high score.',
    '2048': 'Slide tiles, merge numbers, and chase 2048.',
    memory: 'Flip cards, match pairs, and train your memory.',
    ttt: 'A classic board game against a clever opponent.',
    breakout: 'Break every brick with a bouncing ball.',
  };
  return lines[type];
}

function defaultSeed(type: Archetype): string[] {
  const seeds: Record<Archetype, string[]> = {
    todo: ['Plan the week', 'Review project goals', 'Ship the first version'],
    notes: ['Welcome to your notebook — click New note to start.', 'Ideas are easy to lose. Write them down before they fade.'],
    expense: ['Coffee', 'Groceries', 'Transport'],
    landing: ['Fast setup', 'Works on every screen', 'Ready to share'],
    portfolio: ['Product design', 'Web development', 'Brand identity'],
    store: ['Everyday Tote', 'Ceramic Mug', 'Desk Lamp'],
    quiz: ['What planet is known as the Red Planet?|Mars|Venus|Jupiter|Mercury', 'What is 7 x 8?|56|54|48|64', 'Which language runs in a web browser?|JavaScript|Python|C++|Java'],
    calculator: [],
    pomodoro: ['Deep work', 'Study session', 'Creative sprint'],
    habit: ['Drink water', 'Read 10 pages', 'Walk 20 minutes'],
    weather: ['London', 'New York', 'Tokyo'],
    recipe: ['Rainbow Bowl', 'Quick Pasta', 'Berry Toast'],
    events: ['Team dinner', 'Product launch', 'Birthday party'],
    chat: ['Welcome to the team chat!', 'Share an update or ask a question.'],
    snake: [],
    '2048': [],
    memory: ['🚀', '🎧', '🌙', '🔥', '🍀', '🎲'],
    ttt: [],
    breakout: [],
  };
  return seeds[type];
}

function extractFeatures(prompt: string, type: Archetype): string[] {
  const lower = prompt.toLowerCase();
  const features: string[] = [];
  if (/\bdark mode\b|\bdark theme\b/.test(lower)) features.push('Dark mode');
  if (/\bsearch\b/.test(lower)) features.push('Search');
  if (/\bfilter/.test(lower)) features.push('Filters');
  if (/\bexport\b|\bdownload\b/.test(lower)) features.push('Export');
  if (features.length === 0) {
    const defaults: Record<Archetype, string[]> = {
      todo: ['Add, complete, and delete tasks', 'Priority and due dates', 'Saved in this browser'],
      notes: ['Create and edit notes', 'Search and pin favorites', 'Saved in this browser'],
      expense: ['Track income and spending', 'Category breakdown', 'Saved in this browser'],
      landing: ['Responsive layout', 'Clear call to action', 'Contact form'],
      portfolio: ['Project gallery', 'Skill list', 'Contact section'],
      store: ['Product catalog', 'Working cart', 'Checkout summary'],
      quiz: ['Instant feedback', 'Score tracking', 'Replay anytime'],
      calculator: ['Basic and advanced operations', 'Keyboard support', 'History'],
      pomodoro: ['Focus and break cycles', 'Task list', 'Session counter'],
      habit: ['Daily check-ins', 'Current streak', 'Weekly view'],
      weather: ['City search', 'Current conditions', '5-day forecast'],
      recipe: ['Recipe library', 'Step-by-step view', 'Add your own recipes'],
      events: ['Create events', 'Guest list', 'Status tracking'],
      chat: ['Channels', 'Instant replies', 'Saved locally'],
      snake: ['Keyboard and touch controls', 'High score', 'Pause and restart'],
      '2048': ['Arrow and swipe controls', 'Score and best score', 'Win at 2048'],
      memory: ['Card flip pairs', 'Move counter', 'Best time'],
      ttt: ['You vs computer', 'Win detection', 'Scoreboard'],
      breakout: ['Paddle and ball physics', 'Levels and lives', 'Touch and keyboard'],
    };
    return defaults[type];
  }
  return features.slice(0, 4);
}

export function createSpecFromPrompt(prompt: string): ProjectSpec {
  const type = detectArchetype(prompt);
  const palette = detectPalette(prompt);
  const name = cleanPromptName(prompt);
  const pal = PALETTES[palette];
  const singleFile = /\b(single|one)[ -]?(file|page|html)\b/i.test(prompt);
  const features = extractFeatures(prompt, type);
  if (singleFile) features.push('Single-file build');
  return {
    archetype: type,
    name,
    tagline: defaultTagline(type),
    prompt,
    palette,
    primary: pal.primary,
    accent: pal.accent,
    storageKey: `lurk_${type}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'app'}`,
    features,
    seed: defaultSeed(type),
  };
}

const KIND_VALUES: Archetype[] = ['todo', 'notes', 'expense', 'landing', 'portfolio', 'store', 'quiz', 'calculator', 'pomodoro', 'habit', 'weather', 'recipe', 'events', 'chat', 'snake', '2048', 'memory', 'ttt', 'breakout'];

export function parseModelHint(raw: string, fallback: ProjectSpec): Partial<ProjectSpec> {
  const cleaned = (raw || '').replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return {};
  try {
    const obj = JSON.parse(cleaned.slice(start, end + 1));
    const hint: Partial<ProjectSpec> = {};
    const kind = String(obj.kind || obj.type || '').toLowerCase().trim();
    if ((KIND_VALUES as string[]).includes(kind)) hint.archetype = kind as Archetype;
    const name = String(obj.name || obj.title || '').trim().replace(/^["']|["']$/g, '');
    if (name.length >= 2 && name.length <= 42) hint.name = name;
    const tagline = String(obj.tagline || obj.description || '').trim().replace(/^["']|["']$/g, '');
    if (tagline.length >= 8 && tagline.length <= 140) hint.tagline = tagline;
    if (Array.isArray(obj.features)) {
      const features = obj.features
        .map((f: unknown) => (typeof f === 'string' ? f.trim() : ''))
        .filter((f: string) => f.length >= 2 && f.length <= 60)
        .slice(0, 4);
      if (features.length) hint.features = features;
    }
    return hint;
  } catch {
    // Small models often cut JSON short. Keep whatever complete fields we can.
    const kind = cleaned.match(/"kind"\s*:\s*"([a-z0-9]+)"/i)?.[1]?.toLowerCase();
    const name = cleaned.match(/"name"\s*:\s*"([^"]{2,42})"/i)?.[1];
    const hint: Partial<ProjectSpec> = {};
    if (kind && (KIND_VALUES as string[]).includes(kind)) hint.archetype = kind as Archetype;
    if (name) hint.name = name;
    return hint;
  }
}

/**
 * Ask GNX Smith for a tiny structured plan. The prompt is intentionally short
 * because the free server is a small model. A deterministic parser always
 * produces a valid spec when the model is slow or waking up.
 */
export async function planWithGnxSmith(
  prompt: string,
  options: { signal?: AbortSignal; onNote?: (note: string) => void } = {}
): Promise<{ spec: ProjectSpec; modelUsed: boolean }> {
  const fallback = createSpecFromPrompt(prompt);
  const kindList = 'todo, notes, expense, landing, portfolio, store, quiz, calculator, pomodoro, habit, weather, recipe, events, chat, snake, 2048, memory, ttt, breakout';
  try {
    options.onNote?.('GNX Smith is reading your idea…');
    const res = await callGnxSmith(
      [
        {
          role: 'system',
          content: `You are GNX Smith, the planning brain of Lurk. Choose the best kind from: ${kindList}. Reply with ONE JSON object only, no markdown: {"kind":"todo","name":"Short App Name","tagline":"One clear sentence."}`,
        },
        { role: 'user', content: prompt.slice(0, 600) },
      ],
      { maxTokens: 85, temperature: 0.1, timeoutMs: 32_000, attempts: 2, signal: options.signal }
    );
    const hint = parseModelHint(res.text, fallback);
    // The small model sometimes guesses the wrong kind. When the prompt clearly names one
    // of our 19 archetypes, the deterministic classifier is always right.
    if (detectSpecificArchetype(prompt)) delete hint.archetype;
    const spec: ProjectSpec = { ...fallback, ...hint };
    if (hint.archetype && hint.archetype !== fallback.archetype) {
      spec.seed = defaultSeed(hint.archetype);
      if (!hint.features) spec.features = extractFeatures(prompt, hint.archetype);
    }
    const pal = PALETTES[spec.palette];
    spec.primary = pal.primary;
    spec.accent = pal.accent;
    spec.storageKey = `lurk_${spec.archetype}_${spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'app'}`;
    return { spec, modelUsed: true };
  } catch (error) {
    options.onNote?.('GNX Smith is resting, so Lurk is using its built-in planner.');
    return { spec: fallback, modelUsed: false };
  }
}

export function applyEditToSpec(spec: ProjectSpec, message: string): ProjectSpec {
  const next: ProjectSpec = { ...spec, prompt: `${spec.prompt}\nEdit: ${message}` };
  const lower = message.toLowerCase();
  const palette = detectPalette(message);
  if (/\b(blue|green|emerald|pink|rose|red|orange|yellow|amber|purple|violet|black|white|gray|grey|slate)\b/.test(lower)) {
    next.palette = palette;
    next.primary = PALETTES[palette].primary;
    next.accent = PALETTES[palette].accent;
  }
  const rename = message.match(/\b(?:rename|call|change (?:the )?(?:name|title) to)\s+(?:(?:it|this|the app)\s+)?(?:to\s+)?["“']?([^"”'\n.,]{2,42}?)(?=\s+(?:and|then|with|make|add|change|set)\b|$)/i);
  if (rename) {
    next.name = rename[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
    next.storageKey = `lurk_${next.archetype}_${next.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'app'}`;
  }
  const tagline = message.match(/\b(?:tagline|subtitle|heading|headline)\s*(?:to|:)?\s*["“']([^"”'\n]{6,140})["”']/i);
  if (tagline) next.tagline = tagline[1].trim();
  if (/\b(dark mode|dark theme)\b/.test(lower)) next.features = Array.from(new Set([...next.features, 'Dark mode']));
  if (/\b(add|include|with)\b.*\b(search|filter|export|dark)\b/.test(lower)) {
    const added = ['Search', 'Filter', 'Export', 'Dark mode'].filter((f) => lower.includes(f.toLowerCase()));
    next.features = Array.from(new Set([...next.features, ...added]));
  }
  const itemAdd = message.match(/\b(?:add|create|new)\s+(?:a\s+)?(?:task|item|note|product|recipe|event|habit)\s*(?:called|named|:)?\s*["“']?([^"”'\n.,]{2,50})/i);
  if (itemAdd) next.seed = [...next.seed, itemAdd[1].trim()];
  const quoted = message.match(/\b(?:say|text|headline|title|hero)\s*[:=]?\s*["“']([^"”'\n]{2,120})["”']/i);
  if (quoted) next.tagline = quoted[1].trim();
  return next;
}

export function generateProjectFiles(spec: ProjectSpec): ProjectFile[] {
  let parts;
  if (['snake', '2048', 'memory', 'ttt', 'breakout'].includes(spec.archetype)) {
    parts = buildGameTemplate(spec);
  } else if (['landing', 'portfolio', 'store'].includes(spec.archetype)) {
    parts = buildSiteTemplate(spec);
  } else {
    parts = buildAppTemplate(spec);
  }
  const now = Date.now();
  const make = (path: string, language: FileLanguage, content: string): ProjectFile => ({
    path,
    language,
    content,
    updatedAt: now,
  });
  const readme = `# ${spec.name}\n\n${spec.tagline}\n\nBuilt with **Lurk** using **GNX Smith** and a deterministic multi-file scaffold. The app works offline with no paid services and is ready to publish.\n\n## Files\n\n- \`index.html\` — structure and accessible markup\n- \`styles.css\` — responsive styles, light and dark theme\n- \`app.js\` — app logic and local storage\n\n## Run\n\nOpen \`index.html\` in any browser, or use Lurk's Preview tab.\n\n## Features\n\n${spec.features.map((f) => `- ${f}`).join('\n')}\n`;
  return [
    make('index.html', 'html', parts.html),
    make('styles.css', 'css', parts.css),
    make('app.js', 'javascript', parts.js),
    make('README.md', 'markdown', readme),
  ];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export function validateProjectFiles(files: ProjectFile[]): ValidationResult {
  const errors: string[] = [];
  const map = new Map(files.map((f) => [f.path, f]));
  const html = map.get('index.html');
  const js = map.get('app.js');
  const css = map.get('styles.css');
  if (!html) errors.push('index.html is missing.');
  if (!js) errors.push('app.js is missing.');
  if (css) {
    const opens = (css.content.match(/\{/g) || []).length;
    const closes = (css.content.match(/\}/g) || []).length;
    if (opens !== closes) errors.push(`styles.css has unbalanced braces (${opens} open, ${closes} close).`);
  }
  if (html) {
    if (!/<!doctype html>/i.test(html.content)) errors.push('index.html has no doctype.');
    if (!/<\/html>/i.test(html.content)) errors.push('index.html is not closed properly.');
    if (!/href="styles\.css"/.test(html.content)) errors.push('index.html does not link styles.css.');
    if (!/src="app\.js"/.test(html.content)) errors.push('index.html does not load app.js.');
    const withoutScripts = html.content.replace(/<script[\s\S]*?<\/script>/gi, '');
    const openDivs = (withoutScripts.match(/<div\b/g) || []).length;
    const closeDivs = (withoutScripts.match(/<\/div>/g) || []).length;
    if (openDivs !== closeDivs) errors.push(`index.html has unbalanced div tags (${openDivs} open, ${closeDivs} close).`);
  }
  if (js) {
    try {
      new vm.Script(js.content, { filename: 'app.js' });
    } catch (error) {
      errors.push(`app.js syntax error: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { ok: errors.length === 0, errors };
}
