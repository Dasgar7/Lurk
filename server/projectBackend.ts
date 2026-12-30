import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import { loadProject, userDataDir, verifyPreviewToken } from './projects';
import { isEphemeralProject, loadEphemeralProject } from './ephemeralProjects';
import { config } from './config';

export const MAX_RECORD_BYTES = 32 * 1024;
export const MAX_KV_BYTES = 16 * 1024;
export const MAX_COLLECTIONS = 40;
export const MAX_RECORDS_PER_COLLECTION = 2000;
export const MAX_KV_KEYS = 500;
export const MAX_APP_USERS = 2000;
export const MAX_LIST_LIMIT = 500;
export const DEFAULT_LIST_LIMIT = 100;
export const APP_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const COLLECTION_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/;
const ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;
const RESERVED_COLLECTIONS = new Set(['__users', '__sessions', '__proto__', 'prototype', 'constructor']);
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export interface AppRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  [key: string]: unknown;
}

export interface AppUserPublic {
  id: string;
  email: string | null;
  username: string | null;
  createdAt: number;
}

interface StoredAppUser extends AppUserPublic {
  passwordHash: string;
  salt: string;
}

interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
}

export interface ProjectBackendStore {
  collections: Record<string, AppRecord[]>;
  kv: Record<string, unknown>;
  users: StoredAppUser[];
  sessions: StoredSession[];
}

export class ProjectBackendError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'ProjectBackendError';
  }
}

const writeLocks = new Map<string, Promise<void>>();
// Guest previews keep their app data in memory only, like the preview itself.
const ephemeralBackends = new Map<string, ProjectBackendStore>();

function safeProjectId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'project';
}

function backendKey(uid: string, projectId: string): string {
  return `${uid}:${safeProjectId(projectId)}`;
}

export function userBackendsDir(uid: string): string {
  const dir = path.join(userDataDir(uid), 'backends');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function backendFilePath(uid: string, projectId: string): string {
  return path.join(userBackendsDir(uid), `${safeProjectId(projectId)}.json`);
}

function nullMap<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

function ownValue<T>(map: Record<string, T> | undefined, key: string): T | undefined {
  if (!map || !Object.prototype.hasOwnProperty.call(map, key)) return undefined;
  return map[key];
}

function copyNullMap<T>(source: Record<string, T> | undefined): Record<string, T> {
  const next = nullMap<T>();
  if (!source || typeof source !== 'object') return next;
  for (const key of Object.keys(source)) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    next[key] = source[key];
  }
  return next;
}

function emptyStore(): ProjectBackendStore {
  return { collections: nullMap<AppRecord[]>(), kv: nullMap<unknown>(), users: [], sessions: [] };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function payloadBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

export function sanitizeCollection(name: unknown): string {
  const value = String(name || '').trim();
  if (!COLLECTION_RE.test(value) || RESERVED_COLLECTIONS.has(value)) {
    throw new ProjectBackendError(400, 'Collection name is invalid.');
  }
  return value;
}

export function sanitizeKey(name: unknown): string {
  const value = String(name || '').trim();
  if (!KEY_RE.test(value) || value === '__proto__' || value === 'prototype' || value === 'constructor') {
    throw new ProjectBackendError(400, 'Key is invalid.');
  }
  return value;
}

export function sanitizeRecordId(id: unknown): string {
  const value = String(id || '').trim();
  if (!ID_RE.test(value)) throw new ProjectBackendError(400, 'Record id is invalid.');
  return value;
}

function cloneRecord(record: AppRecord): AppRecord {
  return JSON.parse(JSON.stringify(record)) as AppRecord;
}

function publicUser(user: StoredAppUser): AppUserPublic {
  return { id: user.id, email: user.email, username: user.username, createdAt: user.createdAt };
}

export function loadBackendStore(uid: string, projectId: string): ProjectBackendStore {
  if (isEphemeralProject(uid, projectId)) return ephemeralBackends.get(backendKey(uid, projectId)) || emptyStore();
  const file = backendFilePath(uid, projectId);
  if (!fs.existsSync(file)) return emptyStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<ProjectBackendStore>;
    return {
      collections: isPlainObject(parsed.collections) ? copyNullMap(parsed.collections as Record<string, AppRecord[]>) : nullMap<AppRecord[]>(),
      kv: isPlainObject(parsed.kv) ? copyNullMap(parsed.kv as Record<string, unknown>) : nullMap<unknown>(),
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    };
  } catch {
    return emptyStore();
  }
}

