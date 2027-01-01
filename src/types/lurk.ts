export const DEFAULT_MODEL_ID = 'gnx-smith';

export type FileLanguage = 'html' | 'css' | 'javascript' | 'json' | 'markdown' | 'plaintext';

export interface ProjectFile {
  path: string;
  language: FileLanguage;
  content: string;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  steps?: AgentStep[];
  preview?: { name: string; archetype: string; files: number };
  streaming?: boolean;
  stopped?: boolean;
}

export type AgentStepType = 'plan' | 'file' | 'test' | 'browser' | 'fix' | 'success' | 'error';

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
  type?: AgentStepType;
  kind?: AgentStepKind;
  /** Live text or code that is streaming for this step. Shown only while running. */
  stream?: string;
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

export interface Project {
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
  previewPath?: string;
}

export interface ProjectFileEvent {
  path: string;
  language: string;
  lines: number;
}

export interface ProjectVersionMeta {
  id: string;
  label: string;
  createdAt: number;
  fileCount: number;
}

export interface BackendRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  [key: string]: unknown;
}

export interface ProjectBackendInspection {
  collections: Array<{ name: string; count: number; records: BackendRecord[] }>;
  kv: Array<{ key: string; value: unknown }>;
  users: Array<{ id: string; email: string | null; username: string | null; createdAt: number }>;
}

export interface ProjectSecretMeta {
  name: string;
  updatedAt: number;
}

export interface MeResponse {
  user: {
    uid: string;
    email: string | null;
    displayName: string | null;
    photoURL: string | null;
    providerId: string | null;
  } | null;
}
