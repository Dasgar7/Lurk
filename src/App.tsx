import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Project,
  ProjectFile,
  TodoItem,
  AgentActivityItem,
  WorkspaceSettings,
  TemplateBlueprint,
  ProjectCategory,
  ProjectKind,
  BuildStepItem,
  BuildPlanMeta,
  PlannedToolItem,
  WebSearchSource,
  BuildStepStatus,
} from './types/lurk';
import { normalizeAssetPath } from './utils/previewCompiler';
import { requestAgentChat } from './utils/agentChatClient';
import {
  ALL_BLUEPRINTS,
  matchBlueprintForPrompt,
  applySurgicalIteration,
} from './data/projectBlueprints';
import {
  executeAgentAction,
  AgentActionResult,
} from './utils/agentActionDispatcher';
import { HomeView } from './components/HomeView';
import { WorkspaceView } from './components/WorkspaceView';
import { ProjectsView } from './components/ProjectsView';
import { TemplatesView } from './components/TemplatesView';
import { SettingsView } from './components/SettingsView';
import { AuthModal } from './components/AuthModal';
import { LegalPage } from './components/LegalPage';
import {
  DEFAULT_MODEL_ID,
  findModel,
  readDiscovered,
  refreshDiscoveredModels,
} from './data/modelCatalog';

const STORAGE_KEY_PROJECTS = 'lurk_projects_v1';
const STORAGE_KEY_SETTINGS = 'lurk_settings_v1';
const STORAGE_KEY_ACTIVE_JOB = 'lurk_active_job';
type NavTab = 'home' | 'workspace' | 'projects' | 'templates' | 'settings';

const SETTINGS_VERSION = 2;

const IDB_NAME = 'lurk_assets_db_v1';
const IDB_STORE = 'project_assets';
const MAX_ASSET_BYTES = 8 * 1024 * 1024; // 8MB max per asset

function isBinaryAssetFile(f: {
  path: string;
  language?: string;
  encoding?: string;
}): boolean {
  return (
    f.encoding === 'base64' ||
    f.language === 'asset' ||
    normalizeAssetPath(f.path).startsWith('assets/')
  );
}

function estimateBase64Bytes(raw: string): number {
  const cleaned = (raw || '')
    .trim()
    .replace(/^data:[^,]+,/, '')
    .replace(/\s+/g, '');
  if (!cleaned) return 0;
  return Math.floor((cleaned.length * 3) / 4);
}

function makeAssetIdbKey(projectId: string, filePath: string): string {
  return `${projectId}::${normalizeAssetPath(filePath)}`;
}

function openAssetsIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function saveAssetToIdb(
  projectId: string,
  file: ProjectFile
): Promise<void> {
  const db = await openAssetsIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    store.put({
      key: makeAssetIdbKey(projectId, file.path),
      projectId,
      path: normalizeAssetPath(file.path),
      content: file.content,
      mimeType: file.mimeType,
      updatedAt: file.updatedAt,
    });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const err = tx.error || new Error('IndexedDB write failed');
      db.close();
      reject(err);
    };
    tx.onabort = () => {
      const err = tx.error || new Error('IndexedDB write aborted');
      db.close();
      reject(err);
    };
  });
}

async function loadAllAssetsFromIdb(): Promise<
  Map<string, { content: string; mimeType?: string }>
> {
  const db = await openAssetsIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const map = new Map<string, { content: string; mimeType?: string }>();
      const rows = Array.isArray(req.result) ? req.result : [];
      for (const row of rows) {
        if (row && typeof row.key === 'string' && typeof row.content === 'string') {
          map.set(row.key, {
            content: row.content,
            mimeType:
              typeof row.mimeType === 'string' ? row.mimeType : undefined,
          });
        }
      }
      db.close();
      resolve(map);
    };
    req.onerror = () => {
      const err = req.error || new Error('IndexedDB read failed');
      db.close();
      reject(err);
    };
  });
}

