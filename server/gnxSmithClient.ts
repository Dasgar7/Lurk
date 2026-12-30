import { config, DEFAULT_SMITH_URL, safeLog } from './config';
import { callCatalogModel } from './models';

export type SmithRole = 'system' | 'user' | 'assistant';
export interface SmithMessage {
  role: SmithRole;
  content: string;
}

export interface SmithOptions {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  attempts?: number;
  /** Catalog model id. Defaults to GNX Smith. */
  model?: string;
  signal?: AbortSignal;
  /** Receives text deltas when stream is supported. */
  onDelta?: (delta: string) => void;
  stream?: boolean;
}

export class GnxSmithError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'GnxSmithError';
    this.status = status;
  }
}

const WAKE_DELAY_MS = 8000;

let smithUrlCheckedAt = 0;

/**
 * GNX Smith runs on a free GPU behind a tunnel that changes address. When a
 * Hugging Face token is configured, read the current address from url.json so
 * Lurk follows the live server instead of a stale env value.
 */
export async function refreshGnxSmithUrl(force = false): Promise<boolean> {
  if (!config.hfToken) return false;
  if (!force && Date.now() - smithUrlCheckedAt < 20_000) return false;
  smithUrlCheckedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(config.gnxSmithUrlJson, {
      headers: { Authorization: `Bearer ${config.hfToken}` },
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const data: any = await res.json();
    const raw = typeof data?.url === 'string' ? data.url.trim().replace(/\/+$/, '') : '';
    const url = /^https:\/\//i.test(raw) ? raw : '';
    if (!url) return false;
    if (url !== config.gnxSmithUrl) {
      config.gnxSmithUrl = url;
      safeLog(`[smith] updated Smith address from url.json: ${url}`);
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

function extractContent(payload: any): string {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('');
  }
  return '';
}

async function readStream(response: Response, onDelta?: (delta: string) => void): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index: number;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const parsed = JSON.parse(data);
        const delta =
          parsed?.choices?.[0]?.delta?.content ??
          parsed?.choices?.[0]?.message?.content ??
          '';
        if (typeof delta === 'string' && delta) {
          full += delta;
          onDelta?.(delta);
        }
      } catch {
        // Ignore malformed keepalive frames from the model server.
      }
    }
  }
  return full;
}

/**
 * Calls GNX Smith, Genex's free llama.cpp chat-completions server.
 * No API key is used. 502/503 means the free instance is waking up: wait ~8s
 * and retry up to 5 times.
 */
export async function callGnxSmith(
  messages: SmithMessage[],
  options: SmithOptions = {}
): Promise<{ text: string; attempts: number; latencyMs: number }> {
  if (options.model && options.model !== 'gnx-smith') {
    const result = await callCatalogModel(options.model, messages, {
      maxTokens: options.maxTokens,
      temperature: options.temperature,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      onDelta: options.onDelta,
    });
    return result;
  }
  await refreshGnxSmithUrl();
  const maxTokens = Math.max(16, Math.min(options.maxTokens ?? 256, 2400));
  const temperature = options.temperature ?? 0.2;
  const attempts = Math.max(1, Math.min(options.attempts ?? 5, 5));
  const timeoutMs = options.timeoutMs ?? 45_000;
  const useStream = options.stream === true || Boolean(options.onDelta);
  const startedAt = Date.now();
  let lastError = 'The builder did not answer.';

  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${config.gnxSmithUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: useStream ? 'text/event-stream, application/json' : 'application/json',
        },
        body: JSON.stringify({
          model: config.gnxSmithModel,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: useStream,
        }),
        signal: controller.signal,
      });

      if (response.status === 502 || response.status === 503) {
        lastError = `The builder is waking up (HTTP ${response.status}).`;
        if (attempt < attempts) {
          await sleep(WAKE_DELAY_MS, options.signal);
          continue;
        }
        throw new GnxSmithError(lastError, response.status);
      }

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new GnxSmithError(
          `The builder returned HTTP ${response.status}${body ? `: ${body.slice(0, 160)}` : ''}`,
          response.status
        );
      }

      const contentType = response.headers.get('content-type') || '';
      let text = '';
      if (contentType.includes('text/event-stream') && response.body) {
        text = await readStream(response, options.onDelta);
      } else {
        const raw = await response.text();
        // Some llama.cpp builds stream even when stream=false is requested.
        if (/^data:\s*/m.test(raw) && raw.includes('data:')) {
          let parsedText = '';
          for (const line of raw.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            try {
              const parsed = JSON.parse(data);
              const delta = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content ?? '';
              if (typeof delta === 'string') parsedText += delta;
            } catch {
              // ignore
            }
          }
          text = parsedText || raw;
        } else {
          try {
            text = extractContent(JSON.parse(raw));
          } catch {
            throw new GnxSmithError('The builder returned a response that was not valid JSON.');
          }
        }
      }

      const clean = (text || '').trim();
      if (!clean) {
        lastError = 'The builder returned an empty response.';
        if (attempt < attempts) {
          await sleep(1200, options.signal);
          continue;
        }
        throw new GnxSmithError(lastError);
      }
      return { text: clean, attempts: attempt, latencyMs: Date.now() - startedAt };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError' && options.signal?.aborted) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      let timedOut = false;
      if (error instanceof DOMException && error.name === 'AbortError') {
        lastError = 'The builder timed out.';
        timedOut = true;
      } else if (/timed out|aborted/i.test(message)) {
        lastError = 'The builder timed out.';
        timedOut = true;
      } else {
        lastError = message;
      }
      if (error instanceof GnxSmithError && error.status && error.status !== 502 && error.status !== 503) {
        throw error;
      }
      // A slow model that ran past its time budget will not finish on a quick
      // retry. Let the caller try the next model or retry the file instead.
      if (timedOut) break;
      if (attempt < attempts) {
        await sleep(error instanceof GnxSmithError ? 1200 : 2000, options.signal);
        continue;
      }
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  throw new GnxSmithError(lastError);
}

/**
 * The small model sometimes starts with a refusal phrase. Never let a reply
 * open with "I can't" / "I cannot" / "I can’t".
 */
export function removeLeadingRefusal(text: string): string {
  let out = (text || '').trim();
  out = out.replace(/^(?:i\s*(?:can(?:'|’)?t|cannot|can\s+not|am\s+unable\s+to|'m\s+unable\s+to|won't|will\s+not)\b[^.!?\n]*[.!?]\s*)+/i, '');
  out = out.replace(/^(?:sorry|apologies)[,!.\s]+/i, '');
  return out.trim();
}

export async function checkGnxSmithHealth(timeoutMs = 12_000): Promise<{ ok: boolean; status?: number; error?: string }> {
  const probe = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${config.gnxSmithUrl}/health`, { signal: controller.signal });
      return { ok: res.ok, status: res.status };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      clearTimeout(timer);
    }
  };
  await refreshGnxSmithUrl();
  const first = await probe();
  if (first.ok) return first;
  if (await refreshGnxSmithUrl(true)) {
    const second = await probe();
    if (second.ok) return second;
  }
  // The address in url.json can be a temporary tunnel that has expired. Fall
  // back to the default Smith server while it is healthy.
  if (config.gnxSmithUrl !== DEFAULT_SMITH_URL) {
    const previous = config.gnxSmithUrl;
    config.gnxSmithUrl = DEFAULT_SMITH_URL;
    const fallback = await probe();
    if (fallback.ok) return fallback;
    config.gnxSmithUrl = previous;
  }
  return first;
}