export function saveBackendStore(uid: string, projectId: string, store: ProjectBackendStore): void {
  if (isEphemeralProject(uid, projectId)) {
    ephemeralBackends.set(backendKey(uid, projectId), store);
    return;
  }
  const file = backendFilePath(uid, projectId);
  const tmp = `${file}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
  fs.renameSync(tmp, file);
}

async function withStoreLock<T>(uid: string, projectId: string, fn: () => T): Promise<T> {
  const key = `${uid}:${safeProjectId(projectId)}`;
  const previous = writeLocks.get(key) || Promise.resolve();
  let release: () => void = () => {};
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current).catch(() => current);
  writeLocks.set(key, chained);
  await previous.catch(() => {});
  try {
    return fn();
  } finally {
    release();
    if (writeLocks.get(key) === chained) writeLocks.delete(key);
  }
}

export function deleteProjectBackend(uid: string, projectId: string): boolean {
  if (isEphemeralProject(uid, projectId)) return ephemeralBackends.delete(backendKey(uid, projectId));
  const file = backendFilePath(uid, projectId);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

export interface InspectedCollection {
  name: string;
  count: number;
  records: AppRecord[];
}

export interface InspectedKvEntry {
  key: string;
  value: unknown;
}

export interface ProjectBackendInspection {
  collections: InspectedCollection[];
  kv: InspectedKvEntry[];
  users: AppUserPublic[];
}

export function inspectProjectBackend(uid: string, projectId: string): ProjectBackendInspection {
  const store = loadBackendStore(uid, projectId);
  const collections = Object.keys(store.collections)
    .sort()
    .map((name) => {
      const records = Array.isArray(ownValue(store.collections, name)) ? ownValue(store.collections, name)!.map(cloneRecord) : [];
      return { name, count: records.length, records };
    });
  const kv = Object.keys(store.kv)
    .sort()
    .map((key) => ({ key, value: ownValue(store.kv, key) }));
  const users = store.users.map(publicUser);
  return { collections, kv, users };
}

export async function resetProjectBackend(uid: string, projectId: string): Promise<void> {
  await withStoreLock(uid, projectId, () => {
    saveBackendStore(uid, projectId, emptyStore());
  });
}

export interface ResolvedPreviewProject {
  uid: string;
  projectId: string;
}

export function resolveAppProject(token: string): ResolvedPreviewProject {
  const verified = verifyPreviewToken(token);
  if (!verified) throw new ProjectBackendError(401, 'This app token is invalid or expired.');
  const project = loadProject(verified.uid, verified.projectId) || loadEphemeralProject(verified.uid, verified.projectId);
  if (!project) throw new ProjectBackendError(404, 'Project not found.');
  return verified;
}

function pruneSessions(store: ProjectBackendStore): void {
  const now = Date.now();
  store.sessions = store.sessions.filter((session) => session.expiresAt > now);
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signAppSession(uid: string, projectId: string, userId: string, sessionId: string, ttlMs = APP_SESSION_TTL_MS): string {
  const payload = Buffer.from(
    JSON.stringify({ s: 'app', u: uid, p: safeProjectId(projectId), i: userId, n: sessionId, e: Date.now() + ttlMs }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', config.cookieSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAppSessionToken(token: string): { uid: string; projectId: string; userId: string; sessionId: string } | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', config.cookieSecret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || parsed.s !== 'app') return null;
    if (typeof parsed.u !== 'string' || typeof parsed.p !== 'string' || typeof parsed.i !== 'string' || typeof parsed.n !== 'string') return null;
    if (typeof parsed.e === 'number' && parsed.e < Date.now()) return null;
    return { uid: parsed.u, projectId: parsed.p, userId: parsed.i, sessionId: parsed.n };
  } catch {
    return null;
  }
}

function readBearer(req: Request): string {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function cleanRecordInput(body: unknown, { partial }: { partial: boolean }): Record<string, unknown> {
  if (!isPlainObject(body)) throw new ProjectBackendError(400, 'Record body must be a JSON object.');
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === 'id' || key === 'createdAt' || key === 'updatedAt') continue;
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') continue;
    if (!KEY_RE.test(key) && !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) {
      throw new ProjectBackendError(400, `Field "${key.slice(0, 40)}" is invalid.`);
    }
    out[key] = value;
  }
  if (!partial && Object.keys(out).length === 0 && Object.keys(body).every((key) => key === 'id' || key === 'createdAt' || key === 'updatedAt')) {
    return out;
  }
  if (payloadBytes(out) > MAX_RECORD_BYTES) throw new ProjectBackendError(413, 'Record is too large.');
  return out;
}

function matchesFilters(record: AppRecord, filters: Record<string, string>): boolean {
  for (const [key, expected] of Object.entries(filters)) {
    if (key === 'limit') continue;
    if (!(key in record)) return false;
    const actual = record[key];
    if (actual === null || actual === undefined) {
      if (expected !== '' && expected !== 'null') return false;
      continue;
    }
    if (typeof actual === 'object') {
      if (JSON.stringify(actual) !== expected) return false;
      continue;
    }
    if (String(actual) !== expected) return false;
  }
  return true;
}

export function listRecords(
  uid: string,
  projectId: string,
  collection: string,
  query: Record<string, unknown> = {}
): { collection: string; records: AppRecord[] } {
  const name = sanitizeCollection(collection);
  const store = loadBackendStore(uid, projectId);
  const records = Array.isArray(ownValue(store.collections, name)) ? ownValue(store.collections, name)! : [];
  const filters: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (key === 'limit') continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') filters[key] = String(value);
  }
  let limit = DEFAULT_LIST_LIMIT;
  if (query.limit !== undefined) {
    const parsed = Number(query.limit);
    if (!Number.isFinite(parsed) || parsed < 1) throw new ProjectBackendError(400, 'Limit must be a positive number.');
    limit = Math.min(Math.floor(parsed), MAX_LIST_LIMIT);
  }
  const filtered = records.filter((record) => matchesFilters(record, filters)).slice(0, limit).map(cloneRecord);
  return { collection: name, records: filtered };
}

export async function createRecord(uid: string, projectId: string, collection: string, body: unknown): Promise<AppRecord> {
  const name = sanitizeCollection(collection);
  const fields = cleanRecordInput(body ?? {}, { partial: false });
  return withStoreLock(uid, projectId, () => {
    const store = loadBackendStore(uid, projectId);
    const names = Object.keys(store.collections);
    if (!ownValue(store.collections, name) && names.length >= MAX_COLLECTIONS) {
      throw new ProjectBackendError(400, 'This project has too many collections.');
    }
    const existing = ownValue(store.collections, name);
    const list = existing ? [...existing] : [];
    if (list.length >= MAX_RECORDS_PER_COLLECTION) throw new ProjectBackendError(400, 'This collection is full.');
    const now = Date.now();
    const record: AppRecord = { ...fields, id: crypto.randomBytes(8).toString('hex'), createdAt: now, updatedAt: now };
    if (payloadBytes(record) > MAX_RECORD_BYTES) throw new ProjectBackendError(413, 'Record is too large.');
    list.push(record);
    store.collections[name] = list;
    saveBackendStore(uid, projectId, store);
    return cloneRecord(record);
  });
}

export function getRecord(uid: string, projectId: string, collection: string, id: string): AppRecord {
  const name = sanitizeCollection(collection);
  const recordId = sanitizeRecordId(id);
  const store = loadBackendStore(uid, projectId);
  const found = (ownValue(store.collections, name) || []).find((record) => record.id === recordId);
  if (!found) throw new ProjectBackendError(404, 'Record not found.');
  return cloneRecord(found);
}

export async function updateRecord(uid: string, projectId: string, collection: string, id: string, body: unknown): Promise<AppRecord> {
  const name = sanitizeCollection(collection);
  const recordId = sanitizeRecordId(id);
  const patch = cleanRecordInput(body ?? {}, { partial: true });
  return withStoreLock(uid, projectId, () => {
    const store = loadBackendStore(uid, projectId);
    const existing = ownValue(store.collections, name);
    const list = existing ? [...existing] : [];
    const index = list.findIndex((record) => record.id === recordId);
    if (index < 0) throw new ProjectBackendError(404, 'Record not found.');
    const next: AppRecord = { ...list[index], ...patch, id: recordId, createdAt: list[index].createdAt, updatedAt: Date.now() };
    if (payloadBytes(next) > MAX_RECORD_BYTES) throw new ProjectBackendError(413, 'Record is too large.');
    list[index] = next;
    store.collections[name] = list;
    saveBackendStore(uid, projectId, store);
    return cloneRecord(next);
  });
}

export async function deleteRecord(uid: string, projectId: string, collection: string, id: string): Promise<void> {
  const name = sanitizeCollection(collection);
  const recordId = sanitizeRecordId(id);
  await withStoreLock(uid, projectId, () => {
    const store = loadBackendStore(uid, projectId);
    const list = ownValue(store.collections, name) || [];
    const next = list.filter((record) => record.id !== recordId);
    if (next.length === list.length) throw new ProjectBackendError(404, 'Record not found.');
    store.collections[name] = next;
    saveBackendStore(uid, projectId, store);
  });
}

export function getKv(uid: string, projectId: string, key: string): { key: string; value: unknown } {
  const clean = sanitizeKey(key);
  const store = loadBackendStore(uid, projectId);
  if (!Object.prototype.hasOwnProperty.call(store.kv, clean)) throw new ProjectBackendError(404, 'Key not found.');
  return { key: clean, value: ownValue(store.kv, clean) };
}

export async function setKv(uid: string, projectId: string, key: string, body: unknown): Promise<{ key: string; value: unknown }> {
  const clean = sanitizeKey(key);
  const value = isPlainObject(body) && Object.prototype.hasOwnProperty.call(body, 'value') ? (body as { value: unknown }).value : body;
  if (payloadBytes(value) > MAX_KV_BYTES) throw new ProjectBackendError(413, 'Value is too large.');
  return withStoreLock(uid, projectId, () => {
    const store = loadBackendStore(uid, projectId);
    if (!Object.prototype.hasOwnProperty.call(store.kv, clean) && Object.keys(store.kv).length >= MAX_KV_KEYS) {
      throw new ProjectBackendError(400, 'This project has too many keys.');
    }
    store.kv[clean] = value;
    saveBackendStore(uid, projectId, store);
    return { key: clean, value };
  });
}

export async function deleteKv(uid: string, projectId: string, key: string): Promise<void> {
  const clean = sanitizeKey(key);
  await withStoreLock(uid, projectId, () => {
    const store = loadBackendStore(uid, projectId);
    if (!Object.prototype.hasOwnProperty.call(store.kv, clean)) throw new ProjectBackendError(404, 'Key not found.');
    delete store.kv[clean];
    saveBackendStore(uid, projectId, store);
  });
}

function normalizeEmail(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const email = String(value).trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 120) throw new ProjectBackendError(400, 'Email is invalid.');
  return email;
}

function normalizeUsername(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const username = String(value).trim();
  if (!USERNAME_RE.test(username)) throw new ProjectBackendError(400, 'Username must be 3-32 letters, numbers, or underscores.');
  return username;
}

function requirePassword(value: unknown): string {
  const password = typeof value === 'string' ? value : '';
  if (password.length < 8 || password.length > 128) throw new ProjectBackendError(400, 'Password must be 8-128 characters.');
  return password;
}

export async function registerAppUser(
  uid: string,
  projectId: string,
  body: unknown
): Promise<{ user: AppUserPublic; token: string }> {
  if (!isPlainObject(body)) throw new ProjectBackendError(400, 'Registration body must be a JSON object.');
  const email = normalizeEmail(body.email);
  const username = normalizeUsername(body.username);
  if (!email && !username) throw new ProjectBackendError(400, 'Email or username is required.');
  const password = requirePassword(body.password);
  return withStoreLock(uid, projectId, () => {
    const store = loadBackendStore(uid, projectId);
    pruneSessions(store);
    if (store.users.length >= MAX_APP_USERS) throw new ProjectBackendError(400, 'This app has too many users.');
    if (email && store.users.some((user) => user.email === email)) throw new ProjectBackendError(409, 'That email is already registered.');
    if (username && store.users.some((user) => user.username === username)) throw new ProjectBackendError(409, 'That username is already taken.');
    const salt = crypto.randomBytes(16).toString('hex');
    const user: StoredAppUser = {
      id: crypto.randomBytes(8).toString('hex'),
      email,
      username,
      passwordHash: hashPassword(password, salt),
      salt,
      createdAt: Date.now(),
    };
    store.users.push(user);
    const sessionId = crypto.randomBytes(8).toString('hex');
    const token = signAppSession(uid, projectId, user.id, sessionId);
    store.sessions.push({
      id: sessionId,
      userId: user.id,
      tokenHash: hashToken(token),
      createdAt: Date.now(),
      expiresAt: Date.now() + APP_SESSION_TTL_MS,
    });
    saveBackendStore(uid, projectId, store);
    return { user: publicUser(user), token };
  });
}

export async function loginAppUser(uid: string, projectId: string, body: unknown): Promise<{ user: AppUserPublic; token: string }> {
  if (!isPlainObject(body)) throw new ProjectBackendError(400, 'Login body must be a JSON object.');
  const password = requirePassword(body.password);
  const email = body.email ? normalizeEmail(body.email) : null;
  const username = body.username ? normalizeUsername(body.username) : null;
  const login = typeof body.login === 'string' ? body.login.trim() : '';
  return withStoreLock(uid, projectId, () => {
    const store = loadBackendStore(uid, projectId);
    pruneSessions(store);
    const user = store.users.find((entry) => {
      if (email && entry.email === email) return true;
      if (username && entry.username === username) return true;
      if (login) {
        if (entry.email && entry.email === login.toLowerCase()) return true;
        if (entry.username && entry.username === login) return true;
      }
      return false;
    });
    if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
      throw new ProjectBackendError(401, 'Email, username, or password is incorrect.');
    }
    const sessionId = crypto.randomBytes(8).toString('hex');
    const token = signAppSession(uid, projectId, user.id, sessionId);
    store.sessions.push({
      id: sessionId,
      userId: user.id,
      tokenHash: hashToken(token),
      createdAt: Date.now(),
      expiresAt: Date.now() + APP_SESSION_TTL_MS,
    });
    saveBackendStore(uid, projectId, store);
    return { user: publicUser(user), token };
  });
}

function requireAppUser(uid: string, projectId: string, token: string): { store: ProjectBackendStore; user: StoredAppUser; session: StoredSession } {
  const claims = verifyAppSessionToken(token);
  if (!claims || claims.uid !== uid || claims.projectId !== safeProjectId(projectId)) {
    throw new ProjectBackendError(401, 'Sign in to this app first.');
  }
  const store = loadBackendStore(uid, projectId);
  pruneSessions(store);
  const session = store.sessions.find((entry) => entry.id === claims.sessionId && entry.userId === claims.userId);
  if (!session || session.tokenHash !== hashToken(token) || session.expiresAt <= Date.now()) {
    throw new ProjectBackendError(401, 'Sign in to this app first.');
  }
  const user = store.users.find((entry) => entry.id === claims.userId);
  if (!user) throw new ProjectBackendError(401, 'Sign in to this app first.');
  return { store, user, session };
}

export function getAppMe(uid: string, projectId: string, token: string): { user: AppUserPublic } {
  const { user } = requireAppUser(uid, projectId, token);
  return { user: publicUser(user) };
}

export async function logoutAppUser(uid: string, projectId: string, token: string): Promise<void> {
  await withStoreLock(uid, projectId, () => {
    const claims = verifyAppSessionToken(token);
    const store = loadBackendStore(uid, projectId);
    pruneSessions(store);
    if (claims && claims.uid === uid && claims.projectId === safeProjectId(projectId)) {
      store.sessions = store.sessions.filter((session) => session.id !== claims.sessionId);
      saveBackendStore(uid, projectId, store);
    }
  });
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof ProjectBackendError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  res.status(500).json({ error: 'The app backend could not complete that request.' });
}

function withProject(req: Request, res: Response, handler: (project: ResolvedPreviewProject) => void | Promise<void>): void {
  try {
    const token = decodeURIComponent(String(req.params.token || ''));
    const project = resolveAppProject(token);
    Promise.resolve(handler(project)).catch((error) => sendError(res, error));
  } catch (error) {
    sendError(res, error);
  }
}

export function registerProjectBackendRoutes(app: Express): void {
  app.get('/api/app/:token/db/:collection', (req, res) => {
    withProject(req, res, (project) => {
      res.json(listRecords(project.uid, project.projectId, req.params.collection, req.query as Record<string, unknown>));
    });
  });

  app.post('/api/app/:token/db/:collection', (req, res) => {
    withProject(req, res, async (project) => {
      const record = await createRecord(project.uid, project.projectId, req.params.collection, req.body);
      res.status(201).json({ record });
    });
  });

  app.get('/api/app/:token/db/:collection/:id', (req, res) => {
    withProject(req, res, (project) => {
      res.json({ record: getRecord(project.uid, project.projectId, req.params.collection, req.params.id) });
    });
  });

  app.patch('/api/app/:token/db/:collection/:id', (req, res) => {
    withProject(req, res, async (project) => {
      const record = await updateRecord(project.uid, project.projectId, req.params.collection, req.params.id, req.body);
      res.json({ record });
    });
  });

  app.delete('/api/app/:token/db/:collection/:id', (req, res) => {
    withProject(req, res, async (project) => {
      await deleteRecord(project.uid, project.projectId, req.params.collection, req.params.id);
      res.json({ ok: true });
    });
  });

  app.get('/api/app/:token/kv/:key', (req, res) => {
    withProject(req, res, (project) => {
      res.json(getKv(project.uid, project.projectId, req.params.key));
    });
  });

  app.put('/api/app/:token/kv/:key', (req, res) => {
    withProject(req, res, async (project) => {
      res.json(await setKv(project.uid, project.projectId, req.params.key, req.body));
    });
  });

  app.delete('/api/app/:token/kv/:key', (req, res) => {
    withProject(req, res, async (project) => {
      await deleteKv(project.uid, project.projectId, req.params.key);
      res.json({ ok: true });
    });
  });

  app.post('/api/app/:token/auth/register', (req, res) => {
    withProject(req, res, async (project) => {
      res.status(201).json(await registerAppUser(project.uid, project.projectId, req.body));
    });
  });

  app.post('/api/app/:token/auth/login', (req, res) => {
    withProject(req, res, async (project) => {
      res.json(await loginAppUser(project.uid, project.projectId, req.body));
    });
  });

  app.get('/api/app/:token/auth/me', (req, res) => {
    withProject(req, res, (project) => {
      res.json(getAppMe(project.uid, project.projectId, readBearer(req)));
    });
  });

  app.post('/api/app/:token/auth/logout', (req, res) => {
    withProject(req, res, async (project) => {
      await logoutAppUser(project.uid, project.projectId, readBearer(req));
      res.json({ ok: true });
    });
  });

  app.get('/api/app/:token/secrets', (req, res) => {
    withProject(req, res, async (project) => {
      const { listProjectSecrets } = await import('./projectSecrets');
      res.json({ secrets: listProjectSecrets(project.uid, project.projectId) });
    });
  });

  app.post('/api/app/:token/secrets/fetch', (req, res) => {
    withProject(req, res, async (project) => {
      const { fetchWithProjectSecret } = await import('./projectSecrets');
      res.json(await fetchWithProjectSecret(project.uid, project.projectId, req.body));
    });
  });
}
