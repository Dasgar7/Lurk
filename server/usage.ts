import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
import type { LurkUser } from './auth';

export interface UsageStore {
  get(key: string, day: string): number;
  add(key: string, day: string, amount: number): Promise<number>;
  getCombinedUsage(
    uid: string,
    ip: string,
    day: string,
    limit?: number
  ): { uidUsage: number; ipUsage: number; effectiveUsage: number; remaining: number };
  recordUsage(user: LurkUser, day: string, amount: number): Promise<number>;
  hasAvailableCredits(user: LurkUser, day: string, required?: number, limit?: number): boolean;
  flush(): Promise<void>;
}

export function getUtcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function getNextResetIso(d = new Date()): string {
  const next = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return next.toISOString();
}

/**
 * Concurrency-safe JSON usage store with atomic writes and write-queue serialization.
 */
export class ConcurrentJsonUsageStore implements UsageStore {
  private map = new Map<string, number>();
  private filePath: string;
  private writeQueue: Promise<void> = Promise.resolve();
  private pendingSaves = 0;
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(filePath?: string) {
    this.filePath = filePath || path.join(process.cwd(), 'data', 'usage.json');
    this.load();
  }

  private getKey(id: string, day: string): string {
    return `${id}:${day}`;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const data = JSON.parse(raw);
      if (typeof data !== 'object' || !data) return;

      const now = Date.now();
      const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

      for (const [key, val] of Object.entries(data)) {
        if (typeof val !== 'number') continue;
        const parts = key.split(':');
        const day = parts[parts.length - 1];
        const dayMs = Date.parse(`${day}T00:00:00Z`);
        if (!isNaN(dayMs) && now - dayMs > THREE_DAYS_MS) {
          continue;
        }
        this.map.set(key, val);
      }
    } catch (e) {
      console.warn('[UsageStore] Failed to load data/usage.json:', e);
    }
  }

  public get(key: string, day: string): number {
    return this.map.get(this.getKey(key, day)) || 0;
  }

  public async add(key: string, day: string, amount: number): Promise<number> {
    const k = this.getKey(key, day);
    const cur = this.map.get(k) || 0;
    const next = Math.max(0, cur + amount);
    this.map.set(k, next);
    this.scheduleSave();
    return next;
  }

  /**
   * Dual key check (UID + IP). Takes whichever has higher usage.
   * If cookie is newly minted, IP usage takes effect immediately.
   */
  public getCombinedUsage(
    uid: string,
    ip: string,
    day: string,
    limit = config.dailyCredits
  ): { uidUsage: number; ipUsage: number; effectiveUsage: number; remaining: number } {
    const uidUsage = this.get(`uid:${uid}`, day);
    const ipUsage = this.get(`ip:${ip}`, day);
    const effectiveUsage = Math.max(uidUsage, ipUsage);
    const remaining = Math.max(0, limit - effectiveUsage);
    return { uidUsage, ipUsage, effectiveUsage, remaining };
  }

  /**
   * Simultaneously increments both the user's UID and IP daily counters.
   * Also syncs new UIDs if they have lower count than the IP.
   */
  public async recordUsage(user: LurkUser, day: string, amount: number): Promise<number> {
    if (user.owner) {
      return 0; // Owner has unlimited credits
    }
    const uidKey = `uid:${user.id}`;
    const ipKey = `ip:${user.ip}`;

    const curUid = this.get(uidKey, day);
    const curIp = this.get(ipKey, day);

    // Prevent cookie-wipe reset: if new uid or lower than IP, inherit IP's baseline
    const base = Math.max(curUid, curIp);

    const nextUid = base + amount;
    const nextIp = base + amount;

    this.map.set(this.getKey(uidKey, day), nextUid);
    this.map.set(this.getKey(ipKey, day), nextIp);

    this.scheduleSave();
    return nextUid;
  }

  public hasAvailableCredits(user: LurkUser, day: string, required = config.minStartCredits, limit = config.dailyCredits): boolean {
    if (user.owner) return true;
    const { effectiveUsage } = this.getCombinedUsage(user.id, user.ip, day, limit);
    return limit - effectiveUsage >= required;
  }

  private scheduleSave(): void {
    this.pendingSaves++;
    if (this.saveTimeout) return;

    this.saveTimeout = setTimeout(() => {
      this.saveTimeout = null;
      this.writeQueue = this.writeQueue
        .then(() => this.persistAtomic())
        .catch((err) => {
          console.error('[UsageStore] Atomic write failed:', err);
        });
    }, 200);
  }

  private async persistAtomic(): Promise<void> {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const tmpPath = `${this.filePath}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    const obj: Record<string, number> = {};
    for (const [k, v] of this.map.entries()) {
      obj[k] = v;
    }

    const payload = JSON.stringify(obj, null, 2);
    await fs.promises.writeFile(tmpPath, payload, 'utf-8');
    await fs.promises.rename(tmpPath, this.filePath);
    this.pendingSaves = 0;
  }

  public async flush(): Promise<void> {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    await this.persistAtomic();
  }
}

export const usageStore: UsageStore = new ConcurrentJsonUsageStore();
