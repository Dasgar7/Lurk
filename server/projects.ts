import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config';

export type FileLanguage = 'html' | 'css' | 'javascript' | 'json' | 'markdown' | 'plaintext';

export interface ProjectFile {
  path: string;
  language: FileLanguage;
  content: string;
  updatedAt: number;
}

export type Archetype =
  | 'todo'
  | 'notes'
  | 'expense'
  | 'landing'
  | 'portfolio'
  | 'store'
  | 'quiz'
  | 'calculator'
  | 'pomodoro'
  | 'habit'
  | 'weather'
  | 'recipe'
  | 'events'
  | 'chat'
  | 'snake'
  | '2048'
  | 'memory'
  | 'ttt'
  | 'breakout'
  | 'game'
  | 'website'
  | 'app';

export interface ProjectSpec {
  archetype: Archetype;
  name: string;
  tagline: string;
  prompt: string;
  primary: string;
  accent: string;
  storageKey: string;
  features: string[];
  seed: string[];
  palette: 'violet' | 'blue' | 'emerald' | 'rose' | 'amber' | 'slate';
}

export interface AgentStep {
  id: string;
  label: string;
  status: 'running' | 'done' | 'error';
  detail?: string;
  type?: 'plan' | 'file' | 'test' | 'browser' | 'fix' | 'success' | 'error';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  steps?: AgentStep[];
  preview?: { name: string; archetype: string; files: number };
}

export interface LurkProject {
  id: string;
  name: string;
  prompt: string;
  summary: string;
  archetype: Archetype;
  spec: ProjectSpec;
  files: ProjectFile[];
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  builtWith: 'GNX Smith';
  previewToken?: string;
}

function safeUserId(uid: string): string {
  return crypto.createHash('sha256').update(uid).digest('hex').slice(0, 32);
}

function safeProjectId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'project';
}

export function userDataDir(uid: string): string {
  const dir = path.join(config.dataDir, 'users', safeUserId(uid));
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function userProjectsDir(uid: string): string {
  const dir = path.join(userDataDir(uid), 'projects');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function saveProject(uid: string, project: LurkProject): LurkProject {
  const dir = userProjectsDir(uid);
  const file = path.join(dir, `${safeProjectId(project.id)}.json`);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(project, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return project;
}

export function loadProject(uid: string, id: string): LurkProject | null {
  const file = path.join(userProjectsDir(uid), `${safeProjectId(id)}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as LurkProject;
    if (!parsed || typeof parsed.id !== 'string' || !Array.isArray(parsed.files)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function listProjects(uid: string): LurkProject[] {
  const dir = userProjectsDir(uid);
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => loadProject(uid, name.slice(0, -5)))
    .filter((p): p is LurkProject => Boolean(p))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function deleteProject(uid: string, id: string): boolean {
  const file = path.join(userProjectsDir(uid), `${safeProjectId(id)}.json`);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

export function signPreviewToken(uid: string, projectId: string, ttlMs = 7 * 24 * 60 * 60 * 1000): string {
  const payload = Buffer.from(
    JSON.stringify({ u: uid, p: safeProjectId(projectId), e: Date.now() + ttlMs }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', config.cookieSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyPreviewToken(token: string): { uid: string; projectId: string } | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', config.cookieSecret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.u !== 'string' || typeof parsed.p !== 'string') return null;
    if (typeof parsed.e === 'number' && parsed.e < Date.now()) return null;
    return { uid: parsed.u, projectId: parsed.p };
  } catch {
    return null;
  }
}

export function ensurePreviewToken(uid: string, project: LurkProject): string {
  const current = project.previewToken ? verifyPreviewToken(project.previewToken) : null;
  if (!current || current.uid !== uid || current.projectId !== safeProjectId(project.id)) {
    project.previewToken = signPreviewToken(uid, project.id);
  }
  return project.previewToken!;
}
