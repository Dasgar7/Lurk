import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isNonChatModel,
  parseGeminiModels,
  parseOpenAiCompatModels,
  parseOpenRouterModels,
  resetDiscoveryForTests,
  type DiscoveredModel,
} from '../server/modelDiscovery';
import { fallbackChain as catalogFallbackChain, contentFromOpenAi, MODEL_CATALOG } from '../server/models';
import { resetRouterForTests, routeModels } from '../server/modelRouter';
import {
  ensureStoreKeepsHostedApp,
  extractHtml,
  generateProjectFilesWithSmith,
  htmlLooksComplete,
  planWithSmith,
  tokenLimit,
} from '../server/smithBuilder';
import type { ProjectSpec } from '../server/projects';

const LANDING_SPEC: ProjectSpec = {
  archetype: 'landing',
  name: 'Harbor Roast',
  tagline: 'Coffee on the waterfront.',
  prompt: 'landing page for a coffee shop',
  palette: 'amber',
  primary: '#D97706',
  accent: '#FBBF24',
  storageKey: 'lurk_harbor_roast',
  features: ['Menu', 'Hours', 'Visit'],
  seed: [],
};

const COMPLETE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Harbor Roast</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <header><h1>Harbor Roast</h1><p>Fresh coffee by the water, roasted every morning.</p></header>
  <main>
    <section id="menu"><h2>Menu</h2><p>Espresso, filter, and pastries.</p></section>
    <section id="hours"><h2>Hours</h2><p>Open daily from 7am to 6pm.</p></section>
    <section id="visit"><h2>Visit</h2><p>Find us on the harbor walk.</p><button id="visitBtn">Get directions</button></section>
  </main>
  <script src="app.js" defer></script>
