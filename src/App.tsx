import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { HomeView } from './components/HomeView';
import { ProjectsView } from './components/ProjectsView';
import { WorkspaceView } from './components/WorkspaceView';
import { AccountMenu } from './components/AccountMenu';
import { AuthModal } from './components/AuthModal';
import { AuthPage } from './auth/AuthPage';
import { AUTH_NAVIGATE_EVENT, isAuthPath, legalPageKind } from './auth/routing';
import { LegalPage } from './legal/LegalPage';
import { apiJson } from './utils/sse';
import { cancelJob, clearRememberedJob, findActiveJob, followAgentJob, readRememberedJob } from './utils/jobs';
import { titleFromPrompt } from './utils/intent';
import {
  applyTheme,
  readThemePreference,
  saveThemePreference,
  type EffectiveTheme,
  type ThemePreference,
} from './utils/theme';
import type { AgentStep, ChatMessage, Project, ProjectFile } from './types/lurk';

type View = 'home' | 'workspace' | 'projects';

const CACHE_PREFIX = 'lurk-cache-v3:';
const CURRENT_KEY = 'lurk-current-project';
const GUEST_KEY = 'guest';

function cacheKeyFor(uid: string | null): string {
  return uid ? `user:${uid}` : GUEST_KEY;
}

function readCache(key: string): Project[] {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Project[]) : [];
  } catch {
    return [];
  }
}

function writeCache(key: string, projects: Project[]): void {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(projects.slice(0, 60)));
  } catch {
    // Storage full or unavailable: server copy is still safe.
  }
}

