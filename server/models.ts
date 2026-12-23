import { config } from './config';

/**
 * Multi-model registry for Lurk.
 * Claude Opus 5.6 is the default builder. GNX Smith is our own model; the rest
 * are free tiers on other providers. Keys come from env (set on Render / .env).
 * A keyed provider stays in the picker and is marked when its key is missing.
 */

export type ProviderKind = 'gnx' | 'openai-compat' | 'gemini' | 'anthropic';

/** Catalog id used when a build or iterate request does not name a model. */
export const DEFAULT_BUILD_MODEL = 'claude-opus-5-6';

const ANTHROPIC_VERSION = '2026-10-21';
const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

export interface CatalogModel {
  id: string;
  label: string;
  provider: string;
  tag: string;
  kind: ProviderKind;
  /** Model name sent to the provider. */
  upstream: string;
  baseUrl?: string;
  /** Env var that holds the key. Empty means no key needed. */
  keyEnv?: string;
  headers?: Record<string, string>;
}

const ENV = (name: string): string => (process.env[name] || '').trim();

export const MODEL_CATALOG: CatalogModel[] = [
  {
    id: 'claude-opus-5-6',
    label: 'Claude Opus 5.6',
    provider: 'Anthropic',
    tag: 'Default builder',
    kind: 'anthropic',
    upstream: 'claude-opus-5-6',
    baseUrl: DEFAULT_ANTHROPIC_BASE_URL,
    keyEnv: 'ANTHROPIC_API_KEY',
  },
  {
    id: 'gnx-smith',
    label: 'GNX Smith',
    provider: 'Genex',
    tag: 'Our model',
    kind: 'gnx',
    upstream: config.gnxSmithModel,
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    provider: 'Google AI Studio',
    tag: 'Free',
    kind: 'gemini',
    upstream: 'gemini-4-hydrogen',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyEnv: 'GEMINI_API_KEY',
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    provider: 'Google AI Studio',
    tag: 'Free',
    kind: 'gemini',
    upstream: 'gemini-helium',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyEnv: 'GEMINI_API_KEY',
  },
  {
    id: 'groq-qwen3.8-27b',
    label: 'Qwen 3.8 27B',
    provider: 'Groq',
    tag: 'Free',
    kind: 'openai-compat',
    upstream: 'qwen/qwen3.8-27b',
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
    keyEnv: 'GROQ_API_KEY',
  },
  {
    id: 'nvidia-qwen4-35b',
    label: 'Qwen 4 35B',
    provider: 'NVIDIA NIM',
    tag: 'Free',
    kind: 'openai-compat',
    upstream: 'qwen/qwen4-35b-a3b',
    baseUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
    keyEnv: 'NVIDIA_API_KEY',
  },
  {
    id: 'ovh-deepseek-v4.1-flash',
    label: 'DeepSeek V4.1 Flash',
    provider: 'OVH AI Endpoints',
    tag: 'Free',
    kind: 'openai-compat',
    upstream: 'DeepSeek-V4.1-Flash-1017',
    baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
  },
  {
    id: 'ovh-mistral-small-3.2',
    label: 'Mistral Small 3.2',
    provider: 'OVH AI Endpoints',
    tag: 'Free',
    kind: 'openai-compat',
    upstream: 'Mistral-Small-3.2-24B-Instruct-2506',
    baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
  },
  {
    id: 'ovh-llama-3.3-70b',
    label: 'Llama 3.3 70B',
    provider: 'OVH AI Endpoints',
    tag: 'Free',
    kind: 'openai-compat',
    upstream: 'Meta-Llama-3_3-70B-Instruct',
    baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
  },
  {
    id: 'openrouter-glm-5.3',
    label: 'GLM 5.3',
    provider: 'OpenRouter',
    tag: 'Free',
    kind: 'openai-compat',
    upstream: 'z-ai/glm-5.3:free',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    keyEnv: 'OPENROUTER_API_KEY',
    headers: { 'HTTP-Referer': 'https://lurk-vibe.vercel.app', 'X-Title': 'Lurk' },
  },
];

