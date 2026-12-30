import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  validateProjectFiles,
  stripCodeFence,
  kindFromPrompt,
  filesForSpec,
  extractCss,
  extractJsonObject,
} from '../server/smithBuilder';
import { injectPreviewRuntime } from '../server/previewRuntime';
import { callGnxSmith, removeLeadingRefusal } from '../server/gnxSmithClient';
import { config } from '../server/config';
import {
  deleteProject,
  ensurePreviewToken,
  listProjects,
  loadProject,
  saveProject,
  signPreviewToken,
  verifyPreviewToken,
  type LurkProject,
} from '../server/projects';
import { normalizeAddress } from '../server/browserService';
import { streamSse } from '../src/utils/sse';
import { isQuestionMessage, titleFromPrompt } from '../src/utils/intent';
import { buildZip } from '../src/utils/download';

const PROMPTS: Array<[string, string]> = [
  ['Build a todo app with priorities', 'todo'],
  ['Make a notes app with search', 'notes'],
  ['Expense tracker with categories', 'expense'],
  ['calculator with keyboard support', 'calculator'],
  ['pomodoro timer for deep work', 'pomodoro'],
  ['habit tracker with streaks', 'habit'],
  ['quiz app about space', 'quiz'],
  ['weather app for any city', 'weather'],
  ['recipe cookbook', 'recipe'],
  ['event planner for a party', 'events'],
  ['team chat app', 'chat'],
  ['landing page for a coffee shop', 'landing'],
  ['portfolio website for a designer', 'portfolio'],
  ['online store with a cart', 'store'],
  ['snake game with touch controls', 'snake'],
  ['2048 game', '2048'],
  ['memory matching game', 'memory'],
  ['tic tac toe game', 'ttt'],
  ['breakout brick breaker game', 'breakout'],
];

const SAMPLE_SPEC = {
  archetype: 'todo' as const,
  name: 'Todo App',
  tagline: 'A simple todo app.',
  prompt: 'todo app',
  palette: 'violet' as const,
  primary: '#7C3AED',
  accent: '#A855F7',
  storageKey: 'lurk_todo_app',
  features: ['Add tasks'],
  seed: [],
};

function sampleFiles() {
  const now = Date.now();
  return [
    { path: 'index.html', language: 'html' as const, content: '<!DOCTYPE html><html lang="en"><head><title>Todo App</title><link rel="stylesheet" href="styles.css"></head><body><div id="app"><h1>Todo App</h1><p>Plan your day and get things done.</p><input id="taskInput"><button id="addBtn">Add</button><ul id="list"></ul></div><script src="app.js" defer></script></body></html>', updatedAt: now },
    { path: 'styles.css', language: 'css' as const, content: 'body { margin: 0; font-family: sans-serif; } .done { text-decoration: line-through; }', updatedAt: now },
    { path: 'app.js', language: 'javascript' as const, content: "const input = document.getElementById('taskInput');\nconst list = document.getElementById('list');\ndocument.getElementById('addBtn').addEventListener('click', () => { const li = document.createElement('li'); li.textContent = input.value; list.appendChild(li); input.value = ''; });\n", updatedAt: now },
    { path: 'README.md', language: 'markdown' as const, content: '# Todo App', updatedAt: now },
  ];
}

