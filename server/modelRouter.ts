import { checkGnxSmithHealth } from './gnxSmithClient';
import { refreshSmithUrlFromHf } from './smithUrl';
import { getDiscoveredModels, refreshModelDiscovery, type DiscoveredModel } from './modelDiscovery';
import { findModel, getCatalog, modelAvailable, type CatalogModel } from './models';

export type ModelTask = 'plan' | 'code' | 'style' | 'chat' | 'repair' | 'research';

const BUILD_TASKS = new Set<ModelTask>(['plan', 'code', 'style', 'repair']);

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

/**
 * Health check for Smith. When the check fails, the client reads the current
 * tunnel address from url.json and checks again once. The result is cached so
 * the router can rank models without waiting on the network.
 */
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

/**
 * Called when a Smith call fails. Reads url.json, checks the new address, and
 * clears the cooldown when Smith answers again. The caller then retries Smith
 * once before moving to an external model.
 */
export async function recoverGnxSmith(): Promise<boolean> {
  await refreshSmithUrlFromHf('Smith call failed');
  const result = await checkGnxSmithHealth(5000);
  gnxOk = result.ok;
  gnxCheckedAt = Date.now();
  if (result.ok) markModelSuccess('gnx-smith');
  else markModelFailure('gnx-smith', result.status || 503);
  return result.ok;
}

/**
 * Scores a model for a task. GNX Smith is our own builder, so it gets the top
 * score for building tasks (plan, code, style, repair) on merit. Strong external
 * models still score well and stay behind Smith as fallbacks.
 */
export function scoreModel(model: CatalogModel & Partial<DiscoveredModel>, task: ModelTask): number {
  const text = `${model.id} ${model.upstream} ${model.label}`.toLowerCase();
  let score = 10;
  if (model.kind === 'gnx') score += BUILD_TASKS.has(task) ? 130 : task === 'chat' ? 8 : 4;
  if (model.kind !== 'gnx') {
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
  }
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
  if (!ids.length) {
    const fallback = getCatalog().filter((model) => modelAvailable(model) && !isModelCoolingDown(model.id));
    return fallback.map((model) => model.id);
  }
  // Building tasks always try GNX Smith first when it is available.
  if (BUILD_TASKS.has(task)) {
    const smith = ranked.find((model) => model.kind === 'gnx');
    if (smith) return [smith.id, ...ids.filter((id) => id !== smith.id)];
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

/** User-facing name for a model id, used in job output and logs. */
export function modelDisplayName(id: string): string {
  if (id === 'gnx-smith') return 'GNX Smith';
  const known = getCatalog().find((model) => model.id === id);
  return known?.label || known?.upstream || id;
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
