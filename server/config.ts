import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProd: boolean;
  cookieSecret: string;
  corsOrigins: string[];
  appUrl: string;
  gnxSmithUrl: string;
  gnxSmithModel: string;
  /** Live address of GNX Smith, refreshed when its tunnel changes. */
  gnxSmithUrlJson: string;
  /** Hugging Face token for reading gnxSmithUrlJson (optional). */
  hfToken: string;
  dataDir: string;
  maxCommandTimeoutMs: number;
  maxCommandOutputBytes: number;
  maxConcurrentCommandsPerUser: number;
}

export const DEFAULT_SMITH_URL = 'https://smith-63p0.onrender.com';

function trimSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

export const config: ServerConfig = {
  port: parseInt(process.env.PORT || '3000', 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  cookieSecret: (process.env.COOKIE_SECRET || 'lurk-local-cookie-secret-change-in-prod').trim(),
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  appUrl: trimSlash((process.env.APP_URL || '').trim()),
  gnxSmithUrl: trimSlash((process.env.GNX_SMITH_URL || DEFAULT_SMITH_URL).trim()),
  gnxSmithModel: (process.env.GNX_SMITH_MODEL || 'smith').trim(),
  gnxSmithUrlJson: (process.env.GNX_SMITH_URL_JSON || 'https://huggingface.co/genex-zen/gnx-smith-3b/resolve/main/serve/url.json').trim(),
  hfToken: (process.env.HF_TOKEN || '').trim(),
  dataDir: path.resolve(process.env.LURK_DATA_DIR || path.join(process.cwd(), '.lurk_data')),
  maxCommandTimeoutMs: 45_000,
  maxCommandOutputBytes: 128 * 1024,
  maxConcurrentCommandsPerUser: 2,
};

export function validateStartupConfig(): { valid: boolean; warnings: string[] } {
  const warnings: string[] = [];
  if (config.isProd && config.cookieSecret === 'lurk-local-cookie-secret-change-in-prod') {
    warnings.push('[Security] COOKIE_SECRET is using the local default. Set COOKIE_SECRET in production.');
  }
  return { valid: true, warnings };
}

export function sanitizeLogText(text: string): string {
  if (!text || typeof text !== 'string') return text;
  let out = text;
  if (config.cookieSecret.length >= 8) out = out.split(config.cookieSecret).join('[REDACTED_SECRET]');
  out = out.replace(/(?:Bearer\s+)[a-zA-Z0-9_\-.]{15,}/gi, 'Bearer [REDACTED_TOKEN]');
  out = out.replace(/(?:sk_live_|sk_test_|AIzaSy)[a-zA-Z0-9_-]{10,}/g, '[REDACTED_API_KEY]');
  return out;
}

export function safeLog(...args: unknown[]): void {
  const clean = args.map((arg) => {
    if (typeof arg === 'string') return sanitizeLogText(arg);
    return arg;
  });
  console.log(...clean);
}
