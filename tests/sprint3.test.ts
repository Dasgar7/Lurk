import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { config } from '../server/config';
import {
  captureProjectVersion,
  deleteProject,
  listProjectVersions,
  loadProject,
  MAX_PROJECT_VERSIONS,
  restoreProjectVersion,
  saveProject,
  snapshotLabelForIterate,
  versionsFilePath,
  type LurkProject,
} from '../server/projects';
import {
  createRecord,
  inspectProjectBackend,
  registerAppUser,
  resetProjectBackend,
  setKv,
} from '../server/projectBackend';
import { registerOwnerWorkspaceRoutes } from '../server/ownerWorkspace';
import { signGenexSession } from '../server/genexAuth';
import {
  collectLocalHtmlRefs,
  isIgnoredHtmlRef,
  localHtmlRefPath,
  validateProjectFiles,
} from '../server/smithBuilder';
import {
  EXPORT_NETLIFY_TOML,
  EXPORT_VERCEL_JSON,
  exportSingleFileHtml,
  filesForExport,
} from '../src/utils/download';
import type { ProjectFile } from '../src/types/lurk';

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

function sampleFiles(marker = 'Hi'): ProjectFile[] {
  const now = Date.now();
  return [
    {
      path: 'index.html',
      language: 'html',
      content: `<!DOCTYPE html><html lang="en"><head><title>Todo App</title><link rel="stylesheet" href="styles.css"></head><body><div id="app"><h1>Todo App</h1><p>${marker} and get things done.</p><input id="taskInput"><button id="addBtn">Add</button><ul id="list"></ul></div><script src="app.js" defer></script></body></html>`,
      updatedAt: now,
    },
    { path: 'styles.css', language: 'css', content: 'body { margin: 0; font-family: sans-serif; } .done { text-decoration: line-through; }', updatedAt: now },
    { path: 'app.js', language: 'javascript', content: "const input = document.getElementById('taskInput');\nconst list = document.getElementById('list');\ndocument.getElementById('addBtn').addEventListener('click', () => { const li = document.createElement('li'); li.textContent = input.value; list.appendChild(li); input.value = ''; });\n", updatedAt: now },
  ];
}

function sampleProject(id: string, marker = 'Hi'): LurkProject {
  const now = Date.now();
  return {
    id,
    name: 'Todo App',
    prompt: 'todo app',
    summary: 'notes',
    archetype: 'todo',
    spec: SAMPLE_SPEC,
    files: sampleFiles(marker),
    messages: [],
    createdAt: now,
    updatedAt: now,
    builtWith: 'GNX Smith',
  };
}

function genexCookie(uid: string): string {
  const { token } = signGenexSession({
    id: uid,
    email: `${uid}@example.com`,
    name: uid,
    picture: null,
    provider: 'google',
    providers: ['google'],
    createdAt: 1,
  });
  return `genex_session=${encodeURIComponent(token)}`;
}

describe('project version checkpoints', () => {
  let temp = '';
  let oldDir = '';

  beforeEach(() => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-versions-'));
    config.dataDir = temp;
    saveProject('user-a', sampleProject('prj_hist', 'First'));
  });

  afterEach(() => {
    config.dataDir = oldDir;
    fs.rmSync(temp, { recursive: true, force: true });
  });

  it('stores snapshots beside the project and lists metadata only', () => {
    const project = loadProject('user-a', 'prj_hist')!;
    const captured = captureProjectVersion('user-a', project, 'Before AI build');
    expect(captured?.label).toBe('Before AI build');
    expect(captured?.fileCount).toBe(3);
    const listed = listProjectVersions('user-a', 'prj_hist');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toEqual({
      id: captured!.id,
      label: 'Before AI build',
      createdAt: captured!.createdAt,
      fileCount: 3,
    });
    expect(JSON.stringify(listed[0])).not.toContain('index.html');
    expect(fs.existsSync(versionsFilePath('user-a', 'prj_hist'))).toBe(true);
    expect(versionsFilePath('user-a', 'prj_hist').startsWith(temp)).toBe(true);
  });

  it('caps history at the 15 most recent snapshots', () => {
    const project = loadProject('user-a', 'prj_hist')!;
    for (let i = 0; i < 18; i++) {
      captureProjectVersion('user-a', { ...project, files: sampleFiles(`v${i}`) }, `Checkpoint ${i}`);
    }
    const listed = listProjectVersions('user-a', 'prj_hist');
    expect(listed).toHaveLength(MAX_PROJECT_VERSIONS);
    expect(listed.map((version) => version.label)).toEqual(
      Array.from({ length: MAX_PROJECT_VERSIONS }, (_, index) => `Checkpoint ${17 - index}`)
    );
  });

  it('restores files and keeps the restore reversible', () => {
    const original = loadProject('user-a', 'prj_hist')!;
    const first = captureProjectVersion('user-a', original, 'Before AI iteration')!;
    const changed = { ...original, files: sampleFiles('Changed'), updatedAt: Date.now() };
    saveProject('user-a', changed);
    const restored = restoreProjectVersion('user-a', loadProject('user-a', 'prj_hist')!, first.id);
    expect(restored?.project.files.find((file) => file.path === 'index.html')?.content).toContain('First');
    expect(restored?.versions.some((version) => version.label === 'Before restore')).toBe(true);
    const undo = restored!.versions.find((version) => version.label === 'Before restore')!;
    const undone = restoreProjectVersion('user-a', loadProject('user-a', 'prj_hist')!, undo.id);
    expect(undone?.project.files.find((file) => file.path === 'index.html')?.content).toContain('Changed');
  });

  it('labels auto-heal repairs separately from ordinary iterations', () => {
    expect(snapshotLabelForIterate('Make the heading blue')).toBe('Before AI iteration');
    expect(snapshotLabelForIterate('The live preview threw these runtime errors after the latest build. Repair them in one targeted pass and keep the project working.')).toBe('Before auto-heal repair');
  });

  it('deletes version files with the project', () => {
    captureProjectVersion('user-a', loadProject('user-a', 'prj_hist')!, 'Before AI build');
    expect(deleteProject('user-a', 'prj_hist')).toBe(true);
    expect(fs.existsSync(versionsFilePath('user-a', 'prj_hist'))).toBe(false);
  });
});

