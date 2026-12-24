import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { config } from '../server/config';
import { saveProject, signPreviewToken, type LurkProject } from '../server/projects';
import {
  createRecord,
  deleteProjectBackend,
  getRecord,
  listRecords,
  loginAppUser,
  registerAppUser,
  registerProjectBackendRoutes,
  sanitizeCollection,
  sanitizeKey,
  setKv,
  getKv,
  updateRecord,
  deleteRecord,
  getAppMe,
  logoutAppUser,
  ProjectBackendError,
} from '../server/projectBackend';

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

function sampleProject(id: string): LurkProject {
  const now = Date.now();
  return {
    id,
    name: 'Todo App',
    prompt: 'todo app',
    summary: 'notes',
    archetype: 'todo',
    spec: SAMPLE_SPEC,
    files: [{ path: 'index.html', language: 'html', content: '<!DOCTYPE html><html><body>Hi</body></html>', updatedAt: now }],
    messages: [],
    createdAt: now,
    updatedAt: now,
    builtWith: 'GNX Smith',
  };
}

describe('project backend sanitization', () => {
  it('accepts safe collection and key names and rejects path tricks', () => {
    expect(sanitizeCollection('items')).toBe('items');
    expect(sanitizeKey('theme.mode')).toBe('theme.mode');
    expect(() => sanitizeCollection('../etc')).toThrow(ProjectBackendError);
    expect(() => sanitizeCollection('__users')).toThrow(ProjectBackendError);
    expect(() => sanitizeKey('../secret')).toThrow(ProjectBackendError);
    expect(() => sanitizeKey('')).toThrow(ProjectBackendError);
  });
});

