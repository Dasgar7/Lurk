import { checkGnxSmithHealth } from './gnxSmithClient';
import { getDiscoveredModels, refreshModelDiscovery, type DiscoveredModel } from './modelDiscovery';
import { findModel, getCatalog, modelAvailable, type CatalogModel } from './models';

export type ModelTask = 'plan' | 'code' | 'style' | 'chat' | 'repair' | 'research';

interface HealthState {
  failures: number;
  cooldownUntil: number;
  lastStatus?: number;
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

export function markModelSuccess(id: string): void {
  health.set(id, { failures: 0, cooldownUntil: 0 });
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

function scoreModel(model: CatalogModel & Partial<DiscoveredModel>, task: ModelTask): number {
  const text = `${model.id} ${model.upstream} ${model.label}`.toLowerCase();
  let score = 10;
  if (model.kind === 'gnx') score += task === 'chat' ? 8 : 4;
  if (/(coder|code|deepseek|qwen)/.test(text)) score += task === 'code' || task === 'repair' ? 36 : 8;
  if (/(flash|mini|small|lite|fast)/.test(text)) score += task === 'chat' || task === 'style' || task === 'research' ? 42 : 6;
  if (task === 'chat' || task === 'research') {
    // Conversation and research go to fast models, not to heavy coding models.
    if (/(coder|code|deepseek|qwen)/.test(text)) score -= 28;
    score += 6;
  }
  if (/(70b|72b|405b|pro|hydrogen|reason)/.test(text)) score += task === 'plan' || task === 'code' ? 22 : 4;
  if (model.contextLength) score += Math.min(18, model.contextLength / 12000);
  if (model.created) {
    const ageDays = Math.max(0, (Date.now() / 1000 - model.created) / 86400);
    score += Math.max(0, 16 - ageDays / 20);
  }
  if (task === 'style' && /css|flash|mini/.test(text)) score += 6;
  if (task === 'repair' && /(coder|code|instruct)/.test(text)) score += 10;
  score -= stateFor(model.id).failures * 4;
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
  // Our own GNX Smith is the first choice for building when it is alive.
  if (task !== 'chat' && task !== 'research') {
    const gnx = getCatalog().find((model) => model.id === 'gnx-smith');
    if (gnx && usable(gnx)) return ['gnx-smith', ...ids.filter((id) => id !== 'gnx-smith')];
  }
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
