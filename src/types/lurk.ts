export const DEFAULT_MODEL_ID = 'auto';

export type FileLanguage =
  | 'html'
  | 'css'
  | 'javascript'
  | 'typescript'
  | 'json'
  | 'markdown'
  | 'asset'
  | 'plaintext';

export interface ProjectFile {
  path: string;
  language: FileLanguage;
  content: string;
  encoding?: 'utf8' | 'base64';
  mimeType?: string;
  updatedAt: number;
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface TodoItem {
  id: string;
  label: string;
  status: TodoStatus;
}

export type ActivityType = 'plan' | 'file' | 'test' | 'error' | 'repair' | 'success';

export interface AgentActivityItem {
  id: string;
  message: string;
  detail?: string;
  type: ActivityType;
  targetFile?: string;
  timestamp: number;
  status: 'running' | 'done' | 'error';
}

export type BuildStepStatus = 'pending' | 'running' | 'done' | 'error';

export interface WebSearchSource {
  uri: string;
  title: string;
}

export type PlannedToolItem =
  | { type: 'web_search'; query: string }
  | { type: 'image'; prompt: string; filename: string }
  | { type: 'audio'; text: string; filename: string }
  | { type: 'video'; prompt: string; filename: string }
  | { type: 'command'; command: string; cwd?: string }
  | { type: 'test'; name?: string; target?: string }
  | { type: 'code'; path: string; action?: string }
  | { type: 'browser'; action: 'click' | 'type' | 'scroll' | 'inspect'; target?: string; value?: string }
  | { type: 'thinking'; summary?: string };

export interface ArtifactItem {
  id: string;
  type: 'image' | 'video' | 'audio' | 'code' | 'document';
  title: string;
  prompt?: string;
  status: 'generating' | 'completed' | 'failed';
  url?: string;
  base64Data?: string;
  mimeType: string;
  byteLength?: number;
  createdAt: number;
  projectId: string;
  assetPath?: string;
  metadata?: Record<string, any>;
}

export interface BuildStepItem {
  id: string;
  label: string;
  liveLabel?: string;
  status: BuildStepStatus;
  error?: string;
  toolType?:
    | 'web_search'
    | 'image'
    | 'audio'
    | 'video'
    | 'command'
    | 'test'
    | 'code'
    | 'browser'
    | 'thinking';
  sources?: WebSearchSource[];
  summary?: string;
  assetPath?: string;
  mimeType?: string;
  elapsedSec?: number;
  /** Headless-browser screenshot proving the build actually renders. */
  screenshot?: string;
  // Terminal execution details
  command?: string;
  cwd?: string;
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  // Code changes details
  codeDiff?: {
    path: string;
    added?: number;
    removed?: number;
    patch?: string;
    content?: string;
  };
  testResult?: {
    passed: boolean;
    message?: string;
    failures?: string[];
    action?: string;
    output?: string;
    testCount?: number;
    failedCount?: number;
  };
  // Browser action details
  browserResult?: {
    action: string;
    target?: string;
    success: boolean;
    notes?: string;
    elementCount?: number;
    details?: string;
  };
  // Thinking details
  thinkingSummary?: string;
  artifactId?: string;
}

export interface PlannedFileItem {
  path: string;
  purpose: string;
  action?: 'edit' | 'create' | 'delete' | 'rename';
}

export interface BuildPlanMeta {
  projectName?: string;
  projectType?: ProjectCategory;
  kind?: ProjectKind;
  dependencies?: Record<string, string>;
  summary?: string;
  reply?: string;
  todos?: string[];
  suggestions?: string[];
  tools?: PlannedToolItem[];
  files: PlannedFileItem[];
  renames?: Array<{ from: string; to: string }>;
  deletedFiles?: string[];
}

export interface RepairErrorPayload {
  message: string;
  file?: string;
  line?: number;
  snippet?: string;
}

export interface PatchHunk {
  search: string;
  replace: string;
}

export interface FilePatch {
  path: string;
  hunks: PatchHunk[];
}

export interface ChatPreviewCard {
  /** Display name of the finished app or game. */
  appName: string;
  kind: ProjectKind;
  fileCount: number;
  /** Human readable model label that produced the build. */
  modelLabel?: string;
  /** Entry document used by the preview (usually index.html). */
  entryFile?: string;
  readyAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  changes?: string[];
  queued?: boolean;
  sources?: WebSearchSource[];
  /** Set when a build finishes so the chat can show an openable live preview panel. */
  previewCard?: ChatPreviewCard;
  /** Live model thinking text, streamed while the answer builds. */
  reasoning?: string;
  /** Generated image asset stored in the project's asset store. */
  imageAssetPath?: string;
  imagePrompt?: string;
  imageModel?: string;
  /** Unix ms when this message started streaming, used for live elapsed timers. */
  startedAt?: number;
  buildSteps?: BuildStepItem[];
  plan?: BuildPlanMeta;
  todos?: string[];
  canRetryFix?: boolean;
  autoFixStatus?: 'watching' | 'repairing' | 'success' | 'failed';
  buildRun?: {
    kind: 'generate' | 'iterate';
    prompt: string;
    failedStep?: string;
    errorMessage?: string;
    plan?: BuildPlanMeta;
  };
}

export type ProjectCategory = 'App' | '2D Game' | '3D Game';

export type ProjectKind = 'static' | 'react';

export type LogLevel = 'log' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: string;
  level: LogLevel;
  text: string;
  file?: string;
  line?: number;
  at: number;
}

export type BuildPhase =
  | 'idle'
  | 'planning'
  | 'building'
  | 'testing'
  | 'repairing'
  | 'completed'
  | 'failed';

export interface Project {
  id: string;
  name: string;
  prompt: string;
  type: ProjectCategory;
  kind?: ProjectKind;
  summary: string;
  createdAt: number;
  updatedAt: number;
  todos: TodoItem[];
  files: ProjectFile[];
  lastChangedPaths?: string[];
  activities: AgentActivityItem[];
  messages: ChatMessage[];
  suggestions: string[];
  buildPhase: BuildPhase;
  activeEditingFile?: string | null;
  runtimeError?: string | null;
  builtBy?: 'kimi-k3' | 'gemini' | 'template';
  builtWithModel?: string;
  artifacts?: ArtifactItem[];
}

export interface WorkspaceSettings {
  settingsVersion?: number;
  agentSpeed: 'fast' | 'balanced' | 'detailed';
  engineMode: 'gemini' | 'kimi' | 'hybrid' | 'blueprint';
  autoRunPreview: boolean;
  autoRepairErrors: boolean;
  editorFontSize: number;
}

export interface AIProviderStatus {
  provider: string;
  model: string;
  endpoint: string;
  connected: boolean;
  hasKey: boolean;
  maskedKey: string;
  lastTestedAt?: number | null;
}

export interface TemplateBlueprint {
  id: string;
  name: string;
  type: ProjectCategory;
  prompt: string;
  summary: string;
  keywords: string[];
  todos: string[];
  suggestions: string[];
  files: Array<{
    path: string;
    language: FileLanguage;
    content: string;
  }>;
}