describe('project backend storage', () => {
  let temp = '';
  let oldDir = '';

  beforeEach(() => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-backend-'));
    config.dataDir = temp;
    saveProject('user-a', sampleProject('prj_one'));
    saveProject('user-b', sampleProject('prj_two'));
  });

  afterEach(() => {
    config.dataDir = oldDir;
    fs.rmSync(temp, { recursive: true, force: true });
  });

  it('creates, reads, updates, lists, and deletes collection records', async () => {
    const created = await createRecord('user-a', 'prj_one', 'tasks', { title: 'Ship sprint 2', done: false });
    expect(created.id).toMatch(/^[a-f0-9]+$/);
    expect(created.createdAt).toBeGreaterThan(0);
    expect(created.updatedAt).toBeGreaterThan(0);
    expect(getRecord('user-a', 'prj_one', 'tasks', created.id).title).toBe('Ship sprint 2');
    const updated = await updateRecord('user-a', 'prj_one', 'tasks', created.id, { done: true });
    expect(updated.done).toBe(true);
    expect(updated.id).toBe(created.id);
    const listed = listRecords('user-a', 'prj_one', 'tasks', { done: 'true', limit: 10 });
    expect(listed.records).toHaveLength(1);
    await deleteRecord('user-a', 'prj_one', 'tasks', created.id);
    expect(() => getRecord('user-a', 'prj_one', 'tasks', created.id)).toThrow(/not found/i);
  });

  it('stores and deletes key-value pairs', async () => {
    await setKv('user-a', 'prj_one', 'theme', { value: 'dark' });
    expect(getKv('user-a', 'prj_one', 'theme').value).toBe('dark');
  });

  it('registers, logs in, reads me, and logs out a scoped app user', async () => {
    const registered = await registerAppUser('user-a', 'prj_one', {
      email: 'ada@example.com',
      username: 'ada',
      password: 'correct-horse',
    });
    expect(registered.user.email).toBe('ada@example.com');
    expect(registered.token).toContain('.');
    expect(getAppMe('user-a', 'prj_one', registered.token).user.username).toBe('ada');
    const loggedIn = await loginAppUser('user-a', 'prj_one', { login: 'ada', password: 'correct-horse' });
    expect(loggedIn.user.id).toBe(registered.user.id);
    await logoutAppUser('user-a', 'prj_one', loggedIn.token);
    expect(() => getAppMe('user-a', 'prj_one', loggedIn.token)).toThrow(/Sign in/i);
  });

  it('keeps backend data isolated across projects and users', async () => {
    await createRecord('user-a', 'prj_one', 'tasks', { title: 'Private' });
    expect(listRecords('user-b', 'prj_two', 'tasks').records).toEqual([]);
    expect(listRecords('user-a', 'prj_two', 'tasks').records).toEqual([]);
  });

  it('rejects oversized records and invalid passwords', async () => {
    await expect(createRecord('user-a', 'prj_one', 'tasks', { blob: 'x'.repeat(40_000) })).rejects.toMatchObject({ status: 413 });
    await expect(registerAppUser('user-a', 'prj_one', { email: 'a@b.co', password: 'short' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('project backend HTTP routes', () => {
  let temp = '';
  let oldDir = '';
  let server: ReturnType<typeof express.application.listen> | null = null;
  let base = '';
  let tokenA = '';
  let tokenB = '';

  beforeEach(async () => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-backend-http-'));
    config.dataDir = temp;
    saveProject('user-a', sampleProject('prj_one'));
    saveProject('user-b', sampleProject('prj_two'));
    tokenA = signPreviewToken('user-a', 'prj_one');
    tokenB = signPreviewToken('user-b', 'prj_two');
    const app = express();
    app.use(express.json({ limit: '1mb' }));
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

  async function json(pathname: string, init?: RequestInit) {
    const res = await fetch(`${base}${pathname}`, init);
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }

  it('rejects invalid preview tokens', async () => {
    const denied = await json('/api/app/not-a-token/db/tasks');
    expect(denied.status).toBe(401);
    const missing = await json(`/api/app/${encodeURIComponent(signPreviewToken('user-a', 'missing_prj'))}/db/tasks`);
    expect(missing.status).toBe(404);
  });

  it('runs collection CRUD, KV, and auth over HTTP with project isolation', async () => {
    const created = await json(`/api/app/${encodeURIComponent(tokenA)}/db/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Write tests' }),
    });
    expect(created.status).toBe(201);
    const id = created.body.record.id;
    const listed = await json(`/api/app/${encodeURIComponent(tokenA)}/db/tasks?limit=5`);
    expect(listed.body.records).toHaveLength(1);
    const other = await json(`/api/app/${encodeURIComponent(tokenB)}/db/tasks`);
    expect(other.body.records).toEqual([]);
    const patched = await json(`/api/app/${encodeURIComponent(tokenA)}/db/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Write more tests' }),
    });
    expect(patched.body.record.title).toBe('Write more tests');
    const kv = await json(`/api/app/${encodeURIComponent(tokenA)}/kv/motd`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: 'hello' }),
    });
    expect(kv.body.value).toBe('hello');
    const registered = await json(`/api/app/${encodeURIComponent(tokenA)}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lin@example.com', password: 'password1' }),
    });
    expect(registered.status).toBe(201);
    const me = await json(`/api/app/${encodeURIComponent(tokenA)}/auth/me`, {
      headers: { Authorization: `Bearer ${registered.body.token}` },
    });
    expect(me.body.user.email).toBe('lin@example.com');
    const crossed = await json(`/api/app/${encodeURIComponent(tokenB)}/auth/me`, {
      headers: { Authorization: `Bearer ${registered.body.token}` },
    });
    expect(crossed.status).toBe(401);
    const loggedOut = await json(`/api/app/${encodeURIComponent(tokenA)}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${registered.body.token}` },
    });
    expect(loggedOut.body.ok).toBe(true);
    const after = await json(`/api/app/${encodeURIComponent(tokenA)}/auth/me`, {
      headers: { Authorization: `Bearer ${registered.body.token}` },
    });
    expect(after.status).toBe(401);
    const removed = await json(`/api/app/${encodeURIComponent(tokenA)}/db/tasks/${id}`, { method: 'DELETE' });
    expect(removed.body.ok).toBe(true);
    const badCollection = await json(`/api/app/${encodeURIComponent(tokenA)}/db/..%2Fetc`);
    expect(badCollection.status).toBe(400);
    deleteProjectBackend('user-a', 'prj_one');
  });
});
