import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../server/config';
import { resetDiscoveryForTests } from '../server/modelDiscovery';
import { markModelFailure, modelDisplayName, resetRouterForTests, routeModels, scoreModel } from '../server/modelRouter';
import { MODEL_CATALOG } from '../server/models';
import { refreshGnxSmithUrl } from '../server/gnxSmithClient';
import { hardenProjectFiles, SMITH_PALETTES } from '../server/smithBuilder';
import type { ProjectFile, ProjectSpec } from '../server/projects';
import fs from 'node:fs';

function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

const spec: ProjectSpec = {
  archetype: 'landing',
  name: 'Bean Street',
  tagline: 'Coffee shop.',
  prompt: 'a landing page for a coffee shop with a menu and an order form',
  palette: 'amber',
  primary: SMITH_PALETTES.amber.primary,
  accent: SMITH_PALETTES.amber.accent,
  storageKey: 'lurk_test',
  features: ['Menu', 'Order form'],
  seed: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  config.hfToken = '';
  config.gnxSmithUrlJson = 'https://huggingface.co/genex-zen/gnx-smith-3b/resolve/main/serve/url.json';
  config.gnxSmithUrl = 'https://sms-affiliates-respective-sim.trycloudflare.com';
});

describe('GNX Smith is the first builder model', () => {
  it('gives Smith the top score for plan, code, style, and repair', () => {
    resetDiscoveryForTests();
    const smith = MODEL_CATALOG.find((model) => model.id === 'gnx-smith')!;
    for (const task of ['plan', 'code', 'style', 'repair'] as const) {
      for (const other of MODEL_CATALOG.filter((model) => model.id !== 'gnx-smith')) {
        expect(scoreModel(smith, task)).toBeGreaterThan(scoreModel(other, task));
      }
    }
  });

  it('routes every building task to gnx-smith first and keeps fallbacks after it', () => {
    resetDiscoveryForTests();
    resetRouterForTests();
    for (const task of ['plan', 'code', 'style', 'repair'] as const) {
      const ids = routeModels(task);
      expect(ids[0]).toBe('gnx-smith');
      expect(ids.length).toBeGreaterThan(1);
    }
    // When Smith is cooling down after a failure, external models take over.
    markModelFailure('gnx-smith', 503);
    expect(routeModels('code')).not.toContain('gnx-smith');
  });

  it('names Smith in job output and server logs', () => {
    const agent = read('server/agent.ts');
    expect(agent).toContain('safeLog(`[build] model used: ${id}`)');
    expect(agent).toContain("emit({ type: 'model', model: id, label: modelDisplayName(id) })");
    expect(agent).toContain('safeLog(`[build] models used:');
    expect(agent).toContain('safeLog(`[iterate] model used: ${id}`)');
    expect(modelDisplayName('gnx-smith')).toBe('GNX Smith');
  });
});

describe('No fallback template reaches the user', () => {
  it('never calls a fallback builder from the build or edit paths', () => {
    const builder = read('server/smithBuilder.ts');
    const generate = builder.slice(builder.indexOf('export async function generateProjectFilesWithSmith'), builder.indexOf('function editablePaths'));
    expect(generate).not.toContain('fallbackHtml');
    expect(generate).not.toContain('fallbackCss');
    expect(generate).not.toContain('fallbackApp');
    expect(generate).not.toContain('fallbackForPath');
    expect(generate).not.toContain('fallbackProjectFiles');
    const edit = builder.slice(builder.indexOf('export async function editProjectFilesWithSmith'));
    expect(edit).not.toContain('hardenProjectFiles');
    expect(edit).not.toContain('fallbackProjectFiles');
    const agent = read('server/agent.ts');
    expect(agent).not.toContain('fallbackProjectFiles');
    expect(agent).toContain('deleteProject(uid, projectId)');
  });

  it('repairs with the model and then fails with a clear retry message', () => {
    const builder = read('server/smithBuilder.ts');
    expect(builder).toContain('for (let round = 1; round <= 3 && !validation.ok; round++)');
    expect(builder).toContain('Problems found:');
    expect(builder).toContain('after two tries. Please try again.');
    expect(builder).toContain('after 3 fix rounds');
  });

  it('keeps a broken model file as it is and fails validation', () => {
    const files = [
      { path: 'index.html', language: 'html' as const, content: '<!DOCTYPE html><html><head></head><body><main></main></body></html>', updatedAt: 1 },
      { path: 'styles.css', language: 'css' as const, content: 'body { color: red;', updatedAt: 1 },
      { path: 'app.js', language: 'javascript' as const, content: 'const x = ;', updatedAt: 1 },
    ];
    const result = hardenProjectFiles(files, spec);
    expect(result.validation.ok).toBe(false);
    expect(result.files.find((file) => file.path === 'app.js')?.content).toBe('const x = ;');
    expect(result.files.find((file) => file.path === 'styles.css')?.content).toBe('body { color: red;');
  });
});