</body>
</html>`;

const COMPLETE_CSS = `body { margin: 0; font-family: Georgia, serif; background: #1c140c; color: #fff7ed; }
header, main { max-width: 880px; margin: 0 auto; padding: 24px; }
button { background: #d97706; color: white; border: 0; padding: 10px 14px; }`;

const COMPLETE_JS = `document.addEventListener('DOMContentLoaded', function () {
  var button = document.getElementById('visitBtn');
  if (button) button.addEventListener('click', function () { window.location.hash = 'visit'; });
});
`;

function discovered(partial: Partial<DiscoveredModel> & Pick<DiscoveredModel, 'id' | 'upstream' | 'provider'>): DiscoveredModel {
  return {
    label: partial.upstream,
    tag: 'Free',
    kind: partial.kind || 'openai-compat',
    baseUrl: partial.baseUrl || 'https://example.test/v1/chat/completions',
    ...partial,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  resetDiscoveryForTests();
  resetRouterForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('non-chat model filtering', () => {
  const excluded = [
    'lyria-3-pro',
    'starcoder2-15b',
    'riva-translate',
    'bge-multilingual-gemma2',
    'nano-banana',
    'transcribe',
    'robotics',
    'computer-use',
  ];

  it('flags the reported non-chat model ids', () => {
    for (const id of excluded) {
      expect(isNonChatModel(id), id).toBe(true);
    }
    expect(isNonChatModel('Mistral-Small-3.2-24B-Instruct-2506')).toBe(false);
    expect(isNonChatModel('Meta-Llama-3_3-70B-Instruct')).toBe(false);
  });

  it('drops non-chat OVH, NVIDIA, Gemini, and OpenRouter models from discovery', () => {
    const ovh = parseOpenAiCompatModels(
      {
        data: [
          { id: 'Mistral-Small-3.2-24B-Instruct-2506', max_completion_tokens: 131072 },
          { id: 'bge-multilingual-gemma2', max_completion_tokens: 0 },
          { id: 'lyria-3-pro' },
          { id: 'starcoder2-15b' },
          { id: 'riva-translate-4b-instruct-v2' },
        ],
      },
      { provider: 'OVH AI Endpoints', baseUrl: 'https://example.test' }
    ).map((model) => model.upstream);
    expect(ovh).toEqual(['Mistral-Small-3.2-24B-Instruct-2506']);

    const nvidia = parseOpenAiCompatModels(
      { data: [{ id: 'google/gemma-3-12b-it' }, { id: 'bigcode/starcoder2-15b' }, { id: 'nvidia/riva-translate-4b-instruct-v2' }] },
      { provider: 'NVIDIA NIM', baseUrl: 'https://example.test' }
    ).map((model) => model.upstream);
    expect(nvidia).toEqual(['google/gemma-3-12b-it']);

    const gemini = parseGeminiModels({
      models: [
        { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-nano-banana-2-1', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3-5-transcribe', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-robotics-er-2-preview', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-2.5-computer-use-preview-10-2025', supportedGenerationMethods: ['generateContent'] },
      ],
    }).map((model) => model.upstream);
    expect(gemini).toEqual(['gemini-2.5-flash']);

    const openrouter = parseOpenRouterModels({
      data: [
        { id: 'z-ai/glm-5.3:free', name: 'GLM', pricing: { prompt: '0', completion: '0' }, architecture: { modality: 'text->text' } },
        { id: 'google/lyria-3-pro-preview', name: 'Lyria 3 Pro', pricing: { prompt: '0', completion: '0' }, architecture: { modality: 'text->text' } },
      ],
    }).map((model) => model.upstream);
    expect(openrouter).toEqual(['z-ai/glm-5.3:free']);
  });
});

describe('reasoning text is never treated as code', () => {
  it('returns empty content when only reasoning fields are present', () => {
    expect(
      contentFromOpenAi({
        choices: [{ message: { content: '', reasoning: 'I will write a file now.', reasoning_content: 'step by step' } }],
      })
    ).toBe('');
    expect(
      contentFromOpenAi({
        choices: [{ message: { content: null, reasoning_content: '<html>not code</html>' } }],
      })
    ).toBe('');
    expect(
      contentFromOpenAi({
        choices: [{ message: { content: '<!DOCTYPE html><html></html>' } }],
      })
    ).toContain('<html>');
  });
});

describe('truncated HTML is not silently closed', () => {
  it('does not append </html> to a cut-off document', () => {
    const truncated = '<!DOCTYPE html><html lang="en"><head><title>Cut</title></head><body><h1>Hello';
    const extracted = extractHtml(truncated);
    expect(extracted).not.toMatch(/<\/html>/i);
    expect(htmlLooksComplete(extracted)).toBe(false);
  });

  it('raises per-file token budgets so full apps can finish', () => {
    expect(tokenLimit('index.html')).toBeGreaterThanOrEqual(6000);
    expect(tokenLimit('styles.css')).toBeGreaterThanOrEqual(4500);
    expect(tokenLimit('app.js')).toBeGreaterThanOrEqual(6000);
  });
});

describe('GNX Smith last-resort routing', () => {
  it('keeps GNX Smith at the end of the catalog fallback chain', () => {
    const chain = catalogFallbackChain();
    expect(chain.at(-1)).toBe('gnx-smith');
    expect(chain.filter((id) => id === 'gnx-smith')).toHaveLength(1);
    expect(MODEL_CATALOG.some((model) => /anthropic|openai/i.test(`${model.provider} ${model.upstream}`))).toBe(false);
  });

  it('ranks healthy free chat models ahead of GNX Smith and heavy reasoning models', () => {
    resetDiscoveryForTests([
      discovered({
        id: 'ovh-mistral-small',
        provider: 'OVH AI Endpoints',
        upstream: 'Mistral-Small-3.2-24B-Instruct-2506',
      }),
      discovered({
        id: 'ovh-deepseek-v4',
        provider: 'OVH AI Endpoints',
        upstream: 'DeepSeek-V4.1-Flash-1017',
        reasoning: true,
      }),
      discovered({
        id: 'ovh-qwen3-8',
        provider: 'OVH AI Endpoints',
        upstream: 'Qwen3.8-27B',
        reasoning: true,
      }),
      discovered({
        id: 'gnx-smith',
        provider: 'Genex',
        upstream: 'smith',
        kind: 'gnx',
        baseUrl: undefined,
      }),
    ]);
    resetRouterForTests();
    for (const task of ['plan', 'code', 'style', 'repair'] as const) {
      const ranked = routeModels(task);
      expect(ranked.at(-1)).toBe('gnx-smith');
      expect(ranked.indexOf('ovh-mistral-small')).toBeLessThan(ranked.indexOf('ovh-deepseek-v4'));
      expect(ranked.indexOf('ovh-mistral-small')).toBeLessThan(ranked.indexOf('ovh-qwen3-8'));
      expect(ranked.indexOf('ovh-mistral-small')).toBeLessThan(ranked.indexOf('gnx-smith'));
    }
  });
});

describe('truncated generations fall back to the next model', () => {
  it('rejects finish_reason length and writes files from the next free model', async () => {
    vi.useFakeTimers();
    resetDiscoveryForTests([
      discovered({
        id: 'cut-off-model',
        provider: 'OVH AI Endpoints',
        upstream: 'Mistral-Small-3.2-24B-Instruct-2506',
      }),
      discovered({
        id: 'complete-model',
        provider: 'OVH AI Endpoints',
        upstream: 'Meta-Llama-3_3-70B-Instruct',
      }),
      discovered({
        id: 'gnx-smith',
        provider: 'Genex',
        upstream: 'smith',
        kind: 'gnx',
      }),
    ]);
    resetRouterForTests();

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (String(_url).includes('smith') || body.model === 'smith') {
        throw new Error('GNX Smith should not be used while a free model still works.');
      }
      if (body.model === 'Mistral-Small-3.2-24B-Instruct-2506') {
        return jsonResponse({
          choices: [
            {
              finish_reason: 'length',
              message: {
                content: '<!DOCTYPE html><html lang="en"><head><title>Cut off</title></head><body><h1>Harbor',
                reasoning: 'I am still thinking about the layout.',
              },
            },
          ],
        });
      }
      const prompt = JSON.stringify(body.messages || []);
      if (/styles\.css/i.test(prompt) && /Write a complete styles\.css/i.test(prompt)) {
        return jsonResponse({ choices: [{ finish_reason: 'stop', message: { content: COMPLETE_CSS } }] });
      }
      if (/Write a complete app\.js/i.test(prompt) || /Fix this app\.js/i.test(prompt)) {
        return jsonResponse({ choices: [{ finish_reason: 'stop', message: { content: COMPLETE_JS } }] });
      }
      return jsonResponse({ choices: [{ finish_reason: 'stop', message: { content: COMPLETE_HTML } }] });
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = generateProjectFilesWithSmith(LANDING_SPEC);
    await vi.runAllTimersAsync();
    const result = await pending;

    const html = result.files.find((file) => file.path === 'index.html')?.content || '';
    expect(html).toContain('Harbor Roast');
    expect(html).toMatch(/<\/html>/i);
    expect(html).not.toContain('Cut off');
    expect(result.files.find((file) => file.path === 'styles.css')?.content).toContain('font-family');
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('smith'))).toBe(false);
    const usedModels = fetchMock.mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)).model);
    expect(usedModels).toContain('Mistral-Small-3.2-24B-Instruct-2506');
    expect(usedModels).toContain('Meta-Llama-3_3-70B-Instruct');
  });
});

