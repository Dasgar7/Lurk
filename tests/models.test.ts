import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BUILD_MODEL,
  MODEL_CATALOG,
  callCatalogModel,
  fallbackChain,
  findModel,
  publicCatalog,
} from '../server/models';

const EXISTING_IDS = [
  'gnx-smith',
  'gemini-4-hydrogen',
  'gemini-helium',
  'groq-qwen3.8-27b',
  'nvidia-qwen4-35b',
  'ovh-deepseek-v4.1-flash',
  'ovh-mistral-small-3.2',
  'ovh-llama-3.3-70b',
  'openrouter-glm-5.3',
];

describe('model catalog and builder default', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) delete process.env[key];
    }
    Object.assign(process.env, originalEnv);
    vi.unstubAllGlobals();
  });

  it('lists Claude Opus 5.6 as the default builder and keeps the existing models', () => {
    expect(DEFAULT_BUILD_MODEL).toBe('claude-opus-5-6');
    expect(MODEL_CATALOG[0]?.id).toBe('claude-opus-5-6');
    expect(MODEL_CATALOG[0]?.upstream).toBe('claude-opus-5-6');
    expect(MODEL_CATALOG[0]?.kind).toBe('anthropic');
    expect(MODEL_CATALOG[0]?.keyEnv).toBe('ANTHROPIC_API_KEY');
    for (const id of EXISTING_IDS) {
      expect(MODEL_CATALOG.some((model) => model.id === id)).toBe(true);
    }
    expect(publicCatalog().map((model) => model.id)).toContain('claude-opus-5-6');
  });

  it('falls unknown ids back to GNX Smith', () => {
    expect(findModel('not-a-real-model').id).toBe('gnx-smith');
    expect(findModel(undefined).id).toBe('gnx-smith');
  });

  it('starts the fallback chain with Opus 5.6 when the Anthropic key is set', () => {
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
    delete process.env.GEMINI_API_KEY;
    expect(fallbackChain()[0]).toBe('claude-opus-5-6');
    expect(fallbackChain('claude-opus-5-6')[0]).toBe('claude-opus-5-6');
    expect(fallbackChain('gnx-smith')[0]).toBe('gnx-smith');
    expect(fallbackChain('claude-opus-5-6')).toContain('gnx-smith');
    expect(fallbackChain('claude-opus-5-6')).toContain('ovh-llama-3.3-70b');
  });

  it('skips Opus 5.6 when the Anthropic key is missing and keeps the free fallbacks', () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const chain = fallbackChain();
    expect(chain).not.toContain('claude-opus-5-6');
    expect(chain[0]).toBe('gnx-smith');
    expect(chain).toContain('ovh-llama-3.3-70b');
    expect(publicCatalog().find((model) => model.id === 'claude-opus-5-6')?.tag).toMatch(/key missing/);
  });

  it('calls the Anthropic Messages API without sampling parameters', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
    delete process.env.ANTHROPIC_BASE_URL;
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [
            { type: 'thinking', thinking: '' },
            { type: 'text', text: 'built with opus' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await callCatalogModel(
      'claude-opus-5-6',
      [
        { role: 'system', content: 'Write only the file.' },
        { role: 'user', content: 'Make a todo app.' },
      ],
      { maxTokens: 150, temperature: 0.2, timeoutMs: 5_000 }
    );

    expect(result.text).toBe('built with opus');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('test-anthropic-key');
    expect(headers['anthropic-version']).toBe('2026-10-21');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('claude-opus-5-6');
    expect(body.temperature).toBeUndefined();
    expect(body.top_p).toBeUndefined();
    expect(body.top_k).toBeUndefined();
    expect(body.thinking).toEqual({ type: 'adaptive' });
    expect(body.output_config).toEqual({ effort: 'low' });
    expect(body.max_tokens).toBeGreaterThanOrEqual(8192);
    expect(body.system).toBe('Write only the file.');
    expect(body.messages).toEqual([{ role: 'user', content: 'Make a todo app.' }]);
  });

  it('uses ANTHROPIC_BASE_URL when it is set', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
    process.env.ANTHROPIC_BASE_URL = 'https://anthropic.example.test/';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    await callCatalogModel('claude-opus-5-6', [{ role: 'user', content: 'hi' }], { timeoutMs: 5_000 });
    expect(fetchMock.mock.calls[0][0]).toBe('https://anthropic.example.test/v1/messages');
  });
});
