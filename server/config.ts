import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProd: boolean;
  ownerToken: string;
  cookieSecret: string;
  allowedProviderHosts: string[];
  corsOrigins: string[];
  dailyCredits: number;
  tokensPerCredit: number;
  minStartCredits: number;
  jobMaxOverdraft: number;
  maxJobCredits: number;
  maxConcurrentJobsTotal: number;
  maxConcurrentJobsPerUser: number;
  jobRetentionMs: number;
  maxCommandTimeoutMs: number;
  maxCommandOutputBytes: number;
  maxConcurrentCommandsPerUser: number;
  geminiApiKey: string;
  geminiModel: string;
  geminiImageModel: string;
  geminiTtsModel: string;
  kimiApiEndpoint: string;
  kimiApiKey: string;
  kimiModel: string;
  openRouterApiKey: string;
  openRouterEndpoint: string;
  groqApiKey: string;
  appUrl: string;
}

function parseCsv(val?: string, defaults: string[] = []): string[] {
  if (!val) return defaults;
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const DEFAULT_ALLOWED_HOSTS = [
  'integrate.api.nvidia.com',
  'openrouter.ai',
  'api.groq.com',
  'generativelanguage.googleapis.com',
  'api.openai.com',
  'api.anthropic.com',
  'api.mistral.ai',
];

export const config: ServerConfig = {
  port: parseInt(process.env.PORT || '3000', 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  ownerToken: (process.env.LURK_OWNER_TOKEN || '').trim(),
  cookieSecret: (process.env.COOKIE_SECRET || 'lurk-default-cookie-secret-change-in-prod').trim(),
  allowedProviderHosts: parseCsv(process.env.ALLOWED_PROVIDER_HOSTS, DEFAULT_ALLOWED_HOSTS),
  corsOrigins: parseCsv(process.env.CORS_ORIGINS, []),
  dailyCredits: parseInt(process.env.DAILY_CREDITS || '500', 10) || 500,
  tokensPerCredit: parseInt(process.env.TOKENS_PER_CREDIT || '100', 10) || 100,
  minStartCredits: parseInt(process.env.MIN_START_CREDITS || '25', 10) || 25,
  jobMaxOverdraft: parseInt(process.env.JOB_MAX_OVERDRAFT || '400', 10) || 400,
  maxJobCredits: parseInt(process.env.MAX_JOB_CREDITS || '300', 10) || 300,
  maxConcurrentJobsTotal: parseInt(process.env.MAX_CONCURRENT_JOBS_TOTAL || '10', 10) || 10,
  maxConcurrentJobsPerUser: parseInt(process.env.MAX_CONCURRENT_JOBS_PER_USER || '1', 10) || 1,
  jobRetentionMs: 30 * 60 * 1000, // 30 minutes
  maxCommandTimeoutMs: 60 * 1000, // 60s
  maxCommandOutputBytes: 256 * 1024, // 256 KB
  maxConcurrentCommandsPerUser: 2,
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  geminiImageModel: process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-lite-image',
  geminiTtsModel: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts',
  kimiApiEndpoint: process.env.KIMI_API_ENDPOINT || 'https://integrate.api.nvidia.com/v1/chat/completions',
  kimiApiKey: (process.env.NVIDIA_API_KEY || process.env.KIMI_API_KEY || '').trim(),
  kimiModel: process.env.KIMI_MODEL || 'moonshotai/kimi-k2.6',
  openRouterApiKey: (process.env.OPENROUTER_API_KEY || '').trim(),
  openRouterEndpoint: (process.env.OPENROUTER_ENDPOINT || 'https://openrouter.ai/api/v1/chat/completions').trim(),
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  appUrl: (process.env.APP_URL || '').trim(),
};

export function validateStartupConfig(): { valid: boolean; warnings: string[] } {
  const warnings: string[] = [];

  if (!config.ownerToken || config.ownerToken === 'YOUR_OWNER_TOKEN') {
    warnings.push('[Security] LURK_OWNER_TOKEN is unset or using default placeholder. Owner routes will be disabled (403).');
  }

  if (config.isProd && config.cookieSecret === 'lurk-default-cookie-secret-change-in-prod') {
    warnings.push('[Security] COOKIE_SECRET is using the fallback default in production. Set a random secret in production.');
  }

  const hasAnyKey = Boolean(
    config.geminiApiKey ||
    config.kimiApiKey ||
    config.openRouterApiKey ||
    config.groqApiKey ||
    (process.env.COARENA_API_KEY || '').trim()
  );

  if (!hasAnyKey) {
    warnings.push('[AI] No LLM provider API keys found. Agent generation will fail until an API key is configured.');
  }

  return { valid: true, warnings };
}

/**
 * Redacts known secret tokens, keys, and authorization headers from strings/logs.
 */
export function sanitizeLogText(text: string): string {
  if (!text || typeof text !== 'string') return text;
  let out = text;
  const knownSecrets = [
    config.ownerToken,
    config.cookieSecret,
    config.geminiApiKey,
    config.kimiApiKey,
    config.openRouterApiKey,
    config.groqApiKey,
    (process.env.COARENA_API_KEY || '').trim(),
  ].filter((s) => s && s.length >= 8);

  for (const sec of knownSecrets) {
    out = out.split(sec).join('[REDACTED_SECRET]');
  }

  // Generic key patterns (OpenAI, Gemini, Stripe, Groq, Nvidia, Bearer)
  out = out.replace(/(?:sk_live_|sk_test_|AIzaSy|nvapi-|gsk_)[a-zA-Z0-9_-]{10,}/g, '[REDACTED_API_KEY]');
  out = out.replace(/(?:Bearer\s+)[a-zA-Z0-9_\-.]{15,}/gi, 'Bearer [REDACTED_TOKEN]');
  out = out.replace(/(?:x-lurk-owner:\s*)[^\s,]+/gi, 'x-lurk-owner: [REDACTED]');
  return out;
}

export function safeLog(...args: any[]): void {
  const sanitized = args.map((arg) => {
    if (typeof arg === 'string') return sanitizeLogText(arg);
    if (arg && typeof arg === 'object') {
      try {
        return JSON.parse(sanitizeLogText(JSON.stringify(arg)));
      } catch {
        return arg;
      }
    }
    return arg;
  });
  console.log(...sanitized);
}
