import { config } from './config';
import { safeLog } from './config';

/**
 * GNX Smith runs behind a tunnel whose address changes. The owner publishes the
 * current address to serve/url.json in the private Hugging Face model repo
 * genex-zen/gnx-smith-3b, and the backend holds HF_TOKEN to read it.
 */
const DEFAULT_URL_JSON = 'https://huggingface.co/genex-zen/gnx-smith-3b/resolve/main/serve/url.json';
const REFRESH_GAP_MS = 12_000;

let lastAttempt = 0;
let pending: Promise<{ url: string | null; changed: boolean }> | null = null;

function urlJsonAddress(): string {
  const raw = (process.env.GNX_SMITH_URL_JSON || process.env.HF_SMITH_URL_JSON || process.env.SMITH_URL_JSON || '').trim();
  if (!raw) return DEFAULT_URL_JSON;
  if (/^https?:\/\//i.test(raw)) return raw;
  const repo = raw.replace(/^\/+|\/+$/g, '');
  const file = (process.env.GNX_SMITH_URL_JSON_FILE || 'serve/url.json').replace(/^\/+/, '');
  return `https://huggingface.co/${repo}/resolve/main/${file}`;
}

function cleanSmithUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\/+$/, '');
  if (!text) return null;
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== 'https:') return null;
    if (/^(localhost|127\.|0\.0\.0\.0|\[::)/i.test(parsed.hostname)) return null;
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Reads the current Smith address from url.json. Returns the new address when it
 * differs from config.gnxSmithUrl. Does nothing when HF_TOKEN is not set.
 */
export async function refreshSmithUrlFromHf(reason = 'refresh'): Promise<{ url: string | null; changed: boolean }> {
  const token = (process.env.HF_TOKEN || '').trim();
  if (!token) return { url: null, changed: false };
  if (pending) return pending;
  if (Date.now() - lastAttempt < REFRESH_GAP_MS) return { url: null, changed: false };
  lastAttempt = Date.now();
  pending = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(urlJsonAddress(), {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) {
        safeLog(`[smith] url.json refresh failed (${reason}): HTTP ${res.status}`);
        return { url: null, changed: false };
      }
      const raw = await res.text();
      let parsed: any = raw;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = raw.trim();
      }
      const candidate = cleanSmithUrl(typeof parsed === 'string' ? parsed : parsed?.url || parsed?.endpoint || null);
      if (!candidate) {
        safeLog(`[smith] url.json had no usable address (${reason})`);
        return { url: null, changed: false };
      }
      const changed = candidate !== config.gnxSmithUrl;
      if (changed) {
        config.gnxSmithUrl = candidate;
        safeLog(`[smith] updated Smith address from url.json (${reason}): ${candidate}`);
      }
      return { url: candidate, changed };
    } catch (error) {
      safeLog(`[smith] url.json refresh error (${reason}): ${error instanceof Error ? error.message : String(error)}`);
      return { url: null, changed: false };
    } finally {
      clearTimeout(timer);
      pending = null;
    }
  })();
  return pending;
}

export function resetSmithUrlRefreshForTests(): void {
  lastAttempt = 0;
  pending = null;
}