describe('owner workspace HTTP routes', () => {
  let temp = '';
  let oldDir = '';
  let server: ReturnType<typeof express.application.listen> | null = null;
  let base = '';

  beforeEach(async () => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-owner-'));
    config.dataDir = temp;
    saveProject('user-a', sampleProject('prj_one', 'Owner'));
    saveProject('user-b', sampleProject('prj_two', 'Other'));
    const project = loadProject('user-a', 'prj_one')!;
    captureProjectVersion('user-a', project, 'Before AI build');
    await createRecord('user-a', 'prj_one', 'tasks', { title: 'Inspect me' });
    await setKv('user-a', 'prj_one', 'theme', { value: 'dark' });
    await registerAppUser('user-a', 'prj_one', { email: 'ada@example.com', username: 'ada', password: 'correct-horse' });
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    registerOwnerWorkspaceRoutes(app);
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

  async function json(pathname: string, init: RequestInit = {}, uid?: string) {
    const headers = new Headers(init.headers);
    if (uid) headers.set('Cookie', genexCookie(uid));
    const res = await fetch(`${base}${pathname}`, { ...init, headers });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }

  it('rejects guests and hides another user project', async () => {
    expect((await json('/api/projects/prj_one/versions')).status).toBe(401);
    expect((await json('/api/projects/prj_one/backend')).status).toBe(401);
    expect((await json('/api/projects/prj_one/versions', {}, 'user-b')).status).toBe(404);
    expect((await json('/api/projects/prj_one/backend', {}, 'user-b')).status).toBe(404);
  });

  it('lists versions and restores a checkpoint for the owner', async () => {
    const listed = await json('/api/projects/prj_one/versions', {}, 'user-a');
    expect(listed.status).toBe(200);
    expect(listed.body.versions).toHaveLength(1);
    expect(listed.body.versions[0].label).toBe('Before AI build');
    const changed = sampleProject('prj_one', 'Edited');
    saveProject('user-a', changed);
    const restored = await json(`/api/projects/prj_one/versions/${listed.body.versions[0].id}/restore`, { method: 'POST' }, 'user-a');
    expect(restored.status).toBe(200);
    expect(restored.body.project.files.find((file: ProjectFile) => file.path === 'index.html').content).toContain('Owner');
    expect(restored.body.project.previewPath).toMatch(/\/api\/preview\//);
    expect(restored.body.versions.some((version: { label: string }) => version.label === 'Before restore')).toBe(true);
    const missing = await json('/api/projects/prj_one/versions/ver_missing/restore', { method: 'POST' }, 'user-a');
    expect(missing.status).toBe(404);
  });

  it('inspects live data without password hashes and supports delete plus reset', async () => {
    const inspected = await json('/api/projects/prj_one/backend', {}, 'user-a');
    expect(inspected.status).toBe(200);
    expect(inspected.body.collections[0].name).toBe('tasks');
    expect(inspected.body.collections[0].count).toBe(1);
    expect(inspected.body.kv[0]).toEqual({ key: 'theme', value: 'dark' });
    expect(inspected.body.users[0].email).toBe('ada@example.com');
    expect(JSON.stringify(inspected.body)).not.toMatch(/passwordHash|salt/);
    const recordId = inspected.body.collections[0].records[0].id;
    const deleted = await json(`/api/projects/prj_one/backend/collections/tasks/${recordId}`, { method: 'DELETE' }, 'user-a');
    expect(deleted.status).toBe(200);
    expect(deleted.body.backend.collections[0].count).toBe(0);
    const kvDeleted = await json('/api/projects/prj_one/backend/kv/theme', { method: 'DELETE' }, 'user-a');
    expect(kvDeleted.body.backend.kv).toEqual([]);
    const reset = await json('/api/projects/prj_one/backend/reset', { method: 'POST' }, 'user-a');
    expect(reset.body.ok).toBe(true);
    expect(reset.body.backend.users).toEqual([]);
    expect(reset.body.backend.collections).toEqual([]);
  });
});

describe('backend inspection helpers', () => {
  let temp = '';
  let oldDir = '';

  beforeEach(() => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-inspect-'));
    config.dataDir = temp;
    saveProject('user-a', sampleProject('prj_one'));
  });

  afterEach(() => {
    config.dataDir = oldDir;
    fs.rmSync(temp, { recursive: true, force: true });
  });

  it('returns public user fields only and can reset the store', async () => {
    await registerAppUser('user-a', 'prj_one', { email: 'lin@example.com', password: 'password1' });
    const inspected = inspectProjectBackend('user-a', 'prj_one');
    expect(inspected.users[0]).toEqual({
      id: inspected.users[0].id,
      email: 'lin@example.com',
      username: null,
      createdAt: inspected.users[0].createdAt,
    });
    expect(inspected.users[0]).not.toHaveProperty('passwordHash');
    await resetProjectBackend('user-a', 'prj_one');
    expect(inspectProjectBackend('user-a', 'prj_one')).toEqual({ collections: [], kv: [], users: [] });
  });
});

describe('builder local reference validation', () => {
  it('ignores remote, data, hash, and API paths', () => {
    expect(isIgnoredHtmlRef('https://cdn.example.com/app.js')).toBe(true);
    expect(isIgnoredHtmlRef('http://example.com/app.js')).toBe(true);
    expect(isIgnoredHtmlRef('//cdn.example.com/app.js')).toBe(true);
    expect(isIgnoredHtmlRef('data:text/javascript,console.log(1)')).toBe(true);
    expect(isIgnoredHtmlRef('#main')).toBe(true);
    expect(isIgnoredHtmlRef('/api/preview/token/app.js')).toBe(true);
    expect(localHtmlRefPath('./styles.css?v=2')).toBe('styles.css');
    expect(collectLocalHtmlRefs('<script src="https://cdn.example.com/x.js"></script><script src="missing.js"></script><link href="styles.css">')).toEqual(['missing.js', 'styles.css']);
  });

  it('flags missing local script and stylesheet references', () => {
    const files = sampleFiles().map((file) =>
      file.path === 'index.html'
        ? { ...file, content: file.content.replace('</body>', '<script src="ghost.js"></script><link rel="stylesheet" href="theme.css"></body>') }
        : file
    );
    const result = validateProjectFiles(files);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/ghost\.js/);
    expect(result.errors.join(' ')).toMatch(/theme\.css/);
  });

  it('accepts existing local files and ignored remote assets', () => {
    const files = sampleFiles().map((file) =>
      file.path === 'index.html'
        ? { ...file, content: file.content.replace('</head>', '<link rel="stylesheet" href="https://fonts.googleapis.com/css?family=Inter"><link rel="icon" href="data:,"></head>') }
        : file
    );
    expect(validateProjectFiles(files).ok).toBe(true);
  });
});

