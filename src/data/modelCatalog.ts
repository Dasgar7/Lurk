export const DEFAULT_MODEL_ID = 'auto';

export type ModelAccess = 'free' | 'paid';
export type ModelVia = 'gemini' | 'nvidia' | 'openrouter' | 'groq';

export interface CatalogModel {
  id: string;
  label: string;
  providerId: string;
  via: ModelVia;
  access: ModelAccess;
  note: string;
}

export const AUTO_MODEL: CatalogModel = {
  id: 'auto',
  label: 'Auto (Gemini 2.5 Flash)',
  providerId: 'auto',
  via: 'gemini',
  access: 'free',
  note: 'Fastest reliable model with Google Gemini API',
};

export const AUTO_PROVIDER: CatalogProvider = {
  id: 'auto',
  label: 'Auto',
  models: [AUTO_MODEL],
};

export interface CatalogProvider {
  id: string;
  label: string;
  models: CatalogModel[];
}

export interface DiscoveredModel {
  id: string;
  via: ModelVia;
  model: string;
  label: string;
  providerId: string;
  providerLabel: string;
  note: string;
  contextLength?: number;
}

export interface DiscoveredCache {
  fetchedAt: number;
  models: DiscoveredModel[];
}

export const DISCOVERED_STORAGE_KEY = 'lurk_discovered_models';

export function readDiscovered(): DiscoveredCache {
  try {
    const raw = localStorage.getItem(DISCOVERED_STORAGE_KEY);
    if (!raw) return { fetchedAt: 0, models: [] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { fetchedAt: 0, models: [] };
    }
    return {
      fetchedAt: typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : 0,
      models: Array.isArray(parsed.models) ? parsed.models : [],
    };
  } catch {
    return { fetchedAt: 0, models: [] };
  }
}

export function writeDiscovered(data: DiscoveredCache): void {
  try {
    localStorage.setItem(DISCOVERED_STORAGE_KEY, JSON.stringify(data));
  } catch {}
}

export interface DiscoverResult {
  counts: { nvidia: number; openrouter: number };
  errors: { nvidia?: string; openrouter?: string };
  models?: DiscoveredModel[];
}

export async function refreshDiscoveredModels(
  force = false
): Promise<DiscoverResult> {
  try {
    const url = force ? '/api/models/discover?force=1' : '/api/models/discover';
    const res = await fetch(url);
    if (!res.ok) {
      return {
        counts: { nvidia: 0, openrouter: 0 },
        errors: { nvidia: `HTTP ${res.status}` },
      };
    }
    const data = await res.json();
    const models: DiscoveredModel[] = Array.isArray(data.models) ? data.models : [];
    const fetchedAt = typeof data.fetchedAt === 'number' ? data.fetchedAt : Date.now();
    writeDiscovered({ fetchedAt, models });
    return {
      counts: data.counts || { nvidia: 0, openrouter: 0 },
      errors: data.errors || {},
      models,
    };
  } catch (err: unknown) {
    return {
      counts: { nvidia: 0, openrouter: 0 },
      errors: {
        nvidia: err instanceof Error ? err.message : 'Network error discovering models',
      },
    };
  }
}