describe('Smith address refresh from url.json', () => {
  it('reads the new tunnel address from Hugging Face url.json', async () => {
    config.gnxSmithUrl = 'https://dead-tunnel.trycloudflare.com';
    config.hfToken = 'hf_test_token';
    const calls: Array<{ url: string; auth: string | null }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      calls.push({ url: String(url), auth: headers.Authorization || null });
      return new Response(JSON.stringify({ url: 'https://live-tunnel.trycloudflare.com/', ready: true }), { status: 200 });
    }));
    const changed = await refreshGnxSmithUrl(true);
    expect(changed).toBe(true);
    expect(config.gnxSmithUrl).toBe('https://live-tunnel.trycloudflare.com');
    expect(calls[0].url).toBe('https://huggingface.co/genex-zen/gnx-smith-3b/resolve/main/serve/url.json');
    expect(calls[0].auth).toBe('Bearer hf_test_token');
  });

  it('does nothing when HF_TOKEN is not set', async () => {
    config.hfToken = '';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const changed = await refreshGnxSmithUrl(true);
    expect(changed).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes the address and retries Smith once before external fallbacks', () => {
    const builder = read('server/smithBuilder.ts');
    expect(builder).toContain('recoverGnxSmith()');
    expect(builder).toContain('Refreshing the Smith address and trying again');
    expect(builder).toContain('attempts: i === 0 ? (id === \'gnx-smith\' ? 3 : (options.attempts ?? 2)) : 1');
    const client = read('server/gnxSmithClient.ts');
    expect(client).toContain('if (await refreshGnxSmithUrl(true)) {');
    expect(client).toContain('if (config.gnxSmithUrl !== DEFAULT_SMITH_URL)');
  });
});