describe('no fake local plans or canned app fallbacks', () => {
  it('throws instead of inventing a local plan when every model fails', async () => {
    resetDiscoveryForTests([
      discovered({
        id: 'broken-model',
        provider: 'OVH AI Endpoints',
        upstream: 'Mistral-Small-3.2-24B-Instruct-2506',
      }),
    ]);
    resetRouterForTests();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ message: 'nope' }, 503)));
    await expect(planWithSmith('habit tracker')).rejects.toThrow(/could not|HTTP 503|did not answer|finish/i);
  });

  it('throws instead of saving a canned CSS/JS fallback when generation fails', async () => {
    resetDiscoveryForTests([
      discovered({
        id: 'html-only-model',
        provider: 'OVH AI Endpoints',
        upstream: 'Mistral-Small-3.2-24B-Instruct-2506',
      }),
    ]);
    resetRouterForTests();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'));
        const prompt = JSON.stringify(body.messages || []);
        if (/Write a complete index\.html/i.test(prompt)) {
          return jsonResponse({ choices: [{ finish_reason: 'stop', message: { content: COMPLETE_HTML } }] });
        }
        return jsonResponse({ message: 'generation failed' }, 503);
      })
    );
    await expect(generateProjectFilesWithSmith(LANDING_SPEC)).rejects.toThrow();
  });

  it('keeps builder and progress UI free of local template fallbacks', () => {
    const builder = fs.readFileSync(path.join(process.cwd(), 'server/smithBuilder.ts'), 'utf8');
    const progress = fs.readFileSync(path.join(process.cwd(), 'src/components/BuildProgress.tsx'), 'utf8');
    expect(builder).not.toMatch(/local plan|working fallback|fallbackCss|fallbackApp|fallbackStore/);
    expect(progress).not.toContain("label: iterate ? 'Understanding your change' : 'Planning the app'");
    expect(progress).toContain('steps.map((step)');
  });

  it('keeps a generated store from replacing the hosted LurkApp runtime', () => {
    const guarded = ensureStoreKeepsHostedApp('window.LurkApp = { auth: {} };\nwindow.LurkStore = { load() {} };');
    expect(guarded).toContain('window.LurkApp = window.LurkApp ||');
    expect(guarded).toContain('window.LurkStore');
  });
});
