import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { config } from '../server/config';
import { saveProject, signPreviewToken, type LurkProject } from '../server/projects';
import { registerProjectBackendRoutes } from '../server/projectBackend';
import { applyApiCors, registerPreviewRoutes } from '../server/previewHttp';
import { injectPreviewRuntime } from '../server/previewRuntime';
import { ensureHtmlAssets, validateProjectFiles } from '../server/smithBuilder';
import type { ProjectFile, ProjectSpec } from '../src/types/lurk';

const SAMPLE_SPEC: ProjectSpec = {
  archetype: 'todo',
  name: 'Todo App',
  tagline: 'A simple todo app.',
  prompt: 'todo app',
  palette: 'violet',
  primary: '#7C3AED',
  accent: '#A855F7',
  storageKey: 'lurk_todo_app',
  features: ['Add tasks'],
  seed: [],
};

function sampleProject(id: string): LurkProject {
  const now = Date.now();
  return {
    id,
    name: 'Preview App',
    prompt: 'todo app',
    summary: 'notes',
    archetype: 'todo',
    spec: SAMPLE_SPEC,
    files: [
      {
        path: 'index.html',
        language: 'html',
        content:
          '<!DOCTYPE html><html><head><link rel="stylesheet" href="styles.css"></head><body><h1>Preview App</h1><p>Relative assets should load.</p><script src="app.js"></script></body></html>',
        updatedAt: now,
      },
      { path: 'styles.css', language: 'css', content: 'body { margin: 0; color: #111; background: #fff; }', updatedAt: now },
      { path: 'app.js', language: 'javascript', content: 'console.log("preview");', updatedAt: now },
    ],
    messages: [],
    createdAt: now,
    updatedAt: now,
    builtWith: 'Lurk',
  };
}