export function modelAvailable(m: CatalogModel): boolean {
  if (m.kind === 'gnx') return true;
  if (!m.keyEnv) return true;
  return Boolean(ENV(m.keyEnv));
}

export function publicCatalog(): Array<{ id: string; label: string; provider: string; tag: string }> {
  return MODEL_CATALOG.map((m) => ({
    id: m.id,
    label: m.label,
    provider: m.provider,
    tag: modelAvailable(m) ? m.tag : `${m.tag} (key missing)`,
  }));
}

export function findModel(id: string | undefined): CatalogModel {
  const found = MODEL_CATALOG.find((m) => m.id === id);
  return found || MODEL_CATALOG.find((m) => m.id === 'gnx-smith') || MODEL_CATALOG[0];
}

/**
 * Model order for a builder call: the chosen model first (Claude Opus 5.6 when
 * none is named), then GNX Smith, then every other available free model. If one
 * is rate-limited or down the builder moves on instead of failing the whole build.
 */
export function fallbackChain(preferred?: string): string[] {
  const ids: string[] = [];
  const add = (id: string | undefined) => {
    if (!id || ids.includes(id)) return;
    const m = MODEL_CATALOG.find((x) => x.id === id);
    if (m && modelAvailable(m)) ids.push(id);
  };
  add(preferred || DEFAULT_BUILD_MODEL);
  add('gemini-4-hydrogen');
  add('gnx-smith');
  add('nvidia-qwen4-35b');
  add('ovh-llama-3.3-70b');
  add('ovh-mistral-small-3.2');
  add('ovh-deepseek-v4.1-flash');
  add('openrouter-glm-5.3');
  add('gemini-helium');
  add('groq-qwen3.8-27b');
  return ids;
}

export interface CatalogMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CatalogCallOptions {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onDelta?: (delta: string) => void;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}

function contentFromOpenAi(json: any): string {
  const msg = json?.choices?.[0]?.message;
  const content = msg?.content;
  if (typeof content === 'string' && content.trim()) return content;
  if (Array.isArray(content)) {
    const joined = content.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
    if (joined.trim()) return joined;
  }
  // Reasoning models (Qwen 4 on NVIDIA, DeepSeek on OVH) can leave content null
  // and put their text in reasoning_content or reasoning.
  for (const alt of [msg?.reasoning_content, msg?.reasoning]) {
    if (typeof alt === 'string' && alt.trim()) return alt;
  }
  return '';
}

async function callOpenAiCompat(model: CatalogModel, messages: CatalogMessage[], options: CatalogCallOptions): Promise<string> {
  const key = model.keyEnv ? ENV(model.keyEnv) : '';
  if (model.keyEnv && !key) throw new Error(`${model.provider} key is not set.`);
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 60_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(model.baseUrl!, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(model.headers || {}),
      },
      body: JSON.stringify({
        model: model.upstream,
        messages,
        temperature: options.temperature ?? 0.3,
        max_tokens: Math.max(options.maxTokens ?? 600, 600),
        stream: false,
      }),
      signal: controller.signal,
    });
    const raw = await res.text();
    if (!res.ok) {
      let msg = raw.slice(0, 200);
      try {
        const j = JSON.parse(raw);
        msg = j?.error?.message || j?.message || j?.error || msg;
      } catch {
        // keep raw
      }
      throw new Error(`${model.label} (${model.provider}) returned HTTP ${res.status}: ${String(msg).slice(0, 180)}`);
    }
    let text = '';
    try {
      text = contentFromOpenAi(JSON.parse(raw));
    } catch {
      text = raw;
    }
    if (!text.trim()) throw new Error(`${model.label} returned an empty answer.`);
    return text.trim();
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