// Lurk runs on FREE models only. Do not add paid models.
export const MODEL_PROVIDERS: CatalogProvider[] = [
  {
    id: 'google',
    label: 'Google (Gemini)',
    models: [
      {
        id: 'terra-5.6',
        label: '5.6 Terra',
        providerId: 'google',
        via: 'gemini',
        access: 'free',
        note: 'Terra 5.6 High Performance Reasoning Model',
      },
      {
        id: 'gemini-2.5-flash',
        label: 'Gemini 2.5 Flash',
        providerId: 'google',
        via: 'gemini',
        access: 'free',
        note: 'Gemini API · Default · High Speed, Quality & Quota',
      },
      {
        id: 'gemini-3.1-flash-lite',
        label: 'Gemini 3.1 Flash Lite',
        providerId: 'google',
        via: 'gemini',
        access: 'free',
        note: 'Gemini API · Lightweight & Fast',
      },
      {
        id: 'gemini-3.8-flash',
        label: 'Gemini 3.8 Flash',
        providerId: 'google',
        via: 'gemini',
        access: 'free',
        note: 'Gemini API · Latest Flash Preview',
      },
      {
        id: 'gemini-3.1-pro-preview',
        label: 'Gemini 3.1 Pro',
        providerId: 'google',
        via: 'gemini',
        access: 'free',
        note: 'Gemini API · Advanced Reasoning & Complex Apps',
      },
    ],
  },
  {
    id: 'moonshot',
    label: 'Moonshot',
    models: [
      {
        id: 'kimi-k2-instruct',
        label: 'Kimi K2 Instruct',
        providerId: 'moonshot',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'kimi-k2-thinking',
        label: 'Kimi K2 Thinking',
        providerId: 'moonshot',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'kimi-k2.5',
        label: 'Kimi K2.5',
        providerId: 'moonshot',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'kimi-k2.6',
        label: 'Kimi K2.6',
        providerId: 'moonshot',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'kimi-k3',
        label: 'Kimi K3',
        providerId: 'moonshot',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA · Default',
      },
    ],
  },
  {
    id: 'qwen',
    label: 'Qwen (Alibaba)',
    models: [
      {
        id: 'qwen3.5-122b',
        label: 'Qwen3.5 122B',
        providerId: 'qwen',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'qwen3-next-80b',
        label: 'Qwen3 Next 80B',
        providerId: 'qwen',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'qwen3-next-80b-thinking',
        label: 'Qwen3 Next 80B Thinking',
        providerId: 'qwen',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'qwen2.5-coder-32b',
        label: 'Qwen2.5 Coder 32B',
        providerId: 'qwen',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
    ],
  },
  {
    id: 'zai',
    label: 'Z.ai (GLM)',
    models: [
      {
        id: 'glm-5.3',
        label: 'GLM 5.3',
        providerId: 'zai',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'glm-5.3-flash',
        label: 'GLM 5.3 Flash',
        providerId: 'zai',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'glm-5.1',
        label: 'GLM 5.1',
        providerId: 'zai',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'glm-4.7',
        label: 'GLM 4.7',
        providerId: 'zai',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
    ],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    models: [
      {
        id: 'deepseek-v4-pro',
        label: 'DeepSeek V4 Pro',
        providerId: 'deepseek',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'deepseek-v4.1-flash',
        label: 'DeepSeek V4.1 Flash',
        providerId: 'deepseek',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'deepseek-v4-flash',
        label: 'DeepSeek V4 Flash',
        providerId: 'deepseek',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    models: [
      {
        id: 'gpt-oss-120b',
        label: 'gpt-oss-120b',
        providerId: 'openai',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'gpt-oss-20b',
        label: 'gpt-oss-20b',
        providerId: 'openai',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
    ],
  },
  {
    id: 'meta',
    label: 'Meta',
    models: [
      {
        id: 'llama-3.3-70b',
        label: 'Llama 3.3 70B',
        providerId: 'meta',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'llama-3.1-70b',
        label: 'Llama 3.1 70B',
        providerId: 'meta',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
      {
        id: 'muse-glimmer-30b',
        label: 'Muse Glimmer 30B',
        providerId: 'meta',
        via: 'nvidia',
        access: 'free',
        note: 'Free · NVIDIA',
      },
    ],
  },
  {
    id: 'groq',
    label: 'Groq (Free)',
    models: [
      {
        id: 'groq-llama-3.3-70b',
        label: 'Llama 3.3 70B',
        providerId: 'groq',
        via: 'groq',
        access: 'free',
        note: 'Free · Groq Ultra Fast',
      },
      {
        id: 'groq-gpt-oss-120b',
        label: 'GPT-OSS 120B',
        providerId: 'groq',
        via: 'groq',
        access: 'free',
        note: 'Free · Groq High Capacity',
      },
      {
        id: 'groq-qwen-32b',
        label: 'Qwen 2.5 32B',
        providerId: 'groq',
        via: 'groq',
        access: 'free',
        note: 'Free · Groq Fast Reasoning',
      },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (Free)',
    models: [
      {
        id: 'openrouter-nemotron',
        label: 'Nemotron 3.5 Lightning',
        providerId: 'openrouter',
        via: 'openrouter',
        access: 'free',
        note: 'Free · OpenRouter Free Tier',
      },
      {
        id: 'openrouter-flint',
        label: 'Flint v1.0',
        providerId: 'openrouter',
        via: 'openrouter',
        access: 'free',
        note: 'Free · OpenRouter Free Tier',
      },
      {
        id: 'openrouter-deepseek',
        label: 'DeepSeek Chat (Free)',
        providerId: 'openrouter',
        via: 'openrouter',
        access: 'free',
        note: 'Free · OpenRouter Free Tier',
      },
    ],
  },
];

export function getAllProviders(): CatalogProvider[] {
  const curatedMap = new Map<string, CatalogProvider>();
  const curatedOrder: string[] = [];

  for (const cp of MODEL_PROVIDERS) {
    curatedMap.set(cp.id, {
      id: cp.id,
      label: cp.label,
      models: [...cp.models],
    });
    curatedOrder.push(cp.id);
  }

  const { models: discovered } = readDiscovered();
  const unknownProvidersMap = new Map<string, CatalogProvider>();

  for (const dm of discovered) {
    const catalogModel: CatalogModel = {
      id: dm.id,
      label: dm.label,
      providerId: dm.providerId,
      via: dm.via,
      access: 'free',
      note: dm.note,
    };

    if (curatedMap.has(dm.providerId)) {
      const p = curatedMap.get(dm.providerId)!;
      if (!p.models.some((m) => m.id === dm.id)) {
        p.models.push(catalogModel);
      }
    } else {
      let p = unknownProvidersMap.get(dm.providerId);
      if (!p) {
        p = {
          id: dm.providerId,
          label: dm.providerLabel || dm.providerId,
          models: [],
        };
        unknownProvidersMap.set(dm.providerId, p);
      }
      if (!p.models.some((m) => m.id === dm.id)) {
        p.models.push(catalogModel);
      }
    }
  }

  const curatedList = curatedOrder.map((id) => curatedMap.get(id)!);
  const unknownList = Array.from(unknownProvidersMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label)
  );

  return [AUTO_PROVIDER, ...curatedList, ...unknownList];
}

export function findModel(id: string): CatalogModel | undefined {
  if (id === 'auto') return AUTO_MODEL;
  const providers = getAllProviders();
  for (const provider of providers) {
    const found = provider.models.find((m) => m.id === id);
    if (found) return found;
  }
  return undefined;
}

export function isValidModelId(id: unknown): id is string {
  return typeof id === 'string' && (id === 'auto' || Boolean(findModel(id)));
}