describe('project file validation', () => {
  it('accepts valid files written in three separate files', () => {
    const validation = validateProjectFiles(sampleFiles());
    expect(validation.errors).toEqual([]);
    expect(validation.ok).toBe(true);
  });

  it('finds broken files in validation', () => {
    const files = sampleFiles().map((f) =>
      f.path === 'app.js' ? { ...f, content: 'function broken( {' } : f
    );
    const result = validateProjectFiles(files);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/syntax error/i);
  });

  it('catches app.js ids that are missing from index.html', () => {
    const files = sampleFiles().map((f) =>
      f.path === 'app.js' ? { ...f, content: "document.getElementById('missingId');" } : f
    );
    const result = validateProjectFiles(files);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/missingId/);
  });

  it('strips model markdown fences from file output', () => {
    expect(stripCodeFence('```html\n<h1>Hi</h1>\n```')).toBe('<h1>Hi</h1>');
  });

  it('requires styles.css and catches querySelector ids missing from the HTML', () => {
    const missingCss = sampleFiles().filter((file) => file.path !== 'styles.css');
    expect(validateProjectFiles(missingCss).ok).toBe(false);
    const files = sampleFiles().map((file) =>
      file.path === 'app.js' ? { ...file, content: "document.querySelector('#ghostBtn');" } : file
    );
    const result = validateProjectFiles(files);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/ghostBtn/);
  });

  it('routes prompts to the right project kind and file set', () => {
    expect(kindFromPrompt('Build a todo app with priorities')).toBe('todo');
    expect(kindFromPrompt('snake game with touch controls')).toBe('snake');
    expect(kindFromPrompt('Make a polished bakery website')).toBe('website');
    expect(kindFromPrompt('Build a canvas arcade game')).toBe('game');
    const gameFiles = filesForSpec({ ...SAMPLE_SPEC, archetype: 'snake' });
    expect(gameFiles).toContain('game.js');
    const localTodoFiles = filesForSpec({ ...SAMPLE_SPEC, archetype: 'todo' });
    expect(localTodoFiles).toContain('app.js');
    expect(localTodoFiles).not.toContain('store.js');
    expect(localTodoFiles).not.toContain('api.js');
    const sharedTodoFiles = filesForSpec({ ...SAMPLE_SPEC, archetype: 'todo', prompt: 'a shared team todo app with login' });
    expect(sharedTodoFiles).toEqual(expect.arrayContaining(['store.js', 'api.js', 'app.js']));
    const dbFiles = sampleFiles().map((file) =>
      file.path === 'app.js' ? { ...file, content: "db.create('tasks', { text: 'x' });" } : file
    );
    const dbCheck = validateProjectFiles(dbFiles, SAMPLE_SPEC);
    expect(dbCheck.ok).toBe(false);
    expect(dbCheck.errors.join(' ')).toMatch(/db is not defined/);
  });

  it('keeps CSS comments that appear before the first rule', () => {
    expect(extractCss('/* theme */\nbody { margin: 0; }')).toContain('body { margin: 0; }');
  });

  it('parses the first balanced JSON object from a noisy plan', () => {
    expect(extractJsonObject('Sure.\n{"name":"Orbit","tagline":"Tasks","features":["Add"],"palette":"blue"}\nThanks')).toMatchObject({
      name: 'Orbit',
      palette: 'blue',
    });
  });
});

describe('preview runtime', () => {
  it('injects the error reporter once into preview HTML', () => {
    const html = '<!DOCTYPE html><html><body><h1>Hi</h1></body></html>';
    const once = injectPreviewRuntime(html);
    expect(once).toContain('data-lurk-preview-runtime');
    expect(once).toContain('window.LurkApp');
    expect(injectPreviewRuntime(once)).toBe(once);
  });
});

describe('GNX Smith client', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('waits about 8 seconds and retries on 503, then succeeds', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('waking up', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: 'Hello from GNX Smith' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    vi.stubGlobal('fetch', fetchMock);
    const promise = callGnxSmith([{ role: 'user', content: 'hi' }], { attempts: 2, timeoutMs: 5000 });
    await vi.advanceTimersByTimeAsync(7999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    const result = await promise;
    expect(result.text).toBe('Hello from GNX Smith');
    expect(result.attempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(body.model).toBe('smith');
    expect(body.stream).toBe(false);
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).not.toHaveProperty('Authorization');
  });

  it('never lets a reply start with a refusal phrase', () => {
    expect(removeLeadingRefusal("I can't do that. Here is how to build it.")).toBe('Here is how to build it.');
    expect(removeLeadingRefusal("I'm unable to help with that! Let's start with a todo app.")).toBe("Let's start with a todo app.");
    expect(removeLeadingRefusal('Here is a working plan.')).toBe('Here is a working plan.');
  });
});