function localId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function tokenFromPreviewPath(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const match = path.match(/\/api\/preview\/([^/]+)\//);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function withPreview(project: Project): Project {
  if (project.previewPath) return project;
  if (project.previewToken) return { ...project, previewPath: `/api/preview/${encodeURIComponent(project.previewToken)}/index.html` };
  return project;
}

function upsertStep(steps: AgentStep[] | undefined, step: AgentStep): AgentStep[] {
  const list = steps ? [...steps] : [];
  const idx = list.findIndex((s) => s.id === step.id);
  if (idx >= 0) list[idx] = { ...list[idx], ...step };
  else list.push(step);
  return list;
}

function finalizeAssistant(messages: ChatMessage[], assistantId: string, patch: Partial<ChatMessage>): ChatMessage[] {
  return messages.map((m) => (m.id === assistantId ? { ...m, ...patch, streaming: false } : m));
}

function mergeFileEvent(files: ProjectFile[], incoming: { path?: string; language?: string; content?: string }): ProjectFile[] {
  if (!incoming?.path) return files;
  const nextFile: ProjectFile = {
    path: incoming.path,
    language: (['html', 'css', 'javascript', 'json', 'markdown', 'plaintext'].includes(String(incoming.language))
      ? incoming.language
      : 'plaintext') as ProjectFile['language'],
    content: typeof incoming.content === 'string' ? incoming.content : files.find((file) => file.path === incoming.path)?.content || '',
    updatedAt: Date.now(),
  };
  const index = files.findIndex((file) => file.path === incoming.path);
  if (index === -1) return [...files, nextFile];
  return files.map((file, i) => (i === index ? { ...file, ...nextFile, content: nextFile.content || file.content } : file));
}

function applyTokenEvent(message: ChatMessage, event: { kind?: unknown; text?: unknown; stepId?: unknown; path?: unknown; reset?: unknown }): ChatMessage {
  const text = typeof event.text === 'string' ? event.text : '';
  if (event.kind === 'narration') {
    if (!text) return message;
    return { ...message, content: message.content + text, streaming: true };
  }
  const path = typeof event.path === 'string' ? event.path : undefined;
  const stepId = typeof event.stepId === 'string' && event.stepId ? event.stepId : 'build';
  const steps = message.steps ? [...message.steps] : [];
  const idx = steps.findIndex((s) => s.id === stepId);
  const current = idx >= 0 ? steps[idx] : undefined;
  const base = event.reset ? '' : current?.stream || '';
  const nextStream = (base + text).slice(-4000);
  const repairing = stepId.startsWith('repair:') || stepId.startsWith('fix');
  const editing = stepId.startsWith('edit:');
  const nextStep: AgentStep = current
    ? { ...current, stream: nextStream }
    : {
        id: stepId,
        label: stepId === 'plan' ? 'Planning the app' : editing ? `Editing ${path || 'files'}` : repairing ? `Fixing ${path || 'the app'}` : `Writing ${path || 'app files'}`,
        status: 'running',
        kind: stepId === 'plan' ? 'write' : editing ? 'edit' : repairing ? 'fix' : 'write',
        type: stepId === 'plan' ? 'plan' : repairing ? 'fix' : 'file',
        stream: nextStream,
      };
  if (idx >= 0) steps[idx] = nextStep;
  else steps.push(nextStep);
  return { ...message, steps, streaming: true };
}

function createPlaceholderProject(id: string, prompt: string): Project {
  const now = Date.now();
  const name = titleFromPrompt(prompt);
  const assistantId = localId('msg');
  return {
    id,
    name,
    prompt,
    summary: '',
    archetype: 'landing',
    spec: {
      archetype: 'landing',
      name,
      tagline: '',
      prompt,
      primary: '#7c3aed',
      accent: '#ec4899',
      storageKey: `lurk_${id}`,
      features: [],
      seed: [],
      palette: 'violet',
    },
    files: [],
    messages: [
      { id: localId('msg'), role: 'user', content: prompt, timestamp: now },
      { id: assistantId, role: 'assistant', content: '', timestamp: now, streaming: true, steps: [] },
    ],
    createdAt: now,
    updatedAt: now,
    builtWith: 'Lurk',
  };
}

const LurkApp: React.FC = () => {
  const { user, loading: authLoading, sessionEpoch, openAuthModal, openAuthPage } = useAuth();
  const [view, setView] = useState<View>('home');
  const [path, setPath] = useState(() => (typeof window === 'undefined' ? '/' : window.location.pathname));
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentProject, setCurrentProjectState] = useState<Project | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);
  const [lastAgentKind, setLastAgentKind] = useState<'build' | 'iterate' | 'chat' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => readThemePreference());
  const [effectiveTheme, setEffectiveTheme] = useState<EffectiveTheme>(() => applyTheme(readThemePreference()));

  const currentProjectRef = useRef<Project | null>(null);
  const cacheKeyRef = useRef<string>(GUEST_KEY);
  const prevCacheKeyRef = useRef<string | null>(null);
  const initialLoadedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const jobIdRef = useRef<string | null>(null);
  const userCancelRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const viewRef = useRef<View>(view);
  viewRef.current = view;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    const syncPath = () => setPath(window.location.pathname);
    window.addEventListener('popstate', syncPath);
    window.addEventListener(AUTH_NAVIGATE_EVENT, syncPath);
    return () => {
      window.removeEventListener('popstate', syncPath);
      window.removeEventListener(AUTH_NAVIGATE_EVENT, syncPath);
    };
  }, []);

  // Theme tokens: always resolved to an explicit dark or light value on <html>.
  useEffect(() => {
    saveThemePreference(themePreference);
    setEffectiveTheme(applyTheme(themePreference));
    if (themePreference !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => setEffectiveTheme(applyTheme('system'));
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [themePreference]);

  const toggleTheme = useCallback(() => {
    setThemePreference(effectiveTheme === 'dark' ? 'light' : 'dark');
  }, [effectiveTheme]);

  const setCurrentOnly = useCallback((project: Project | null) => {
    currentProjectRef.current = project;
    setCurrentProjectState(project);
  }, []);

  const mutateProject = useCallback((projectId: string, updater: (project: Project) => Project) => {
    const cur = currentProjectRef.current;
    if (!cur || cur.id !== projectId) return;
    const next = updater(cur);
    currentProjectRef.current = next;
    setCurrentProjectState(next);
    setProjects((prev) => {
      if (!prev.some((p) => p.id === next.id)) return prev;
      const merged = prev.map((p) => (p.id === next.id ? next : p));
      if (cacheKeyRef.current !== GUEST_KEY) writeCache(cacheKeyRef.current, merged);
      return merged;
    });
  }, []);

  const replaceCurrentAndStore = useCallback((project: Project) => {
    const next = withPreview(project);
    currentProjectRef.current = next;
    setCurrentProjectState(next);
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === next.id);
      const merged = exists ? prev.map((p) => (p.id === next.id ? next : p)) : [next, ...prev];
      merged.sort((a, b) => b.updatedAt - a.updatedAt);
      if (cacheKeyRef.current !== GUEST_KEY) writeCache(cacheKeyRef.current, merged);
      return merged;
    });
    // Guest builds stay in memory only and are never stored on this device or the server.
    if (cacheKeyRef.current === GUEST_KEY) return;
    try {
      localStorage.setItem(CURRENT_KEY, next.id);
    } catch {
      // ignore
    }
  }, []);

  const persistProject = useCallback(async (project: Project): Promise<boolean> => {
    // Guest builds are never saved on the server.
    if (cacheKeyRef.current === GUEST_KEY) return false;
    try {
      const data = await apiJson<{ project: Project }>(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: 'PUT',
        body: JSON.stringify(project),
      });
      const path = data.project?.previewPath;
      if (path) {
        mutateProject(project.id, (p) => ({
          ...p,
          previewPath: p.previewPath || path,
          previewToken: p.previewToken || data.project.previewToken,
        }));
      }
      return true;
    } catch (error) {
      showToast(error instanceof Error ? `Could not sync to the server: ${error.message}` : 'Could not sync to the server. Changes are kept on this device.');
      return false;
    }
  }, [mutateProject, showToast]);

  // Load projects for the signed-in account. Guests have no saved projects.
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    const uid = user?.uid || null;
    const nextKey = cacheKeyFor(uid);
    const prevKey = prevCacheKeyRef.current;

    if (!uid) {
      // Signed out: show no projects and drop any stale guest cache.
      prevCacheKeyRef.current = nextKey;
      cacheKeyRef.current = nextKey;
      initialLoadedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
      setProjects([]);
      setCurrentOnly(null);
      setView('home');
      setIsBusy(false);
      try {
        localStorage.removeItem(CACHE_PREFIX + GUEST_KEY);
        localStorage.removeItem(CURRENT_KEY);
      } catch {
        // ignore
      }
      return;
    }

    let local = readCache(nextKey);

    if (prevKey && prevKey !== nextKey) {
      initialLoadedRef.current = false;
    }
    if (prevKey && prevKey !== nextKey && (viewRef.current === 'workspace' || viewRef.current === 'projects')) {
      abortRef.current?.abort();
      setCurrentOnly(null);
      setView('home');
      setIsBusy(false);
      try {
        localStorage.removeItem(CURRENT_KEY);
      } catch {
        // ignore
      }
    }
    prevCacheKeyRef.current = nextKey;
    cacheKeyRef.current = nextKey;
    if (local.length) setProjects(local.sort((a, b) => b.updatedAt - a.updatedAt));

    void (async () => {
      try {
        const data = await apiJson<{ projects: Project[] }>('/api/projects');
        const serverProjects = (data.projects || []).map(withPreview);
        const mergedMap = new Map<string, Project>(serverProjects.map((p) => [p.id, p]));
        const uploads: Project[] = [];
        for (const localProject of local) {
          if (!localProject.files?.length || localProject.id.startsWith('prj_') === false) continue;
          const serverProject = mergedMap.get(localProject.id);
          if (!serverProject) {
            const upload = { ...localProject, previewPath: undefined, previewToken: undefined };
            mergedMap.set(localProject.id, localProject);
            uploads.push(upload);
          } else if (localProject.updatedAt > serverProject.updatedAt) {
            const upload = { ...localProject, previewPath: undefined, previewToken: undefined };
            mergedMap.set(localProject.id, { ...serverProject, ...localProject, previewPath: serverProject.previewPath });
            uploads.push(upload);
          }
        }
        const merged = Array.from(mergedMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        if (cancelled) return;
        setProjects(merged);
        writeCache(nextKey, merged);
        if (!cancelled) {
          for (const upload of uploads) {
            try {
              const saved = await apiJson<{ project: Project }>(`/api/projects/${encodeURIComponent(upload.id)}`, {
                method: 'PUT',
                body: JSON.stringify(upload),
              });
              if (saved.project?.previewPath && !cancelled) {
                setProjects((prev) => {
                  const updated = prev.map((p) => (p.id === upload.id ? { ...p, previewPath: saved.project.previewPath, previewToken: saved.project.previewToken } : p));
                  writeCache(nextKey, updated);
                  return updated;
                });
                const cur = currentProjectRef.current;
                if (cur && cur.id === upload.id) {
                  mutateProject(cur.id, (p) => ({ ...p, previewPath: saved.project.previewPath, previewToken: saved.project.previewToken }));
                }
              }
            } catch {
              // Offline or server rejected; keep local copy.
            }
          }
        }
        if (!initialLoadedRef.current) {
          initialLoadedRef.current = true;
          let savedId: string | null = null;
          try {
            savedId = localStorage.getItem(CURRENT_KEY);
          } catch {
            savedId = null;
          }
          if (savedId && !currentProjectRef.current) {
            const match = merged.find((p) => p.id === savedId);
            if (match) {
              setCurrentOnly(match);
              setView('workspace');
            }
          }
        }
      } catch {
        if (!cancelled) {
          setProjects(local.sort((a, b) => b.updatedAt - a.updatedAt));
          if (!initialLoadedRef.current) initialLoadedRef.current = true;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.uid, sessionEpoch, mutateProject, setCurrentOnly]);

  useEffect(() => () => {
    abortRef.current?.abort();
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
  }, []);

  const startStream = useCallback(() => {
    abortRef.current?.abort();
    userCancelRef.current = false;
    const controller = new AbortController();
    abortRef.current = controller;
    return controller;
  }, []);

  const streamErrorMessage = useCallback((projectId: string, assistantId: string, message: string, prefix: string) => {
    mutateProject(projectId, (p) => ({
      ...p,
      messages: finalizeAssistant(p.messages, assistantId, {}).map((m) => {
        if (m.id !== assistantId) return m;
        const failedStep: AgentStep = { id: `error-${Date.now()}`, label: 'Something went wrong', status: 'error', detail: message, type: 'error' };
        const closed = (m.steps || []).map((s) =>
          s.status === 'running' ? { ...s, status: 'error' as const, detail: s.detail ? `${s.detail} (stopped)` : 'Stopped before this step finished.' } : s
        );
        return {
          ...m,
          content: m.content || `${prefix}: ${message}`,
          steps: upsertStep(closed, failedStep),
        };
      }),
    }));
  }, [mutateProject]);

  const handleStop = useCallback(() => {
    userCancelRef.current = true;
    const jobId = jobIdRef.current;
    if (jobId) void cancelJob(jobId).catch(() => {});
    const controller = abortRef.current;
    if (controller) {
      controller.abort();
    } else {
      setIsBusy(false);
    }
  }, []);

  const finishStream = useCallback((controller: AbortController) => {
    if (abortRef.current === controller) {
      abortRef.current = null;
      setIsBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!user || !currentProject) return;
    let cancelled = false;
    const reattach = async () => {
      if (abortRef.current) return;
      const active = (await findActiveJob(currentProject.id)) || null;
      const remembered = readRememberedJob();
      const jobId = active?.id || (remembered?.projectId === currentProject.id ? remembered.jobId : '');
      if (!jobId || cancelled) return;
      const snapshot = active || null;
      if (snapshot && snapshot.status !== 'running') return;
      setIsBusy(true);
      setLastAgentKind(active?.kind || 'build');
      const controller = startStream();
      const assistant = [...(currentProjectRef.current?.messages || [])].reverse().find((message) => message.role === 'assistant');
      const assistantId = assistant?.id;
      try {
        await followAgentJob({
          jobId,
          projectId: currentProject.id,
          signal: controller.signal,
          onEvent: (event) => {
            if (event.type === 'job' && typeof event.jobId === 'string') jobIdRef.current = event.jobId;
            if (event.type === 'step' && event.step && assistantId) {
              const step = event.step as AgentStep;
              mutateProject(currentProject.id, (p) => ({
                ...p,
                messages: p.messages.map((m) => (m.id === assistantId ? { ...m, steps: upsertStep(m.steps, step), streaming: true } : m)),
              }));
            } else if (event.type === 'file' && event.file) {
              mutateProject(currentProject.id, (p) => ({ ...p, files: mergeFileEvent(p.files, event.file) }));
            } else if (event.type === 'preview' && typeof event.path === 'string') {
              mutateProject(currentProject.id, (p) => ({ ...p, previewPath: event.path, previewToken: tokenFromPreviewPath(event.path) || p.previewToken }));
              setRefreshSignal((n) => n + 1);
            } else if (event.type === 'result' && event.project) {
              replaceCurrentAndStore(event.project as Project);
              setRefreshSignal((n) => n + 1);
            } else if (event.type === 'delta' && typeof event.text === 'string' && assistantId) {
              mutateProject(currentProject.id, (p) => ({
                ...p,
                messages: p.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content + event.text } : m)),
              }));
            } else if (event.type === 'token' && assistantId) {
              mutateProject(currentProject.id, (p) => ({
                ...p,
                messages: p.messages.map((m) => (m.id === assistantId ? applyTokenEvent(m, event) : m)),
              }));
            }
          },
        });
      } catch {
        // Reconnect loop already retries disconnects. A hard failure ends the busy state.
      } finally {
        finishStream(controller);
      }
    };
    void reattach();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reattach();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onVisible);
    };
  }, [user, currentProject?.id, finishStream, mutateProject, replaceCurrentAndStore, startStream]);

  const startBuild = useCallback((prompt: string) => {
    const id = localId('prj');
    const placeholder = createPlaceholderProject(id, prompt);
    const assistantId = placeholder.messages[placeholder.messages.length - 1].id;
    setCurrentOnly(placeholder);
    setView('workspace');
    setIsBusy(true);
    setLastAgentKind('build');
    const controller = startStream();
    let previewPath: string | undefined;

    void followAgentJob({
      startUrl: '/api/agent/build',
      body: { prompt, projectId: id },
      projectId: id,
      onEvent: (event) => {
        if (event.type === 'job' && typeof event.jobId === 'string') {
          jobIdRef.current = event.jobId;
        } else if (event.type === 'step' && event.step) {
          const step = event.step as AgentStep;
          mutateProject(id, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? { ...m, steps: upsertStep(m.steps, step) } : m)),
          }));
          if (step.type === 'browser' && step.status !== 'running') setRefreshSignal((n) => n + 1);
        } else if (event.type === 'file' && event.file) {
          mutateProject(id, (p) => ({ ...p, files: mergeFileEvent(p.files, event.file) }));
        } else if (event.type === 'preview' && typeof event.path === 'string') {
          previewPath = event.path;
          mutateProject(id, (p) => ({ ...p, previewPath: event.path, previewToken: tokenFromPreviewPath(event.path) || p.previewToken }));
          setRefreshSignal((n) => n + 1);
        } else if (event.type === 'result' && event.project) {
          const result = event.project as Project;
          const cur = currentProjectRef.current;
          const finalPath = (cur && cur.id === id ? cur.previewPath : undefined) || previewPath || result.previewPath;
          replaceCurrentAndStore({ ...result, previewPath: finalPath, previewToken: tokenFromPreviewPath(finalPath) || result.previewToken || cur?.previewToken });
          finishStream(controller);
          clearRememberedJob(jobIdRef.current || undefined);
          jobIdRef.current = null;
          setRefreshSignal((n) => n + 1);
        } else if (event.type === 'delta' && typeof event.text === 'string') {
          mutateProject(id, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content + event.text, streaming: true } : m)),
          }));
        } else if (event.type === 'token') {
          mutateProject(id, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? applyTokenEvent(m, event) : m)),
          }));
        } else if (event.type === 'error') {
          streamErrorMessage(id, assistantId, String(event.message || 'The build could not finish.'), 'Build issue');
          finishStream(controller);
        }
      },
      signal: controller.signal,
    }).then(() => {
      finishStream(controller);
    }).catch((error) => {
      if (error instanceof DOMException && error.name === 'AbortError') {
        if (userCancelRef.current) {
          mutateProject(id, (p) => ({
            ...p,
            messages: finalizeAssistant(p.messages, assistantId, {}).map((m) => {
              if (m.id !== assistantId) return m;
              return {
                ...m,
                stopped: true,
                content: m.content ? `${m.content}\n\nStopped by you.` : 'Stopped by you. If files were already written, they stay in this project. Send it again when you are ready.',
                steps: (m.steps || []).map((s) => (s.status === 'running' ? { ...s, status: 'error', detail: 'Stopped by you.' } : s)),
              };
            }),
          }));
        }
        finishStream(controller);
      } else {
        streamErrorMessage(id, assistantId, error instanceof Error ? error.message : 'The build could not finish.', 'Build issue');
        finishStream(controller);
      }
    });
  }, [finishStream, mutateProject, replaceCurrentAndStore, startStream, streamErrorMessage, setCurrentOnly]);

  const iterateProject = useCallback((message: string) => {
    if (cacheKeyRef.current === GUEST_KEY) {
      showToast('Sign in to change a saved project.');
      openAuthModal();
      return;
    }
    const cur = currentProjectRef.current;
    if (!cur || cur.id !== currentProjectRef.current?.id) return;
    const projectId = cur.id;
    const assistantId = localId('msg');
    const userMessage: ChatMessage = { id: localId('msg'), role: 'user', content: message, timestamp: Date.now() };
    const assistantMessage: ChatMessage = { id: assistantId, role: 'assistant', content: '', timestamp: Date.now(), streaming: true, steps: [] };
    mutateProject(projectId, (p) => ({ ...p, messages: [...p.messages, userMessage, assistantMessage] }));
    setIsBusy(true);
    setLastAgentKind('iterate');
    const controller = startStream();
    let previewPath: string | undefined;

    void followAgentJob({
      startUrl: '/api/agent/iterate',
      body: { projectId, message },
      projectId,
      onEvent: (event) => {
        if (event.type === 'job' && typeof event.jobId === 'string') {
          jobIdRef.current = event.jobId;
        } else if (event.type === 'step' && event.step) {
          const step = event.step as AgentStep;
          mutateProject(projectId, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? { ...m, steps: upsertStep(m.steps, step) } : m)),
          }));
          if (step.type === 'browser' && step.status !== 'running') setRefreshSignal((n) => n + 1);
        } else if (event.type === 'file' && event.file) {
          mutateProject(projectId, (p) => ({ ...p, files: mergeFileEvent(p.files, event.file) }));
        } else if (event.type === 'preview' && typeof event.path === 'string') {
          previewPath = event.path;
          mutateProject(projectId, (p) => ({ ...p, previewPath: event.path, previewToken: tokenFromPreviewPath(event.path) || p.previewToken }));
          setRefreshSignal((n) => n + 1);
        } else if (event.type === 'result' && event.project) {
          const result = event.project as Project;
          const curNow = currentProjectRef.current;
          const finalPath = (curNow && curNow.id === projectId ? curNow.previewPath : undefined) || previewPath || result.previewPath;
          replaceCurrentAndStore({ ...result, previewPath: finalPath, previewToken: tokenFromPreviewPath(finalPath) || result.previewToken || curNow?.previewToken });
          finishStream(controller);
          setRefreshSignal((n) => n + 1);
        } else if (event.type === 'delta' && typeof event.text === 'string') {
          mutateProject(projectId, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content + event.text, streaming: true } : m)),
          }));
        } else if (event.type === 'token') {
          mutateProject(projectId, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? applyTokenEvent(m, event) : m)),
          }));
        } else if (event.type === 'error') {
          streamErrorMessage(projectId, assistantId, String(event.message || 'The update could not finish.'), 'Update issue');
          finishStream(controller);
        }
      },
      signal: controller.signal,
    }).then(() => {
      finishStream(controller);
    }).catch((error) => {
      if (error instanceof DOMException && error.name === 'AbortError') {
        if (userCancelRef.current) {
          mutateProject(projectId, (p) => ({
            ...p,
            messages: finalizeAssistant(p.messages, assistantId, {}).map((m) => {
              if (m.id !== assistantId) return m;
              return {
                ...m,
                stopped: true,
                content: m.content ? `${m.content}\n\nStopped by you.` : 'Stopped by you. The project is still at its last saved version.',
                steps: (m.steps || []).map((s) => (s.status === 'running' ? { ...s, status: 'error', detail: 'Stopped by you.' } : s)),
              };
            }),
          }));
        }
        finishStream(controller);
      } else {
        streamErrorMessage(projectId, assistantId, error instanceof Error ? error.message : 'The update could not finish.', 'Update issue');
        finishStream(controller);
      }
    });
  }, [finishStream, mutateProject, replaceCurrentAndStore, startStream, streamErrorMessage, showToast, openAuthModal]);

  const chatInProject = useCallback((message: string) => {
    if (cacheKeyRef.current === GUEST_KEY) {
      showToast('Sign in to chat in a saved project.');
      openAuthModal();
      return;
    }
    const cur = currentProjectRef.current;
    if (!cur) return;
    const projectId = cur.id;
    const history = cur.messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    const assistantId = localId('msg');
    const userMessage: ChatMessage = { id: localId('msg'), role: 'user', content: message, timestamp: Date.now() };
    const assistantMessage: ChatMessage = { id: assistantId, role: 'assistant', content: '', timestamp: Date.now(), streaming: true };
    mutateProject(projectId, (p) => ({ ...p, messages: [...p.messages, userMessage, assistantMessage] }));
    setIsBusy(true);
    setLastAgentKind('chat');
    const controller = startStream();

    void followAgentJob({
      startUrl: '/api/agent/chat',
      body: { message, history, projectId },
      projectId,
      onEvent: (event) => {
        if (event.type === 'job' && typeof event.jobId === 'string') {
          jobIdRef.current = event.jobId;
        } else if (event.type === 'delta' && typeof event.text === 'string') {
          mutateProject(projectId, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content + event.text } : m)),
          }));
        } else if (event.type === 'replace' && typeof event.text === 'string') {
          mutateProject(projectId, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? { ...m, content: event.text } : m)),
          }));
        } else if (event.type === 'done') {
          mutateProject(projectId, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? { ...m, content: typeof event.text === 'string' && event.text ? event.text : (m.content || 'Here is what we can do next.'), streaming: false } : m)),
          }));
        } else if (event.type === 'error') {
          mutateProject(projectId, (p) => ({
            ...p,
            messages: p.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content || `Lurk could not answer right now: ${String(event.message || '')}`, streaming: false } : m)),
          }));
        }
      },
      signal: controller.signal,
    }).then(() => {
      const latest = currentProjectRef.current;
      if (latest && latest.id === projectId) {
        mutateProject(projectId, (p) => ({
          ...p,
          messages: p.messages.map((m) => (m.id === assistantId && m.streaming ? { ...m, streaming: false, content: m.content || 'Here is what we can do next.' } : m)),
        }));
        const after = currentProjectRef.current;
        if (after && after.id === projectId) void persistProject(after);
      }
      finishStream(controller);
    }).catch((error) => {
      if (error instanceof DOMException && error.name === 'AbortError') {
        mutateProject(projectId, (p) => ({
          ...p,
          messages: finalizeAssistant(p.messages, assistantId, {}).map((m) => (m.id === assistantId ? { ...m, stopped: true, content: m.content || 'Stopped.' } : m)),
        }));
      } else {
        mutateProject(projectId, (p) => ({
          ...p,
          messages: finalizeAssistant(p.messages, assistantId, {}).map((m) => (m.id === assistantId ? { ...m, content: m.content || `Could not reach Lurk: ${error instanceof Error ? error.message : 'network error'}` } : m)),
        }));
      }
      finishStream(controller);
    });
  }, [finishStream, mutateProject, persistProject, startStream, showToast, openAuthModal]);

  const openProject = useCallback((project: Project) => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsBusy(false);
    setCurrentOnly(withPreview(project));
    setView('workspace');
    try {
      localStorage.setItem(CURRENT_KEY, project.id);
    } catch {
      // ignore
    }
  }, [setCurrentOnly]);

  const goHome = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
    abortRef.current = null;
    setIsBusy(false);
    setView('home');
    setCurrentOnly(null);
    try {
      localStorage.removeItem(CURRENT_KEY);
    } catch {
      // ignore
    }
  }, [setCurrentOnly]);

  const deleteProject = useCallback((id: string) => {
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      writeCache(cacheKeyRef.current, next);
      return next;
    });
    if (currentProjectRef.current?.id === id) setCurrentOnly(null);
    if (cacheKeyRef.current !== GUEST_KEY) {
      void apiJson<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {
        // Local deletion still holds; server may clean up later.
      });
    }
  }, [setCurrentOnly]);

  const saveFiles = useCallback((files: ProjectFile[]) => {
    const cur = currentProjectRef.current;
    if (!cur) return;
    const next: Project = { ...cur, files, updatedAt: Date.now() };
    setCurrentOnly(next);
    setProjects((prev) => {
      const merged = prev.some((p) => p.id === next.id) ? prev.map((p) => (p.id === next.id ? next : p)) : [next, ...prev];
      merged.sort((a, b) => b.updatedAt - a.updatedAt);
      if (cacheKeyRef.current !== GUEST_KEY) writeCache(cacheKeyRef.current, merged);
      return merged;
    });
    void persistProject(next).then((ok) => {
      if (ok) setRefreshSignal((n) => n + 1);
    });
  }, [persistProject, setCurrentOnly]);

  if (isAuthPath(path)) {
    return (
      <div className="app-shell auth-shell">
        <AuthPage effectiveTheme={effectiveTheme} onToggleTheme={toggleTheme} />
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    );
  }

  const legalKind = legalPageKind(path);
  if (legalKind) {
    return (
      <div className="app-shell legal-shell">
        <LegalPage kind={legalKind} />
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    );
  }

  return (
    <div className="app-shell">
      {view === 'home' && (
        <HomeView
          onBuild={startBuild}
          onOpenProject={openProject}
          onOpenProjects={() => setView('projects')}
          recentProjects={projects}
          onOpenAccount={() => setAccountOpen(true)}
          onSignIn={() => openAuthPage('/')}
          effectiveTheme={effectiveTheme}
          onToggleTheme={toggleTheme}
        />
      )}

      {view === 'projects' && (
        <ProjectsView
          projects={projects}
          onOpen={openProject}
          onDelete={deleteProject}
          onNew={goHome}
          onBack={() => setView('home')}
        />
      )}

      {view === 'workspace' && currentProject && (
        <WorkspaceView
          key={currentProject.id}
          project={currentProject}
          onBack={goHome}
          onIterate={iterateProject}
          onChat={chatInProject}
          onStop={handleStop}
          isBusy={isBusy}
          lastAgentKind={lastAgentKind}
          onSaveFiles={saveFiles}
          onReplaceProject={(next) => {
            replaceCurrentAndStore(next);
            setRefreshSignal((n) => n + 1);
          }}
          refreshSignal={refreshSignal}
          effectiveTheme={effectiveTheme}
          onToggleTheme={toggleTheme}
          onOpenAccount={() => setAccountOpen(true)}
        />
      )}

      <AuthModal />
      {accountOpen && (
        <AccountMenu
          onClose={() => setAccountOpen(false)}
          themePreference={themePreference}
          onSetTheme={setThemePreference}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
};

export const App: React.FC = () => (
  <AuthProvider>
    <LurkApp />
  </AuthProvider>
);

export default App;
