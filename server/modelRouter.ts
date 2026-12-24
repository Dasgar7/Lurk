import { checkGnxSmithHealth } from './gnxSmithClient';
import { getDiscoveredModels, refreshModelDiscovery, type DiscoveredModel } from './modelDiscovery';
import { findModel, getCatalog, modelAvailable, type CatalogModel } from './models';

export type ModelTask = 'plan' | 'code' | 'style' | 'chat' | 'repair';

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

function isReasoningHeavy(model: CatalogModel & Partial<DiscoveredModel>): boolean {
  if (model.reasoning) return true;
  const text = `${model.id} ${model.upstream} ${model.label}`.toLowerCase();
  return /(qwen3|deepseek-v4|deepseek-r|gemma-4|nemotron3-nano|olala|qwq|reason|thinking|\br1\b)/.test(text);
}

function scoreModel(model: CatalogModel & Partial<DiscoveredModel>, task: ModelTask): number {
  const text = `${model.id} ${model.upstream} ${model.label}`.toLowerCase();
  if (model.kind === 'gnx') return -1000;
  let score = 10;
  const reasoning = isReasoningHeavy(model);
  if (/(instruct|chat)/.test(text) && !reasoning) score += 28;
  if (/(mistral|llama|gemma|glm)/.test(text) && !reasoning) score += 16;
  if (/(coder|code)/.test(text) && !reasoning) score += task === 'code' || task === 'repair' ? 18 : 6;
  if (!reasoning && /(flash|mini|small|lite|fast)/.test(text)) score += task === 'chat' || task === 'style' ? 22 : 12;
  if (reasoning) score -= task === 'code' || task === 'repair' || task === 'plan' ? 36 : 18;
  if (model.contextLength) score += Math.min(12, model.contextLength / 18000);
  if (model.created) {
    const ageDays = Math.max(0, (Date.now() / 1000 - model.created) / 86400);
    score += Math.max(0, 10 - ageDays / 30);
  }
  if (task === 'style' && /css|flash|mini|instruct/.test(text) && !reasoning) score += 6;
  if (task === 'repair' && /(coder|code|instruct)/.test(text) && !reasoning) score += 10;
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
  const ordered = [...ids.filter((id) => id !== 'gnx-smith'), ...ids.filter((id) => id === 'gnx-smith')];
  if (!ordered.length) {
    const fallback = getCatalog().filter((model) => modelAvailable(model) && !isModelCoolingDown(model.id));
    const fallbackIds = fallback.map((model) => model.id);
    return [...fallbackIds.filter((id) => id !== 'gnx-smith'), ...fallbackIds.filter((id) => id === 'gnx-smith')];
  }
  return ordered;
}

export function fallbackChain(preferred?: string, task: ModelTask = 'code'): string[] {
  const routed = routeModels(task);
  if (preferred && preferred !== 'auto' && routed.includes(preferred)) {
    return [preferred, ...routed.filter((id) => id !== preferred)];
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
