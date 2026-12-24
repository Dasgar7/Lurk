export const AUTO_HEAL_MAX_PER_CYCLE = 1;

export interface AutoHealDecisionInput {
  enabled: boolean;
  agentBusy: boolean;
  healing: boolean;
  cancelled: boolean;
  cycleArmed: boolean;
  repairsThisCycle: number;
  issueCount: number;
}

/** One automatic repair per build/iteration cycle. Never loops. */
export function canStartAutoHeal(input: AutoHealDecisionInput): boolean {
  if (!input.enabled) return false;
  if (input.agentBusy || input.healing || input.cancelled) return false;
  if (!input.cycleArmed) return false;
  if (input.repairsThisCycle >= AUTO_HEAL_MAX_PER_CYCLE) return false;
  if (input.issueCount <= 0) return false;
  return true;
}

export function armAutoHealCycle(): { cycleArmed: boolean; repairsThisCycle: number; cancelled: boolean } {
  return { cycleArmed: true, repairsThisCycle: 0, cancelled: false };
}

export function markAutoHealStarted(repairsThisCycle: number): number {
  return Math.max(repairsThisCycle, 0) + 1;
}

/** Auto-heal is only armed after a build or a code-changing iteration. */
export function shouldArmAutoHeal(kind: 'build' | 'iterate' | 'chat' | null | undefined): boolean {
  return kind === 'build' || kind === 'iterate';
}
