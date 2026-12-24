import { config } from './config';
import {
  MODEL_CATALOG,
  modelAvailable,
  setLiveCatalog,
  type CatalogModel,
  type ProviderKind,
} from './models';

export interface DiscoveredModel extends CatalogModel {
  contextLength?: number;
  created?: number;
  coding?: boolean;
  fast?: boolean;
  reasoning?: boolean;
}

const DISCOVERY_TTL_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

let lastRefresh = 0;
let refreshing: Promise<DiscoveredModel[]> | null = null;
let discovered: DiscoveredModel[] = [];

const PAID_PROVIDER_RE = /^(openai|anthropic|azure|amazon|bedrock|cohere)\b/i;
const NON_CHAT_MODEL_RE =
  /(embed(?:ding)?|bge[-_]|whisper|tts|audio|speech|transcri|solaria|imagen|\bveo\b|\bflux\b|nano[-_]?banana|lyria|music[-_]|moderation|guard|rerank|\bclip\b|diffusion|stable[-_]?diffusion|translat|riva[-_]|starcoder|robotics|computer[-_]?use|\bocr\b|nvr-tts)/i;
const TEXT_MODEL_RE = /(instruct|chat|coder|code|flash|mini|small|pro|llama|qwen|gemma|mistral|mixtral|deepseek|glm|kimi|gemini|nemotron|phi|yi-|command)/i;

function env(name: string): string {
  return (process.env[name] || '').trim();
}

async function fetchJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72);
}

export function isNonChatModel(id: string, extra = ''): boolean {
  return NON_CHAT_MODEL_RE.test(`${id} ${extra}`);
}

function looksTextCapable(id: string, extra = ''): boolean {
  const text = `${id} ${extra}`;
  if (isNonChatModel(id, extra)) return false;
  return TEXT_MODEL_RE.test(text) || /:free$/i.test(id);
}

export function classify(id: string): Pick<DiscoveredModel, 'coding' | 'fast' | 'reasoning'> {
  const text = id.toLowerCase();
  const reasoning = /(reason|think|r1|qwq|qwen3|deepseek-v4|deepseek-r|gemma-4|nemotron3-nano|olala|hydrogen)/i.test(text);
  return {
    coding: /(coder|code|devstral|codestral|deepseek|qwen)/i.test(text),
    fast: !reasoning && /(flash|mini|small|lite|fast|8b|7b|9b)/i.test(text),
    reasoning,
  };
}

function completionBudget(model: any): number | undefined {
  const value = Number(model?.max_completion_tokens ?? model?.max_output_tokens);
  return Number.isFinite(value) ? value : undefined;
}

function makeModel(partial: {
  provider: string;
  upstream: string;
  kind: ProviderKind;
  baseUrl?: string;
  keyEnv?: string;
  headers?: Record<string, string>;
  contextLength?: number;
  created?: number;
}): DiscoveredModel {
  const id = `${slug(partial.provider)}-${slug(partial.upstream)}`;
  return {
    id,
    label: partial.upstream,
    provider: partial.provider,
    tag: 'Free',
    kind: partial.kind,
    upstream: partial.upstream,
    baseUrl: partial.baseUrl,
    keyEnv: partial.keyEnv,
    headers: partial.headers,
    contextLength: partial.contextLength,
    created: partial.created,
    ...classify(partial.upstream),
  };
}

export function isFreeOpenRouterModel(model: any): boolean {
  const id = String(model?.id || '');
  const name = String(model?.name || '');
  if (!id || PAID_PROVIDER_RE.test(id) || isNonChatModel(id, name)) return false;
  if (id.endsWith(':free')) return looksTextCapable(id, name);
  const prompt = Number(model?.pricing?.prompt);
  const completion = Number(model?.pricing?.completion);
  if (!(prompt === 0 && completion === 0)) return false;
  const modality = String(model?.architecture?.modality || model?.architecture?.output_modalities?.join(',') || 'text');
  if (modality && !/text/i.test(modality)) return false;
  return looksTextCapable(id, name);
}

export function parseOpenRouterModels(payload: any): DiscoveredModel[] {
  const list = Array.isArray(payload?.data) ? payload.data : [];
  return list.filter(isFreeOpenRouterModel).map((model: any) =>
    makeModel({
      provider: 'OpenRouter',
      upstream: String(model.id),
      kind: 'openai-compat',
      baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
      keyEnv: 'OPENROUTER_API_KEY',
      headers: { 'HTTP-Referer': 'https://lurk-vibe.vercel.app', 'X-Title': 'Lurk' },
      contextLength: Number(model.context_length) || undefined,
      created: Number(model.created) || undefined,
    })
  );
}

