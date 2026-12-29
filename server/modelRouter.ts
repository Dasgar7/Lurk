import { checkGnxSmithHealth } from './gnxSmithClient';
import { getDiscoveredModels, refreshModelDiscovery, type DiscoveredModel } from './modelDiscovery';
import { findModel, getCatalog, modelAvailable, type CatalogModel } from './models';

export type ModelTask = 'plan' | 'code' | 'style' | 'chat' | 'repair' | 'research';

interface HealthState {
  failures: number;
  cooldownUntil: number;
  lastStatus?: number;
  /** How long the last successful answer from this model took, in ms. */
  lastMs?: number;
}

const health = new Map<string, HealthState>();
let gnxOk = true;
let gnxCheckedAt = 0;

function stateFor(id: string): HealthState {
  const current = health.get(id);
  if (current) return current;
  const next = { failures: 0, cooldownUntil: 0 };
  health.set(id, next);
  return next;
}

export function markModelSuccess(id: string, ms?: number): void {
  health.set(id, { failures: 0, cooldownUntil: 0, lastMs: ms && ms > 0 ? ms : undefined });
}

export function markModelFailure(id: string, status?: number): void {
  const current = stateFor(id);
  current.failures += 1;
  current.lastStatus = status;
  const rateLimited = status === 429;
  const serverDown = Boolean(status && status >= 500);
  const cooldownMs = rateLimited ? 60_000 : serverDown ? 20_000 : 12_000;
  current.cooldownUntil = Date.now() + cooldownMs;
}

export function isModelCoolingDown(id: string): boolean {
  return stateFor(id).cooldownUntil > Date.now();
}

export async function refreshGnxHealth(): Promise<boolean> {
  const result = await checkGnxSmithHealth(2500);
  gnxOk = result.ok;
  gnxCheckedAt = Date.now();
  if (!result.ok) markModelFailure('gnx-smith', result.status || 503);
  else markModelSuccess('gnx-smith');
  return gnxOk;
}

function gnxReachable(): boolean {
  if (Date.now() - gnxCheckedAt > 45_000) void refreshGnxHealth();
  if (!gnxOk && Date.now() - gnxCheckedAt < 30_000) return false;
  return true;
}

export function scoreModel(model: CatalogModel & Partial<DiscoveredModel>, task: ModelTask): number {
  const text = `${model.id} ${model.upstream} ${model.label}`.toLowerCase();
  let score = 10;
  // Strongest free models first, then fast fallbacks. Known-strong models get a
  // clear boost for building tasks so the best result arrives on the first try.
  const building = task === 'plan' || task === 'code' || task === 'style' || task === 'repair';
  if (model.kind === 'gnx') score += task === 'chat' ? 8 : 4;
  if (building) {
    if (/gemma-4-31b/.test(text)) score += 46;
    if (/flint/.test(text)) score += 34;
    if (/qwen4-35b|qwen3-8-27b/.test(text)) score += 30;
    if (/nemotron-3\.5-super-vl/.test(text)) score += 24;
    if (/nemotron-3-ultra/.test(text)) score += 20;
    if (/openrouter-free/.test(text)) score += 14;
    // OVH free endpoints often answer empty or rate limited, so they go later.
    if (/ovh-ai-endpoints/.test(text)) score -= 30;
    // Gemini free tier is often busy or slow, so it sits behind the fast models.
    if (/google-ai-studio-gemini/.test(text)) score -= 45;
  }
  if (/(coder|code|deepseek|qwen)/.test(text)) score += task === 'code' || task === 'repair' ? 36 : 8;
  if (/(flash|mini|small|lite|fast)/.test(text)) score += task === 'chat' || task === 'style' || task === 'research' ? 42 : 6;
  if (task === 'chat' || task === 'research') {
    // Conversation and research go to fast models, not to heavy coding models.
    if (/(coder|code|deepseek|qwen)/.test(text)) score -= 28;
    score += 6;
  }
  if (/(70b|72b|405b|pro|reason)/.test(text)) score += task === 'plan' || task === 'code' ? 22 : 4;
  if (model.contextLength) score += Math.min(18, model.contextLength / 12000);
  if (model.created) {
    const ageDays = Math.max(0, (Date.now() / 1000 - model.created) / 86400);
    score += Math.max(0, 16 - ageDays / 20);
  }
  if (task === 'style' && /css|flash|mini/.test(text)) score += 6;
  if (task === 'repair' && /(coder|code|instruct)/.test(text)) score += 10;
  score -= stateFor(model.id).failures * 4;
  // Speed matters for building: a slow model burns the user's time and times out.
  const lastMs = stateFor(model.id).lastMs;
  if (lastMs) {
    if (lastMs <= 9_000) score += 26;
    else if (lastMs <= 16_000) score += 12;
    else if (lastMs > 30_000) score -= 34;
  }
  return score;
}

function usable(model: CatalogModel): boolean {
  if (!modelAvailable(model)) return false;
  if (isModelCoolingDown(model.id)) return false;
  if (model.kind === 'gnx' && !gnxReachable()) return false;
  return true;
}

export function routeModels(task: ModelTask): string[] {
  void refreshModelDiscovery();
  const pool = (getDiscoveredModels().length ? getDiscoveredModels() : getCatalog()).filter(usable);
  const ranked = [...pool].sort((a, b) => scoreModel(b, task) - scoreModel(a, task));
  const ids = ranked.map((model) => model.id);
  // Every task, building included, starts from the highest-ranked model and
  // falls back down the list. Ranking already puts the strongest fast models
  // on top and drops any model that failed or turned out slow.
  if (!ids.length) {
    const fallback = getCatalog().filter((model) => modelAvailable(model) && !isModelCoolingDown(model.id));
    return fallback.map((model) => model.id);
  }
  return ids;
}

export function fallbackChain(preferred?: string, task: ModelTask = 'code'): string[] {
  const routed = routeModels(task);
  if (preferred && preferred !== 'auto') {
    const known = getCatalog().find((model) => model.id === preferred);
    if (known && modelAvailable(known) && !isModelCoolingDown(preferred)) {
      return [preferred, ...routed.filter((id) => id !== preferred)];
    }
  }
  return routed;
}

export function resetRouterForTests(): void {
  health.clear();
  gnxOk = true;
  gnxCheckedAt = Date.now();
}

export function routerHealthSnapshot(): Record<string, HealthState> {
  return Object.fromEntries(health.entries());
}

export function describeRoute(task: ModelTask): { task: ModelTask; count: number } {
  return { task, count: routeModels(task).length };
}

void findModel;
