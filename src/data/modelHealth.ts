export const DEFAULT_MODEL_ID = 'auto';

export type ModelHealthState = 'ok' | 'unavailable' | 'limited' | 'unknown';

export interface ModelHealthEntry {
  state: ModelHealthState;
  checkedAt: number;
  ms?: number;
  message?: string;
}

export type ModelHealthMap = Record<string, ModelHealthEntry>;

const STORAGE_KEY = 'lurk_model_health';

const VALID_STATES: ReadonlySet<string> = new Set([
  'ok',
  'unavailable',
  'limited',
  'unknown',
]);

export function readModelHealth(): ModelHealthMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: ModelHealthMap = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (
        val &&
        typeof val === 'object' &&
        typeof (val as ModelHealthEntry).state === 'string' &&
        VALID_STATES.has((val as ModelHealthEntry).state) &&
        typeof (val as ModelHealthEntry).checkedAt === 'number'
      ) {
        const entry: ModelHealthEntry = {
          state: (val as ModelHealthEntry).state,
          checkedAt: (val as ModelHealthEntry).checkedAt,
        };
        if (typeof (val as ModelHealthEntry).ms === 'number') {
          entry.ms = (val as ModelHealthEntry).ms;
        }
        if (typeof (val as ModelHealthEntry).message === 'string') {
          entry.message = (val as ModelHealthEntry).message;
        }
        out[key] = entry;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeModelHealth(health: ModelHealthMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(health));
  } catch {}
}