export function parseGeminiModels(payload: any): DiscoveredModel[] {
  const list = Array.isArray(payload?.models) ? payload.models : [];
  return list
    .filter((model: any) => {
      const name = String(model?.name || '').replace(/^models\//, '');
      const methods: string[] = Array.isArray(model?.supportedGenerationMethods) ? model.supportedGenerationMethods : [];
      if (!name || isNonChatModel(name)) return false;
      if (methods.length && !methods.includes('generateContent')) return false;
      return /gemini/i.test(name);
    })
    .map((model: any) =>
      makeModel({
        provider: 'Google AI Studio',
        upstream: String(model.name || '').replace(/^models\//, ''),
        kind: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        keyEnv: 'GEMINI_API_KEY',
        contextLength: Number(model.inputTokenLimit) || undefined,
      })
    );
}

export function parseOpenAiCompatModels(
  payload: any,
  options: { provider: string; baseUrl: string; keyEnv?: string; headers?: Record<string, string> }
): DiscoveredModel[] {
  const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
  return list
    .filter((model: any) => {
      const id = String(model?.id || model?.name || '');
      if (!id || PAID_PROVIDER_RE.test(id) || isNonChatModel(id, String(model?.name || ''))) return false;
      if (/openai/i.test(String(model?.owned_by || '')) || /^gpt-oss/i.test(id)) return false;
      if (completionBudget(model) === 0) return false;
      return looksTextCapable(id, String(model?.name || ''));
    })
    .map((model: any) =>
      makeModel({
        provider: options.provider,
        upstream: String(model.id || model.name),
        kind: 'openai-compat',
        baseUrl: options.baseUrl,
        keyEnv: options.keyEnv,
        headers: options.headers,
        contextLength: Number(model.context_length || model.max_context_length) || undefined,
        created: Number(model.created) || undefined,
      })
    );
}

function builtinFallback(): DiscoveredModel[] {
  return MODEL_CATALOG.filter(modelAvailable).map((model) => ({ ...model, ...classify(model.upstream) }));
}

async function discoverAll(): Promise<DiscoveredModel[]> {
  const found: DiscoveredModel[] = [];
  const tasks: Array<Promise<void>> = [];

  if (env('OPENROUTER_API_KEY')) {
    tasks.push(
      fetchJson('https://openrouter.ai/api/v1/models', { Authorization: `Bearer ${env('OPENROUTER_API_KEY')}` })
        .then((payload) => {
          found.push(...parseOpenRouterModels(payload));
        })
        .catch(() => {})
    );
  }
  if (env('GEMINI_API_KEY')) {
    tasks.push(
      fetchJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(env('GEMINI_API_KEY'))}`)
        .then((payload) => {
          found.push(...parseGeminiModels(payload));
        })
        .catch(() => {})
    );
  }
  if (env('GROQ_API_KEY')) {
    tasks.push(
      fetchJson('https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${env('GROQ_API_KEY')}` })
        .then((payload) => {
          found.push(
            ...parseOpenAiCompatModels(payload, {
              provider: 'Groq',
              baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
              keyEnv: 'GROQ_API_KEY',
            })
          );
        })
        .catch(() => {})
    );
  }
  if (env('NVIDIA_API_KEY')) {
    tasks.push(
      fetchJson('https://integrate.api.nvidia.com/v1/models', { Authorization: `Bearer ${env('NVIDIA_API_KEY')}` })
        .then((payload) => {
          found.push(
            ...parseOpenAiCompatModels(payload, {
              provider: 'NVIDIA NIM',
              baseUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
              keyEnv: 'NVIDIA_API_KEY',
            })
          );
        })
        .catch(() => {})
    );
  }
  tasks.push(
    fetchJson('https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/models')
      .then((payload) => {
        found.push(
          ...parseOpenAiCompatModels(payload, {
            provider: 'OVH AI Endpoints',
            baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
          })
        );
      })
      .catch(() => {})
  );

  await Promise.all(tasks);
  const merged = new Map<string, DiscoveredModel>();
  for (const model of [...builtinFallback(), ...found]) {
    if (!modelAvailable(model) && model.kind !== 'gnx') continue;
    merged.set(`${model.kind}:${model.upstream}`, model);
  }
  // Always keep GNX Smith in the pool when the rest of discovery fails.
  const gnx = MODEL_CATALOG.find((model) => model.kind === 'gnx');
  if (gnx) merged.set('gnx:smith', { ...gnx, ...classify(gnx.upstream) });
  return [...merged.values()];
}

export function getDiscoveredModels(): DiscoveredModel[] {
  return discovered.length ? discovered : builtinFallback();
}

export async function refreshModelDiscovery(force = false): Promise<DiscoveredModel[]> {
  if (!force && discovered.length && Date.now() - lastRefresh < DISCOVERY_TTL_MS) return discovered;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const next = await discoverAll();
      discovered = next.length ? next : builtinFallback();
      lastRefresh = Date.now();
      setLiveCatalog(discovered);
      return discovered;
    } catch {
      discovered = discovered.length ? discovered : builtinFallback();
      setLiveCatalog(discovered);
      return discovered;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export function startModelDiscovery(): void {
  setLiveCatalog(builtinFallback());
  void refreshModelDiscovery(true);
  setInterval(() => {
    void refreshModelDiscovery(true);
  }, DISCOVERY_TTL_MS).unref?.();
}

export function resetDiscoveryForTests(models?: DiscoveredModel[]): void {
  discovered = models ? [...models] : [];
  lastRefresh = models ? Date.now() : 0;
  refreshing = null;
  setLiveCatalog(discovered.length ? discovered : builtinFallback());
}

export function discoveryAgeMs(): number {
  return lastRefresh ? Date.now() - lastRefresh : Number.POSITIVE_INFINITY;
}

void config;