describe('Preview browser allowlist and app quality checks', () => {
  it('allows same-host preview pages and LurkApp backend calls in the browser check', async () => {
    const { previewHostAllowed } = await import('../server/browserService');
    expect(previewHostAllowed(`http://127.0.0.1:${config.port}/api/preview/tok/index.html`)).toBe(true);
    expect(previewHostAllowed(`http://127.0.0.1:${config.port}/api/app/tok/db/orders`)).toBe(true);
    expect(previewHostAllowed('https://evil.example/api/app/tok/db/orders')).toBe(false);
  });

  it('rejects forms with actions, unhandled forms, href="#", repeated code and cut-off scripts', async () => {
    const builder = await import('../server/smithBuilder');
    const spec = {
      archetype: 'landing' as const,
      name: 'Coffee Shop',
      tagline: 'Coffee.',
      prompt: 'a landing page for a coffee shop with a menu and an order form',
      primary: '#7c3aed',
      accent: '#ec4899',
      storageKey: 'lurk_coffee',
      features: ['Menu', 'Order form'],
      seed: [],
      palette: 'amber' as const,
    };
    const base: ProjectFile[] = [
      { path: 'index.html', language: 'html', updatedAt: 0, content: '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><nav><a href="#menu">Menu</a></nav><form id="f"><input id="n"><button>Send</button></form><section id="menu">Coffee menu</section><script src="app.js"></script></body></html>' },
      { path: 'styles.css', language: 'css', updatedAt: 0, content: 'body{background:#111;color:#fff;font-family:sans-serif;padding:20px}button{padding:10px}' },
      { path: 'app.js', language: 'javascript', updatedAt: 0, content: "function submitOrder(event) {\n  event.preventDefault();\n  const f = document.getElementById('f');\n  f.reset();\n}\n".repeat(3) },
    ];
    expect(builder.validateProjectFiles(base, spec).ok).toBe(false);
    expect(builder.looksTruncated('app.js', 'const a = 1;\nwindow')).toBe(true);

    const good: ProjectFile[] = [
      base[0],
      base[1],
      { path: 'app.js', language: 'javascript', updatedAt: 0, content: "const f = document.getElementById('f');\nif (f) f.addEventListener('submit', (e) => { e.preventDefault(); });\n" },
    ];
    expect(builder.validateProjectFiles(good, spec).ok).toBe(true);

    const badAction: ProjectFile[] = [{ ...good[0], content: good[0].content.replace('<form id="f">', '<form id="f" action="/submit-order" method="post">') }, good[1], good[2]];
    expect(builder.validateProjectFiles(badAction, spec).errors.join(' ')).toContain('action="/submit-order"');

    const unhandled: ProjectFile[] = [good[0], good[1], { path: 'app.js', language: 'javascript', updatedAt: 0, content: "const f = document.getElementById('f');\nconsole.log(f);\n" }];
    expect(builder.validateProjectFiles(unhandled, spec).errors.join(' ')).toContain('never handles its submit event');

    const deadLinks: ProjectFile[] = [{ ...good[0], content: good[0].content.replace('href="#menu"', 'href="#"') }, good[1], good[2]];
    expect(builder.validateProjectFiles(deadLinks, spec).errors.join(' ')).toContain('href="#"');

    const noButton: ProjectFile[] = [{ ...good[0], content: good[0].content.replace('<button>Send</button>', '') }, good[1], good[2]];
    expect(builder.validateProjectFiles(noButton, spec).errors.join(' ')).toContain('no submit button');

    const alerting: ProjectFile[] = [good[0], good[1], { ...good[2], content: good[2].content.replace('e.preventDefault();', "e.preventDefault(); alert('Order placed');") }];
    expect(builder.validateProjectFiles(alerting, spec).errors.join(' ')).toContain('uses alert()');

    const nullMessage: ProjectFile[] = [good[0], good[1], { ...good[2], content: `${good[2].content}const msg = document.querySelector('#message');\nmsg.textContent = 'Thanks';\n` }];
    expect(builder.validateProjectFiles(nullMessage, spec).errors.join(' ')).toContain('not in index.html: message');

    const guardedMessage: ProjectFile[] = [good[0], good[1], { ...good[2], content: `${good[2].content}const msg = document.querySelector('#message');\nif (msg) msg.textContent = 'Thanks';\n` }];
    expect(builder.validateProjectFiles(guardedMessage, spec).ok).toBe(true);

    const locationVar: ProjectFile[] = [good[0], good[1], { ...good[2], content: `${good[2].content}const location = 'Main St';\nconsole.log(location);\n` }];
    expect(builder.validateProjectFiles(locationVar, spec).errors.join(' ')).toContain('named location');

    const fakePost: ProjectFile[] = [good[0], good[1], { ...good[2], content: `${good[2].content}fetch('/submit-order', { method: 'POST', body: 'x' });\n` }];
    expect(builder.validateProjectFiles(fakePost, spec).errors.join(' ')).toContain('calls fetch()');

    const withMessage = builder.ensureFormMessage('<form id="f"><input id="n"><button>Send</button></form>');
    expect(withMessage).toContain('<p id="form-message" role="status" aria-live="polite"></p>');
    expect(withMessage.indexOf('form-message')).toBeLessThan(withMessage.indexOf('</form>'));
    expect(builder.ensureFormMessage(withMessage)).toBe(withMessage);
    expect(builder.ensureFormMessage('<p>No form here</p>')).toBe('<p>No form here</p>');
  });
});