describe('production export helpers', () => {
  it('adds vercel.json and netlify.toml when they are missing', () => {
    const exported = filesForExport({ name: 'Coffee Corner', summary: 'A cafe site', files: sampleFiles() });
    expect(exported.some((file) => file.path === 'vercel.json' && file.content === EXPORT_VERCEL_JSON)).toBe(true);
    expect(exported.some((file) => file.path === 'netlify.toml' && file.content === EXPORT_NETLIFY_TOML)).toBe(true);
    expect(exported.some((file) => file.path === 'README.md')).toBe(true);
  });

  it('keeps existing deploy files instead of replacing them', () => {
    const files = [
      ...sampleFiles(),
      { path: 'vercel.json', language: 'json' as const, content: '{"keep":true}', updatedAt: Date.now() },
      { path: 'netlify.toml', language: 'plaintext' as const, content: 'publish = "dist"', updatedAt: Date.now() },
    ];
    const exported = filesForExport({ name: 'Keep', summary: '', files });
    expect(exported.find((file) => file.path === 'vercel.json')?.content).toBe('{"keep":true}');
    expect(exported.find((file) => file.path === 'netlify.toml')?.content).toBe('publish = "dist"');
  });

  it('inlines local CSS and JS into a single HTML file', () => {
    const html = exportSingleFileHtml({ name: 'Todo App', files: sampleFiles() });
    expect(html).toContain('<style data-lurk-inline="styles.css">');
    expect(html).toContain('font-family: sans-serif');
    expect(html).toContain('<script data-lurk-inline="app.js">');
    expect(html).toContain("getElementById('taskInput')");
    expect(html).not.toContain('href="styles.css"');
    expect(html).not.toContain('src="app.js"');
  });
});
