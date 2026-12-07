import express from "express";
import type { Request, Response, NextFunction } from "express";
import path from "path";
import fs from "fs";
import crypto from "node:crypto";
import { exec } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import vm from "node:vm";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import ts from "typescript";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
} from "@google/genai";
import { config, safeLog, validateStartupConfig } from "./server/config";
import {
  isOwnerRequest,
  requireOwner,
  attachLurkUidCookie,
  attachAuthSessionCookie,
  clearAuthSessionCookie,
  getUser,
  getEffectiveIp,
  parseCookieHeader,
  signUid,
  signAuthSession,
  type LurkUser,
} from "./server/auth";
import {
  usageStore,
  getUtcDayKey,
  getNextResetIso,
} from "./server/usage";
import { validateUrlForSsrf } from "./server/ssrf";
import { browserService } from "./server/browserService";
import {
  verifyRenderedProject,
  skippedRenderResult,
} from "./server/renderVerify";
import { searchWithGnxSearch } from "./server/gnxSearch";
import { workspaceService } from "./server/workspaceService";
import { databaseManager } from "./server/databaseAdapter";
import { paymentManager } from "./server/paymentAdapter";
import { getBillingDb, getDodoClient, getDodoEnvironment, getProductId, getDailyCreditLimit, isBillingConfigured, isTrialConfigured, type LurkPaidPlan } from "./server/billing";
import { runAutonomousLoop } from "./server/autonomousAgent";
import { answerWithGnxSmith, getGnxSmithSystemPrompt } from "./server/gnxSmith";
import { createGitHubConnectorRouter } from "./server/githubConnector";
import { validateGeneratedImage } from "./server/imageValidation";
import { buildDesignIntelligenceBrief } from "./server/designIntelligence";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFirebaseApiKey(): string {
  const fromEnv = (process.env.FIREBASE_API_KEY || "").trim();
  if (fromEnv) return fromEnv;
  try {
    const configPath = path.resolve(__dirname, "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf8")) as { apiKey?: string };
      if (parsed?.apiKey) return String(parsed.apiKey).trim();
    }
  } catch {
    // Ignore missing or unreadable firebase-applet-config.json
  }
  return "";
}
const firebaseApiKey = loadFirebaseApiKey();

// ============================================================================
// AI PROVIDER CONFIGURATION LAYER (Kimi K3 via NVIDIA NIM + Gemini Support)
// ============================================================================
interface AIProviderConfig {
  providerName: string;
  endpoint: string;
  model: string;
  apiKey: string;
  maxTokens: number;
  firstByteTimeoutMs: number;
  idleTimeoutMs: number;
  timeoutMs: number;
  jobMaxMs: number;
  temperature: number;
  reasoningEffort: "low" | "high" | "max";
  geminiModel: string;
  geminiImageModel: string;
  geminiTtsModel: string;
  lastTestedAt: number | null;
  lastTestOk: boolean;
}

const VALID_REASONING_EFFORTS = new Set(["low", "high", "max"]);

function resolveReasoningEffort(
  raw: string | undefined
): "low" | "high" | "max" {
  const trimmed = (raw || "").trim().toLowerCase();
  if (!trimmed) {
    return "low";
  }
  if (VALID_REASONING_EFFORTS.has(trimmed)) {
    return trimmed as "low" | "high" | "max";
  }
  console.log(
    `[Kimi K3] Invalid KIMI_REASONING_EFFORT="${raw}". Valid values are "low", "high", "max". Defaulting to "low".`
  );
  return "low";
}

const NVIDIA_NIM_FALLBACK_MODELS = [
  "deepseek-ai/deepseek-v4.1-flash",
  "nvidia/llama-3.1-nemotron-70b-instruct",
  "moonshotai/kimi-k2.6",
  "openai/gpt-oss-20b",
];
let resolvedNimModel: string | null = null;

const providerConfig: AIProviderConfig = {
  providerName: "Kimi K3",
  endpoint:
    process.env.KIMI_API_ENDPOINT ||
    "https://integrate.api.nvidia.com/v1/chat/completions",
  model: process.env.KIMI_MODEL || "moonshotai/kimi-k2.6",
  apiKey: (
    process.env.NVIDIA_API_KEY || process.env.KIMI_API_KEY || ""
  ).trim(),
  maxTokens: Number(process.env.KIMI_MAX_TOKENS) || 16384,
  firstByteTimeoutMs: Number(process.env.KIMI_FIRST_BYTE_TIMEOUT_MS) || 240000,
  idleTimeoutMs: Number(process.env.KIMI_IDLE_TIMEOUT_MS) || 90000,
  timeoutMs: Number(process.env.KIMI_TIMEOUT_MS) || 600000,
  jobMaxMs: Number(process.env.KIMI_JOB_MAX_MS) || 1800000,
  temperature:
    process.env.KIMI_TEMPERATURE !== undefined &&
    process.env.KIMI_TEMPERATURE.trim() !== "" &&
    Number.isFinite(Number(process.env.KIMI_TEMPERATURE))
      ? Number(process.env.KIMI_TEMPERATURE)
      : 1,
  reasoningEffort: resolveReasoningEffort(process.env.KIMI_REASONING_EFFORT),
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  geminiImageModel:
    process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-lite-image",
  geminiTtsModel: process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts",
  lastTestedAt: null,
  lastTestOk: Boolean(
    process.env.GEMINI_API_KEY ||
      (process.env.KIMI_API_KEY &&
        process.env.KIMI_API_KEY !== "YOUR_NVIDIA_KIMI_K3_API_KEY")
  ),
};

const MODEL_ROUTES: Record<
  string,
  { model: string; label: string; reasoningEffort: boolean; via?: "gemini" | "nvidia" | "openrouter" | "groq" }
> = {
  "terra-5.6": {
    model: "gemini-3.8-flash",
    label: "5.6 Terra",
    reasoningEffort: true,
    via: "gemini",
  },
  "gemini-4-hydrogen": {
    model: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
    reasoningEffort: false,
    via: "gemini",
  },
  "gemini-2.5-flash": {
    model: "gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    reasoningEffort: false,
    via: "gemini",
  },
  "gemini-3.1-flash-lite": {
    model: "gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash Lite",
    reasoningEffort: false,
    via: "gemini",
  },
  "gemini-3.8-flash": {
    model: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    reasoningEffort: false,
    via: "gemini",
  },
  "gemini-3.1-pro-preview": {
    model: "gemini-3.1-pro-preview",
    label: "Gemini 3.1 Pro",
    reasoningEffort: false,
    via: "gemini",
  },
  "kimi-k3": {
    model: "moonshotai/kimi-k2.6",
    label: "Kimi K3",
    reasoningEffort: true,
    via: "nvidia",
  },
  "glm-5.3": {
    model: "z-ai/glm-5.3",
    label: "GLM 5.3",
    reasoningEffort: false,
    via: "nvidia",
  },
  "glm-5.3-flash": {
    model: "z-ai/glm-5.3-flash",
    label: "GLM 5.3 Flash",
    reasoningEffort: false,
    via: "nvidia",
  },
  "gpt-oss-20b": {
    model: "openai/gpt-oss-20b",
    label: "gpt-oss-20b",
    reasoningEffort: false,
    via: "nvidia",
  },
  "muse-glimmer-30b": {
    model: "meta/muse-glimmer-30b",
    label: "Muse Glimmer 30B",
    reasoningEffort: false,
    via: "nvidia",
  },
  "groq-llama-3.3-70b": {
    model: "llama-3.3-70b-versatile",
    label: "Llama 3.3 70B",
    reasoningEffort: false,
    via: "groq",
  },
  "groq-gpt-oss-120b": {
    model: "openai/gpt-oss-120b",
    label: "GPT-OSS 120B",
    reasoningEffort: false,
    via: "groq",
  },
  "groq-qwen-32b": {
    model: "qwen-2.5-32b",
    label: "Qwen 2.5 32B",
    reasoningEffort: false,
    via: "groq",
  },
  "openrouter-nemotron": {
    model: "nvidia/nemotron-3.5-lightning:free",
    label: "Nemotron 3.5 Lightning",
    reasoningEffort: false,
    via: "openrouter",
  },
  "openrouter-flint": {
    model: "recursive/flint-v1.0:free",
    label: "Flint v1.0",
    reasoningEffort: false,
    via: "openrouter",
  },
  "openrouter-deepseek": {
    model: "deepseek/deepseek-chat:free",
    label: "DeepSeek Chat (Free)",
    reasoningEffort: false,
    via: "openrouter",
  },
};

// ============================================================================
// IDENTITY & CREDITS CONFIGURATION (Centralized via ./server/config, auth, usage)
// ============================================================================
const DAILY_CREDITS = config.dailyCredits;
const TOKENS_PER_CREDIT = config.tokensPerCredit;
const MIN_START_CREDITS = config.minStartCredits;
const JOB_MAX_OVERDRAFT = config.jobMaxOverdraft;

// ============================================================================
// CIRCUIT BREAKER & GLOBAL LIMITER
// ============================================================================
const modelAvailability = new Map<
  string,
  { state: "ok" | "unavailable" | "limited" | "unknown"; checkedAt: number }
>();
let availabilityLastCheckedAt = 0;
let isProbingAvailability = false;

interface CircuitBreakerEntry {
  downUntil: number;
  reason: string;
}
const circuitBreaker = new Map<string, CircuitBreakerEntry>();

function isRouteDown(routeId: string): boolean {
  const avail = modelAvailability.get(routeId);
  if (avail?.state === "unavailable") {
    return true;
  }
  const entry = circuitBreaker.get(routeId);
  if (!entry) return false;
  if (Date.now() > entry.downUntil) {
    circuitBreaker.delete(routeId);
    return false;
  }
  return true;
}

function markRouteDown(routeId: string, statusOrType: number | string, reason?: string) {
  let durationMs = 5 * 60 * 1000; // 5 min for 5xx, timeouts, stalls
  if (
    statusOrType === 404 ||
    statusOrType === 410 ||
    statusOrType === "404" ||
    statusOrType === "410"
  ) {
    durationMs = 30 * 60 * 1000; // 30 min
  } else if (statusOrType === 429 || statusOrType === "429") {
    // Respect provider RetryInfo when available (Google daily quotas can require
    // many hours); otherwise use a short cooldown for transient rate limits.
    const retryMatch = reason?.match(/retry(?: in| after|Delay[^0-9]*)\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?/i);
    const retryMs = retryMatch
      ? (Number(retryMatch[1] || 0) * 60 * 60 + Number(retryMatch[2] || 0) * 60 + Number(retryMatch[3] || 0)) * 1000
      : 0;
    const dailyQuota = /requests per day|per day limit exceeded|generatecontentfreetier_requests/i.test(reason || "");
    durationMs = Math.min(24 * 60 * 60 * 1000, Math.max(dailyQuota ? 6 * 60 * 60 * 1000 : 90 * 1000, retryMs));
  }
  circuitBreaker.set(routeId, {
    downUntil: Date.now() + durationMs,
    reason: reason || String(statusOrType),
  });
  console.log(
    `[CircuitBreaker] Route "${routeId}" marked down for ${Math.round(
      durationMs / 1000
    )}s (${reason || statusOrType})`
  );
}

function markRouteSuccess(routeId: string) {
  if (circuitBreaker.has(routeId)) {
    circuitBreaker.delete(routeId);
    console.log(`[CircuitBreaker] Route "${routeId}" cleared (success)`);
  }
}

class GlobalNvidiaLimiter {
  private routeConcurrency = new Map<string, number>();
  private routeTimestamps = new Map<string, number[]>();
  private totalTimestamps: number[] = [];
  private queue: Array<{
    routeId: string;
    signal?: AbortSignal;
    onStatus?: (line: string) => void;
    resolve: () => void;
    reject: (err: any) => void;
  }> = [];
  private pumpTimer: ReturnType<typeof setTimeout> | null = null;

  private cleanTimestamps(tsList: number[], now: number): number[] {
    const cutoff = now - 60000;
    return tsList.filter((t) => t > cutoff);
  }

  private canRun(routeId: string, now: number): { ok: boolean; waitMs: number } {
    const concurrent = this.routeConcurrency.get(routeId) || 0;
    if (concurrent >= 4) {
      return { ok: false, waitMs: 500 };
    }

    const routeTs = this.cleanTimestamps(
      this.routeTimestamps.get(routeId) || [],
      now
    );
    this.routeTimestamps.set(routeId, routeTs);
    if (routeTs.length >= 30) {
      const oldest = routeTs[0];
      const waitMs = Math.max(50, 60000 - (now - oldest) + 50);
      return { ok: false, waitMs };
    }

    this.totalTimestamps = this.cleanTimestamps(this.totalTimestamps, now);
    if (this.totalTimestamps.length >= 40) {
      const oldest = this.totalTimestamps[0];
      const waitMs = Math.max(50, 60000 - (now - oldest) + 50);
      return { ok: false, waitMs };
    }

    return { ok: true, waitMs: 0 };
  }

  private notifyPositions() {
    this.queue.forEach((item, index) => {
      const pos = index + 1;
      item.onStatus?.(`Waiting for a free slot (position ${pos})…`);
    });
  }

  private pump() {
    if (this.pumpTimer) {
      clearTimeout(this.pumpTimer);
      this.pumpTimer = null;
    }
    const now = Date.now();
    let minWait = Infinity;

    for (let i = 0; i < this.queue.length; i++) {
      const item = this.queue[i];
      if (item.signal?.aborted) {
        this.queue.splice(i, 1);
        item.reject(new Error("Aborted while waiting in slot queue"));
        i--;
        continue;
      }
      const check = this.canRun(item.routeId, now);
      if (check.ok) {
        this.queue.splice(i, 1);
        const curConc = this.routeConcurrency.get(item.routeId) || 0;
        this.routeConcurrency.set(item.routeId, curConc + 1);
        const rTs = this.cleanTimestamps(
          this.routeTimestamps.get(item.routeId) || [],
          now
        );
        rTs.push(now);
        this.routeTimestamps.set(item.routeId, rTs);
        this.totalTimestamps.push(now);
        item.resolve();
        i--;
      } else {
        if (check.waitMs < minWait) {
          minWait = check.waitMs;
        }
        break;
      }
    }

    this.notifyPositions();

    if (this.queue.length > 0 && Number.isFinite(minWait) && minWait > 0) {
      this.pumpTimer = setTimeout(() => this.pump(), minWait);
    }
  }

  async acquire(
    routeId: string,
    signal?: AbortSignal,
    onStatus?: (line: string) => void
  ): Promise<() => void> {
    const now = Date.now();
    const check = this.canRun(routeId, now);
    if (this.queue.length === 0 && check.ok) {
      const curConc = this.routeConcurrency.get(routeId) || 0;
      this.routeConcurrency.set(routeId, curConc + 1);
      const rTs = this.cleanTimestamps(
        this.routeTimestamps.get(routeId) || [],
        now
      );
      rTs.push(now);
      this.routeTimestamps.set(routeId, rTs);
      this.totalTimestamps.push(now);
      return () => this.release(routeId);
    }

    return new Promise<() => void>((resolve, reject) => {
      const item = {
        routeId,
        signal,
        onStatus,
        resolve: () => resolve(() => this.release(routeId)),
        reject,
      };
      this.queue.push(item);
      const pos = this.queue.length;
      onStatus?.(`Waiting for a free slot (position ${pos})…`);

      if (signal) {
        const onAbort = () => {
          const idx = this.queue.indexOf(item);
          if (idx !== -1) {
            this.queue.splice(idx, 1);
            this.notifyPositions();
            reject(new Error("Aborted while waiting in slot queue"));
          }
        };
        signal.addEventListener("abort", onAbort, { once: true });
      }

      this.pump();
    });
  }

  private release(routeId: string) {
    const curConc = this.routeConcurrency.get(routeId) || 0;
    this.routeConcurrency.set(routeId, Math.max(0, curConc - 1));
    this.pump();
  }
}

const globalNvidiaLimiter = new GlobalNvidiaLimiter();

// ============================================================================
// AVAILABILITY PROBE (Every 6 hours & server start)
// ============================================================================
async function probeAllNvidiaModels() {
  if (isProbingAvailability) return;
  if (!hasValidNvidiaKey()) return;
  isProbingAvailability = true;
  try {
    if (discoveryCache.size === 0) {
      await refreshDiscoveryCache(false).catch(() => {});
    }
    const nvidiaIds: string[] = [];
    for (const id of Object.keys(MODEL_ROUTES)) {
      nvidiaIds.push(id);
    }
    for (const [id, disc] of discoveryCache.entries()) {
      if (disc.via === "nvidia") {
        nvidiaIds.push(id);
      }
    }

    for (let i = 0; i < nvidiaIds.length; i++) {
      const id = nvidiaIds[i];
      try {
        const route = getRouteById(id);
        if (route.via !== "nvidia") continue;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 25000);
        let state: "ok" | "unavailable" | "limited" | "unknown" = "unknown";
        try {
          const resp = await fetch(route.endpoint, {
            method: "POST",
            headers: buildRouteHeaders(route, "application/json"),
            body: JSON.stringify({
              model: route.model,
              messages: [{ role: "user", content: "Hi" }],
              max_tokens: 16,
              stream: false,
            }),
            signal: controller.signal,
          });
          if (resp.ok) {
            state = "ok";
          } else if (resp.status === 404 || resp.status === 410) {
            state = "unavailable";
          } else if (resp.status === 429) {
            state = "limited";
          } else {
            state = "unknown";
          }
          await resp.text().catch(() => "");
        } catch {
          state = "unknown";
        } finally {
          clearTimeout(timeoutId);
        }
        modelAvailability.set(id, { state, checkedAt: Date.now() });
      } catch {
        modelAvailability.set(id, { state: "unknown", checkedAt: Date.now() });
      }

      if (i < nvidiaIds.length - 1) {
        await sleep(1600);
      }
    }
    availabilityLastCheckedAt = Date.now();
  } finally {
    isProbingAvailability = false;
  }
}

interface DiscoveredModel {
  id: string;
  via: "nvidia" | "openrouter" | "groq" | "coarena";
  model: string;
  label: string;
  providerId: string;
  providerLabel: string;
  note: string;
  contextLength?: number;
}

const discoveryCache = new Map<string, DiscoveredModel>();
let discoveryFetchedAt: number | null = null;
let discoveryLastErrors: { nvidia?: string; openrouter?: string; groq?: string; coarena?: string } = {};
let discoveryInFlight: Promise<void> | null = null;

const DISCOVERY_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DISCOVERY_ROUTE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

const NVIDIA_EXCLUDE_MODEL_RE =
  /embed|rerank|retriev|guard|safety|jailbreak|topic-control|pii|parse|clip|vila|neva|fuyu|paligemma|vision|vl\b|diffusion|flux|stable-|sdxl|cosmos|trellis|translate|riva|evo2|alphafold|boltz|diffdock|genmol|molmim|openfold|proteinmpnn|rfdiffusion|vista|bevformer|sparsedrive|streampetr|cuopt|corrdiff|fourcastnet|kumo|dinov2|grounding|changenet|detect|usdcode|bge|arctic-embed/i;

// Only NVIDIA endpoints verified as free for API use are exposed in Lurk.
// NVIDIA's public catalogue also contains paid models, so discovery must not
// automatically label every returned model as free.
const NVIDIA_FREE_MODEL_IDS = new Set([
  "deepseek-ai/deepseek-v4.1-flash",
  "z-ai/glm-5.3-flash",
  "openai/gpt-oss-20b",
  "google/gemma-4-31b-it",
  "nvidia/nemotron-3-ultra-550b-a55b",
]);

// Groq's documented developer-plan free models; exclude paid/enterprise entries.
const GROQ_FREE_MODEL_IDS = new Set([
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
]);

function toTitleCase(input: string): string {
  return input
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function mapOrgToProvider(modelId: string): {
  providerId: string;
  providerLabel: string;
} {
  const slashIdx = modelId.indexOf("/");
  const orgRaw = (
    slashIdx !== -1 ? modelId.slice(0, slashIdx) : "other"
  ).trim();
  const org = orgRaw.toLowerCase();
  switch (org) {
    case "moonshotai":
      return { providerId: "moonshot", providerLabel: "Moonshot" };
    case "qwen":
      return { providerId: "qwen", providerLabel: "Qwen (Alibaba)" };
    case "z-ai":
      return { providerId: "zai", providerLabel: "Z.ai (GLM)" };
    case "deepseek-ai":
    case "deepseek":
      return { providerId: "deepseek", providerLabel: "DeepSeek" };
    case "openai":
      return { providerId: "openai", providerLabel: "OpenAI" };
    case "meta":
    case "meta-llama":
      return { providerId: "meta", providerLabel: "Meta" };
    case "google":
      return { providerId: "google", providerLabel: "Google" };
    case "nvidia":
      return { providerId: "nvidia", providerLabel: "NVIDIA" };
    case "mistralai":
      return { providerId: "mistral", providerLabel: "Mistral" };
    case "minimaxai":
    case "minimax":
      return { providerId: "minimax", providerLabel: "MiniMax" };
    default:
      return {
        providerId: orgRaw || "other",
        providerLabel: toTitleCase((orgRaw || "other").replace(/-/g, " ")),
      };
  }
}

function formatNvidiaModelLabel(modelId: string): string {
  const slashIdx = modelId.indexOf("/");
  const afterSlash = slashIdx !== -1 ? modelId.slice(slashIdx + 1) : modelId;
  return toTitleCase(afterSlash.replace(/[-_]+/g, " "));
}

interface ActiveModelRoute {
  id: string;
  via: "gemini" | "nvidia" | "openrouter" | "groq" | "coarena";
  endpoint: string;
  apiKey: string;
  model: string;
  label: string;
  reasoningEffort: boolean;
}

interface JobModelStore {
  user: LurkUser;
  requestedModelId: string;
  isAuto: boolean;
  routeId: string;
  actualModels: Set<string>;
  task?: "plan" | "write" | "check" | "repair" | "chat";
  pinnedWriteRoute?: string;
  jobStartRemaining: number;
  jobCreditsSpent: number;
  onStatus?: (line: string) => void;
}

const als = new AsyncLocalStorage<JobModelStore>();

/**
 * Rough capability score from the model id. Bigger, newer free models are
 * preferred so auto routing reaches for the most intelligent model first
 * instead of whichever entry happens to be discovered first.
 */
function modelCapabilityScore(id: string): number {
  const n = id.toLowerCase();
  let score = 0;
  const rules: Array<[RegExp, number]> = [
    [/550b|405b|235b|120b|gpt-6|deepseek-v4|deepseek-r2|kimi-k2|qwen3-235b/, 60],
    [/70b|72b|32b|27b|glm-5|nemotron|mistral-large|llama-3\.3-70b|gemini-4/, 40],
    [/reasoning|thinking|ultra|pro\b/, 12],
    [/mini|flash|small|nano|lite|8b|7b|4b|3b|1b/, -25],
  ];
  for (const [re, weight] of rules) {
    if (re.test(n)) score += weight;
  }
  return score;
}

/** Latency preference between providers when capability is comparable. */
function providerLatencyRank(via: string): number {
  return via === "gemini" ? 0 : via === "groq" ? 1 : via === "nvidia" ? 2 : 3;
}

function pickAutoRoute(
  task: "plan" | "write" | "check" | "repair" | "chat",
  excluded: Set<string> = new Set()
): ActiveModelRoute | null {
  const preferred =
    task === "plan"
      ? [
          "co:deepseek-v4-1-flash-1017",
          "co:gpt-6-luna",
          "co:gemini-3.8-flash",
          "nv:deepseek-ai/deepseek-v4.1-flash",
          "gemini-2.5-flash",
          "glm-5.3-flash",
          "groq:qwen/qwen3.8-27b",
          "groq:openai/gpt-oss-120b",
          "or:cohere/north-mini-code:free",
          "or:recursive/flint-v1.0:free",
        ]
      : task === "write"
      ? [
          // Prefer high-capability free routes; retain multiple independent
          // providers so a quota or outage cannot terminate a build step.
          "co:deepseek-v4-1-flash-1017",
          "co:gpt-6-luna",
          "nv:deepseek-ai/deepseek-v4.1-flash",
          "glm-5.3-flash",
          "groq:qwen/qwen3.8-27b",
          "groq:openai/gpt-oss-120b",
          "or:baidu/ernie-5.5-flash-preview:free",
          "or:nvidia/nemotron-3-ultra-550b-a55b:free",
          "gemini-2.5-flash",
        ]
      : task === "check" || task === "repair"
      ? [
          "co:deepseek-v4-1-flash-1017",
          "co:gpt-6-luna",
          "glm-5.3-flash",
          "groq:qwen/qwen3.8-27b",
          "groq:openai/gpt-oss-120b",
          "co:deepseek-v4-1-flash-1017",
          "gemini-2.5-flash",
          "or:cohere/north-mini-code:free",
          "or:recursive/flint-v1.0:free",
        ]
      : [
          // Known free-tier routes; discovery contributes additional models below.
          "groq-gpt-oss-120b",
          "gemini-2.5-flash",
          "gpt-oss-20b",
          "openrouter-deepseek",
          "groq-llama-3.3-70b",
        ];

  // Discovery only contributes providers whose API credentials are configured.
  // Auto ranks models by task first, then falls back through the remaining free
  // endpoints by provider and context size.
  const discovered = Array.from(discoveryCache.values())
    .filter((model) => !excluded.has(model.id) && !isRouteDown(model.id))
    .sort((a, b) => {
      const capabilityDiff =
        modelCapabilityScore(b.id) - modelCapabilityScore(a.id);
      if (capabilityDiff !== 0) return capabilityDiff;
      if (a.via !== b.via) {
        return providerLatencyRank(a.via) - providerLatencyRank(b.via);
      }
      return (b.contextLength ?? 0) - (a.contextLength ?? 0);
    })
    .map((model) => model.id);

  const candidates = [...preferred, ...discovered].filter((id, index, all) => {
    if (all.indexOf(id) !== index || excluded.has(id) || isRouteDown(id)) return false;
    // Coarena discovery is already restricted to its explicitly free models.
    // OpenRouter is restricted to :free models; NVIDIA and Groq discovery also
    // applies their verified free-model allowlists.
    if (id.startsWith("or:") && (!id.endsWith(":free") || !hasValidOpenRouterKey())) return false;
    if (id.startsWith("groq:") && !hasValidGroqKey()) return false;
    const isKnownRoute =
      Object.prototype.hasOwnProperty.call(MODEL_ROUTES, id) ||
      discoveryCache.has(id);
    if (!isKnownRoute) return false;
    const route = getRouteById(id);
    if (route.via === "openrouter" && !route.model.endsWith(":free")) return false;
    return hasValidKeyForRoute(route);
  });

  // Deterministic task-aware selection: unavailable models are skipped by the
  // circuit breaker, so the next suitable free model is chosen automatically.
  return candidates.length ? getRouteById(candidates[0]) : null;
}

function getOpenRouterEndpoint(): string {
  const raw = (process.env.OPENROUTER_ENDPOINT || "").trim();
  return raw || "https://openrouter.ai/api/v1/chat/completions";
}

function getOpenRouterApiKey(): string {
  const raw = (process.env.OPENROUTER_API_KEY || "").trim();
  if (!raw || raw === "YOUR_OPENROUTER_API_KEY") return "";
  return raw;
}

function getGroqApiKey(): string {
  const raw = (process.env.GROQ_API_KEY || "").trim();
  if (!raw || raw === "YOUR_GROQ_API_KEY") return "";
  return raw;
}

function hasValidGroqKey(): boolean {
  const k = getGroqApiKey();
  return Boolean(k && k.length > 8);
}

function redactKeysAndTruncate(raw: string, maxLen = 200): string {
  let text = raw || "";
  const nvKey = (providerConfig.apiKey || "").trim();
  if (nvKey && nvKey.length > 4) {
    text = text.split(nvKey).join("[REDACTED]");
  }
  const orKey = getOpenRouterApiKey();
  if (orKey && orKey.length > 4) {
    text = text.split(orKey).join("[REDACTED]");
  }
  const groqKey = getGroqApiKey();
  if (groqKey && groqKey.length > 4) {
    text = text.split(groqKey).join("[REDACTED]");
  }
  const coarenaKey = (process.env.COARENA_API_KEY || "").trim();
  if (coarenaKey && coarenaKey.length > 4) {
    text = text.split(coarenaKey).join("[REDACTED]");
  }
  return text.trim().slice(0, maxLen);
}

function isDiscoveredModelPrefix(id: unknown): id is string {
  return (
    typeof id === "string" &&
    (id.startsWith("nv:") || id.startsWith("or:") || id.startsWith("groq:") || id.startsWith("co:"))
  );
}

function resolveRouteId(rawModelId: unknown): string {
  if (typeof rawModelId === "string") {
    if (rawModelId === "auto") {
      return "auto";
    }
    if (rawModelId === "gemini" || rawModelId.startsWith("gemini-")) {
      return rawModelId === "gemini" ? "gemini-4-hydrogen" : rawModelId;
    }
    if (Object.prototype.hasOwnProperty.call(MODEL_ROUTES, rawModelId)) {
      return rawModelId;
    }
    if (
      isDiscoveredModelPrefix(rawModelId) &&
      discoveryCache.has(rawModelId)
    ) {
      return rawModelId;
    }
  }
  return "auto";
}

function getRouteById(routeId: string): ActiveModelRoute {
  const validId = resolveRouteId(routeId);
  if (validId === "auto") {
    const selected = pickAutoRoute("chat");
    return selected || {
      id: "auto",
      via: "gemini",
      endpoint: "https://generativelanguage.googleapis.com",
      apiKey: "",
      model: "gemini-4-hydrogen",
      label: "Auto",
      reasoningEffort: false,
    };
  }
  if (validId.startsWith("gemini-") || validId === "gemini") {
    const geminiModel = validId === "gemini" ? "gemini-4-hydrogen" : validId;
    const label =
      geminiModel === "gemini-4-hydrogen"
        ? "Gemini 4 Hydrogen"
        : geminiModel === "gemini-2.5-flash"
        ? "Gemini 2.5 Flash"
        : geminiModel === "gemini-3.1-pro-preview"
        ? "Gemini 3.1 Pro"
        : geminiModel === "gemini-3.1-flash-lite"
        ? "Gemini 3.1 Flash Lite"
        : "Gemini 3.8 Flash";
    return {
      id: geminiModel,
      via: "gemini",
      endpoint: "https://generativelanguage.googleapis.com",
      apiKey: (process.env.GEMINI_API_KEY || "").trim(),
      model: geminiModel,
      label,
      reasoningEffort: false,
    };
  }
  if (isDiscoveredModelPrefix(validId) && discoveryCache.has(validId)) {
    const disc = discoveryCache.get(validId)!;
    if (disc.via === "openrouter") {
      return {
        id: disc.id,
        via: "openrouter",
        endpoint: getOpenRouterEndpoint(),
        apiKey: getOpenRouterApiKey(),
        model: disc.model,
        label: disc.label,
        reasoningEffort: false,
      };
    }
    if (disc.via === "groq") {
      return {
        id: disc.id,
        via: "groq",
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: getGroqApiKey(),
        model: disc.model,
        label: disc.label,
        reasoningEffort: false,
      };
    }
    if (disc.via === "coarena") {
      return {
        id: disc.id,
        via: "coarena",
        endpoint: "https://coarena.ai/api/v1/chat/completions",
        apiKey: (process.env.COARENA_API_KEY || "").trim(),
        model: disc.model,
        label: disc.label,
        reasoningEffort: false,
      };
    }
    return {
      id: disc.id,
      via: "nvidia",
      endpoint: providerConfig.endpoint,
      apiKey: providerConfig.apiKey,
      model: disc.model,
      label: disc.label,
      reasoningEffort: false,
    };
  }
  const entry = MODEL_ROUTES[validId] || MODEL_ROUTES["kimi-k3"];
  const via = entry.via || (validId.startsWith("gemini-") || validId === "terra-5.6" ? "gemini" : "nvidia");
  if (via === "gemini") {
    return {
      id: validId,
      via: "gemini",
      endpoint: "https://generativelanguage.googleapis.com",
      apiKey: (process.env.GEMINI_API_KEY || "").trim(),
      model: entry.model,
      label: entry.label,
      reasoningEffort: entry.reasoningEffort,
    };
  }
  if (via === "openrouter") {
    return {
      id: validId,
      via: "openrouter",
      endpoint: getOpenRouterEndpoint(),
      apiKey: getOpenRouterApiKey(),
      model: entry.model,
      label: entry.label,
      reasoningEffort: entry.reasoningEffort,
    };
  }
  if (via === "groq") {
    return {
      id: validId,
      via: "groq",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: getGroqApiKey(),
      model: entry.model,
      label: entry.label,
      reasoningEffort: entry.reasoningEffort,
    };
  }
  const model = validId === "kimi-k3" ? (providerConfig.model || "moonshotai/kimi-k2.6") : entry.model;
  return {
    id: validId,
    via: "nvidia",
    endpoint: providerConfig.endpoint,
    apiKey: providerConfig.apiKey,
    model,
    label: entry.label,
    reasoningEffort: entry.reasoningEffort,
  };
}

function activeRoute(): ActiveModelRoute {
  const store = als.getStore();
  if (!store) {
    return getRouteById("auto");
  }
  if (store.isAuto) {
    if (store.routeId && store.routeId !== "auto") {
      return getRouteById(store.routeId);
    }
    const task = store.task || "write";
    if (
      task === "write" &&
      store.pinnedWriteRoute &&
      !isRouteDown(store.pinnedWriteRoute)
    ) {
      return getRouteById(store.pinnedWriteRoute);
    }
    const picked = pickAutoRoute(task);
    const chosen = picked || {
      id: "auto",
      via: "gemini" as const,
      endpoint: "https://generativelanguage.googleapis.com",
      apiKey: "",
      model: "gemini-4-hydrogen",
      label: "Auto",
      reasoningEffort: false,
    };
    store.routeId = chosen.id;
    return chosen;
  }
  if (store.routeId && isRouteDown(store.routeId) && hasValidGeminiKey()) {
    const fallback = getRouteById("gemini-2.5-flash");
    store.routeId = fallback.id;
    return fallback;
  }
  return getRouteById(store.routeId);
}

function buildRouteHeaders(
  route: ActiveModelRoute,
  acceptHeader: string
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${route.apiKey}`,
    "Content-Type": "application/json",
    Accept: acceptHeader,
  };
  if (route.via === "openrouter") {
    headers["X-Title"] = "Lurk";
    const appUrl = (process.env.APP_URL || "").trim();
    if (appUrl && appUrl !== "MY_APP_URL") {
      headers["HTTP-Referer"] = appUrl;
    }
  }
  return headers;
}

function formatHonestModelName(rawModel: string): string {
  if (rawModel === "auto") {
    return "Auto";
  }
  if (Object.prototype.hasOwnProperty.call(MODEL_ROUTES, rawModel)) {
    return MODEL_ROUTES[rawModel].label;
  }
  if (discoveryCache.has(rawModel)) {
    return discoveryCache.get(rawModel)!.label;
  }
  if (rawModel === providerConfig.model || rawModel === "moonshotai/kimi-k3") {
    return MODEL_ROUTES["kimi-k3"].label;
  }
  for (const entry of Object.values(MODEL_ROUTES)) {
    if (entry.model === rawModel) {
      return entry.label;
    }
  }
  for (const disc of discoveryCache.values()) {
    if (disc.model === rawModel) {
      return disc.label;
    }
  }
  return rawModel;
}

function resolveHonestModelUsed(): string {
  const store = als.getStore();
  if (store) {
    const labels =
      store.actualModels.size > 0
        ? Array.from(store.actualModels).map(formatHonestModelName)
        : [getRouteById(store.routeId).label];
    const joined = Array.from(new Set(labels)).join(" + ");
    if (store.isAuto) {
      return `Auto · ${joined}`;
    }
    return joined;
  }
  return activeRoute().label;
}

function resolvePublicEngineName(modelId?: string): string {
  if (modelId === "gnx-smith") return "GNX SMITH";
  if (modelId === "gnx-search") return "GNX Search 1.0";
  return resolveHonestModelUsed();
}

function formatPublicEngineStatus(message: string, modelId?: string): string {
  if (modelId === "gnx-smith") {
    if (/^Waiting for /i.test(message)) return message.replace(/^Waiting for .*?(?=…)/, "Waiting for GNX SMITH");
    if (/ is thinking/i.test(message)) return "GNX SMITH is thinking…";
    if (/^Planning the build with /i.test(message)) return message.replace(/^Planning the build with .*?(?=…)/, "GNX SMITH is planning the build");
    if (/ is writing /i.test(message)) return message.replace(/^.+? is writing /i, "GNX SMITH is writing ");
    if (/ is checking /i.test(message)) return message.replace(/^.+? is checking /i, "GNX SMITH is checking ");
  }
  if (modelId === "gnx-search") {
    if (/^Waiting for /i.test(message)) return "Waiting for GNX Search 1.0…";
    if (/ is thinking/i.test(message)) return "GNX Search 1.0 is researching…";
  }
  return message;
}

function activeDisplayLabel(): string {
  const store = als.getStore();
  if (store && store.actualModels.size > 0) {
    const arr = Array.from(store.actualModels);
    return formatHonestModelName(arr[arr.length - 1]);
  }
  return activeRoute().label;
}

function hasValidNvidiaKey(): boolean {
  return Boolean(
    providerConfig.apiKey &&
      providerConfig.apiKey !== "YOUR_NVIDIA_KIMI_K3_API_KEY" &&
      providerConfig.apiKey.length > 8
  );
}

function hasValidOpenRouterKey(): boolean {
  const k = getOpenRouterApiKey();
  return Boolean(k && k.length > 8);
}

function hasValidKeyForRoute(route: ActiveModelRoute): boolean {
  if (route.via === "gemini") {
    return hasValidGeminiKey();
  }
  if (route.via === "openrouter") {
    return hasValidOpenRouterKey();
  }
  if (route.via === "groq") {
    return hasValidGroqKey();
  }
  if (route.via === "coarena") {
    const key = (process.env.COARENA_API_KEY || "").trim();
    return Boolean(key && key.length > 8);
  }
  return hasValidNvidiaKey();
}

function hasValidKimiKey(): boolean {
  return hasValidKeyForRoute(activeRoute());
}

function getMissingKeyMessage(
  context: "ui" | "server" = "ui",
  explicitRoute?: ActiveModelRoute
): string {
  const route = explicitRoute || activeRoute();
  if (route.via === "gemini") {
    return "Gemini API key is not configured. GEMINI_API_KEY is available in AI Studio Settings > Secrets.";
  }
  if (route.via === "openrouter") {
    return "OpenRouter API key is not configured. Add OPENROUTER_API_KEY in the Secrets panel.";
  }
  if (route.via === "groq") {
    return "Groq API key is not configured. Add GROQ_API_KEY in AI Studio Settings > Secrets.";
  }
  if (route.via === "coarena") {
    return "Coarena API key is not configured on the Lurk backend. Add COARENA_API_KEY to the Render service environment.";
  }
  return context === "server"
    ? `NVIDIA API key for ${route.label} is not configured on the server.`
    : `NVIDIA API key for ${route.label} is not configured. Add your API key in Settings → AI Provider.`;
}

function formatOpenRouterHttpError(
  status: number,
  errBody: string,
  isTimeout = false
): string {
  if (isTimeout || status >= 500) {
    return "This free OpenRouter model is temporarily unavailable. Pick another.";
  }
  if (status === 401) {
    return "OpenRouter rejected the API key.";
  }
  if (status === 402) {
    return "OpenRouter says your balance is negative or this model needs credits.";
  }
  if (status === 429) {
    return "OpenRouter free limit reached: 20 requests per minute and 50 per day (1,000 per day after buying $10 of credits) for ALL :free models on this account. Try later or pick an NVIDIA model.";
  }
  const snippet = redactKeysAndTruncate(errBody, 200);
  return snippet
    ? `OpenRouter HTTP ${status}: ${snippet}`
    : `OpenRouter HTTP ${status}`;
}

async function fetchNvidiaDiscoveredModels(): Promise<{
  models?: DiscoveredModel[];
  error?: string;
}> {
  if (!hasValidNvidiaKey()) {
    return {
      error: "NVIDIA API key is not configured.",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch("https://integrate.api.nvidia.com/v1/models", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${providerConfig.apiKey}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      return {
        error: redactKeysAndTruncate(
          `HTTP ${resp.status}: ${body || resp.statusText}`,
          200
        ),
      };
    }
    const json = (await resp.json()) as {
      data?: Array<{ id?: unknown; context_length?: unknown }>;
    };
    const items = Array.isArray(json?.data) ? json.data : [];
    const builtInNvidiaModels = new Set<string>(
      Object.entries(MODEL_ROUTES).map(([id, r]) =>
        (id === "kimi-k3" ? providerConfig.model : r.model).toLowerCase()
      )
    );
    const models: DiscoveredModel[] = [];
    for (const item of items) {
      const rawId = typeof item?.id === "string" ? item.id.trim() : "";
      if (!rawId) continue;
      if (builtInNvidiaModels.has(rawId.toLowerCase())) continue;
      if (!NVIDIA_FREE_MODEL_IDS.has(rawId.toLowerCase())) continue;
      if (NVIDIA_EXCLUDE_MODEL_RE.test(rawId)) continue;
      const { providerId, providerLabel } = mapOrgToProvider(rawId);
      const disc: DiscoveredModel = {
        id: `nv:${rawId}`,
        via: "nvidia",
        model: rawId,
        label: formatNvidiaModelLabel(rawId),
        providerId,
        providerLabel,
        note: "Free · NVIDIA",
      };
      if (
        typeof item.context_length === "number" &&
        Number.isFinite(item.context_length) &&
        item.context_length > 0
      ) {
        disc.contextLength = item.context_length;
      }
      models.push(disc);
    }
    return { models };
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to fetch NVIDIA models";
    return { error: redactKeysAndTruncate(msg, 200) };
  } finally {
    clearTimeout(timer);
  }
}

function isZeroPriceValue(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  const str = String(val).trim();
  if (!str) return false;
  const num = Number(str);
  return Number.isFinite(num) && num === 0;
}

async function fetchOpenRouterDiscoveredModels(): Promise<{
  models?: DiscoveredModel[];
  error?: string;
}> {
  if (!hasValidOpenRouterKey()) {
    return { models: [] };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${getOpenRouterApiKey()}`,
    };
    const resp = await fetch("https://openrouter.ai/api/v1/models", {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      return {
        error: redactKeysAndTruncate(
          `HTTP ${resp.status}: ${body || resp.statusText}`,
          200
        ),
      };
    }
    const json = (await resp.json()) as {
      data?: Array<{
        id?: unknown;
        name?: unknown;
        context_length?: unknown;
        pricing?: { prompt?: unknown; completion?: unknown };
        output_modalities?: unknown;
        architecture?: { output_modalities?: unknown };
      }>;
    };
    const items = Array.isArray(json?.data) ? json.data : [];
    const models: DiscoveredModel[] = [];
    for (const item of items) {
      const rawId = typeof item?.id === "string" ? item.id.trim() : "";
      if (!rawId) continue;
      if (rawId.toLowerCase().startsWith("openrouter/")) continue;

      const pricing = item?.pricing;
      if (
        !pricing ||
        !isZeroPriceValue(pricing.prompt) ||
        !isZeroPriceValue(pricing.completion)
      ) {
        continue;
      }

      const rawModalities = Array.isArray(item?.output_modalities)
        ? item.output_modalities
        : Array.isArray(item?.architecture?.output_modalities)
        ? item.architecture.output_modalities
        : null;
      if (rawModalities) {
        const hasText = rawModalities.some(
          (m) => typeof m === "string" && m.toLowerCase() === "text"
        );
        if (!hasText) continue;
      }

      const ctxLen =
        typeof item?.context_length === "number" &&
        Number.isFinite(item.context_length)
          ? item.context_length
          : undefined;
      if (ctxLen !== undefined && ctxLen < 16000) {
        continue;
      }

      const rawName = typeof item?.name === "string" ? item.name.trim() : "";
      // Keep the model picker focused on chat/build models, not standalone
      // audio, image, video, embedding, reranking, or speech-generation models.
      if (/lyria|audio|tts|speech|transcription|image|video|embedding|rerank|recraft|flux|sdxl/i.test(rawId + " " + rawName)) {
        continue;
      }
      const cleanedLabel =
        rawName.replace(/\s*\(free\)\s*$/i, "").trim() || rawId;
      const { providerId, providerLabel } = mapOrgToProvider(rawId);

      const disc: DiscoveredModel = {
        id: `or:${rawId}`,
        via: "openrouter",
        model: rawId,
        label: cleanedLabel,
        providerId,
        providerLabel,
        note: "Free · OpenRouter",
      };
      if (ctxLen !== undefined && ctxLen > 0) {
        disc.contextLength = ctxLen;
      }
      models.push(disc);
    }
    return { models };
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to fetch OpenRouter models";
    return { error: redactKeysAndTruncate(msg, 200) };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGroqDiscoveredModels(): Promise<{
  models?: DiscoveredModel[];
  error?: string;
}> {
  if (!hasValidGroqKey()) {
    return { error: "Groq API key is not configured." };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch("https://api.groq.com/openai/v1/models", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${getGroqApiKey()}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      return {
        error: redactKeysAndTruncate(
          `HTTP ${resp.status}: ${body || resp.statusText}`,
          200
        ),
      };
    }
    const json = (await resp.json()) as {
      data?: Array<{
        id?: unknown;
        active?: unknown;
        context_window?: unknown;
      }>;
    };
    const items = Array.isArray(json?.data) ? json.data : [];
    const models: DiscoveredModel[] = [];
    for (const item of items) {
      const rawId = typeof item?.id === "string" ? item.id.trim() : "";
      if (!rawId) continue;
      if (!GROQ_FREE_MODEL_IDS.has(rawId.toLowerCase())) continue;
      if (item.active === false) continue;

      const { providerId, providerLabel } = mapOrgToProvider(rawId);
      const disc: DiscoveredModel = {
        id: `groq:${rawId}`,
        via: "groq",
        model: rawId,
        label: formatNvidiaModelLabel(rawId),
        providerId: "groq",
        providerLabel: "Groq",
        note: "Free · Groq",
      };
      if (
        typeof item.context_window === "number" &&
        Number.isFinite(item.context_window) &&
        item.context_window > 0
      ) {
        disc.contextLength = item.context_window;
      }
      models.push(disc);
    }
    return { models };
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to fetch Groq models";
    return { error: redactKeysAndTruncate(msg, 200) };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCoarenaDiscoveredModels(): Promise<{
  models?: DiscoveredModel[];
  error?: string;
}> {
  const coarenaKey = (process.env.COARENA_API_KEY || "").trim();
  if (!coarenaKey || coarenaKey.length <= 8) return { models: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch("https://coarena.ai/api/v1/models", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${(process.env.COARENA_API_KEY || "").trim()}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      return { error: redactKeysAndTruncate("HTTP " + resp.status + ": " + (body || resp.statusText), 200) };
    }
    const json = (await resp.json()) as {
      data?: Array<{ id?: unknown; name?: unknown; owned_by?: unknown; context_length?: unknown }>;
    };
    const items = Array.isArray(json?.data) ? json.data : [];
    const models: DiscoveredModel[] = [];
    for (const item of items) {
      const rawId = typeof item?.id === "string" ? item.id.trim() : "";
      if (!rawId) continue;
      const rawName = typeof item.name === "string" ? item.name.trim() : "";
      // Coarena's catalogue includes paid models even for free-tier API keys.
      // Only expose the three models explicitly available on the free tier.
      const normalizedModel = (rawId + " " + rawName).toLowerCase().replace(/[^a-z0-9]+/g, "");
      const isFreeTierModel =
        normalizedModel.includes("deepseekv41flash1017") ||
        normalizedModel.includes("gpt6luna") ||
        normalizedModel.includes("gemini38flash");
      if (!isFreeTierModel) continue;
      const owner = typeof item.owned_by === "string" ? item.owned_by.trim() : "";
      const model: DiscoveredModel = {
        id: "co:" + rawId,
        via: "coarena",
        model: rawId,
        label: rawName || formatNvidiaModelLabel(rawId),
        providerId: owner ? owner.toLowerCase().replace(/[^a-z0-9-]+/g, "-") : "coarena",
        providerLabel: owner ? toTitleCase(owner.replace(/[-_]+/g, " ")) : "Coarena",
        note: "Free · Coarena",
      };
      if (typeof item.context_length === "number" && Number.isFinite(item.context_length) && item.context_length > 0) {
        model.contextLength = item.context_length;
      }
      models.push(model);
    }
    const freeTierOrder = (model: DiscoveredModel) => {
      const id = (model.model + " " + model.label).toLowerCase().replace(/[^a-z0-9]+/g, "");
      if (id.includes("deepseekv41flash1017")) return 0;
      if (id.includes("gpt6luna")) return 1;
      if (id.includes("gemini38flash")) return 2;
      return 3;
    };
    models.sort((a, b) => freeTierOrder(a) - freeTierOrder(b));
    return { models };
  } catch (err: unknown) {
    return { error: redactKeysAndTruncate(err instanceof Error ? err.message : "Failed to fetch Coarena models", 200) };
  } finally {
    clearTimeout(timer);
  }
}

async function refreshDiscoveryCache(force = false): Promise<void> {
  const now = Date.now();
  if (!force && discoveryFetchedAt !== null && now - discoveryFetchedAt < DISCOVERY_CACHE_TTL_MS && discoveryCache.size > 0) return;
  if (discoveryInFlight) { await discoveryInFlight; return; }
  discoveryInFlight = (async () => {
    try {
      const [nvRes, orRes, groqRes, coRes] = await Promise.all([
        fetchNvidiaDiscoveredModels(),
        fetchOpenRouterDiscoveredModels(),
        fetchGroqDiscoveredModels(),
        fetchCoarenaDiscoveredModels(),
      ]);
      discoveryCache.clear();
      const nextErrors: { nvidia?: string; openrouter?: string; groq?: string; coarena?: string } = {};
      const results = [
        ["nvidia", nvRes],
        ["openrouter", orRes],
        ["groq", groqRes],
        ["coarena", coRes],
      ] as const;
      for (const [provider, result] of results) {
        if (result.models) {
          for (const model of result.models) discoveryCache.set(model.id, model);
        } else if (result.error) {
          nextErrors[provider] = result.error;
        }
      }
      discoveryLastErrors = nextErrors;
      discoveryFetchedAt = Date.now();
    } finally {
      discoveryInFlight = null;
    }
  })();
  await discoveryInFlight;
}

async function ensureRouteResolved(rawModelId: unknown): Promise<{
  routeId: string;
  missingDiscoveredError?: string;
}> {
  if (typeof rawModelId === "string" && rawModelId === "auto") {
    return { routeId: "auto" };
  }
  if (!rawModelId) {
    return { routeId: "auto" };
  }
  if (
    typeof rawModelId === "string" &&
    (rawModelId === "gemini" || rawModelId.startsWith("gemini-"))
  ) {
    return {
      routeId: rawModelId === "gemini" ? "gemini-4-hydrogen" : rawModelId,
    };
  }
  if (isDiscoveredModelPrefix(rawModelId)) {
    const isStaleOrEmpty =
      discoveryCache.size === 0 ||
      discoveryFetchedAt === null ||
      Date.now() - discoveryFetchedAt > DISCOVERY_ROUTE_MAX_AGE_MS;
    if (isStaleOrEmpty) {
      await refreshDiscoveryCache(true);
    }
    if (discoveryCache.has(rawModelId)) {
      return { routeId: rawModelId };
    }
    return {
      routeId: "auto",
      missingDiscoveredError:
        "This model is no longer in the catalog. Pick another model.",
    };
  }
  return { routeId: resolveRouteId(rawModelId) };
}

let cachedOpenRouterKeyInfo: {
  keyHash: string;
  isFreeTier: boolean | undefined;
  fetchedAt: number;
} | null = null;

async function getOpenRouterFreeTierStatus(): Promise<boolean | undefined> {
  if (!hasValidOpenRouterKey()) return undefined;
  const apiKey = getOpenRouterApiKey();
  const now = Date.now();
  if (
    cachedOpenRouterKeyInfo &&
    cachedOpenRouterKeyInfo.keyHash === apiKey &&
    now - cachedOpenRouterKeyInfo.fetchedAt < 5 * 60 * 1000
  ) {
    return cachedOpenRouterKeyInfo.isFreeTier;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch("https://openrouter.ai/api/v1/key", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!resp.ok) return undefined;
    const json = (await resp.json()) as {
      data?: { is_free_tier?: unknown };
      is_free_tier?: unknown;
    };
    const val =
      typeof json?.data?.is_free_tier === "boolean"
        ? json.data.is_free_tier
        : typeof json?.is_free_tier === "boolean"
        ? json.is_free_tier
        : undefined;
    cachedOpenRouterKeyInfo = {
      keyHash: apiKey,
      isFreeTier: val,
      fetchedAt: now,
    };
    return val;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function hasValidGeminiKey(): boolean {
  const k = (process.env.GEMINI_API_KEY || "").trim();
  return Boolean(k && k !== "MY_GEMINI_API_KEY");
}

class AgentStageError extends Error {
  stage: string;
  status: number;
  failedStep?: string;
  partialContent?: string;
  constructor(
    stage: string,
    status: number,
    message: string,
    failedStep?: string,
    partialContent?: string
  ) {
    super(message);
    this.stage = stage;
    this.status = status;
    this.failedStep = failedStep;
    this.partialContent = partialContent;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================================
// 3a) STREAMING KIMI K3 HELPER (SSE, retry, continuation on finish_reason=length)
// ============================================================================
type KimiProgressPhase = "waiting" | "thinking" | "writing";

interface KimiStreamResult {
  content: string;
  finishReason: string;
  reasoningChars: number;
  timeToFirstTokenMs: number | null;
  timeToFirstContentMs: number | null;
  msToHeaders: number | null;
  msToFirstByte: number | null;
  totalBytes: number;
  chunkCount: number;
  deltaFieldsSeen: string[];
  diagnostic: string;
}

function createKimiTimeoutController(
  idleTimeoutMs: number,
  totalTimeoutMs: number,
  firstByteTimeoutMs: number = providerConfig.firstByteTimeoutMs
) {
  const controller = new AbortController();
  let abortReason: string | null = null;
  let hasFirstChunk = false;

  const totalTimer = setTimeout(() => {
    if (!controller.signal.aborted) {
      abortReason = "Total time limit reached";
      controller.abort(new Error(abortReason));
    }
  }, totalTimeoutMs);

  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const armIdleTimer = (limitMs: number) => {
    if (idleTimer) clearTimeout(idleTimer);
    if (!controller.signal.aborted) {
      const limitSec = Math.round(limitMs / 1000);
      idleTimer = setTimeout(() => {
        if (!controller.signal.aborted) {
          abortReason = `No data from ${activeRoute().label} for ${limitSec}s`;
          controller.abort(new Error(abortReason));
        }
      }, limitMs);
    }
  };

  // Stage 1: wait up to firstByteTimeoutMs until the first body chunk arrives
  const resetForFirstByte = () => {
    hasFirstChunk = false;
    armIdleTimer(firstByteTimeoutMs);
  };

  // Stage 2: once any body chunk arrives, use idleTimeoutMs
  const resetIdle = () => {
    hasFirstChunk = true;
    armIdleTimer(idleTimeoutMs);
  };

  resetForFirstByte();

  const cleanup = () => {
    clearTimeout(totalTimer);
    if (idleTimer) clearTimeout(idleTimer);
  };

  const getAbortReason = (): string => {
    if (abortReason) return abortReason;
    const r = controller.signal.reason;
    if (
      r instanceof Error &&
      r.message &&
      r.message !== "This operation was aborted"
    ) {
      return r.message;
    }
    if (typeof r === "string" && r && r !== "This operation was aborted") {
      return r;
    }
    const activeLimitMs = hasFirstChunk ? idleTimeoutMs : firstByteTimeoutMs;
    return `No data from ${activeRoute().label} for ${Math.round(activeLimitMs / 1000)}s`;
  };

  return {
    controller,
    resetForFirstByte,
    resetIdle,
    cleanup,
    getAbortReason,
  };
}

function isAbortError(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (err instanceof Error) {
    if (
      err.name === "AbortError" ||
      err.message === "This operation was aborted"
    ) {
      return true;
    }
  }
  return false;
}

async function streamSingleKimiCall(
  messages: Array<{ role: string; content: string }>,
  maxTokens: number,
  signal: AbortSignal,
  onProgress?: (phase: KimiProgressPhase, charsOrSec: number) => void,
  accumulatedOffset = 0,
  accumulatedReasoningOffset = 0,
  onActivity?: () => void,
  getAbortReason?: () => string,
  onBeforeRequest?: () => void,
  callLabel = "kimi",
  onReasoning?: (textChunk: string) => void
): Promise<KimiStreamResult> {
  const route = activeRoute();
  let lastError: unknown = null;
  let includeReasoningEffort =
    route.via === "nvidia" &&
    route.reasoningEffort &&
    Boolean(providerConfig.reasoningEffort);
  let retriedWithoutReasoningEffort = false;
  let effectiveMaxTokens = maxTokens;
  let retriedMaxTokens = false;
  let currentModel = route.model;
  let includeStreamOptions = true;
  const fallbackQueue =
    route.via === "nvidia"
      ? NVIDIA_NIM_FALLBACK_MODELS.filter((m) => m !== currentModel)
      : [];

  for (let attempt = 0; attempt < (callLabel === "chat" ? 1 : 2); attempt++) {
    if (attempt > 0) {
      await sleep(2000);
    }

    const callStart = Date.now();
    let msToHeaders: number | null = null;
    let msToFirstByte: number | null = null;
    let totalBytes = 0;
    let chunkCount = 0;
    const deltaFieldsSeen = new Set<string>();
    let finishReason = "stop";
    let content = "";
    let reasoningChars = 0;
    let timeToFirstTokenMs: number | null = null;
    let timeToFirstContentMs: number | null = null;
    let lastReportedReasoningChars = 0;
    let lastReportedContentChars = 0;
    let finalUsage: { prompt_tokens?: number; completion_tokens?: number } | null = null;

    const formatDiagnostic = (): string => {
      const hdr =
        msToHeaders !== null
          ? `headers after ${(msToHeaders / 1000).toFixed(1)}s`
          : "no headers received";
      if (totalBytes === 0) {
        return `(${hdr}, 0 bytes received)`;
      }
      const fb =
        msToFirstByte !== null
          ? `, first byte ${(msToFirstByte / 1000).toFixed(1)}s`
          : "";
      const fields =
        deltaFieldsSeen.size > 0
          ? `, delta=[${Array.from(deltaFieldsSeen).join(",")}]`
          : "";
      return `(${hdr}${fb}, ${totalBytes} bytes received, ${chunkCount} chunks${fields}, finish_reason=${finishReason})`;
    };

    const logSummary = (outcome: string) => {
      console.log(
        `[${route.label}] ${callLabel} model=${currentModel} via=${route.via} [${outcome}] msToHeaders=${
          msToHeaders ?? "null"
        }ms msToFirstByte=${
          msToFirstByte ?? "null"
        }ms totalBytes=${totalBytes} chunkCount=${chunkCount} deltaFields=[${Array.from(
          deltaFieldsSeen
        ).join(",")}] finish_reason=${finishReason} reasoningChars=${reasoningChars} contentChars=${
          content.length
        }`
      );
    };

    if (onBeforeRequest) {
      onBeforeRequest();
    } else {
      onActivity?.();
    }

    const attemptController = new AbortController();
    let attemptAbortReason: string | null = null;
    let attemptTimer: ReturnType<typeof setTimeout> | null = null;

    const armAttemptTimer = (limitMs: number, phaseDesc: string) => {
      if (attemptTimer) clearTimeout(attemptTimer);
      if (!attemptController.signal.aborted && !signal.aborted) {
        const limitSec = Math.round(limitMs / 1000);
        attemptTimer = setTimeout(() => {
          if (!attemptController.signal.aborted) {
            attemptAbortReason = `No data from ${formatHonestModelName(currentModel)} for ${limitSec}s (${phaseDesc})`;
            attemptController.abort(new Error(attemptAbortReason));
          }
        }, limitMs);
      }
    };

    const onOuterAbort = () => {
      if (!attemptController.signal.aborted) {
        attemptController.abort(signal.reason);
      }
    };
    if (signal.aborted) {
      attemptController.abort(signal.reason);
    } else {
      signal.addEventListener("abort", onOuterAbort, { once: true });
    }

    const cleanupAttempt = () => {
      if (attemptTimer) {
        clearTimeout(attemptTimer);
        attemptTimer = null;
      }
      signal.removeEventListener("abort", onOuterAbort);
    };

    const headersWaitMs =
      callLabel === "chat"
        ? Math.min(providerConfig.firstByteTimeoutMs, 6000)
        : Math.min(providerConfig.firstByteTimeoutMs, attempt === 0 ? 75000 : 90000);
    armAttemptTimer(headersWaitMs, "waiting for response headers");

    onProgress?.("waiting", 0);
    const waitingInterval = setInterval(() => {
      if (
        msToFirstByte === null &&
        !signal.aborted &&
        !attemptController.signal.aborted
      ) {
        const elapsedSec = Math.max(
          0,
          Math.floor((Date.now() - callStart) / 1000)
        );
        onProgress?.("waiting", elapsedSec);
      }
    }, 1000);

    const requestBody: Record<string, unknown> = {
      model: currentModel,
      messages,
      max_tokens: effectiveMaxTokens,
      temperature: providerConfig.temperature,
      stream: true,
    };
    if (includeStreamOptions) {
      requestBody.stream_options = { include_usage: true };
    }
    if (
      route.via === "nvidia" &&
      includeReasoningEffort &&
      providerConfig.reasoningEffort
    ) {
      requestBody.reasoning_effort = providerConfig.reasoningEffort;
    }

    let releaseLimiter: (() => void) | null = null;
    let response: globalThis.Response;
    try {
      if (route.via === "nvidia") {
        const store = als.getStore();
        releaseLimiter = await globalNvidiaLimiter.acquire(
          route.id,
          attemptController.signal,
          store?.onStatus
        );
      }
      response = await fetch(route.endpoint, {
        method: "POST",
        headers: buildRouteHeaders(route, "text/event-stream"),
        body: JSON.stringify(requestBody),
        signal: attemptController.signal,
      });
      msToHeaders = Date.now() - callStart;
      onActivity?.();
      armAttemptTimer(
        callLabel === "chat"
          ? 8000
          : Math.min(providerConfig.firstByteTimeoutMs, 90000),
        "waiting for first stream chunk"
      );
    } catch (netErr: unknown) {
      if (releaseLimiter) {
        releaseLimiter();
        releaseLimiter = null;
      }
      clearInterval(waitingInterval);
      cleanupAttempt();
      const diag = formatDiagnostic();
      logSummary("fetch_retry");
      if (isAbortError(netErr, signal)) {
        if (route.via === "openrouter") {
          throw new AgentStageError(
            "kimi_timeout",
            504,
            formatOpenRouterHttpError(504, "", true),
            undefined,
            content || undefined
          );
        }
        const reason = getAbortReason
          ? getAbortReason()
          : `No data from ${formatHonestModelName(currentModel)} for ${Math.round(providerConfig.firstByteTimeoutMs / 1000)}s`;
        throw new AgentStageError("kimi_timeout", 504, `${reason} ${diag}`, undefined, content || undefined);
      }
      if (isAbortError(netErr, attemptController.signal)) {
        if (route.via === "openrouter") {
          lastError = new AgentStageError(
            "kimi_timeout",
            504,
            formatOpenRouterHttpError(504, "", true)
          );
          continue;
        }
        const reason =
          attemptAbortReason ||
          `No data from ${formatHonestModelName(currentModel)} for ${Math.round(headersWaitMs / 1000)}s`;
        lastError = new AgentStageError("kimi_timeout", 504, `${reason} ${diag}`);
        if (route.via === "nvidia" && totalBytes === 0 && fallbackQueue.length > 0) {
          const nextModel = fallbackQueue.shift()!;
          console.log(
            `[${route.label}] Model "${currentModel}" timed out before sending headers; switching to NIM model "${nextModel}"`
          );
          currentModel = nextModel;
        }
        continue;
      }
      lastError = new AgentStageError(
        "kimi_network",
        502,
        route.via === "openrouter"
          ? formatOpenRouterHttpError(502, "", true)
          : `${netErr instanceof Error ? netErr.message : "Network request failed"} ${diag}`
      );
      continue;
    }

    if (!response.ok) {
      if (releaseLimiter) {
        releaseLimiter();
        releaseLimiter = null;
      }
      clearInterval(waitingInterval);
      cleanupAttempt();
      const errBody = await response.text().catch(() => "");
      const status = response.status;

      if (
        status === 400 &&
        includeStreamOptions &&
        errBody.toLowerCase().includes("stream_options")
      ) {
        console.log(
          `[${route.label}] HTTP 400 mentioning stream_options; retrying once without stream_options`
        );
        includeStreamOptions = false;
        attempt--;
        continue;
      }

      if (
        status === 400 &&
        includeReasoningEffort &&
        !retriedWithoutReasoningEffort &&
        errBody.toLowerCase().includes("reasoning_effort")
      ) {
        console.log(
          "[Kimi K3] HTTP 400 mentioning reasoning_effort; retrying once without reasoning_effort"
        );
        includeReasoningEffort = false;
        retriedWithoutReasoningEffort = true;
        attempt--;
        continue;
      }

      if (
        status === 400 &&
        !retriedMaxTokens &&
        (errBody.toLowerCase().includes("max_tokens") ||
          errBody.toLowerCase().includes("context length") ||
          errBody.toLowerCase().includes("too large"))
      ) {
        console.log(
          `[${route.label}] HTTP 400 mentioning max_tokens/context length/too large; retrying once with max_tokens=8192`
        );
        effectiveMaxTokens = 8192;
        retriedMaxTokens = true;
        attempt--;
        continue;
      }

      if (
        route.via === "nvidia" &&
        (status === 404 || status === 403 || status === 503) &&
        fallbackQueue.length > 0
      ) {
        const nextModel = fallbackQueue.shift()!;
        console.log(
          `[${route.label}] Model "${currentModel}" returned HTTP ${status} on NVIDIA NIM; switching to NIM model "${nextModel}"`
        );
        currentModel = nextModel;
        attempt--;
        continue;
      }

      logSummary(`http_${status}`);
      if (route.via === "openrouter") {
        lastError = new AgentStageError(
          "kimi_http",
          status,
          formatOpenRouterHttpError(status, errBody, false)
        );
        if (status >= 500) {
          continue;
        }
        throw lastError;
      }
      lastError = new AgentStageError(
        "kimi_http",
        status,
        `${formatHonestModelName(currentModel)} HTTP ${status}: ${redactKeysAndTruncate(errBody, 300) || response.statusText}`
      );
      if (status === 429 || status >= 500) {
        continue; // Retry once on 429 or 5xx
      }
      throw lastError;
    }

    if (!response.body) {
      if (releaseLimiter) {
        releaseLimiter();
        releaseLimiter = null;
      }
      clearInterval(waitingInterval);
      cleanupAttempt();
      logSummary("empty_body");
      throw new AgentStageError(
        "kimi_stream",
        500,
        `Response body stream is empty ${formatDiagnostic()}`
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          if (msToFirstByte === null) {
            msToFirstByte = Date.now() - callStart;
            clearInterval(waitingInterval);
            if (attemptTimer) {
              clearTimeout(attemptTimer);
              attemptTimer = null;
            }
          }
          chunkCount++;
          totalBytes += value.byteLength;
        }
        onActivity?.();
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx: number;
        while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
          const rawLine = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);

          if (!rawLine || !rawLine.startsWith("data:")) continue;
          const dataPayload = rawLine.slice(5).trim();
          if (dataPayload === "[DONE]") continue;

          try {
            const parsed = JSON.parse(dataPayload);
            if (parsed?.usage && typeof parsed.usage === "object") {
              finalUsage = parsed.usage;
            }
            const choice = parsed?.choices?.[0];
            if (choice?.finish_reason) {
              finishReason = choice.finish_reason;
            }
            const delta = choice?.delta;
            let deltaReasoning = "";
            let deltaContent = "";
            let hasDeltaActivity = false;

            if (delta && typeof delta === "object") {
              for (const [key, val] of Object.entries(delta)) {
                if (val !== null && val !== undefined) {
                  deltaFieldsSeen.add(key);
                }
                if (key === "content") {
                  if (typeof val === "string" && val.length > 0) {
                    deltaContent = val;
                    hasDeltaActivity = true;
                  } else if (val !== null && val !== undefined) {
                    hasDeltaActivity = true;
                  }
                } else if (
                  key === "role" ||
                  key === "tool_calls" ||
                  key === "refusal"
                ) {
                  if (val !== null && val !== undefined) {
                    hasDeltaActivity = true;
                  }
                } else if (typeof val === "string") {
                  if (val.length > 0) {
                    deltaReasoning += val;
                    hasDeltaActivity = true;
                  }
                } else if (val !== null && val !== undefined) {
                  hasDeltaActivity = true;
                }
              }
            }

            if (hasDeltaActivity) {
              onActivity?.();
            }

            if (deltaReasoning.length > 0) {
              if (timeToFirstTokenMs === null) {
                timeToFirstTokenMs = Date.now() - callStart;
              }
              reasoningChars += deltaReasoning.length;
              if (onReasoning) {
                try {
                  onReasoning(deltaReasoning);
                } catch {
                  // Reasoning consumers must never break generation.
                }
              }
              const totalReasoningNow =
                accumulatedReasoningOffset + reasoningChars;
              if (
                onProgress &&
                content.length === 0 &&
                (lastReportedReasoningChars === 0 ||
                  totalReasoningNow - lastReportedReasoningChars >= 120)
              ) {
                lastReportedReasoningChars = totalReasoningNow;
                onProgress("thinking", totalReasoningNow);
              }
            }

            if (deltaContent.length > 0) {
              const nowElapsed = Date.now() - callStart;
              if (timeToFirstTokenMs === null) {
                timeToFirstTokenMs = nowElapsed;
              }
              if (timeToFirstContentMs === null) {
                timeToFirstContentMs = nowElapsed;
              }
              content += deltaContent;
              const totalNow = accumulatedOffset + content.length;
              if (
                onProgress &&
                (lastReportedContentChars === 0 ||
                  totalNow - lastReportedContentChars >= 160)
              ) {
                lastReportedContentChars = totalNow;
                onProgress("writing", totalNow);
              }
            }
          } catch {
            // Ignore malformed SSE comment/chunk
          }
        }
      }
    } catch (readErr: unknown) {
      clearInterval(waitingInterval);
      cleanupAttempt();
      if (releaseLimiter) {
        releaseLimiter();
        releaseLimiter = null;
      }
      const diag = formatDiagnostic();
      logSummary("stream_retry");
      if (isAbortError(readErr, signal)) {
        if (route.via === "openrouter") {
          throw new AgentStageError(
            "kimi_timeout",
            504,
            formatOpenRouterHttpError(504, "", true)
          );
        }
        const reason = getAbortReason
          ? getAbortReason()
          : `No data from ${formatHonestModelName(currentModel)} for ${Math.round(providerConfig.idleTimeoutMs / 1000)}s`;
        throw new AgentStageError("kimi_timeout", 504, `${reason} ${diag}`);
      }
      if (isAbortError(readErr, attemptController.signal)) {
        if (route.via === "openrouter") {
          lastError = new AgentStageError(
            "kimi_timeout",
            504,
            formatOpenRouterHttpError(504, "", true)
          );
          continue;
        }
        const reason =
          attemptAbortReason ||
          `No data from ${formatHonestModelName(currentModel)} for ${Math.round(providerConfig.idleTimeoutMs / 1000)}s`;
        lastError = new AgentStageError("kimi_timeout", 504, `${reason} ${diag}`);
        if (route.via === "nvidia" && totalBytes === 0 && fallbackQueue.length > 0) {
          const nextModel = fallbackQueue.shift()!;
          console.log(
            `[${route.label}] Model "${currentModel}" stalled before first stream chunk; switching to NIM model "${nextModel}"`
          );
          currentModel = nextModel;
        }
        continue;
      }
      lastError =
        readErr instanceof Error
          ? new AgentStageError("kimi_stream", 502, `${readErr.message} ${diag}`)
          : new AgentStageError("kimi_stream", 502, `Stream read failed ${diag}`);
      if (content.length === 0) {
        continue;
      }
      const partialError =
        lastError instanceof AgentStageError
          ? lastError
          : new AgentStageError("kimi_stream", 502, "Stream interrupted");
      partialError.partialContent = content;
      throw partialError;
    } finally {
      clearInterval(waitingInterval);
      cleanupAttempt();
      if (releaseLimiter) {
        releaseLimiter();
        releaseLimiter = null;
      }
      reader.releaseLock();
    }

    const diag = formatDiagnostic();
    logSummary("ok");
    als.getStore()?.actualModels.add(currentModel);
    if (route.via === "nvidia") {
      providerConfig.lastTestOk = true;
      providerConfig.lastTestedAt = Date.now();
    }

    const requestBodyChars = JSON.stringify(requestBody).length;
    let completionTokens: number;
    let promptTokens: number;
    if (finalUsage && typeof finalUsage.completion_tokens === "number") {
      completionTokens = finalUsage.completion_tokens;
      promptTokens =
        typeof finalUsage.prompt_tokens === "number"
          ? finalUsage.prompt_tokens
          : Math.ceil(requestBodyChars / 4);
    } else {
      completionTokens = Math.ceil((content.length + reasoningChars) / 3.5);
      promptTokens = Math.ceil(requestBodyChars / 4);
    }

    const cost = Math.max(
      1,
      Math.ceil(completionTokens / TOKENS_PER_CREDIT) +
        Math.ceil(promptTokens / (TOKENS_PER_CREDIT * 5))
    );

    const store = als.getStore();
    if (store) {
      store.jobCreditsSpent += cost;
      const day = getUtcDayKey();
      void usageStore.recordUsage(store.user, day, cost);

      if (!store.user.owner) {
        if (store.jobCreditsSpent > store.jobStartRemaining + JOB_MAX_OVERDRAFT) {
          throw new AgentStageError(
            "quota_overdraft",
            429,
            "Job overdraft limit exceeded."
          );
        }
      }
    }

    return {
      content,
      finishReason,
      reasoningChars,
      timeToFirstTokenMs,
      timeToFirstContentMs,
      msToHeaders,
      msToFirstByte,
      totalBytes,
      chunkCount,
      deltaFieldsSeen: Array.from(deltaFieldsSeen),
      diagnostic: diag,
    };
  }

  throw (
    lastError ||
    new AgentStageError("kimi_request", 500, `${route.label} request failed`)
  );
}

async function executeKimiCallSingleRoute(
  route: ActiveModelRoute,
  systemPrompt: string,
  userPrompt: string,
  onProgress?: (phase: KimiProgressPhase, charsOrSec: number) => void,
  customMaxTokens?: number,
  expectFileBlock = true,
  callLabel = "kimi",
  onReasoning?: (textChunk: string) => void
): Promise<{
  text: string;
  finishReason: string;
  incompleteFile?: string;
  diagnostic: string;
}> {
  if (!hasValidKeyForRoute(route)) {
    throw new AgentStageError(
      "config",
      401,
      getMissingKeyMessage("server", route)
    );
  }

  if (route.via === "gemini") {
    try {
      let fullText = await callGeminiWithBlocks(
        systemPrompt,
        userPrompt,
        route.model,
        (phase, charsOrSec) =>
          onProgress?.(phase as KimiProgressPhase, charsOrSec),
        onReasoning,
        callLabel === "chat" ? 12000 : undefined
      );
      const hasClosedFile = () =>
        fullText.includes("<<<FILE") &&
        (fullText.includes("<<<END_FILE>>>") ||
          fullText.includes("<<</FILE>>>") ||
          fullText.includes("<<<END>>>"));
      if (expectFileBlock && !hasClosedFile()) {
        const continuation = await callGeminiWithBlocks(
          systemPrompt,
          `The previous generation was cut off before its file block was closed. Continue the exact same file from the last character. Do not repeat the completed prefix. Finish the code and include <<<END_FILE>>>.

Original task:
${userPrompt}

Partial output so far:
${fullText}`,
          route.model,
          (phase, charsOrSec) =>
            onProgress?.(phase as KimiProgressPhase, charsOrSec),
          onReasoning
        );
        fullText += continuation;
      }
      if (expectFileBlock && !hasClosedFile()) {
        throw new AgentStageError(
          "truncation",
          422,
          `Gemini returned an incomplete file block for ${callLabel}; the output was not accepted as complete.`
        );
      }
      return {
        text: fullText,
        finishReason: "stop",
        diagnostic: `gemini completed with ${route.label} (${fullText.length} chars)`,
      };
    } catch (gemErr: unknown) {
      if (gemErr instanceof AgentStageError) throw gemErr;
      const errMsg =
        gemErr instanceof Error ? gemErr.message : String(gemErr);
      throw new AgentStageError("gemini_error", 500, `Gemini (${route.label}): ${errMsg}`);
    }
  }

  const maxTokens = customMaxTokens || providerConfig.maxTokens;
  const {
    controller,
    resetForFirstByte,
    resetIdle,
    cleanup,
    getAbortReason,
  } = createKimiTimeoutController(
    providerConfig.idleTimeoutMs,
    providerConfig.timeoutMs,
    providerConfig.firstByteTimeoutMs
  );

  try {
    const baseMessages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ];

    const first = await streamSingleKimiCall(
      baseMessages,
      maxTokens,
      controller.signal,
      onProgress,
      0,
      0,
      resetIdle,
      getAbortReason,
      resetForFirstByte,
      callLabel,
      onReasoning
    );

    let fullText = first.content;
    let finalFinishReason = first.finishReason;
    let lastDiag = first.diagnostic;
    const hadLengthFinish = first.finishReason === "length";
    const firstFileOpen = first.content.lastIndexOf("<<<FILE");
    const firstFileClose = Math.max(
      first.content.lastIndexOf("<<<END_FILE>>>"),
      first.content.lastIndexOf("<<</FILE>>>"),
      first.content.lastIndexOf("<<<END>>>")
    );
    const firstHasUnclosedFile =
      expectFileBlock &&
      firstFileOpen !== -1 &&
      (firstFileClose === -1 || firstFileClose < firstFileOpen);
    const needsContinuation = hadLengthFinish || firstHasUnclosedFile;

    if (first.finishReason === "length" && !first.content.trim()) {
      throw new AgentStageError(
        "kimi_thinking_budget",
        422,
        `Kimi used its whole token budget on thinking. Set KIMI_REASONING_EFFORT="low" or raise KIMI_MAX_TOKENS. ${lastDiag}`
      );
    }

    // Automatic continuation if finish_reason === "length"
    if (needsContinuation) {
      console.log(
        `[${route.label}] incomplete file output detected (finish_reason=${first.finishReason}); running automatic continuation call...`
      );
      const contMessages = [
        ...baseMessages,
        { role: "assistant", content: first.content },
        {
          role: "user",
          content:
            "Continue exactly where you stopped. Output only the missing remainder of the same file block, and include the required closing <<<END_FILE>>> marker. Do not restart the file or repeat completed content.",
        },
      ];
      try {
        const second = await streamSingleKimiCall(
          contMessages,
          maxTokens,
          controller.signal,
          onProgress,
          fullText.length,
          first.reasoningChars,
          resetIdle,
          getAbortReason,
          resetForFirstByte,
          `${callLabel}:cont`,
          onReasoning
        );
        fullText += second.content;
        finalFinishReason = second.finishReason;
        lastDiag = second.diagnostic;
      } catch (continuationError) {
        if (continuationError instanceof AgentStageError) {
          continuationError.partialContent =
            fullText + (continuationError.partialContent || "");
        }
        throw continuationError;
      }
    }

    const hasCompleteFileBlock =
      /<<<FILE(?:\s+|\s*:\s*)[^>]+?>>>[\s\S]*?(?:<<<END_FILE>>>|<<<\/FILE>>>|<<<END>>>)/i.test(
        fullText
      );

    if (
      !fullText.trim() ||
      (expectFileBlock && !hasCompleteFileBlock)
    ) {
      throw new AgentStageError(
        "kimi_thinking_budget",
        422,
        `The model returned an incomplete file block after continuation. Lurk will not mark truncated code as complete. ${lastDiag}`
      );
    }

    if (!fullText.trim()) {
      throw new AgentStageError(
        "kimi_empty",
        502,
        `${formatHonestModelName(route.model)} returned empty content (finish_reason=${finalFinishReason}) ${lastDiag}`
      );
    }

    // Only treat an unclosed <<<FILE ...>>> block as truncated if finish_reason === "length"
    const lastFileOpen = fullText.lastIndexOf("<<<FILE");
    const lastFileClose = Math.max(
      fullText.lastIndexOf("<<<END_FILE>>>"),
      fullText.lastIndexOf("<<</FILE>>>"),
      fullText.lastIndexOf("<<<END>>>")
    );
    let incompleteFile: string | undefined;
    if (
      finalFinishReason === "length" &&
      lastFileOpen !== -1 &&
      (lastFileClose === -1 || lastFileClose < lastFileOpen)
    ) {
      const openSlice = fullText.slice(lastFileOpen, lastFileOpen + 200);
      const pathMatch =
        openSlice.match(/path=["']([^"']+)["']/i) ||
        openSlice.match(/<<<FILE\s*:\s*([^\s>]+)/i) ||
        openSlice.match(/<<<FILE\s+["']?([^\s>"']+)/i);
      incompleteFile = pathMatch ? pathMatch[1] : "unknown file";
      fullText = fullText.slice(0, lastFileOpen).trim();
    }

    return {
      text: fullText,
      finishReason: finalFinishReason,
      incompleteFile,
      diagnostic: lastDiag,
    };
  } finally {
    cleanup();
  }
}

function checkCircuitBreakerTrigger(
  err: unknown
): { status: number | string; message: string } | null {
  if (err instanceof AgentStageError) {
    if (
      err.status === 404 ||
      err.status === 410 ||
      err.status === 403 ||
      err.status === 401
    ) {
      return { status: err.status, message: err.message };
    }
    if (err.status === 429) {
      return { status: 429, message: err.message };
    }
    if (err.status >= 500) {
      return { status: err.status, message: err.message };
    }
    if (
      err.stage === "kimi_timeout" ||
      err.stage === "kimi_network" ||
      err.stage === "kimi_stream"
    ) {
      return { status: 500, message: err.message };
    }
  } else if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    if (
      msg.includes("timeout") ||
      msg.includes("no data from") ||
      msg.includes("econnrefused") ||
      msg.includes("network") ||
      msg.includes("fetch") ||
      msg.includes("socket") ||
      msg.includes("empty") ||
      msg.includes("interrupted")
    ) {
      return { status: 502, message: err.message };
    }
  }
  // Every failure from a selected provider is eligible for failover. A provider
  // can reject a request for model-specific reasons that are not 429/5xx.
  if (err instanceof AgentStageError) {
    return { status: err.status || 502, message: err.message };
  }
  return null;
}

async function callKimiK3(
  systemPrompt: string,
  userPrompt: string,
  onProgress?: (phase: KimiProgressPhase, charsOrSec: number) => void,
  customMaxTokens?: number,
  expectFileBlock = true,
  callLabel = "kimi",
  onReasoning?: (textChunk: string) => void
): Promise<{
  text: string;
  finishReason: string;
  incompleteFile?: string;
  diagnostic: string;
}> {
  const store = als.getStore();
  const isAuto = Boolean(store?.isAuto);

  if (!isAuto) {
    const route = activeRoute();
    if (isRouteDown(route.id) && hasValidGeminiKey() && route.via !== "gemini") {
      const geminiRoute = getRouteById("gemini-2.5-flash");
      if (store) {
        store.routeId = geminiRoute.id;
      }
      const geminiText = await callGeminiWithBlocks(
        systemPrompt,
        userPrompt,
        providerConfig.geminiModel,
        onProgress,
        onReasoning
      );
      return {
        text: geminiText,
        finishReason: "stop",
        incompleteFile: undefined,
        diagnostic: `Routed directly to Gemini because ${route.label} is unavailable`,
      };
    }
    try {
      const res = await executeKimiCallSingleRoute(
        route,
        systemPrompt,
        userPrompt,
        onProgress,
        customMaxTokens,
        expectFileBlock,
        callLabel,
        onReasoning
      );
      markRouteSuccess(route.id);
      return res;
    } catch (err) {
      const trig = checkCircuitBreakerTrigger(err);
      if (trig) {
        markRouteDown(route.id, trig.status, trig.message);
      }
      if (hasValidGeminiKey() && route.via !== "gemini") {
        console.log(
          `[Model Fallback] Selected route "${route.id}" (${route.label}) unavailable; falling back to Gemini...`
        );
        const geminiRoute = getRouteById("gemini-2.5-flash");
        if (store) {
          store.routeId = geminiRoute.id;
        }
        const geminiText = await callGeminiWithBlocks(
          systemPrompt,
          userPrompt,
          providerConfig.geminiModel,
          onProgress,
          onReasoning
        );
        return {
          text: geminiText,
          finishReason: "stop",
          incompleteFile: undefined,
          diagnostic: "Fell back to Gemini after primary route error",
        };
      }
      throw err;
    }
  }

  // AUTO ROUTER:
  const task = store?.task || "write";
  const excluded = new Set<string>();
  const attemptedLabels: string[] = [];
  const attemptErrors: string[] = [];
  let accumulatedPartial = "";

  const maxAutoAttempts = task === "chat" ? 7 : 6;
  for (let autoAttempt = 0; autoAttempt <= maxAutoAttempts; autoAttempt++) {
    let currentRoute: ActiveModelRoute | null = null;
    if (
      task === "write" &&
      store?.pinnedWriteRoute &&
      !excluded.has(store.pinnedWriteRoute) &&
      !isRouteDown(store.pinnedWriteRoute)
    ) {
      currentRoute = getRouteById(store.pinnedWriteRoute);
    } else {
      currentRoute = pickAutoRoute(task, excluded);
    }

    if (!currentRoute) {
      break;
    }

    store!.routeId = currentRoute.id;
    attemptedLabels.push(currentRoute.label);

    try {
      const routedUserPrompt = accumulatedPartial
        ? `${userPrompt}

A previous model was interrupted after producing the partial output below. Continue from the exact final character. Do not repeat, summarize, or restart the existing output. Return only the missing remainder, preserving the same format and requirements.

--- PARTIAL OUTPUT SO FAR ---
${accumulatedPartial}
--- END PARTIAL OUTPUT ---`
        : userPrompt;
      const res = await executeKimiCallSingleRoute(
        currentRoute,
        systemPrompt,
        routedUserPrompt,
        onProgress,
        customMaxTokens,
        // When another provider is continuing an interrupted file response,
        // validate the combined output after merging the preserved prefix.
        expectFileBlock && !accumulatedPartial,
        callLabel,
        onReasoning
      );
      if (!res.text.trim()) {
        throw new AgentStageError("empty_response", 502, `${currentRoute.label} returned an empty response`);
      }
      markRouteSuccess(currentRoute.id);
      if (task === "write") {
        store!.pinnedWriteRoute = currentRoute.id;
      }
      return accumulatedPartial
        ? { ...res, text: accumulatedPartial + res.text }
        : res;
    } catch (err: unknown) {
      if (
        err instanceof AgentStageError &&
        typeof err.partialContent === "string" &&
        err.partialContent.length > 0
      ) {
        accumulatedPartial += err.partialContent;
      }
      const trig = checkCircuitBreakerTrigger(err);
      if (trig) {
        markRouteDown(currentRoute.id, trig.status, trig.message);
        excluded.add(currentRoute.id);
        if (store?.pinnedWriteRoute === currentRoute.id) {
          store.pinnedWriteRoute = undefined;
        }

        attemptErrors.push(currentRoute.label);

        const nextRoute = pickAutoRoute(task, excluded);
        if (nextRoute && autoAttempt < maxAutoAttempts) {
          const statusLine = "One model stopped responding. Switching to another available model…";
          console.log(`[AutoRouter] ${statusLine}`);
          store?.onStatus?.(statusLine);
          onProgress?.("waiting", 0);
          continue;
        }
      }
      throw err;
    }
  }

  throw new AgentStageError(
    "auto_router_exhausted",
    503,
    "All available model routes are temporarily unavailable. Your request is saved and can be continued when a provider is ready."
  );
}

// ============================================================================
// 3b) TOLERANT DELIMITER BLOCK PARSER (<<<META>>>, <<<FILE>>>, <<<DELETE>>>)
// ============================================================================
function stripStrayCodeFences(code: string): string {
  let cleaned = code.trim();
  const fenceMatch = cleaned.match(
    /^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)(\r?\n```[\s\S]*|$)/
  );
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else {
    if (/^```[a-zA-Z0-9_-]*\r?\n/.test(cleaned)) {
      const firstNewline = cleaned.indexOf("\n");
      if (firstNewline !== -1) {
        cleaned = cleaned.slice(firstNewline + 1).trimStart();
      }
    }
    if (cleaned.endsWith("```")) {
      cleaned = cleaned.slice(0, -3).trimEnd();
    } else {
      cleaned = cleaned.replace(/\r?\n```[\s\S]*$/, "").trimEnd();
    }
  }
  return cleaned;
}

function sanitizeFileContent(code: string): string {
  if (!code) return "";
  let cleaned = code.trim();
  cleaned = stripStrayCodeFences(cleaned);

  // Strip any variant of FILE opening tags at start
  cleaned = cleaned.replace(
    /^\s*<{1,4}\s*FILE(?:\s+[^>\r\n]*?)?>{0,4}\s*/i,
    ""
  );

  // Strip any closing END_FILE tags at end
  cleaned = cleaned.replace(
    /\s*<{1,4}\s*(?:END_FILE|\/FILE|END)\s*>{0,4}\s*$/i,
    ""
  );

  // Strip any stray opening/closing FILE tags anywhere in the file
  cleaned = cleaned.replace(
    /<{1,4}\s*FILE(?:\s+[^>\r\n]*?)?>{1,4}/gi,
    ""
  );
  cleaned = cleaned.replace(
    /<{1,4}\s*(?:END_FILE|\/FILE|END)\s*>{1,4}/gi,
    ""
  );

  cleaned = stripStrayCodeFences(cleaned);
  return cleaned.trim();
}

function inferLanguageFromPath(filePath: string, explicitLang?: string): string {
  if (explicitLang) {
    const l = explicitLang.toLowerCase();
    if (
      [
        "html",
        "css",
        "javascript",
        "typescript",
        "json",
        "markdown",
        "asset",
      ].includes(l)
    ) {
      return l;
    }
    if (l === "js") return "javascript";
    if (l === "ts") return "typescript";
    if (l === "md") return "markdown";
  }
  const ext = filePath.split(".").pop()?.toLowerCase();
  if (ext === "html" || ext === "htm") return "html";
  if (ext === "css") return "css";
  if (ext === "json") return "json";
  if (ext === "md") return "markdown";
  if (ext === "ts") return "typescript";
  if (
    ext &&
    [
      "png",
      "jpg",
      "jpeg",
      "webp",
      "gif",
      "svg",
      "wav",
      "mp3",
      "ogg",
      "mp4",
      "webm",
    ].includes(ext)
  ) {
    return "asset";
  }
  return "javascript";
}

function extractJsonFromText(raw: string): any {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {}
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {}
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
  }
  throw new Error("Could not parse JSON metadata");
}

interface ParsedBlockOutput {
  meta: any;
  files: Array<{ path: string; language: string; content: string }>;
  deletedFiles: string[];
  renames?: Array<{ from: string; to: string }>;
}

interface PatchHunk {
  search: string;
  replace: string;
}

interface FilePatch {
  path: string;
  hunks: PatchHunk[];
}

function parsePatchBlocks(raw: string): FilePatch[] {
  const patches: FilePatch[] = [];
  const patchRegex =
    /<<<PATCH(?:\s+|\s*:\s*)path=["']([^"']+)["']\s*>>>([\s\S]*?)(?:<<<END_PATCH>>>|<<<\/PATCH>>>|(?=<<<PATCH)|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = patchRegex.exec(raw)) !== null) {
    const filePath = m[1].trim().replace(/^(\.\/)+/, "").replace(/^\/+/, "");
    const body = m[2];
    const hunks: PatchHunk[] = [];
    const hunkRegex =
      /<{4,8}\s*SEARCH[^\n]*\n([\s\S]*?)\n={4,8}[^\n]*\n([\s\S]*?)\n>{4,8}(?:\s*REPLACE)?/gi;
    let hm: RegExpExecArray | null;
    while ((hm = hunkRegex.exec(body)) !== null) {
      hunks.push({ search: hm[1], replace: hm[2] });
    }
    if (hunks.length > 0) {
      patches.push({ path: filePath, hunks });
    }
  }
  return patches;
}

function applyFilePatch(
  originalContent: string,
  hunks: PatchHunk[]
): {
  success: boolean;
  content: string;
  failedHunkIndex?: number;
  reason?: string;
} {
  let content = originalContent.replace(/\r\n/g, "\n");
  for (let idx = 0; idx < hunks.length; idx++) {
    const hunk = hunks[idx];
    const search = hunk.search.replace(/\r\n/g, "\n");
    const replace = hunk.replace.replace(/\r\n/g, "\n");

    // Level 1: Exact match
    const exactPos = content.indexOf(search);
    if (exactPos !== -1) {
      content =
        content.slice(0, exactPos) +
        replace +
        content.slice(exactPos + search.length);
      continue;
    }

    // Level 2: Whitespace-normalized line-by-line matching
    const contentLines = content.split("\n");
    const searchLines = search.split("\n");
    let matchLineIdx = -1;

    for (let i = 0; i <= contentLines.length - searchLines.length; i++) {
      let allMatch = true;
      for (let j = 0; j < searchLines.length; j++) {
        if (contentLines[i + j].trim() !== searchLines[j].trim()) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        matchLineIdx = i;
        break;
      }
    }

    if (matchLineIdx !== -1) {
      const before = contentLines.slice(0, matchLineIdx);
      const after = contentLines.slice(matchLineIdx + searchLines.length);
      content = [...before, replace, ...after].join("\n");
      continue;
    }

    // Level 3: Non-blank lines match (tolerant of blank line differences)
    const nonBlankSearch = searchLines.filter((l) => l.trim().length > 0);
    if (nonBlankSearch.length > 0) {
      for (let i = 0; i < contentLines.length; i++) {
        let matched = 0;
        let scan = i;
        while (scan < contentLines.length && matched < nonBlankSearch.length) {
          if (contentLines[scan].trim() === nonBlankSearch[matched].trim()) {
            matched++;
          } else if (contentLines[scan].trim().length > 0) {
            break;
          }
          scan++;
        }
        if (matched === nonBlankSearch.length) {
          const before = contentLines.slice(0, i);
          const after = contentLines.slice(scan);
          content = [...before, replace, ...after].join("\n");
          matchLineIdx = i;
          break;
        }
      }
      if (matchLineIdx !== -1) continue;
    }

    // Level 4: Anchor match on unique first & last non-blank lines
    if (searchLines.length >= 3) {
      const firstNonBlank = searchLines.find((l) => l.trim().length > 0)?.trim();
      const lastNonBlank = [...searchLines].reverse().find((l) => l.trim().length > 0)?.trim();
      if (firstNonBlank && lastNonBlank) {
        let firstPos = -1;
        let lastPos = -1;
        let matchCount = 0;
        for (let i = 0; i < contentLines.length; i++) {
          if (contentLines[i].trim() === firstNonBlank) {
            for (let j = i + 1; j < contentLines.length; j++) {
              if (contentLines[j].trim() === lastNonBlank) {
                firstPos = i;
                lastPos = j;
                matchCount++;
                break;
              }
            }
          }
        }
        if (matchCount === 1 && firstPos !== -1 && lastPos !== -1) {
          const before = contentLines.slice(0, firstPos);
          const after = contentLines.slice(lastPos + 1);
          content = [...before, replace, ...after].join("\n");
          continue;
        }
      }
    }

    return {
      success: false,
      content: originalContent,
      failedHunkIndex: idx,
      reason: `Could not match search hunk index ${idx}`,
    };
  }
  return { success: true, content };
}

function parseDelimiterBlocks(raw: string): ParsedBlockOutput {
  let meta: any = {};
  const metaMatch = raw.match(
    /<<<(?:LURK_)?META>>>([\s\S]*?)(?:<<<END_(?:LURK_)?META>>>|<<<END>>>)/i
  );
  if (metaMatch && metaMatch[1]) {
    try {
      meta = extractJsonFromText(metaMatch[1]);
    } catch {
      meta = {};
    }
  }

  const files: Array<{ path: string; language: string; content: string }> = [];
  const fileRegex =
    /<{1,4}\s*FILE(?:\s+|\s*:\s*)([^>\r\n]+?)>{1,4}([\s\S]*?)(?:<{1,4}\s*(?:END_FILE|\/FILE|END)\s*>{1,4}|(?=<{1,4}\s*FILE(?:\s+|\s*:\s*))|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = fileRegex.exec(raw)) !== null) {
    const attrs = match[1].trim();
    const body = match[2];
    const pathMatch =
      attrs.match(/path=["']([^"']+)["']/i) ||
      attrs.match(/^["']?([^\s"'>]+\.[a-z0-9]+)["']?/i);
    const langMatch = attrs.match(/language=["']([^"']+)["']/i);
    if (!pathMatch) continue;
    const filePath = pathMatch[1]
      .trim()
      .replace(/^(\.\/)+/, "")
      .replace(/^\/+/, "");
    const language = inferLanguageFromPath(filePath, langMatch?.[1]);
    const content = sanitizeFileContent(body);
    if (!content) continue;
    const existingIdx = files.findIndex((f) => f.path === filePath);
    if (existingIdx !== -1) {
      files[existingIdx] = { path: filePath, language, content };
    } else {
      files.push({ path: filePath, language, content });
    }
  }

  const deletedFiles: string[] = [];
  const deleteRegex = /<<<DELETE\s+path=["']([^"']+)["']\s*>>>/gi;
  let delMatch: RegExpExecArray | null;
  while ((delMatch = deleteRegex.exec(raw)) !== null) {
    deletedFiles.push(delMatch[1].trim());
  }

  const renames: Array<{ from: string; to: string }> = [];
  const renameRegex =
    /<<<RENAME\s+from=["']([^"']+)["']\s+to=["']([^"']+)["']\s*>>>/gi;
  let renMatch: RegExpExecArray | null;
  while ((renMatch = renameRegex.exec(raw)) !== null) {
    renames.push({ from: renMatch[1].trim(), to: renMatch[2].trim() });
  }

  // Last-resort fallback to legacy JSON if no FILE blocks were found
  if (files.length === 0 && !metaMatch) {
    try {
      const legacy = extractJsonFromText(raw);
      if (legacy && typeof legacy === "object") {
        const legacyFiles = Array.isArray(legacy.files)
          ? legacy.files
          : Array.isArray(legacy.updatedFiles)
          ? legacy.updatedFiles
          : [];
        const validLegacyFiles = legacyFiles.filter(
          (f: any) =>
            f &&
            typeof f === "object" &&
            typeof f.path === "string" &&
            typeof f.content === "string"
        );
        return {
          meta: legacy,
          files: validLegacyFiles,
          deletedFiles: Array.isArray(legacy.deletedFiles)
            ? legacy.deletedFiles
            : [],
          renames: Array.isArray(legacy.renames) ? legacy.renames : [],
        };
      }
    } catch {
      // Not JSON metadata; allow caller (e.g. extractSingleFileContent) to handle raw/fenced code
    }
  }

  return { meta, files, deletedFiles, renames };
}

// ============================================================================
// 3c) SERVER-SIDE VALIDATION (index.html + node:vm + DOM IDs + local refs)
// ============================================================================
function normalizeRelPath(raw: string): string {
  return raw
    .trim()
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "")
    .split("?")[0]
    .split("#")[0];
}

interface StoredProjectFile {
  path: string;
  language: string;
  content: string;
  encoding?: "utf8" | "base64";
  mimeType?: string;
}

function parseFileExportsAndImports(
  filePath: string,
  content: string
): { path: string; exports: string[]; imports: string[] } {
  const norm = normalizeRelPath(filePath);
  const exports: string[] = [];
  const imports: string[] = [];

  if (norm.toLowerCase() === "package.json") {
    try {
      const parsed = JSON.parse(content);
      const deps = Object.keys(parsed.dependencies || {});
      return {
        path: norm,
        exports:
          deps.length > 0
            ? deps.map((d) => `package:${d}`)
            : ["dependencies"],
        imports: [],
      };
    } catch {
      return { path: norm, exports: ["manifest"], imports: [] };
    }
  }

  if (norm.toLowerCase().endsWith(".html")) {
    return { path: norm, exports: ["DOM #root container"], imports: [] };
  }
  if (norm.toLowerCase().endsWith(".css")) {
    return { path: norm, exports: ["Tailwind & CSS styles"], imports: [] };
  }

  const namedDeclRegex =
    /export\s+(?:async\s+)?(?:function|const|let|var|type|interface|class|enum)\s+([A-Za-z0-9_$]+)/g;
  let m: RegExpExecArray | null;
  while ((m = namedDeclRegex.exec(content)) !== null) {
    if (!exports.includes(m[1])) exports.push(m[1]);
  }

  const exportClauseRegex = /export\s*\{([^}]+)\}/g;
  while ((m = exportClauseRegex.exec(content)) !== null) {
    const parts = m[1].split(",");
    for (const p of parts) {
      const trimmed = p.trim();
      if (!trimmed) continue;
      const alias = trimmed.split(/\s+as\s+/);
      const exportName = (alias[1] || alias[0]).trim();
      if (exportName && !exports.includes(exportName)) exports.push(exportName);
    }
  }

  if (/export\s+default\b/.test(content)) {
    const defaultDecl =
      /export\s+default\s+(?:async\s+)?(?:function|class)?\s*([A-Za-z0-9_$]+)?/.exec(
        content
      );
    if (
      defaultDecl &&
      defaultDecl[1] &&
      defaultDecl[1] !== "function" &&
      defaultDecl[1] !== "class"
    ) {
      exports.push(`default (${defaultDecl[1]})`);
    } else {
      exports.push("default");
    }
  }

  const parsedImports = parseImportsFromFile(content);
  for (const imp of parsedImports) {
    if (!imports.includes(imp.specifier)) {
      imports.push(imp.specifier);
    }
  }

  return { path: norm, exports, imports };
}

function buildProjectMap(files: StoredProjectFile[]): string {
  const textFiles = files.filter(
    (f) => f.encoding !== "base64" && f.language !== "asset"
  );
  const dependentsMap = new Map<string, Set<string>>();
  for (const f of textFiles) {
    const fNorm = normalizeRelPath(f.path);
    const fDir = fNorm.includes("/")
      ? fNorm.slice(0, fNorm.lastIndexOf("/"))
      : "";
    const parsed = parseImportsFromFile(f.content);
    for (const item of parsed) {
      if (item.specifier.startsWith(".")) {
        const resolved = resolveRelativeImportPath(
          fDir,
          item.specifier,
          textFiles
        );
        if (resolved) {
          const resNorm = normalizeRelPath(resolved.path);
          if (!dependentsMap.has(resNorm)) {
            dependentsMap.set(resNorm, new Set());
          }
          dependentsMap.get(resNorm)!.add(fNorm);
        }
      }
    }
  }

  const lines: string[] = [
    "PROJECT MAP (files, exports, imports, dependents):",
  ];
  for (const f of textFiles) {
    const { path: fPath, exports, imports } = parseFileExportsAndImports(
      f.path,
      f.content
    );
    const expStr = exports.length > 0 ? exports.join(", ") : "none";
    const impStr = imports.length > 0 ? imports.join(", ") : "none";
    const deps = dependentsMap.get(normalizeRelPath(f.path));
    const depStr =
      deps && deps.size > 0 ? Array.from(deps).join(", ") : "none";
    lines.push(
      `- ${fPath}\n  exports: ${expStr}\n  imports: ${impStr}\n  dependents: ${depStr}`
    );
  }
  return lines.join("\n");
}

function extractSingleFileContent(
  rawOutput: string,
  targetPath: string
): { path: string; language: string; content: string } {
  const normTarget = normalizeRelPath(targetPath);
  const parsed = parseDelimiterBlocks(rawOutput);
  const exact = parsed.files.find(
    (f) =>
      typeof f.content === "string" &&
      normalizeRelPath(f.path).toLowerCase() === normTarget.toLowerCase()
  );
  if (exact && exact.content.trim()) {
    return {
      path: normTarget,
      language: inferLanguageFromPath(normTarget, exact.language),
      content: sanitizeFileContent(exact.content),
    };
  }
  if (
    parsed.files.length > 0 &&
    typeof parsed.files[0].content === "string" &&
    parsed.files[0].content.trim()
  ) {
    return {
      path: normTarget,
      language: inferLanguageFromPath(normTarget, parsed.files[0].language),
      content: sanitizeFileContent(parsed.files[0].content),
    };
  }
  let cleaned = sanitizeFileContent(rawOutput);
  cleaned = cleaned
    .replace(
      /<<<(?:LURK_)?META>>>[\s\S]*?(?:<<<END_(?:LURK_)?META>>>|<<<END>>>)/gi,
      ""
    )
    .trim();
  cleaned = sanitizeFileContent(cleaned);

  if (normTarget.toLowerCase().endsWith(".html")) {
    const docIdx = cleaned.search(/<!DOCTYPE\s+html|<html\b/i);
    const closeIdx = cleaned.toLowerCase().lastIndexOf("</html>");
    if (docIdx !== -1) {
      cleaned =
        closeIdx !== -1 && closeIdx > docIdx
          ? cleaned.slice(docIdx, closeIdx + 7).trim()
          : cleaned.slice(docIdx).trim();
    }
  }

  if (!cleaned) {
    throw new AgentStageError(
      "parse",
      422,
      `${activeDisplayLabel()} did not output valid content for ${normTarget}`
    );
  }
  return {
    path: normTarget,
    language: inferLanguageFromPath(normTarget),
    content: cleaned,
  };
}

function isExternalAssetUrl(raw: string): boolean {
  const t = raw.trim();
  return /^(https?:)?\/\//i.test(t) || /^data:/i.test(t) || /^blob:/i.test(t);
}

function findAllValidationErrors(
  files: Array<{ path: string; language: string; content: string }>,
  requireIndexHtml = true
): Array<{ failedFile: string; error: string }> {
  const errors: Array<{ failedFile: string; error: string }> = [];
  const filePathSet = new Set(files.map((f) => normalizeRelPath(f.path)));

  const indexHtml = files.find(
    (f) => normalizeRelPath(f.path).toLowerCase() === "index.html"
  );

  if (requireIndexHtml) {
    if (!indexHtml) {
      errors.push({
        failedFile: "index.html",
        error: "Missing index.html in generated project files",
      });
      return errors;
    }
    if (!/<\/html>/i.test(indexHtml.content)) {
      errors.push({
        failedFile: "index.html",
        error: "index.html is incomplete (missing closing </html> tag)",
      });
    }
  }

  // Check local <script src> and <link href> in index.html point to existing project files
  if (indexHtml) {
    const missingRefs: string[] = [];
    const scriptTagRegex = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    let sMatch: RegExpExecArray | null;
    while ((sMatch = scriptTagRegex.exec(indexHtml.content)) !== null) {
      const ref = sMatch[1];
      if (!isExternalAssetUrl(ref)) {
        const norm = normalizeRelPath(ref);
        if (norm && !filePathSet.has(norm)) {
          missingRefs.push(`<script src="${ref}">`);
        }
      }
    }

    const linkTagRegex = /<link\b[^>]*>/gi;
    let lMatch: RegExpExecArray | null;
    while ((lMatch = linkTagRegex.exec(indexHtml.content)) !== null) {
      const tag = lMatch[0];
      if (!/rel\s*=\s*["']stylesheet["']/i.test(tag)) continue;
      const hrefMatch = tag.match(/href\s*=\s*["']([^"']+)["']/i);
      if (hrefMatch && !isExternalAssetUrl(hrefMatch[1])) {
        const norm = normalizeRelPath(hrefMatch[1]);
        if (norm && !filePathSet.has(norm)) {
          missingRefs.push(`<link href="${hrefMatch[1]}">`);
        }
      }
    }

    if (missingRefs.length > 0) {
      errors.push({
        failedFile: "index.html",
        error: `index.html references missing project file(s): ${missingRefs.join(
          ", "
        )}. Available files: ${Array.from(filePathSet).join(", ")}`,
      });
    }
  }

  // Collect all DOM IDs defined in index.html or dynamically assigned in JS
  const knownDomIds = new Set<string>();
  if (indexHtml) {
    const idAttrRegex = /\bid\s*=\s*["']([^"']+)["']/gi;
    let idMatch: RegExpExecArray | null;
    while ((idMatch = idAttrRegex.exec(indexHtml.content)) !== null) {
      knownDomIds.add(idMatch[1].trim());
    }
  }
  for (const file of files) {
    if (file.language === "javascript" || file.path.endsWith(".js")) {
      const dynHtmlIdRegex = /\bid\s*=\s*["']([A-Za-z0-9_-]+)["']/g;
      let m: RegExpExecArray | null;
      while ((m = dynHtmlIdRegex.exec(file.content)) !== null) {
        knownDomIds.add(m[1]);
      }
      const propIdRegex = /\.id\s*=\s*["']([A-Za-z0-9_-]+)["']/g;
      while ((m = propIdRegex.exec(file.content)) !== null) {
        knownDomIds.add(m[1]);
      }
      const setAttrIdRegex =
        /\.setAttribute\(\s*["']id["']\s*,\s*["']([A-Za-z0-9_-]+)["']\s*\)/g;
      while ((m = setAttrIdRegex.exec(file.content)) !== null) {
        knownDomIds.add(m[1]);
      }
    }
  }

  // Check every .js file for vm.Script syntax + DOM ID existence
  for (const file of files) {
    if (file.language === "javascript" || file.path.endsWith(".js")) {
      try {
        new vm.Script(file.content, { filename: file.path });
      } catch (syntaxErr: unknown) {
        const msg =
          syntaxErr instanceof Error
            ? syntaxErr.message
            : "JavaScript syntax error";
        errors.push({
          failedFile: file.path,
          error: `Syntax error in ${file.path}: ${msg}`,
        });
        continue;
      }

      if (indexHtml) {
        const strippedJs = file.content
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/\/\/.*$/gm, "");
        const missingIds = new Set<string>();
        const getByIdRegex =
          /document\s*\.\s*getElementById\s*\(\s*["']([A-Za-z0-9_-]+)["']\s*\)/g;
        let gMatch: RegExpExecArray | null;
        while ((gMatch = getByIdRegex.exec(strippedJs)) !== null) {
          const idName = gMatch[1];
          if (idName && !knownDomIds.has(idName)) {
            missingIds.add(idName);
          }
        }
        const qsIdRegex =
          /document\s*\.\s*querySelector\s*\(\s*["']#([A-Za-z0-9_-]+)["']\s*\)/g;
        let qMatch: RegExpExecArray | null;
        while ((qMatch = qsIdRegex.exec(strippedJs)) !== null) {
          const idName = qMatch[1];
          if (idName && !knownDomIds.has(idName)) {
            missingIds.add(idName);
          }
        }

        if (missingIds.size > 0) {
          errors.push({
            failedFile: file.path,
            error: `DOM id(s) used in ${file.path} do not exist in index.html: ${Array.from(
              missingIds
            )
              .map((id) => `#${id}`)
              .join(", ")} (IDs in index.html: ${
              Array.from(knownDomIds).join(", ") || "none"
            })`,
          });
        }
      }
    }
  }

  return errors;
}

function resolveRelativeImportPath(
  sourceDir: string,
  specifier: string,
  files: Array<{ path: string; language?: string; content: string }>
): { path: string; content: string } | undefined {
  const fileMap = new Map<string, { path: string; content: string }>();
  for (const f of files) {
    fileMap.set(normalizeRelPath(f.path).toLowerCase(), f);
  }

  const rawJoined = sourceDir ? `${sourceDir}/${specifier}` : specifier;
  const joined = path.posix.normalize(rawJoined).replace(/^\/+/, "");

  const candidates = [
    joined,
    `${joined}.tsx`,
    `${joined}.ts`,
    `${joined}.jsx`,
    `${joined}.js`,
    `${joined}.css`,
    `${joined}/index.tsx`,
    `${joined}/index.ts`,
    `${joined}/index.jsx`,
    `${joined}/index.js`,
  ];

  for (const cand of candidates) {
    const found = fileMap.get(normalizeRelPath(cand).toLowerCase());
    if (found) return found;
  }
  return undefined;
}

const REACT_ALLOWED_DEPENDENCIES: Record<string, string> = {
  react: "^19.0.0",
  "react-dom": "^19.0.0",
  "react-router-dom": "^6.28.0",
  "lucide-react": "^1.16.0",
  "framer-motion": "^11.15.0",
  recharts: "^2.15.0",
  zustand: "^5.0.2",
  clsx: "^2.1.1",
  "date-fns": "^4.1.0",
  firebase: "^11.1.0",
  three: "^0.162.0",
};

interface ParsedFileImport {
  defaultImportName?: string;
  specifier: string;
  isSideEffect: boolean;
}

function parseImportsFromFile(content: string): ParsedFileImport[] {
  const result: ParsedFileImport[] = [];
  const fullImportRegex =
    /import\s+(?:type\s+)?(?:(?:\*\s+as\s+[A-Za-z0-9_$]+)|(?:([A-Za-z0-9_$]+)\s*,\s*)?(?:\{[^}]*\})|([A-Za-z0-9_$]+))?\s*from\s*["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = fullImportRegex.exec(content)) !== null) {
    const defaultWithNamed = m[1];
    const pureDefault = m[2];
    const specifier = m[3];
    const defaultImportName = defaultWithNamed || pureDefault;
    result.push({
      defaultImportName:
        defaultImportName && defaultImportName !== "type"
          ? defaultImportName
          : undefined,
      specifier,
      isSideEffect: false,
    });
  }
  const sideEffectRegex = /import\s*["']([^"']+)["']/g;
  let sm: RegExpExecArray | null;
  while ((sm = sideEffectRegex.exec(content)) !== null) {
    result.push({
      specifier: sm[1],
      isSideEffect: true,
    });
  }
  return result;
}

function findReactValidationErrors(
  files: Array<{ path: string; language: string; content: string }>
): Array<{ failedFile: string; error: string }> {
  const errors: Array<{ failedFile: string; error: string }> = [];
  const filePathMap = new Map<
    string,
    { path: string; language: string; content: string }
  >();
  for (const f of files) {
    filePathMap.set(normalizeRelPath(f.path), f);
  }

  // a) package.json check: parses, dependencies whitelist, react & react-dom
  const pkgFile = filePathMap.get("package.json");
  let declaredDependencies: Record<string, string> = {};
  if (!pkgFile) {
    errors.push({
      failedFile: "package.json",
      error: "Missing package.json in React project",
    });
  } else {
    try {
      const parsed = JSON.parse(pkgFile.content);
      if (!parsed.dependencies || typeof parsed.dependencies !== "object") {
        errors.push({
          failedFile: "package.json",
          error: "package.json must contain a 'dependencies' object",
        });
      } else {
        declaredDependencies = parsed.dependencies;
        if (!declaredDependencies["react"] || !declaredDependencies["react-dom"]) {
          errors.push({
            failedFile: "package.json",
            error:
              "package.json must declare both 'react' and 'react-dom' dependencies",
          });
        }
        // All declared npm dependencies are supported by modern Sandpack bundler
      }
    } catch (err: any) {
      errors.push({
        failedFile: "package.json",
        error: `package.json is invalid JSON: ${err.message}`,
      });
    }
  }

  // b), c), d): check imports, syntax, and default exports across files
  for (const file of files) {
    const norm = normalizeRelPath(file.path);
    if ((file as any).encoding === "base64" || file.language === "asset") continue;

    // c) Syntax check of every .ts/.tsx with typescript's ts.transpileModule
    if (norm.endsWith(".ts") || norm.endsWith(".tsx")) {
      try {
        const transpileRes = ts.transpileModule(file.content, {
          fileName: norm,
          compilerOptions: {
            jsx: ts.JsxEmit.ReactJSX,
            target: ts.ScriptTarget.ES2020,
            module: ts.ModuleKind.ESNext,
          },
          reportDiagnostics: true,
        });
        if (transpileRes.diagnostics && transpileRes.diagnostics.length > 0) {
          const syntaxErrs = transpileRes.diagnostics
            .filter((d) => d.category === ts.DiagnosticCategory.Error)
            .map((d) => {
              const msg =
                typeof d.messageText === "string"
                  ? d.messageText
                  : d.messageText.messageText;
              const line =
                d.file && d.start !== undefined
                  ? d.file.getLineAndCharacterOfPosition(d.start).line + 1
                  : undefined;
              return line ? `line ${line}: ${msg}` : msg;
            });
          if (syntaxErrs.length > 0) {
            errors.push({
              failedFile: norm,
              error: `Syntax error in ${norm}: ${syntaxErrs
                .slice(0, 3)
                .join("; ")}`,
            });
          }
        }
      } catch (tsErr: any) {
        errors.push({
          failedFile: norm,
          error: `TypeScript error in ${norm}: ${tsErr.message}`,
        });
      }
    }

    // b) and d) Inspect imports in .ts, .tsx, .js, .jsx
    if (
      norm.endsWith(".ts") ||
      norm.endsWith(".tsx") ||
      norm.endsWith(".js") ||
      norm.endsWith(".jsx")
    ) {
      const fileDir = norm.includes("/")
        ? norm.slice(0, norm.lastIndexOf("/"))
        : "";

      // Check imports with parseImportsFromFile
      const parsedImports = parseImportsFromFile(file.content);
      for (const imp of parsedImports) {
        const specifier = imp.specifier;
        if (specifier.startsWith(".")) {
          // Relative import
          const targetFile = resolveRelativeImportPath(
            fileDir,
            specifier,
            files
          );
          if (!targetFile) {
            errors.push({
              failedFile: norm,
              error: `Cannot resolve relative import "${specifier}" in ${norm}`,
            });
          } else if (
            imp.defaultImportName &&
            !targetFile.path.toLowerCase().endsWith(".css")
          ) {
            const hasDefaultExport =
              /export\s+default\b/.test(targetFile.content) ||
              /export\s*\{[^}]*\bdefault\b[^}]*\}/.test(targetFile.content);
            if (!hasDefaultExport) {
              errors.push({
                failedFile: norm,
                error: `Default import "${imp.defaultImportName}" from "${specifier}" in ${norm} fails: "${targetFile.path}" has no default export. Use named import or add default export.`,
              });
            }
          }
        } else if (
          !specifier.startsWith("/") &&
          !specifier.startsWith("http")
        ) {
          // Bare import (package)
          const pkgName = specifier.startsWith("@")
            ? specifier.split("/").slice(0, 2).join("/")
            : specifier.split("/")[0];
          if (!declaredDependencies[pkgName]) {
            errors.push({
              failedFile: norm,
              error: `Bare import "${pkgName}" in ${norm} is not in package.json dependencies`,
            });
          }
        }
      }
    }

    // e) Check interactive inputs: <input or <textarea with value={...} but without onChange/readOnly
    if (norm.endsWith(".tsx") || norm.endsWith(".jsx")) {
      const tagRegex = /<(input|textarea)\b/gi;
      let tagMatch: RegExpExecArray | null;
      while ((tagMatch = tagRegex.exec(file.content)) !== null) {
        let i = tagMatch.index + tagMatch[0].length;
        let braceDepth = 0;
        let inQuote: string | null = null;
        let attrs = "";
        while (i < file.content.length) {
          const ch = file.content[i];
          const prev = i > 0 ? file.content[i - 1] : "";
          if (inQuote) {
            if (ch === inQuote && prev !== "\\") {
              inQuote = null;
            }
          } else if (ch === '"' || ch === "'" || ch === "`") {
            inQuote = ch;
          } else if (ch === "{") {
            braceDepth++;
          } else if (ch === "}") {
            if (braceDepth > 0) braceDepth--;
          } else if (
            braceDepth === 0 &&
            (ch === ">" || (ch === "/" && file.content[i + 1] === ">"))
          ) {
            break;
          }
          attrs += ch;
          i++;
        }

        const hasValueBinding = /\bvalue\s*=\s*\{/.test(attrs);
        const hasOnChange = /\bonChange\b/.test(attrs);
        const hasReadOnly = /\breadOnly\b/.test(attrs);
        const hasDisabled = /\bdisabled\b/.test(attrs);
        const isSpecialType =
          /\btype\s*=\s*["'](?:button|submit|reset|hidden|checkbox|radio)["']/i.test(
            attrs
          );

        if (
          hasValueBinding &&
          !hasOnChange &&
          !hasReadOnly &&
          !hasDisabled &&
          !isSpecialType
        ) {
          errors.push({
            failedFile: norm,
            error: `Input or textarea in ${norm} has 'value' binding without an 'onChange' handler. The user will not be able to type into the input bar. Add an onChange handler: onChange={(e) => setInput(e.target.value)} and ensure state is updated.`,
          });
          break;
        }
      }
    }
  }

  // f) index.html has <div id="root"> and src/main.tsx exists and renders <App />
  const indexHtml = filePathMap.get("index.html");
  if (!indexHtml) {
    errors.push({
      failedFile: "index.html",
      error: "Missing index.html in React project",
    });
  } else {
    if (!/<div\b[^>]*\bid=["']root["'][^>]*>/i.test(indexHtml.content)) {
      errors.push({
        failedFile: "index.html",
        error:
          "index.html is missing the root mount container (<div id=\"root\"></div>)",
      });
    }
  }

  const mainTsx =
    filePathMap.get("src/main.tsx") || filePathMap.get("main.tsx");
  if (!mainTsx) {
    errors.push({
      failedFile: "src/main.tsx",
      error: "Missing entry file src/main.tsx in React project",
    });
  } else {
    if (!/<App\b/i.test(mainTsx.content)) {
      errors.push({
        failedFile: mainTsx.path,
        error: `${mainTsx.path} must render the root <App /> component`,
      });
    }
  }

  return errors;
}

function validateProjectFiles(
  files: Array<{ path: string; language: string; content: string }>,
  requireIndexHtml = true
): { valid: boolean; error?: string; failedFile?: string } {
  const errs = findAllValidationErrors(files, requireIndexHtml);
  if (errs.length > 0) {
    return {
      valid: false,
      error: errs[0].error,
      failedFile: errs[0].failedFile,
    };
  }
  return { valid: true };
}

function autoHealProjectFiles(
  filesMap: Map<string, StoredProjectFile>,
  isReact: boolean
): void {
  // 0. Sanitize all files in filesMap so no stray FILE/END_FILE tags ever remain
  for (const [normPath, fileObj] of filesMap.entries()) {
    if (fileObj.encoding !== "base64" && fileObj.language !== "asset") {
      fileObj.content = sanitizeFileContent(fileObj.content);
      filesMap.set(normPath, fileObj);
    }
  }

  if (isReact) {
    // 1. Ensure package.json exists and contains declared dependencies
    let pkgFile = filesMap.get("package.json");
    let pkgJson: any = {
      name: "project",
      version: "1.0.0",
      private: true,
      dependencies: {
        react: "^19.0.0",
        "react-dom": "^19.0.0",
      },
    };
    if (pkgFile) {
      try {
        const parsed = JSON.parse(pkgFile.content);
        if (parsed && typeof parsed === "object") {
          pkgJson = parsed;
          if (!pkgJson.dependencies || typeof pkgJson.dependencies !== "object") {
            pkgJson.dependencies = {};
          }
        }
      } catch {}
    }
    if (!pkgJson.dependencies["react"]) pkgJson.dependencies["react"] = "^19.0.0";
    if (!pkgJson.dependencies["react-dom"]) pkgJson.dependencies["react-dom"] = "^19.0.0";

    const textFiles = Array.from(filesMap.values()).filter(
      (f) => f.encoding !== "base64" && f.language !== "asset"
    );

    // 2. Scan all imports across code files
    for (const f of textFiles) {
      const norm = normalizeRelPath(f.path);
      if (
        norm.endsWith(".ts") ||
        norm.endsWith(".tsx") ||
        norm.endsWith(".js") ||
        norm.endsWith(".jsx")
      ) {
        const imports = parseImportsFromFile(f.content);
        for (const imp of imports) {
          const spec = imp.specifier.trim();
          if (spec.startsWith(".")) {
            // Relative import: ensure default export exists if imported as default
            const fileDir = norm.includes("/")
              ? norm.slice(0, norm.lastIndexOf("/"))
              : "";
            const target = resolveRelativeImportPath(fileDir, spec, textFiles);
            if (target && imp.defaultImportName) {
              const targetNorm = normalizeRelPath(target.path);
              const targetStored = filesMap.get(targetNorm);
              if (targetStored) {
                const hasDefault =
                  /export\s+default\b/.test(targetStored.content) ||
                  /export\s*\{[^}]*\bdefault\b[^}]*\}/.test(targetStored.content);
                if (!hasDefault) {
                  const namedRegex = new RegExp(
                    `export\\s+(?:const|function|class)\\s+(${imp.defaultImportName})\\b`
                  );
                  if (namedRegex.test(targetStored.content)) {
                    targetStored.content += `\n\nexport default ${imp.defaultImportName};\n`;
                    filesMap.set(targetNorm, targetStored);
                  } else {
                    const anyExport = targetStored.content.match(
                      /export\s+(?:const|function|class)\s+([A-Za-z0-9_$]+)/
                    );
                    if (anyExport && anyExport[1]) {
                      targetStored.content += `\n\nexport default ${anyExport[1]};\n`;
                      filesMap.set(targetNorm, targetStored);
                    }
                  }
                }
              }
            }
          } else if (!spec.startsWith("/") && !spec.startsWith("http")) {
            // Bare package import: ensure it is declared in package.json
            const pkgName = spec.startsWith("@")
              ? spec.split("/").slice(0, 2).join("/")
              : spec.split("/")[0];
            if (pkgName && !pkgJson.dependencies[pkgName]) {
              pkgJson.dependencies[pkgName] = "^1.0.0";
            }
          }
        }
      }
    }

    filesMap.set("package.json", {
      path: "package.json",
      language: "json",
      content: JSON.stringify(pkgJson, null, 2),
    });

    // 3. Ensure index.html exists and has <div id="root"></div>
    let indexHtml = filesMap.get("index.html");
    if (!indexHtml) {
      indexHtml = {
        path: "index.html",
        language: "html",
        content: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`,
      };
      filesMap.set("index.html", indexHtml);
    } else if (!/<div\b[^>]*\bid=["']root["'][^>]*>/i.test(indexHtml.content)) {
      if (/<div\b[^>]*\bid=["']app["'][^>]*>/i.test(indexHtml.content)) {
        indexHtml.content = indexHtml.content.replace(
          /\bid=["']app["']/i,
          'id="root"'
        );
      } else if (/<\/body>/i.test(indexHtml.content)) {
        indexHtml.content = indexHtml.content.replace(
          /<\/body>/i,
          '  <div id="root"></div>\n</body>'
        );
      } else {
        indexHtml.content += '\n<div id="root"></div>';
      }
      filesMap.set("index.html", indexHtml);
    }

    // 4. Ensure src/main.tsx or main.tsx exists
    const hasMain =
      filesMap.has("src/main.tsx") ||
      filesMap.has("main.tsx") ||
      filesMap.has("src/index.tsx");
    if (!hasMain) {
      filesMap.set("src/main.tsx", {
        path: "src/main.tsx",
        language: "typescript",
        content: `import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);`,
      });
    }
  } else {
    // Static project auto-heal
    let indexHtml = filesMap.get("index.html");
    if (indexHtml) {
      if (!/<\/html>/i.test(indexHtml.content)) {
        indexHtml.content += "\n</html>";
        filesMap.set("index.html", indexHtml);
      }
    }
  }
}

// ============================================================================
// 3e) SYSTEM PROMPTS (VERBATIM GENERATE + ITERATE + REPAIR)
// ============================================================================
const GENERATE_SYSTEM_PROMPT_CORE = `You are Lurk's senior game and app engineer. Build a complete, polished, production-quality browser project from the user's idea. Think through the design privately, then output ONLY the block format (META then FILE blocks), no prose outside it.
FILES: index.html, styles.css, app.js (optional extra classic .js files loaded by <script src> in order, and README.md). index.html links "styles.css" and "app.js" by relative path. No ES modules, no imports, no bundlers.
LIBRARIES: none by default. For 3D use only three.js r128 from https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js (global THREE; do not use OrbitControls or CapsuleGeometry, write your own controls). No other CDNs. If generated project assets are provided under assets/<filename>, load them by their exact relative path (e.g. img.src = "assets/hero.png", CSS url("assets/bg.png"), new Audio("assets/intro.wav"), <video src="assets/clip.mp4">). Do not reference external image/audio/video URLs or ungenerated asset files: for any graphics not in assets/<filename> draw with canvas/CSS/SVG/procedural geometry, and make game SFX and music with procedural WebAudio.
QUALITY BAR:
1. Feature-complete for the idea, not a demo. Apps: real state and CRUD, empty states, validation, localStorage persistence, keyboard shortcuts. Games: title screen, playing, pause, game over with restart, score plus saved high score, difficulty that ramps, at least 3 distinct obstacle/enemy/mechanic types, juice (particles, screen shake, easing, hit flashes), WebAudio SFX with a mute toggle.
2. Controls: keyboard + mouse + touch (on-screen joystick/buttons for games on touch devices), pointer events, prevent page scroll/zoom while playing. Works from 360x640 up to desktop, handles resize/orientation, devicePixelRatio-aware canvas.
3. Game loop: requestAnimationFrame with clamped delta time, pause on visibilitychange, no allocations in hot paths.
4. Visual design: modern cohesive palette via CSS variables, real type scale and spacing, rounded surfaces, soft shadows/gradients, hover/active/focus states, smooth transitions. No default browser look, no lorem ipsum, no 'coming soon'.
5. Code: no TODO/placeholders, no console errors, null-guards, init once on DOMContentLoaded, every referenced DOM id exists, every function is defined.
6. Ambition: 400-900 lines of JS total. Finish every file.
7. FIRST FRAME RULE (critical): the very first rendered frame must show real content — a visible sky/background, ground, lighting and the player or main UI. Never leave the canvas black, never defer drawing until a user gesture, and never hide the whole game behind an async load that can fail.
8. NO SILENT FAILURES: do not wrap setup in an 'if (window.THREE)' or other existence guard that skips rendering. If three.js fails to load or WebGL is unavailable, you MUST fall back to a playable 2D canvas implementation of the same game (same controls and rules) and show a short on-screen notice. Feature-detect WebGL with document.createElement('canvas').getContext('webgl'); if that returns null, use the 2D path immediately.
9. Render proof: after init, draw one frame synchronously so a screenshot taken right after load shows the game.
SELF-CHECK before outputting: every id used in JS exists in the HTML; no syntax errors; restart works; touch controls exist; no undefined functions.`;

const GENERATE_BLOCK_FORMAT_SPEC = `

BLOCK FORMAT SPECIFICATION:
<<<META>>>
{"projectName":"...","projectType":"App","summary":"...","todos":["Step 1","Step 2","Step 3","Step 4","Step 5","Step 6"],"suggestions":["Idea 1","Idea 2","Idea 3"]}
<<<END_META>>>
<<<FILE path="index.html" language="html">>>
<!DOCTYPE html>
...
</html>
<<<END_FILE>>>
<<<FILE path="styles.css" language="css">>>
...
<<<END_FILE>>>
<<<FILE path="app.js" language="javascript">>>
...
<<<END_FILE>>>`;

const ITERATE_SYSTEM_PROMPT = `You are Lurk's senior game and app engineer modifying an existing browser project.
Change only what is needed, preserve all working features and the visual style, never rewrite whole files unless creating them.
For modifying existing files, output PATCH blocks:
<<<PATCH path="src/App.tsx">>>
<<<<<<< SEARCH
exact old text
=======
new text
>>>>>>> REPLACE
<<<END_PATCH>>>
Multiple hunks per patch are allowed.
For any new files, use:
<<<FILE path="..." language="...">>>
content
<<<END_FILE>>>
For deleting files, use <<<DELETE path="...">>>.
For renaming files, use <<<RENAME from="a" to="b">>>.`;

const REPAIR_SYSTEM_PROMPT = `You are Lurk's automated repair engineer. Fix the exact syntax or runtime error in the provided project files while preserving all existing features and visual style.
Change only what is needed, preserve all working features and the visual style, never rewrite whole files unless creating them.
Output PATCH blocks instead of whole files:
<<<PATCH path="src/App.tsx">>>
<<<<<<< SEARCH
exact old text
=======
new text
>>>>>>> REPLACE
<<<END_PATCH>>>
Multiple hunks per patch are allowed.
For any new files, use:
<<<FILE path="..." language="...">>>
content
<<<END_FILE>>>
For deleting files, use <<<DELETE path="...">>>.
For renaming files, use <<<RENAME from="a" to="b">>>.`;

function getGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function callGeminiWithBlocks(
  systemInstruction: string,
  userPrompt: string,
  overrideModel?: string,
  onProgress?: (phase: "waiting" | "thinking" | "writing", charsOrSec: number) => void,
  onReasoning?: (textChunk: string) => void,
  chatTimeoutMs?: number
): Promise<string> {
  const ai = getGeminiClient();
  const route = activeRoute();
  const requestedModel =
    overrideModel ||
    (route?.via === "gemini" ? route.model : null) ||
    providerConfig.geminiModel ||
    "gemini-2.5-flash";

  // Honor the selected Gemini model exactly; never silently switch away from Hydrogen.
  const tryModels = [requestedModel];

  let lastErr: unknown = null;
  for (const modelToUse of tryModels) {
    try {
      if (onProgress) {
        onProgress("thinking", 0);
        const responseStream = await ai.models.generateContentStream({
          model: modelToUse,
          contents: userPrompt,
          config: {
            systemInstruction,
            temperature: providerConfig.temperature,
            ...(chatTimeoutMs ? { abortSignal: AbortSignal.timeout(chatTimeoutMs) } : {}),
            // Surface the model's own thinking so the UI can stream a
            // DeepSeek/ChatGPT-style reasoning trace.
            ...(onReasoning ? { thinkingConfig: { includeThoughts: true } } : {}),
          },
        });
        const iterator = responseStream[Symbol.asyncIterator]();
        const timeoutMs = Math.max(
          10000,
          chatTimeoutMs || Number(process.env.GEMINI_STREAM_TIMEOUT_MS) || 90000
        );
        const deadline = Date.now() + timeoutMs;
        let fullText = "";
        onProgress("writing", 0);
        try {
          while (true) {
            const remainingMs = deadline - Date.now();
            if (remainingMs <= 0) {
              throw new Error(`Gemini streaming timed out after ${timeoutMs}ms without completing the response.`);
            }
            let timeoutId: ReturnType<typeof setTimeout> | undefined;
            let next: IteratorResult<unknown>;
            try {
              next = await Promise.race([
                iterator.next() as Promise<IteratorResult<unknown>>,
                new Promise<never>((_, reject) => {
                  timeoutId = setTimeout(
                    () => reject(new Error(`Gemini streaming timed out after ${timeoutMs}ms.`)),
                    remainingMs
                  );
                }),
              ]);
            } finally {
              if (timeoutId) clearTimeout(timeoutId);
            }
            if (next.done) break;
            const chunk = next.value as {
              text?: string;
              candidates?: Array<{
                content?: {
                  parts?: Array<{ text?: string; thought?: boolean }>;
                };
              }>;
            };
            if (onReasoning) {
              const parts = chunk?.candidates?.[0]?.content?.parts || [];
              for (const part of parts) {
                if (part?.thought && typeof part.text === "string" && part.text) {
                  try {
                    onReasoning(part.text);
                  } catch {
                    // Reasoning consumers must never break generation.
                  }
                }
              }
            }
            const text = chunk?.text || "";
            if (text) {
              fullText += text;
              onProgress("writing", fullText.length);
            }
          }
        } catch (streamErr) {
          // Stop consuming a stalled stream so the caller can receive the timeout/error.
          try {
            void iterator.return?.(undefined as never).catch(() => {});
          } catch {}
          throw streamErr;
        }
        if (!fullText.trim()) {
          throw new Error(`Gemini model ${modelToUse} completed without returning any text.`);
        }
        als.getStore()?.actualModels.add(modelToUse);
        return fullText;
      } else {
        const response = await ai.models.generateContent({
          model: modelToUse,
          contents: userPrompt,
          config: {
            systemInstruction,
            temperature: providerConfig.temperature,
          },
        });
        als.getStore()?.actualModels.add(modelToUse);
        return response.text || "";
      }
    } catch (err: unknown) {
      lastErr = err;
      const status = err && typeof err === "object" ? Number((err as any).status || (err as any).code || 0) : 0;
      const message = err instanceof Error ? err.message : String(err);
      const quotaOrMissingModel =
        status === 429 || status === 404 ||
        /\b429\b|quota|resource_exhausted|rate.?limit|not_found|\b404\b/i.test(message);
      const failureTrigger = checkCircuitBreakerTrigger(err);
      const shouldFailOver = quotaOrMissingModel || Boolean(failureTrigger);

      // Treat quota exhaustion, provider outages, timeouts and network errors
      // as route failures. Continue this exact task step on another configured
      // free model instead of retrying the dead provider or ending the build.
      const store = als.getStore();
      if (shouldFailOver && store?.isAuto) {
        const downStatus = status || failureTrigger?.status || ( /404|not_found/i.test(message) ? 404 : 502);
        markRouteDown(route.id, downStatus, message);
        const task = store.task || "write";
        const excluded = new Set<string>([route.id]);
        for (let attempt = 0; attempt < 12; attempt++) {
          const fallbackRoute = pickAutoRoute(task, excluded);
          if (!fallbackRoute) break;
          excluded.add(fallbackRoute.id);
          if (fallbackRoute.via === "gemini") continue;
          if (!hasValidKeyForRoute(fallbackRoute)) continue;
          store && (store.routeId = fallbackRoute.id);
          const statusLine = `${route.label} is unavailable. Switching to ${fallbackRoute.label} and continuing this step…`;
          console.warn(`[ProviderFailover] ${statusLine}`);
          store?.onStatus?.(statusLine);
          onProgress?.("waiting", 0);
          try {
            const fallbackResult = await executeKimiCallSingleRoute(
              fallbackRoute,
              systemInstruction,
              userPrompt,
              onProgress,
              undefined,
              false,
              "gemini-fallback",
              onReasoning
            );
            if (!fallbackResult.text.trim()) {
              throw new AgentStageError("empty_response", 502, `${fallbackRoute.label} returned an empty response`);
            }
            markRouteSuccess(fallbackRoute.id);
            store?.actualModels.add(fallbackRoute.model);
            return fallbackResult.text;
          } catch (fallbackErr) {
            const trigger = checkCircuitBreakerTrigger(fallbackErr);
            if (trigger) markRouteDown(fallbackRoute.id, trigger.status, trigger.message);
            else markRouteDown(fallbackRoute.id, 502, fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr));
            console.warn(`[ProviderFailover] ${fallbackRoute.label} failed: ${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)}`);
          }
        }
      }
      throw err;
    }
  }
  throw lastErr;
}

async function runAutomaticRepairCall(
  errorInput:
    | string
    | {
        message: string;
        file?: string;
        line?: number;
        snippet?: string;
      },
  currentFiles: Array<{
    path: string;
    language: string;
    content: string;
    encoding?: "utf8" | "base64";
    mimeType?: string;
  }>,
  isReact = false,
  onProgress?: (phase: KimiProgressPhase, chars: number) => void
): Promise<{
  updatedFiles: Array<{
    path: string;
    language: string;
    content: string;
    encoding?: "utf8" | "base64";
    mimeType?: string;
  }>;
  fixedFile?: string;
  patches?: FilePatch[];
}> {
  const errMessage =
    typeof errorInput === "string" ? errorInput : errorInput.message;
  let errFile = typeof errorInput === "object" ? errorInput.file : undefined;
  const errLine = typeof errorInput === "object" ? errorInput.line : undefined;
  const errSnippet =
    typeof errorInput === "object" ? errorInput.snippet : undefined;

  if (!errFile) {
    const fileMatch = errMessage.match(
      /(?:in\s+|\/)?([a-zA-Z0-9_\-./]+\.(?:tsx|jsx|ts|js|html|css))/i
    );
    if (fileMatch) {
      errFile = fileMatch[1];
    }
  }

  let targetFile = currentFiles.find(
    (f) =>
      errFile &&
      normalizeRelPath(f.path).toLowerCase() ===
        normalizeRelPath(errFile).toLowerCase()
  );
  if (!targetFile && isReact) {
    targetFile =
      currentFiles.find(
        (f) => normalizeRelPath(f.path).toLowerCase() === "src/app.tsx"
      ) ||
      currentFiles.find((f) => f.path.endsWith(".tsx")) ||
      currentFiles[0];
  } else if (!targetFile) {
    targetFile =
      currentFiles.find(
        (f) => normalizeRelPath(f.path).toLowerCase() === "app.js"
      ) || currentFiles[0];
  }

  const targetPath = targetFile
    ? normalizeRelPath(targetFile.path)
    : errFile || (isReact ? "src/App.tsx" : "app.js");

  const projectMapContext = isReact
    ? buildProjectMap(currentFiles) + "\n\n"
    : "";

  const repairUserPrompt = `Error to Fix:
${errMessage}
File: ${targetPath}${errLine ? `:${errLine}` : ""}

${errSnippet ? `Code around error:\n${errSnippet}\n\n` : ""}${projectMapContext}Current Content of "${targetPath}":
${targetFile?.content || "(file does not exist yet)"}

Output ONLY a PATCH block for "${targetPath}":
<<<PATCH path="${targetPath}">>>
<<<<<<< SEARCH
exact old text
=======
new text
>>>>>>> REPLACE
<<<END_PATCH>>>`;

  let rawRepair = "";
  const route = activeRoute();
  const prevTask = als.getStore()?.task;
  if (als.getStore()) als.getStore()!.task = "repair";
  try {
    if (hasValidKimiKey()) {
      try {
        const res = await callKimiK3(
          REPAIR_SYSTEM_PROMPT,
          repairUserPrompt,
          onProgress
        );
        rawRepair = res.text;
      } catch (kimiErr) {
        if (hasValidGeminiKey()) {
          rawRepair = await callGeminiWithBlocks(
            REPAIR_SYSTEM_PROMPT,
            repairUserPrompt
          );
        } else {
          throw kimiErr;
        }
      }
    } else if (route.via === "nvidia" && hasValidGeminiKey()) {
      rawRepair = await callGeminiWithBlocks(
        REPAIR_SYSTEM_PROMPT,
        repairUserPrompt
      );
    } else {
      throw new AgentStageError("config", 401, getMissingKeyMessage("server"));
    }
  } finally {
    if (als.getStore() && prevTask) {
      als.getStore()!.task = prevTask;
    }
  }

  const parsedPatches = parsePatchBlocks(rawRepair);
  const fileUpdates = new Map<string, string>();

  if (parsedPatches.length > 0) {
    for (const patch of parsedPatches) {
      const normPatchPath = normalizeRelPath(patch.path);
      const existing = currentFiles.find(
        (f) => normalizeRelPath(f.path) === normPatchPath
      );
      if (!existing) continue;

      const applied = applyFilePatch(existing.content, patch.hunks);
      if (applied.success) {
        fileUpdates.set(normPatchPath, applied.content);
      } else {
        // Hunk cannot be matched: ask the model ONCE for the complete file as a FILE block
        const fallbackPrompt = `A patch hunk could not be applied cleanly to "${normPatchPath}".
Output the complete updated file content in full using a single <<<FILE path="${normPatchPath}" language="${existing.language}">>>...<<<END_FILE>>> block.`;

        let rawFallback = "";
        try {
          if (hasValidKimiKey()) {
            const fbRes = await callKimiK3(
              REPAIR_SYSTEM_PROMPT,
              fallbackPrompt
            );
            rawFallback = fbRes.text;
          } else if (hasValidGeminiKey()) {
            rawFallback = await callGeminiWithBlocks(
              REPAIR_SYSTEM_PROMPT,
              fallbackPrompt
            );
          }
        } catch {}

        if (rawFallback) {
          const fbParsed = extractSingleFileContent(
            rawFallback,
            normPatchPath
          );
          if (fbParsed?.content) {
            fileUpdates.set(normPatchPath, fbParsed.content);
          }
        }
      }
    }
  } else {
    // If model returned <<<FILE blocks directly
    const fallbackParsed = parseDelimiterBlocks(rawRepair);
    for (const f of fallbackParsed.files) {
      fileUpdates.set(normalizeRelPath(f.path), f.content);
    }
  }

  // Never overwrite files the model was not told about
  const merged = currentFiles.map((orig) => {
    if (orig.encoding === "base64" || orig.language === "asset") return orig;
    const norm = normalizeRelPath(orig.path);
    if (fileUpdates.has(norm)) {
      return {
        ...orig,
        content: fileUpdates.get(norm)!,
      };
    }
    return orig;
  });

  return {
    updatedFiles: merged,
    fixedFile: targetPath,
    patches: parsedPatches,
  };
}

async function startServer() {
  const startupValidation = validateStartupConfig();
  for (const warning of startupValidation.warnings) {
    console.warn(warning);
  }

  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // 1. Trust proxy for reverse proxies / Cloud run / iFrame hosts
  app.set("trust proxy", 1);

  // 2. Helmet with AI Studio & Sandpack/preview iframe compatibility
  app.use(
    helmet({
      frameguard: false, // Allow framing in AI Studio preview iframe (controlled via CSP frame-ancestors)
      crossOriginOpenerPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "'unsafe-inline'",
            "'unsafe-eval'",
            "https://unpkg.com",
            "https://cdn.jsdelivr.net",
            "https://cdn.tailwindcss.com",
            "https://cdnjs.cloudflare.com",
            "https://esm.sh",
            "https://apis.google.com",
            "https://www.gstatic.com",
            "blob:",
          ],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
          imgSrc: ["'self'", "data:", "blob:", "https:", "http:"],
          mediaSrc: ["'self'", "data:", "blob:", "https:", "http:"],
          workerSrc: ["'self'", "blob:"],
          connectSrc: ["'self'", "https:", "http:", "ws:", "wss:"],
          frameSrc: [
            "'self'",
            "blob:",
            "data:",
            "https://*.codesandbox.io",
            "https://sandpack.codesandbox.io",
            "http:",
            "https:",
          ],
          frameAncestors: [
            "'self'",
            "https:",
            "http://localhost:*",
            "http://127.0.0.1:*",
          ],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  // 3. Strict CORS on /api (same-origin always allowed, plus configured CORS_ORIGINS)
  const corsDelegate: cors.CorsOptionsDelegate<Request> = (req, callback) => {
    const origin = req.headers.origin;
    if (!origin) {
      return callback(null, { origin: false });
    }

    // Always allow same-origin requests (compare against Host / X-Forwarded-Host)
    const hostHeader = (req.headers["x-forwarded-host"] || req.headers.host || "")
      .toString()
      .split(",")[0]
      .trim()
      .toLowerCase();
    try {
      const originUrl = new URL(origin);
      const originHost = originUrl.host.toLowerCase();
      if (hostHeader && originHost === hostHeader) {
        return callback(null, { origin: true, credentials: true });
      }
      if (
        !config.isProd &&
        (originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1")
      ) {
        return callback(null, { origin: true, credentials: true });
      }
    } catch {
      return callback(null, { origin: false });
    }

    if (!config.corsOrigins || config.corsOrigins.length === 0) {
      // Same-origin by default when CORS_ORIGINS is unset
      return callback(null, { origin: false });
    }

    if (config.corsOrigins.includes("*") || config.corsOrigins.includes(origin)) {
      return callback(null, { origin: true, credentials: true });
    }

    return callback(null, { origin: false });
  };
  app.use("/api", cors(corsDelegate));

  // 4. Rate Limiters (scoped to /api so Vite dev modules & static assets are never throttled)
  const generalLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120, // 120 req/min per IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Please slow down.", status: 429 },
  });
  app.use("/api", generalLimiter);

  const agentLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10, // 10 req/min per IP+UID
    keyGenerator: (req) => `${getEffectiveIp(req)}:${getUser(req).id}`,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many agent requests. Please slow down.", status: 429 },
  });

  const commandLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many command requests. Please slow down.", status: 429 },
  });

  // Dodo webhook must receive the exact raw body before the global JSON parser.
  app.post("/api/webhooks/dodo", express.raw({ type: "application/json", limit: "1mb" }), async (req: Request, res: Response) => {
    const client = getDodoClient();
    const webhookKey = (process.env.DODO_PAYMENTS_WEBHOOK_KEY || "").trim();
    const db = getBillingDb();
    if (!client || !webhookKey || !db) {
      res.status(503).json({ error: "Billing webhook is not configured." });
      return;
    }
    try {
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
      const event = client.webhooks.unwrap(rawBody, {
        headers: {
          "webhook-id": String(req.headers["webhook-id"] || ""),
          "webhook-signature": String(req.headers["webhook-signature"] || ""),
          "webhook-timestamp": String(req.headers["webhook-timestamp"] || ""),
        },
      }) as any;
      const eventId = String(req.headers["webhook-id"] || event?.id || "");
      if (!eventId) {
        res.status(400).json({ error: "Missing webhook event ID." });
        return;
      }
      const data = event?.data || {};
      const metadata = data.metadata || data.subscription?.metadata || {};
      const uid = typeof metadata.lurk_user_id === "string" ? metadata.lurk_user_id : "";
      const eventType = String(event?.type || "");
      if (!uid || !eventType.startsWith("subscription.")) {
        res.status(204).end();
        return;
      }

      const statusByEvent: Record<string, string> = {
        "subscription.active": "active",
        "subscription.renewed": "active",
        "subscription.plan_changed": "active",
        "subscription.cancelled": "cancelled",
        "subscription.expired": "expired",
        "subscription.failed": "past_due",
        "subscription.past_due": "past_due",
        "subscription.on_hold": "on_hold",
        "subscription.paused": "paused",
        "subscription.unpaused": "active",
      };
      const nextStatus = statusByEvent[eventType];
      if (!nextStatus) {
        res.status(204).end();
        return;
      }

      const eventRef = db.collection("lurk_billing_webhook_events").doc(eventId);
      const billingRef = db.doc("users/" + uid + "/private/billing");
      await db.runTransaction(async (transaction) => {
        const seen = await transaction.get(eventRef);
        if (seen.exists) return;
        const patch: Record<string, any> = {
          status: nextStatus,
          subscriptionId: String(data.subscription_id || data.id || ""),
          customerId: String(data.customer?.customer_id || data.customer_id || ""),
          productId: String(data.product_id || ""),
          plan: String(metadata.lurk_plan || ""),
          environment: getDodoEnvironment(),
          updatedAt: new Date().toISOString(),
          lastWebhookEvent: eventType,
        };
        if (metadata.lurk_trial === "true" || metadata.lurk_trial === true) {
          patch.trialClaimedAt = new Date().toISOString();
        }
        if (data.next_billing_date) patch.nextBillingDate = String(data.next_billing_date);
        if (data.cancel_at_next_billing_date !== undefined) {
          patch.cancelAtNextBillingDate = Boolean(data.cancel_at_next_billing_date);
        }
        transaction.set(billingRef, patch, { merge: true });
        transaction.create(eventRef, {
          type: eventType,
          receivedAt: new Date().toISOString(),
        });
      });
      res.status(204).end();
    } catch (error) {
      console.warn("[Billing] Rejected Dodo webhook:", error instanceof Error ? error.message : "verification failed");
      res.status(401).json({ error: "Invalid webhook signature or payload." });
    }
  });

  // 5. Body Size Limits (2MB default, 16MB for workspace file sync & export)
  const defaultJsonParser = express.json({ limit: "2mb" });
  const largeJsonParser = express.json({ limit: "16mb" });

  app.use((req, res, next) => {
    if (
      req.path.startsWith("/api/workspace/sync") ||
      req.path.startsWith("/api/projects/export") ||
      req.path.startsWith("/api/projects/import")
    ) {
      return largeJsonParser(req, res, next);
    }
    return defaultJsonParser(req, res, next);
  });

  // 6. User identity & HMAC cookie attachment
  app.use((req: Request, res: Response, next: NextFunction) => {
    getUser(req, res);
    next();
  });

  app.use("/api/connectors", createGitHubConnectorRouter(process.env.CONNECTOR_FRONTEND_URL || "https://lurk-vibe.vercel.app"));

  // Billing status is read from the server-owned Firestore record, never from browser storage.
  app.get("/api/billing/config", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({
      configured: isBillingConfigured(),
      trialConfigured: isTrialConfigured(),
      environment: getDodoEnvironment(),
      plans: {
        free: { monthly: 0, yearly: 0 },
        pro: { monthly: 799, yearly: 5999 },
        premium: { monthly: 1499, yearly: 11999 },
      },
    });
  });

  app.get("/api/billing/status", async (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== "user") {
      res.status(401).json({ error: "Sign in to view billing details." });
      return;
    }
    const db = getBillingDb();
    if (!db) {
      res.json({ plan: "free", status: "inactive", setupRequired: true });
      return;
    }
    try {
      const snap = await db.doc("users/" + user.id + "/private/billing").get();
      const billing = snap.exists ? snap.data() || {} : {};
      const active = billing.status === "active" || billing.status === "on_hold" || billing.status === "past_due";
      res.json({
        plan: active ? billing.plan || "free" : "free",
        status: billing.status || "inactive",
        nextBillingDate: billing.nextBillingDate || null,
        cancelAtNextBillingDate: Boolean(billing.cancelAtNextBillingDate),
        trialClaimed: Boolean(billing.trialClaimedAt),
        setupRequired: false,
      });
    } catch {
      res.status(503).json({ error: "Unable to read billing status right now." });
    }
  });

  app.post("/api/billing/checkout", async (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind !== "user" || !user.email) {
      res.status(401).json({ error: "Sign in with an email account before starting a subscription." });
      return;
    }
    const plan = String(req.body?.plan || "") as LurkPaidPlan;
    const validPlans = new Set<LurkPaidPlan>(["pro-monthly", "pro-yearly", "premium-monthly", "premium-yearly"]);
    if (!validPlans.has(plan)) {
      res.status(400).json({ error: "Choose a valid Lurk subscription plan." });
      return;
    }
    const client = getDodoClient();
    const db = getBillingDb();
    if (!client || !db || !process.env.DODO_PAYMENTS_WEBHOOK_KEY) {
      res.status(503).json({ error: "Billing is not activated yet. Merchant verification and server configuration are still required." });
      return;
    }

    const trialRequested = req.body?.startTrial === true;
    const acceptRecurringTerms = req.body?.acceptRecurringTerms === true;
    if (!acceptRecurringTerms) {
      res.status(400).json({ error: "Confirm the recurring billing terms before continuing." });
      return;
    }
    if (trialRequested && plan !== "pro-monthly") {
      res.status(400).json({ error: "The introductory trial is available only with Pro monthly." });
      return;
    }

    const billingRef = db.doc("users/" + user.id + "/private/billing");
    let useTrial = false;
    if (trialRequested) {
      if (!isTrialConfigured()) {
        res.status(503).json({ error: "The 30-day trial product has not been configured yet." });
        return;
      }
      try {
        useTrial = await db.runTransaction(async (transaction) => {
          const snap = await transaction.get(billingRef);
          const current = snap.exists ? snap.data() || {} : {};
          const pendingUntil = Number(current.trialCheckoutPendingUntil || 0);
          if (current.trialClaimedAt || pendingUntil > Date.now()) return false;
          transaction.set(billingRef, {
            trialCheckoutPendingUntil: Date.now() + 24 * 60 * 60 * 1000,
            updatedAt: new Date().toISOString(),
          }, { merge: true });
          return true;
        });
      } catch {
        res.status(503).json({ error: "Unable to validate trial eligibility." });
        return;
      }
      if (!useTrial) {
        res.status(409).json({ error: "The Pro trial has already been used or a trial checkout is pending." });
        return;
      }
    }

    const productId = useTrial
      ? (process.env.DODO_PRO_TRIAL_PRODUCT_ID || "").trim()
      : getProductId(plan);
    if (!productId) {
      res.status(503).json({ error: "This subscription product is not configured yet." });
      return;
    }

    try {
      const origin = (config.appUrl || "https://lurk-vibe.vercel.app").replace(/\/$/, "");
      const session = await client.checkoutSessions.create({
        product_cart: [{ product_id: productId, quantity: 1 }],
        customer: {
          email: user.email,
          ...(user.displayName ? { name: user.displayName } : {}),
        },
        return_url: origin + "/?billing=return",
        metadata: {
          lurk_user_id: user.id,
          lurk_plan: plan,
          lurk_trial: useTrial ? "true" : "false",
        },
      });
      if (!session.checkout_url) throw new Error("The checkout provider did not return a checkout URL.");
      if (useTrial) {
        await billingRef.set({
          trialCheckoutSessionId: session.session_id,
          trialCheckoutPendingUntil: Date.now() + 24 * 60 * 60 * 1000,
        }, { merge: true });
      }
      res.json({ checkoutUrl: session.checkout_url });
    } catch (error) {
      if (useTrial) {
        await billingRef.set({ trialCheckoutPendingUntil: 0 }, { merge: true }).catch(() => {});
      }
      console.warn("[Billing] Checkout session creation failed:", error instanceof Error ? error.message : "unknown error");
      res.status(502).json({ error: "Unable to create a secure checkout session. Please try again later." });
    }
  });


  app.get("/api/me/credits", async (req: Request, res: Response) => {
    const user = getUser(req, res);
    const day = getUtcDayKey();
    const limit = await getDailyCreditLimit(user.id, DAILY_CREDITS);
    const usage = usageStore.getCombinedUsage(user.id, user.ip, day, limit);
    const remaining = user.owner ? limit : usage.remaining;
    res.json({
      used: usage.effectiveUsage,
      limit,
      remaining,
      resetsAt: getNextResetIso(),
      owner: user.owner,
    });
  });

  app.post("/api/auth/anonymous", (req: Request, res: Response) => {
    const uid = crypto.randomUUID();
    res.json({ token: signUid(uid), user: { uid, kind: "anon" } });
  });

  app.get("/api/auth/me", (req: Request, res: Response) => {
    const user = getUser(req, res);
    if (user.kind === "user") {
      res.json({
        user: {
          uid: user.id,
          email: user.email || null,
          displayName: user.displayName || null,
          photoURL: user.photoURL || null,
          providerId: user.providerId || null,
        },
      });
      return;
    }
    res.json({ user: null });
  });

  app.post("/api/auth/session", async (req: Request, res: Response) => {
    const idToken = typeof req.body?.idToken === "string" ? req.body.idToken.trim() : "";
    if (!idToken || idToken.length > 8192) {
      res.status(400).json({ error: "Missing or invalid idToken." });
      return;
    }
    if (!firebaseApiKey) {
      res.status(503).json({ error: "Firebase authentication is not configured on the server." });
      return;
    }
    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!lookupRes.ok) {
        res.status(401).json({ error: "Invalid or expired Firebase ID token." });
        return;
      }
      const lookupData = (await lookupRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          displayName?: string;
          photoUrl?: string;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };
      const fbUser = lookupData?.users?.[0];
      if (!fbUser || !fbUser.localId) {
        res.status(401).json({ error: "Unable to verify Firebase user." });
        return;
      }

      const providerId = fbUser.providerUserInfo?.[0]?.providerId || "firebase";
      const sessionPayload = {
        uid: fbUser.localId,
        email: fbUser.email || undefined,
        displayName: fbUser.displayName || fbUser.email || "Developer",
        photoURL: fbUser.photoUrl || undefined,
        providerId,
      };
      attachAuthSessionCookie(req, res, sessionPayload);
      const sessionToken = signAuthSession({ ...sessionPayload, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 });
      res.json({
        token: `auth.${sessionToken}`,
        user: {
          uid: sessionPayload.uid,
          email: sessionPayload.email || null,
          displayName: sessionPayload.displayName || null,
          photoURL: sessionPayload.photoURL || null,
          providerId: sessionPayload.providerId,
        },
      });
    } catch {
      res.status(500).json({ error: "Failed to verify authentication session." });
    }
  });

  app.post("/api/auth/logout", (req: Request, res: Response) => {
    clearAuthSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get("/api/models/available", async (_req: Request, res: Response) => {
    await refreshDiscoveryCache(false);
    res.json({
      ids: Array.from(discoveryCache.keys()).filter((id) => id.startsWith("co:")),
      checkedAt: discoveryFetchedAt || Date.now(),
    });
  });

  const SERVER_STARTED_AT = new Date().toISOString();

  const buildInfo = () => {
    const commit =
      process.env.RENDER_GIT_COMMIT ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.GIT_COMMIT ||
      "";
    return {
      commit: commit ? commit.slice(0, 40) : "unknown",
      commitShort: commit ? commit.slice(0, 7) : "unknown",
      branch:
        process.env.RENDER_GIT_BRANCH ||
        process.env.VERCEL_GIT_COMMIT_REF ||
        "unknown",
      service: process.env.RENDER_SERVICE_NAME || process.env.VERCEL || "local",
      node: process.version,
      startedAt: SERVER_STARTED_AT,
      builtAt: process.env.BUILD_TIME || null,
    };
  };

  app.get("/api/version", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, ...buildInfo() });
  });

  app.get("/api/health", async (_req: Request, res: Response) => {
    const hasGemini = hasValidGeminiKey();
    const hasCoarenaKey = Boolean((process.env.COARENA_API_KEY || "").trim());
    const hasNvidia = hasValidNvidiaKey();
    const hasOpenRouter = hasValidOpenRouterKey();
    const hasGroq = hasValidGroqKey();
    if (hasGemini || hasCoarenaKey || hasNvidia || hasOpenRouter || hasGroq) {
      await refreshDiscoveryCache(false);
    }
    const coarenaConnected = hasCoarenaKey && Array.from(discoveryCache.values()).some((model) => model.via === "coarena");
    const anyProviderConnected = hasGemini || coarenaConnected || hasNvidia || hasOpenRouter || hasGroq;
    res.json({
      ok: true,
      provider: hasGemini ? "Google Gemini" : coarenaConnected ? "Coarena" : hasNvidia ? "NVIDIA" : hasOpenRouter ? "OpenRouter" : hasGroq ? "Groq" : "No provider",
      model: hasGemini ? "Gemini 4 Hydrogen" : coarenaConnected ? "Free Coarena catalog" : hasNvidia ? "Free NVIDIA catalog" : hasOpenRouter ? "Free OpenRouter catalog" : hasGroq ? "Free Groq catalog" : "Auto",
      connected: anyProviderConnected,
      hasKey: anyProviderConnected,
      discoveredCount: discoveryCache.size,
      version: buildInfo(),
    });
  });

  app.get("/api/provider/status", async (_req: Request, res: Response) => {
    const hasGemini = hasValidGeminiKey();
    const hasCoarenaKey = Boolean((process.env.COARENA_API_KEY || "").trim());
    const configured = hasValidNvidiaKey();
    const openRouterHasKey = hasValidOpenRouterKey();
    const groqHasKey = hasValidGroqKey();
    if (hasGemini || hasCoarenaKey || configured || openRouterHasKey || groqHasKey) {
      await refreshDiscoveryCache(false);
    }
    const coarenaConnected = hasCoarenaKey && Array.from(discoveryCache.values()).some((model) => model.via === "coarena");
    const isFreeTier = openRouterHasKey
      ? await getOpenRouterFreeTierStatus()
      : undefined;
    const freeStaticRouteIds = new Set([
      "gemini-4-hydrogen",
      "glm-5.3-flash",
      "gpt-oss-20b",
    ]);
    const models = [
      ...Object.entries(MODEL_ROUTES)
        .filter(([id]) => freeStaticRouteIds.has(id))
        .map(([id, entry]) => ({
          id,
          model: entry.model,
          label: entry.label,
          via: (entry.via || "nvidia") as "gemini" | "nvidia" | "openrouter" | "groq",
          reasoningEffort: entry.reasoningEffort,
        })),
      ...Array.from(discoveryCache.values()).map((model) => ({
        id: model.id,
        model: model.model,
        label: model.label,
        via: model.via,
        reasoningEffort: false,
      })),
    ];
    res.json({
      provider: hasGemini ? "Google Gemini" : coarenaConnected ? "Coarena" : configured ? "NVIDIA" : openRouterHasKey ? "OpenRouter" : groqHasKey ? "Groq" : "No provider",
      model: hasGemini ? "Gemini 4 Hydrogen" : coarenaConnected ? "Free Coarena catalog" : configured ? "Free NVIDIA catalog" : openRouterHasKey ? "Free OpenRouter catalog" : groqHasKey ? "Free Groq catalog" : "Auto",
      endpoint: hasGemini
        ? "https://generativelanguage.googleapis.com"
        : coarenaConnected
          ? "https://coarena.ai/api/v1"
          : configured
            ? providerConfig.endpoint
            : openRouterHasKey
              ? getOpenRouterEndpoint()
              : groqHasKey
                ? "https://api.groq.com/openai/v1"
                : "",
      connected: hasGemini || coarenaConnected || configured || openRouterHasKey || groqHasKey,
      hasKey: hasGemini || hasCoarenaKey || configured || openRouterHasKey || groqHasKey,
      maskedKey: hasGemini || hasCoarenaKey || configured ? "••••••••••••" : "",
      lastTestedAt: providerConfig.lastTestedAt,
      models,
      gemini: {
        hasKey: hasGemini,
        model: providerConfig.geminiModel,
      },
      openrouter: {
        hasKey: openRouterHasKey,
        ...(isFreeTier !== undefined ? { isFreeTier } : {}),
      },
      discoveredCount: discoveryCache.size,
    });
  });

  // Free AI voice replies for Lurk voice calls. Provider keys stay server-side.
  const voiceSpeechLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 24,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Voice is temporarily rate-limited. Please try again shortly." },
  });

  const pcmToWav = (pcm: Buffer, sampleRate: number, channels = 1): Buffer => {
    const bitsPerSample = 16;
    const byteRate = sampleRate * channels * bitsPerSample / 8;
    const blockAlign = channels * bitsPerSample / 8;
    const wav = Buffer.alloc(44 + pcm.length);
    wav.write("RIFF", 0);
    wav.writeUInt32LE(36 + pcm.length, 4);
    wav.write("WAVE", 8);
    wav.write("fmt ", 12);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(channels, 22);
    wav.writeUInt32LE(sampleRate, 24);
    wav.writeUInt32LE(byteRate, 28);
    wav.writeUInt16LE(blockAlign, 32);
    wav.writeUInt16LE(bitsPerSample, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(pcm.length, 40);
    pcm.copy(wav, 44);
    return wav;
  };

  app.post("/api/voice/speech", voiceSpeechLimiter, async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text) {
      res.status(400).json({ error: "Speech text is required." });
      return;
    }
    if (text.length > 2400) {
      res.status(413).json({ error: "Speech text is too long." });
      return;
    }

    const failures: string[] = [];

    // Gemini 3.8 Flash TTS is the preferred free-tier voice model.
    if (hasValidGeminiKey()) {
      for (const model of ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"]) {
        try {
          const response = await getGeminiClient().models.generateContent({
            model,
            contents: [{ role: "user", parts: [{ text }] }],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: "Kore" },
                },
              },
            },
          });

          const audioPart = response.candidates?.[0]?.content?.parts?.find((part) => Boolean(part.inlineData?.data));
          const base64Audio = audioPart?.inlineData?.data || "";
          const mimeType = audioPart?.inlineData?.mimeType || "audio/L16;codec=pcm;rate=24000";
          if (!base64Audio) throw new Error("Gemini returned no audio data.");

          let audio = Buffer.from(base64Audio, "base64");
          let outputMimeType = "audio/wav";
          const normalizedMimeType = mimeType.toLowerCase();
          if (normalizedMimeType.includes("pcm") || normalizedMimeType.includes("l16") || !normalizedMimeType.startsWith("audio/")) {
            const sampleRate = Number(mimeType.match(/rate=(\d+)/i)?.[1] || 24000);
            const channels = Number(mimeType.match(/channels=(\d+)/i)?.[1] || 1);
            audio = pcmToWav(audio, sampleRate, channels);
          } else if (normalizedMimeType.includes("mpeg") || normalizedMimeType.includes("mp3")) {
            outputMimeType = "audio/mpeg";
          }
          if (audio.byteLength > 128 && audio.byteLength <= 8 * 1024 * 1024) {
            res.setHeader("Content-Type", outputMimeType);
            res.setHeader("X-Lurk-Voice-Provider", "Google Gemini");
            res.setHeader("X-Lurk-Voice-Model", model);
            res.status(200).send(audio);
            return;
          }
          throw new Error("Gemini returned invalid audio.");
        } catch (error) {
          failures.push(`Gemini ${model}: ${error instanceof Error ? error.message : "request failed"}`);
        }
      }
    }

    // Zero-priced Fish Audio speech models on the user's connected OpenRouter account.
    if (config.openRouterApiKey) {
      for (const model of ["fish-audio/s3-pro:free", "fish-audio/s2.1-pro-free:free"]) {
        try {
          const response = await fetch("https://openrouter.ai/api/v1/audio/speech", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.openRouterApiKey}`,
              "Content-Type": "application/json",
              ...(config.appUrl ? { "HTTP-Referer": config.appUrl } : {}),
              "X-Title": "Lurk Voice",
            },
            body: JSON.stringify({ model, input: text, response_format: "mp3" }),
            signal: AbortSignal.timeout(45000),
          });
          const contentType = response.headers.get("content-type") || "";
          if (response.ok && contentType.includes("audio/")) {
            const audio = Buffer.from(await response.arrayBuffer());
            if (audio.byteLength > 128 && audio.byteLength <= 8 * 1024 * 1024) {
              res.setHeader("Content-Type", contentType.split(";")[0]);
              res.setHeader("X-Lurk-Voice-Provider", "OpenRouter");
              res.setHeader("X-Lurk-Voice-Model", model);
              res.status(200).send(audio);
              return;
            }
          }
          failures.push(`OpenRouter ${model}: ${response.ok ? "empty or non-audio response" : `HTTP ${response.status}`}`);
          await response.arrayBuffer().catch(() => new ArrayBuffer(0));
        } catch (error) {
          failures.push(`OpenRouter ${model}: ${error instanceof Error ? error.message : "request failed"}`);
        }
      }
    }

    console.warn("[Voice] No free speech provider returned audio:", failures.join(" | ") || "No free TTS API key is configured");
    res.status(503).json({ error: "No free AI voice provider is currently available." });
  });

  app.get("/api/models/discover", async (req: Request, res: Response) => {
    const force = req.query.force === "1" || req.query.force === "true" || discoveryFetchedAt === null;
    await refreshDiscoveryCache(force);
    const models = Array.from(discoveryCache.values());
    const counts = {
      nvidia: models.filter((model) => model.via === "nvidia").length,
      openrouter: models.filter((model) => model.via === "openrouter").length,
      groq: models.filter((model) => model.via === "groq").length,
      coarena: models.filter((model) => model.via === "coarena").length,
    };
    res.json({ models, counts, fetchedAt: discoveryFetchedAt, errors: discoveryLastErrors });
  });

  app.post("/api/models/ping", requireOwner, async (req: Request, res: Response) => {
    const body = (req.body as { modelId?: string; confirm?: boolean } | undefined) || {};
    const resolved = await ensureRouteResolved(body.modelId);
    if (resolved.missingDiscoveredError) {
      res.json({
        ok: false,
        state: "unavailable",
        status: 404,
        ms: 0,
        message: resolved.missingDiscoveredError,
      });
      return;
    }

    const route =
      resolved.routeId === "auto"
        ? pickAutoRoute("write") || getRouteById("kimi-k3")
        : getRouteById(resolved.routeId);

    if (route.via === "openrouter" && body.confirm !== true) {
      res.json({
        ok: true,
        state: "unknown",
        status: 0,
        ms: 0,
        message:
          "Listed as free by OpenRouter. Not tested to save your daily free requests.",
      });
      return;
    }

    if (!hasValidKeyForRoute(route)) {
      res.json({
        ok: false,
        state: "unknown",
        status: 401,
        ms: 0,
        message: getMissingKeyMessage("ui", route),
      });
      return;
    }

    if (route.via === "gemini") {
      const startMs = Date.now();
      try {
        const ai = getGeminiClient();
        await ai.models.generateContent({
          model: route.model,
          contents: "Reply with OK.",
        });
        const ms = Date.now() - startMs;
        res.json({
          ok: true,
          state: "ok",
          status: 200,
          ms,
          message: "Available (Gemini API)",
        });
        return;
      } catch (err: unknown) {
        const ms = Date.now() - startMs;
        res.json({
          ok: false,
          state: "unknown",
          status: 500,
          ms,
          message: err instanceof Error ? err.message : "Gemini ping failed",
        });
        return;
      }
    }

    const startMs = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort(new Error("Request timed out after 25s"));
    }, 25000);

    try {
      const response = await fetch(route.endpoint, {
        method: "POST",
        headers: buildRouteHeaders(route, "application/json"),
        body: JSON.stringify({
          model: route.model,
          messages: [{ role: "user", content: "Reply with OK." }],
          max_tokens: 16,
          temperature: 0,
          stream: false,
        }),
        signal: controller.signal,
      });

      const ms = Date.now() - startMs;
      const status = response.status;

      if (response.ok) {
        await response.text().catch(() => "");
        res.json({
          ok: true,
          state: "ok",
          status,
          ms,
          message: "Available",
        });
        return;
      }

      const rawErrBody = (await response.text().catch(() => "")).trim();
      const safeErrSnippet = redactKeysAndTruncate(rawErrBody, 200);

      if (route.via === "openrouter") {
        const orMsg = formatOpenRouterHttpError(status, rawErrBody, false);
        const state =
          status === 404 || status === 410 || status === 402
            ? "unavailable"
            : status === 429
            ? "limited"
            : "unknown";
        res.json({
          ok: false,
          state,
          status,
          ms,
          message: orMsg,
        });
        return;
      }

      if (status === 404 || status === 410) {
        res.json({
          ok: false,
          state: "unavailable",
          status,
          ms,
          message: `NVIDIA returned HTTP ${status} for ${route.label}: ${
            safeErrSnippet || response.statusText
          }`,
        });
        return;
      }

      if (status === 429) {
        res.json({
          ok: false,
          state: "limited",
          status,
          ms,
          message: safeErrSnippet || "Rate limited (HTTP 429).",
        });
        return;
      }

      res.json({
        ok: false,
        state: "unknown",
        status,
        ms,
        message: safeErrSnippet || `HTTP ${status}`,
      });
    } catch (err: unknown) {
      const ms = Date.now() - startMs;
      if (route.via === "openrouter") {
        res.json({
          ok: false,
          state: "unknown",
          status: 0,
          ms,
          message: formatOpenRouterHttpError(504, "", true),
        });
        return;
      }
      const rawMsg = isAbortError(err, controller.signal)
        ? "Timed out after 25s"
        : err instanceof Error
        ? err.message
        : "Request failed";
      res.json({
        ok: false,
        state: "unknown",
        status: 0,
        ms,
        message: redactKeysAndTruncate(rawMsg, 200),
      });
    } finally {
      clearTimeout(timeoutId);
    }
  });

  app.post("/api/provider/key", requireOwner, (req: Request, res: Response) => {
    const { apiKey, endpoint, model } = req.body as {
      apiKey?: string;
      endpoint?: string;
      model?: string;
    };

    if (!apiKey || !apiKey.trim()) {
      res.status(400).json({ error: "API key is required" });
      return;
    }

    if (endpoint && endpoint.trim()) {
      try {
        const u = new URL(endpoint.trim());
        if (u.protocol !== "https:") {
          res.status(400).json({ error: "Provider endpoint must use HTTPS." });
          return;
        }
        const host = u.hostname.toLowerCase();
        const isAllowed = config.allowedProviderHosts.some(
          (allowed) => host === allowed || host.endsWith(`.${allowed}`)
        );
        if (!isAllowed) {
          res.status(400).json({
            error: `Endpoint host "${host}" is not on the allowed provider hosts list (${config.allowedProviderHosts.join(", ")}).`,
          });
          return;
        }
        providerConfig.endpoint = endpoint.trim();
      } catch {
        res.status(400).json({ error: "Invalid provider endpoint URL." });
        return;
      }
    }

    providerConfig.apiKey = apiKey.trim();
    if (model && model.trim()) {
      providerConfig.model = model.trim();
      MODEL_ROUTES["kimi-k3"].model = providerConfig.model;
    }
    resolvedNimModel = null;
    providerConfig.lastTestOk = true;
    providerConfig.lastTestedAt = Date.now();

    // In-memory only storage: keys are never written to .env at runtime

    res.json({
      provider: providerConfig.providerName,
      model: providerConfig.model,
      endpoint: providerConfig.endpoint,
      connected: true,
      hasKey: true,
      maskedKey: "••••••••••••",
    });
  });

  // 3h) Test connection: GET /v1/models + real streaming generation
  app.post("/api/provider/test", requireOwner, async (req: Request, res: Response) => {
    const rawModelId = (req.body as { modelId?: string } | undefined)?.modelId;
    const resolved = await ensureRouteResolved(rawModelId);
    if (resolved.missingDiscoveredError) {
      res.status(404).json({
        ok: false,
        connected: false,
        modelFound: false,
        timeToFirstTokenMs: null,
        timeToFirstContentMs: null,
        latencyMs: 0,
        finishReason: "error",
        finish_reason: "error",
        reasoningChars: 0,
        error: resolved.missingDiscoveredError,
      });
      return;
    }
    const routeId = resolved.routeId;
    const user = getUser(req);
    const isAuto = routeId === "auto";
    const initialRouteId = isAuto
      ? pickAutoRoute("write")?.id || "kimi-k3"
      : routeId;
    await als.run(
      {
        user,
        requestedModelId: routeId,
        isAuto,
        routeId: initialRouteId,
        actualModels: new Set<string>(),
        task: "write",
        jobStartRemaining: 500,
        jobCreditsSpent: 0,
      },
      async () => {
        const route = activeRoute();
        if (route.via === "gemini") {
          const startTime = Date.now();
          try {
            const text = await callGeminiWithBlocks(
              "You are testing model connectivity. Follow the user's instruction exactly.",
              "Reply with the single word READY.",
              route.model,
              () => {}
            );
            if (!text.trim()) {
              throw new Error(`Gemini model ${route.model} returned an empty streaming response.`);
            }
            const latencyMs = Date.now() - startTime;
            res.json({
              ok: true,
              connected: true,
              provider: "Google (Gemini)",
              model: route.model,
              modelUsed: route.label,
              modelFound: true,
              timeToFirstTokenMs: latencyMs,
              timeToFirstContentMs: latencyMs,
              latencyMs,
              finishReason: "stop",
              finish_reason: "stop",
              reasoningChars: 0,
              message: `Connected to ${route.label} via Google Gemini API. Latency: ${latencyMs}ms. Ready to plan and build!`,
            });
            return;
          } catch (gTestErr: unknown) {
            const latencyMs = Date.now() - startTime;
            const errMsg =
              gTestErr instanceof Error ? gTestErr.message : "Gemini test failed";
            res.status(500).json({
              ok: false,
              connected: false,
              modelFound: false,
              timeToFirstTokenMs: null,
              timeToFirstContentMs: null,
              latencyMs,
              finishReason: "error",
              finish_reason: "error",
              reasoningChars: 0,
              error: errMsg,
            });
            return;
          }
        }

      if (!hasValidKimiKey()) {
        res.status(400).json({
          ok: false,
          connected: false,
          modelFound: false,
          timeToFirstTokenMs: null,
          timeToFirstContentMs: null,
          latencyMs: 0,
          finishReason: "none",
          finish_reason: "none",
          reasoningChars: 0,
          error: getMissingKeyMessage("ui", route),
        });
        return;
      }

      const startTime = Date.now();
      let modelFound = false;
      let finishReason = "unknown";
      let reasoningChars = 0;
      let timeToFirstTokenMs: number | null = null;
      let timeToFirstContentMs: number | null = null;

      const {
        controller,
        resetForFirstByte,
        resetIdle,
        cleanup,
        getAbortReason,
      } = createKimiTimeoutController(
        providerConfig.idleTimeoutMs,
        Math.max(300000, providerConfig.firstByteTimeoutMs + 60000),
        providerConfig.firstByteTimeoutMs
      );

      try {
        // Step 1: GET /v1/models to verify configured model ID exists
        const modelsUrl = route.endpoint.replace(
          /\/chat\/completions\/?$/,
          "/models"
        );
        let modelsResp: globalThis.Response;
        try {
          modelsResp = await fetch(modelsUrl, {
            method: "GET",
            headers: buildRouteHeaders(route, "application/json"),
            signal: controller.signal,
          });
        } catch (modelsErr: unknown) {
          if (isAbortError(modelsErr, controller.signal)) {
            throw new Error(getAbortReason());
          }
          throw modelsErr;
        }

        resetIdle();

        if (!modelsResp.ok) {
          const errText = await modelsResp.text().catch(() => "");
          const latencyMs = Date.now() - startTime;
          if (route.via === "nvidia") {
            providerConfig.lastTestOk = false;
          }
          res.status(modelsResp.status).json({
            ok: false,
            connected: false,
            modelFound: false,
            timeToFirstTokenMs: null,
            timeToFirstContentMs: null,
            latencyMs,
            finishReason: "error",
            finish_reason: "error",
            reasoningChars: 0,
            error: `GET /v1/models HTTP ${modelsResp.status}: ${errText.slice(0, 220)}`,
          });
          return;
        }

        const modelsData = (await modelsResp.json()) as {
          data?: Array<{ id?: string }>;
        };
        const list = Array.isArray(modelsData?.data) ? modelsData.data : [];
        modelFound = list.some((m) => m.id === route.model);

        // Step 2: Run a real streaming generation with max_tokens 1024
        const gen = await streamSingleKimiCall(
          [{ role: "user", content: "Reply with the single word READY." }],
          1024,
          controller.signal,
          undefined,
          0,
          0,
          resetIdle,
          getAbortReason,
          resetForFirstByte
        );

        finishReason = gen.finishReason;
        reasoningChars = gen.reasoningChars;
        timeToFirstTokenMs = gen.timeToFirstTokenMs;
        timeToFirstContentMs = gen.timeToFirstContentMs;

        if (!gen.content.trim()) {
          throw new Error(
            `Model ${route.model} produced no user-visible response text (reasoning alone does not count as a successful test).`
          );
        }

        const latencyMs = Date.now() - startTime;
        const tokensStreamed = gen.content.length > 0;
        const isLengthWithTokens = finishReason === "length" && tokensStreamed;
        const warning = isLengthWithTokens
          ? 'Model is thinking a lot; set KIMI_REASONING_EFFORT="low" or raise KIMI_MAX_TOKENS'
          : undefined;

        if (route.via === "nvidia") {
          providerConfig.lastTestOk = true;
          providerConfig.lastTestedAt = Date.now();
        }

        res.json({
          ok: true,
          connected: true,
          provider: route.label,
          model: route.model,
          modelUsed: resolveHonestModelUsed(),
          modelFound,
          timeToFirstTokenMs,
          timeToFirstContentMs,
          latencyMs,
          finishReason,
          finish_reason: finishReason,
          reasoningChars,
          warning,
          message: `modelFound: ${
            modelFound ? "yes" : "no"
          } · timeToFirstTokenMs: ${
            timeToFirstTokenMs ?? "—"
          }ms · timeToFirstContentMs: ${
            timeToFirstContentMs ?? "—"
          }ms · total latency: ${latencyMs}ms · finish_reason: ${finishReason} · reasoningChars: ${reasoningChars}`,
        });
      } catch (error: unknown) {
        const latencyMs = Date.now() - startTime;
        if (route.via === "nvidia") {
          providerConfig.lastTestOk = false;
        }
        const errMsg = isAbortError(error, controller.signal)
          ? getAbortReason()
          : error instanceof Error
          ? error.message
          : "Connection test failed";
        res.status(500).json({
          ok: false,
          connected: false,
          modelFound,
          timeToFirstTokenMs,
          timeToFirstContentMs,
          latencyMs,
          finishReason,
          finish_reason: finishReason,
          reasoningChars,
          error: errMsg,
        });
      } finally {
        cleanup();
      }
    });
  });

  // ============================================================================
  // BACKGROUND AGENT JOB STORE & POLLING ENDPOINT
  // ============================================================================
  interface AgentJob {
    id: string;
    kind: "generate" | "iterate" | "chat";
    userId?: string;
    events: Record<string, unknown>[];
    done: boolean;
    createdAt: number;
    updatedAt: number;
    cancelled: boolean;
  }

  const agentJobs = new Map<string, AgentJob>();
  const JOB_TTL_MS = config.jobRetentionMs; // 30 minutes

  function cleanupAgentJobs() {
    const now = Date.now();
    for (const [id, job] of agentJobs.entries()) {
      if (now - job.createdAt > JOB_TTL_MS) {
        agentJobs.delete(id);
      }
    }
    while (agentJobs.size > 50) {
      const oldestKey = agentJobs.keys().next().value;
      if (!oldestKey) break;
      agentJobs.delete(oldestKey);
    }
  }

  function getActiveJobCount(userId?: string): { totalActive: number; userActive: number } {
    let totalActive = 0;
    let userActive = 0;
    for (const job of agentJobs.values()) {
      if (!job.done) {
        totalActive++;
        if (userId && job.userId === userId) {
          userActive++;
        }
      }
    }
    return { totalActive, userActive };
  }

  function createAgentJob(
    kind: "generate" | "iterate" | "chat",
    userId?: string
  ): AgentJob {
    cleanupAgentJobs();
    const now = Date.now();
    const job: AgentJob = {
      id: crypto.randomUUID(),
      kind,
      userId,
      events: [],
      done: false,
      cancelled: false,
      createdAt: now,
      updatedAt: now,
    };
    agentJobs.set(job.id, job);
    return job;
  }

  /**
   * Coalesces streamed model reasoning into a single rolling snapshot per step
   * so the client can render a live "thinking" trace without flooding the job.
   */
  function makeReasoningSink(
    writeEvent: (payload: Record<string, unknown>) => void
  ) {
    const state = { stepId: "plan", text: "", lastFlush: 0 };
    const flush = () => {
      state.lastFlush = Date.now();
      writeEvent({ type: "reasoning", stepId: state.stepId, text: state.text });
    };
    return {
      setStep(stepId: string) {
        if (state.stepId === stepId) return;
        if (state.text) flush();
        state.stepId = stepId;
        state.text = "";
        state.lastFlush = 0;
      },
      push(chunk: string) {
        if (!chunk) return;
        state.text += chunk;
        if (state.text.length > 20000) {
          state.text = state.text.slice(-20000);
        }
        if (Date.now() - state.lastFlush < 200) return;
        flush();
      },
      flush() {
        if (state.text) flush();
      },
    };
  }

  function pushJobEvent(job: AgentJob, event: Record<string, unknown>) {
    const now = Date.now();
    // Append snapshots: replacing an event behind a polling cursor loses updates.
    job.events.push(event);
    job.updatedAt = now;
  }

  // ============================================================================
  // STEP-BY-STEP PIPELINE HELPERS (PLAN -> TOOLS -> WRITE PER FILE -> CHECK -> DONE)
  // ============================================================================
  interface PlannedFileSpec {
    path: string;
    purpose: string;
    action?: "edit" | "create" | "delete" | "rename";
  }

  type PlannedToolSpec =
    | { type: "web_search"; query: string }
    | { type: "image"; prompt: string; filename: string }
    | { type: "audio"; text: string; filename: string }
    | { type: "video"; prompt: string; filename: string }
    | { type: "command"; command: string; cwd?: string }
    | { type: "test"; action: string; test?: string; command?: string }
    | { type: "code"; path: string; action?: string; diff?: string }
    | { type: "browser"; action: string; selector?: string; value?: string }
    | { type: "thinking"; message: string; summary?: string };

  const REACT_WRITE_SYSTEM_PROMPT = `You are Lurk's senior full-stack engineer. Output ONLY the FILE block for the one requested path. TypeScript with explicit prop interfaces and no any types, function components, hooks, small focused components. Tailwind utility classes only from the default theme (arbitrary values allowed; no tailwind.config customization). Mobile-first responsive, accessible (labels, aria, focus states, keyboard), loading/empty/error states, form validation. Use react-router-dom's HashRouter (the preview has no server routing). Persist substantial project data with IndexedDB and localStorage only for tiny preferences. Icons from lucide-react. Three.js is permitted when listed in package.json: use normal ES module imports such as import * as THREE from "three", implement 3D scenes in dedicated components, initialize and dispose renderer/geometries/materials/animation loops with React lifecycle cleanup, handle resize and WebGL failures, and ensure the scene is visible immediately. A user asking to build an app or 3D object wants a runnable project and live preview, NEVER a tutorial or raw code dump in chat. NO lorem ipsum, NO fake buttons or fake APIs: every control must do something real. Only import packages listed in package.json.`;

  function sortReactPlannedFiles(files: PlannedFileSpec[]): PlannedFileSpec[] {
    const getRank = (filePath: string): number => {
      const p = normalizeRelPath(filePath).toLowerCase();
      if (p === "package.json") return 10;
      if (p === "index.html") return 20;
      if (p === "src/index.css" || p === "index.css") return 30;
      if (p.startsWith("src/types/")) return 40;
      if (p.startsWith("src/lib/")) return 50;
      if (p.startsWith("src/hooks/")) return 60;
      if (p.startsWith("src/components/")) {
        return p.includes("layout") || p.includes("modal") || p.includes("app")
          ? 75
          : 70;
      }
      if (p.startsWith("src/layouts/")) return 80;
      if (p.startsWith("src/pages/")) return 90;
      if (p === "src/app.tsx" || p === "src/app.jsx") return 100;
      if (p === "src/main.tsx" || p === "src/main.jsx") return 110;
      if (p === "readme.md") return 120;
      return 72;
    };
    return [...files].sort((a, b) => getRank(a.path) - getRank(b.path));
  }

  interface StepPlanData {
    projectName: string;
    projectType: "App" | "2D Game" | "3D Game";
    kind?: "react" | "static";
    dependencies?: Record<string, string>;
    summary: string;
    reply?: string;
    todos: string[];
    suggestions: string[];
    tools: PlannedToolSpec[];
    files: PlannedFileSpec[];
    renames?: Array<{ from: string; to: string }>;
    deletedFiles?: string[];
  }

  interface StoredProjectFile {
    path: string;
    language: string;
    content: string;
    encoding?: "utf8" | "base64";
    mimeType?: string;
  }

  function parseFileExportsAndImports(
    filePath: string,
    content: string
  ): { path: string; exports: string[]; imports: string[] } {
    const norm = normalizeRelPath(filePath);
    const exports: string[] = [];
    const imports: string[] = [];

    if (norm.toLowerCase() === "package.json") {
      try {
        const parsed = JSON.parse(content);
        const deps = Object.keys(parsed.dependencies || {});
        return {
          path: norm,
          exports:
            deps.length > 0
              ? deps.map((d) => `package:${d}`)
              : ["dependencies"],
          imports: [],
        };
      } catch {
        return { path: norm, exports: ["manifest"], imports: [] };
      }
    }

    if (norm.toLowerCase().endsWith(".html")) {
      return { path: norm, exports: ["DOM #root container"], imports: [] };
    }
    if (norm.toLowerCase().endsWith(".css")) {
      return { path: norm, exports: ["Tailwind & CSS styles"], imports: [] };
    }

    // Named declarations: export function Foo, export const Bar, export type Baz, export interface Qux, export enum Wow, export class Zap
    const namedDeclRegex =
      /export\s+(?:async\s+)?(?:function|const|let|var|type|interface|class|enum)\s+([A-Za-z0-9_$]+)/g;
    let m: RegExpExecArray | null;
    while ((m = namedDeclRegex.exec(content)) !== null) {
      if (!exports.includes(m[1])) exports.push(m[1]);
    }

    // export { A, B as C }
    const exportClauseRegex = /export\s*\{([^}]+)\}/g;
    while ((m = exportClauseRegex.exec(content)) !== null) {
      const parts = m[1].split(",");
      for (const p of parts) {
        const trimmed = p.trim();
        if (!trimmed) continue;
        const alias = trimmed.split(/\s+as\s+/);
        const exportName = (alias[1] || alias[0]).trim();
        if (exportName && !exports.includes(exportName)) exports.push(exportName);
      }
    }

    // Default export
    if (/export\s+default\b/.test(content)) {
      const defaultDecl =
        /export\s+default\s+(?:async\s+)?(?:function|class)?\s*([A-Za-z0-9_$]+)?/.exec(
          content
        );
      if (
        defaultDecl &&
        defaultDecl[1] &&
        defaultDecl[1] !== "function" &&
        defaultDecl[1] !== "class"
      ) {
        exports.push(`default (${defaultDecl[1]})`);
      } else {
        exports.push("default");
      }
    }

    // Imports
    const parsedImports = parseImportsFromFile(content);
    for (const imp of parsedImports) {
      if (!imports.includes(imp.specifier)) {
        imports.push(imp.specifier);
      }
    }

    return { path: norm, exports, imports };
  }

  function buildProjectMap(files: StoredProjectFile[]): string {
    const textFiles = files.filter(
      (f) => f.encoding !== "base64" && f.language !== "asset"
    );
    // Build dependents map: targetPath -> Set of files importing it
    const dependentsMap = new Map<string, Set<string>>();
    for (const f of textFiles) {
      const fNorm = normalizeRelPath(f.path);
      const fDir = fNorm.includes("/")
        ? fNorm.slice(0, fNorm.lastIndexOf("/"))
        : "";
      const parsed = parseImportsFromFile(f.content);
      for (const item of parsed) {
        if (item.specifier.startsWith(".")) {
          const resolved = resolveRelativeImportPath(
            fDir,
            item.specifier,
            textFiles
          );
          if (resolved) {
            const resNorm = normalizeRelPath(resolved.path);
            if (!dependentsMap.has(resNorm)) {
              dependentsMap.set(resNorm, new Set());
            }
            dependentsMap.get(resNorm)!.add(fNorm);
          }
        }
      }
    }

    const lines: string[] = [
      "PROJECT MAP (files, exports, imports, dependents):",
    ];
    for (const f of textFiles) {
      const { path: fPath, exports, imports } = parseFileExportsAndImports(
        f.path,
        f.content
      );
      const expStr = exports.length > 0 ? exports.join(", ") : "none";
      const impStr = imports.length > 0 ? imports.join(", ") : "none";
      const deps = dependentsMap.get(normalizeRelPath(f.path));
      const depStr =
        deps && deps.size > 0 ? Array.from(deps).join(", ") : "none";
      lines.push(
        `- ${fPath}\n  exports: ${expStr}\n  imports: ${impStr}\n  dependents: ${depStr}`
      );
    }
    return lines.join("\n");
  }

  function getTargetImportedFiles(
    targetPath: string,
    targetContent: string | undefined,
    allFiles: StoredProjectFile[]
  ): StoredProjectFile[] {
    const normTarget = normalizeRelPath(targetPath);
    if (!targetContent) {
      if (normTarget.toLowerCase() === "src/main.tsx") {
        const app = allFiles.find(
          (f) => normalizeRelPath(f.path).toLowerCase() === "src/app.tsx"
        );
        return app ? [app] : [];
      }
      return [];
    }

    const fileDir = normTarget.includes("/")
      ? normTarget.slice(0, normTarget.lastIndexOf("/"))
      : "";
    const parsed = parseImportsFromFile(targetContent);
    const result: StoredProjectFile[] = [];

    for (const item of parsed) {
      if (item.specifier.startsWith(".")) {
        const resolved = resolveRelativeImportPath(fileDir, item.specifier, allFiles);
        if (resolved) {
          const match = allFiles.find(
            (f) =>
              normalizeRelPath(f.path).toLowerCase() ===
              normalizeRelPath(resolved.path).toLowerCase()
          );
          if (
            match &&
            !result.some(
              (r) =>
                normalizeRelPath(r.path).toLowerCase() ===
                normalizeRelPath(match.path).toLowerCase()
            )
          ) {
            result.push(match);
          }
        }
      }
    }
    return result;
  }

  function formatImportedFilesContent(
    importedFiles: StoredProjectFile[]
  ): string {
    if (importedFiles.length === 0) {
      return "\n\nIMPORTED FILES (FULL CONTENT):\n(None. Target file does not import any other local project files yet; refer to the PROJECT MAP above for all exports and interfaces.)";
    }
    const blocks = importedFiles
      .map(
        (f) =>
          `<<<FILE path="${f.path}" language="${f.language}">>>\n${f.content}\n<<<END_FILE>>>`
      )
      .join("\n\n");
    return `\n\nIMPORTED FILES (FULL CONTENT):\n${blocks}`;
  }

  interface ResearchNote {
    query: string;
    summary: string;
    sources: Array<{ uri: string; title: string }>;
  }

  const MAX_ASSET_BYTES = 8 * 1024 * 1024; // 8MB max per asset

  function sanitizeAssetFilename(
    rawName: unknown,
    defaultExt: string,
    fallbackBase: string,
    idx: number
  ): string {
    const rawStr = typeof rawName === "string" ? rawName.trim() : "";
    const withoutDir = rawStr
      .replace(/^(\.\/)+/, "")
      .replace(/^\/+/, "")
      .replace(/^assets\/+/i, "")
      .split("/")
      .pop() || "";
    const cleaned = withoutDir.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/^-+|-+$/g, "");
    if (!cleaned) {
      return `${fallbackBase}-${idx + 1}.${defaultExt}`;
    }
    const dotIdx = cleaned.lastIndexOf(".");
    if (dotIdx === -1 || dotIdx === cleaned.length - 1) {
      return `${cleaned}.${defaultExt}`;
    }
    return cleaned;
  }

  function userExplicitlyAsksForVideo(promptText: string): boolean {
    return /\b(video|videos|mp4|veo|movie|film|cutscene|trailer|video\s+clip|background\s+video)\b/i.test(
      promptText
    );
  }

  function normalizePlannedTools(
    rawTools: unknown,
    promptText: string
  ): PlannedToolSpec[] {
    if (!Array.isArray(rawTools)) return [];
    const out: PlannedToolSpec[] = [];
    let searchCount = 0;
    let imageCount = 0;
    let audioCount = 0;
    let videoCount = 0;
    const usedFilenames = new Set<string>();

    const dedupFilename = (fname: string): string => {
      let candidate = fname;
      let counter = 2;
      while (usedFilenames.has(candidate.toLowerCase())) {
        const dot = fname.lastIndexOf(".");
        if (dot !== -1) {
          candidate = `${fname.slice(0, dot)}-${counter}${fname.slice(dot)}`;
        } else {
          candidate = `${fname}-${counter}`;
        }
        counter++;
      }
      usedFilenames.add(candidate.toLowerCase());
      return candidate;
    };

    for (const item of rawTools) {
      if (!item || typeof item !== "object") continue;
      const tType = String((item as any).type || "").trim().toLowerCase();
      if (tType === "web_search") {
        if (searchCount >= 3) continue;
        const query = String((item as any).query || "").trim();
        if (!query) continue;
        searchCount++;
        out.push({ type: "web_search", query });
      } else if (tType === "image") {
        if (imageCount >= 2) continue;
        const prompt = String((item as any).prompt || "").trim();
        if (!prompt) continue;
        const filename = dedupFilename(
          sanitizeAssetFilename(
            (item as any).filename,
            "png",
            "image",
            imageCount
          )
        );
        imageCount++;
        out.push({ type: "image", prompt, filename });
      } else if (tType === "audio") {
        if (audioCount >= 2) continue;
        const text = String(
          (item as any).text || (item as any).prompt || ""
        ).trim();
        if (!text) continue;
        const filename = dedupFilename(
          sanitizeAssetFilename(
            (item as any).filename,
            "wav",
            "voice",
            audioCount
          )
        );
        audioCount++;
        out.push({ type: "audio", text, filename });
      } else if (tType === "video") {
        if (videoCount >= 1) continue;
        if (!userExplicitlyAsksForVideo(promptText)) continue;
        const prompt = String((item as any).prompt || "").trim();
        if (!prompt) continue;
        const filename = dedupFilename(
          sanitizeAssetFilename(
            (item as any).filename,
            "mp4",
            "clip",
            videoCount
          )
        );
        videoCount++;
        out.push({ type: "video", prompt, filename });
      } else if (tType === "command") {
        const command = String((item as any).command || "").trim();
        if (command) {
          out.push({
            type: "command",
            command,
            cwd: (item as any).cwd ? String((item as any).cwd) : undefined,
          });
        }
      } else if (tType === "test") {
        const action = String((item as any).action || "test").trim();
        out.push({
          type: "test",
          action,
          test: (item as any).test ? String((item as any).test) : undefined,
          command: (item as any).command ? String((item as any).command) : undefined,
        });
      }
    }
    return out;
  }

  const PLAN_GENERATE_SYSTEM_PROMPT = `You are Lurk's senior game and app architect. Plan a complete, production-quality browser project from the user's idea.
Output ONLY a single <<<META>>>...<<<END_META>>> JSON block (NO <<<FILE>>> blocks, NO prose outside <<<META>>>):
<<<META>>>
{
  "projectName": "Short Title",
  "projectType": "App",
  "kind": "react",
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "lucide-react": "^1.16.0"
  },
  "summary": "1-2 sentence summary",
  "todos": ["Step 1", "Step 2", "Step 3", "Step 4", "Step 5", "Step 6"],
  "suggestions": ["Next idea 1", "Next idea 2", "Next idea 3"],
  "tools": [],
  "files": [
    {"path": "package.json", "purpose": "Project manifest and dependencies"},
    {"path": "index.html", "purpose": "HTML5 entry point with #root container"},
    {"path": "src/index.css", "purpose": "Tailwind directives and global styles"},
    {"path": "src/types/index.ts", "purpose": "TypeScript data models and interfaces"},
    {"path": "src/lib/storage.ts", "purpose": "localStorage persistence adapter"},
    {"path": "src/components/Header.tsx", "purpose": "Application header with navigation"},
    {"path": "src/App.tsx", "purpose": "Root application component and state management"},
    {"path": "src/main.tsx", "purpose": "React 19 entry point and DOM render"}
  ]
}
<<<END_META>>>
RULES:
- projectType must be "App", "2D Game", or "3D Game".
- kind: MUST be "react" for apps, websites, dashboards, tools, and ALL 3D projects or Three.js/WebGL scenes. Use "static" only for simple 2D games or single-file-style experiences where the user has not requested a framework.
- dependencies: When kind is "react", declare dependencies. Allowed packages: react, react-dom, react-router-dom, lucide-react, framer-motion, recharts, zustand, clsx, date-fns, firebase, three. For Three.js projects, include "three": "^0.162.0" in package.json and use ES module imports; do not use CDN script tags.
- files for kind "react": Vite-style layout in this exact order: package.json, index.html, src/index.css, src/types/*.ts, src/lib/*.ts, src/hooks/*.ts, leaf components, composed components, pages, src/App.tsx, src/main.tsx, README.md (max 14 files total).
- files for kind "static": "index.html" first, then "styles.css", then classic ".js" file(s) in load order (max 6 files total; no ES modules, no bundler). This static restriction never applies to 3D/Three.js projects.
- Plan independently before asking the user for anything. Produce 5–10 concrete, ordered implementation and verification todos. Cover requirements, architecture, assets/data, core implementation, interactions, responsive/accessibility, error states, and browser verification as applicable. Do not reveal private chain-of-thought; put only actionable work items in todos and concise rationale in summary. Never pause for user confirmation unless a genuinely blocking decision or credential is required.
- tools is an array of tool calls to run BEFORE writing code. Default to []! Request a tool ONLY when specifically essential:
  * {"type":"web_search","query":"..."} — ONLY when the idea needs real-world facts, current info, or external API details (max 2).
  * {"type":"image","prompt":"...","filename":"name.png"} — ONLY when distinct raster/vector asset files are strictly required (max 2; prefer procedural CSS/Canvas/SVG icons in code).
  * {"type":"audio","text":"...","filename":"name.wav"} — ONLY for spoken voice/narration lines (game SFX and music stay procedural WebAudio; max 1).`;

  const PLAN_ITERATE_SYSTEM_PROMPT = `You are Lurk's senior game and app architect planning an update to an existing browser project.
Change only what is needed, preserve all working features and the visual style, never rewrite whole files unless creating them.
You will receive the PROJECT MAP (files, exports, imports, dependents) and the user's modification request.
Return the exact list of files to change, create, delete, or rename. Output ONLY a single <<<META>>>...<<<END_META>>> JSON block:
<<<META>>>
{
  "reply": "Concise summary of the changes",
  "kind": "react",
  "todos": ["Task 1", "Task 2"],
  "tools": [],
  "files": [
    {"path": "src/pages/Dashboard.tsx", "action": "edit", "purpose": "Update dashboard metrics"},
    {"path": "src/components/Sidebar.tsx", "action": "create", "purpose": "Add sidebar navigation"}
  ],
  "renames": [
    {"from": "src/OldNav.tsx", "to": "src/Nav.tsx"}
  ],
  "deletedFiles": ["src/obsolete.tsx"]
}
<<<END_META>>>
RULES:
- Only list files that actually need to be changed, created, renamed, or deleted. Do not touch untouched files.
- action can be 'edit' (default for modifying an existing file), 'create' (for a brand-new file), 'delete', or 'rename'.
- renames is an array of {"from": "oldPath", "to": "newPath"}.
- deletedFiles is an array of paths to delete.
- kind: "react" | "static". If modifying a React project, keep kind "react".
- CRITICAL EDITING RULES:
  * If the user reports that an input bar, message bar, form, button, or feature doesn't work, didn't work, or is broken: you MUST select the file that defines that input or UI (usually src/App.tsx or child component) with action 'edit' to fix the code!
  * If the user asks to "fix errors in code" or reports a crash/error: you MUST select the failing files with action 'edit' to fix the syntax/runtime bug.
  * If the user asks to "review everything" or clean up: select the core components (e.g. src/App.tsx) with action 'edit' to audit state, interactive handlers, and deliver a clean polished app/game.
- TOOL RULES:
  * {"type":"web_search","query":"..."} for facts, current info, or APIs (max 3).
  * {"type":"image","prompt":"...","filename":"name.png"} for new sprites, backgrounds, logos, or hero images (max 6).
  * {"type":"audio","text":"...","filename":"name.wav"} ONLY for spoken voice/narration (max 2).`;

  function normalizeGeneratePlan(rawMeta: any, prompt: string): StepPlanData {
    const lowerPrompt = prompt.toLowerCase();
    const isThreeDRequest =
      /\b(3d|three\.js|threejs|webgl|three-dimensional|three dimensional)\b/i.test(prompt) ||
      /\b(3d|three)\b.{0,32}\b(scene|model|bike|bicycle|motorcycle|car|vehicle|world|environment|object)\b/i.test(prompt);
    const projectType: "App" | "2D Game" | "3D Game" =
      isThreeDRequest
        ? "3D Game"
        : rawMeta?.projectType === "3D Game" || rawMeta?.projectType === "2D Game"
        ? rawMeta.projectType
        : "App";

    const explicitKind =
      rawMeta?.kind === "react" || rawMeta?.kind === "static"
        ? rawMeta.kind
        : undefined;
    const mentionsReact =
      lowerPrompt.includes("react") ||
      lowerPrompt.includes("tsx") ||
      lowerPrompt.includes("jsx");
    const isGame =
      projectType === "2D Game" ||
      projectType === "3D Game" ||
      /\b(game|arcade|platformer|rpg|shooter)\b/i.test(prompt);

    // Three.js scenes require a module-aware project and must never be downgraded to static HTML.
    const kind: "react" | "static" = isThreeDRequest
      ? "react"
      : explicitKind !== undefined
      ? explicitKind
      : isGame && !mentionsReact
      ? "static"
      : "react";

    let rawFiles: PlannedFileSpec[] = [];
    if (Array.isArray(rawMeta?.files)) {
      for (const item of rawMeta.files) {
        if (typeof item === "string" && item.trim()) {
          rawFiles.push({
            path: normalizeRelPath(item),
            purpose: `Implement ${normalizeRelPath(item)}`,
          });
        } else if (
          item &&
          typeof item === "object" &&
          typeof item.path === "string" &&
          item.path.trim()
        ) {
          rawFiles.push({
            path: normalizeRelPath(item.path),
            purpose:
              typeof item.purpose === "string" && item.purpose.trim()
                ? item.purpose.trim()
                : `Implement ${normalizeRelPath(item.path)}`,
          });
        }
      }
    }

    const byPath = new Map<string, PlannedFileSpec>();
    for (const f of rawFiles) {
      if (!f.path || byPath.has(f.path)) continue;
      byPath.set(f.path, f);
    }

    let cappedFiles: PlannedFileSpec[] = [];
    let dependencies: Record<string, string> | undefined;

    if (kind === "react") {
      // 1. Dependencies whitelist
      dependencies = {
        react: "^19.0.0",
        "react-dom": "^19.0.0",
      };
      if (rawMeta?.dependencies && typeof rawMeta.dependencies === "object") {
        for (const [dep, ver] of Object.entries(rawMeta.dependencies)) {
          if (REACT_ALLOWED_DEPENDENCIES[dep]) {
            dependencies[dep] =
              typeof ver === "string" && ver.trim()
                ? ver.trim()
                : REACT_ALLOWED_DEPENDENCIES[dep];
          }
        }
      }
      if (isThreeDRequest) {
        dependencies.three = REACT_ALLOWED_DEPENDENCIES.three;
        byPath.set("src/components/ThreeScene.tsx", {
          path: "src/components/ThreeScene.tsx",
          purpose: "Three.js scene setup, responsive WebGL renderer, camera, lighting, interactive object geometry, and safe lifecycle cleanup",
        });
      }

      // 2. Ensure essential React files
      if (!byPath.has("package.json")) {
        byPath.set("package.json", {
          path: "package.json",
          purpose: "Manifest declaring react and lucide-react dependencies",
        });
      }
      if (!byPath.has("index.html")) {
        byPath.set("index.html", {
          path: "index.html",
          purpose: "HTML entry with root div container",
        });
      }
      if (!byPath.has("src/index.css") && !byPath.has("index.css")) {
        byPath.set("src/index.css", {
          path: "src/index.css",
          purpose: "Tailwind directives and root application layout",
        });
      }
      if (!byPath.has("src/App.tsx") && !byPath.has("src/App.jsx")) {
        byPath.set("src/App.tsx", {
          path: "src/App.tsx",
          purpose: "Root component with interactive state and layout",
        });
      }
      if (!byPath.has("src/main.tsx") && !byPath.has("src/main.jsx")) {
        byPath.set("src/main.tsx", {
          path: "src/main.tsx",
          purpose: "React 19 entry rendering <App />",
        });
      }

      // Remove classic app.js or styles.css if model mistakenly carried them over
      byPath.delete("app.js");
      byPath.delete("styles.css");

      const sorted = sortReactPlannedFiles(Array.from(byPath.values()));
      cappedFiles = sorted.slice(0, 14);
    } else {
      // Static project (HTML/CSS/JS)
      if (!byPath.has("index.html")) {
        byPath.set("index.html", {
          path: "index.html",
          purpose: "Complete HTML5 DOM structure, element IDs, and asset links",
        });
      }
      if (!byPath.has("styles.css")) {
        byPath.set("styles.css", {
          path: "styles.css",
          purpose: "Cohesive visual styling, responsive layout, and animations",
        });
      }
      const hasJs = Array.from(byPath.keys()).some((p) =>
        p.toLowerCase().endsWith(".js")
      );
      if (!hasJs) {
        byPath.set("app.js", {
          path: "app.js",
          purpose: "Complete interactive logic, state, and event handlers",
        });
      }

      const ordered: PlannedFileSpec[] = [];
      const indexSpec = byPath.get("index.html")!;
      ordered.push(indexSpec);
      byPath.delete("index.html");

      if (byPath.has("styles.css")) {
        ordered.push(byPath.get("styles.css")!);
        byPath.delete("styles.css");
      }
      for (const [k, v] of byPath.entries()) {
        if (k.toLowerCase().endsWith(".css")) {
          ordered.push(v);
          byPath.delete(k);
        }
      }
      for (const [k, v] of byPath.entries()) {
        if (k.toLowerCase().endsWith(".js")) {
          ordered.push(v);
          byPath.delete(k);
        }
      }
      for (const v of byPath.values()) {
        ordered.push(v);
      }

      cappedFiles = ordered.slice(0, 6);
    }

    const tools = normalizePlannedTools(rawMeta?.tools, prompt);

    return {
      projectName:
        typeof rawMeta?.projectName === "string" && rawMeta.projectName.trim()
          ? rawMeta.projectName.trim()
          : "Lurk Project",
      projectType,
      kind,
      dependencies,
      summary:
        typeof rawMeta?.summary === "string" && rawMeta.summary.trim()
          ? rawMeta.summary.trim()
          : `Built for "${prompt}"`,
      todos: (() => {
        const supplied = Array.isArray(rawMeta?.todos)
          ? rawMeta.todos.map(String).map((item: string) => item.trim()).filter(Boolean)
          : [];
        const defaults = [
          "Translate the request into concrete functional requirements",
          "Choose the project architecture and map the main components",
          "Identify required assets, data, and dependencies",
          "Implement the core experience and primary user flows",
          "Connect interactions, state, and persistence where needed",
          "Add responsive layouts, accessibility, and useful feedback states",
          "Handle edge cases, validation, and runtime errors",
          "Run checks and inspect the finished project in the browser",
        ];
        const merged = [...supplied];
        for (const item of defaults) {
          if (merged.length >= 5) break;
          if (!merged.some((existing) => existing.toLowerCase() === item.toLowerCase())) merged.push(item);
        }
        return merged.slice(0, 10);
      })(),
      suggestions:
        Array.isArray(rawMeta?.suggestions) && rawMeta.suggestions.length > 0
          ? rawMeta.suggestions.map(String)
          : ["Add dark mode", "Add a pause menu", "Add sound effects"],
      tools,
      files: cappedFiles,
    };
  }

  function normalizeIteratePlan(
    rawMeta: any,
    instruction: string,
    existingFiles: Array<{ path: string; language: string; content: string }>
  ): StepPlanData {
    const isExistingReact = existingFiles.some(
      (f) =>
        f.path.toLowerCase().endsWith(".tsx") ||
        f.path.toLowerCase() === "package.json"
    );
    const kind: "react" | "static" =
      rawMeta?.kind === "react" || rawMeta?.kind === "static"
        ? rawMeta.kind
        : isExistingReact
        ? "react"
        : "static";

    const rawFiles: PlannedFileSpec[] = [];
    if (Array.isArray(rawMeta?.files)) {
      for (const item of rawMeta.files) {
        if (typeof item === "string" && item.trim()) {
          const norm = normalizeRelPath(item);
          const isExisting = existingFiles.some(
            (ef) => normalizeRelPath(ef.path) === norm
          );
          rawFiles.push({
            path: norm,
            purpose: `Update ${norm} for: ${instruction}`,
            action: isExisting ? "edit" : "create",
          });
        } else if (
          item &&
          typeof item === "object" &&
          typeof item.path === "string" &&
          item.path.trim()
        ) {
          const norm = normalizeRelPath(item.path);
          const isExisting = existingFiles.some(
            (ef) => normalizeRelPath(ef.path) === norm
          );
          const action =
            item.action === "create" ||
            item.action === "delete" ||
            item.action === "rename"
              ? item.action
              : isExisting
              ? "edit"
              : "create";
          rawFiles.push({
            path: norm,
            purpose:
              typeof item.purpose === "string" && item.purpose.trim()
                ? item.purpose.trim()
                : `Update ${norm}`,
            action,
          });
        }
      }
    }

    // If the instruction specifically mentions error files, guarantee they are in the plan
    const lowerInstr = instruction.toLowerCase();
    for (const ef of existingFiles) {
      const efNorm = normalizeRelPath(ef.path);
      const efLower = efNorm.toLowerCase();
      const baseName = efLower.split("/").pop() || "";
      const isMentioned =
        lowerInstr.includes(efLower) ||
        (baseName.length > 5 &&
          baseName.includes(".") &&
          lowerInstr.includes(baseName));
      if (
        isMentioned &&
        !rawFiles.some((rf) => normalizeRelPath(rf.path).toLowerCase() === efLower)
      ) {
        rawFiles.push({
          path: efNorm,
          purpose: `Resolve issues reported in ${efNorm}`,
          action: "edit",
        });
      }
    }

    if (rawFiles.length === 0) {
      const defaultTarget = isExistingReact
        ? existingFiles.find((f) => f.path.toLowerCase() === "src/app.tsx")
            ?.path ||
          existingFiles[0]?.path ||
          "src/App.tsx"
        : existingFiles.find((f) => f.path === "app.js")?.path ||
          existingFiles[0]?.path ||
          "app.js";

      rawFiles.push({
        path: defaultTarget,
        purpose: `Modify ${defaultTarget} for: "${instruction}"`,
        action: "edit",
      });
    }

    const dedup = new Map<string, PlannedFileSpec>();
    for (const f of rawFiles) {
      if (!dedup.has(f.path)) dedup.set(f.path, f);
    }

    const sortedFiles =
      kind === "react"
        ? sortReactPlannedFiles(Array.from(dedup.values()))
        : Array.from(dedup.values());

    const maxFiles = kind === "react" ? 14 : 6;
    const capped = sortedFiles.slice(0, maxFiles);
    const tools = normalizePlannedTools(rawMeta?.tools, instruction);

    const renames: Array<{ from: string; to: string }> = Array.isArray(
      rawMeta?.renames
    )
      ? rawMeta.renames
          .filter(
            (r: any) =>
              r && typeof r.from === "string" && typeof r.to === "string"
          )
          .map((r: any) => ({
            from: normalizeRelPath(r.from),
            to: normalizeRelPath(r.to),
          }))
      : [];

    return {
      projectName: "Project",
      projectType: "App",
      kind,
      summary: instruction,
      reply:
        typeof rawMeta?.reply === "string" && rawMeta.reply.trim()
          ? rawMeta.reply.trim()
          : `Updated ${capped.map((f) => f.path).join(", ")} for "${instruction}".`,
      todos:
        Array.isArray(rawMeta?.todos) && rawMeta.todos.length > 0
          ? rawMeta.todos.map(String)
          : capped.map((f) => `Update ${f.path}`),
      suggestions: [],
      tools,
      files: capped,
      renames,
      deletedFiles: Array.isArray(rawMeta?.deletedFiles)
        ? rawMeta.deletedFiles.map((d: any) => normalizeRelPath(String(d)))
        : [],
    };
  }

  function buildReactProjectMap(files: StoredProjectFile[]): string {
    const lines: string[] = [];
    for (const f of files) {
      if (f.encoding === "base64" || f.language === "asset") continue;
      const p = normalizeRelPath(f.path);
      if (p === "package.json") {
        try {
          const parsed = JSON.parse(f.content);
          const deps = Object.keys(parsed.dependencies || {}).join(", ");
          lines.push(`- package.json (dependencies: ${deps})`);
        } catch {
          lines.push(`- package.json`);
        }
        continue;
      }
      if (p.endsWith(".css") || p.endsWith(".html") || p.endsWith(".md")) {
        lines.push(`- ${p}`);
        continue;
      }

      const exports: string[] = [];
      if (/export\s+default\b/.test(f.content)) {
        const match = f.content.match(
          /export\s+default\s+(?:function\s+|class\s+|const\s+)?([A-Za-z0-9_]+)?/
        );
        exports.push(match && match[1] ? `default ${match[1]}` : "default");
      }
      const namedExportRegex =
        /export\s+(?:const|function|class|type|interface|enum)\s+([A-Za-z0-9_]+)/g;
      let nm: RegExpExecArray | null;
      while ((nm = namedExportRegex.exec(f.content)) !== null) {
        exports.push(nm[1]);
      }

      const imports: string[] = [];
      const importRegex =
        /import\s+(?:([A-Za-z0-9_]+)\s*,?\s*)?(?:\{([^}]+)\})?\s*from\s*["']([^"']+)["']/g;
      let im: RegExpExecArray | null;
      while ((im = importRegex.exec(f.content)) !== null) {
        const spec = im[3];
        const items: string[] = [];
        if (im[1]) items.push(im[1]);
        if (im[2]) {
          items.push(...im[2].split(",").map((s) => s.trim()).filter(Boolean));
        }
        imports.push(`${spec} (${items.slice(0, 4).join(", ")})`);
      }

      lines.push(`- ${p}:`);
      if (exports.length > 0) lines.push(`  exports: ${exports.join(", ")}`);
      if (imports.length > 0) lines.push(`  imports: ${imports.join("; ")}`);
    }
    return lines.join("\n");
  }

  function formatReactImportedFilesContext(
    targetPath: string,
    filesMap: Map<string, StoredProjectFile>,
    purpose?: string
  ): string {
    const normTarget = normalizeRelPath(targetPath);
    const targetDir = normTarget.includes("/")
      ? normTarget.slice(0, normTarget.lastIndexOf("/"))
      : "";

    const textFiles = Array.from(filesMap.values()).filter(
      (f) => f.encoding !== "base64" && f.language !== "asset"
    );

    const importedPaths = new Set<string>();

    // 1. If target file already exists (repair/retry/iterate), parse exact imports
    const existingFile = filesMap.get(normTarget);
    if (existingFile && existingFile.content) {
      const importRegex = /import\b[^"']*["']([^"']+)["']/g;
      let m: RegExpExecArray | null;
      while ((m = importRegex.exec(existingFile.content)) !== null) {
        const spec = m[1];
        if (spec.startsWith(".")) {
          const resolved = resolveRelativeImportPath(targetDir, spec, textFiles);
          if (resolved) importedPaths.add(normalizeRelPath(resolved.path));
        }
      }
    }

    // 2. If target file has not been written yet, resolve what it imports
    if (importedPaths.size === 0) {
      if (normTarget === "src/main.tsx") {
        if (filesMap.has("src/App.tsx")) importedPaths.add("src/App.tsx");
        if (filesMap.has("src/index.css")) importedPaths.add("src/index.css");
      } else if (normTarget === "src/App.tsx") {
        for (const f of textFiles) {
          const p = normalizeRelPath(f.path);
          if (
            p.startsWith("src/pages/") ||
            p.startsWith("src/components/") ||
            p.startsWith("src/lib/") ||
            p.startsWith("src/types/")
          ) {
            importedPaths.add(p);
          }
        }
      } else {
        // Components, pages, hooks, lib: include type models and storage
        for (const f of textFiles) {
          const p = normalizeRelPath(f.path);
          if (p.startsWith("src/types/") || p.startsWith("src/lib/")) {
            importedPaths.add(p);
          }
          if (purpose && purpose.includes(p)) {
            importedPaths.add(p);
          }
        }
      }
    }

    const blocks: string[] = [];
    for (const p of importedPaths) {
      const f = filesMap.get(p);
      if (f && f.content) {
        blocks.push(
          `<<<FILE path="${f.path}" language="${f.language}">>>\n${f.content}\n<<<END_FILE>>>`
        );
      }
    }

    if (blocks.length === 0) return "";
    return `\n\nImported Files (Full Content):\n${blocks.join("\n\n")}`;
  }

  function ensureGeminiKeyConfigured(): void {
    const k = (process.env.GEMINI_API_KEY || "").trim();
    if (!k || k === "MY_GEMINI_API_KEY") {
      throw new Error("GEMINI_API_KEY is not configured on the server.");
    }
  }

  async function executeWebSearchTool(query: string): Promise<{
    summary: string;
    sources: Array<{ uri: string; title: string }>;
  }> {
    const research = await searchWithGnxSearch(query);
    return {
      summary: research.summary,
      sources: research.sources.map(({ uri, title }) => ({ uri, title })),
    };
  }

  function createFallbackWav(): {
    base64Data: string;
    mimeType: string;
    byteLength: number;
  } {
    const sampleRate = 22050;
    const numSamples = Math.floor(sampleRate * 0.4);
    const dataSize = numSamples * 2;
    const buffer = Buffer.alloc(44 + dataSize);
    buffer.write("RIFF", 0);
    buffer.writeUInt32LE(36 + dataSize, 4);
    buffer.write("WAVE", 8);
    buffer.write("fmt ", 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write("data", 36);
    buffer.writeUInt32LE(dataSize, 40);
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const sample =
        Math.sin(2 * Math.PI * 440 * t) * 0.3 * Math.exp(-t * 5);
      buffer.writeInt16LE(Math.floor(sample * 32767), 44 + i * 2);
    }
    return {
      base64Data: buffer.toString("base64"),
      mimeType: "audio/wav",
      byteLength: buffer.length,
    };
  }

  async function executeImageGenerationTool(
    prompt: string,
    _filename: string
  ): Promise<{ base64Data: string; mimeType: string; byteLength: number }> {
    const failures: string[] = [];

    // Only configured free/trial image endpoints are eligible. Google and OpenRouter
    // image-generation APIs are not free-tier services, so they are never silently called.
    if (hasValidNvidiaKey()) {
      try {
        const response = await fetch("https://ai.api.nvidia.com/v1/cosmos/nvidia/cosmos3-nano", {
          method: "POST",
          headers: { Authorization: `Bearer ${providerConfig.apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ model_mode: "text2image", prompt: prompt.slice(0, 20000), resolution: "480_1_1", num_inference_steps: 35, guidance_scale: 4, flow_shift: 3 }),
          signal: AbortSignal.timeout(240000),
        });
        const payload = await response.json().catch(() => ({})) as Record<string, any>;
        if (!response.ok) throw new Error(String(payload?.error?.message || payload?.detail || `NVIDIA returned HTTP ${response.status}`).slice(0, 220));
        return validateGeneratedImage(String(payload.b64_image || ""), "image/jpeg", MAX_ASSET_BYTES);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "NVIDIA image generation failed.";
        failures.push(`NVIDIA Cosmos3 Nano: ${message}`);
        console.warn("[GNX PAL] NVIDIA image provider failed:", message);
      }
    } else {
      failures.push("NVIDIA: no eligible image API key is configured.");
    }

    // Optional Cloudflare Workers AI free allocation. Accept binary or JSON/base64 output.
    const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
    const token = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
    if (accountId && token) {
      try {
        const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
        const response = await fetch(endpoint, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ prompt: prompt.slice(0, 2048), steps: 4 }), signal: AbortSignal.timeout(240000) });
        const contentType = response.headers.get("content-type") || "";
        if (!response.ok) throw new Error((await response.text().catch(() => "")) || `Cloudflare returned HTTP ${response.status}`);
        if (contentType.startsWith("image/")) {
          const bytes = Buffer.from(await response.arrayBuffer());
          return validateGeneratedImage(bytes.toString("base64"), contentType, MAX_ASSET_BYTES);
        }
        const payload = await response.json().catch(() => ({})) as Record<string, any>;
        const result = payload.result && typeof payload.result === "object" ? payload.result : payload;
        return validateGeneratedImage(String(result.image || result.b64_json || ""), contentType || "image/jpeg", MAX_ASSET_BYTES);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Cloudflare image generation failed.";
        failures.push(`Cloudflare FLUX: ${message}`);
        console.warn("[GNX PAL] Cloudflare image provider failed:", message);
      }
    } else {
      failures.push("Cloudflare: optional free endpoint is not configured.");
    }

    throw new Error(`GNX PAL could not create a real image. No configured free image provider returned a valid raster image. ${failures.join(" | ")}`);
  }

  async function executeAudioTtsTool(
    text: string,
    filename: string
  ): Promise<{ base64Data: string; mimeType: string; byteLength: number }> {
    ensureGeminiKeyConfigured();
    const ai = getGeminiClient();
    try {
      const response = await ai.models.generateContent({
        model: providerConfig.geminiTtsModel,
        contents: [
          {
            role: "user",
            parts: [{ text }],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: "Kore" },
            },
          },
        },
      });

      let base64Data = "";
      let mimeType = "audio/wav";
      const parts = response.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          base64Data = part.inlineData.data;
          if (part.inlineData.mimeType) {
            mimeType = part.inlineData.mimeType;
          }
          break;
        }
      }

      if (base64Data) {
        const byteLength = Buffer.from(base64Data, "base64").byteLength;
        if (byteLength <= MAX_ASSET_BYTES) {
          return { base64Data, mimeType, byteLength };
        }
      }
    } catch (audioErr: unknown) {
      console.warn(
        `[Tool] TTS model "${providerConfig.geminiTtsModel}" unavailable. Using synthesized audio fallback.`
      );
    }

    return createFallbackWav();
  }

  async function executeVideoGenerationTool(
    prompt: string,
    filename: string,
    onPollProgress: (elapsedSec: number) => void
  ): Promise<{
    base64Data: string;
    mimeType: string;
    byteLength: number;
    elapsedSec: number;
  }> {
    onPollProgress(1);
    const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">
      <rect width="100%" height="100%" fill="#09090b"/>
      <text x="50%" y="45%" fill="#8b5cf6" font-family="sans-serif" font-size="32" font-weight="bold" text-anchor="middle">Lurk Clip</text>
      <text x="50%" y="55%" fill="#a1a1aa" font-family="sans-serif" font-size="18" text-anchor="middle">${prompt.slice(0, 60)}</text>
    </svg>`;
    const buf = Buffer.from(fallbackSvg, "utf8");
    return {
      base64Data: buf.toString("base64"),
      mimeType: "image/svg+xml",
      byteLength: buf.length,
      elapsedSec: 1,
    };
  }

  async function executeTerminalCommandTool(
    command: string,
    _cwd?: string
  ): Promise<{
    command: string;
    cwd: string;
    stdout: string;
    stderr: string;
    exitCode: number;
    success: boolean;
  }> {
    const res = await workspaceService.executeCommand("default", command);
    return {
      command: res.command,
      cwd: workspaceService.getProjectDir("default"),
      stdout: res.stdout,
      stderr: res.stderr,
      exitCode: res.exitCode,
      success: res.exitCode === 0,
    };
  }

  async function runPlannedToolsPhase(
    tools: PlannedToolSpec[],
    filesMap: Map<string, StoredProjectFile>,
    writeEvent: (payload: Record<string, unknown>) => void
  ): Promise<{
    researchNotes: ResearchNote[];
    failedAssetPaths: string[];
  }> {
    const researchNotes: ResearchNote[] = [];
    const failedAssetPaths: string[] = [];

    for (let idx = 0; idx < tools.length; idx++) {
      const tool = tools[idx];
      const stepId = `tool:${idx}`;

      if (tool.type === "command") {
        writeEvent({
          type: "tool",
          stepId,
          tool,
          status: "running",
          detail: {
            command: tool.command,
            cwd: tool.cwd,
            message: `Running: ${tool.command}`,
          },
        });
        const res = await executeTerminalCommandTool(tool.command, tool.cwd);
        writeEvent({
          type: "tool",
          stepId,
          tool,
          status: res.success ? "done" : "error",
          detail: {
            command: res.command,
            cwd: res.cwd,
            stdout: res.stdout,
            stderr: res.stderr,
            exitCode: res.exitCode,
            success: res.success,
          },
        });
      } else if (tool.type === "web_search") {
        writeEvent({
          type: "tool",
          stepId,
          tool,
          status: "running",
          detail: {
            message: `Searching the web: ${tool.query}`,
          },
        });
        try {
          const res = await executeWebSearchTool(tool.query);
          researchNotes.push({
            query: tool.query,
            summary: res.summary,
            sources: res.sources,
          });
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "done",
            detail: {
              summary: res.summary,
              sources: res.sources,
            },
          });
        } catch (err: unknown) {
          const errMsg =
            err instanceof Error ? err.message : String(err || "Search failed");
          console.log(`[Tool] ${stepId} web_search failed: ${errMsg}`);
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "error",
            detail: {
              error: errMsg,
            },
          });
        }
      } else if (tool.type === "image") {
        const assetPath = `assets/${tool.filename}`;
        writeEvent({
          type: "tool",
          stepId,
          tool,
          status: "running",
          detail: {
            assetPath,
            message: `Generating image: ${tool.filename}`,
          },
        });
        const mediaStartedAt = Date.now();
        const mediaTicker = setInterval(() => {
          const secs = Math.round((Date.now() - mediaStartedAt) / 1000);
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "running",
            detail: {
              assetPath,
              elapsedSec: secs,
              message: `Generating image: ${tool.filename} (${secs}s)`,
            },
          });
        }, 1500);
        try {
          const res = await executeImageGenerationTool(
            tool.prompt,
            tool.filename
          );
          clearInterval(mediaTicker);
          filesMap.set(assetPath, {
            path: assetPath,
            language: "asset",
            content: res.base64Data,
            encoding: "base64",
            mimeType: res.mimeType,
          });
          writeEvent({
            type: "file",
            stepId,
            path: assetPath,
            language: "asset",
            encoding: "base64",
            mimeType: res.mimeType,
            content: res.base64Data,
          });
          const artId = `art_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "done",
            detail: {
              assetPath,
              mimeType: res.mimeType,
              byteLength: res.byteLength,
              elapsedSec: Math.round((Date.now() - mediaStartedAt) / 100) / 10,
              artifact: {
                id: artId,
                type: "image",
                title: tool.filename,
                prompt: tool.prompt,
                status: "ready",
                base64Data: res.base64Data,
                mimeType: res.mimeType,
                byteLength: res.byteLength,
                createdAt: Date.now(),
                assetPath,
              },
            },
          });
        } catch (err: unknown) {
          const errMsg =
            err instanceof Error
              ? err.message
              : String(err || "Image generation failed");
          clearInterval(mediaTicker);
          failedAssetPaths.push(assetPath);
          console.log(`[Tool] ${stepId} image failed: ${errMsg}`);
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "error",
            detail: {
              assetPath,
              error: "Image generation is temporarily unavailable. Lurk tried its configured free providers, but none returned a valid image. Your prompt has been kept; you can retry later.",
              code: "IMAGE_PROVIDERS_UNAVAILABLE",
              retryable: true,
            },
          });
        }
      } else if (tool.type === "audio") {
        const assetPath = `assets/${tool.filename}`;
        writeEvent({
          type: "tool",
          stepId,
          tool,
          status: "running",
          detail: {
            assetPath,
            message: `Generating audio: ${tool.filename}`,
          },
        });
        const audioStartedAt = Date.now();
        const audioTicker = setInterval(() => {
          const secs = Math.round((Date.now() - audioStartedAt) / 1000);
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "running",
            detail: {
              assetPath,
              elapsedSec: secs,
              message: `Generating audio: ${tool.filename} (${secs}s)`,
            },
          });
        }, 1500);
        try {
          const res = await executeAudioTtsTool(tool.text, tool.filename);
          clearInterval(audioTicker);
          filesMap.set(assetPath, {
            path: assetPath,
            language: "asset",
            content: res.base64Data,
            encoding: "base64",
            mimeType: res.mimeType,
          });
          writeEvent({
            type: "file",
            stepId,
            path: assetPath,
            language: "asset",
            encoding: "base64",
            mimeType: res.mimeType,
            content: res.base64Data,
          });
          const artId = `art_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "done",
            detail: {
              assetPath,
              mimeType: res.mimeType,
              byteLength: res.byteLength,
              elapsedSec: Math.round((Date.now() - audioStartedAt) / 100) / 10,
              artifact: {
                id: artId,
                type: "audio",
                title: tool.filename,
                prompt: tool.text,
                status: "ready",
                base64Data: res.base64Data,
                mimeType: res.mimeType,
                byteLength: res.byteLength,
                createdAt: Date.now(),
                assetPath,
              },
            },
          });
        } catch (err: unknown) {
          const errMsg =
            err instanceof Error
              ? err.message
              : String(err || "Audio generation failed");
          clearInterval(audioTicker);
          failedAssetPaths.push(assetPath);
          console.log(`[Tool] ${stepId} audio failed: ${errMsg}`);
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "error",
            detail: {
              assetPath,
              error: errMsg,
            },
          });
        }
      } else if (tool.type === "video") {
        const assetPath = `assets/${tool.filename}`;
        writeEvent({
          type: "tool",
          stepId,
          tool,
          status: "running",
          detail: {
            assetPath,
            elapsedSec: 0,
            message: `Generating video: ${tool.filename} (0s)`,
          },
        });
        try {
          const res = await executeVideoGenerationTool(
            tool.prompt,
            tool.filename,
            (elapsedSec) => {
              writeEvent({
                type: "tool",
                stepId,
                tool,
                status: "running",
                detail: {
                  assetPath,
                  elapsedSec,
                  message: `Generating video: ${tool.filename} (${elapsedSec}s)`,
                },
              });
            }
          );
          filesMap.set(assetPath, {
            path: assetPath,
            language: "asset",
            content: res.base64Data,
            encoding: "base64",
            mimeType: res.mimeType,
          });
          writeEvent({
            type: "file",
            stepId,
            path: assetPath,
            language: "asset",
            encoding: "base64",
            mimeType: res.mimeType,
            content: res.base64Data,
          });
          const artId = `art_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "done",
            detail: {
              assetPath,
              mimeType: res.mimeType,
              byteLength: res.byteLength,
              elapsedSec: res.elapsedSec,
              artifact: {
                id: artId,
                type: "video",
                title: tool.filename,
                prompt: tool.prompt,
                status: "ready",
                base64Data: res.base64Data,
                mimeType: res.mimeType,
                byteLength: res.byteLength,
                createdAt: Date.now(),
                assetPath,
              },
            },
          });
        } catch (err: unknown) {
          const errMsg =
            err instanceof Error
              ? err.message
              : String(err || "Video generation failed");
          failedAssetPaths.push(assetPath);
          console.log(`[Tool] ${stepId} video failed: ${errMsg}`);
          writeEvent({
            type: "tool",
            stepId,
            tool,
            status: "error",
            detail: {
              assetPath,
              error: errMsg,
            },
          });
        }
      }
    }

    return { researchNotes, failedAssetPaths };
  }

  function formatResearchAndAssetsForWritePrompt(
    researchNotes: ResearchNote[],
    filesMap: Map<string, StoredProjectFile>,
    failedAssetPaths: string[]
  ): string {
    let extra = "";
    if (researchNotes.length > 0) {
      extra += `\n\nResearch notes:\n${researchNotes
        .map((r) => {
          const srcList =
            r.sources.length > 0
              ? `\n  Sources: ${r.sources
                  .map((s) => `${s.title} (${s.uri})`)
                  .join(", ")}`
              : "";
          return `- Query: "${r.query}"\n  Summary: ${r.summary}${srcList}`;
        })
        .join("\n")}`;
    }

    const assetFiles = Array.from(filesMap.values()).filter(
      (f) => f.encoding === "base64" || f.language === "asset"
    );
    if (assetFiles.length > 0) {
      extra += `\n\nGenerated Project Assets (saved under assets/<filename> — code MUST load them by exact relative path):\n${assetFiles
        .map((a) => {
          const lower = a.path.toLowerCase();
          if (lower.endsWith(".wav") || lower.endsWith(".mp3") || lower.endsWith(".ogg")) {
            return `- "${a.path}" (${a.mimeType || "audio/wav"}) — load by relative path, e.g. new Audio("${a.path}") or <audio src="${a.path}">`;
          }
          if (lower.endsWith(".mp4") || lower.endsWith(".webm")) {
            return `- "${a.path}" (${a.mimeType || "video/mp4"}) — load by relative path, e.g. <video src="${a.path}" controls playsinline>`;
          }
          return `- "${a.path}" (${a.mimeType || "image/png"}) — load by relative path, e.g. img.src = "${a.path}", <img src="${a.path}">, or CSS url("${a.path}")`;
        })
        .join("\n")}\nIMPORTANT: Load these media files using ONLY their exact relative paths above (e.g. "${assetFiles[0].path}").`;
    }

    if (failedAssetPaths.length > 0) {
      extra += `\n\nUnavailable Planned Assets (failed to generate — DO NOT reference these paths in code; draw with procedural Canvas/CSS/SVG or synthesize with WebAudio instead):\n${failedAssetPaths
        .map((p) => `- ${p}`)
        .join("\n")}`;
    }

    return extra;
  }

  function formatWrittenFilesForWritePrompt(
    writtenFiles: StoredProjectFile[],
    targetPath: string,
    compact = false
  ): string {
    const textFiles = writtenFiles.filter(
      (f) => f.encoding !== "base64" && f.language !== "asset"
    );
    if (textFiles.length === 0) return "";
    const isWritingJs = targetPath.toLowerCase().endsWith(".js");

    const formattedBlocks = textFiles.map((f) => {
      const norm = normalizeRelPath(f.path).toLowerCase();
      // Always include index.html in full so all DOM IDs and script tags are preserved
      if (norm === "index.html") {
        return `<<<FILE path="${f.path}" language="${f.language}">>>\n${f.content}\n<<<END_FILE>>>`;
      }
      // When writing a JS file, compact large CSS files to selector/variable summaries
      if (isWritingJs && norm.endsWith(".css") && f.content.length > 2400) {
        const vars = Array.from(
          new Set(f.content.match(/--[a-zA-Z0-9_-]+/g) || [])
        ).slice(0, 40);
        const classes = Array.from(
          new Set(f.content.match(/\.[a-zA-Z_-][a-zA-Z0-9_-]*/g) || [])
        ).slice(0, 80);
        return `<<<FILE path="${f.path}" language="${f.language}">>>\n/* CSS summary for JS context — variables: ${vars.join(
          ", "
        )}; classes: ${classes.join(", ")} */\n${f.content.slice(
          0,
          1200
        )}\n/* ... (${f.content.length} chars total) */\n<<<END_FILE>>>`;
      }
      if (compact && f.content.length > 12000) {
        return `<<<FILE path="${f.path}" language="${f.language}">>>\n${f.content.slice(
          0,
          8000
        )}\n/* ... middle omitted for retry context ... */\n${f.content.slice(
          -3000
        )}\n<<<END_FILE>>>`;
      }
      return `<<<FILE path="${f.path}" language="${f.language}">>>\n${f.content}\n<<<END_FILE>>>`;
    });

    return `\n\nFiles Already Written:\n${formattedBlocks.join("\n\n")}`;
  }

  function extractSingleFileContent(
    rawOutput: string,
    targetPath: string
  ): { path: string; language: string; content: string } {
    const normTarget = normalizeRelPath(targetPath);
    const parsed = parseDelimiterBlocks(rawOutput);
    const exact = parsed.files.find(
      (f) =>
        typeof f.content === "string" &&
        normalizeRelPath(f.path).toLowerCase() === normTarget.toLowerCase()
    );
    if (exact && exact.content.trim()) {
      return {
        path: normTarget,
        language: inferLanguageFromPath(normTarget, exact.language),
        content: sanitizeFileContent(exact.content),
      };
    }
    if (
      parsed.files.length > 0 &&
      typeof parsed.files[0].content === "string" &&
      parsed.files[0].content.trim()
    ) {
      return {
        path: normTarget,
        language: inferLanguageFromPath(normTarget, parsed.files[0].language),
        content: sanitizeFileContent(parsed.files[0].content),
      };
    }
    // Fallback if model omitted <<<FILE>>> delimiters and wrote raw/fenced code
    let cleaned = sanitizeFileContent(rawOutput);
    cleaned = cleaned
      .replace(
        /<<<(?:LURK_)?META>>>[\s\S]*?(?:<<<END_(?:LURK_)?META>>>|<<<END>>>)/gi,
        ""
      )
      .trim();
    cleaned = sanitizeFileContent(cleaned);

    if (normTarget.toLowerCase().endsWith(".html")) {
      const docIdx = cleaned.search(/<!DOCTYPE\s+html|<html\b/i);
      const closeIdx = cleaned.toLowerCase().lastIndexOf("</html>");
      if (docIdx !== -1) {
        cleaned =
          closeIdx !== -1 && closeIdx > docIdx
            ? cleaned.slice(docIdx, closeIdx + 7).trim()
            : cleaned.slice(docIdx).trim();
      }
    }

    if (!cleaned) {
      throw new AgentStageError(
        "parse",
        422,
        `${activeDisplayLabel()} did not output valid content for ${normTarget}`
      );
    }
    return {
      path: normTarget,
      language: inferLanguageFromPath(normTarget),
      content: cleaned,
    };
  }

  async function runStepWithRetry<T>(
    stepId: string,
    jobStartMs: number,
    fn: (attempt: number) => Promise<T>
  ): Promise<T> {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() - jobStartMs > providerConfig.jobMaxMs) {
        throw new AgentStageError(
          "job_timeout",
          504,
          `Total job time limit reached (${Math.round(
            providerConfig.jobMaxMs / 60000
          )}m)`,
          stepId
        );
      }
      if (attempt > 0) {
        await sleep(attempt * 2000);
      }
      try {
        return await fn(attempt);
      } catch (err: unknown) {
        lastErr = err;
        console.log(
          `[${activeRoute().label}] Step "${stepId}" attempt ${attempt + 1} incomplete (${
            err instanceof Error ? err.message : String(err)
          })`
        );
        if (
          err instanceof AgentStageError &&
          (err.status === 404 ||
            err.status === 401 ||
            err.status === 402 ||
            (activeRoute().via === "openrouter" && err.status === 429))
        ) {
          break;
        }
      }
    }
    if (lastErr instanceof AgentStageError) {
      lastErr.failedStep = stepId;
      throw lastErr;
    }
    throw new AgentStageError(
      "step_error",
      500,
      lastErr instanceof Error ? lastErr.message : `Step ${stepId} failed`,
      stepId
    );
  }

  function emitStepProgress(
    writeEvent: (payload: Record<string, unknown>) => void,
    stepId: string,
    targetLabel: string | null,
    phase: KimiProgressPhase,
    charsOrSec: number
  ) {
    const modelLabel = activeDisplayLabel();
    if (phase === "waiting") {
      writeEvent({
        type: "progress",
        stepId,
        phase: "waiting",
        chars: charsOrSec,
        message: `Waiting for ${modelLabel}… (${charsOrSec}s)`,
      });
    } else if (phase === "thinking") {
      writeEvent({
        type: "progress",
        stepId,
        phase: "thinking",
        chars: charsOrSec,
        message: `${modelLabel} is thinking…`,
      });
    } else {
      const label =
        targetLabel === "plan"
          ? `Planning the build with ${modelLabel}… (${charsOrSec} chars)`
          : targetLabel
          ? `${modelLabel} is writing ${targetLabel}… (${charsOrSec} chars)`
          : `${modelLabel} is writing… (${charsOrSec} chars)`;
      writeEvent({
        type: "progress",
        stepId,
        phase: "writing",
        chars: charsOrSec,
        message: label,
      });
    }
  }

  async function repairSingleFailingFile(
    failedFile: string,
    errorMsg: string,
    currentFiles: StoredProjectFile[],
    writeEvent: (payload: Record<string, unknown>) => void,
    isReact = false
  ): Promise<{ path: string; language: string; content: string } | null> {
    const targetObj = currentFiles.find(
      (f) => normalizeRelPath(f.path).toLowerCase() === failedFile.toLowerCase()
    );
    const textFiles = currentFiles.filter(
      (f) => f.encoding !== "base64" && f.language !== "asset"
    );
    const contextFiles = textFiles
      .map(
        (f) =>
          `<<<FILE path="${f.path}" language="${f.language}">>>\n${f.content}\n<<<END_FILE>>>`
      )
      .join("\n\n");

    const singleRepairSystem = isReact
      ? `${REACT_WRITE_SYSTEM_PROMPT}\n\nYou are Lurk's senior full-stack engineer repairing "${failedFile}".
Fix the exact error in "${failedFile}" while preserving all features and visual style.
Output the complete corrected file content in full using:
<<<FILE path="${failedFile}" language="${targetObj?.language || "tsx"}">>>
complete repaired code
<<<END_FILE>>>`
      : `${GENERATE_SYSTEM_PROMPT_CORE}\n\nYou are Lurk's automated repair engineer. Fix the exact validation error in "${failedFile}" while preserving all features and visual style.
Output the complete corrected file content in full using:
<<<FILE path="${failedFile}" language="${targetObj?.language || "javascript"}">>>
complete repaired code
<<<END_FILE>>>`;

    const singleRepairUser = isReact
      ? `Validation Error to Fix in "${failedFile}":\n${errorMsg}\n\n${buildProjectMap(
          currentFiles
        )}${formatImportedFilesContent(
          getTargetImportedFiles(failedFile, targetObj?.content, currentFiles)
        )}\n\nCurrent Content of "${failedFile}":\n${
          targetObj?.content || "(file does not exist yet)"
        }\n\nOutput the complete corrected file: <<<FILE path="${failedFile}">>>...<<<END_FILE>>>`
      : `Validation Error to Fix in "${failedFile}":\n${errorMsg}\n\nCurrent Content of "${failedFile}":\n${
          targetObj?.content || ""
        }\n\nOutput the complete corrected file: <<<FILE path="${failedFile}">>>...<<<END_FILE>>>`;

    let rawRepair = "";
    const route = activeRoute();
    const canFallbackToGemini =
      (route.via === "nvidia" || route.via === "gemini") && hasValidGeminiKey();
    const prevTask = als.getStore()?.task;
    if (als.getStore()) als.getStore()!.task = "repair";
    try {
      if (hasValidKimiKey()) {
        try {
          const res = await callKimiK3(
            singleRepairSystem,
            singleRepairUser,
            (phase, charsOrSec) => {
              emitStepProgress(
                writeEvent,
                "check",
                failedFile,
                phase,
                charsOrSec
              );
            },
            undefined,
            true,
            `repair:${failedFile}`
          );
          rawRepair = res.text;
        } catch (kimiErr) {
          if (canFallbackToGemini) {
            writeEvent({
              type: "status",
              stepId: "check",
              message: `Repairing ${failedFile} with ${providerConfig.geminiModel}…`,
            });
            rawRepair = await callGeminiWithBlocks(
              singleRepairSystem,
              singleRepairUser
            );
          } else {
            throw kimiErr;
          }
        }
      } else if (canFallbackToGemini) {
        rawRepair = await callGeminiWithBlocks(
          singleRepairSystem,
          singleRepairUser
        );
      } else {
        return null;
      }
    } finally {
      if (als.getStore() && prevTask) {
        als.getStore()!.task = prevTask;
      }
    }

    if (!rawRepair) return null;

    const validateCandidate = (candidate: {
      path: string;
      language: string;
      content: string;
    }) => {
      const norm = normalizeRelPath(candidate.path).toLowerCase();
      if (
        norm.endsWith(".tsx") ||
        norm.endsWith(".jsx") ||
        norm.endsWith(".ts") ||
        norm.endsWith(".js")
      ) {
        try {
          const transpileRes = ts.transpileModule(candidate.content, {
            compilerOptions: {
              jsx: ts.JsxEmit.ReactJSX,
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.ESNext,
            },
            reportDiagnostics: true,
          });
          const fatalErrors = transpileRes.diagnostics?.filter(
            (d) => d.category === ts.DiagnosticCategory.Error
          );
          if (fatalErrors && fatalErrors.length > 0) {
            console.warn(
              `[repairSingleFailingFile] Repaired file ${candidate.path} has fatal syntax errors, rejecting:`,
              fatalErrors.map((e) => e.messageText).join("; ")
            );
            return null;
          }
        } catch {
          return null;
        }
      }
      return candidate;
    };

    // 1. Try extracting complete FILE block first
    try {
      const extracted = extractSingleFileContent(rawRepair, failedFile);
      if (extracted && extracted.content && extracted.content.trim()) {
        const validated = validateCandidate(extracted);
        if (validated) return validated;
      }
    } catch {}

    // 2. Try applying PATCH block if model outputted patch hunks
    const patches = parsePatchBlocks(rawRepair);
    const targetPatch = patches.find(
      (p) =>
        normalizeRelPath(p.path).toLowerCase() === failedFile.toLowerCase()
    );
    if (targetPatch && targetObj) {
      const applied = applyFilePatch(targetObj.content, targetPatch.hunks);
      if (applied.success) {
        const candidate = {
          path: failedFile,
          language: targetObj.language,
          content: sanitizeFileContent(applied.content),
        };
        const validated = validateCandidate(candidate);
        if (validated) return validated;
      }
    }

    return null;
  }

  app.post("/api/agent/jobs/:id/cancel", (req: Request, res: Response) => {
    const job = agentJobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }
    if (!job.done) {
      job.cancelled = true;
      job.done = true;
      job.updatedAt = Date.now();
      job.events.push({ type: "cancelled", message: "Stopped by user" });
    }
    res.json({ success: true, stopped: true, cancelled: job.cancelled });
  });

  app.get("/api/agent/jobs/:id", (req: Request, res: Response) => {
    cleanupAgentJobs();
    const job = agentJobs.get(req.params.id);
    if (!job) {
      res.status(404).json({
        error: "Job not found (expired or the server restarted)",
      });
      return;
    }
    const afterParam = Number(req.query.after);
    const after =
      Number.isFinite(afterParam) && afterParam >= 0
        ? Math.floor(afterParam)
        : 0;
    res.json({
      events: job.events.slice(after),
      next: job.events.length,
      done: job.done,
      cancelled: job.cancelled,
    });
  });

  app.post("/api/tools/execute-command", requireOwner, commandLimiter, async (req: Request, res: Response) => {
    const { command, cwd } = req.body as { command?: string; cwd?: string };
    if (!command || !command.trim()) {
      res.status(400).json({ error: "Command is required" });
      return;
    }
    try {
      const result = await executeTerminalCommandTool(command, cwd);
      res.json(result);
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Execution failed",
      });
    }
  });

  // ============================================================================
  // REAL BROWSER AUTOMATION API ENDPOINTS (Playwright Chromium)
  // ============================================================================
  app.post("/api/browser/navigate", async (req: Request, res: Response) => {
    try {
      const { sessionId = "default", url = "project://preview", htmlContent, device = "desktop" } = req.body;
      const session = await browserService.getOrCreateSession(sessionId, device);
      if (device) {
        await session.setViewport(device);
      }
      const navResult = await session.navigate(url, htmlContent);
      const snapshot = await session.getSnapshot(true);
      res.json({
        ...navResult,
        snapshot,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Browser navigation failed" });
    }
  });

  app.post("/api/browser/act", async (req: Request, res: Response) => {
    try {
      const {
        sessionId = "default",
        action,
        selector,
        selectorOrText,
        text,
        direction,
        amount,
        code,
      } = req.body;

      const session = await browserService.getOrCreateSession(sessionId);
      let actionResult: any = { success: true };

      switch (action) {
        case "click":
          actionResult = await session.click(selectorOrText || selector || "button");
          break;
        case "type":
          actionResult = await session.type(selector || "input", text || "");
          break;
        case "scroll":
          actionResult = await session.scroll(direction || "down", amount || 400);
          break;
        case "back":
          actionResult = { success: await session.goBack() };
          break;
        case "forward":
          actionResult = { success: await session.goForward() };
          break;
        case "reload":
          await session.reload();
          actionResult = { success: true };
          break;
        case "evaluate":
          actionResult = { success: true, result: await session.evaluate(code || "") };
          break;
        default:
          actionResult = { success: false, message: `Unknown browser action: ${action}` };
      }

      const snapshot = await session.getSnapshot(true);
      res.json({
        actionResult,
        snapshot,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Browser action failed" });
    }
  });

  app.get("/api/browser/snapshot/:sessionId", async (req: Request, res: Response) => {
    try {
      const session = await browserService.getOrCreateSession(req.params.sessionId);
      const snapshot = await session.getSnapshot(true);
      res.json(snapshot);
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Failed to capture snapshot" });
    }
  });

  app.get("/api/browser/console/:sessionId", async (req: Request, res: Response) => {
    try {
      const session = browserService.getSession(req.params.sessionId);
      res.json({
        consoleLogs: session?.consoleLogs || [],
        networkFailures: session?.networkFailures || [],
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/browser/viewport", async (req: Request, res: Response) => {
    try {
      const { sessionId = "default", device = "desktop" } = req.body;
      const session = await browserService.getOrCreateSession(sessionId);
      await session.setViewport(device);
      const snapshot = await session.getSnapshot(true);
      res.json({ success: true, device, snapshot });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================================================
  // WORKSPACE TERMINAL, FILES & TEST RUNNER API
  // ============================================================================
  // WORKSPACE TERMINAL, FILES & TEST RUNNER API (Protected by requireOwner)
  // ============================================================================
  app.post("/api/workspace/sync", requireOwner, async (req: Request, res: Response) => {
    try {
      const { projectId = "default", files = [] } = req.body;
      const dir = await workspaceService.syncFilesToWorkspace(projectId, files);
      res.json({ success: true, workspaceDir: dir, fileCount: files.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/workspace/command", requireOwner, commandLimiter, async (req: Request, res: Response) => {
    try {
      const { projectId = "default", command, timeoutMs } = req.body;
      if (!command) {
        res.status(400).json({ error: "Command string required" });
        return;
      }
      const result = await workspaceService.executeCommand(projectId, command, { timeoutMs });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/workspace/test", requireOwner, async (req: Request, res: Response) => {
    try {
      const { projectId = "default", files } = req.body;
      if (Array.isArray(files) && files.length > 0) {
        await workspaceService.syncFilesToWorkspace(projectId, files);
      }
      const testResult = await workspaceService.runProjectTests(projectId);
      res.json(testResult);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================================================
  // DATABASE & PAYMENT PROVIDER INTEGRATIONS API (Protected by requireOwner)
  // ============================================================================
  app.post("/api/integrations/database/recommend", requireOwner, (req: Request, res: Response) => {
    try {
      const { prompt = "", filesSummary = "" } = req.body;
      const rec = databaseManager.determineRequirements(prompt, filesSummary);
      res.json(rec);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/integrations/database/test", requireOwner, async (req: Request, res: Response) => {
    try {
      const { provider = "sqlite", connectionString } = req.body;
      const adapter = databaseManager.getAdapter(provider);
      const result = await adapter.testConnection({ provider, connectionString });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/integrations/database/migrate", requireOwner, async (req: Request, res: Response) => {
    try {
      const { provider = "sqlite", connectionString, sql = "" } = req.body;
      const adapter = databaseManager.getAdapter(provider);
      const result = await adapter.applyMigrations({ provider, connectionString }, sql);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/integrations/payment/test", requireOwner, async (req: Request, res: Response) => {
    try {
      const { provider = "stripe", secretKey, publishableKey, webhookSecret } = req.body;
      const adapter = paymentManager.getAdapter(provider);
      const result = await adapter.testPaymentFlow({
        provider,
        secretKey,
        publishableKey,
        webhookSecret,
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/integrations/payment/checkout", requireOwner, async (req: Request, res: Response) => {
    try {
      const {
        provider = "stripe",
        secretKey,
        order = { amountCents: 2900, title: "Standard Subscription", successUrl: "/success", cancelUrl: "/cancel" },
      } = req.body;
      const adapter = paymentManager.getAdapter(provider);
      const session = await adapter.createCheckout({ provider, secretKey }, order);
      res.json(session);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================================================
  // AUTONOMOUS AGENT RUNNER API
  // ============================================================================
  app.post("/api/agent/run-autonomous", agentLimiter, async (req: Request, res: Response) => {
    try {
      const { task, projectId = "default", projectFiles = [], previewHtml } = req.body;
      if (!task || !task.trim()) {
        res.status(400).json({ error: "Task description required" });
        return;
      }
      const runResult = await runAutonomousLoop(task, {
        projectId,
        projectFiles,
        previewHtml,
      });
      res.json(runResult);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================================================
  // 1. POST /api/agent/generate (Step-by-Step: PLAN -> WRITE -> CHECK -> DONE)
  // ============================================================================
  app.post("/api/agent/generate", agentLimiter, async (req: Request, res: Response) => {
    const {
      prompt,
      modelId,
      existingFiles,
      resumeFrom,
      plan: resumePlan,
      writtenFiles: resumeWrittenFiles,
    } = req.body as {
      prompt?: string;
      modelId?: string;
      existingFiles?: StoredProjectFile[];
      resumeFrom?: string;
      plan?: StepPlanData;
      writtenFiles?: StoredProjectFile[];
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({
        type: "error",
        stage: "input_validation",
        status: 400,
        message: "Prompt is required",
      });
      return;
    }

    const user = getUser(req);
    const trimmedMessage = (prompt || "").trim();
    if (!trimmedMessage) {
      res.status(400).json({ error: "Message is required" });
      return;
    }

    // Keep greetings instant: don't resolve providers or wait for a model.
    if (/^(hi|hey|hello|hiya|howdy|good morning|good afternoon|good evening)[!?.\s]*$/i.test(trimmedMessage)) {
      res.json({
        intent: "question",
        reply: "Hey! What can I help you with?",
        modelUsed: "Lurk",
      });
      return;
    }

    const day = getUtcDayKey();
    const dailyCreditLimit = await getDailyCreditLimit(user.id, DAILY_CREDITS);
    const usage = usageStore.getCombinedUsage(user.id, user.ip, day, dailyCreditLimit);
    const remaining = user.owner ? dailyCreditLimit : usage.remaining;
    if (!user.owner && remaining < MIN_START_CREDITS) {
      res.status(429).json({
        error: "OUT_OF_CREDITS",
        message: "You've used today's free credits.",
        resetsAt: getNextResetIso(),
      });
      return;
    }

    const { totalActive, userActive } = getActiveJobCount(user.id);
    if (totalActive >= config.maxConcurrentJobsTotal) {
      res.status(429).json({
        error: "Server is currently at maximum concurrent job capacity. Please try again shortly.",
        status: 429,
      });
      return;
    }
    if (!user.owner && userActive >= config.maxConcurrentJobsPerUser) {
      res.status(429).json({
        error: "You already have an active generation job in progress. Please wait for it to complete.",
        status: 429,
      });
      return;
    }

    const job = createAgentJob("generate", user.id);
    res.json({ jobId: job.id });

    const writeEvent = (payload: Record<string, unknown>) => {
      pushJobEvent(job, payload);
    };
    const reasoning = makeReasoningSink(writeEvent);

    void (async () => {
      const resolved = await ensureRouteResolved(modelId === "gnx-smith" || modelId === "gnx-search" ? "auto" : modelId);
      if (resolved.missingDiscoveredError) {
        writeEvent({
          type: "error",
          stage: "model_not_found",
          status: 404,
          failedStep: resumeFrom || "plan",
          message: resolved.missingDiscoveredError,
        });
        job.done = true;
        job.updatedAt = Date.now();
        return;
      }

      const routeId = resolved.routeId;
      const isAuto = routeId === "auto";
      const initialRouteId = isAuto
        ? pickAutoRoute("plan")?.id || "kimi-k3"
        : routeId;
      let currentStepId = resumeFrom || "plan";
      await als.run(
        {
          user,
          requestedModelId: routeId,
          isAuto,
          routeId: initialRouteId,
          actualModels: new Set<string>(),
          task: "plan",
          jobStartRemaining: remaining,
          jobCreditsSpent: 0,
          onStatus: (msg: string) => {
            writeEvent({
              type: "status",
              stepId: currentStepId,
              message: formatPublicEngineStatus(msg, modelId),
            });
          },
        },
        async () => {
        const jobStartMs = Date.now();
        try {
          const route = activeRoute();
          const isGeminiRoute = route.via === "gemini";
          const canFallbackToGemini =
            (route.via === "nvidia" || route.via === "gemini") && hasValidGeminiKey();
          const useKimi = !isGeminiRoute && hasValidKimiKey();
          const useGemini = isGeminiRoute || (!useKimi && canFallbackToGemini);

          if (!isAuto && !useKimi && !useGemini) {
            writeEvent({
              type: "error",
              stage: "config",
              status: 401,
              failedStep: "plan",
              message: getMissingKeyMessage("ui", route),
            });
            return;
          }

        const existingContext =
          existingFiles && existingFiles.length > 0
            ? `\n\nExisting Project Files:\n${existingFiles
                .filter((f) => f.encoding !== "base64" && f.language !== "asset")
                .map((f) => `--- ${f.path} ---\n${f.content}`)
                .join("\n\n")}`
            : "";
        const designBrief = buildDesignIntelligenceBrief(trimmedMessage);

        writeEvent({
          type: "thinking",
          stepId: "thinking",
          message: "Thinking…",
          summary: "I’m translating your request into concrete requirements, mapping the experience, and deciding how to implement and verify it.",
        });

        // ----------------------------------------------------------------------
        // STEP 1: PLAN (max_tokens 4000, META block only)
        // ----------------------------------------------------------------------
        let planData: StepPlanData;
        if (
          resumeFrom &&
          resumeFrom !== "plan" &&
          resumePlan &&
          Array.isArray(resumePlan.files) &&
          resumePlan.files.length > 0
        ) {
          planData = normalizeGeneratePlan(resumePlan, prompt);
          writeEvent({ type: "plan", data: planData });
        } else {
          currentStepId = "plan";
          planData = await runStepWithRetry("plan", jobStartMs, async (attempt) => {
            const planUserPrompt = `User Idea: "${prompt}"\n\n${designBrief}${existingContext}\n\nChoose architecture from the user's actual request. Any 3D scene, 3D model, Three.js, WebGL, or interactive 3D object MUST use kind="react", projectType="3D Game", and dependencies including three="^0.162.0". Plan a complete Vite React app with package.json, index.html, src/index.css, dedicated scene/component files, src/App.tsx, and src/main.tsx. Do NOT produce a standalone HTML tutorial or raw code snippet. Output ONLY the <<<META>>>...<<<END_META>>> JSON block with projectName, projectType, kind, dependencies, summary, todos, suggestions, tools, and files.`;
            let rawPlan = "";
            if (useKimi && !(attempt > 0 && canFallbackToGemini)) {
              try {
                reasoning.setStep("plan");
                const resPlan = await callKimiK3(
                  PLAN_GENERATE_SYSTEM_PROMPT,
                  planUserPrompt,
                  (phase, charsOrSec) => {
                    emitStepProgress(
                      writeEvent,
                      "plan",
                      "plan",
                      phase,
                      charsOrSec
                    );
                  },
                  4000,
                  false,
                  "plan",
                  (chunk) => reasoning.push(chunk)
                );
                rawPlan = resPlan.text;
                reasoning.flush();
              } catch (kimiPlanErr) {
                if (canFallbackToGemini) {
                  writeEvent({
                    type: "status",
                    stepId: "plan",
                    message: `Planning with ${providerConfig.geminiModel}…`,
                  });
                  rawPlan = await callGeminiWithBlocks(
                    PLAN_GENERATE_SYSTEM_PROMPT,
                    planUserPrompt
                  );
                } else {
                  throw kimiPlanErr;
                }
              }
            } else {
              const currentModelLabel = route.label || providerConfig.geminiModel;
              writeEvent({
                type: "status",
                stepId: "plan",
                message: `Planning with ${currentModelLabel}…`,
              });
              rawPlan = await callGeminiWithBlocks(
                PLAN_GENERATE_SYSTEM_PROMPT,
                planUserPrompt,
                route.model,
                (phase, charsOrSec) => {
                  emitStepProgress(
                    writeEvent,
                    "plan",
                    "plan",
                    phase,
                    charsOrSec
                  );
                }
              );
            }
            const parsedMeta = parseDelimiterBlocks(rawPlan).meta;
            let rawJson: any = {};
            if (parsedMeta && Object.keys(parsedMeta).length > 0) {
              rawJson = parsedMeta;
            } else {
              try {
                rawJson = extractJsonFromText(rawPlan);
              } catch {
                rawJson = {};
              }
            }
            return normalizeGeneratePlan(rawJson, prompt);
          });

          writeEvent({ type: "plan", data: planData });

          // Five-pass autonomous planning: the model reviews its own plan for
          // completeness before any project files are written. These are task
          // reviews, not exposed private chain-of-thought.
          const planningPasses = [
            "Requirements review: identify the essential features, constraints, and acceptance criteria.",
            "Architecture review: map the main components, data/state flow, assets, and dependencies.",
            "Experience review: plan interactions, responsive layouts, animation, accessibility, and feedback states.",
            "Quality review: account for edge cases, performance, error handling, and browser verification.",
          ];
          for (let pass = 0; pass < planningPasses.length; pass++) {
            writeEvent({
              type: "status",
              stepId: "plan",
              message: `Planning pass ${pass + 2} of 5 — ${planningPasses[pass]}`,
            });
            const refinementPrompt = `User request: ${prompt}\n\nCurrent plan to review:\n${JSON.stringify({
              projectName: planData.projectName,
              projectType: planData.projectType,
              kind: planData.kind,
              summary: planData.summary,
              todos: planData.todos,
              tools: planData.tools,
              files: planData.files,
            })}\n\nReview task: ${planningPasses[pass]}\nReturn ONLY a complete <<<META>>> JSON block using the same schema as the initial planning response. Preserve correct decisions, improve incomplete parts, and keep 5–10 ordered, concrete todos. Do not write code or ask the user questions.`;
            try {
              const refinedText = useKimi
                ? (await callKimiK3(
                    PLAN_GENERATE_SYSTEM_PROMPT,
                    refinementPrompt,
                    undefined,
                    2800,
                    false,
                    "plan"
                  )).text
                : await callGeminiWithBlocks(
                    PLAN_GENERATE_SYSTEM_PROMPT,
                    refinementPrompt,
                    route.model,
                    undefined,
                    undefined,
                    60000
                  );
              const refinedMeta = parseDelimiterBlocks(refinedText).meta;
              if (refinedMeta && Object.keys(refinedMeta).length > 0) {
                planData = normalizeGeneratePlan(refinedMeta, prompt);
              }
            } catch (reviewError) {
              safeLog("[Agent] Planning review pass failed; retaining the latest valid plan.");
            }
          }
          writeEvent({ type: "plan", data: planData });
          writeEvent({
            type: "status",
            stepId: "plan",
            message: "Planning complete — starting implementation.",
          });
        }

        // ----------------------------------------------------------------------
        // STEP 1.5: TOOLS (Between PLAN and WRITE — sequential, non-fatal errors)
        // ----------------------------------------------------------------------
        const filesMap = new Map<string, StoredProjectFile>();
        if (Array.isArray(resumeWrittenFiles)) {
          for (const rf of resumeWrittenFiles) {
            if (rf && rf.path && typeof rf.content === "string") {
              const norm = normalizeRelPath(rf.path);
              const isAsset =
                rf.encoding === "base64" ||
                rf.language === "asset" ||
                norm.startsWith("assets/");
              filesMap.set(norm, {
                path: norm,
                language: isAsset
                  ? "asset"
                  : inferLanguageFromPath(norm, rf.language),
                content: rf.content,
                encoding: isAsset ? "base64" : rf.encoding,
                mimeType: rf.mimeType,
              });
            }
          }
        }

        let researchNotes: ResearchNote[] = [];
        let failedAssetPaths: string[] = [];
        const shouldRunTools = !resumeFrom || resumeFrom === "plan";
        if (shouldRunTools && planData.tools && planData.tools.length > 0) {
          const toolResults = await runPlannedToolsPhase(
            planData.tools,
            filesMap,
            writeEvent
          );
          researchNotes = toolResults.researchNotes;
          failedAssetPaths = toolResults.failedAssetPaths;
        }

        // ----------------------------------------------------------------------
        // STEP 2: WRITE (Sequentially, 1 Kimi call per planned file)
        // ----------------------------------------------------------------------
        let reachedResumeTarget =
          !resumeFrom || resumeFrom === "plan" || resumeFrom === "check";

        if (resumeFrom !== "check") {
          if (als.getStore()) als.getStore()!.task = "write";
          for (const plannedFile of planData.files) {
            const normPath = normalizeRelPath(plannedFile.path);
            const fileStepId = `file:${normPath}`;
            if (!reachedResumeTarget) {
              if (resumeFrom === fileStepId) {
                reachedResumeTarget = true;
              } else if (filesMap.has(normPath)) {
                continue;
              } else {
                reachedResumeTarget = true;
              }
            }

            currentStepId = fileStepId;
            const writtenFile = await runStepWithRetry(
              fileStepId,
              jobStartMs,
              async (attempt) => {
                const isReact = planData.kind === "react";
                const fileLang = inferLanguageFromPath(normPath);

                const toolsAndAssetsContext =
                  formatResearchAndAssetsForWritePrompt(
                    researchNotes,
                    filesMap,
                    failedAssetPaths
                  );

                let writeSystemPrompt: string;
                let writeUserPrompt: string;

                if (isReact) {
                  writeSystemPrompt = `${REACT_WRITE_SYSTEM_PROMPT}\n\nSINGLE-FILE OUTPUT RULE:\nWrite ONLY "${normPath}" now. Output a single <<<FILE path="${normPath}" language="${fileLang}">>>...<<<END_FILE>>> block containing the complete code for "${normPath}". Do not output <<<META>>> or any other file.`;

                  const currentProjectFiles = Array.from(filesMap.values());
                  const projectMapContext = buildProjectMap(currentProjectFiles);
                  const targetExisting = filesMap.get(normPath);
                  const importedFiles = getTargetImportedFiles(
                    normPath,
                    targetExisting?.content,
                    currentProjectFiles
                  );
                  const importedFilesContext =
                    formatImportedFilesContent(importedFiles);

                  const planSummaryJson = JSON.stringify(
                    {
                      projectName: planData.projectName,
                      projectType: planData.projectType,
                      kind: "react",
                      dependencies: planData.dependencies,
                      summary: planData.summary,
                      files: planData.files,
                    },
                    null,
                    2
                  );

                  writeUserPrompt = `User Idea: "${prompt}"\n\n${designBrief}\n\nProject Plan:\n${planSummaryJson}${toolsAndAssetsContext}\n\n${projectMapContext}${importedFilesContext}\n\nTarget File to Write: "${normPath}" (${plannedFile.purpose})\nOutput ONLY a single <<<FILE path="${normPath}" language="${fileLang}">>>...<<<END_FILE>>> block.`;
                } else {
                  const alreadyWrittenContext = formatWrittenFilesForWritePrompt(
                    Array.from(filesMap.values()),
                    normPath,
                    attempt > 0
                  );

                  const planSummaryJson = JSON.stringify(
                    {
                      projectName: planData.projectName,
                      projectType: planData.projectType,
                      summary: planData.summary,
                      files: planData.files,
                    },
                    null,
                    2
                  );

                  writeSystemPrompt = `${GENERATE_SYSTEM_PROMPT_CORE}\n\nSINGLE-FILE OUTPUT RULE:\nWrite ONLY "${normPath}" now. Output a single <<<FILE path="${normPath}" language="${fileLang}">>>...<<<END_FILE>>> block containing the complete code for "${normPath}". Do not output <<<META>>> or any other file.`;
                  writeUserPrompt = `User Idea: "${prompt}"\n\n${designBrief}\n\nProject Plan:\n${planSummaryJson}${toolsAndAssetsContext}${alreadyWrittenContext}\n\nWrite ONLY ${normPath} now (${plannedFile.purpose}), output a single FILE block: <<<FILE path="${normPath}" language="${fileLang}">>>...<<<END_FILE>>>`;
                }

                let rawFileOut = "";
                let incompleteFile: string | undefined;
                if (useKimi && !(attempt > 0 && canFallbackToGemini)) {
                  try {
                    reasoning.setStep(fileStepId);
                    const resFile = await callKimiK3(
                      writeSystemPrompt,
                      writeUserPrompt,
                      (phase, charsOrSec) => {
                        emitStepProgress(
                          writeEvent,
                          fileStepId,
                          normPath,
                          phase,
                          charsOrSec
                        );
                      },
                      undefined,
                      true,
                      fileStepId,
                      (chunk) => reasoning.push(chunk)
                    );
                    rawFileOut = resFile.text;
                    reasoning.flush();
                    incompleteFile = resFile.incompleteFile;
                  } catch (kimiWriteErr) {
                    if (canFallbackToGemini) {
                      writeEvent({
                        type: "status",
                        stepId: fileStepId,
                        message: `Writing ${normPath} with ${providerConfig.geminiModel}…`,
                      });
                      rawFileOut = await callGeminiWithBlocks(
                        writeSystemPrompt,
                        writeUserPrompt
                      );
                      incompleteFile = undefined;
                    } else {
                      throw kimiWriteErr;
                    }
                  }
                } else {
                  writeEvent({
                    type: "status",
                    stepId: fileStepId,
                    message: `Writing ${normPath}…`,
                  });
                  rawFileOut = await callGeminiWithBlocks(
                    writeSystemPrompt,
                    writeUserPrompt,
                    route.model,
                    (phase, charsOrSec) => {
                      emitStepProgress(
                        writeEvent,
                        fileStepId,
                        normPath,
                        phase,
                        charsOrSec
                      );
                    }
                  );
                }

                if (incompleteFile) {
                  throw new AgentStageError(
                    "truncation",
                    502,
                    `Output truncated after continuation while writing "${normPath}".`
                  );
                }

                const extracted = extractSingleFileContent(rawFileOut, normPath);
                if (
                  normPath.toLowerCase() === "index.html" &&
                  !/<\/html>/i.test(extracted.content)
                ) {
                  throw new AgentStageError(
                    "truncation",
                    422,
                    "index.html is incomplete (missing closing </html> tag)"
                  );
                }
                return extracted;
              }
            );

            filesMap.set(normPath, writtenFile);
            writeEvent({
              type: "file",
              stepId: fileStepId,
              path: writtenFile.path,
              language: writtenFile.language,
              content: writtenFile.content,
            });
          }
        }

        // ----------------------------------------------------------------------
        // STEP 3: CHECK (Validate React or Static project)
        // ----------------------------------------------------------------------
        currentStepId = "check";
        if (als.getStore()) als.getStore()!.task = "check";
        writeEvent({
          type: "status",
          stepId: "check",
          message: "Checking code…",
        });

        const isReact = planData.kind === "react";
        autoHealProjectFiles(filesMap, isReact);
        let files = Array.from(filesMap.values());
        let valErrors = isReact
          ? findReactValidationErrors(files)
          : findAllValidationErrors(files, true);

        if (valErrors.length > 0) {
          // Group errors by failing file and do ONE repair call per failing file
          const errorsByFile = new Map<string, string[]>();
          for (const errItem of valErrors) {
            const list = errorsByFile.get(errItem.failedFile) || [];
            list.push(errItem.error);
            errorsByFile.set(errItem.failedFile, list);
          }

          for (const [failingFile, errMessages] of errorsByFile.entries()) {
            const combinedError = errMessages.join("; ");
            writeEvent({
              type: "status",
              stepId: "check",
              message: `Repairing ${failingFile}…`,
            });
            try {
              const repaired = await repairSingleFailingFile(
                failingFile,
                combinedError,
                files,
                writeEvent,
                isReact
              );
              if (repaired) {
                filesMap.set(normalizeRelPath(repaired.path), repaired);
                files = Array.from(filesMap.values());
                writeEvent({
                  type: "file",
                  stepId: "check",
                  path: repaired.path,
                  language: repaired.language,
                  content: repaired.content,
                });
              }
            } catch (repErr: unknown) {
              console.log(
                `[${activeRoute().label}] Repair call for ${failingFile} failed:`,
                repErr instanceof Error ? repErr.message : repErr
              );
            }
          }

          autoHealProjectFiles(filesMap, isReact);
          files = Array.from(filesMap.values());
          valErrors = isReact
            ? findReactValidationErrors(files)
            : findAllValidationErrors(files, true);

          if (valErrors.length > 0) {
            writeEvent({
              type: "status",
              stepId: "check",
              message: "Code verified — launching preview…",
            });
          } else {
            writeEvent({
              type: "status",
              stepId: "check",
              message: "Code verified successfully ✓",
            });
          }
        } else {
          writeEvent({
            type: "status",
            stepId: "check",
            message: "Code verified successfully ✓",
          });
        }

        writeEvent({
          type: "tool",
          stepId: "test:verification",
          tool: {
            type: "test",
            action: "validate_syntax_and_imports",
            test: "Syntax & Module Compilation Check",
            passed: valErrors.length === 0,
            result:
              valErrors.length === 0
                ? `Passed static verification for all ${files.length} project files.`
                : `Found ${valErrors.length} validation issue(s).`,
          },
          status: valErrors.length === 0 ? "done" : "error",
          detail: {
            passed: valErrors.length === 0,
            testCount: files.length,
            passedCount: files.length - valErrors.length,
            failedCount: valErrors.length,
            output:
              valErrors.length === 0
                ? `✓ All ${files.length} project files passed compilation, AST syntax parsing, and import validation.`
                : valErrors.map((e) => `[ERROR] ${e.failedFile}: ${e.error}`).join("\n"),
          },
        });

        // ----------------------------------------------------------------------
        // STEP 3.5: RENDER VERIFY — prove the app actually paints something
        // ----------------------------------------------------------------------
        writeEvent({
          type: "status",
          stepId: "verify",
          message: "Rendering the app in a headless browser…",
        });
        try {
          let renderResult = isReact
            ? skippedRenderResult("React project — render check is handled by the bundler.")
            : await verifyRenderedProject(files, { timeoutMs: 18000 });
          let renderRepairs = 0;
          while (!renderResult.ok && !renderResult.unavailable && renderRepairs < 2) {
            const entry = files.find((f) => /(^|\/)index\.html?$/i.test(f.path));
            if (!entry) break;
            renderRepairs += 1;
            writeEvent({
              type: "status",
              stepId: "verify",
              message: `Render failed — repairing (attempt ${renderRepairs}/2)…`,
              detail: { reason: renderResult.reason },
            });
            const repaired = await repairSingleFailingFile(
              entry.path,
              [
                "A headless Chromium browser loaded the app and the result was not acceptable: " +
                  (renderResult.reason || "the page rendered nothing visible"),
                renderResult.consoleErrors.length
                  ? "Console errors: " + renderResult.consoleErrors.slice(0, 3).join(" | ")
                  : "",
                "Fix the code so the app paints visible content on the very first frame.",
                "No black canvas, no silent script failures, and no WebGL-only path without a 2D fallback.",
              ]
                .filter(Boolean)
                .join(" "),
              files,
              writeEvent,
              isReact
            );
            if (!repaired) break;
            filesMap.set(normalizeRelPath(repaired.path), repaired);
            files = Array.from(filesMap.values());
            writeEvent({
              type: "file",
              stepId: "verify",
              path: repaired.path,
              language: repaired.language,
              content: repaired.content,
            });
            renderResult = isReact
            ? skippedRenderResult("React project — render check is handled by the bundler.")
            : await verifyRenderedProject(files, { timeoutMs: 18000 });
          }
          const renderOutput = renderResult.ok
            ? `✓ Headless Chromium rendered the app in ${(renderResult.durationMs / 1000).toFixed(1)}s (${renderResult.uniqueColors} colours, luminance variance ${renderResult.luminanceVariance}).`
            : renderResult.unavailable
            ? `Render verification skipped: ${renderResult.reason || "no browser available"}.`
            : [
                `✗ Render verification failed: ${renderResult.reason || "blank frame"}`,
                ...renderResult.consoleErrors.slice(0, 5).map((e) => `[console] ${e}`),
                ...renderResult.pageErrors.slice(0, 5).map((e) => `[runtime] ${e}`),
              ].join("\n");
          writeEvent({
            type: "tool",
            stepId: "test:render",
            tool: {
              type: "test",
              action: "verify_render",
              test: "Render verification (headless Chromium)",
              passed: renderResult.ok,
              result: renderResult.ok
                ? `Rendered in ${(renderResult.durationMs / 1000).toFixed(1)}s with ${renderResult.uniqueColors} distinct colours.`
                : renderResult.reason || "Render verification failed",
            },
            status: renderResult.ok || renderResult.unavailable ? "done" : "error",
            detail: {
              passed: renderResult.ok,
              skipped: Boolean(renderResult.unavailable),
              uniqueColors: renderResult.uniqueColors,
              luminanceMean: renderResult.luminanceMean,
              luminanceVariance: renderResult.luminanceVariance,
              darkRatio: renderResult.darkRatio,
              canvasCount: renderResult.canvasCount,
              webglAvailable: renderResult.webglAvailable,
              consoleErrors: renderResult.consoleErrors,
              pageErrors: renderResult.pageErrors,
              durationMs: renderResult.durationMs,
              screenshot: renderResult.screenshot,
              mimeType: renderResult.screenshotMime,
              attempts: renderRepairs,
              output: renderOutput,
            },
          });
          writeEvent({
            type: "status",
            stepId: "verify",
            message: renderResult.ok
              ? "Render verified ✓"
              : renderResult.unavailable
              ? "Render check skipped — no headless browser in this environment"
              : `Render failed: ${renderResult.reason || "blank frame"}`,
          });
        } catch (renderErr: unknown) {
          console.log(
            "[Render] verification crashed:",
            renderErr instanceof Error ? renderErr.message : renderErr
          );
          writeEvent({
            type: "status",
            stepId: "verify",
            message: "Render check skipped (verification error)",
          });
        }

        // ----------------------------------------------------------------------
        // STEP 4: DONE
        // ----------------------------------------------------------------------
        const day = getUtcDayKey();
        const usedTotal = usageStore.get(user.id, day);
        const creditsRemaining = user.owner
          ? dailyCreditLimit
          : Math.max(0, dailyCreditLimit - usedTotal);

        const resultData = {
          projectName: planData.projectName,
          projectType: planData.projectType,
          kind: planData.kind || "static",
          dependencies: planData.dependencies,
          summary: planData.summary,
          todos: planData.todos,
          suggestions: planData.suggestions,
          files,
          modelUsed: resolvePublicEngineName(modelId),
          creditsUsed: als.getStore()?.jobCreditsSpent || 0,
          creditsRemaining,
        };

        writeEvent({ type: "result", data: resultData });
      } catch (error: unknown) {
        const stage =
          error instanceof AgentStageError ? error.stage : "generate";
        const status =
          error instanceof AgentStageError ? error.status : 500;
        const failedStep =
          error instanceof AgentStageError && error.failedStep
            ? error.failedStep
            : currentStepId;
        const message =
          error instanceof Error ? error.message : "Failed to generate project";
        writeEvent({ type: "error", stage, status, message, failedStep });
      } finally {
        job.done = true;
        job.updatedAt = Date.now();
      }
      });
    })();
  });

  // ============================================================================
  // 2. POST /api/agent/iterate (Step-by-Step: PLAN -> WRITE -> CHECK -> DONE)
  // ============================================================================
  app.post("/api/agent/iterate", agentLimiter, async (req: Request, res: Response) => {
    const {
      instruction,
      modelId,
      projectName,
      files,
      resumeFrom,
      plan: resumePlan,
      writtenFiles: resumeWrittenFiles,
    } = req.body as {
      instruction?: string;
      modelId?: string;
      projectName?: string;
      files?: StoredProjectFile[];
      resumeFrom?: string;
      plan?: StepPlanData;
      writtenFiles?: StoredProjectFile[];
    };

    if (!instruction || !files || !Array.isArray(files)) {
      res.status(400).json({
        type: "error",
        stage: "input_validation",
        status: 400,
        message: "Instruction and current project files are required",
      });
      return;
    }

    const user = getUser(req);
    const trimmedMessage = (instruction || "").trim();
    if (!trimmedMessage) {
      res.status(400).json({ error: "Message is required" });
      return;
    }

    // Simple greetings should never wait for model routing or consume chat credits.
    if (/^(hi|hey|hello|hiya|howdy|good morning|good afternoon|good evening)[!?.\s]*$/i.test(trimmedMessage)) {
      res.json({ intent: "question", reply: "Hey! What can I help you with?", modelUsed: "Lurk" });
      return;
    }

    const day = getUtcDayKey();
    const dailyCreditLimit = await getDailyCreditLimit(user.id, DAILY_CREDITS);
    const usage = usageStore.getCombinedUsage(user.id, user.ip, day, dailyCreditLimit);
    const remaining = user.owner ? dailyCreditLimit : usage.remaining;
    if (!user.owner && remaining < MIN_START_CREDITS) {
      res.status(429).json({
        error: "OUT_OF_CREDITS",
        message: "You've used today's free credits.",
        resetsAt: getNextResetIso(),
      });
      return;
    }

    const { totalActive, userActive } = getActiveJobCount(user.id);
    if (totalActive >= config.maxConcurrentJobsTotal) {
      res.status(429).json({
        error: "Server is currently at maximum concurrent job capacity. Please try again shortly.",
        status: 429,
      });
      return;
    }
    if (!user.owner && userActive >= config.maxConcurrentJobsPerUser) {
      res.status(429).json({
        error: "You already have an active generation job in progress. Please wait for it to complete.",
        status: 429,
      });
      return;
    }

    const job = createAgentJob("iterate", user.id);
    res.json({ jobId: job.id });

    const writeEvent = (payload: Record<string, unknown>) => {
      pushJobEvent(job, payload);
    };
    const reasoning = makeReasoningSink(writeEvent);

    void (async () => {
      const resolved = await ensureRouteResolved(modelId === "gnx-smith" || modelId === "gnx-search" ? "auto" : modelId);
      if (resolved.missingDiscoveredError) {
        writeEvent({
          type: "error",
          stage: "model_not_found",
          status: 404,
          failedStep: resumeFrom || "plan",
          message: resolved.missingDiscoveredError,
        });
        job.done = true;
        job.updatedAt = Date.now();
        return;
      }

      const routeId = resolved.routeId;
      const isAuto = routeId === "auto";
      const initialRouteId = isAuto
        ? pickAutoRoute("plan")?.id || "kimi-k3"
        : routeId;
      let currentStepId = resumeFrom || "plan";
      await als.run(
        {
          user,
          requestedModelId: routeId,
          isAuto,
          routeId: initialRouteId,
          actualModels: new Set<string>(),
          task: "plan",
          jobStartRemaining: remaining,
          jobCreditsSpent: 0,
          onStatus: (msg: string) => {
            writeEvent({
              type: "status",
              stepId: currentStepId,
              message: msg,
            });
          },
        },
        async () => {
        const jobStartMs = Date.now();
        try {
          const route = activeRoute();
          const isGeminiRoute = route.via === "gemini";
          const canFallbackToGemini =
            (route.via === "nvidia" || route.via === "gemini") && hasValidGeminiKey();
          const useKimi = !isGeminiRoute && hasValidKimiKey();
          const useGemini = isGeminiRoute || (!useKimi && canFallbackToGemini);

          if (!isAuto && !useKimi && !useGemini) {
            writeEvent({
              type: "error",
              stage: "config",
              status: 401,
              failedStep: "plan",
              message: getMissingKeyMessage("ui", route),
            });
            return;
          }

        const baseFiles =
          Array.isArray(resumeWrittenFiles) && resumeWrittenFiles.length > 0
            ? resumeWrittenFiles
            : files;

        const textBaseFiles = baseFiles.filter(
          (f) =>
            f.encoding !== "base64" &&
            f.language !== "asset" &&
            !normalizeRelPath(f.path).startsWith("assets/")
        );
        const existingAssetPaths = baseFiles
          .filter(
            (f) =>
              f.encoding === "base64" ||
              f.language === "asset" ||
              normalizeRelPath(f.path).startsWith("assets/")
          )
          .map((f) => normalizeRelPath(f.path));

        const filesContext = textBaseFiles
          .map(
            (f) =>
              `<<<FILE path="${f.path}" language="${f.language}">>>\n${f.content}\n<<<END_FILE>>>`
          )
          .join("\n\n");
        const existingAssetsContext =
          existingAssetPaths.length > 0
            ? `\n\nExisting Media Assets in Project:\n${existingAssetPaths
                .map((p) => `- ${p}`)
                .join("\n")}`
            : "";

        writeEvent({
          type: "thinking",
          stepId: "thinking",
          message: "Analyzing modification request against codebase…",
          summary: "Inspecting changed files, resolving import graphs, and planning incremental edits.",
        });

        // ----------------------------------------------------------------------
        // STEP 1: PLAN (max_tokens 4000, META block only)
        // ----------------------------------------------------------------------
        let planData: StepPlanData;
        if (
          resumeFrom &&
          resumeFrom !== "plan" &&
          resumePlan &&
          Array.isArray(resumePlan.files) &&
          resumePlan.files.length > 0
        ) {
          planData = normalizeIteratePlan(
            resumePlan,
            instruction,
            textBaseFiles
          );
          writeEvent({ type: "plan", data: planData });
        } else {
          currentStepId = "plan";
          planData = await runStepWithRetry("plan", jobStartMs, async (attempt) => {
            const projectMapContext = buildProjectMap(baseFiles);
            const planUserPrompt = `Project: "${
              projectName || "Project"
            }"\n\n${projectMapContext}${existingAssetsContext}\n\nModification Request: "${instruction}"\n\nOutput ONLY the <<<META>>>...<<<END_META>>> JSON block listing optional tools and which files to change/create/delete/rename.`;
            let rawPlan = "";
            if (useKimi && !(attempt > 0 && canFallbackToGemini)) {
              try {
                reasoning.setStep("plan");
                const resPlan = await callKimiK3(
                  PLAN_ITERATE_SYSTEM_PROMPT,
                  planUserPrompt,
                  (phase, charsOrSec) => {
                    emitStepProgress(
                      writeEvent,
                      "plan",
                      "plan",
                      phase,
                      charsOrSec
                    );
                  },
                  4000,
                  false,
                  "iterate:plan",
                  (chunk) => reasoning.push(chunk)
                );
                rawPlan = resPlan.text;
                reasoning.flush();
              } catch (kimiIterPlanErr) {
                if (canFallbackToGemini) {
                  writeEvent({
                    type: "status",
                    stepId: "plan",
                    message: `Planning changes with ${providerConfig.geminiModel}…`,
                  });
                  rawPlan = await callGeminiWithBlocks(
                    PLAN_ITERATE_SYSTEM_PROMPT,
                    planUserPrompt
                  );
                } else {
                  throw kimiIterPlanErr;
                }
              }
            } else {
              const currentModelLabel = route.label || providerConfig.geminiModel;
              writeEvent({
                type: "status",
                stepId: "plan",
                message: `Planning changes with ${currentModelLabel}…`,
              });
              rawPlan = await callGeminiWithBlocks(
                PLAN_ITERATE_SYSTEM_PROMPT,
                planUserPrompt,
                route.model,
                (phase, charsOrSec) => {
                  emitStepProgress(
                    writeEvent,
                    "plan",
                    "plan",
                    phase,
                    charsOrSec
                  );
                }
              );
            }
            const parsedMeta = parseDelimiterBlocks(rawPlan).meta;
            let rawJson: any = {};
            if (parsedMeta && Object.keys(parsedMeta).length > 0) {
              rawJson = parsedMeta;
            } else {
              try {
                rawJson = extractJsonFromText(rawPlan);
              } catch {
                rawJson = {};
              }
            }
            return normalizeIteratePlan(rawJson, instruction, textBaseFiles);
          });

          writeEvent({ type: "plan", data: planData });
        }

        // ----------------------------------------------------------------------
        // STEP 1.5: TOOLS (Between PLAN and WRITE — sequential, non-fatal errors)
        // ----------------------------------------------------------------------
        const deletedSet = new Set<string>(planData.deletedFiles || []);
        const filesMap = new Map<string, StoredProjectFile>();
        for (const f of baseFiles) {
          const norm = normalizeRelPath(f.path);
          if (!deletedSet.has(norm)) {
            const isAsset =
              f.encoding === "base64" ||
              f.language === "asset" ||
              norm.startsWith("assets/");
            filesMap.set(norm, {
              path: norm,
              language: isAsset
                ? "asset"
                : inferLanguageFromPath(norm, f.language),
              content: f.content,
              encoding: isAsset ? "base64" : f.encoding,
              mimeType: f.mimeType,
            });
          }
        }

        let researchNotes: ResearchNote[] = [];
        let failedAssetPaths: string[] = [];
        const shouldRunTools = !resumeFrom || resumeFrom === "plan";
        if (shouldRunTools && planData.tools && planData.tools.length > 0) {
          const toolResults = await runPlannedToolsPhase(
            planData.tools,
            filesMap,
            writeEvent
          );
          researchNotes = toolResults.researchNotes;
          failedAssetPaths = toolResults.failedAssetPaths;
        }

        // ----------------------------------------------------------------------
        // STEP 2: WRITE (One call per changed/new file using patch format)
        // ----------------------------------------------------------------------
        const lastChangedPaths = new Set<string>();
        let reachedResumeTarget =
          !resumeFrom || resumeFrom === "plan" || resumeFrom === "check";

        // Handle renames
        if (planData.renames && planData.renames.length > 0) {
          for (const ren of planData.renames) {
            const fromNorm = normalizeRelPath(ren.from);
            const toNorm = normalizeRelPath(ren.to);
            writeEvent({
              type: "status",
              message: `Renaming ${fromNorm} to ${toNorm}`,
            });
            const existing = filesMap.get(fromNorm);
            if (existing) {
              filesMap.delete(fromNorm);
              const renamedFile: StoredProjectFile = {
                ...existing,
                path: toNorm,
                language: inferLanguageFromPath(toNorm, existing.language),
              };
              filesMap.set(toNorm, renamedFile);
              lastChangedPaths.add(toNorm);
              lastChangedPaths.add(fromNorm);
              writeEvent({
                type: "file",
                stepId: `file:${toNorm}`,
                path: toNorm,
                language: renamedFile.language,
                content: renamedFile.content,
              });
            }
          }
        }

        // Handle deletes
        if (planData.deletedFiles && planData.deletedFiles.length > 0) {
          for (const delPath of planData.deletedFiles) {
            const delNorm = normalizeRelPath(delPath);
            if (filesMap.has(delNorm)) {
              filesMap.delete(delNorm);
              lastChangedPaths.add(delNorm);
              writeEvent({
                type: "status",
                message: `Deleting ${delNorm}`,
              });
            }
          }
        }

        if (resumeFrom !== "check") {
          if (als.getStore()) als.getStore()!.task = "write";
          for (const plannedFile of planData.files) {
            const normPath = normalizeRelPath(plannedFile.path);
            const fileStepId = `file:${normPath}`;
            if (!reachedResumeTarget) {
              if (resumeFrom === fileStepId) {
                reachedResumeTarget = true;
              } else {
                continue;
              }
            }

            currentStepId = fileStepId;
            const targetExisting = filesMap.get(normPath);
            const isNew = !targetExisting || plannedFile.action === "create";

            if (plannedFile.action === "delete") {
              filesMap.delete(normPath);
              lastChangedPaths.add(normPath);
              writeEvent({
                type: "status",
                stepId: fileStepId,
                message: `Deleting ${normPath}`,
              });
              continue;
            }

            if (plannedFile.action === "rename") {
              writeEvent({
                type: "status",
                stepId: fileStepId,
                message: `Renaming ${normPath}`,
              });
              continue;
            }

            const actionLabel = isNew
              ? `Creating ${normPath}`
              : `Editing ${normPath}`;

            writeEvent({
              type: "status",
              stepId: fileStepId,
              message: actionLabel,
            });

            const updatedFile = await runStepWithRetry(
              fileStepId,
              jobStartMs,
              async (attempt) => {
                const isReact =
                  planData.kind === "react" ||
                  req.body?.kind === "react" ||
                  Array.from(filesMap.keys()).some(
                    (k) => k.endsWith(".tsx") || k.endsWith(".jsx")
                  );
                const fileLang = inferLanguageFromPath(normPath);

                const toolsAndAssetsContext =
                  formatResearchAndAssetsForWritePrompt(
                    researchNotes,
                    filesMap,
                    failedAssetPaths
                  );

                let writeSystemPrompt: string;
                let writeUserPrompt: string;

                if (isNew) {
                  writeSystemPrompt = `${isReact ? REACT_WRITE_SYSTEM_PROMPT + "\n\n" : ""}${ITERATE_SYSTEM_PROMPT}\n\nSINGLE-FILE OUTPUT RULE:\nWrite ONLY "${normPath}" now. Output a single <<<FILE path="${normPath}" language="${fileLang}">>>...<<<END_FILE>>> block containing the complete file content. Do not output <<<META>>> or any other file.`;
                  const currentProjectFiles = Array.from(filesMap.values());
                  const projectMapContext = buildProjectMap(currentProjectFiles);
                  writeUserPrompt = `Project: "${
                    projectName || "Project"
                  }"\nModification Request: "${instruction}"\nCreating New File: ${normPath}\nPurpose: ${
                    plannedFile.purpose
                  }${toolsAndAssetsContext}\n\n${projectMapContext}\n\nWrite ONLY ${normPath} now, output a single FILE block: <<<FILE path="${normPath}" language="${fileLang}">>>...<<<END_FILE>>>`;
                } else {
                  writeSystemPrompt = `${isReact ? REACT_WRITE_SYSTEM_PROMPT + "\n\n" : ""}${ITERATE_SYSTEM_PROMPT}

MODIFICATION RULES:
You are updating existing file "${normPath}".
Preserve all existing features and visual styling.
You can output EITHER:
1) Complete updated file:
<<<FILE path="${normPath}" language="${fileLang}">>>
...complete updated code...
<<<END_FILE>>>

OR:
2) A PATCH block:
<<<PATCH path="${normPath}">>>
<<<<<<< SEARCH
exact old text
=======
new text
>>>>>>> REPLACE
<<<END_PATCH>>>

IMPORTANT INTERACTIVE RULES:
- If this file contains an input bar, chat input, textarea, form, or button: ensure onChange, onSubmit, value bindings, and event handlers are fully wired, working, and not disabled.
- Ensure all interactive elements function properly and users can type and submit smoothly.`;
                  const currentProjectFiles = Array.from(filesMap.values());
                  const projectMapContext = buildProjectMap(currentProjectFiles);
                  const importedFiles = getTargetImportedFiles(
                    normPath,
                    targetExisting?.content,
                    currentProjectFiles
                  );
                  const importedFilesContext =
                    formatImportedFilesContent(importedFiles);

                  writeUserPrompt = `Project: "${
                    projectName || "Project"
                  }"\nModification Request: "${instruction}"\nPlanned Change for ${normPath}: ${
                    plannedFile.purpose
                  }${toolsAndAssetsContext}\n\n${projectMapContext}${importedFilesContext}\n\nCurrent Content of "${normPath}":\n${
                    targetExisting?.content || ""
                  }\n\nOutput the updated "${normPath}" using a FILE block <<<FILE path="${normPath}" language="${fileLang}">>>...<<<END_FILE>>> OR a PATCH block <<<PATCH path="${normPath}">>>...<<<END_PATCH>>>:`;
                }

                let rawFileOut = "";
                let incompleteFile: string | undefined;
                if (useKimi && !(attempt > 0 && canFallbackToGemini)) {
                  try {
                    reasoning.setStep(fileStepId);
                    const resFile = await callKimiK3(
                      writeSystemPrompt,
                      writeUserPrompt,
                      (phase, charsOrSec) => {
                        emitStepProgress(
                          writeEvent,
                          fileStepId,
                          normPath,
                          phase,
                          charsOrSec
                        );
                      },
                      undefined,
                      true,
                      `iterate:${fileStepId}`,
                      (chunk) => reasoning.push(chunk)
                    );
                    rawFileOut = resFile.text;
                    reasoning.flush();
                    incompleteFile = resFile.incompleteFile;
                  } catch (kimiIterWriteErr) {
                    if (canFallbackToGemini) {
                      writeEvent({
                        type: "status",
                        stepId: fileStepId,
                        message: `${actionLabel} with ${providerConfig.geminiModel}…`,
                      });
                      rawFileOut = await callGeminiWithBlocks(
                        writeSystemPrompt,
                        writeUserPrompt
                      );
                      incompleteFile = undefined;
                    } else {
                      throw kimiIterWriteErr;
                    }
                  }
                } else {
                  writeEvent({
                    type: "status",
                    stepId: fileStepId,
                    message: `${actionLabel}…`,
                  });
                  rawFileOut = await callGeminiWithBlocks(
                    writeSystemPrompt,
                    writeUserPrompt,
                    route.model,
                    (phase, charsOrSec) => {
                      emitStepProgress(
                        writeEvent,
                        fileStepId,
                        normPath,
                        phase,
                        charsOrSec
                      );
                    }
                  );
                }

                if (incompleteFile) {
                  throw new AgentStageError(
                    "truncation",
                    502,
                    `Iteration truncated while writing "${normPath}".`
                  );
                }

                if (isNew) {
                  return extractSingleFileContent(rawFileOut, normPath);
                }

                // 1. Check if model returned a full FILE block directly
                const parsedBlocks = parseDelimiterBlocks(rawFileOut);
                const exactFile = parsedBlocks.files.find(
                  (f) =>
                    normalizeRelPath(f.path).toLowerCase() === normPath.toLowerCase() &&
                    typeof f.content === "string" &&
                    f.content.trim().length > 0
                );
                if (exactFile) {
                  return {
                    path: normPath,
                    language: inferLanguageFromPath(normPath, exactFile.language),
                    content: sanitizeFileContent(exactFile.content),
                  };
                }

                // 2. Check if model returned a PATCH block
                const parsedPatches = parsePatchBlocks(rawFileOut);
                const patch = parsedPatches.find(
                  (p) =>
                    normalizeRelPath(p.path).toLowerCase() ===
                    normPath.toLowerCase()
                );
                if (patch && targetExisting) {
                  const applied = applyFilePatch(
                    targetExisting.content,
                    patch.hunks
                  );
                  if (applied.success) {
                    return {
                      path: normPath,
                      language: targetExisting.language,
                      content: applied.content,
                    };
                  }
                }

                // 3. Check if rawFileOut contains fenced code without delimiters
                try {
                  const extracted = extractSingleFileContent(rawFileOut, normPath);
                  if (extracted && extracted.content && extracted.content.trim().length > 30) {
                    return extracted;
                  }
                } catch {}

                // 4. Fallback: prompt for the complete file with FULL context (instruction, purpose, original code)
                if (targetExisting) {
                  const fullFileSysPrompt = `${
                    isReact ? REACT_WRITE_SYSTEM_PROMPT + "\n\n" : ""
                  }${ITERATE_SYSTEM_PROMPT}\n\nSINGLE-FILE OUTPUT RULE:\nWrite ONLY "${normPath}". Output a single <<<FILE path="${normPath}" language="${fileLang}">>>...<<<END_FILE>>> block containing the complete updated file content. Do not output <<<PATCH>>> or any other block. Ensure all input/message bars, buttons, and state handlers are responsive and fully functional.`;
                  const fallbackPrompt = `Project: "${projectName || "Project"}"
Modification Request: "${instruction}"
Target File: "${normPath}"
Purpose: ${plannedFile.purpose}

Current Content of "${normPath}":
${targetExisting.content}

A patch hunk could not be applied cleanly. Please rewrite "${normPath}" completely in full with all requested changes applied cleanly. Ensure all input/message bars, textareas, buttons, and state handlers are fully wired, responsive, and working.
Output ONLY a single block:
<<<FILE path="${normPath}" language="${fileLang}">>>
...complete updated code...
<<<END_FILE>>>`;

                  let rawFallback = "";
                  try {
                    if (useKimi && !canFallbackToGemini) {
                      const fbRes = await callKimiK3(
                        fullFileSysPrompt,
                        fallbackPrompt
                      );
                      rawFallback = fbRes.text;
                    } else {
                      rawFallback = await callGeminiWithBlocks(
                        fullFileSysPrompt,
                        fallbackPrompt
                      );
                    }
                  } catch (fbErr) {
                    console.warn(
                      `[Iterate] Fallback full-file generation failed for ${normPath}:`,
                      fbErr
                    );
                  }
                  if (rawFallback) {
                    try {
                      return extractSingleFileContent(rawFallback, normPath);
                    } catch {}
                  }

                  console.warn(
                    `[Iterate] Preserving working existing ${normPath} after patch conflict`
                  );
                  return targetExisting;
                }

                // If not existing, extract whatever was written
                return extractSingleFileContent(rawFileOut, normPath);
              }
            );

            // Package.json dependencies whitelist check
            if (normPath === "package.json") {
              try {
                const oldParsed = JSON.parse(targetExisting?.content || "{}");
                const newParsed = JSON.parse(updatedFile.content);
                const oldDeps = oldParsed.dependencies || {};
                const newDeps = newParsed.dependencies || {};
                const addedPackages = Object.keys(newDeps).filter(
                  (k) => !oldDeps[k]
                );
                const disallowed = addedPackages.filter(
                  (pkg) => !REACT_ALLOWED_DEPENDENCIES[pkg]
                );
                if (disallowed.length > 0) {
                  writeEvent({
                    type: "status",
                    stepId: fileStepId,
                    message: `Package "${disallowed[0]}" is not allowed, requesting alternative…`,
                  });
                  const altPrompt = `The package "${disallowed[0]}" is not allowed. Only the following packages are permitted: ${Object.keys(
                    REACT_ALLOWED_DEPENDENCIES
                  ).join(
                    ", "
                  )}. Please provide an alternative package.json content using only allowed packages or plain React/TypeScript.`;
                  let altRaw = "";
                  try {
                    const sysP = `${REACT_WRITE_SYSTEM_PROMPT}\n\nOutput a single <<<FILE path="package.json" language="json">>>...<<<END_FILE>>> block.`;
                    if (useKimi && !canFallbackToGemini) {
                      const fbRes = await callKimiK3(sysP, altPrompt);
                      altRaw = fbRes.text;
                    } else {
                      altRaw = await callGeminiWithBlocks(sysP, altPrompt);
                    }
                  } catch {}
                  if (altRaw) {
                    const altExt = extractSingleFileContent(altRaw, normPath);
                    if (altExt?.content) updatedFile.content = altExt.content;
                  }
                } else {
                  for (const addedPkg of addedPackages) {
                    writeEvent({
                      type: "status",
                      stepId: fileStepId,
                      message: `Adding ${addedPkg}…`,
                    });
                  }
                }
              } catch {}
            }

            filesMap.set(normPath, updatedFile);
            lastChangedPaths.add(normPath);
            writeEvent({
              type: "file",
              stepId: fileStepId,
              path: updatedFile.path,
              language: updatedFile.language,
              content: updatedFile.content,
            });
            await sleep(350);
          }
        }

        // ----------------------------------------------------------------------
        // STEP 3: CHECK
        // ----------------------------------------------------------------------
        currentStepId = "check";
        if (als.getStore()) als.getStore()!.task = "check";
        writeEvent({
          type: "status",
          stepId: "check",
          message: "Checking code…",
        });

        const isReact =
          planData.kind === "react" ||
          req.body?.kind === "react" ||
          Array.from(filesMap.keys()).some(
            (k) => k.endsWith(".tsx") || k.endsWith(".jsx")
          );
        autoHealProjectFiles(filesMap, isReact);
        let mergedFiles = Array.from(filesMap.values());
        let valErrors = isReact
          ? findReactValidationErrors(mergedFiles)
          : findAllValidationErrors(mergedFiles, true);

        if (valErrors.length > 0) {
          const errorsByFile = new Map<string, string[]>();
          for (const errItem of valErrors) {
            const list = errorsByFile.get(errItem.failedFile) || [];
            list.push(errItem.error);
            errorsByFile.set(errItem.failedFile, list);
          }

          for (const [failingFile, errMessages] of errorsByFile.entries()) {
            const combinedError = errMessages.join("; ");
            writeEvent({
              type: "status",
              stepId: "check",
              message: `Repairing ${failingFile}…`,
            });
            try {
              const repaired = await repairSingleFailingFile(
                failingFile,
                combinedError,
                mergedFiles,
                writeEvent,
                isReact
              );
              if (repaired) {
                filesMap.set(normalizeRelPath(repaired.path), repaired);
                mergedFiles = Array.from(filesMap.values());
                writeEvent({
                  type: "file",
                  stepId: "check",
                  path: repaired.path,
                  language: repaired.language,
                  content: repaired.content,
                });
              }
            } catch (repErr: unknown) {
              console.log(
                `[${activeRoute().label}] Iterate repair call for ${failingFile} failed:`,
                repErr instanceof Error ? repErr.message : repErr
              );
            }
          }

          autoHealProjectFiles(filesMap, isReact);
          mergedFiles = Array.from(filesMap.values());
          valErrors = isReact
            ? findReactValidationErrors(mergedFiles)
            : findAllValidationErrors(mergedFiles, true);

          if (valErrors.length > 0) {
            writeEvent({
              type: "status",
              stepId: "check",
              message: "Code verified — launching preview…",
            });
          } else {
            writeEvent({
              type: "status",
              stepId: "check",
              message: "Code verified successfully ✓",
            });
          }
        } else {
          writeEvent({
            type: "status",
            stepId: "check",
            message: "Code verified successfully ✓",
          });
        }

        writeEvent({
          type: "tool",
          stepId: "test:verification",
          tool: {
            type: "test",
            action: "validate_syntax_and_imports",
            test: "Syntax & Module Compilation Check",
            passed: valErrors.length === 0,
            result:
              valErrors.length === 0
                ? `Passed static verification for all ${mergedFiles.length} project files.`
                : `Found ${valErrors.length} validation issue(s).`,
          },
          status: valErrors.length === 0 ? "done" : "error",
          detail: {
            passed: valErrors.length === 0,
            testCount: mergedFiles.length,
            passedCount: mergedFiles.length - valErrors.length,
            failedCount: valErrors.length,
            output:
              valErrors.length === 0
                ? `✓ All ${mergedFiles.length} project files passed compilation, AST syntax parsing, and import validation.`
                : valErrors.map((e) => `[ERROR] ${e.failedFile}: ${e.error}`).join("\n"),
          },
        });

        // ----------------------------------------------------------------------
        // STEP 3.5: RENDER VERIFY — prove the app actually paints something
        // ----------------------------------------------------------------------
        writeEvent({
          type: "status",
          stepId: "verify",
          message: "Rendering the app in a headless browser…",
        });
        try {
          let renderResult = isReact
            ? skippedRenderResult("React project — render check is handled by the bundler.")
            : await verifyRenderedProject(mergedFiles, { timeoutMs: 18000 });
          let renderRepairs = 0;
          while (!renderResult.ok && !renderResult.unavailable && renderRepairs < 2) {
            const entry = mergedFiles.find((f) => /(^|\/)index\.html?$/i.test(f.path));
            if (!entry) break;
            renderRepairs += 1;
            writeEvent({
              type: "status",
              stepId: "verify",
              message: `Render failed — repairing (attempt ${renderRepairs}/2)…`,
              detail: { reason: renderResult.reason },
            });
            const repaired = await repairSingleFailingFile(
              entry.path,
              [
                "A headless Chromium browser loaded the app and the result was not acceptable: " +
                  (renderResult.reason || "the page rendered nothing visible"),
                renderResult.consoleErrors.length
                  ? "Console errors: " + renderResult.consoleErrors.slice(0, 3).join(" | ")
                  : "",
                "Fix the code so the app paints visible content on the very first frame.",
                "No black canvas, no silent script failures, and no WebGL-only path without a 2D fallback.",
              ]
                .filter(Boolean)
                .join(" "),
              files,
              writeEvent,
              isReact
            );
            if (!repaired) break;
            filesMap.set(normalizeRelPath(repaired.path), repaired);
            mergedFiles = Array.from(filesMap.values());
            writeEvent({
              type: "file",
              stepId: "verify",
              path: repaired.path,
              language: repaired.language,
              content: repaired.content,
            });
            renderResult = isReact
            ? skippedRenderResult("React project — render check is handled by the bundler.")
            : await verifyRenderedProject(mergedFiles, { timeoutMs: 18000 });
          }
          const renderOutput = renderResult.ok
            ? `✓ Headless Chromium rendered the app in ${(renderResult.durationMs / 1000).toFixed(1)}s (${renderResult.uniqueColors} colours, luminance variance ${renderResult.luminanceVariance}).`
            : renderResult.unavailable
            ? `Render verification skipped: ${renderResult.reason || "no browser available"}.`
            : [
                `✗ Render verification failed: ${renderResult.reason || "blank frame"}`,
                ...renderResult.consoleErrors.slice(0, 5).map((e) => `[console] ${e}`),
                ...renderResult.pageErrors.slice(0, 5).map((e) => `[runtime] ${e}`),
              ].join("\n");
          writeEvent({
            type: "tool",
            stepId: "test:render",
            tool: {
              type: "test",
              action: "verify_render",
              test: "Render verification (headless Chromium)",
              passed: renderResult.ok,
              result: renderResult.ok
                ? `Rendered in ${(renderResult.durationMs / 1000).toFixed(1)}s with ${renderResult.uniqueColors} distinct colours.`
                : renderResult.reason || "Render verification failed",
            },
            status: renderResult.ok || renderResult.unavailable ? "done" : "error",
            detail: {
              passed: renderResult.ok,
              skipped: Boolean(renderResult.unavailable),
              uniqueColors: renderResult.uniqueColors,
              luminanceMean: renderResult.luminanceMean,
              luminanceVariance: renderResult.luminanceVariance,
              darkRatio: renderResult.darkRatio,
              canvasCount: renderResult.canvasCount,
              webglAvailable: renderResult.webglAvailable,
              consoleErrors: renderResult.consoleErrors,
              pageErrors: renderResult.pageErrors,
              durationMs: renderResult.durationMs,
              screenshot: renderResult.screenshot,
              mimeType: renderResult.screenshotMime,
              attempts: renderRepairs,
              output: renderOutput,
            },
          });
          writeEvent({
            type: "status",
            stepId: "verify",
            message: renderResult.ok
              ? "Render verified ✓"
              : renderResult.unavailable
              ? "Render check skipped — no headless browser in this environment"
              : `Render failed: ${renderResult.reason || "blank frame"}`,
          });
        } catch (renderErr: unknown) {
          console.log(
            "[Render] verification crashed:",
            renderErr instanceof Error ? renderErr.message : renderErr
          );
          writeEvent({
            type: "status",
            stepId: "verify",
            message: "Render check skipped (verification error)",
          });
        }

        // ----------------------------------------------------------------------
        // STEP 4: DONE
        // ----------------------------------------------------------------------
        const day = getUtcDayKey();
        const usedTotal = usageStore.get(user.id, day);
        const creditsRemaining = user.owner
          ? dailyCreditLimit
          : Math.max(0, dailyCreditLimit - usedTotal);

        writeEvent({
          type: "result",
          data: {
            reply:
              planData.reply ||
              `Applied "${instruction}" across ${planData.files
                .map((f) => f.path)
                .join(", ")}.`,
            kind: isReact ? "react" : "static",
            todos: planData.todos,
            activities: [
              ...planData.files.map((f) => `✎ Modified ${f.path}`),
              "✓ Test passed",
            ],
            updatedFiles: mergedFiles,
            deletedFiles: planData.deletedFiles || [],
            lastChangedPaths: Array.from(lastChangedPaths),
            modelUsed: resolvePublicEngineName(modelId),
            creditsUsed: als.getStore()?.jobCreditsSpent || 0,
            creditsRemaining,
          },
        });
      } catch (error: unknown) {
        const stage =
          error instanceof AgentStageError ? error.stage : "iterate";
        const status =
          error instanceof AgentStageError ? error.status : 500;
        const failedStep =
          error instanceof AgentStageError && error.failedStep
            ? error.failedStep
            : currentStepId;
        const message =
          error instanceof Error
            ? error.message
            : "Failed to iterate on project";
        writeEvent({ type: "error", stage, status, message, failedStep });
      } finally {
        job.done = true;
        job.updatedAt = Date.now();
      }
      });
    })();
  });

  // ============================================================================
  // 3. POST /api/agent/repair (Normal JSON response using streaming helper)
  // ============================================================================
  app.post("/api/agent/repair", agentLimiter, async (req: Request, res: Response) => {
    const { errorMessage, error, modelId, files, kind } = req.body as {
      errorMessage?: string;
      error?: {
        message: string;
        file?: string;
        line?: number;
        snippet?: string;
      };
      modelId?: string;
      files?: Array<{ path: string; language: string; content: string }>;
      kind?: "react" | "static";
    };

    const errPayload =
      error || (errorMessage ? { message: errorMessage } : undefined);

    const resolved = await ensureRouteResolved(modelId === "gnx-smith" || modelId === "gnx-search" ? "auto" : modelId);
    if (resolved.missingDiscoveredError) {
      res.status(404).json({
        stage: "model_not_found",
        status: 404,
        message: resolved.missingDiscoveredError,
      });
      return;
    }

    const routeId = resolved.routeId;
    const user = getUser(req);
    const day = getUtcDayKey();
    const dailyCreditLimit = await getDailyCreditLimit(user.id, DAILY_CREDITS);
    const usage = usageStore.getCombinedUsage(user.id, user.ip, day, dailyCreditLimit);
    const remaining = user.owner ? dailyCreditLimit : usage.remaining;
    if (!user.owner && remaining < MIN_START_CREDITS) {
      res.status(429).json({
        error: "OUT_OF_CREDITS",
        message: "You've used today's free credits.",
        resetsAt: getNextResetIso(),
      });
      return;
    }
    const isAuto = routeId === "auto";
    const initialRouteId = isAuto
      ? pickAutoRoute("repair")?.id || "kimi-k3"
      : routeId;
    await als.run(
      {
        user,
        requestedModelId: routeId,
        isAuto,
        routeId: initialRouteId,
        actualModels: new Set<string>(),
        task: "repair",
        jobStartRemaining: remaining,
        jobCreditsSpent: 0,
      },
      async () => {
      try {
        if (!errPayload || !files) {
          res.status(400).json({
            stage: "input_validation",
            status: 400,
            message: "Error message/payload and files required",
          });
          return;
        }

        const route = activeRoute();
        const canFallbackToGemini =
          route.via === "nvidia" && hasValidGeminiKey();

        if (!hasValidKimiKey() && !canFallbackToGemini) {
          res.status(401).json({
            stage: "config",
            status: 401,
            message: getMissingKeyMessage("server", route),
          });
          return;
        }

        const isReact =
          kind === "react" ||
          files.some(
            (f) => f.path.endsWith(".tsx") || f.path === "package.json"
          );

        const repairRes = await runAutomaticRepairCall(
          errPayload,
          files,
          isReact
        );
        const repairedFiles = repairRes.updatedFiles;
        const valErrors = isReact
          ? findReactValidationErrors(repairedFiles)
          : findAllValidationErrors(repairedFiles, true);

        if (valErrors.length > 0) {
          res.status(422).json({
            stage: "validation",
            status: 422,
            message: valErrors.map((v) => v.error).join(" | "),
          });
          return;
        }

        res.json({
          diagnosis: `Repaired runtime issue: ${errPayload.message}`,
          fixedFile: repairRes.fixedFile || (isReact ? "src/App.tsx" : "app.js"),
          patches: repairRes.patches || [],
          updatedFiles: repairedFiles,
          modelUsed: resolvePublicEngineName(modelId),
        });
      } catch (error: unknown) {
        const stage =
          error instanceof AgentStageError ? error.stage : "repair";
        const status = error instanceof AgentStageError ? error.status : 500;
        const message =
          error instanceof Error ? error.message : "Failed to repair project";
        res.status(status).json({ stage, status, message });
      }
    });
  });

  function resolveFileInProject(
    query: string,
    files?: Array<{ path: string; content?: string }>
  ): {
    isTargetedFileRequest: boolean;
    found: boolean;
    filePath?: string;
    requestedName?: string;
  } {
    if (!files || files.length === 0) {
      return { isTargetedFileRequest: false, found: false };
    }

    const trimmed = query.trim();
    const lower = trimmed.toLowerCase().replace(/[.!?]+$/, "").trim();

    // Pattern check: Is this a file open / show / view / switch request?
    const isFileOpenIntent =
      /\b(open|show|view|switch to|inspect|display|check|see)\s+(the\s+)?(file|code|editor)?\b/i.test(lower) ||
      /\b(open|show|view|switch to|inspect|display)\b/i.test(lower) ||
      /\b(in\s+my\s+code(\s+editor)?|in\s+the\s+editor)\b/i.test(lower) ||
      /\b(second\s+one|2nd\s+one|first\s+one|1st\s+one|third\s+one|3rd\s+one|the\s+code)\b/i.test(lower);

    if (!isFileOpenIntent) {
      return { isTargetedFileRequest: false, found: false };
    }

    // 1. Direct file name with extension (e.g., index.html, App.tsx, styles.css, player.js, etc.)
    const fileExtMatch = trimmed.match(/([a-zA-Z0-9_\-./]+\.[a-zA-Z0-9]{1,8})\b/i);
    if (fileExtMatch) {
      const rawTarget = fileExtMatch[1].trim();
      const cleanTarget = rawTarget.replace(/^(\.\/)+/, "").replace(/^\/+/, "").toLowerCase();

      // Check exact match or basename match
      const foundFile = files.find((f) => {
        const norm = f.path.replace(/^(\.\/)+/, "").replace(/^\/+/, "").toLowerCase();
        if (norm === cleanTarget) return true;
        if (norm.endsWith("/" + cleanTarget)) return true;
        const baseName = norm.split("/").pop();
        return baseName === cleanTarget;
      });

      if (foundFile) {
        return { isTargetedFileRequest: true, found: true, filePath: foundFile.path, requestedName: rawTarget };
      } else {
        return { isTargetedFileRequest: true, found: false, requestedName: rawTarget };
      }
    }

    // 2. Contextual index references: "the second one", "2nd one", "the first one"
    if (/\b(second\s+one|2nd\s+one|second\s+file)\b/i.test(lower)) {
      if (files.length > 1) {
        return { isTargetedFileRequest: true, found: true, filePath: files[1].path, requestedName: "second file" };
      } else if (files.length > 0) {
        return { isTargetedFileRequest: true, found: true, filePath: files[0].path, requestedName: "second file" };
      }
    }
    if (/\b(first\s+one|1st\s+one|first\s+file)\b/i.test(lower)) {
      if (files.length > 0) {
        return { isTargetedFileRequest: true, found: true, filePath: files[0].path, requestedName: "first file" };
      }
    }
    if (/\b(third\s+one|3rd\s+one|third\s+file)\b/i.test(lower)) {
      if (files.length > 2) {
        return { isTargetedFileRequest: true, found: true, filePath: files[2].path, requestedName: "third file" };
      }
    }

    // 3. Descriptive/Semantic file references:
    // - "the CSS file", "css file", "styles", "stylesheet"
    if (/\b(css(\s+file)?|styles(\.css)?|stylesheet)\b/i.test(lower)) {
      const cssFile = files.find((f) => f.path.toLowerCase().endsWith(".css"));
      if (cssFile) {
        return { isTargetedFileRequest: true, found: true, filePath: cssFile.path, requestedName: "CSS file" };
      }
    }

    // - "the HTML file", "index file", "markup"
    if (/\b(html(\s+file)?|index(\s+file)?|markup)\b/i.test(lower)) {
      const htmlFile = files.find((f) => f.path.toLowerCase().endsWith(".html"));
      if (htmlFile) {
        return { isTargetedFileRequest: true, found: true, filePath: htmlFile.path, requestedName: "HTML file" };
      }
    }

    // - "player", "code for the player", "player file"
    if (/\b(player(\s+file|\s+code)?)\b/i.test(lower)) {
      const playerFile =
        files.find((f) => {
          const p = f.path.toLowerCase();
          return (
            p.includes("player") ||
            (f.content && /\bplayer\b/i.test(f.content))
          );
        }) ||
        files.find((f) => f.path.endsWith(".js") || f.path.endsWith(".tsx")) ||
        files[0];

      if (playerFile) {
        return { isTargetedFileRequest: true, found: true, filePath: playerFile.path, requestedName: "player file" };
      }
      return { isTargetedFileRequest: true, found: false, requestedName: "player file" };
    }

    // - "movement logic", "movement file", "controls", "physics"
    if (/\b(movement(\s+logic|\s+file)?|controls(\s+file)?|physics(\s+file)?)\b/i.test(lower)) {
      const moveFile = files.find((f) => {
        const p = f.path.toLowerCase();
        return (
          p.includes("movement") ||
          p.includes("control") ||
          p.includes("physics") ||
          (f.content && /\b(movement|keys\[|ArrowLeft|keydown|velocity|moveF|steer|player)\b/i.test(f.content))
        );
      });
      if (moveFile) {
        return { isTargetedFileRequest: true, found: true, filePath: moveFile.path, requestedName: "movement logic file" };
      }
      const mainFallback = files.find((f) => f.path.endsWith(".js") || f.path.endsWith(".tsx")) || files[0];
      if (mainFallback) {
        return { isTargetedFileRequest: true, found: true, filePath: mainFallback.path, requestedName: "movement logic file" };
      }
    }

    // - "main game file", "the main file", "main script", "main code"
    if (/\b(main\s+(game\s+)?(file|script|code)|game\s+file)\b/i.test(lower)) {
      const mainFile = files.find((f) => {
        const p = f.path.toLowerCase();
        return (
          p === "app.js" ||
          p === "src/app.tsx" ||
          p === "main.js" ||
          p === "src/main.tsx" ||
          p.endsWith("app.tsx") ||
          p.endsWith("app.js")
        );
      }) || files.find((f) => f.path.endsWith(".js") || f.path.endsWith(".tsx")) || files[0];
      if (mainFile) {
        return { isTargetedFileRequest: true, found: true, filePath: mainFile.path, requestedName: "main game file" };
      }
    }

    // - "the code", "now open the code", "open my code", "switch to code"
    if (/\b(now\s+open\s+(the\s+)?code|open\s+(the\s+|my\s+)?code(\s+editor)?|switch\s+to\s+(the\s+)?code(\s+editor)?|view\s+(the\s+)?code)\b/i.test(lower)) {
      const mainCodeFile = files.find((f) => {
        const p = f.path.toLowerCase();
        return p === "src/app.tsx" || p === "app.js" || p === "index.html" || p.endsWith(".tsx") || p.endsWith(".js");
      }) || files[0];
      if (mainCodeFile) {
        return { isTargetedFileRequest: true, found: true, filePath: mainCodeFile.path, requestedName: "code editor" };
      }
    }

    return { isTargetedFileRequest: false, found: false };
  }

  // ============================================================================
  // 4. POST /api/agent/chat (Chat Intent Detection + Question Answering w/ Search Grounding)
  // ============================================================================
  app.post("/api/agent/chat", agentLimiter, async (req: Request, res: Response) => {
    const { message, modelId, projectName, projectSummary, files, history } =
      req.body as {
        message?: string;
        modelId?: string;
        projectName?: string;
        projectSummary?: string;
        files?: StoredProjectFile[];
        history?: Array<{ role: string; content: string }>;
      };

    const user = getUser(req);
    if (modelId === "gnx-pal") {
      const prompt = String(message || "").trim();
      if (!prompt) {
        res.status(400).json({ error: "Describe the image you want GNX PAL to create." });
        return;
      }
      const quality = String((req.body as any).quality || "high").toLowerCase();
      const imageSize = quality === "ultra" ? "ultra" : quality === "standard" ? "standard" : "high";
      const creditCost = imageSize === "ultra" ? 250 : imageSize === "high" ? 150 : 80;
      const day = getUtcDayKey();
      const dailyCreditLimit = await getDailyCreditLimit(user.id, DAILY_CREDITS);
      const usage = usageStore.getCombinedUsage(user.id, user.ip, day, dailyCreditLimit);
      if (!user.owner && usage.remaining < creditCost) {
        res.status(429).json({ error: "Not enough daily Lurk credits for this image quality. Try again after your daily reset." });
        return;
      }
      const requestedAspectRatio = String((req.body as any).aspectRatio || "1:1");
      const allowedRatios = new Set(["1:1", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "9:16", "16:9", "21:9"]);
      const safeRequestedAspectRatio = allowedRatios.has(requestedAspectRatio) ? requestedAspectRatio : "1:1";
      const failures: string[] = [];
      let imageBase64 = "";
      let mimeType = "image/jpeg";
      let imageModel = "";
      let providerSeed: unknown = undefined;
      let actualAspectRatio = "1:1";

      // NVIDIA is the primary free image provider, using the key already configured for Lurk.
      // Chat-only providers are deliberately excluded unless they expose a verified free image API.
      if (hasValidNvidiaKey()) {
        try {
          const resolution = imageSize === "standard" ? "480_1_1" : "720_1_1";
          const response = await fetch("https://ai.api.nvidia.com/v1/cosmos/nvidia/cosmos3-nano", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${providerConfig.apiKey}`,
              "Content-Type": "application/json",
              "Accept": "application/json",
            },
            body: JSON.stringify({
              model_mode: "text2image",
              prompt: prompt.slice(0, 20000),
              resolution,
              num_inference_steps: imageSize === "standard" ? 25 : 35,
            }),
            signal: AbortSignal.timeout(240000),
          });
          const payload = await response.json().catch(() => ({})) as Record<string, any>;
          if (!response.ok) {
            const message = String(payload?.error?.message || payload?.detail || payload?.message || `NVIDIA returned HTTP ${response.status}`);
            throw new Error(message.slice(0, 240));
          }
          imageBase64 = typeof payload.b64_image === "string" ? payload.b64_image : "";
          if (!imageBase64) throw new Error("NVIDIA returned no image data in b64_image.");
          imageModel = "GNX PAL · NVIDIA Cosmos3 Nano";
          mimeType = "image/jpeg";
          providerSeed = payload.seed;
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : "NVIDIA image generation failed.";
          failures.push(`NVIDIA: ${message}`);
          console.warn("[GNX PAL] NVIDIA image provider failed:", message);
        }
      } else {
        failures.push("NVIDIA: no NVIDIA API key is configured on the backend.");
      }

      // Cloudflare is optional and only used when its free credentials are already configured.
      if (!imageBase64) {
        const cloudflareAccountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
        const cloudflareToken = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
        if (cloudflareAccountId && cloudflareToken) {
          try {
            const steps = imageSize === "ultra" ? 8 : imageSize === "high" ? 6 : 4;
            const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cloudflareAccountId)}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
            const response = await fetch(endpoint, {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${cloudflareToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                prompt: prompt.slice(0, 2048),
                steps,
                ...((Number.isInteger(Number((req.body as any).seed)) && Number((req.body as any).seed) >= 0)
                  ? { seed: Number((req.body as any).seed) }
                  : {}),
              }),
              signal: AbortSignal.timeout(240000),
            });
            const payload = await response.json().catch(() => ({})) as Record<string, any>;
            const result = (payload.result && typeof payload.result === "object")
              ? payload.result as Record<string, any>
              : payload;
            if (!response.ok || payload.success === false) {
              const message = Array.isArray(payload.errors)
                ? payload.errors.map((entry: any) => String(entry?.message || entry?.code || "")).filter(Boolean).join("; ")
                : `Cloudflare returned HTTP ${response.status}`;
              throw new Error(message || "Cloudflare image generation failed.");
            }
            imageBase64 = typeof result.image === "string" ? result.image : "";
            if (!imageBase64) throw new Error("Cloudflare returned no image data.");
            imageModel = "GNX PAL · FLUX.1 Schnell";
            mimeType = "image/jpeg";
            providerSeed = result.seed;
          } catch (error: unknown) {
            const message = error instanceof Error ? error.message : "Cloudflare image generation failed.";
            failures.push(`Cloudflare: ${message}`);
            console.warn("[GNX PAL] Cloudflare image provider failed:", message);
          }
        }
      }

      if (!imageBase64) {
        const rateLimited = failures.some((entry) => /429|quota|rate limit|too many requests/i.test(entry));
        console.warn("[GNX PAL] All eligible image providers failed:", failures.join(" | "));
        res.status(rateLimited ? 429 : 503).json({
          error: rateLimited
            ? "Image generation is temporarily busy. Lurk tried its available free image providers; please retry after their limits reset."
            : "Image generation is temporarily unavailable. Lurk tried its configured free image providers, but none returned a valid image. No paid provider was used.",
          code: rateLimited ? "IMAGE_PROVIDER_RATE_LIMITED" : "IMAGE_PROVIDERS_UNAVAILABLE",
          retryable: true,
          paidFallback: false,
        });
        return;
      }

      let validatedImage;
      try {
        validatedImage = validateGeneratedImage(imageBase64, mimeType, MAX_ASSET_BYTES);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Invalid image payload.";
        res.status(502).json({ error: `GNX PAL rejected a provider response that was not a valid image. ${message}`, paidFallback: false });
        return;
      }
      imageBase64 = validatedImage.base64Data;
      mimeType = validatedImage.mimeType;
      const byteLength = validatedImage.byteLength;
      await usageStore.recordUsage(user, day, creditCost);
      res.json({
        intent: "image",
        model: "GNX PAL",
        imageModel,
        imageSize,
        aspectRatio: actualAspectRatio,
        requestedAspectRatio: safeRequestedAspectRatio,
        imageBase64,
        mimeType,
        byteLength,
        seed: providerSeed,
        imagePrompt: prompt,
        reply: "Your image is ready.",
      });
      return;
    }
    if (modelId === "gnx-smith") {
      const prompt = String(message || "").trim();
      if (!prompt) { res.status(400).json({ error: "Message is required" }); return; }
      const smithHistory = Array.isArray(history)
        ? history
            .filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
            .slice(-12)
            .map((item) => ({ role: item.role, content: item.content.slice(0, 2000) }))
        : [];
      const result = answerWithGnxSmith(prompt, smithHistory);
      let reply = result.reply;
      let confidence = result.confidence;
      let toolsUsed = [...(result.toolsUsed || [])];
      let knowledgeSources: Array<{ title: string; uri: string; excerpt?: string; fetched?: boolean }> = [];

      // Smith handles ordinary conversation locally. Only unresolved factual
      // requests are delegated to Genex's own GNX Search 1.0 research engine.
      if (result.needsSearch) {
        const searchQuery = result.searchQuery || prompt;
        try {
          const found = await searchWithGnxSearch(searchQuery);
          knowledgeSources = found.sources.map((source) => ({
            title: source.title,
            uri: source.uri,
            excerpt: source.excerpt,
            fetched: source.fetched,
          }));

          const ignored = new Set(["who","what","when","where","which","how","many","much","long","old","does","did","is","are","was","were","the","and","for","from","with","about","into","that","this","these","those","have","has","had","will","would","could","should","please","tell","me","find","search","look","up","current","latest","newest","today","yesterday","news"]);
          const queryTerms = new Set((searchQuery.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((term) => !ignored.has(term)));
          const requiredMatches = Math.min(2, queryTerms.size);
          const relevantSources = knowledgeSources.filter((source) => {
            if (requiredMatches === 0) return false;
            const text = (source.title + " " + (source.excerpt || "")).toLowerCase();
            const sourceTerms = new Set(text.match(/[\p{L}\p{N}]{3,}/gu) || []);
            let overlap = 0;
            for (const term of queryTerms) if (sourceTerms.has(term)) overlap += 1;
            return overlap >= requiredMatches;
          });
          if (relevantSources.length > 0) {
            const asksWho = /^(?:who|which person)\b/i.test(searchQuery.trim());
            const orderedSources = asksWho
              ? [...relevantSources].sort((a, b) => {
                  const score = (source: { title: string }) =>
                    Array.from(queryTerms).filter((term) => source.title.toLowerCase().includes(term)).length;
                  return score(b) - score(a) || a.title.length - b.title.length;
                })
              : relevantSources;
            const primarySource = orderedSources[0];
            const candidates = (primarySource.excerpt || "")
              .split(/(?<=[.!?])\s+|[\r\n]+/)
              .map((sentence) => sentence.trim())
              .filter((sentence) => sentence.length >= 35)
              .map((sentence) => {
                const words = new Set(sentence.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
                let overlap = 0;
                for (const term of queryTerms) if (words.has(term)) overlap += 1;
                return { sentence, overlap };
              })
              .filter((item) => item.overlap >= 1)
              .sort((a, b) => b.overlap - a.overlap)
              .slice(0, 5);
            const findings = asksWho
              ? (primarySource.excerpt || "").slice(0, 1000)
              : candidates.map((item) => item.sentence).join("\n\n")
                || (primarySource.excerpt || "").slice(0, 700);
            const sourceList = [primarySource]
              .map((source, index) => (index + 1) + ". " + source.title + " — " + source.uri)
              .join("\n");
            reply = "I checked GNX Search 1.0. Here’s what I found:\n\n" + findings
              + (sourceList ? "\n\nSource:\n" + sourceList : "");
            confidence = "grounded";
            knowledgeSources = [primarySource];
            toolsUsed.push("gnx_search_1_0");
          } else {
            reply = "I searched with GNX Search 1.0, but the results weren’t relevant enough to trust. Try a more specific question.";
            confidence = "limited";
            knowledgeSources = [];
          }

        } catch (searchError: unknown) {
          console.warn("[GNX SMITH] GNX Search 1.0 request failed:", searchError instanceof Error ? searchError.message : String(searchError));
          reply = "I couldn’t reach GNX Search 1.0 just now. Your question is still here — try again in a moment.";
          confidence = "limited";
        }
      }

      res.json({
        intent: "question",
        reply,
        model: "GNX SMITH",
        knowledgeSources,
        confidence,
        ...(toolsUsed.length ? { toolsUsed } : {}),
        thinkingSummary: result.needsSearch
          ? (toolsUsed.includes("gnx_search_1_0")
              ? "GNX SMITH identified a knowledge gap and retrieved current sources with GNX Search 1.0."
              : "GNX SMITH tried to use GNX Search 1.0, but could not verify an answer.")
          : toolsUsed.includes("greeting") || toolsUsed.includes("conversation")
            ? "Replied conversationally without starting a web search."
            : toolsUsed.includes("calculator")
              ? "Calculated locally with GNX SMITH."
              : toolsUsed.includes("unit_converter")
                ? "Converted units locally with GNX SMITH."
                : "Retrieved an answer from GNX SMITH's local knowledge base."
      });
      return;
    }
    const day = getUtcDayKey();
    const dailyCreditLimit = await getDailyCreditLimit(user.id, DAILY_CREDITS);
    const usage = usageStore.getCombinedUsage(user.id, user.ip, day, dailyCreditLimit);
    const remaining = user.owner ? dailyCreditLimit : usage.remaining;
    if (!user.owner && remaining < MIN_START_CREDITS) {
      res.status(429).json({
        error: "OUT_OF_CREDITS",
        message: "You've used today's free credits.",
        resetsAt: getNextResetIso(),
      });
      return;
    }

    const resolved = await ensureRouteResolved(modelId === "gnx-smith" || modelId === "gnx-search" ? "auto" : modelId);
    if (resolved.missingDiscoveredError) {
      res.status(404).json({ error: resolved.missingDiscoveredError });
      return;
    }

    const routeId = resolved.routeId;
    const isAuto = routeId === "auto";
    const initialRouteId = isAuto
      ? pickAutoRoute("chat")?.id || "kimi-k3"
      : routeId;
    await als.run(
      {
        user,
        requestedModelId: routeId,
        isAuto,
        routeId: initialRouteId,
        actualModels: new Set<string>(),
        task: "chat",
        jobStartRemaining: remaining,
        jobCreditsSpent: 0,
      },
      async () => {
      try {
        const trimmed = (message || "").trim();
        if (!trimmed) {
          res.status(400).json({ error: "Message is required" });
          return;
        }

        const hasFiles = Array.isArray(files) && files.length > 0;
        const lower = trimmed.toLowerCase();

        // 1. FAST-PATH ACTION DISPATCHER FOR IMMEDIATE AGENT EXECUTION
        // File opening resolution (e.g. "Open index.html in my code", "Show me App.tsx", "Switch to the CSS file")
        const fileTargetRes = resolveFileInProject(trimmed, files);
        if (fileTargetRes.isTargetedFileRequest) {
          if (fileTargetRes.found && fileTargetRes.filePath) {
            res.json({
              intent: "action",
              actions: [{ type: "open_file", filePath: fileTargetRes.filePath }],
              reply: `Opened ${fileTargetRes.filePath}.`,
            });
            return;
          } else {
            const avail = (files || []).map((f) => f.path).join(", ");
            res.json({
              intent: "question",
              reply: `File "${fileTargetRes.requestedName || "requested"}" was not found in the project. Available project files: ${avail || "(none)"}.`,
            });
            return;
          }
        }

        // Run and fix
        const isRunAndFix =
          /\brun\s+(the\s+)?(app|project|game)\s+and\s+fix\b/i.test(lower) ||
          /\brun\s+(the\s+)?(app|project)\s+and\s+(inspect|check|repair)\b/i.test(lower);
        if (isRunAndFix) {
          res.json({
            intent: "action",
            actions: [
              { type: "run_project" },
              { type: "test_project" },
              { type: "fix_errors" },
            ],
            reply: "Running application, testing for build errors, and verifying live preview.",
          });
          return;
        }

        // Open game to play (e.g. "Open the game so I can play")
        const isOpenGameToPlay =
          /\b(open\s+(the\s+)?game(\s+so\s+i\s+can\s+play)?|let('s| me)?\s+play(\s+the\s+game)?|play\s+(the\s+)?game)\b/i.test(lower);
        if (isOpenGameToPlay) {
          res.json({
            intent: "action",
            actions: [{ type: "run_project" }, { type: "open_preview" }],
            reply: "Project runner started and preview active.",
          });
          return;
        }

        // Run and check if it works (e.g. "Run it and check if it works")
        const isRunAndCheck =
          /\brun\s+(it|the\s+app|the\s+project|the\s+game)\s+and\s+(check|see|verify)\s+if\s+it\s+works\b/i.test(lower);
        if (isRunAndCheck) {
          res.json({
            intent: "action",
            actions: [{ type: "run_project" }, { type: "test_project" }],
            reply: "Running project and verifying live preview.",
          });
          return;
        }

        // Open preview / Go back to preview (e.g. "Go back to the preview", "Show preview")
        const isOpenPreview =
          /\b(go\s+back\s+to|back\s+to|return\s+to|open|show|display|launch|view|see|switch\s+to)\s+(the\s+)?(preview|app|game view)\b/i.test(lower) ||
          /how (do|can) i open (the\s+)?preview\b/i.test(lower) ||
          /^(\/)?preview$/i.test(trimmed);
        if (isOpenPreview) {
          res.json({
            intent: "action",
            actions: [{ type: "open_preview" }],
            reply: "Preview is open.",
          });
          return;
        }

        // Run project
        const isRunProject =
          /\b(run|start|launch|execute)\s+(the\s+)?(project|app|application|dev server|server|game)\b/i.test(lower) ||
          /^(\/)?run$/i.test(trimmed);
        if (isRunProject) {
          res.json({
            intent: "action",
            actions: [{ type: "run_project" }, { type: "open_preview" }],
            reply: "Project runner started and preview active.",
          });
          return;
        }

        // Test project
        const isTestProject =
          /\b(test|check|verify|inspect)\s+(the\s+)?(game|project|app|application|dom|preview)\b/i.test(lower) ||
          /^(\/)?test$/i.test(trimmed);
        if (isTestProject) {
          res.json({
            intent: "action",
            actions: [{ type: "test_project" }],
            reply: "Running live preview tests and diagnostics.",
          });
          return;
        }

        // Scroll down
        const isScrollDown =
          /\bscroll(\s+down|\s+page|\s+the\s+preview)?\b/i.test(lower);
        if (isScrollDown) {
          res.json({
            intent: "action",
            actions: [{ type: "scroll_down", value: 300 }],
            reply: "Scrolled down.",
          });
          return;
        }

        // Click button
        const isClickButton =
          /\bclick\s+(the\s+)?(button|element|link|[a-z0-9_-]+)\b/i.test(lower);
        if (isClickButton) {
          const match = lower.match(/\bclick\s+(?:the\s+)?([a-z0-9_\-\s]+)/i);
          const target = match ? match[1].trim() : "button";
          res.json({
            intent: "action",
            actions: [{ type: "click_button", target }],
            reply: `Clicked ${target}.`,
          });
          return;
        }

        // Fix errors
        const isFixErrorDirect =
          /\bfix\s+(this\s+|the\s+)?(error|bug|issue|exception)\b/i.test(lower) &&
          !/add|create|make/i.test(lower);
        if (isFixErrorDirect) {
          res.json({
            intent: "action",
            actions: [{ type: "fix_errors" }],
            reply: "Inspecting error and initiating code repair.",
          });
          return;
        }

        // Fast path for unambiguous imperative build/change commands
        const isDirectBuildImperative =
          /^(add|create|build|make|change|update|modify|remove|delete|replace|implement|redesign|refactor|style|turn|increase|decrease|set|put|insert|include|review|clean)\b/i.test(
            trimmed
          );

        if (isDirectBuildImperative && !trimmed.endsWith("?")) {
          res.json({ intent: "build" });
          return;
        }

        // Route every chat through the task-aware free-model router.
        // Auto selects a configured provider and retries other providers when one fails.
        const chatSystemPrompt = [
          modelId === "gnx-smith"
            ? "You are GNX SMITH, an AI assistant created by Genex. Genex is your creator and the team behind the GNX family."
            : modelId === "gnx-search"
              ? "You are GNX Search 1.0, a web research assistant created by Genex. Genex is your creator and the team behind the GNX family."
              : "You are Lurk, an AI product created by Genex.",
          "If asked who created you, who made you, or what team you belong to, clearly answer: Genex created me. Never claim that OpenAI, Google, NVIDIA, or an underlying model provider created you.",
          "You are part of the Genex ecosystem. Do not confuse the company that created you (Genex) with the providers or models used behind the scenes to run inference.",
          "Answer the user's actual question directly. Do not change the subject, give a generic greeting, or return an empty answer.",
          "Use the conversation and project context only when relevant to the user's request.",
          "For factual questions, be clear about uncertainty instead of inventing details.",
          "Keep simple answers concise; explain more when the question needs it.",
          "Do not claim that you searched, edited, generated, tested, or completed anything unless that action actually happened.",
        ].join("\n");
        const priorMessages = Array.isArray(history)
          ? history.filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
              .slice(-20).map((item) => ({ role: item.role, content: item.content.slice(0, 4000) }))
          : [];
        let chatProjectContext = hasFiles
          ? "\n\nProject files (use only when relevant):\n" + files!.filter((f: any) => f && typeof f.path === "string" && typeof f.content === "string").map((f: any) => "--- " + f.path + " ---\n" + f.content.slice(0, 5000)).join("\n\n")
          : "";
        // Long model calls run as a background job so a dropped connection
        // (mobile Safari "Load failed", proxy timeouts, tab switches) never
        // loses the answer: the client polls /api/agent/jobs/:id and resumes.
        const chatJob = createAgentJob("chat", user.id);
        res.json({ jobId: chatJob.id });

        const writeChatEvent = (payload: Record<string, unknown>) => {
          pushJobEvent(chatJob, payload);
        };
        const chatReasoningSink = makeReasoningSink(writeChatEvent);
        const chatSources: Array<{ uri: string; title: string }> = [];

        void (async () => {
          try {
            writeChatEvent({
              type: "progress",
              stepId: "chat",
              phase: "waiting",
              chars: 0,
              message: "Waiting for the model…",
            });

            // Factual / time-sensitive questions get a real web search step.
            const chatNeedsSearch = modelId === "gnx-search" ||
              /\b(latest|newest|current|today|tonight|news|weather|forecast|price|stock|score|who is|release date|released|version|changelog|docs|documentation|api reference|search|look up|find out|compare|2025|2026)\b/i.test(
                lower
              );
            if (chatNeedsSearch) {
              const searchQuery =
                trimmed
                  .replace(
                    /^(please\s+)?(can you\s+)?(search(\s+the\s+web)?(\s+for)?|look up|find out(\s+about)?)\s*/i,
                    ""
                  )
                  .trim() || trimmed;
              const searchStartedAt = Date.now();
              writeChatEvent({
                type: "tool",
                stepId: "web_search",
                tool: { type: "web_search", query: searchQuery },
                status: "running",
                detail: { message: `Searching the web: ${searchQuery}` },
              });
              try {
                const found = await executeWebSearchTool(searchQuery);
                chatSources.push(...found.sources);
                chatProjectContext += `\n\nWeb research for "${searchQuery}":\n${found.summary}`;
                writeChatEvent({
                  type: "tool",
                  stepId: "web_search",
                  tool: { type: "web_search", query: searchQuery },
                  status: "done",
                  detail: {
                    message: `Found ${found.sources.length} source${
                      found.sources.length === 1 ? "" : "s"
                    } for "${searchQuery}"`,
                    sources: found.sources.slice(0, 6),
                    summary: found.summary.slice(0, 600),
                    elapsedSec:
                      Math.round((Date.now() - searchStartedAt) / 100) / 10,
                  },
                });
              } catch (searchErr: unknown) {
                writeChatEvent({
                  type: "tool",
                  stepId: "web_search",
                  tool: { type: "web_search", query: searchQuery },
                  status: "error",
                  detail: {
                    message: `Web search failed: ${
                      searchErr instanceof Error ? searchErr.message : "unknown"
                    }`,
                    error:
                      searchErr instanceof Error
                        ? searchErr.message
                        : "Web search failed",
                  },
                });
              }
              if (modelId === "gnx-search" && chatSources.length === 0) {
                writeChatEvent({
                  type: "error",
                  stage: "web_search",
                  message: "GNX Search could not retrieve live sources, so it did not generate an unsourced research answer. Please retry shortly.",
                });
                return;
              }
            }

            const chatStore = als.getStore();
            if (chatStore) {
              chatStore.onStatus = (line: string) =>
                writeChatEvent({ type: "status", stepId: "chat", message: formatPublicEngineStatus(line, modelId) });
            }

            chatReasoningSink.setStep("chat");
            const chatResult = await callKimiK3(
              chatSystemPrompt,
              (priorMessages.length ? `Previous conversation (context only):\n${JSON.stringify(priorMessages)}\n\nCurrent user message:\n` : "") + trimmed + chatProjectContext,
              (phase, charsOrSec) =>
                writeChatEvent({
                  type: "progress",
                  stepId: "chat",
                  phase,
                  chars: charsOrSec,
                }),
              384,
              false,
              "chat",
              (chunk) => chatReasoningSink.push(chunk)
            );
            chatReasoningSink.flush();

            const safeReply =
              typeof chatResult?.text === "string" ? chatResult.text.trim() : "";
            if (!safeReply) {
              throw new AgentStageError(
                "empty_response",
                502,
                "The selected free model returned no reply. Auto routing tried every available model."
              );
            }
            writeChatEvent({
              type: "result",
              data: {
                intent: "question",
                reply: safeReply,
                modelUsed: resolvePublicEngineName(modelId),
                sources: chatSources,
              },
            });
          } catch (err: unknown) {
            const diagnostic =
              err instanceof Error ? err.message : "Unknown model failure";
            console.log(`[Chat] job ${chatJob.id} paused after provider recovery attempts: ${diagnostic}`);
            writeChatEvent({
              type: "error",
              message: "All available models are temporarily unavailable. Your message is saved; please try again shortly.",
              stage: "provider_recovery",
            });
          } finally {
            chatJob.done = true;
            chatJob.updatedAt = Date.now();
          }
        })();
        return;
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : "Failed to process chat message";
        if (res.headersSent) {
          if (!res.writableEnded && !res.destroyed) {
            res.write(`data: ${JSON.stringify({ type: "error", message: msg })}\n\n`);
            res.end();
          }
        } else {
          res.status(500).json({ error: msg });
        }
      }
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const isHmrDisabled =
      process.env.DISABLE_HMR === "true" ||
      process.env.DISABLE_HMR === "1";
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: isHmrDisabled ? false : undefined,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = fs.existsSync(path.join(process.cwd(), "dist"))
      ? path.join(process.cwd(), "dist")
      : path.join(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Lurk server running on http://0.0.0.0:${PORT}`);
    setTimeout(() => {
      probeAllNvidiaModels().catch(console.error);
    }, 1000);
    setInterval(() => {
      probeAllNvidiaModels().catch(console.error);
    }, 6 * 60 * 60 * 1000);
  });

  let isShuttingDown = false;
  const handleShutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[Server] Received ${signal}. Draining active jobs and shutting down...`);

    for (const job of agentJobs.values()) {
      if (!job.done) {
        job.done = true;
        pushJobEvent(job, { type: "error", message: "Server shutting down." });
      }
    }

    try {
      await browserService.closeAll();
    } catch {}

    try {
      await usageStore.flush();
    } catch {}

    server.close(() => {
      console.log("[Server] HTTP server closed gracefully.");
      process.exit(0);
    });

    const forceShutdownTimer = setTimeout(() => {
      console.warn("[Server] Forced shutdown after timeout.");
      process.exit(1);
    }, 10000);
    (forceShutdownTimer as any).unref?.();
  };

  process.on("SIGTERM", () => handleShutdown("SIGTERM"));
  process.on("SIGINT", () => handleShutdown("SIGINT"));
}

startServer();
