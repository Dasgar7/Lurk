import { config } from './config';

/**
 * Multi-model registry for Lurk.
 * GNX Smith is our own model; the rest are free tiers on other providers.
 * Keys come from env (set on Vercel / .env). A provider only shows up when its key is set,
 * except Pollinations which works without a key.
 */

export type ProviderKind = 'gnx' | 'openai-compat' | 'gemini';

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

let liveCatalog: CatalogModel[] | null = null;

export function setLiveCatalog(models: CatalogModel[]): void {
  liveCatalog = models.length ? models : null;
}

export function getCatalog(): CatalogModel[] {
  return liveCatalog && liveCatalog.length ? liveCatalog : MODEL_CATALOG;
}

export const MODEL_CATALOG: CatalogModel[] = [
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
  return getCatalog().filter(modelAvailable).map((m) => ({
    id: m.id,
    label: 'Free model',
    provider: 'Lurk',
    tag: 'Free',
  }));
}

export function findModel(id: string | undefined): CatalogModel {
  const catalog = getCatalog();
  const found = catalog.find((m) => m.id === id) || MODEL_CATALOG.find((m) => m.id === id);
  return found || catalog[0] || MODEL_CATALOG[0];
}

/**
 * Automatic free-model order. Manual model selection is ignored; the router
 * picks the best available free model for the task.
 */
export function fallbackChain(_preferred?: string): string[] {
  const ids: string[] = [];
  const add = (id: string | undefined) => {
    if (!id || ids.includes(id)) return;
    const m = getCatalog().find((x) => x.id === id) || MODEL_CATALOG.find((x) => x.id === id);
    if (m && modelAvailable(m)) ids.push(id);
  };
  add('ovh-mistral-small-3.2');
  add('ovh-llama-3.3-70b');
  add('gemini-helium');
  add('openrouter-glm-5.3');
  add('gemini-4-hydrogen');
  add('nvidia-qwen4-35b');
  add('groq-qwen3.8-27b');
  add('ovh-deepseek-v4.1-flash');
  for (const model of getCatalog()) {
    if (model.kind !== 'gnx') add(model.id);
  }
  add('gnx-smith');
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

export class TruncatedGenerationError extends Error {
  constructor(message = 'The model stopped before finishing the answer.') {
    super(message);
    this.name = 'TruncatedGenerationError';
  }
}

export function isTruncatedFinishReason(reason: unknown): boolean {
  const value = String(reason || '').trim().toLowerCase();
  return value === 'length' || value === 'max_tokens';
}

/** Visible assistant text only. Reasoning / chain-of-thought is never treated as code. */
export function contentFromOpenAi(json: any): string {
  const msg = json?.choices?.[0]?.message;
  const content = msg?.content;
  if (typeof content === 'string' && content.trim()) return content;
  if (Array.isArray(content)) {
    const joined = content.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
    if (joined.trim()) return joined;
  }
  return '';
}

function thinkingDisableParams(model: CatalogModel): Record<string, unknown> {
  const provider = model.provider.toLowerCase();
  const upstream = model.upstream.toLowerCase();
  // OVH rejects unknown extra arguments with HTTP 400, including Qwen thinking flags.
  if (provider.includes('ovh')) return {};
  if (provider.includes('groq') && /qwen/.test(upstream)) return { reasoning_effort: 'none' };
  return {};
}

async function postOpenAiCompat(
  model: CatalogModel,
  messages: CatalogMessage[],
  options: CatalogCallOptions,
  extras: Record<string, unknown>,
  signal: AbortSignal
): Promise<{ status: number; raw: string }> {
  const key = model.keyEnv ? ENV(model.keyEnv) : '';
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
      ...extras,
    }),
    signal,
  });
  return { status: res.status, raw: await res.text() };
}

function openAiErrorMessage(status: number, raw: string): Error {
  let msg = raw.slice(0, 200);
  try {
    const j = JSON.parse(raw);
    msg = j?.error?.message || j?.message || j?.error || msg;
  } catch {
    // keep raw
  }
  return new Error(`The model returned HTTP ${status}: ${String(msg).slice(0, 180)}`);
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
    const extras = thinkingDisableParams(model);
    let { status, raw } = await postOpenAiCompat(model, messages, options, extras, controller.signal);
    if (status === 400 && Object.keys(extras).length) {
      ({ status, raw } = await postOpenAiCompat(model, messages, options, {}, controller.signal));
    }
    if (status < 200 || status >= 300) throw openAiErrorMessage(status, raw);
    let json: any = null;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new Error('The model returned a response that was not valid JSON.');
    }
    if (isTruncatedFinishReason(json?.choices?.[0]?.finish_reason || json?.choices?.[0]?.finishReason)) {
      throw new TruncatedGenerationError();
    }
    const text = contentFromOpenAi(json);
    if (!text.trim()) throw new Error('The model returned an empty answer.');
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
      throw new Error(`The model returned HTTP ${res.status}: ${String(msg).slice(0, 180)}`);
    }
    const json = JSON.parse(raw);
    const candidate = json?.candidates?.[0];
    if (isTruncatedFinishReason(candidate?.finishReason) || String(candidate?.finishReason || '').toUpperCase() === 'MAX_TOKENS') {
      throw new TruncatedGenerationError();
    }
    const text = (candidate?.content?.parts || [])
      .filter((p: any) => !p?.thought)
      .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();
    if (!text) throw new Error('The model returned an empty answer.');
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
  let maxTokens = options.maxTokens;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const callOptions = { ...options, maxTokens };
      const text = model.kind === 'gemini'
        ? await callGemini(model, messages, callOptions)
        : await callOpenAiCompat(model, messages, callOptions);
      options.onDelta?.(text);
      return { text, attempts: attempt, latencyMs: Date.now() - startedAt };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError' && options.signal?.aborted) throw error;
      lastError = error;
      if (error instanceof TruncatedGenerationError) {
        maxTokens = Math.min(Math.max((maxTokens ?? 600) * 2, 1200), 16_000);
      }
      if (attempt < 2) await sleep(1200, options.signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('The model did not answer.');
}