function runtimeSource(): string {
  const html = injectPreviewRuntime('<!DOCTYPE html><html><head></head><body>Hi</body></html>');
  const match = html.match(/<script data-lurk-preview-runtime="1">([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Preview runtime was not injected.');
  return match[1];
}

function throwingStorage() {
  const fail = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

type Listener = { type: string; fn: (event: any) => void; capture: boolean };

function runRuntime(options: {
  pathname: string;
  localStorage: { getItem: Function; setItem: Function; removeItem: Function };
  fetch?: typeof fetch;
}) {
  const messages: any[] = [];
  const listeners: Listener[] = [];
  const windowObj: any = {
    LurkApp: undefined,
    __lurkPreviewRuntime: undefined,
    addEventListener(type: string, fn: (event: any) => void, capture?: boolean) {
      listeners.push({ type, fn, capture: Boolean(capture) });
    },
  };
  const context: any = {
    window: windowObj,
    location: { pathname: options.pathname },
    localStorage: options.localStorage,
    fetch: options.fetch,
    parent: {
      postMessage(payload: unknown) {
        messages.push(payload);
      },
    },
    console: {
      error() {},
    },
    URLSearchParams,
    Promise,
    Date,
    Math,
    JSON,
    Object,
    String,
    Number,
    Boolean,
    Error,
    decodeURIComponent,
    encodeURIComponent,
  };
  context.console.error = function (...args: unknown[]) {
    context.__consoleErrors = (context.__consoleErrors || []).concat([args]);
  };
  vm.createContext(context);
  vm.runInContext(runtimeSource(), context);
  return { context, window: windowObj, messages, listeners };
}

function dispatch(listeners: Listener[], event: any, phase: 'capture' | 'bubble' | 'both' = 'both') {
  const ordered = listeners.filter((listener) => listener.type === event.type);
  if (phase === 'capture' || phase === 'both') {
    for (const listener of ordered.filter((item) => item.capture)) listener.fn(event);
  }
  if (phase === 'bubble' || phase === 'both') {
    for (const listener of ordered.filter((item) => !item.capture)) listener.fn(event);
  }
}

function gameFiles(overrides: Partial<Record<string, string>> = {}): ProjectFile[] {
  const now = Date.now();
  return [
    {
      path: 'index.html',
      language: 'html',
      content:
        overrides['index.html'] ||
        '<!DOCTYPE html><html lang="en"><head><title>Orbit</title><link rel="stylesheet" href="styles.css"></head><body><main><h1>Orbit</h1><p>Pilot the ship through the field.</p></main><script src="game.js"></script><script src="app.js" defer></script></body></html>',
      updatedAt: now,
    },
    {
      path: 'styles.css',
      language: 'css',
      content: 'body { margin: 0; font-family: sans-serif; background: #020617; color: #f8fafc; } canvas { display: block; }',
      updatedAt: now,
    },
    {
      path: 'game.js',
      language: 'javascript',
      content: overrides['game.js'] || 'const canvas = document.createElement("canvas"); document.body.appendChild(canvas); canvas.getContext("2d");',
      updatedAt: now,
    },
    {
      path: 'app.js',
      language: 'javascript',
      content: overrides['app.js'] || 'console.log("ready");',
      updatedAt: now,
    },
  ];
}

describe('LurkApp storage fallback in opaque previews', () => {
  it('keeps hosted auth tokens in memory when localStorage throws', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchMock = (async (url: string, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      calls.push({ url: String(url), headers });
      if (String(url).endsWith('/auth/register') || String(url).endsWith('/auth/login')) {
        return new Response(JSON.stringify({ token: 'bearer-opaque', user: { id: 'u1', email: 'lin@example.com' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (String(url).endsWith('/auth/me')) {
        return new Response(JSON.stringify({ user: { id: 'u1', email: 'lin@example.com' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (String(url).includes('/kv/')) {
        return new Response(JSON.stringify({ value: 'saved' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ records: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const runtime = runRuntime({
      pathname: '/api/preview/preview-token/index.html',
      localStorage: throwingStorage(),
      fetch: fetchMock,
    });

    const user = await runtime.window.LurkApp.auth.register({ email: 'lin@example.com', password: 'password1' });
    expect(user.email).toBe('lin@example.com');
    const me = await runtime.window.LurkApp.auth.me();
    expect(me.email).toBe('lin@example.com');
    await runtime.window.LurkApp.kv.set('theme', 'dark');
    await runtime.window.LurkApp.db.list('tasks');

    const authed = calls.filter((call) => call.url.includes('/auth/me') || call.url.includes('/kv/') || call.url.includes('/db/'));
    expect(authed.length).toBeGreaterThan(0);
    for (const call of authed) {
      expect(call.headers.Authorization).toBe('Bearer bearer-opaque');
    }
  });

  it('keeps local auth, db, and kv state when localStorage throws', async () => {
    const runtime = runRuntime({
      pathname: '/exported/index.html',
      localStorage: throwingStorage(),
    });

    const registered = await runtime.window.LurkApp.auth.register({ email: 'ada@example.com', password: 'password1' });
    expect(registered.email).toBe('ada@example.com');
    expect((await runtime.window.LurkApp.auth.me()).email).toBe('ada@example.com');

    await runtime.window.LurkApp.auth.logout();
    expect(await runtime.window.LurkApp.auth.me()).toBeNull();

    const loggedIn = await runtime.window.LurkApp.auth.login({ email: 'ada@example.com', password: 'password1' });
    expect(loggedIn.email).toBe('ada@example.com');

    const created = await runtime.window.LurkApp.db.create('notes', { title: 'Inbox' });
    expect(created.title).toBe('Inbox');
    expect(await runtime.window.LurkApp.db.list('notes')).toHaveLength(1);

    await runtime.window.LurkApp.kv.set('draft', { text: 'hello' });
    expect(await runtime.window.LurkApp.kv.get('draft')).toEqual({ text: 'hello' });
    expect(await runtime.window.LurkApp.kv.del('draft')).toBe(true);
    expect(await runtime.window.LurkApp.kv.get('draft')).toBeNull();
  });

  it('still persists LurkApp state to localStorage on normal origins', async () => {
    const storage = memoryStorage();
    const runtime = runRuntime({
      pathname: '/exported/index.html',
      localStorage: storage,
    });
    await runtime.window.LurkApp.auth.register({ username: 'ada', password: 'password1' });
    await runtime.window.LurkApp.kv.set('theme', 'light');
    expect([...storage.store.keys()].some((key) => key.endsWith(':user'))).toBe(true);
    expect([...storage.store.keys()].some((key) => key.endsWith(':session'))).toBe(true);
    expect([...storage.store.values()].some((value) => value.includes('light'))).toBe(true);
  });
});

describe('preview resource errors and console serialization', () => {
  it('reports failed script, stylesheet, and image loads once', () => {
    const runtime = runRuntime({
      pathname: '/api/preview/preview-token/index.html',
      localStorage: throwingStorage(),
    });
    runtime.messages.length = 0;

    dispatch(runtime.listeners, {
      type: 'error',
      target: { tagName: 'SCRIPT', src: 'http://preview.local/api/preview/app.js' },
    });
    dispatch(runtime.listeners, {
      type: 'error',
      target: { tagName: 'LINK', href: 'http://preview.local/api/preview/styles.css' },
    });
    dispatch(runtime.listeners, {
      type: 'error',
      target: { tagName: 'IMG', src: 'http://preview.local/missing.png' },
    });

    const errors = runtime.messages.filter((message) => message.type === 'error');
    expect(errors).toHaveLength(3);
    expect(errors[0]).toMatchObject({
      source: 'lurk-preview',
      type: 'error',
      filename: 'http://preview.local/api/preview/app.js',
    });
    expect(errors[0].message).toMatch(/script/i);
    expect(errors[1].message).toMatch(/link|styles\.css/i);
    expect(errors[2].message).toMatch(/img|missing\.png/i);
  });

  it('does not duplicate standard script errors through the capturing listener', () => {
    const runtime = runRuntime({
      pathname: '/api/preview/preview-token/index.html',
      localStorage: throwingStorage(),
    });
    runtime.messages.length = 0;
    const windowTarget = runtime.window;
    dispatch(runtime.listeners, {
      type: 'error',
      target: windowTarget,
      message: 'Boom',
      filename: 'app.js',
      lineno: 4,
      colno: 2,
      error: { message: 'Boom', stack: 'Error: Boom' },
    });
    const errors = runtime.messages.filter((message) => message.type === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toBe('Boom');
  });

  it('serializes console.error objects instead of [object Object]', () => {
    const runtime = runRuntime({
      pathname: '/api/preview/preview-token/index.html',
      localStorage: throwingStorage(),
    });
    runtime.messages.length = 0;
    runtime.context.console.error({ reason: 'broken', code: 12 });
    const logged = runtime.messages.find((message) => message.type === 'console');
    expect(logged.text).toContain('"reason":"broken"');
    expect(logged.text).not.toContain('[object Object]');
  });
});

describe('preview HTTP routing and opaque CORS', () => {
  let temp = '';
  let oldDir = '';
  let server: Server | undefined;
  let base = '';
  let token = '';

  beforeEach(async () => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-preview-http-'));
    config.dataDir = temp;
    saveProject('user-a', sampleProject('prj_preview'));
    token = signPreviewToken('user-a', 'prj_preview');
    const app = express();
    applyApiCors(app);
    app.use(express.json({ limit: '1mb' }));
    registerPreviewRoutes(app);
    registerProjectBackendRoutes(app);
    server = await new Promise((resolve) => {
      const started = app.listen(0, '127.0.0.1', () => resolve(started));
    });
    const address = server.address() as AddressInfo;
    base = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    config.dataDir = oldDir;
    fs.rmSync(temp, { recursive: true, force: true });
  });

  it('redirects /api/preview/:token to a trailing slash and keeps query strings', async () => {
    const encoded = encodeURIComponent(token);
    const redirected = await fetch(`${base}/api/preview/${encoded}?v=42`, { redirect: 'manual' });
    expect(redirected.status).toBe(302);
    expect(redirected.headers.get('location')).toBe(`/api/preview/${encoded}/?v=42`);

    const html = await fetch(`${base}/api/preview/${encoded}/`);
    expect(html.status).toBe(200);
    expect(await html.text()).toContain('styles.css');

    const css = await fetch(`${base}/api/preview/${encoded}/styles.css`);
    expect(css.status).toBe(200);
    expect(await css.text()).toContain('background: #fff');

    const nested = await fetch(`${base}/api/preview/${encoded}/index.html`);
    expect(nested.status).toBe(200);
  });

  it('preserves Access-Control-Allow-Origin: null for LurkApp methods after cors()', async () => {
    const encoded = encodeURIComponent(token);
    for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'] as const) {
      const headers: Record<string, string> = { Origin: 'null' };
      if (method === 'OPTIONS') {
        headers['Access-Control-Request-Method'] = 'POST';
        headers['Access-Control-Request-Headers'] = 'authorization,content-type';
      }
      if (method === 'POST' || method === 'PATCH' || method === 'PUT') headers['Content-Type'] = 'application/json';
      const pathName =
        method === 'PUT'
          ? `/api/app/${encoded}/kv/motd`
          : method === 'PATCH' || method === 'DELETE'
            ? `/api/app/${encoded}/db/tasks/missing`
            : `/api/app/${encoded}/db/tasks`;
      const res = await fetch(`${base}${pathName}`, {
        method,
        headers,
        body: method === 'POST' || method === 'PATCH' || method === 'PUT' ? JSON.stringify({ title: 'Task', value: 'hello' }) : undefined,
      });
      expect(res.headers.get('access-control-allow-origin'), method).toBe('null');
      expect(res.headers.get('access-control-allow-headers'), method).toMatch(/Authorization/i);
      expect(res.headers.get('access-control-allow-methods'), method).toMatch(/GET/);
      if (method === 'OPTIONS') expect(res.status).toBe(204);
    }
  });
});

describe('builder validation for WebGL games and relative assets', () => {
  const gameSpec: ProjectSpec = { ...SAMPLE_SPEC, archetype: 'game', name: 'Orbit', prompt: '3d game' };

  it('accepts WebGL and Three.js games that create the canvas in JavaScript', () => {
    const webgl = validateProjectFiles(
      gameFiles({ 'game.js': 'const canvas = document.createElement("canvas"); canvas.getContext("webgl");' }),
      gameSpec
    );
    expect(webgl.errors.join(' ')).not.toMatch(/canvas playfield/);

    const webgl2 = validateProjectFiles(
      gameFiles({ 'game.js': 'const canvas = document.createElement("canvas"); canvas.getContext("webgl2");' }),
      gameSpec
    );
    expect(webgl2.errors.join(' ')).not.toMatch(/canvas playfield/);

    const three = validateProjectFiles(
      gameFiles({ 'app.js': 'const renderer = new THREE.WebGLRenderer(); document.body.appendChild(renderer.domElement);' }),
      gameSpec
    );
    expect(three.errors.join(' ')).not.toMatch(/canvas playfield/);
  });

  it('still requires a canvas signal for ordinary games', () => {
    const result = validateProjectFiles(gameFiles({ 'game.js': 'console.log("no canvas");' }), gameSpec);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/canvas playfield/);
  });

  it('accepts optional ./ prefixes and does not duplicate those tags', () => {
    const files = gameFiles({
      'index.html':
        '<!DOCTYPE html><html lang="en"><head><title>Orbit</title><link rel="stylesheet" href="./styles.css"></head><body><main><h1>Orbit</h1><p>Pilot the ship through the field.</p><canvas id="view"></canvas></main><script src="./game.js"></script><script src="./app.js" defer></script></body></html>',
    });
    const validation = validateProjectFiles(files, gameSpec);
    expect(validation.errors).toEqual([]);

    const ensured = ensureHtmlAssets(files[0].content, ['index.html', 'styles.css', 'game.js', 'app.js'], gameSpec);
    expect(ensured.match(/styles\.css/g)?.length).toBe(1);
    expect(ensured.match(/game\.js/g)?.length).toBe(1);
    expect(ensured.match(/app\.js/g)?.length).toBe(1);
  });

  it('escapes every regex metacharacter in local script paths', () => {
    const html =
      '<!DOCTYPE html><html><head><link rel="stylesheet" href="styles.css"></head><body><h1>App</h1><p>Visible content here.</p><script src="modXextra.js"></script><script src="app.js"></script></body></html>';
    const ensured = ensureHtmlAssets(html, ['mod.extra.js', 'app.js']);
    expect(ensured).toContain('src="mod.extra.js"');

    const files: ProjectFile[] = [
      { path: 'index.html', language: 'html', content: html.replace('modXextra.js', 'mod.extra.js'), updatedAt: 1 },
      { path: 'styles.css', language: 'css', content: 'body { margin: 0; font-family: sans-serif; } .ok { color: #111; }', updatedAt: 1 },
      { path: 'app.js', language: 'javascript', content: 'console.log(1);', updatedAt: 1 },
      { path: 'mod.extra.js', language: 'javascript', content: 'console.log(2);', updatedAt: 1 },
    ];
    expect(validateProjectFiles(files).ok).toBe(true);
  });
});