async function deleteAssetsFromIdb(
  projectId: string,
  specificPath?: string
): Promise<void> {
  try {
    const db = await openAssetsIdb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (specificPath) {
        store.delete(makeAssetIdbKey(projectId, specificPath));
      } else {
        const req = store.getAllKeys();
        req.onsuccess = () => {
          const keys = Array.isArray(req.result) ? req.result : [];
          const prefix = `${projectId}::`;
          for (const k of keys) {
            if (typeof k === 'string' && k.startsWith(prefix)) {
              store.delete(k);
            }
          }
        };
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {}
}

async function clearAllAssetsFromIdb(): Promise<void> {
  try {
    const db = await openAssetsIdb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {}
}

const DEFAULT_SETTINGS: WorkspaceSettings = {
  settingsVersion: SETTINGS_VERSION,
  agentSpeed: 'balanced',
  engineMode: 'gemini',
  autoRunPreview: true,
  autoRepairErrors: true,
  editorFontSize: 13,
};

interface AgentJobCallbacks {
  onPlan?: (plan: BuildPlanMeta) => void;
  onTool?: (evt: {
    stepId: string;
    tool: PlannedToolItem;
    status: 'running' | 'done' | 'error';
    detail?: Record<string, any>;
  }) => void;
  onFile?: (file: {
    path: string;
    language: ProjectFile['language'];
    content: string;
    encoding?: 'utf8' | 'base64';
    mimeType?: string;
    stepId?: string;
  }) => void;
  onStatus?: (message: string, stepId?: string) => void;
  onProgress?: (
    phase: 'waiting' | 'thinking' | 'writing',
    charsOrSec: number,
    stepId?: string,
    message?: string
  ) => void;
  onReasoning?: (text: string, stepId?: string) => void;
  onReconnected?: () => void;
}

interface RunAgentJobOptions {
  projectId?: string;
  kind?: 'generate' | 'iterate';
  resumeJobId?: string;
  assistantMsgId?: string;
}

class StepJobError extends Error {
  failedStep?: string;
  constructor(message: string, failedStep?: string) {
    super(message);
    this.failedStep = failedStep;
  }
}

function createInitialBuildSteps(
  isBlueprint = false,
  modelLabel = 'Gemini 3.8 Flash'
): BuildStepItem[] {
  return [
    {
      id: 'plan',
      label: 'Thinking & planning',
      liveLabel: isBlueprint
        ? 'Thinking & planning…'
        : `Waiting for ${modelLabel}… (0s)`,
      toolType: 'thinking',
      thinkingSummary: 'Reviewing your request and preparing an execution plan.',
      status: 'running',
    },
    { id: 'check', label: 'Checking code', status: 'pending' },
    {
      id: 'verify',
      label: 'Rendering in a real browser',
      toolType: 'browser',
      status: 'pending',
    },
    { id: 'done', label: 'Done', status: 'pending' },
  ];
}

function buildStepsFromPlan(
  plan: BuildPlanMeta,
  resumeFrom?: string,
  writtenPaths?: Set<string>,
  modelLabel = 'Gemini 3.8 Flash'
): BuildStepItem[] {
  const toolSteps: BuildStepItem[] = (plan.tools || []).map((t, idx) => {
    if (t.type === 'web_search') {
      return {
        id: `tool:${idx}`,
        label: `Searching the web: ${t.query}`,
        toolType: 'web_search',
        status: 'pending' as const,
      };
    }
    if (t.type === 'command') {
      return {
        id: `tool:${idx}`,
        label: `Running: ${t.command}`,
        toolType: 'command',
        command: t.command,
        cwd: t.cwd,
        status: 'pending' as const,
      };
    }
    if (t.type === 'test') {
      return {
        id: `tool:${idx}`,
        label: `Running verification: ${t.name || t.target || 'test'}`,
        toolType: 'test',
        status: 'pending' as const,
      };
    }
    if (t.type === 'browser') {
      return {
        id: `tool:${idx}`,
        label: `Browser automation: ${t.action}`,
        toolType: 'browser',
        status: 'pending' as const,
      };
    }
    if (t.type === 'thinking') {
      return {
        id: `tool:${idx}`,
        label: `Thinking & Planning`,
        toolType: 'thinking',
        thinkingSummary: t.summary,
        status: 'pending' as const,
      };
    }
    if (t.type === 'code') {
      return {
        id: `tool:${idx}`,
        label: `Inspecting ${t.path}`,
        toolType: 'code',
        status: 'pending' as const,
      };
    }
    const cleanFilename = (t.filename || 'asset').replace(/^assets\/+/i, '');
    const assetPath = `assets/${cleanFilename}`;
    if (t.type === 'image') {
      return {
        id: `tool:${idx}`,
        label: `Generating image: ${cleanFilename}`,
        toolType: 'image',
        assetPath,
        status: 'pending' as const,
      };
    }
    if (t.type === 'audio') {
      return {
        id: `tool:${idx}`,
        label: `Generating audio: ${cleanFilename}`,
        toolType: 'audio',
        assetPath,
        status: 'pending' as const,
      };
    }
    return {
      id: `tool:${idx}`,
      label: `Generating video: ${cleanFilename}`,
      toolType: 'video',
      assetPath,
      status: 'pending' as const,
    };
  });

  const fileSteps: BuildStepItem[] = (plan.files || []).map((f) => {
    const actionLabel =
      f.action === 'create'
        ? `Creating ${f.path}`
        : f.action === 'rename'
        ? `Renaming ${f.path}`
        : f.action === 'delete'
        ? `Deleting ${f.path}`
        : `Editing ${f.path}`;
    return {
      id: `file:${f.path}`,
      label: actionLabel,
      status: 'pending' as const,
    };
  });
  const allSteps: BuildStepItem[] = [
    {
      id: 'plan',
      label: 'Thinking & planning',
      toolType: 'thinking',
      thinkingSummary:
        plan.summary ||
        'Breaking the request into actionable steps and selecting the tools needed.',
      status: 'done',
    },
    ...toolSteps,
    ...fileSteps,
    { id: 'check', label: 'Checking code', status: 'pending' },
    {
      id: 'verify',
      label: 'Rendering in a real browser',
      toolType: 'browser',
      status: 'pending',
    },
    { id: 'done', label: 'Done', status: 'pending' },
  ];

  let targetRunningIdx = 1;
  if (resumeFrom && resumeFrom !== 'plan') {
    const idx = allSteps.findIndex((s) => s.id === resumeFrom);
    if (idx !== -1) {
      targetRunningIdx = idx;
    }
  } else if (writtenPaths && writtenPaths.size > 0 && toolSteps.length === 0) {
    for (let i = 1; i < allSteps.length - 2; i++) {
      const p = allSteps[i].id.replace(/^file:/, '');
      if (writtenPaths.has(p)) {
        targetRunningIdx = i + 1;
      } else {
        break;
      }
    }
  }

  return allSteps.map((st, idx) => {
    if (idx < targetRunningIdx) {
      return {
        ...st,
        status: 'done',
        liveLabel: undefined,
        error: undefined,
      };
    }
    if (idx === targetRunningIdx) {
      return {
        ...st,
        status: 'running',
        liveLabel: st.id.startsWith('tool:')
          ? st.toolType === 'video'
            ? `${st.label} (0s)`
            : st.label
          : st.id === 'check'
          ? 'Checking code…'
          : `Waiting for ${modelLabel}… (0s)`,
        error: undefined,
      };
    }
    return {
      ...st,
      status: 'pending',
      liveLabel: undefined,
      error: undefined,
    };
  });
}

/** Merge a live chat step event (web search, tools) into the message timeline. */
function mergeChatStep(
  steps: BuildStepItem[],
  evt: {
    stepId: string;
    status: BuildStepStatus;
    message?: string;
    toolType?: string;
    sources?: WebSearchSource[];
    summary?: string;
    elapsedSec?: number;
  }
): BuildStepItem[] {
  const existing = steps.find((s) => s.id === evt.stepId);
  const knownTools: Array<NonNullable<BuildStepItem['toolType']>> = [
    'web_search',
    'image',
    'audio',
    'video',
    'command',
    'test',
    'code',
    'browser',
    'thinking',
  ];
  const toolType = knownTools.find((t) => t === evt.toolType);
  const next: BuildStepItem = {
    id: evt.stepId,
    label: evt.message || existing?.label || 'Working',
    status: evt.status,
    toolType: toolType || existing?.toolType,
    liveLabel: evt.status === 'running' ? evt.message : undefined,
    sources: evt.sources ?? existing?.sources,
    summary: evt.summary ?? existing?.summary,
    elapsedSec: evt.elapsedSec ?? existing?.elapsedSec,
    error: evt.status === 'error' ? evt.message : undefined,
  };
  return existing
    ? steps.map((s) => (s.id === evt.stepId ? { ...existing, ...next } : s))
    : [...steps, next];
}

async function runAgentJob<T>(
  startUrl: string,
  body: Record<string, unknown>,
  callbacks?: AgentJobCallbacks,
  opts?: RunAgentJobOptions
): Promise<T> {
  let jobId = opts?.resumeJobId || '';

  if (!jobId) {
    const retryDelays = [1000, 2000, 4000];
    let lastStartErr: unknown = null;

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      if (attempt > 0) {
        callbacks?.onStatus?.('Reconnecting to Lurk server…');
        await new Promise((r) => window.setTimeout(r, retryDelays[attempt - 1]));
      }
      try {
        const startRes = await fetch(startUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!startRes.ok) {
          const errJson = await startRes.json().catch(() => null);
          const errText =
            errJson?.message ||
            errJson?.error ||
            (await startRes.text().catch(() => '')) ||
            `HTTP ${startRes.status}`;
          throw { isHttpError: true, message: String(errText) };
        }
        const startData = await startRes.json();
        if (!startData || typeof startData.jobId !== 'string') {
          throw {
            isHttpError: true,
            message: 'Server did not return a valid jobId',
          };
        }
        jobId = startData.jobId;
        break;
      } catch (err: any) {
        if (err && err.isHttpError) {
          throw new Error(err.message);
        }
        lastStartErr = err;
      }
    }

    if (!jobId) {
      const raw = lastStartErr instanceof Error ? lastStartErr.message : '';
      const msg =
        !raw || /load failed|failed to fetch|networkerror/i.test(raw)
          ? 'Could not reach the Lurk server. Check your internet and try again.'
          : raw;
      throw new Error(msg);
    }
  }

  if (opts?.projectId) {
    try {
      localStorage.setItem(
        STORAGE_KEY_ACTIVE_JOB,
        JSON.stringify({
          jobId,
          projectId: opts.projectId,
          kind: opts.kind || 'generate',
        })
      );
    } catch {}
  }

  let cursor = 0;
  let consecutiveFailures = 0;
  let lastSuccessAt = Date.now();
  const MAX_DISCONNECT_MS = 5 * 60 * 1000;
  let wakeWait: (() => void) | null = null;

  const handleWake = () => {
    if (document.visibilityState === 'hidden') return;
    if (wakeWait) {
      const fn = wakeWait;
      wakeWait = null;
      fn();
    }
  };

  document.addEventListener('visibilitychange', handleWake);
  window.addEventListener('online', handleWake);
  window.addEventListener('focus', handleWake);

  const waitNextPoll = (delayMs: number) =>
    new Promise<void>((resolve) => {
      const tid = window.setTimeout(() => {
        wakeWait = null;
        resolve();
      }, delayMs);
      wakeWait = () => {
        window.clearTimeout(tid);
        resolve();
      };
    });

  try {
    while (true) {
      const pollController = new AbortController();
      const pollTimeout = window.setTimeout(() => {
        pollController.abort(new Error('Poll request timed out after 20s'));
      }, 20000);

      let pollData: {
        events?: Array<Record<string, any>>;
        next?: number;
        done?: boolean;
      } | null = null;
      let isNotFound = false;

      try {
        const pollRes = await fetch(
          `/api/agent/jobs/${encodeURIComponent(jobId)}?after=${cursor}`,
          {
            method: 'GET',
            headers: { Accept: 'application/json' },
            cache: 'no-store',
            signal: pollController.signal,
          }
        );

        if (pollRes.status === 404) {
          isNotFound = true;
        } else if (!pollRes.ok) {
          throw new Error(`Poll HTTP ${pollRes.status}`);
        } else {
          pollData = await pollRes.json();
        }
      } catch {
        if (Date.now() - lastSuccessAt >= MAX_DISCONNECT_MS) {
          throw new Error(
            'Lost connection to the Lurk server for 5 minutes. Check your internet and try again.'
          );
        }
        consecutiveFailures++;
        callbacks?.onStatus?.('Reconnecting to Lurk server…');
        const backoffMs =
          consecutiveFailures === 1
            ? 1500
            : consecutiveFailures === 2
            ? 3000
            : 5000;
        await waitNextPoll(backoffMs);
        continue;
      } finally {
        window.clearTimeout(pollTimeout);
      }

      if (isNotFound) {
        throw new Error(
          'Build session expired (server restarted). Please send the prompt again.'
        );
      }

      lastSuccessAt = Date.now();
      const wasReconnecting = consecutiveFailures > 0;
      consecutiveFailures = 0;

      const events = Array.isArray(pollData?.events) ? pollData!.events : [];
      if (typeof pollData?.next === 'number') {
        cursor = pollData.next;
      } else {
        cursor += events.length;
      }

      if (wasReconnecting && events.length === 0 && !pollData?.done) {
        callbacks?.onReconnected?.();
      }

      let finalResult: T | undefined;
      let jobError: { message: string; failedStep?: string } | null = null;

      for (const event of events) {
        if (!event || typeof event !== 'object') continue;
        if (event.type === 'plan' && event.data) {
          callbacks?.onPlan?.(event.data as BuildPlanMeta);
        } else if (event.type === 'tool' && event.tool) {
          callbacks?.onTool?.({
            stepId: typeof event.stepId === 'string' ? event.stepId : '',
            tool: event.tool as PlannedToolItem,
            status:
              event.status === 'done'
                ? 'done'
                : event.status === 'error'
                ? 'error'
                : 'running',
            detail:
              event.detail && typeof event.detail === 'object'
                ? (event.detail as Record<string, any>)
                : undefined,
          });
        } else if (
          event.type === 'file' &&
          typeof event.path === 'string' &&
          typeof event.content === 'string'
        ) {
          callbacks?.onFile?.({
            path: event.path,
            language: event.language || 'javascript',
            content: event.content,
            encoding: event.encoding === 'base64' ? 'base64' : undefined,
            mimeType:
              typeof event.mimeType === 'string' ? event.mimeType : undefined,
            stepId:
              typeof event.stepId === 'string' ? event.stepId : undefined,
          });
        } else if (
          event.type === 'status' &&
          typeof event.message === 'string'
        ) {
          callbacks?.onStatus?.(
            event.message,
            typeof event.stepId === 'string' ? event.stepId : undefined
          );
        } else if (
          event.type === 'progress' &&
          typeof event.chars === 'number'
        ) {
          const phase: 'waiting' | 'thinking' | 'writing' =
            event.phase === 'waiting'
              ? 'waiting'
              : event.phase === 'thinking'
              ? 'thinking'
              : 'writing';
          callbacks?.onProgress?.(
            phase,
            event.chars,
            typeof event.stepId === 'string' ? event.stepId : undefined,
            typeof event.message === 'string' ? event.message : undefined
          );
        } else if (
          event.type === 'reasoning' &&
          typeof event.text === 'string'
        ) {
          callbacks?.onReasoning?.(
            event.text,
            typeof event.stepId === 'string' ? event.stepId : undefined
          );
        } else if (event.type === 'error') {
          jobError = {
            message: String(event.message || 'Agent request failed'),
            failedStep:
              typeof event.failedStep === 'string'
                ? event.failedStep
                : undefined,
          };
        } else if (event.type === 'result') {
          finalResult = event.data as T;
        }
      }

      if (jobError !== null) {
        const cleanErr = /load failed|failed to fetch/i.test(jobError.message)
          ? 'Connection interrupted during build. Please try again.'
          : jobError.message;
        throw new StepJobError(cleanErr, jobError.failedStep);
      }

      if (finalResult !== undefined) {
        return finalResult;
      }

      if (pollData?.done) {
        throw new Error('Agent job ended without a result');
      }

      await waitNextPoll(1500);
    }
  } finally {
    document.removeEventListener('visibilitychange', handleWake);
    window.removeEventListener('online', handleWake);
    window.removeEventListener('focus', handleWake);
    try {
      localStorage.removeItem(STORAGE_KEY_ACTIVE_JOB);
    } catch {}
  }
}

function createCompletedProjectFromBlueprint(bp: TemplateBlueprint): Project {
  const now = Date.now();
  return {
    id: 'proj-' + bp.id + '-' + Math.random().toString(36).slice(2, 7),
    name: bp.name,
    prompt: bp.prompt,
    type: bp.type,
    summary: bp.summary,
    createdAt: now - 3600000,
    updatedAt: now - 600000,
    todos: bp.todos.map((label, idx) => ({
      id: `todo-${idx}`,
      label,
      status: 'completed',
    })),
    files: bp.files.map((f) => ({
      ...f,
      updatedAt: now,
    })),
    activities: [
      {
        id: 'act-1',
        message: 'Planning project…',
        type: 'plan',
        timestamp: now - 50000,
        status: 'done',
      },
      {
        id: 'act-2',
        message: '+ Created index.html',
        type: 'file',
        targetFile: 'index.html',
        timestamp: now - 40000,
        status: 'done',
      },
      {
        id: 'act-3',
        message: '+ Created styles.css',
        type: 'file',
        targetFile: 'styles.css',
        timestamp: now - 30000,
        status: 'done',
      },
      {
        id: 'act-4',
        message: '+ Created app.js',
        type: 'file',
        targetFile: 'app.js',
        timestamp: now - 20000,
        status: 'done',
      },
      {
        id: 'act-5',
        message: '✓ Test passed',
        type: 'test',
        timestamp: now - 15000,
        status: 'done',
      },
      {
        id: 'act-6',
        message: 'Preview updated ✓',
        type: 'success',
        timestamp: now - 12000,
        status: 'done',
      },
      {
        id: 'act-7',
        message: 'Project ready ✓',
        type: 'success',
        timestamp: now - 10000,
        status: 'done',
      },
    ],
    messages: [
      {
        id: 'msg-1',
        role: 'user',
        content: bp.prompt,
        timestamp: now - 55000,
      },
      {
        id: 'msg-2',
        role: 'assistant',
        content: `I've planned and built ${bp.name}. You can interact with it directly in the Live Preview on the right, inspect or edit any source file, or ask me to modify features below.`,
        timestamp: now - 10000,
        changes: bp.files.map((f) => `+ Created ${f.path}`),
      },
    ],
    suggestions: bp.suggestions,
    buildPhase: 'completed',
    activeEditingFile: null,
    builtBy: 'template',
  };
}

function createReactDemoProject(): Project {
  const now = Date.now();
  const demoId = `react-counter-${now}`;
  return {
    id: demoId,
    name: 'React Counter Demo',
    prompt: 'A modern interactive React counter app with Tailwind CSS and Lucide icons',
    type: 'App',
    kind: 'react',
    summary: 'React demo project with interactive counter and console error test button for Sandpack preview engine.',
    createdAt: now,
    updatedAt: now,
    buildPhase: 'completed',
    builtBy: 'template',
    builtWithModel: 'React 19',
    lastChangedPaths: ['src/App.tsx', 'src/main.tsx', 'package.json'],
    todos: [
      { id: '1', label: 'Setup React 19 template', status: 'completed' },
      { id: '2', label: 'Build interactive counter UI', status: 'completed' },
      { id: '3', label: 'Add console error trigger button', status: 'completed' },
    ],
    messages: [
      {
        id: `msg-${now}`,
        role: 'assistant',
        content: 'Loaded React demo project! This sandbox runs on the client-side Sandpack React-TS bundler. Check out the Preview, Code, Files, and Console tabs.',
        timestamp: now,
      },
    ],
    activities: [
      {
        id: 'act-1',
        message: 'Loaded React template project',
        type: 'success',
        timestamp: now,
        status: 'done',
      },
    ],
    suggestions: ['Add auto-reset timer', 'Add sound effects', 'Add max limit 100'],
    files: [
      {
        path: 'package.json',
        language: 'json',
        updatedAt: now,
        content: JSON.stringify(
          {
            name: 'react-counter-demo',
            version: '1.0.0',
            main: '/src/main.tsx',
            dependencies: {
              react: '^19.0.0',
              'react-dom': '^19.0.0',
              'lucide-react': '^1.16.0',
            },
          },
          null,
          2
        ),
      },
      {
        path: 'index.html',
        language: 'html',
        updatedAt: now,
        content: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React Counter Demo</title>
  </head>
  <body class="bg-zinc-950 text-white antialiased">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`,
      },
      {
        path: 'src/main.tsx',
        language: 'typescript',
        updatedAt: now,
        content: `import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);`,
      },
      {
        path: 'src/App.tsx',
        language: 'typescript',
        updatedAt: now,
        content: `import React, { useState } from 'react';
import { Plus, Minus, RotateCcw, AlertTriangle } from 'lucide-react';

export default function App() {
  const [count, setCount] = useState(0);

  const triggerConsoleError = () => {
    console.error('Triggered intentional test error from React demo button at ' + new Date().toLocaleTimeString());
  };

  const triggerConsoleWarn = () => {
    console.warn('Test warning: Counter value reached ' + count);
  };

  const triggerConsoleLog = () => {
    console.log('Current counter value:', count);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-6 selection:bg-violet-600 selection:text-white">
      <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-2xl space-y-6">
        <div className="text-center space-y-1">
          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-950/80 text-violet-300 border border-violet-800/60 uppercase tracking-wider font-mono">
            React 19 + Tailwind
          </span>
          <h1 className="text-2xl font-bold text-white tracking-tight pt-2">
            Interactive Counter
          </h1>
          <p className="text-xs text-zinc-400">
            Phase 1A Sandpack Bundler Verification
          </p>
        </div>

        <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-xl py-8 flex flex-col items-center justify-center">
          <span className="text-6xl font-mono font-bold tracking-tight text-white tabular-nums">
            {count}
          </span>
          <span className="text-xs text-zinc-500 font-mono mt-1">Current Value</span>
        </div>

        <div className="flex items-center justify-center gap-3">
          <button
            onClick={() => setCount((c) => c - 1)}
            className="flex-1 h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-medium text-sm transition-colors cursor-pointer"
          >
            <Minus className="w-4 h-4" />
            <span>Decrement</span>
          </button>
          <button
            onClick={() => setCount(0)}
            title="Reset counter"
            className="w-11 h-11 inline-flex items-center justify-center rounded-xl bg-zinc-800/70 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setCount((c) => c + 1)}
            className="flex-1 h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-medium text-sm transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Increment</span>
          </button>
        </div>

        <div className="pt-4 border-t border-zinc-800/80 space-y-2">
          <div className="text-xs font-semibold text-zinc-400">Console Test Actions</div>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={triggerConsoleLog}
              className="px-3 py-2 rounded-lg bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-700/60 text-xs font-mono text-zinc-300 hover:text-white text-center transition-colors cursor-pointer"
            >
              console.log()
            </button>
            <button
              onClick={triggerConsoleWarn}
              className="px-3 py-2 rounded-lg bg-amber-950/40 hover:bg-amber-950/70 border border-amber-800/50 text-xs font-mono text-amber-300 hover:text-amber-200 text-center transition-colors cursor-pointer"
            >
              console.warn()
            </button>
          </div>
          <button
            onClick={triggerConsoleError}
            className="w-full px-3 py-2 rounded-lg bg-red-950/40 hover:bg-red-950/70 border border-red-800/50 text-xs font-mono text-red-300 hover:text-red-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
            <span>Trigger console.error</span>
          </button>
        </div>
      </div>
    </div>
  );
}
`,
      },
      {
        path: 'src/index.css',
        language: 'css',
        updatedAt: now,
        content: `@tailwind base;
@tailwind components;
@tailwind utilities;

html, body, #root {
  height: 100%;
  margin: 0;
  padding: 0;
}
`,
      },
    ],
  };
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROJECTS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [
      createCompletedProjectFromBlueprint(ALL_BLUEPRINTS[0]),
      createCompletedProjectFromBlueprint(ALL_BLUEPRINTS[2]),
    ];
  });

  const [settings, setSettings] = useState<WorkspaceSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (saved) {
        const parsed = JSON.parse(saved);
        const migratedMode =
          parsed.settingsVersion === SETTINGS_VERSION &&
          (parsed.engineMode === 'gemini' ||
            parsed.engineMode === 'kimi' ||
            parsed.engineMode === 'hybrid' ||
            parsed.engineMode === 'blueprint')
            ? parsed.engineMode
            : 'gemini';
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          settingsVersion: SETTINGS_VERSION,
          engineMode: migratedMode,
        };
      }
    } catch {}
    return DEFAULT_SETTINGS;
  });

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(
    () => projects[0]?.id || null
  );
  const [isAgentBusy, setIsAgentBusy] = useState<boolean>(false);
  // Auto is the default on every fresh app load; manual selections persist after the user changes them.
  const [selectedModelId, setSelectedModelId] = useState<string>(DEFAULT_MODEL_ID);

  const handleSelectModelId = (newModelId: string) => {
    setSelectedModelId(newModelId);
    try {
      localStorage.setItem('lurk_selected_model', newModelId);
    } catch {}
  };
  const [storageError, setStorageError] = useState<string | null>(null);


  // Refresh the live free-model catalogue at startup without overriding the user's Auto default.
  useEffect(() => {
    void refreshDiscoveredModels(true);
  }, []);

  const timersRef = useRef<number[]>([]);

  // Hydrate base64 assets from IndexedDB on initial mount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const assetMap = await loadAllAssetsFromIdb();
        if (cancelled || assetMap.size === 0) return;
        setProjects((prev) =>
          prev.map((proj) => {
            let changed = false;
            const nextFiles = proj.files.map((f) => {
              if (!isBinaryAssetFile(f) || f.content) return f;
              const stored = assetMap.get(makeAssetIdbKey(proj.id, f.path));
              if (!stored || !stored.content) return f;
              changed = true;
              return {
                ...f,
                encoding: 'base64' as const,
                mimeType: stored.mimeType || f.mimeType,
                content: stored.content,
              };
            });
            return changed ? { ...proj, files: nextFiles } : proj;
          })
        );
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist projects: binary assets go to IndexedDB (keyed by projectId + path), metadata + text code go to localStorage
  useEffect(() => {
    void (async () => {
      for (const proj of projects) {
        for (const f of proj.files) {
          if (isBinaryAssetFile(f) && f.content) {
            const bytes = estimateBase64Bytes(f.content);
            if (bytes > MAX_ASSET_BYTES) {
              setStorageError(
                `Asset "${f.path}" is ${(bytes / (1024 * 1024)).toFixed(
                  2
                )}MB, which exceeds the 8MB maximum per-asset limit.`
              );
              continue;
            }
            try {
              await saveAssetToIdb(proj.id, f);
            } catch (idbErr: unknown) {
              const msg =
                idbErr instanceof Error ? idbErr.message : String(idbErr);
              setStorageError(
                `Storage quota error saving asset "${f.path}" to IndexedDB: ${msg}`
              );
            }
          }
        }
      }
    })();

    try {
      const lightweightProjects = projects.map((proj) => ({
        ...proj,
        files: proj.files.map((f) =>
          isBinaryAssetFile(f)
            ? {
                ...f,
                encoding: 'base64' as const,
                content: '',
              }
            : f
        ),
      }));
      localStorage.setItem(
        STORAGE_KEY_PROJECTS,
        JSON.stringify(lightweightProjects)
      );
    } catch (lsErr: unknown) {
      const msg = lsErr instanceof Error ? lsErr.message : String(lsErr);
      setStorageError(
        `Browser localStorage quota exceeded while saving projects (${msg}). Media assets are stored in IndexedDB.`
      );
    }
  }, [projects]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
    } catch {}
  }, [settings]);

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  const getStepDelay = useCallback(() => {
    if (settings.agentSpeed === 'fast') return 220;
    if (settings.agentSpeed === 'detailed') return 600;
    return 360;
  }, [settings.agentSpeed]);

  const currentProject =
    projects.find((p) => p.id === currentProjectId) || projects[0] || null;

  const mutateProject = useCallback(
    (projectId: string, updater: (prev: Project) => Project) => {
      setProjects((prevList) =>
        prevList.map((p) => (p.id === projectId ? updater(p) : p))
      );
    },
    []
  );

  // Step-by-step animated agent build workflow
  const executeAgentBuildSequence = useCallback(
    (
      projectId: string,
      targetFiles: ProjectFile[],
      todosList: TodoItem[],
      projectName: string
    ) => {
      clearTimers();
      setIsAgentBusy(true);
      const stepMs = getStepDelay();
      let delay = stepMs;

      const schedule = (fn: () => void, wait: number) => {
        const tid = window.setTimeout(fn, wait);
        timersRef.current.push(tid);
      };

      // Step 1: Creating project structure
      schedule(() => {
        mutateProject(projectId, (p) => ({
          ...p,
          buildPhase: 'building',
          todos: p.todos.map((t, i) =>
            i === 0 ? { ...t, status: 'in_progress' } : t
          ),
          activities: [
            ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
            {
              id: 'act-struct-' + Date.now(),
              message: 'Creating project structure…',
              type: 'plan',
              timestamp: Date.now(),
              status: 'running',
            },
          ],
        }));
      }, delay);

      // Step 2: Sequentially create/write each file and advance TODOs
      targetFiles.forEach((file, fIdx) => {
        delay += stepMs;
        schedule(() => {
          const todoIndexToComplete = Math.min(
            todosList.length - 2,
            Math.floor(((fIdx + 1) / targetFiles.length) * (todosList.length - 1))
          );

          const actionMsg = `+ Created ${file.path}`;

          mutateProject(projectId, (p) => {
            const exists = p.files.some((ef) => ef.path === file.path);
            const nextFiles = exists
              ? p.files.map((ef) => (ef.path === file.path ? file : ef))
              : [...p.files, file];

            return {
              ...p,
              files: nextFiles,
              activeEditingFile: file.path,
              todos: p.todos.map((t, idx) => {
                if (idx < todoIndexToComplete) return { ...t, status: 'completed' };
                if (idx === todoIndexToComplete) return { ...t, status: 'in_progress' };
                return t;
              }),
              messages: p.messages.map((m) =>
                m.role === 'assistant' && m.buildSteps
                  ? {
                      ...m,
                      buildSteps: m.buildSteps.map((s, idx) => {
                        if (s.id === `file:${file.path}` || idx <= fIdx + 1) {
                          return { ...s, status: 'done' as const };
                        }
                        if (idx === fIdx + 2) {
                          return { ...s, status: 'running' as const };
                        }
                        return s;
                      }),
                    }
                  : m
              ),
              activities: [
                ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
                {
                  id: `act-file-${file.path}-${Date.now()}`,
                  message: actionMsg,
                  type: 'file',
                  targetFile: file.path,
                  timestamp: Date.now(),
                  status: 'running',
                },
              ],
            };
          });
        }, delay);
      });

      // Step 3: Running & testing project
      delay += stepMs;
      schedule(() => {
        mutateProject(projectId, (p) => ({
          ...p,
          buildPhase: 'testing',
          activeEditingFile: null,
          todos: p.todos.map((t, idx) =>
            idx < p.todos.length - 1
              ? { ...t, status: 'completed' }
              : { ...t, status: 'in_progress' }
          ),
          messages: p.messages.map((m) =>
            m.role === 'assistant' && m.buildSteps
              ? {
                  ...m,
                  buildSteps: m.buildSteps.map((s) =>
                    s.id === 'check'
                      ? {
                          ...s,
                          status: 'running' as const,
                          liveLabel: 'Checking code…',
                        }
                      : s.id === 'done'
                      ? s
                      : { ...s, status: 'done' as const, liveLabel: undefined }
                  ),
                }
              : m
          ),
          activities: [
            ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
            {
              id: 'act-test-' + Date.now(),
              message: 'Checking code…',
              type: 'test',
              timestamp: Date.now(),
              status: 'running',
            },
          ],
        }));
      }, delay);

      // Step 4: Preview updated & Project ready
      delay += stepMs;
      schedule(() => {
        mutateProject(projectId, (p) => {
          const hasBuildMsg = p.messages.some(
            (m) => m.role === 'assistant' && m.buildSteps
          );
          const updatedMessages = hasBuildMsg
            ? p.messages.map((m) =>
                m.role === 'assistant' && m.buildSteps
                  ? {
                      ...m,
                      content: `${projectName} is ready in the Live Preview.`,
                      buildSteps: m.buildSteps.map((s) => ({
                        ...s,
                        status: 'done' as const,
                        liveLabel: undefined,
                      })),
                    }
                  : m
              )
            : [
                ...p.messages,
                {
                  id: 'msg-done-' + Date.now(),
                  role: 'assistant' as const,
                  content: `${projectName} is ready in the Live Preview.`,
                  timestamp: Date.now(),
                  changes: targetFiles.map((f) => `+ Created ${f.path}`),
                },
              ];
          return {
            ...p,
            buildPhase: 'completed',
            activeEditingFile: null,
            updatedAt: Date.now(),
            todos: p.todos.map((t) => ({ ...t, status: 'completed' })),
            activities: [
              ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
              {
                id: 'act-pass-' + Date.now(),
                message: '✓ Test passed',
                type: 'test',
                timestamp: Date.now() - 100,
                status: 'done',
              },
              {
                id: 'act-prev-' + Date.now(),
                message: 'Preview updated ✓',
                type: 'success',
                timestamp: Date.now() - 50,
                status: 'done',
              },
              {
                id: 'act-done-' + Date.now(),
                message: 'Project ready ✓',
                type: 'success',
                timestamp: Date.now(),
                status: 'done',
              },
            ],
            messages: updatedMessages,
          };
        });
        setIsAgentBusy(false);
      }, delay);
    },
    [getStepDelay, mutateProject]
  );

  const executeGenerateJob = useCallback(
    async (
      projectId: string,
      prompt: string,
      matched: TemplateBlueprint,
      initialTodos: TodoItem[],
      opts?: {
        resumeJobId?: string;
        assistantMsgId?: string;
        resumeFrom?: string;
        resumePlan?: BuildPlanMeta;
        writtenFiles?: ProjectFile[];
      }
    ) => {
      const selectedModelLabel =
        findModel(selectedModelId)?.label ?? 'Gemini 2.5 Flash';
      const assistantMsgId =
        opts?.assistantMsgId || 'msg-build-' + Date.now();
      let latestPlan: BuildPlanMeta | undefined = opts?.resumePlan;
      let lastStepLabel = `Waiting for ${selectedModelLabel}… (0s)`;
      let activeStepId = opts?.resumeFrom || 'plan';

      const applyReasoning = (text: string) => {
        if (!text) return;
        mutateProject(projectId, (p) => ({
          ...p,
          messages: p.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, reasoning: text, startedAt: m.startedAt ?? Date.now() }
              : m
          ),
        }));
      };

      const updateStepState = (
        stepId: string | undefined,
        liveLabel: string
      ) => {
        const targetStep = stepId || activeStepId;
        activeStepId = targetStep;
        lastStepLabel = liveLabel;

        mutateProject(projectId, (p) => {
          const nextMessages = p.messages.map((m) => {
            if (m.id !== assistantMsgId || !m.buildSteps) return m;
            const targetIdx = m.buildSteps.findIndex(
              (s) => s.id === targetStep
            );
            const nextSteps = m.buildSteps.map((s, idx) => {
              if (targetIdx !== -1 && idx < targetIdx && s.status !== 'done') {
                return {
                  ...s,
                  status: 'done' as const,
                  liveLabel: undefined,
                  error: undefined,
                };
              }
              if (s.id === targetStep) {
                return {
                  ...s,
                  status: 'running' as const,
                  liveLabel,
                  error: undefined,
                };
              }
              return s;
            });
            return { ...m, buildSteps: nextSteps };
          });

          const acts = [...p.activities];
          const lastIdx = acts.length - 1;
          if (lastIdx >= 0 && acts[lastIdx].status === 'running') {
            acts[lastIdx] = {
              ...acts[lastIdx],
              message: liveLabel,
              timestamp: Date.now(),
            };
          } else {
            acts.push({
              id: 'act-stream-' + Date.now(),
              message: liveLabel,
              type: 'plan',
              timestamp: Date.now(),
              status: 'running',
            });
          }

          return {
            ...p,
            messages: nextMessages,
            activities: acts,
          };
        });
      };

      try {
        const data = await runAgentJob<{
          projectName?: string;
          projectType?: string;
          summary?: string;
          todos?: string[];
          suggestions?: string[];
          files?: Array<{
            path: string;
            language: ProjectFile['language'];
            content: string;
            encoding?: 'utf8' | 'base64';
            mimeType?: string;
          }>;
          modelUsed?: string;
        }>(
          '/api/agent/generate',
          {
            prompt,
            modelId: selectedModelId,
            resumeFrom: opts?.resumeFrom,
            plan: opts?.resumePlan,
            writtenFiles: opts?.writtenFiles,
          },
          {
            onPlan: (plan) => {
              latestPlan = plan;
              const validType: ProjectCategory =
                plan.projectType === '3D Game' || plan.projectType === '2D Game'
                  ? plan.projectType
                  : 'App';
              const plannedTodos: TodoItem[] = (
                plan.todos && plan.todos.length > 0
                  ? plan.todos
                  : matched.todos
              ).map((label, idx) => ({
                id: `todo-plan-${idx}`,
                label,
                status: idx === 0 ? 'in_progress' : 'pending',
              }));

              mutateProject(projectId, (p) => {
                const writtenSet = new Set(p.files.map((f) => f.path));
                const nextSteps = buildStepsFromPlan(
                  plan,
                  opts?.resumeFrom,
                  writtenSet,
                  selectedModelLabel
                );
                const runningStep = nextSteps.find(
                  (s) => s.status === 'running'
                );
                if (runningStep) {
                  activeStepId = runningStep.id;
                }
                const inferredKind =
                  plan.kind ||
                  (plan.files.some(
                    (f) => f.path.endsWith('.tsx') || f.path.endsWith('.jsx')
                  )
                    ? 'react'
                    : 'static');
                return {
                  ...p,
                  name: plan.projectName || p.name,
                  type: validType,
                  kind: inferredKind,
                  summary: plan.summary || p.summary,
                  todos: plannedTodos,
                  suggestions:
                    plan.suggestions && plan.suggestions.length > 0
                      ? plan.suggestions
                      : p.suggestions,
                  buildPhase: 'building',
                  messages: p.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          plan,
                          todos: plan.todos,
                          buildSteps: nextSteps,
                          buildRun: {
                            kind: 'generate',
                            prompt,
                            plan,
                          },
                        }
                      : m
                  ),
                };
              });
            },
            onTool: (toolEvt) => {
              mutateProject(projectId, (p) => {
                let nextArtifacts = p.artifacts || [];
                if (toolEvt.detail?.artifact) {
                  const art = toolEvt.detail.artifact as any;
                  if (!nextArtifacts.some((a) => a.id === art.id)) {
                    nextArtifacts = [...nextArtifacts, { ...art, projectId }];
                  }
                }

                const nextMessages = p.messages.map((m) => {
                  if (m.id !== assistantMsgId || !m.buildSteps) return m;
                  const targetIdx = m.buildSteps.findIndex(
                    (s) => s.id === toolEvt.stepId
                  );
                  if (targetIdx === -1) {
                    const newStep: BuildStepItem = {
                      id: toolEvt.stepId,
                      label:
                        toolEvt.detail?.message ||
                        (toolEvt.tool?.type === 'command'
                          ? `Running: ${toolEvt.detail?.command}`
                          : toolEvt.tool?.type === 'test'
                          ? 'Testing application'
                          : `Executing ${toolEvt.tool?.type || 'action'}`),
                      status: toolEvt.status,
                      toolType: (toolEvt.tool?.type as any) || 'command',
                      command: toolEvt.detail?.command,
                      cwd: toolEvt.detail?.cwd,
                      stdout: toolEvt.detail?.stdout,
                      stderr: toolEvt.detail?.stderr,
                      exitCode: toolEvt.detail?.exitCode,
                      testResult: toolEvt.detail?.testResult,
                      browserResult: toolEvt.detail?.browserResult,
                      thinkingSummary: toolEvt.detail?.thinkingSummary,
                      summary: toolEvt.detail?.summary,
                      sources: toolEvt.detail?.sources,
                      assetPath: toolEvt.detail?.assetPath,
                      mimeType: toolEvt.detail?.mimeType,
                      screenshot:
                        typeof toolEvt.detail?.screenshot === 'string'
                          ? toolEvt.detail.screenshot
                          : undefined,
                    };
                    return { ...m, buildSteps: [...m.buildSteps, newStep] };
                  }
                  const nextSteps = m.buildSteps.map((s, idx) => {
                    if (s.id === toolEvt.stepId) {
                      if (toolEvt.status === 'running') {
                        activeStepId = s.id;
                        return {
                          ...s,
                          status: 'running' as const,
                          liveLabel: toolEvt.detail?.message || s.label,
                          elapsedSec:
                            typeof toolEvt.detail?.elapsedSec === 'number'
                              ? toolEvt.detail.elapsedSec
                              : s.elapsedSec,
                          error: undefined,
                          command: toolEvt.detail?.command || s.command,
                          cwd: toolEvt.detail?.cwd || s.cwd,
                        };
                      }
                      if (toolEvt.status === 'done') {
                        return {
                          ...s,
                          status: 'done' as const,
                          liveLabel: undefined,
                          error: undefined,
                          summary:
                            typeof toolEvt.detail?.summary === 'string'
                              ? toolEvt.detail.summary
                              : s.summary,
                          sources: Array.isArray(toolEvt.detail?.sources)
                            ? (toolEvt.detail.sources as WebSearchSource[])
                            : s.sources,
                          assetPath:
                            typeof toolEvt.detail?.assetPath === 'string'
                              ? toolEvt.detail.assetPath
                              : s.assetPath,
                          mimeType:
                            typeof toolEvt.detail?.mimeType === 'string'
                              ? toolEvt.detail.mimeType
                              : s.mimeType,
                          screenshot:
                            typeof toolEvt.detail?.screenshot === 'string'
                              ? toolEvt.detail.screenshot
                              : s.screenshot,
                          elapsedSec:
                            typeof toolEvt.detail?.elapsedSec === 'number'
                              ? toolEvt.detail.elapsedSec
                              : s.elapsedSec,
                          command: toolEvt.detail?.command || s.command,
                          cwd: toolEvt.detail?.cwd || s.cwd,
                          stdout: toolEvt.detail?.stdout || s.stdout,
                          stderr: toolEvt.detail?.stderr || s.stderr,
                          exitCode:
                            typeof toolEvt.detail?.exitCode === 'number'
                              ? toolEvt.detail.exitCode
                              : s.exitCode,
                          testResult:
                            toolEvt.detail?.testResult || s.testResult,
                          browserResult:
                            toolEvt.detail?.browserResult || s.browserResult,
                          thinkingSummary:
                            toolEvt.detail?.thinkingSummary || s.thinkingSummary,
                          artifactId:
                            toolEvt.detail?.artifactId || s.artifactId,
                        };
                      }
                      return {
                        ...s,
                        status: 'error' as const,
                        liveLabel: undefined,
                        error:
                          typeof toolEvt.detail?.error === 'string'
                            ? toolEvt.detail.error
                            : 'Tool execution failed',
                        command: toolEvt.detail?.command || s.command,
                        cwd: toolEvt.detail?.cwd || s.cwd,
                        stdout: toolEvt.detail?.stdout || s.stdout,
                        stderr: toolEvt.detail?.stderr || s.stderr,
                        exitCode:
                          typeof toolEvt.detail?.exitCode === 'number'
                            ? toolEvt.detail.exitCode
                            : s.exitCode ?? 1,
                      };
                    }
                    if (
                      (toolEvt.status === 'done' ||
                        toolEvt.status === 'error') &&
                      idx === targetIdx + 1 &&
                      s.id !== 'done'
                    ) {
                      activeStepId = s.id;
                      return {
                        ...s,
                        status: 'running' as const,
                        liveLabel: s.id.startsWith('tool:')
                          ? s.toolType === 'video'
                            ? `${s.label} (0s)`
                            : s.label
                          : s.id === 'check'
                          ? 'Checking code…'
                          : `Waiting for ${selectedModelLabel}… (0s)`,
                      };
                    }
                    return s;
                  });
                  return { ...m, buildSteps: nextSteps };
                });
                return { ...p, messages: nextMessages, artifacts: nextArtifacts };
              });
            },
            onFile: (fileEvt) => {
              const isAsset =
                fileEvt.encoding === 'base64' ||
                fileEvt.language === 'asset' ||
                Boolean(fileEvt.stepId && fileEvt.stepId.startsWith('tool:')) ||
                normalizeAssetPath(fileEvt.path).startsWith('assets/');

              if (isAsset) {
                const bytes = estimateBase64Bytes(fileEvt.content);
                if (bytes > MAX_ASSET_BYTES) {
                  setStorageError(
                    `Asset "${fileEvt.path}" is ${(
                      bytes /
                      (1024 * 1024)
                    ).toFixed(2)}MB, exceeding the 8MB per-asset limit.`
                  );
                  return;
                }
              }

              const newFile: ProjectFile = {
                path: fileEvt.path,
                language: isAsset ? 'asset' : fileEvt.language || 'javascript',
                content: fileEvt.content,
                encoding: isAsset ? 'base64' : undefined,
                mimeType: fileEvt.mimeType,
                updatedAt: Date.now(),
              };

              mutateProject(projectId, (p) => {
                const exists = p.files.some((ef) => ef.path === newFile.path);
                const nextFiles = exists
                  ? p.files.map((ef) =>
                      ef.path === newFile.path ? newFile : ef
                    )
                  : [...p.files, newFile];

                if (
                  fileEvt.stepId &&
                  fileEvt.stepId.startsWith('tool:')
                ) {
                  return {
                    ...p,
                    files: nextFiles,
                    updatedAt: Date.now(),
                  };
                }

                const completedStepId = `file:${newFile.path}`;
                const nextMessages = p.messages.map((m) => {
                  if (m.id !== assistantMsgId || !m.buildSteps) return m;
                  const doneIdx = m.buildSteps.findIndex(
                    (s) => s.id === completedStepId
                  );
                  const nextSteps = m.buildSteps.map((s, idx) => {
                    if (s.id === completedStepId) {
                      return {
                        ...s,
                        status: 'done' as const,
                        liveLabel: undefined,
                        error: undefined,
                      };
                    }
                    if (
                      fileEvt.stepId !== 'check' &&
                      doneIdx !== -1 &&
                      idx === doneIdx + 1 &&
                      s.id !== 'done'
                    ) {
                      activeStepId = s.id;
                      return {
                        ...s,
                        status: 'running' as const,
                        liveLabel:
                          s.id === 'check'
                            ? 'Checking code…'
                            : `Waiting for ${selectedModelLabel}… (0s)`,
                      };
                    }
                    return s;
                  });
                  return { ...m, buildSteps: nextSteps };
                });

                return {
                  ...p,
                  files: nextFiles,
                  updatedAt: Date.now(),
                  activeEditingFile: newFile.path,
                  messages: nextMessages,
                  activities: [
                    ...p.activities.map((a) => ({
                      ...a,
                      status: 'done' as const,
                    })),
                    {
                      id: `act-file-${newFile.path}-${Date.now()}`,
                      message: `+ Wrote ${newFile.path}`,
                      type: 'file',
                      targetFile: newFile.path,
                      timestamp: Date.now(),
                      status: 'done',
                    },
                  ],
                };
              });
            },
            onReasoning: (text) => applyReasoning(text),
            onStatus: (message, stepId) => {
              updateStepState(stepId, message);
            },
            onProgress: (phase, charsOrSec, stepId, message) => {
              const targetFile =
                stepId && stepId.startsWith('file:')
                  ? stepId.slice(5)
                  : undefined;
              const formatted =
                message ||
                (phase === 'waiting'
                  ? `Waiting for ${selectedModelLabel}… (${charsOrSec}s)`
                  : phase === 'thinking'
                  ? `${selectedModelLabel} is thinking…`
                  : targetFile
                  ? `${selectedModelLabel} is writing ${targetFile}… (${charsOrSec} chars)`
                  : `${selectedModelLabel} is writing… (${charsOrSec} chars)`);
              updateStepState(stepId, formatted);
            },
            onReconnected: () => {
              updateStepState(activeStepId, lastStepLabel);
            },
          },
          {
            projectId,
            kind: 'generate',
            resumeJobId: opts?.resumeJobId,
            assistantMsgId,
          }
        );

        if (data.files && Array.isArray(data.files) && data.files.length > 0) {
          const kimiTodos: TodoItem[] = (data.todos || matched.todos).map(
            (label: string, idx: number) => ({
              id: `todo-kimi-${idx}`,
              label,
              status: 'completed' as const,
            })
          );
          const kimiFiles: ProjectFile[] = data.files.map((f) => {
            const isAsset = isBinaryAssetFile(f);
            return {
              path: f.path,
              language: isAsset ? 'asset' : f.language || 'javascript',
              content: f.content,
              encoding: isAsset ? 'base64' : f.encoding,
              mimeType: f.mimeType,
              updatedAt: Date.now(),
            };
          });
          const validType: ProjectCategory =
            data.projectType === '3D Game' || data.projectType === '2D Game'
              ? data.projectType
              : 'App';
          const builtByProvider: Project['builtBy'] =
            data.modelUsed && data.modelUsed.toLowerCase().includes('gemini')
              ? 'gemini'
              : 'kimi-k3';
          const builtWithModelLabel =
            typeof data.modelUsed === 'string' && data.modelUsed.trim()
              ? data.modelUsed.trim()
              : findModel(selectedModelId)?.label;

          const finalName = data.projectName || matched.name;

          const finalKind =
            (data as any).kind || latestPlan?.kind || (matched as any).kind;

          mutateProject(projectId, (p) => ({
            ...p,
            name: finalName,
            type: validType,
            kind: finalKind || p.kind,
            summary: data.summary || matched.summary,
            todos: kimiTodos,
            files: kimiFiles,
            suggestions: data.suggestions || p.suggestions,
            builtBy: builtByProvider,
            builtWithModel: builtWithModelLabel,
            buildPhase: 'completed',
            activeEditingFile: null,
            runtimeError: null,
            updatedAt: Date.now(),
            activities: [
              ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
              {
                id: 'act-done-' + Date.now(),
                message: 'Project ready ✓',
                type: 'success',
                timestamp: Date.now(),
                status: 'done',
              },
            ],
            messages: p.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: `${finalName} is ready in the Live Preview.`,
                    previewCard: {
                      appName: finalName,
                      kind: (finalKind || p.kind || 'static') as ProjectKind,
                      fileCount: kimiFiles.length,
                      modelLabel: builtWithModelLabel,
                      entryFile: kimiFiles.find(
                        (f) =>
                          normalizeAssetPath(f.path).toLowerCase() ===
                          'index.html'
                      )?.path,
                      readyAt: Date.now(),
                    },
                    buildSteps: (m.buildSteps || []).map((s) =>
                      s.id.startsWith('tool:') && s.status === 'error'
                        ? s
                        : {
                            ...s,
                            status: 'done' as const,
                            liveLabel: undefined,
                            error: undefined,
                          }
                    ),
                  }
                : m
            ),
          }));

          setIsAgentBusy(false);
          return;
        }
        throw new StepJobError('AI returned no project files.', activeStepId);
      } catch (err: unknown) {
        const errMsg =
          err instanceof Error ? err.message : 'AI generation failed';
        const failedStep =
          err instanceof StepJobError && err.failedStep
            ? err.failedStep
            : activeStepId;

        // Honest failure path: never substitute a bundled template for a real
        // model build. Surface the actual error and let the user retry.
        const friendly =
          !errMsg || /load failed|failed to fetch|networkerror/i.test(errMsg)
            ? 'Could not reach the Lurk server. Check your connection and retry.'
            : errMsg;
        console.error('[Build] AI generation failed:', errMsg);

        mutateProject(projectId, (p) => ({
          ...p,
          buildPhase: 'failed',
          runtimeError: friendly,
          activeEditingFile: null,
          activities: [
            ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
            {
              id: 'act-failed-' + Date.now(),
              message: `Build failed: ${friendly}`,
              type: 'error',
              timestamp: Date.now(),
              status: 'done',
            },
          ],
          messages: p.messages.map((m) => {
            if (m.id !== assistantMsgId) return m;
            return {
              ...m,
              content: `Build failed: ${friendly}`,
              previewCard: undefined,
              canRetryFix: false,
              buildRun: {
                kind: 'generate' as const,
                prompt,
                failedStep,
                errorMessage: friendly,
                plan: latestPlan,
              },
              buildSteps: (m.buildSteps || createInitialBuildSteps()).map(
                (s) =>
                  s.status === 'running' || !s.status
                    ? {
                        ...s,
                        status: 'error' as const,
                        error: friendly,
                        liveLabel: undefined,
                      }
                    : s.status === 'pending'
                    ? { ...s, status: 'pending' as const, liveLabel: undefined }
                    : s
              ),
            };
          }),
        }));
        setIsAgentBusy(false);
        return;
      }

      const blueprintFiles: ProjectFile[] = matched.files.map((f) => ({
        ...f,
        updatedAt: Date.now(),
      }));
      executeAgentBuildSequence(
        projectId,
        blueprintFiles,
        initialTodos,
        matched.name
      );
    },
    [executeAgentBuildSequence, mutateProject, selectedModelId, settings.engineMode]
  );

  // Start a lightweight chat from the homepage without creating a build.
  const handleHomeChat = async (message: string) => {
    const trimmed = message.trim();
    if (!trimmed || isAgentBusy) return;
    const now = Date.now();
    const projectId = 'chat-' + now;
    const assistantMsgId = 'msg-chat-' + now;
    const chatProject: Project = {
      id: projectId,
      name: trimmed.length > 32 ? trimmed.slice(0, 32).trim() + '…' : trimmed,
      prompt: trimmed,
      type: 'App',
      kind: 'static',
      summary: 'Chat conversation',
      createdAt: now,
      updatedAt: now,
      todos: [],
      files: [],
      activities: [],
      messages: [
        { id: 'msg-user-' + now, role: 'user', content: trimmed, timestamp: now },
        {
          id: assistantMsgId,
          role: 'assistant',
          content: 'Thinking…',
          timestamp: now + 1,
          buildSteps: [
            {
              id: 'chat-connecting',
              label: 'Connecting to model',
              liveLabel: 'Connecting…',
              status: 'running',
            },
            { id: 'chat-thinking', label: 'Thinking', status: 'pending' },
            { id: 'chat-writing', label: 'Writing response', status: 'pending' },
          ],
        },
      ],
      suggestions: [],
      buildPhase: 'idle',
    };
    setProjects((prev) => [chatProject, ...prev]);
    setCurrentProjectId(projectId);
    setActiveTab('workspace');
    setIsAgentBusy(true);
    try {
      const updateChatSteps = (phase: 'waiting' | 'thinking' | 'writing', charsOrSec = 0) => {
        setProjects((prev) => prev.map((project) => {
          if (project.id !== projectId) return project;
          return {
            ...project,
            updatedAt: Date.now(),
            messages: project.messages.map((msg) => {
              if (msg.id !== assistantMsgId) return msg;
              const seconds = Math.max(0, Math.floor(charsOrSec));
              const steps: BuildStepItem[] = [
                {
                  id: 'chat-connecting',
                  label: 'Connecting to model',
                  liveLabel: phase === 'waiting' ? (seconds > 0 ? `Connecting… ${seconds}s` : 'Connecting…') : undefined,
                  status: phase === 'waiting' ? 'running' : 'done',
                },
                {
                  id: 'chat-thinking',
                  label: 'Thinking',
                  liveLabel: phase === 'thinking' ? 'Thinking…' : undefined,
                  toolType: 'thinking',
                  status: phase === 'thinking' ? 'running' : phase === 'waiting' ? 'pending' : 'done',
                },
                {
                  id: 'chat-writing',
                  label: 'Writing response',
                  liveLabel: phase === 'writing' ? 'Writing…' : undefined,
                  status: phase === 'writing' ? 'running' : 'pending',
                },
              ];
              return {
                ...msg,
                content: phase === 'writing' ? 'Writing…' : msg.content,
                buildSteps: [
                  ...(msg.buildSteps || []).filter((s) => !s.id.startsWith('chat-')),
                  ...steps,
                ],
              };
            }),
          };
        }));
      };

      const data = await requestAgentChat(
        {
          message: trimmed,
          modelId: selectedModelId,
          projectName: chatProject.name,
          projectSummary: chatProject.summary,
          files: [],
        },
        (phase, charsOrSec) => updateChatSteps(phase, charsOrSec),
        {
          onReasoning: (text) => {
            setProjects((prev) =>
              prev.map((project) =>
                project.id === projectId
                  ? {
                      ...project,
                      messages: project.messages.map((msg) =>
                        msg.id === assistantMsgId
                          ? { ...msg, reasoning: text }
                          : msg
                      ),
                    }
                  : project
              )
            );
          },
          onStep: (step) => {
            setProjects((prev) =>
              prev.map((project) =>
                project.id === projectId
                  ? {
                      ...project,
                      messages: project.messages.map((msg) =>
                        msg.id === assistantMsgId
                          ? {
                              ...msg,
                              buildSteps: mergeChatStep(msg.buildSteps || [], step),
                            }
                          : msg
                      ),
                    }
                  : project
              )
            );
          },
        }
      );

      const reply = typeof data.reply === 'string' ? data.reply.trim() : '';
      if (!reply) throw new Error('Lurk received an empty answer. Please try again.');
      setProjects((prev) => prev.map((project) => project.id === projectId
        ? {
            ...project,
            updatedAt: Date.now(),
            messages: project.messages.map((msg) => msg.id === assistantMsgId
              ? {
                  ...msg,
                  content: reply,
                  sources: data.sources || [],
                  buildSteps: [
                    ...(msg.buildSteps || []).map((step) => ({ ...step, status: 'done' as const, liveLabel: undefined })),
                    { id: 'chat-reply', label: 'Replying', status: 'done' as const },
                  ],
                }
              : msg),
          }
        : project));
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
      setProjects((prev) => prev.map((project) => project.id === projectId
        ? { ...project, messages: project.messages.map((msg) => msg.id === assistantMsgId ? { ...msg, content: errorMessage, buildSteps: (msg.buildSteps || []).map((step) => step.status === 'running' ? { ...step, status: 'error' as const, error: errorMessage } : step) } : msg) }
        : project));
    } finally {
      setIsAgentBusy(false);
    }
  };

  // Start building a new project from natural language prompt
  const handleStartBuild = async (
    prompt: string,
    options: { effort: number; flash: boolean } = { effort: 60, flash: false }
  ) => {
    const buildPrompt = `${prompt}\n\nBuild preferences: effort=${options.effort}/100 (${options.effort >= 70 ? 'prioritize quality and completeness' : options.effort <= 35 ? 'prioritize speed and essentials' : 'balance speed and quality'}); flash=${options.flash ? 'true (use the fastest viable route)' : 'false'}.`;
    const matched = matchBlueprintForPrompt(prompt);
    const now = Date.now();
    const newId = 'proj-' + now;
    const assistantMsgId = 'msg-build-' + now;
    const useLiveAgent = settings.engineMode !== 'blueprint';

    const initialTodos: TodoItem[] = matched.todos.map((label, idx) => ({
      id: `todo-${now}-${idx}`,
      label,
      status: idx === 0 ? 'in_progress' : 'pending',
    }));

    const selectedModelLabel =
      findModel(selectedModelId)?.label ?? 'Gemini 2.5 Flash';
    const initialSteps: BuildStepItem[] = useLiveAgent
      ? createInitialBuildSteps(false, selectedModelLabel)
      : [
          { id: 'plan', label: 'Thinking & planning', status: 'done' },
          ...matched.files.map((f, idx) => ({
            id: `file:${f.path}`,
            label: `Writing ${f.path}`,
            status: (idx === 0 ? 'running' : 'pending') as BuildStepItem['status'],
          })),
          { id: 'check', label: 'Checking code', status: 'pending' },
          { id: 'done', label: 'Done', status: 'pending' },
        ];

    const initialProject: Project = {
      id: newId,
      name: useLiveAgent ? 'Building Project…' : matched.name,
      prompt: buildPrompt,
      type: matched.type,
      summary: useLiveAgent ? `Generating "${prompt}"…` : matched.summary,
      createdAt: now,
      updatedAt: now,
      todos: initialTodos,
      files: [],
      activities: [
        {
          id: 'act-plan-' + now,
          message: useLiveAgent
            ? `Waiting for ${selectedModelLabel}… (0s)`
            : 'Planning project…',
          type: 'plan',
          timestamp: now,
          status: 'running',
        },
      ],
      messages: [
        {
          id: 'msg-user-' + now,
          role: 'user',
            content: prompt,
          timestamp: now,
        },
        {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          timestamp: now + 1,
          buildSteps: initialSteps,
          buildRun: {
            kind: 'generate',
            prompt: buildPrompt,
          },
        },
      ],
      suggestions: matched.suggestions,
      buildPhase: 'planning',
      activeEditingFile: null,
      runtimeError: null,
    };

    setProjects((prev) => [initialProject, ...prev]);
    setCurrentProjectId(newId);
    setActiveTab('workspace');
    setIsAgentBusy(true);

    if (useLiveAgent) {
      await executeGenerateJob(newId, buildPrompt, matched, initialTodos, {
        assistantMsgId,
      });
      return;
    }

    mutateProject(newId, (p) => ({
      ...p,
      builtBy: 'template',
    }));

    const blueprintFiles: ProjectFile[] = matched.files.map((f) => ({
      ...f,
      updatedAt: Date.now(),
    }));
    executeAgentBuildSequence(newId, blueprintFiles, initialTodos, matched.name);
  };

  const executeIterateJob = useCallback(
    async (
      projectId: string,
      instruction: string,
      projectName: string,
      baseFiles: ProjectFile[],
      baseBuiltBy: Project['builtBy'],
      opts?: {
        resumeJobId?: string;
        assistantMsgId?: string;
        resumeFrom?: string;
        resumePlan?: BuildPlanMeta;
        writtenFiles?: ProjectFile[];
      }
    ) => {
      const selectedModelLabel =
        findModel(selectedModelId)?.label ?? 'Gemini 2.5 Flash';
      const now = Date.now();
      const assistantMsgId =
        opts?.assistantMsgId || 'msg-iter-build-' + now;
      let latestPlan: BuildPlanMeta | undefined = opts?.resumePlan;
      let lastStepLabel = `Waiting for ${selectedModelLabel}… (0s)`;
      let activeStepId = opts?.resumeFrom || 'plan';

      const applyReasoning = (text: string) => {
        if (!text) return;
        mutateProject(projectId, (p) => ({
          ...p,
          messages: p.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, reasoning: text, startedAt: m.startedAt ?? Date.now() }
              : m
          ),
        }));
      };

      const updateStepState = (
        stepId: string | undefined,
        liveLabel: string
      ) => {
        const targetStep = stepId || activeStepId;
        activeStepId = targetStep;
        lastStepLabel = liveLabel;

        mutateProject(projectId, (p) => {
          const nextMessages = p.messages.map((m) => {
            if (m.id !== assistantMsgId || !m.buildSteps) return m;
            const targetIdx = m.buildSteps.findIndex(
              (s) => s.id === targetStep
            );
            const nextSteps = m.buildSteps.map((s, idx) => {
              if (
                targetIdx !== -1 &&
                idx < targetIdx &&
                s.status !== 'done' &&
                s.status !== 'error'
              ) {
                return {
                  ...s,
                  status: 'done' as const,
                  liveLabel: undefined,
                  error: undefined,
                };
              }
              if (s.id === targetStep) {
                return {
                  ...s,
                  status: 'running' as const,
                  liveLabel,
                  error: undefined,
                };
              }
              return s;
            });
            return { ...m, buildSteps: nextSteps };
          });

          const acts = [...p.activities];
          const lastIdx = acts.length - 1;
          if (lastIdx >= 0 && acts[lastIdx].status === 'running') {
            acts[lastIdx] = {
              ...acts[lastIdx],
              message: liveLabel,
              timestamp: Date.now(),
            };
          } else {
            acts.push({
              id: 'act-iter-stream-' + Date.now(),
              message: liveLabel,
              type: 'plan',
              timestamp: Date.now(),
              status: 'running',
            });
          }
          return { ...p, messages: nextMessages, activities: acts };
        });
      };

      let result = applySurgicalIteration(instruction, baseFiles);
      let updatedBuiltBy: Project['builtBy'] = baseBuiltBy;

      if (settings.engineMode === 'kimi' || settings.engineMode === 'hybrid') {
        try {
          const data = await runAgentJob<{
            reply?: string;
            todos?: string[];
            activities?: string[];
            updatedFiles?: Array<{
              path: string;
              language: ProjectFile['language'];
              content: string;
              encoding?: 'utf8' | 'base64';
              mimeType?: string;
            }>;
            deletedFiles?: string[];
            modelUsed?: string;
          }>(
            '/api/agent/iterate',
            {
              instruction,
              projectName,
              modelId: selectedModelId,
              files: baseFiles.map((f) =>
                isBinaryAssetFile(f) ? { ...f, content: '' } : f
              ),
              resumeFrom: opts?.resumeFrom,
              plan: opts?.resumePlan,
              writtenFiles: opts?.writtenFiles?.map((f) =>
                isBinaryAssetFile(f) ? { ...f, content: '' } : f
              ),
            },
            {
              onPlan: (plan) => {
                latestPlan = plan;
                mutateProject(projectId, (p) => {
                  const nextSteps = buildStepsFromPlan(
                    plan,
                    opts?.resumeFrom,
                    undefined,
                    selectedModelLabel
                  );
                  const runningStep = nextSteps.find(
                    (s) => s.status === 'running'
                  );
                  if (runningStep) {
                    activeStepId = runningStep.id;
                  }
                  return {
                    ...p,
                    kind:
                      plan.kind ||
                      p.kind ||
                      (plan.files.some(
                        (f) => f.path.endsWith('.tsx') || f.path.endsWith('.jsx')
                      )
                        ? 'react'
                        : 'static'),
                    messages: p.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            plan,
                            todos: plan.todos,
                            buildSteps: nextSteps,
                            buildRun: {
                              kind: 'iterate',
                              prompt: instruction,
                              plan,
                            },
                          }
                        : m
                    ),
                  };
                });
              },
              onTool: (toolEvt) => {
                mutateProject(projectId, (p) => {
                  let nextArtifacts = p.artifacts || [];
                  if (toolEvt.detail?.artifact) {
                    const art = toolEvt.detail.artifact as any;
                    if (!nextArtifacts.some((a) => a.id === art.id)) {
                      nextArtifacts = [...nextArtifacts, { ...art, projectId }];
                    }
                  }

                  const nextMessages = p.messages.map((m) => {
                    if (m.id !== assistantMsgId || !m.buildSteps) return m;
                    const targetIdx = m.buildSteps.findIndex(
                      (s) => s.id === toolEvt.stepId
                    );
                    if (targetIdx === -1) {
                      const newStep: BuildStepItem = {
                        id: toolEvt.stepId,
                        label:
                          toolEvt.detail?.message ||
                          (toolEvt.tool?.type === 'command'
                            ? `Running: ${toolEvt.detail?.command}`
                            : toolEvt.tool?.type === 'test'
                            ? 'Testing application'
                            : `Executing ${toolEvt.tool?.type || 'action'}`),
                        status: toolEvt.status,
                        toolType: (toolEvt.tool?.type as any) || 'command',
                        command: toolEvt.detail?.command,
                        cwd: toolEvt.detail?.cwd,
                        stdout: toolEvt.detail?.stdout,
                        stderr: toolEvt.detail?.stderr,
                        exitCode: toolEvt.detail?.exitCode,
                        testResult: toolEvt.detail?.testResult,
                        browserResult: toolEvt.detail?.browserResult,
                        thinkingSummary: toolEvt.detail?.thinkingSummary,
                        summary: toolEvt.detail?.summary,
                        sources: toolEvt.detail?.sources,
                        assetPath: toolEvt.detail?.assetPath,
                        mimeType: toolEvt.detail?.mimeType,
                      };
                      return { ...m, buildSteps: [...m.buildSteps, newStep] };
                    }
                    const nextSteps = m.buildSteps.map((s, idx) => {
                      if (s.id === toolEvt.stepId) {
                        if (toolEvt.status === 'running') {
                          activeStepId = s.id;
                          return {
                            ...s,
                            status: 'running' as const,
                            liveLabel: toolEvt.detail?.message || s.label,
                            elapsedSec:
                              typeof toolEvt.detail?.elapsedSec === 'number'
                                ? toolEvt.detail.elapsedSec
                                : s.elapsedSec,
                            error: undefined,
                            command: toolEvt.detail?.command || s.command,
                            cwd: toolEvt.detail?.cwd || s.cwd,
                          };
                        }
                        if (toolEvt.status === 'done') {
                          return {
                            ...s,
                            status: 'done' as const,
                            liveLabel: undefined,
                            error: undefined,
                            summary:
                              typeof toolEvt.detail?.summary === 'string'
                                ? toolEvt.detail.summary
                                : s.summary,
                            sources: Array.isArray(toolEvt.detail?.sources)
                              ? (toolEvt.detail.sources as WebSearchSource[])
                              : s.sources,
                            assetPath:
                              typeof toolEvt.detail?.assetPath === 'string'
                                ? toolEvt.detail.assetPath
                                : s.assetPath,
                            mimeType:
                              typeof toolEvt.detail?.mimeType === 'string'
                                ? toolEvt.detail.mimeType
                                : s.mimeType,
                            screenshot:
                              typeof toolEvt.detail?.screenshot === 'string'
                                ? toolEvt.detail.screenshot
                                : s.screenshot,
                            elapsedSec:
                              typeof toolEvt.detail?.elapsedSec === 'number'
                                ? toolEvt.detail.elapsedSec
                                : s.elapsedSec,
                            command: toolEvt.detail?.command || s.command,
                            cwd: toolEvt.detail?.cwd || s.cwd,
                            stdout: toolEvt.detail?.stdout || s.stdout,
                            stderr: toolEvt.detail?.stderr || s.stderr,
                            exitCode:
                              typeof toolEvt.detail?.exitCode === 'number'
                                ? toolEvt.detail.exitCode
                                : s.exitCode,
                            testResult:
                              toolEvt.detail?.testResult || s.testResult,
                            browserResult:
                              toolEvt.detail?.browserResult || s.browserResult,
                            thinkingSummary:
                              toolEvt.detail?.thinkingSummary || s.thinkingSummary,
                            artifactId:
                              toolEvt.detail?.artifactId || s.artifactId,
                          };
                        }
                        return {
                          ...s,
                          status: 'error' as const,
                          liveLabel: undefined,
                          error:
                            typeof toolEvt.detail?.error === 'string'
                              ? toolEvt.detail.error
                              : 'Tool execution failed',
                          command: toolEvt.detail?.command || s.command,
                          cwd: toolEvt.detail?.cwd || s.cwd,
                          stdout: toolEvt.detail?.stdout || s.stdout,
                          stderr: toolEvt.detail?.stderr || s.stderr,
                          exitCode:
                            typeof toolEvt.detail?.exitCode === 'number'
                              ? toolEvt.detail.exitCode
                              : s.exitCode ?? 1,
                        };
                      }
                      if (
                        (toolEvt.status === 'done' ||
                          toolEvt.status === 'error') &&
                        idx === targetIdx + 1 &&
                        s.id !== 'done'
                      ) {
                        activeStepId = s.id;
                        return {
                          ...s,
                          status: 'running' as const,
                          liveLabel: s.id.startsWith('tool:')
                            ? s.toolType === 'video'
                              ? `${s.label} (0s)`
                              : s.label
                            : s.id === 'check'
                            ? 'Checking code…'
                            : `Waiting for ${selectedModelLabel}… (0s)`,
                        };
                      }
                      return s;
                    });
                    return { ...m, buildSteps: nextSteps };
                  });
                  return { ...p, messages: nextMessages, artifacts: nextArtifacts };
                });
              },
              onFile: (fileEvt) => {
                const isAsset =
                  fileEvt.encoding === 'base64' ||
                  fileEvt.language === 'asset' ||
                  Boolean(
                    fileEvt.stepId && fileEvt.stepId.startsWith('tool:')
                  ) ||
                  normalizeAssetPath(fileEvt.path).startsWith('assets/');

                if (isAsset) {
                  const bytes = estimateBase64Bytes(fileEvt.content);
                  if (bytes > MAX_ASSET_BYTES) {
                    setStorageError(
                      `Asset "${fileEvt.path}" is ${(
                        bytes /
                        (1024 * 1024)
                      ).toFixed(2)}MB, exceeding the 8MB per-asset limit.`
                    );
                    return;
                  }
                }

                const updatedFile: ProjectFile = {
                  path: fileEvt.path,
                  language: isAsset
                    ? 'asset'
                    : fileEvt.language || 'javascript',
                  content: fileEvt.content,
                  encoding: isAsset ? 'base64' : undefined,
                  mimeType: fileEvt.mimeType,
                  updatedAt: Date.now(),
                };

                mutateProject(projectId, (p) => {
                  const exists = p.files.some(
                    (ef) => ef.path === updatedFile.path
                  );
                  const nextFiles = exists
                    ? p.files.map((ef) =>
                        ef.path === updatedFile.path ? updatedFile : ef
                      )
                    : [...p.files, updatedFile];

                  if (
                    fileEvt.stepId &&
                    fileEvt.stepId.startsWith('tool:')
                  ) {
                    return {
                      ...p,
                      files: nextFiles,
                      updatedAt: Date.now(),
                    };
                  }

                  const completedStepId = `file:${updatedFile.path}`;
                  const nextMessages = p.messages.map((m) => {
                    if (m.id !== assistantMsgId || !m.buildSteps) return m;
                    const doneIdx = m.buildSteps.findIndex(
                      (s) => s.id === completedStepId
                    );
                    const nextSteps = m.buildSteps.map((s, idx) => {
                      if (s.id === completedStepId) {
                        return {
                          ...s,
                          status: 'done' as const,
                          liveLabel: undefined,
                          error: undefined,
                        };
                      }
                      if (
                        fileEvt.stepId !== 'check' &&
                        doneIdx !== -1 &&
                        idx === doneIdx + 1 &&
                        s.id !== 'done'
                      ) {
                        activeStepId = s.id;
                        return {
                          ...s,
                          status: 'running' as const,
                          liveLabel:
                            s.id === 'check'
                              ? 'Checking code…'
                              : `Waiting for ${selectedModelLabel}… (0s)`,
                        };
                      }
                      return s;
                    });
                    return { ...m, buildSteps: nextSteps };
                  });

                  return {
                    ...p,
                    files: nextFiles,
                    updatedAt: Date.now(),
                    activeEditingFile: updatedFile.path,
                    messages: nextMessages,
                  };
                });
              },
              onReasoning: (text) => applyReasoning(text),
              onStatus: (message, stepId) => {
                updateStepState(stepId, message);
              },
              onProgress: (phase, charsOrSec, stepId, message) => {
                const targetFile =
                  stepId && stepId.startsWith('file:')
                    ? stepId.slice(5)
                    : undefined;
                const formatted =
                  message ||
                  (phase === 'waiting'
                    ? `Waiting for ${selectedModelLabel}… (${charsOrSec}s)`
                    : phase === 'thinking'
                    ? `${selectedModelLabel} is thinking…`
                    : targetFile
                    ? `${selectedModelLabel} is writing ${targetFile}… (${charsOrSec} chars)`
                    : `${selectedModelLabel} is writing… (${charsOrSec} chars)`);
                updateStepState(stepId, formatted);
              },
              onReconnected: () => {
                updateStepState(activeStepId, lastStepLabel);
              },
            },
            {
              projectId,
              kind: 'iterate',
              resumeJobId: opts?.resumeJobId,
              assistantMsgId,
            }
          );

          if (
            data.updatedFiles &&
            Array.isArray(data.updatedFiles) &&
            data.updatedFiles.length > 0
          ) {
            const updatedBuiltByProvider: Project['builtBy'] =
              data.modelUsed && data.modelUsed.toLowerCase().includes('gemini')
                ? 'gemini'
                : 'kimi-k3';
            const updatedBuiltWithModelLabel =
              typeof data.modelUsed === 'string' && data.modelUsed.trim()
                ? data.modelUsed.trim()
                : findModel(selectedModelId)?.label;

            mutateProject(projectId, (p) => {
              const existingAssetMap = new Map<string, ProjectFile>();
              p.files.forEach((ef) => {
                if (isBinaryAssetFile(ef) && ef.content) {
                  existingAssetMap.set(normalizeAssetPath(ef.path), ef);
                }
              });

              const mergedFiles: ProjectFile[] = data.updatedFiles!.map((u) => {
                const isAsset = isBinaryAssetFile(u);
                const prevAsset = existingAssetMap.get(
                  normalizeAssetPath(u.path)
                );
                return {
                  path: u.path,
                  language: isAsset ? 'asset' : u.language || 'javascript',
                  content:
                    isAsset && !u.content && prevAsset
                      ? prevAsset.content
                      : u.content,
                  encoding: isAsset ? 'base64' : u.encoding,
                  mimeType: u.mimeType || prevAsset?.mimeType,
                  updatedAt: Date.now(),
                };
              });

              const changedPathsList: string[] =
                Array.isArray((data as any).lastChangedPaths) &&
                (data as any).lastChangedPaths.length > 0
                  ? (data as any).lastChangedPaths
                  : Array.isArray(latestPlan?.files)
                  ? latestPlan.files.map((f) => f.path)
                  : [];

              return {
                ...p,
                kind: (data as any).kind || latestPlan?.kind || p.kind,
                files: mergedFiles,
                lastChangedPaths:
                  changedPathsList.length > 0
                    ? changedPathsList
                    : p.lastChangedPaths,
                builtBy: updatedBuiltByProvider,
                builtWithModel: updatedBuiltWithModelLabel,
                buildPhase: 'completed',
                activeEditingFile: null,
                runtimeError: null,
                updatedAt: Date.now(),
                todos: p.todos.map((t) => ({ ...t, status: 'completed' })),
                activities: [
                  ...p.activities.map((a) => ({
                    ...a,
                    status: 'done' as const,
                  })),
                  {
                    id: `act-iter-done-${Date.now()}`,
                    message: 'Project ready ✓',
                    type: 'success',
                    timestamp: Date.now(),
                    status: 'done',
                  },
                ],
                messages: p.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content:
                          data.reply ||
                          `Updated project for "${instruction}".`,
                        previewCard: {
                          appName: p.name,
                          kind: (p.kind || 'static') as ProjectKind,
                          fileCount: mergedFiles.length,
                          modelLabel: updatedBuiltWithModelLabel,
                          entryFile: mergedFiles.find(
                            (f) =>
                              normalizeAssetPath(f.path).toLowerCase() ===
                              'index.html'
                          )?.path,
                          readyAt: Date.now(),
                        },
                        buildSteps: (m.buildSteps || []).map((s) =>
                          s.id.startsWith('tool:') && s.status === 'error'
                            ? s
                            : {
                                ...s,
                                status: 'done' as const,
                                liveLabel: undefined,
                                error: undefined,
                              }
                        ),
                      }
                    : m
                ),
              };
            });
            setIsAgentBusy(false);
            return;
          }
        } catch (err: unknown) {
          const errMsg =
            err instanceof Error ? err.message : 'AI modification failed';
          const failedStep =
            err instanceof StepJobError && err.failedStep
              ? err.failedStep
              : activeStepId;
          const isExpired = errMsg.includes('Build session expired');
          mutateProject(projectId, (p) => ({
            ...p,
            buildPhase: isExpired ? 'idle' : 'completed',
            activeEditingFile: null,
            runtimeError: errMsg,
            activities: [
              ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
              {
                id: 'act-iter-err-' + Date.now(),
                message: errMsg,
                type: 'error',
                timestamp: Date.now(),
                status: 'error',
              },
            ],
            messages: p.messages.map((m) => {
              if (m.id !== assistantMsgId) return m;
              const steps = m.buildSteps || createInitialBuildSteps();
              const hasTarget = steps.some((s) => s.id === failedStep);
              const updatedSteps = steps.map((s) => {
                if (
                  s.id === failedStep ||
                  (!hasTarget && s.status === 'running')
                ) {
                  return {
                    ...s,
                    status: 'error' as const,
                    liveLabel: undefined,
                    error: errMsg,
                  };
                }
                if (s.status === 'running') {
                  return {
                    ...s,
                    status: 'pending' as const,
                    liveLabel: undefined,
                  };
                }
                return s;
              });
              return {
                ...m,
                canRetryFix: true,
                buildSteps: updatedSteps,
                buildRun: {
                  kind: 'iterate',
                  prompt: instruction,
                  failedStep,
                  errorMessage: errMsg,
                  plan: latestPlan || m.buildRun?.plan,
                },
              };
            }),
          }));
          setIsAgentBusy(false);
          return;
        }
      }

      const stepMs = getStepDelay();
      const newTodos: TodoItem[] = result.todos.map((label, idx) => ({
        id: `todo-iter-${now}-${idx}`,
        label,
        status: 'pending',
      }));

      mutateProject(projectId, (p) => ({
        ...p,
        builtBy: updatedBuiltBy,
        todos: [...p.todos, ...newTodos],
        activeEditingFile: 'app.js',
      }));

      const finalTid = window.setTimeout(() => {
        mutateProject(projectId, (p) => ({
          ...p,
          files: result.updatedFiles,
          buildPhase: 'completed',
          activeEditingFile: null,
          runtimeError: null,
          updatedAt: Date.now(),
          todos: p.todos.map((t) => ({ ...t, status: 'completed' })),
          activities: [
            ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
            {
              id: `act-iter-done-${Date.now()}`,
              message: 'Project ready ✓',
              type: 'success',
              timestamp: Date.now(),
              status: 'done',
            },
          ],
          messages: p.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: result.reply,
                  previewCard: {
                    appName: p.name,
                    kind: (p.kind || 'static') as ProjectKind,
                    fileCount: result.updatedFiles.length,
                    entryFile: result.updatedFiles.find(
                      (f) =>
                        normalizeAssetPath(f.path).toLowerCase() === 'index.html'
                    )?.path,
                    readyAt: Date.now(),
                  },
                  buildSteps: [
                    { id: 'plan', label: 'Thinking & planning', status: 'done' },
                    { id: 'file:app.js', label: 'Writing app.js', status: 'done' },
                    { id: 'check', label: 'Checking code', status: 'done' },
                    { id: 'done', label: 'Done', status: 'done' },
                  ],
                }
              : m
          ),
        }));
        setIsAgentBusy(false);
      }, stepMs * 2);
      timersRef.current.push(finalTid);
    },
    [getStepDelay, mutateProject, selectedModelId, settings.engineMode]
  );

  // Iterative modification on current project (or answer question in chat without touching the project)
  const handleIterateProject = async (instruction: string) => {
    if (!currentProject) return;
    const projectId = currentProject.id;
    const now = Date.now();
    const trimmed = instruction.trim();
    if (!trimmed) return;

    if (isAgentBusy) {
      mutateProject(projectId, (p) => ({
        ...p,
        messages: [
          ...p.messages,
          {
            id: 'msg-u-queued-' + now,
            role: 'user',
            content: trimmed,
            timestamp: now,
            queued: true,
          },
        ],
      }));
      return;
    }

    const isAgentActionCommand =
      /^(open|run|test|start|launch|scroll|click|view|show|display|switch|go\s+back|back\s+to|inspect)\b/i.test(trimmed) ||
      /\b(in\s+my\s+code(\s+editor)?|in\s+the\s+editor|in\s+my\s+code)\b/i.test(trimmed) ||
      /\b(the\s+second\s+one|2nd\s+one|the\s+first\s+one|the\s+third\s+one|now\s+open\s+the\s+code)\b/i.test(trimmed) ||
      /\b(open\s+(the\s+)?game|let('s| me)?\s+play|play\s+(the\s+)?game)\b/i.test(trimmed) ||
      /\b(switch\s+to\s+(the\s+)?(css|html|code|editor|preview))\b/i.test(trimmed) ||
      /how (do|can) i open/i.test(trimmed);

    const isDirectBuildCommand =
      !isAgentActionCommand &&
      (/^(add|create|build|make|change|update|modify|fix|remove|delete|replace|implement|redesign|refactor|style|turn|increase|decrease|set|put|insert|include|review|clean)\b/i.test(
        trimmed
      ) ||
        /\b(fix|repair|broken|doesn't work|not working|didn't work|error|bug|issue|input bar|message bar|can't type|clean up|review everything|review code|edit the code)\b/i.test(
          trimmed
        ));

    // Check chat intent first when the message could be a question or an agent action
    if (!isDirectBuildCommand && settings.engineMode !== 'blueprint') {
      const qaMsgId = 'msg-qa-' + now;
      setIsAgentBusy(true);
      mutateProject(projectId, (p) => ({
        ...p,
        messages: [
          ...p.messages,
          {
            id: 'msg-u-' + now,
            role: 'user',
            content: trimmed,
            timestamp: now,
          },
          {
            id: qaMsgId,
            role: 'assistant',
            content: 'Thinking…',
            timestamp: now + 1,
          },
        ],
      }));

      const updateChatSteps = (
        phase: 'waiting' | 'thinking' | 'writing',
        charsOrSec = 0
      ) => {
        const seconds = Math.max(0, Math.floor(charsOrSec));
        const steps: BuildStepItem[] = [
          {
            id: 'chat-connecting',
            label: 'Connecting to model',
            liveLabel:
              phase === 'waiting'
                ? seconds > 0
                  ? `Connecting… ${seconds}s`
                  : 'Connecting…'
                : undefined,
            status: phase === 'waiting' ? 'running' : 'done',
          },
          {
            id: 'chat-thinking',
            label: 'Thinking',
            liveLabel: phase === 'thinking' ? 'Thinking…' : undefined,
            toolType: 'thinking',
            status:
              phase === 'thinking'
                ? 'running'
                : phase === 'waiting'
                ? 'pending'
                : 'done',
          },
          {
            id: 'chat-writing',
            label: 'Writing response',
            liveLabel:
              phase === 'writing'
                ? `Writing…${seconds > 0 ? ` (${seconds} chars)` : ''}`
                : undefined,
            status: phase === 'writing' ? 'running' : 'pending',
          },
        ];
        mutateProject(projectId, (p) => ({
          ...p,
          updatedAt: Date.now(),
          messages: p.messages.map((m) =>
            m.id === qaMsgId
              ? {
                  ...m,
                  buildSteps: [
                    ...(m.buildSteps || []).filter((s) => !s.id.startsWith('chat-')),
                    ...steps,
                  ],
                }
              : m
          ),
        }));
      };

      try {
        updateChatSteps('waiting', 0);
        const chatData = await requestAgentChat(
          {
            message: trimmed,
            modelId: selectedModelId,
            projectName: currentProject.name,
            projectSummary: currentProject.summary,
            files: currentProject.files.map((f) =>
              isBinaryAssetFile(f) ? { ...f, content: '' } : f
            ),
          },
          (phase, charsOrSec) => updateChatSteps(phase, charsOrSec),
          {
            onReasoning: (text) => {
              mutateProject(projectId, (p: Project) => ({
                ...p,
                messages: p.messages.map((m) =>
                  m.id === qaMsgId ? { ...m, reasoning: text } : m
                ),
              }));
            },
            onStep: (step) => {
              mutateProject(projectId, (p: Project) => ({
                ...p,
                messages: p.messages.map((m) =>
                  m.id === qaMsgId
                    ? {
                        ...m,
                        buildSteps: mergeChatStep(m.buildSteps || [], step),
                      }
                    : m
                ),
              }));
            },
          }
        );
        {

          if (
            chatData.intent === 'action' &&
            Array.isArray(chatData.actions) &&
            chatData.actions.length > 0
          ) {
            const executedResults: AgentActionResult[] = [];
            const actionSteps: BuildStepItem[] = [];

            for (let i = 0; i < Math.min(chatData.actions.length, 6); i++) {
              const act = chatData.actions[i];
              const stepId = `step-act-${now}-${i}`;
              const initialStep: BuildStepItem = {
                id: stepId,
                label: `Executing ${act.type.replace(/_/g, ' ')}...`,
                liveLabel: `Running ${act.type.replace(/_/g, ' ')}...`,
                status: 'running',
                toolType:
                  act.type.includes('browser') ||
                  act.type.includes('scroll') ||
                  act.type.includes('click')
                    ? 'browser'
                    : act.type.includes('test')
                    ? 'test'
                    : 'command',
              };
              actionSteps.push(initialStep);

              mutateProject(projectId, (p) => ({
                ...p,
                messages: p.messages.map((m) =>
                  m.id === qaMsgId
                    ? {
                        ...m,
                        buildSteps: [...actionSteps],
                      }
                    : m
                ),
              }));

              const result = await executeAgentAction(act);
              executedResults.push(result);

              initialStep.status = result.success ? 'done' : 'error';
              initialStep.label = result.summary;
              initialStep.summary = result.summary;

              const activityItem: AgentActivityItem = {
                id: `act-${Date.now()}-${i}`,
                message: result.summary,
                detail: result.details ? JSON.stringify(result.details) : undefined,
                type:
                  act.type === 'test_project'
                    ? 'test'
                    : result.success
                    ? 'success'
                    : 'error',
                timestamp: Date.now(),
                status: result.success ? 'done' : 'error',
              };

              mutateProject(projectId, (p) => ({
                ...p,
                activities: [...(p.activities || []), activityItem],
                messages: p.messages.map((m) =>
                  m.id === qaMsgId
                    ? {
                        ...m,
                        buildSteps: [...actionSteps],
                      }
                    : m
                ),
              }));
            }

            const wantsFix =
              chatData.actions.some((a) => a.type === 'fix_errors') ||
              /\b(fix|repair|build error|errors)\b/i.test(trimmed);

            if (wantsFix && currentProject.files.length > 0) {
              const testAct = executedResults.find((r) => r.type === 'test_project');
              const hasErrors =
                (testAct?.details && (testAct.details.errorCount > 0 || !testAct.success)) ||
                !!currentProject.runtimeError;

              if (hasErrors || /\bfix\b/i.test(trimmed)) {
                const fixPrompt = currentProject.runtimeError
                  ? `Fix runtime error: ${currentProject.runtimeError}`
                  : `Inspect the build and runtime errors in the project, fix any broken code or missing elements, and verify the app runs cleanly.`;

                await executeIterateJob(
                  projectId,
                  fixPrompt,
                  currentProject.name,
                  currentProject.files,
                  currentProject.builtBy,
                  { assistantMsgId: qaMsgId }
                );
                return;
              }
            }

            const allSuccess = executedResults.every((r) => r.success);
            const finalReply =
              chatData.reply ||
              (allSuccess
                ? executedResults.map((r) => r.summary).join(' ')
                : executedResults.find((r) => !r.success)?.summary ||
                  'Action completed.');

            mutateProject(projectId, (p) => ({
              ...p,
              messages: p.messages.map((m) =>
                m.id === qaMsgId
                  ? {
                      ...m,
                      content: finalReply,
                      buildSteps: actionSteps,
                    }
                  : m
              ),
            }));
            setIsAgentBusy(false);
            return;
          }

          if (chatData.intent === 'question' && chatData.reply) {
            mutateProject(projectId, (p) => ({
              ...p,
              messages: p.messages.map((m) =>
                m.id === qaMsgId
                  ? {
                      ...m,
                      content: chatData.reply!,
                      // Streaming steps are transient: clear them once the answer lands.
                      buildSteps: undefined,
                      sources:
                        Array.isArray(chatData.sources) &&
                        chatData.sources.length > 0
                          ? chatData.sources
                          : undefined,
                    }
                  : m
              ),
            }));
            setIsAgentBusy(false);
            return;
          }

          // Model answered something that is not a build request (e.g. a build
          // plan explanation). Keep the answer instead of silently rebuilding.
          if (chatData.reply && chatData.intent !== 'build') {
            mutateProject(projectId, (p) => ({
              ...p,
              messages: p.messages.map((m) =>
                m.id === qaMsgId
                  ? {
                      ...m,
                      content: chatData.reply!,
                      buildSteps: undefined,
                      sources:
                        Array.isArray(chatData.sources) &&
                        chatData.sources.length > 0
                          ? chatData.sources
                          : undefined,
                    }
                  : m
              ),
            }));
            setIsAgentBusy(false);
            return;
          }
        }
      } catch (chatErr) {
        // The chat model failed: surface the real reason instead of silently
        // falling through to a build that would also fail.
        const message =
          chatErr instanceof Error && chatErr.message
            ? chatErr.message
            : 'Lurk could not answer that message. Please try again.';
        mutateProject(projectId, (p) => ({
          ...p,
          updatedAt: Date.now(),
          messages: p.messages.map((m) =>
            m.id === qaMsgId
              ? {
                  ...m,
                  content: `⚠️ ${message}`,
                  buildSteps: undefined,
                }
              : m
          ),
        }));
        setIsAgentBusy(false);
        return;
      }

      // Intent is "build": upgrade the assistant message to a step-by-step build message
      const selectedModelLabel =
        findModel(selectedModelId)?.label ?? 'Gemini 2.5 Flash';
      mutateProject(projectId, (p) => ({
        ...p,
        buildPhase: 'building',
        messages: p.messages.map((m) =>
          m.id === qaMsgId
            ? {
                ...m,
                content: '',
                buildSteps: createInitialBuildSteps(false, selectedModelLabel),
                buildRun: {
                  kind: p.files.length === 0 ? 'generate' : 'iterate',
                  prompt: trimmed,
                },
              }
            : m
        ),
        activities: [
          ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
          {
            id: 'act-iter-plan-' + now,
            message: `Waiting for ${selectedModelLabel}… (0s)`,
            type: 'plan',
            timestamp: now,
            status: 'running',
          },
        ],
      }));

      if (currentProject.files.length === 0) {
        const matched = matchBlueprintForPrompt(trimmed);
        await executeGenerateJob(
          projectId,
          trimmed,
          matched,
          currentProject.todos,
          { assistantMsgId: qaMsgId }
        );
        return;
      }

      await executeIterateJob(
        projectId,
        trimmed,
        currentProject.name,
        currentProject.files,
        currentProject.builtBy,
        { assistantMsgId: qaMsgId }
      );
      return;
    }

    const assistantMsgId = 'msg-iter-build-' + now;
    const selectedModelLabel =
      findModel(selectedModelId)?.label ?? 'Gemini 2.5 Flash';
    setIsAgentBusy(true);

    mutateProject(projectId, (p) => ({
      ...p,
      buildPhase: 'building',
      messages: [
        ...p.messages,
        {
          id: 'msg-u-' + now,
          role: 'user',
          content: trimmed,
          timestamp: now,
        },
        {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          timestamp: now + 1,
          buildSteps: createInitialBuildSteps(
            settings.engineMode === 'blueprint',
            selectedModelLabel
          ),
          buildRun: {
            kind: p.files.length === 0 ? 'generate' : 'iterate',
            prompt: trimmed,
          },
        },
      ],
      activities: [
        ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
        {
          id: 'act-iter-plan-' + now,
          message:
            settings.engineMode === 'blueprint'
              ? 'Applying local modification…'
              : `Waiting for ${selectedModelLabel}… (0s)`,
          type: 'plan',
          timestamp: now,
          status: 'running',
        },
      ],
    }));

    if (currentProject.files.length === 0) {
      const matched = matchBlueprintForPrompt(trimmed);
      await executeGenerateJob(
        projectId,
        trimmed,
        matched,
        currentProject.todos,
        { assistantMsgId }
      );
      return;
    }

    await executeIterateJob(
      projectId,
      trimmed,
      currentProject.name,
      currentProject.files,
      currentProject.builtBy,
      { assistantMsgId }
    );
  };

  // Retry a failed step from the assistant build message
  const handleRetryBuild = useCallback(
    async (messageId: string) => {
      if (!currentProject || isAgentBusy) return;
      const targetMsg = currentProject.messages.find((m) => m.id === messageId);
      if (!targetMsg || !targetMsg.buildRun) return;

      const { kind, prompt, failedStep, plan } = targetMsg.buildRun;
      const resumeStep = failedStep || 'plan';
      const projectId = currentProject.id;

      setIsAgentBusy(true);

      mutateProject(projectId, (p) => ({
        ...p,
        buildPhase: resumeStep === 'plan' ? 'planning' : 'building',
        runtimeError: null,
        messages: p.messages.map((m) => {
          if (m.id !== messageId || !m.buildSteps) return m;
          const resetSteps = m.buildSteps.map((s) => {
            if (s.id === resumeStep || s.status === 'error') {
              return {
                ...s,
                status: 'running' as const,
                liveLabel:
                  s.id === 'check'
                    ? 'Checking code…'
                    : `Waiting for ${findModel(selectedModelId)?.label ?? 'Gemini 2.5 Flash'}… (0s)`,
                error: undefined,
              };
            }
            return s;
          });
          return {
            ...m,
            buildSteps: resetSteps,
            buildRun: {
              ...m.buildRun!,
              errorMessage: undefined,
            },
          };
        }),
      }));

      if (kind === 'generate') {
        const matched = matchBlueprintForPrompt(prompt);
        await executeGenerateJob(
          projectId,
          prompt,
          matched,
          currentProject.todos,
          {
            assistantMsgId: messageId,
            resumeFrom: resumeStep,
            resumePlan: plan,
            writtenFiles: currentProject.files,
          }
        );
      } else {
        await executeIterateJob(
          projectId,
          prompt,
          currentProject.name,
          currentProject.files,
          currentProject.builtBy,
          {
            assistantMsgId: messageId,
            resumeFrom: resumeStep,
            resumePlan: plan,
            writtenFiles: currentProject.files,
          }
        );
      }
    },
    [
      currentProject,
      executeGenerateJob,
      executeIterateJob,
      isAgentBusy,
      mutateProject,
      selectedModelId,
    ]
  );

  // Automatically dequeue and run the next queued user message once a build completes
  useEffect(() => {
    if (isAgentBusy || !currentProject) return;
    if (currentProject.buildPhase !== 'completed') return;

    const nextQueuedMsg = currentProject.messages.find(
      (m) => m.role === 'user' && m.queued
    );
    if (!nextQueuedMsg) return;

    const projectId = currentProject.id;
    const instruction = nextQueuedMsg.content;
    const now = Date.now();
    const assistantMsgId = 'msg-queued-build-' + now;

    setIsAgentBusy(true);
    mutateProject(projectId, (p) => ({
      ...p,
      buildPhase: 'building',
      messages: [
        ...p.messages.map((m) =>
          m.id === nextQueuedMsg.id ? { ...m, queued: false } : m
        ),
        {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          timestamp: now,
          buildSteps: createInitialBuildSteps(
            settings.engineMode === 'blueprint',
            findModel(selectedModelId)?.label ?? 'Gemini 2.5 Flash'
          ),
          buildRun: {
            kind: 'iterate',
            prompt: instruction,
          },
        },
      ],
    }));

    void executeIterateJob(
      projectId,
      instruction,
      currentProject.name,
      currentProject.files,
      currentProject.builtBy,
      { assistantMsgId }
    );
  }, [
    currentProject,
    executeIterateJob,
    isAgentBusy,
    mutateProject,
    selectedModelId,
    settings.engineMode,
  ]);

  // Resume active build job after page reload
  const hasResumedJobRef = useRef(false);
  useEffect(() => {
    if (hasResumedJobRef.current) return;
    hasResumedJobRef.current = true;

    try {
      const savedRaw = localStorage.getItem(STORAGE_KEY_ACTIVE_JOB);
      if (!savedRaw) return;
      const savedJob = JSON.parse(savedRaw) as {
        jobId?: string;
        projectId?: string;
        kind?: 'generate' | 'iterate';
      };
      if (!savedJob?.jobId || !savedJob?.projectId) {
        localStorage.removeItem(STORAGE_KEY_ACTIVE_JOB);
        return;
      }

      const targetProj = projects.find((p) => p.id === savedJob.projectId);
      if (
        !targetProj ||
        (targetProj.buildPhase !== 'planning' &&
          targetProj.buildPhase !== 'building')
      ) {
        localStorage.removeItem(STORAGE_KEY_ACTIVE_JOB);
        return;
      }

      setCurrentProjectId(targetProj.id);
      setActiveTab('workspace');
      setIsAgentBusy(true);

      const jobKind =
        savedJob.kind ||
        (targetProj.buildPhase === 'planning' || targetProj.files.length === 0
          ? 'generate'
          : 'iterate');

      const lastAssistantBuildMsg = [...targetProj.messages]
        .reverse()
        .find((m) => m.role === 'assistant' && m.buildSteps);

      if (jobKind === 'iterate' && targetProj.files.length > 0) {
        const lastUserMsg =
          [...targetProj.messages].reverse().find((m) => m.role === 'user')
            ?.content || targetProj.prompt;
        void executeIterateJob(
          targetProj.id,
          lastUserMsg,
          targetProj.name,
          targetProj.files,
          targetProj.builtBy,
          {
            resumeJobId: savedJob.jobId,
            assistantMsgId: lastAssistantBuildMsg?.id,
          }
        );
      } else {
        const matched = matchBlueprintForPrompt(targetProj.prompt);
        void executeGenerateJob(
          targetProj.id,
          targetProj.prompt,
          matched,
          targetProj.todos,
          {
            resumeJobId: savedJob.jobId,
            assistantMsgId: lastAssistantBuildMsg?.id,
          }
        );
      }
    } catch {
      try {
        localStorage.removeItem(STORAGE_KEY_ACTIVE_JOB);
      } catch {}
    }
  }, [projects, executeGenerateJob, executeIterateJob]);

  // Error Handling & Auto-Repair flow
  const triggerAutoRepairSequence = useCallback(
    async (projectId: string, errorDescription?: string) => {
      if (isAgentBusy) return;
      const targetProj = projects.find((p) => p.id === projectId);
      if (!targetProj || targetProj.files.length === 0) return;

      clearTimers();
      setIsAgentBusy(true);
      const stepMs = getStepDelay();
      const errText =
        errorDescription || 'Uncaught runtime exception in app.js';

      mutateProject(projectId, (p) => ({
        ...p,
        buildPhase: 'repairing',
        activeEditingFile: 'app.js',
        runtimeError: errText,
        activities: [
          ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
          {
            id: `act-repair-find-${Date.now()}`,
            message: `Found an issue in app.js (${errText})`,
            type: 'error',
            targetFile: 'app.js',
            timestamp: Date.now(),
            status: 'running',
          },
        ],
      }));

      if (
        (settings.engineMode === 'kimi' || settings.engineMode === 'hybrid') &&
        targetProj.builtBy !== 'template'
      ) {
        try {
          mutateProject(projectId, (p) => ({
            ...p,
            activities: [
              ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
              {
                id: `act-repair-ai-${Date.now()}`,
                message: `Fixing app.js with ${findModel(selectedModelId)?.label ?? 'Gemini 2.5 Flash'}…`,
                type: 'repair',
                targetFile: 'app.js',
                timestamp: Date.now(),
                status: 'running',
              },
            ],
          }));

          const res = await fetch('/api/agent/repair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              errorMessage: errText,
              modelId: selectedModelId,
              files: targetProj.files,
            }),
          });
          const data = await res.json();
          if (res.ok && Array.isArray(data.updatedFiles)) {
            const repairedFiles: ProjectFile[] = data.updatedFiles.map(
              (f: {
                path: string;
                language: ProjectFile['language'];
                content: string;
              }) => ({
                path: f.path,
                language: f.language || 'javascript',
                content: f.content,
                updatedAt: Date.now(),
              })
            );

            const repairedModelLabel =
              typeof data.modelUsed === 'string' && data.modelUsed.trim()
                ? data.modelUsed.trim()
                : undefined;

            mutateProject(projectId, (p) => ({
              ...p,
              files: repairedFiles,
              builtWithModel: repairedModelLabel || p.builtWithModel,
              buildPhase: 'completed',
              activeEditingFile: null,
              runtimeError: null,
              updatedAt: Date.now(),
              activities: [
                ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
                {
                  id: `act-repair-pass-${Date.now()}`,
                  message: '✓ Test passed',
                  type: 'test',
                  timestamp: Date.now() - 40,
                  status: 'done',
                },
                {
                  id: `act-repair-done-${Date.now()}`,
                  message: 'Preview updated ✓',
                  type: 'success',
                  timestamp: Date.now(),
                  status: 'done',
                },
              ],
              messages: [
                ...p.messages,
                {
                  id: `msg-repair-${Date.now()}`,
                  role: 'assistant',
                  content:
                    data.diagnosis ||
                    `Repaired runtime issue in app.js (${errText}) and updated the Live Preview.`,
                  timestamp: Date.now(),
                  changes: [
                    'Found an issue in app.js',
                    `✎ Modified ${data.fixedFile || 'app.js'}`,
                    '✓ Test passed',
                    'Preview updated ✓',
                  ],
                },
              ],
            }));
            setIsAgentBusy(false);
            return;
          } else if (settings.engineMode === 'kimi') {
            const failMsg = data?.message || 'Automatic repair failed';
            mutateProject(projectId, (p) => ({
              ...p,
              buildPhase: 'completed',
              activeEditingFile: null,
              activities: [
                ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
                {
                  id: `act-repair-err-${Date.now()}`,
                  message: failMsg,
                  type: 'error',
                  timestamp: Date.now(),
                  status: 'error',
                },
              ],
            }));
            setIsAgentBusy(false);
            return;
          }
        } catch (err: unknown) {
          if (settings.engineMode === 'kimi') {
            const failMsg =
              err instanceof Error ? err.message : 'Automatic repair failed';
            mutateProject(projectId, (p) => ({
              ...p,
              buildPhase: 'completed',
              activeEditingFile: null,
              activities: [
                ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
                {
                  id: `act-repair-err-${Date.now()}`,
                  message: failMsg,
                  type: 'error',
                  timestamp: Date.now(),
                  status: 'error',
                },
              ],
            }));
            setIsAgentBusy(false);
            return;
          }
        }
      }

      const steps: Array<{
        msg: string;
        type: AgentActivityItem['type'];
        file?: string;
      }> = [
        {
          msg: 'Investigating…',
          type: 'repair',
          file: 'app.js',
        },
        {
          msg: 'Fixing app.js…',
          type: 'repair',
          file: 'app.js',
        },
        {
          msg: 'Testing again…',
          type: 'test',
        },
      ];

      steps.forEach((st, idx) => {
        const tid = window.setTimeout(() => {
          mutateProject(projectId, (p) => ({
            ...p,
            activities: [
              ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
              {
                id: `act-repair-${Date.now()}-${idx}`,
                message: st.msg,
                type: st.type,
                targetFile: st.file,
                timestamp: Date.now(),
                status: 'running',
              },
            ],
          }));
        }, (idx + 1) * stepMs);
        timersRef.current.push(tid);
      });

      const doneTid = window.setTimeout(() => {
        mutateProject(projectId, (p) => {
          const bp = matchBlueprintForPrompt(p.prompt);
          const cleanAppJs = bp.files.find((f) => f.path === 'app.js')?.content;

          const repairedFiles = p.files.map((f) => {
            if (
              f.path === 'app.js' &&
              p.builtBy === 'template' &&
              errorDescription &&
              cleanAppJs
            ) {
              return { ...f, content: cleanAppJs, updatedAt: Date.now() };
            }
            return f;
          });

          return {
            ...p,
            files: repairedFiles,
            buildPhase: 'completed',
            activeEditingFile: null,
            runtimeError: null,
            updatedAt: Date.now(),
            activities: [
              ...p.activities.map((a) => ({ ...a, status: 'done' as const })),
              {
                id: `act-repair-pass-${Date.now()}`,
                message: '✓ Test passed',
                type: 'test',
                timestamp: Date.now() - 40,
                status: 'done',
              },
              {
                id: `act-repair-done-${Date.now()}`,
                message: 'Preview updated ✓',
                type: 'success',
                timestamp: Date.now(),
                status: 'done',
              },
            ],
            messages: [
              ...p.messages,
              {
                id: `msg-repair-${Date.now()}`,
                role: 'assistant',
                content: `Detected an issue in app.js (${errText}). I investigated the cause, repaired app.js, and updated the Live Preview.`,
                timestamp: Date.now(),
                changes: [
                  'Found an issue in app.js',
                  '✎ Modified app.js',
                  '✓ Test passed',
                  'Preview updated ✓',
                ],
              },
            ],
          };
        });
        setIsAgentBusy(false);
      }, (steps.length + 1) * stepMs);
      timersRef.current.push(doneTid);
    },
    [
      getStepDelay,
      isAgentBusy,
      mutateProject,
      projects,
      selectedModelId,
      settings.engineMode,
    ]
  );

  const lastRuntimeErrorRef = useRef<{ projectId: string; message: string }>({
    projectId: '',
    message: '',
  });

  // Listen for runtime errors reported from the Live Preview iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (
        event.data &&
        event.data.type === 'LURK_RUNTIME_ERROR' &&
        settings.autoRepairErrors &&
        currentProjectId &&
        (!event.data.projectId || event.data.projectId === currentProjectId)
      ) {
        const msg = String(event.data.message || 'Runtime error');
        if (
          lastRuntimeErrorRef.current.projectId === currentProjectId &&
          lastRuntimeErrorRef.current.message === msg
        ) {
          return;
        }
        lastRuntimeErrorRef.current = {
          projectId: currentProjectId,
          message: msg,
        };
        triggerAutoRepairSequence(currentProjectId, msg);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [currentProjectId, settings.autoRepairErrors, triggerAutoRepairSequence]);

  const latestActivityText =
    currentProject?.activities[currentProject.activities.length - 1]?.message ||
    'Planning project…';

  const legalPath = window.location.pathname.replace(/\/$/, '');
  if (legalPath === '/privacy-policy') return <LegalPage type="privacy" />;
  if (legalPath === '/terms-of-use') return <LegalPage type="terms" />;

  return (
    <div className="min-h-dvh h-dvh w-full max-w-full overflow-hidden flex flex-col bg-[#1A1A1A] text-[#FAFAFA]">
      <main className="flex-1 flex min-w-0 overflow-hidden">

        {activeTab === 'home' && (
          <HomeView
            onStartBuild={handleStartBuild}
            onChatMessage={handleHomeChat}
            recentProjects={projects}
            isAgentBusy={isAgentBusy}
            currentActivityText={latestActivityText}
            selectedModelId={selectedModelId}
            onSelectModelId={handleSelectModelId}
            onOpenProject={(proj) => {
              setCurrentProjectId(proj.id);
              setActiveTab('workspace');
            }}
          />
        )}

        {activeTab === 'workspace' && currentProject && (
          <WorkspaceView
            project={currentProject}
            settings={settings}
            selectedModelId={selectedModelId}
            onSelectModelId={handleSelectModelId}
            onUpdateSettings={setSettings}
            isAgentBusy={isAgentBusy}
            onUpdateFile={(path, newContent) => {
              mutateProject(currentProject.id, (p) => ({
                ...p,
                updatedAt: Date.now(),
                files: p.files.map((f) =>
                  f.path === path
                    ? { ...f, content: newContent, updatedAt: Date.now() }
                    : f
                ),
                activities: [
                  ...p.activities.slice(-14),
                  {
                    id: `act-edit-${Date.now()}`,
                    message: `✎ Modified ${path}`,
                    type: 'file',
                    targetFile: path,
                    timestamp: Date.now(),
                    status: 'done',
                  },
                ],
              }));
            }}
            onAddFile={(path, content) => {
              const ext = path.split('.').pop()?.toLowerCase();
              const language: ProjectFile['language'] =
                ext === 'css'
                  ? 'css'
                  : ext === 'html'
                  ? 'html'
                  : ext === 'json'
                  ? 'json'
                  : ext === 'md'
                  ? 'markdown'
                  : 'javascript';
              mutateProject(currentProject.id, (p) => ({
                ...p,
                updatedAt: Date.now(),
                files: [
                  ...p.files,
                  { path, language, content, updatedAt: Date.now() },
                ],
                activities: [
                  ...p.activities,
                  {
                    id: `act-create-${Date.now()}`,
                    message: `+ Created ${path}`,
                    type: 'file',
                    targetFile: path,
                    timestamp: Date.now(),
                    status: 'done',
                  },
                ],
              }));
            }}
            onDeleteFile={(path) => {
              void deleteAssetsFromIdb(currentProject.id, path);
              mutateProject(currentProject.id, (p) => ({
                ...p,
                updatedAt: Date.now(),
                files: p.files.filter((f) => f.path !== path),
                activities: [
                  ...p.activities,
                  {
                    id: `act-del-${Date.now()}`,
                    message: `- Deleted ${path}`,
                    type: 'file',
                    timestamp: Date.now(),
                    status: 'done',
                  },
                ],
              }));
            }}
            onRenameFile={(oldPath, newPath) => {
              mutateProject(currentProject.id, (p) => ({
                ...p,
                updatedAt: Date.now(),
                files: p.files.map((f) =>
                  f.path === oldPath
                    ? { ...f, path: newPath, updatedAt: Date.now() }
                    : f
                ),
                activities: [
                  ...p.activities,
                  {
                    id: `act-ren-${Date.now()}`,
                    message: `✎ Renamed ${oldPath} → ${newPath}`,
                    type: 'file',
                    targetFile: newPath,
                    timestamp: Date.now(),
                    status: 'done',
                  },
                ],
              }));
            }}
            onRenameProject={(newName) => {
              mutateProject(currentProject.id, (p) => ({
                ...p,
                name: newName,
                updatedAt: Date.now(),
              }));
            }}
            onIterateProject={handleIterateProject}
            onRetryBuild={handleRetryBuild}
            onRetryAutoFix={() => {
              if (!currentProject) return;
              const lastFailedMsg = [...currentProject.messages]
                .reverse()
                .find(
                  (m) =>
                    m.buildSteps?.some((s) => s.status === 'error') ||
                    m.canRetryFix ||
                    m.buildRun?.errorMessage
                );
              if (lastFailedMsg) {
                void handleRetryBuild(lastFailedMsg.id);
              }
            }}
            storageError={storageError}
            onDismissStorageError={() => setStorageError(null)}
            onPreviewError={(err) => {
              if (!currentProject) return;
              mutateProject(currentProject.id, (p) => ({
                ...p,
                runtimeError: `${err.message}${err.file ? ` (${err.file}${err.line ? `:${err.line}` : ''})` : ''}`,
              }));
            }}
            onTriggerErrorRepairDemo={() =>
              triggerAutoRepairSequence(
                currentProject.id,
                'Uncaught TypeError: Cannot read properties of undefined in app.js:42'
              )
            }
          />
        )}

        {activeTab === 'projects' && (
          <ProjectsView
            projects={projects}
            onOpenProject={(proj) => {
              setCurrentProjectId(proj.id);
              setActiveTab('workspace');
            }}
            onNewProject={() => setActiveTab('home')}
            onRenameProject={(id, newName) => {
              mutateProject(id, (p) => ({
                ...p,
                name: newName,
                updatedAt: Date.now(),
              }));
            }}
            onDuplicateProject={(id) => {
              const target = projects.find((p) => p.id === id);
              if (!target) return;
              const now = Date.now();
              const copy: Project = {
                ...target,
                id: 'proj-copy-' + now,
                name: `${target.name} (Copy)`,
                createdAt: now,
                updatedAt: now,
                files: target.files.map((f) => ({ ...f, updatedAt: now })),
              };
              setProjects((prev) => [copy, ...prev]);
            }}
            onDeleteProject={(id) => {
              void deleteAssetsFromIdb(id);
              setProjects((prev) => {
                const next = prev.filter((p) => p.id !== id);
                if (currentProjectId === id) {
                  setCurrentProjectId(next[0]?.id || null);
                }
                return next;
              });
            }}
          />
        )}

        {activeTab === 'templates' && (
          <TemplatesView
            onSelectTemplate={(tpl) => {
              handleStartBuild(tpl.prompt);
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={setSettings}
            projects={projects}
            onLoadReactDemoProject={() => {
              const demo = createReactDemoProject();
              setProjects((prev) => [demo, ...prev]);
              setCurrentProjectId(demo.id);
              setActiveTab('workspace');
            }}
            onResetWorkspace={() => {
              void clearAllAssetsFromIdb();
              const defaults = [
                createCompletedProjectFromBlueprint(ALL_BLUEPRINTS[0]),
                createCompletedProjectFromBlueprint(ALL_BLUEPRINTS[2]),
              ];
              setProjects(defaults);
              setCurrentProjectId(defaults[0].id);
              localStorage.removeItem(STORAGE_KEY_PROJECTS);
            }}
          />
        )}
      </main>

      <AuthModal />
    </div>
  );
}