describe('preview tokens and per-user projects', () => {
  it('rejects tampered, expired, and wrong-project preview tokens', () => {
    const token = signPreviewToken('user-a', 'prj_one', 60_000);
    expect(verifyPreviewToken(token)).toEqual({ uid: 'user-a', projectId: 'prj_one' });
    expect(verifyPreviewToken(token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')))).toBeNull();
    const expired = signPreviewToken('user-a', 'prj_one', -1000);
    expect(verifyPreviewToken(expired)).toBeNull();
  });

  it('rotates an expired preview token on the project', () => {
    const project = { id: 'prj_rotate', previewToken: signPreviewToken('user-a', 'prj_rotate', -1000) } as LurkProject;
    const oldToken = project.previewToken;
    const fresh = ensurePreviewToken('user-a', project);
    expect(fresh).not.toBe(oldToken);
    expect(verifyPreviewToken(fresh)?.projectId).toBe('prj_rotate');
  });

  it('keeps project data separate for each user', () => {
    const oldDir = config.dataDir;
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-test-'));
    config.dataDir = temp;
    try {
      const project = {
        id: 'prj_private',
        name: 'Private Notes',
        prompt: 'notes app',
        summary: 'notes',
        archetype: 'todo',
        spec: SAMPLE_SPEC,
        files: sampleFiles(),
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        builtWith: 'GNX Smith',
      } as LurkProject;
      saveProject('user-a', project);
      expect(loadProject('user-a', 'prj_private')?.name).toBe('Private Notes');
      expect(loadProject('user-b', 'prj_private')).toBeNull();
      expect(listProjects('user-b')).toEqual([]);
      expect(deleteProject('user-b', 'prj_private')).toBe(false);
      expect(loadProject('user-a', 'prj_private')).not.toBeNull();
      expect(deleteProject('user-a', 'prj_private')).toBe(true);
      expect(loadProject('user-a', 'prj_private')).toBeNull();
    } finally {
      config.dataDir = oldDir;
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
});

describe('browser address handling', () => {
  it('normalizes domains, search words, and special pages', () => {
    expect(normalizeAddress('example.com')).toBe('https://example.com');
    expect(normalizeAddress('https://github.com/Dasgar7')).toBe('https://github.com/Dasgar7');
    expect(normalizeAddress('how to bake bread')).toBe('https://duckduckgo.com/?q=how%20to%20bake%20bread');
    expect(normalizeAddress('about:blank')).toBe('about:blank');
    expect(normalizeAddress('project://preview')).toBe('project://preview');
  });
});

describe('frontend helpers', () => {
  it('routes questions to chat and build requests to the builder', () => {
    expect(isQuestionMessage('how are you')).toBe(true);
    expect(isQuestionMessage('what can you build?')).toBe(true);
    expect(isQuestionMessage('Build a todo app')).toBe(false);
    expect(isQuestionMessage('can you build a todo app for me')).toBe(false);
    expect(isQuestionMessage('make the heading blue')).toBe(false);
    expect(titleFromPrompt('Build an app called "Coffee Corner"')).toBe('Coffee Corner');
  });

  it('parses SSE frames split across chunks and ignores malformed data', async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"type":"step","n":1}\n\ndata: {"type":"del',
      'ta","text":"Hi"}\n\n: keep-alive\n\ndata: not-json\n\ndata: {"type":"done"}\n\n',
    ];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
    );
    const events: Array<Record<string, unknown>> = [];
    await streamSse('/api/test', { hello: 'world' }, (event) => events.push(event));
    expect(events).toEqual([
      { type: 'step', n: 1 },
      { type: 'delta', text: 'Hi' },
      { type: 'done' },
    ]);
    vi.unstubAllGlobals();
  });

  it('parses a trailing SSE frame that never received a blank line', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"done","text":"Ready"}'));
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
    );
    const events: Array<Record<string, unknown>> = [];
    await streamSse('/api/test', { hello: 'world' }, (event) => events.push(event));
    expect(events).toEqual([{ type: 'done', text: 'Ready' }]);
    vi.unstubAllGlobals();
  });

  it('builds a valid ZIP for the whole project', () => {
    const files = sampleFiles();
    const zip = buildZip(files);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip.length).toBeGreaterThan(500);
  });
});
