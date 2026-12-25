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

export type AgentStepKind =
  | 'think'
  | 'read'
  | 'list'
  | 'search'
  | 'command'
  | 'write'
  | 'edit'
  | 'install'
  | 'research'
  | 'image'
  | 'video'
  | 'browser'
  | 'check'
  | 'fix'
  | 'done';

export interface AgentStep {
  id: string;
  label: string;
  status: 'running' | 'done' | 'error';
  detail?: string;
  type?: 'plan' | 'file' | 'test' | 'browser' | 'fix' | 'success' | 'error';
  kind?: AgentStepKind;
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
  builtWith: string;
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
  deleteProjectVersions(uid, id);
  return true;
}

export const MAX_PROJECT_VERSIONS = 15;

export interface ProjectVersionMeta {
  id: string;
  label: string;
  createdAt: number;
  fileCount: number;
}

export interface ProjectVersionSnapshot extends ProjectVersionMeta {
  files: ProjectFile[];
}

interface ProjectVersionStore {
  versions: ProjectVersionSnapshot[];
}

export function userVersionsDir(uid: string): string {
  const dir = path.join(userDataDir(uid), 'versions');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function versionsFilePath(uid: string, projectId: string): string {
  return path.join(userVersionsDir(uid), `${safeProjectId(projectId)}.json`);
}

function cloneFiles(files: ProjectFile[]): ProjectFile[] {
  return files.map((file) => ({
    path: file.path,
    language: file.language,
    content: file.content,
    updatedAt: file.updatedAt,
  }));
}

function emptyVersionStore(): ProjectVersionStore {
  return { versions: [] };
}

function loadVersionStore(uid: string, projectId: string): ProjectVersionStore {
  const file = versionsFilePath(uid, projectId);
  if (!fs.existsSync(file)) return emptyVersionStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<ProjectVersionStore>;
    const versions = Array.isArray(parsed.versions) ? parsed.versions : [];
    return {
      versions: versions
        .filter((entry) => entry && typeof entry.id === 'string' && Array.isArray(entry.files))
        .map((entry) => ({
          id: String(entry.id),
          label: typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim().slice(0, 120) : 'Checkpoint',
          createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : Date.now(),
          fileCount: Array.isArray(entry.files) ? entry.files.length : 0,
          files: cloneFiles(entry.files),
        })),
    };
  } catch {
    return emptyVersionStore();
  }
}

function saveVersionStore(uid: string, projectId: string, store: ProjectVersionStore): void {
  const file = versionsFilePath(uid, projectId);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
  fs.renameSync(tmp, file);
}

function toVersionMeta(snapshot: ProjectVersionSnapshot): ProjectVersionMeta {
  return {
    id: snapshot.id,
    label: snapshot.label,
    createdAt: snapshot.createdAt,
    fileCount: snapshot.files.length,
  };
}

export function listProjectVersions(uid: string, projectId: string): ProjectVersionMeta[] {
  return loadVersionStore(uid, projectId)
    .versions.slice()
    .reverse()
    .map(toVersionMeta);
}

export function loadProjectVersion(uid: string, projectId: string, versionId: string): ProjectVersionSnapshot | null {
  const found = loadVersionStore(uid, projectId).versions.find((entry) => entry.id === versionId);
  return found ? { ...found, files: cloneFiles(found.files) } : null;
}

export function captureProjectVersion(uid: string, project: LurkProject, label: string): ProjectVersionMeta | null {
  if (!project || !Array.isArray(project.files) || project.files.length === 0) return null;
  const store = loadVersionStore(uid, project.id);
  const snapshot: ProjectVersionSnapshot = {
    id: `ver_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    label: (label || 'Checkpoint').trim().slice(0, 120) || 'Checkpoint',
    createdAt: Date.now(),
    fileCount: project.files.length,
    files: cloneFiles(project.files),
  };
  store.versions.push(snapshot);
  if (store.versions.length > MAX_PROJECT_VERSIONS) {
    store.versions = store.versions.slice(store.versions.length - MAX_PROJECT_VERSIONS);
  }
  saveVersionStore(uid, project.id, store);
  return toVersionMeta(snapshot);
}

export function restoreProjectVersion(
  uid: string,
  project: LurkProject,
  versionId: string
): { project: LurkProject; versions: ProjectVersionMeta[] } | null {
  const snapshot = loadProjectVersion(uid, project.id, versionId);
  if (!snapshot) return null;
  captureProjectVersion(uid, project, 'Before restore');
  const restored: LurkProject = {
    ...project,
    files: cloneFiles(snapshot.files),
    updatedAt: Date.now(),
  };
  saveProject(uid, restored);
  return { project: restored, versions: listProjectVersions(uid, project.id) };
}

export function deleteProjectVersions(uid: string, projectId: string): boolean {
  const file = versionsFilePath(uid, projectId);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

export function snapshotLabelForIterate(message: string): string {
  const text = String(message || '');
  if (/runtime errors after the latest build/i.test(text) || /repair them in one targeted pass/i.test(text)) {
    return 'Before auto-heal repair';
  }
  return 'Before AI iteration';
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
