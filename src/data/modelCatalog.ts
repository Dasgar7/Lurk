export const DEFAULT_MODEL_ID = 'auto';

export type ModelAccess = 'free' | 'paid';
export type ModelVia = 'gemini' | 'nvidia' | 'openrouter' | 'groq' | 'coarena' | 'gnx';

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
  label: 'Auto',
  providerId: 'auto',
  via: 'gemini',
  access: 'free',
  note: 'Lurk selects the best available free model for each task',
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

function isFreeCoarenaModel(model: DiscoveredModel): boolean {
  const normalized = (String(model?.model || '') + ' ' + String(model?.label || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return (
    normalized.includes('deepseekv41flash1017') ||
    normalized.includes('gpt6luna') ||
    normalized.includes('claudefable52')
  );
}

const NVIDIA_FREE_MODEL_IDS = new Set([
  'deepseek-ai/deepseek-v4.1-flash',
  'z-ai/glm-5.3-flash',
  'openai/gpt-oss-20b',
  'google/gemma-4-31b-it',
  'nvidia/nemotron-3-ultra-550b-a55b',
]);
const GROQ_FREE_MODEL_IDS = new Set([
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
]);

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
      // Purge stale paid and non-chat entries from older browser caches.
      models: Array.isArray(parsed.models)
        ? parsed.models.filter((model: DiscoveredModel) => {
            const modelId = String(model?.model || '').toLowerCase();
            if (model?.via === 'coarena') return isFreeCoarenaModel(model);
            if (model?.via === 'nvidia') return NVIDIA_FREE_MODEL_IDS.has(modelId);
            if (model?.via === 'groq') return GROQ_FREE_MODEL_IDS.has(modelId);
            if (model?.via === 'openrouter') {
              return !/lyria|audio|tts|speech|transcription|image|video|embedding|rerank|recraft|flux|sdxl/i.test(
                modelId + ' ' + String(model?.label || '')
              );
            }
            return false;
          })
        : [],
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
  counts: Partial<Record<ModelVia, number>>;
  errors: Partial<Record<ModelVia, string>>;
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
        counts: {},
        errors: {}
      };
    }
    const data = await res.json();
    const models: DiscoveredModel[] = Array.isArray(data.models) ? data.models : [];
    const fetchedAt = typeof data.fetchedAt === 'number' ? data.fetchedAt : Date.now();
    writeDiscovered({ fetchedAt, models });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('lurk-models-updated'));
    }
    return {
      counts: data.counts || {},
      errors: data.errors || {},
      models,
    };
  } catch (err: unknown) {
    return {
      counts: { nvidia: 0, openrouter: 0 },
      errors: {
        nvidia: err instanceof Error ? err.message : 'Network error discovering free models',
      },
    };
  }
}

// Curated free routes plus models discovered from connected provider free tiers.
export const MODEL_PROVIDERS: CatalogProvider[] = [
  {
    id: 'genex',
    label: 'GENEX',
    models: [{
      id: 'gnx-smith',
      label: 'GNX SMITH',
      providerId: 'genex',
      via: 'gnx',
      access: 'free',
      note: 'GNX local knowledge engine · experimental preview',
    }],
  },
  {
    id: 'google',
    label: 'Google Gemini',
    models: [
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        providerId: 'google',
        via: 'gemini',
        access: 'free',
        note: 'Uses your GEMINI_API_KEY configured on the Lurk server',
      },
    ],
  },
  {
    id: 'nvidia',
    label: 'NVIDIA',
    models: [
      {
        id: 'glm-5.3-flash',
        label: 'GLM 5.3 Flash',
        providerId: 'nvidia',
        via: 'nvidia',
        access: 'free',
        note: 'Free NVIDIA API endpoint',
      },
      {
        id: 'gpt-oss-20b',
        label: 'GPT-OSS 20B',
        providerId: 'nvidia',
        via: 'nvidia',
        access: 'free',
        note: 'Free NVIDIA API endpoint',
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