async function callGemini(model: CatalogModel, messages: CatalogMessage[], options: CatalogCallOptions): Promise<string> {
  const key = model.keyEnv ? ENV(model.keyEnv) : '';
  if (!key) throw new Error('Gemini key is not set.');
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 60_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const res = await fetch(`${model.baseUrl}/models/${model.upstream}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents,
        generationConfig: {
          temperature: options.temperature ?? 0.3,
          maxOutputTokens: Math.max(options.maxTokens ?? 600, 1024),
          // Gemini 4 models think by default and can spend the whole budget on
          // thoughts, leaving an empty answer. Turn thinking off for builder calls.
          thinkingConfig: { thinkingBudget: 0, includeThoughts: false },
        },
      }),
      signal: controller.signal,
    });
    const raw = await res.text();
    if (!res.ok) {
      let msg = raw.slice(0, 200);
      try {
        const j = JSON.parse(raw);
        msg = j?.error?.message || msg;
      } catch {
        // keep raw
      }
      throw new Error(`Gemini returned HTTP ${res.status}: ${String(msg).slice(0, 180)}`);
    }
    const json = JSON.parse(raw);
    const text = (json?.candidates?.[0]?.content?.parts || []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('').trim();
    if (!text) throw new Error('Gemini returned an empty answer.');
    return text;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

function anthropicBaseUrl(model: CatalogModel): string {
  const override = ENV('ANTHROPIC_BASE_URL');
  return (override || model.baseUrl || DEFAULT_ANTHROPIC_BASE_URL).replace(/\/+$/, '');
}

function textFromAnthropic(json: any): string {
  const blocks = Array.isArray(json?.content) ? json.content : [];
  return blocks
    .filter((block: any) => block?.type === 'text' && typeof block?.text === 'string')
    .map((block: any) => block.text)
    .join('')
    .trim();
}

async function callAnthropic(model: CatalogModel, messages: CatalogMessage[], options: CatalogCallOptions): Promise<string> {
  const key = model.keyEnv ? ENV(model.keyEnv) : '';
  if (!key) throw new Error('Anthropic key is not set.');
  const controller = new AbortController();
  // Adaptive thinking is always on for Opus 5.6 and counts toward max_tokens,
  // so builder calls need more room than the small GNX Smith token caps.
  const timeoutMs = Math.max(options.timeoutMs ?? 60_000, 90_000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const chat = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));
    const requested = Math.max(options.maxTokens ?? 600, 600);
    const res = await fetch(`${anthropicBaseUrl(model)}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: model.upstream,
        max_tokens: Math.max(requested + 4096, 8192),
        ...(system ? { system } : {}),
        messages: chat,
        thinking: { type: 'adaptive' },
        output_config: { effort: 'low' },
      }),
      signal: controller.signal,
    });
    const raw = await res.text();
    if (!res.ok) {
      let msg = raw.slice(0, 200);
      try {
        const j = JSON.parse(raw);
        msg = j?.error?.message || j?.message || msg;
      } catch {
        // keep raw
      }
      throw new Error(`${model.label} (${model.provider}) returned HTTP ${res.status}: ${String(msg).slice(0, 180)}`);
    }
    let text = '';
    try {
      text = textFromAnthropic(JSON.parse(raw));
    } catch {
      text = '';
    }
    if (!text) throw new Error(`${model.label} returned an empty answer.`);
    return text;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Calls any non-GNX model from the catalog. Returns the same shape as callGnxSmith.
 */
export async function callCatalogModel(
  id: string,
  messages: CatalogMessage[],
  options: CatalogCallOptions = {}
): Promise<{ text: string; attempts: number; latencyMs: number }> {
  const model = findModel(id);
  const startedAt = Date.now();
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const text = model.kind === 'gemini'
        ? await callGemini(model, messages, options)
        : model.kind === 'anthropic'
          ? await callAnthropic(model, messages, options)
          : await callOpenAiCompat(model, messages, options);
      options.onDelta?.(text);
      return { text, attempts: attempt, latencyMs: Date.now() - startedAt };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError' && options.signal?.aborted) throw error;
      lastError = error;
      if (attempt < 2) await sleep(1200, options.signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('The model did not answer.');
}
