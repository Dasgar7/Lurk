import { config } from './config';

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
type Provider = { id: string; endpoint: string; key: string; model: string; headers?: Record<string, string> };

const disabledUntil = new Map<string, number>();

function isQuotaOrRateLimit(status: number, body: string): boolean {
  return status === 429 || /RESOURCE_EXHAUSTED|quota exceeded|rate.?limit|requests per day/i.test(body);
}

async function callChatProvider(provider: Provider, messages: ChatMessage[]): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 65000);
  try {
    const response = await fetch(provider.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${provider.key}`,
        ...provider.headers,
      },
      body: JSON.stringify({
        model: provider.model,
        messages,
        temperature: 0.2,
        max_tokens: 1400,
      }),
      signal: controller.signal,
    });
    const body = await response.text();
    if (!response.ok) {
      if (isQuotaOrRateLimit(response.status, body)) {
        const retry = body.match(/retry(?: in| after)[^0-9]*(?:(\\d+)h)?\\s*(?:(\\d+)m)?\\s*(?:(\\d+(?:\\.\\d+)?)s)?/i);
        const retryMs = retry
          ? (Number(retry[1] || 0) * 3600 + Number(retry[2] || 0) * 60 + Number(retry[3] || 0)) * 1000
          : 0;
        const daily = /per day|requests per day|GenerateRequestsPerDay/i.test(body);
        const cooldown = Math.max(daily ? 6 * 60 * 60 * 1000 : 90 * 1000, retryMs);
        disabledUntil.set(provider.id, Date.now() + Math.min(cooldown, 24 * 60 * 60 * 1000));
      }
      throw new Error(`${provider.id} returned HTTP ${response.status}`);
    }
    const parsed = JSON.parse(body);
    const content = parsed?.choices?.[0]?.message?.content;
    const text = typeof content === 'string'
      ? content
      : Array.isArray(content) ? content.map((part: any) => part?.text || '').join('') : '';
    if (!text.trim()) throw new Error(`${provider.id} returned an empty response`);
    return text.trim();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs the agent planner through configured providers. A quota-limited provider
 * is temporarily skipped, so a single exhausted free-tier account cannot halt
 * an otherwise runnable task. Only configured providers are attempted.
 */
export async function generatePlannerText(messages: ChatMessage[]): Promise<{ text: string; provider: string }> {
  const providers: Provider[] = [];
  if (config.kimiApiKey) providers.push({
    id: 'nvidia',
    endpoint: config.kimiApiEndpoint,
    key: config.kimiApiKey,
    model: config.kimiModel,
  });
  if (config.openRouterApiKey) {
    for (const model of [
      'nvidia/nemotron-3.5-lightning:free',
      'recursive/flint-v1.0:free',
      'deepseek/deepseek-chat:free',
    ]) providers.push({
      id: `openrouter:${model}`,
      endpoint: config.openRouterEndpoint,
      key: config.openRouterApiKey,
      model,
      headers: { 'HTTP-Referer': config.appUrl || 'https://lurk-vibe.vercel.app', 'X-Title': 'Lurk' },
    });
  }
  if (config.groqApiKey) providers.push({
    id: 'groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    key: config.groqApiKey,
    model: 'llama-3.3-70b-versatile',
  });

  const failures: string[] = [];
  for (const provider of providers) {
    if ((disabledUntil.get(provider.id) || 0) > Date.now()) continue;
    try {
      const text = await callChatProvider(provider, messages);
      disabledUntil.delete(provider.id);
      return { text, provider: provider.id.split(':')[0] };
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error(failures.length ? failures.join('; ') : 'No configured fallback providers are currently available');
}
