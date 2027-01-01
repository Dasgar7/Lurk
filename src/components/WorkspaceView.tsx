import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Code2,
  Copy,
  Database,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  Files,
  Globe,
  History,
  Link2,
  Loader2,
  Menu,
  Mic,
  MicOff,
  MonitorPlay,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  Share2,
  Sparkles,
  Square,
  Sun,
  Trash2,
  UserRound,
  X,
  XCircle,
} from 'lucide-react';
import type { AgentStep, Project, ProjectBackendInspection, ProjectFile, ProjectSecretMeta, ProjectVersionMeta } from '../types/lurk';
import { useDictation } from '../hooks/useDictation';
import { isQuestionMessage } from '../utils/intent';
import { downloadProjectZip } from '../utils/download';
import { apiJson } from '../utils/sse';
import { armAutoHealCycle, markAutoHealStarted, shouldArmAutoHeal } from '../utils/autoHeal';
import { canDeleteProjectFile, createProjectFile, deleteProjectFile, languageForPath, renameProjectFile } from '../utils/projectFiles';
import { MarkdownRenderer } from './MarkdownRenderer';
import { BuildProgress } from './BuildProgress';
import { CodeEditModal } from './CodeEditModal';
import { BrowserPane } from './BrowserPane';
import { PreviewPane, type PreviewIssue } from './PreviewPane';
import { HistoryPanel } from './HistoryPanel';
import { DataInspector } from './DataInspector';
import { ShareDeployModal } from './ShareDeployModal';
import type { EffectiveTheme } from '../utils/theme';

type WorkspacePanel = 'preview' | 'browser' | 'code' | 'files' | 'data' | null;

interface WorkspaceViewProps {
  project: Project;
  onBack: () => void;
  onIterate: (message: string) => void;
  onChat: (message: string) => void;
  onStop: () => void;
  isBusy: boolean;
  lastAgentKind?: 'build' | 'iterate' | 'chat' | null;
  onSaveFiles: (files: ProjectFile[]) => void;
  onReplaceProject: (project: Project) => void;
  refreshSignal: number;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
  onOpenAccount: () => void;
}

function formatBytes(length: number): string {
  if (length < 1024) return `${length} B`;
  return `${(length / 1024).toFixed(1)} KB`;
}

function StepIcon({ status }: { status: AgentStep['status'] }) {
  if (status === 'running') return <Loader2 size={15} className="spin step-spin" />;
  if (status === 'error') return <XCircle size={15} />;
  return <CheckCircle2 size={15} />;
}

function StepsList({ steps }: { steps: AgentStep[] }) {
  if (!steps.length) return null;
  return (
    <ol className="steps-list" aria-label="Agent steps">
      {steps.map((step) => (
        <li key={step.id} className={`step-item ${step.status}`}>
          <span className="step-icon"><StepIcon status={step.status} /></span>
          <span className="step-body">
            <span className="step-label">{step.label}</span>
            {step.detail && <span className="step-detail">{step.detail}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

const MicrophoneButton: React.FC<{ prompt: string; setPrompt: (v: string) => void; disabled?: boolean }> = ({ prompt, setPrompt, disabled }) => {
  const dict = useDictation(prompt, setPrompt, disabled);
  return (
    <div className="composer-mic-wrap">
      <button
        type="button"
        className={`mic-btn ${dict.listening ? 'listening' : ''}`}
        onClick={dict.toggle}
        disabled={disabled}
        aria-label={dict.listening ? 'Stop dictation' : 'Start dictation'}
        aria-pressed={dict.listening}
        title={dict.listening ? 'Stop dictation' : 'Dictate a message'}
      >
        {dict.listening ? <Square size={15} fill="currentColor" /> : dict.supported ? <Mic size={18} /> : <MicOff size={18} />}
      </button>
      {dict.notice && (
        <div className={`dictation-pop ${dict.listening ? 'live' : ''}`} role="status" aria-live="polite">
          {dict.listening && <span className="pulse-dot" />}
          <span>{dict.notice}</span>
        </div>
      )}
    </div>
  );
};

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  project,
  onBack,
  onIterate,
  onChat,
  onStop,
  isBusy,
  lastAgentKind = null,
  onSaveFiles,
  onReplaceProject,
  refreshSignal,
  effectiveTheme,
  onToggleTheme,
  onOpenAccount,
}) => {
  const [panel, setPanel] = useState<WorkspacePanel>(null);
  const [prompt, setPrompt] = useState('');
  const [wsAttachments, setWsAttachments] = useState<{ name: string; content: string }[]>([]);
  const [wsAttachNote, setWsAttachNote] = useState('');
  const [selectedPath, setSelectedPath] = useState(project.files[0]?.path || 'index.html');
  const [draft, setDraft] = useState(project.files[0]?.content || '');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [editSnippet, setEditSnippet] = useState<{ code: string; language: string } | null>(null);
  const [autoHealEnabled, setAutoHealEnabled] = useState(true);
  const [autoHealing, setAutoHealing] = useState(false);
  const [autoHealCycleArmed, setAutoHealCycleArmed] = useState(false);
  const [autoHealRepairs, setAutoHealRepairs] = useState(0);
  const [autoHealCancelled, setAutoHealCancelled] = useState(false);
  const [fileActionError, setFileActionError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [versions, setVersions] = useState<ProjectVersionMeta[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [backendData, setBackendData] = useState<ProjectBackendInspection | null>(null);
  const [secrets, setSecrets] = useState<ProjectSecretMeta[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [dataBusy, setDataBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const wsFileInputRef = useRef<HTMLInputElement>(null);
  const lastUpdatedRef = useRef(project.updatedAt);
  const wasBusyRef = useRef(isBusy);
  const healBusyRef = useRef(false);
  const draftTouchedRef = useRef(false);

  const selectedFile = useMemo(
    () => project.files.find((f) => f.path === selectedPath) || null,
    [project.files, selectedPath]
  );
  const dirty = Boolean(selectedFile) && draftTouchedRef.current && draft !== selectedFile?.content;

  useEffect(() => {
    const files = project.files;
    if (!files.some((f) => f.path === selectedPath)) {
      const first = files[0];
      setSelectedPath(first?.path || 'index.html');
      setDraft(first?.content || '');
    }
  }, [project.files, selectedPath]);

  useEffect(() => {
    if (project.updatedAt !== lastUpdatedRef.current) {
      lastUpdatedRef.current = project.updatedAt;
      // New build result or saved file: show the saved content, not a stale draft.
      draftTouchedRef.current = false;
    }
  }, [project.updatedAt]);

  // When an agent build finishes, open the live preview on the result and arm one auto-heal pass.
  useEffect(() => {
    if (wasBusyRef.current && !isBusy) {
      if (shouldArmAutoHeal(lastAgentKind) || lastAgentKind === 'build' || lastAgentKind === 'iterate') {
        setPanel('preview');
      }
      if (healBusyRef.current) {
        healBusyRef.current = false;
        setAutoHealing(false);
      } else if (shouldArmAutoHeal(lastAgentKind)) {
        const next = armAutoHealCycle();
        setAutoHealCycleArmed(next.cycleArmed);
        setAutoHealRepairs(next.repairsThisCycle);
        setAutoHealCancelled(next.cancelled);
      }
    }
    wasBusyRef.current = isBusy;
  }, [isBusy, autoHealing, lastAgentKind]);

  // Load the selected file into the editor when files first arrive or change on disk,
  // unless the user is in the middle of typing in that file.
  useEffect(() => {
    if (!selectedFile) {
      setDraft('');
      return;
    }
    if (!draftTouchedRef.current) setDraft(selectedFile.content);
  }, [selectedFile?.path, selectedFile?.content]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: 'end' });
  }, [project.messages]);

  // Keep the composer above the phone keyboard: track the visible viewport.
  useEffect(() => {
    const vv = window.visualViewport;
    const root = rootRef.current;
    if (!vv || !root) return;
    const update = () => {
      const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      root.style.setProperty('--vv-bottom', `${Math.round(offset)}px`);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 44), 150)}px`;
  }, [prompt]);

  const openPanel = (next: Exclude<WorkspacePanel, null>) => {
    setPanel(next);
  };

  const loadVersions = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await apiJson<{ versions: ProjectVersionMeta[] }>(`/api/projects/${encodeURIComponent(project.id)}/versions`);
      setVersions(Array.isArray(result.versions) ? result.versions : []);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Could not load checkpoints.');
    } finally {
      setHistoryLoading(false);
    }
  }, [project.id]);

  const loadBackend = useCallback(async () => {
    setDataLoading(true);
    setDataError(null);
    try {
      const result = await apiJson<ProjectBackendInspection>(`/api/projects/${encodeURIComponent(project.id)}/backend`);
      setBackendData(result);
      const secretResult = await apiJson<{ secrets: ProjectSecretMeta[] }>(`/api/projects/${encodeURIComponent(project.id)}/secrets`);
      setSecrets(Array.isArray(secretResult.secrets) ? secretResult.secrets : []);
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Could not load live data.');
    } finally {
      setDataLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    if (historyOpen) void loadVersions();
  }, [historyOpen, loadVersions, project.updatedAt]);

  useEffect(() => {
    if (panel === 'data') void loadBackend();
  }, [panel, loadBackend, project.updatedAt]);

  const restoreVersion = async (versionId: string) => {
    if (isBusy) return;
    setRestoringId(versionId);
    setHistoryError(null);
    try {
      const result = await apiJson<{ project: Project; versions: ProjectVersionMeta[] }>(
        `/api/projects/${encodeURIComponent(project.id)}/versions/${encodeURIComponent(versionId)}/restore`,
        { method: 'POST' }
      );
      onReplaceProject(result.project);
      setVersions(Array.isArray(result.versions) ? result.versions : []);
      draftTouchedRef.current = false;
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Could not restore that checkpoint.');
    } finally {
      setRestoringId(null);
    }
  };

  const deleteBackendRecord = async (collection: string, recordId: string) => {
    if (!window.confirm(`Delete this ${collection} record?`)) return;
    setDataBusy(true);
    setDataError(null);
    try {
      const result = await apiJson<{ backend: ProjectBackendInspection }>(
        `/api/projects/${encodeURIComponent(project.id)}/backend/collections/${encodeURIComponent(collection)}/${encodeURIComponent(recordId)}`,
        { method: 'DELETE' }
      );
      setBackendData(result.backend);
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Could not delete that record.');
    } finally {
      setDataBusy(false);
    }
  };

  const deleteBackendKv = async (key: string) => {
    if (!window.confirm(`Delete key "${key}"?`)) return;
    setDataBusy(true);
    setDataError(null);
    try {
      const result = await apiJson<{ backend: ProjectBackendInspection }>(
        `/api/projects/${encodeURIComponent(project.id)}/backend/kv/${encodeURIComponent(key)}`,
        { method: 'DELETE' }
      );
      setBackendData(result.backend);
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Could not delete that key.');
    } finally {
      setDataBusy(false);
    }
  };

  const resetBackend = async () => {
    if (!window.confirm('Reset all live data for this project? This cannot be undone.')) return;
    setDataBusy(true);
    setDataError(null);
    try {
      const result = await apiJson<{ backend: ProjectBackendInspection }>(
        `/api/projects/${encodeURIComponent(project.id)}/backend/reset`,
        { method: 'POST' }
      );
      setBackendData(result.backend);
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Could not reset live data.');
    } finally {
      setDataBusy(false);
    }
  };

  const addAttachments = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const next = [...wsAttachments];
    let note = '';
    for (const file of Array.from(files)) {
      if (next.length >= 3) {
        note = 'You can add up to 3 files.';
        break;
      }
      const textLike = file.type.startsWith('text/') || /\.(txt|md|markdown|json|csv|html|css|js|jsx|ts|tsx|py|svg|xml|yml|yaml|log|sql|sh)$/i.test(file.name);
      if (!textLike) {
        note = 'Only text and code files can be added for now.';
        continue;
      }
      if (file.size > 120000) {
        note = `${file.name} is too big. The limit is 120 KB.`;
        continue;
      }
      try {
        const content = await file.text();
        next.push({ name: file.name, content: content.slice(0, 40000) });
      } catch {
        note = `Could not read ${file.name}.`;
      }
    }
    setWsAttachments(next);
    setWsAttachNote(note);
  };

  const submitMessage = () => {
    const text = prompt.trim();
    if (!text || isBusy) return;
    const withFiles = wsAttachments.length
      ? `${text}\n\nAttached files:\n${wsAttachments.map((file) => `--- ${file.name} ---\n${file.content}`).join('\n\n')}`
      : text;
    setPrompt('');
    setWsAttachments([]);
    setWsAttachNote('');
    if (isQuestionMessage(text)) onChat(withFiles);
    else onIterate(withFiles);
  };

  const pickFile = (path: string) => {
    if (path === selectedPath) return;
    if (dirty && !window.confirm('Discard unsaved changes in this file?')) return;
    const file = project.files.find((f) => f.path === path);
    draftTouchedRef.current = false;
    setSelectedPath(path);
    setDraft(file?.content || '');
  };

  const saveDraft = () => {
    if (!selectedFile) return;
    const now = Date.now();
    const next = project.files.map((f) => (f.path === selectedPath ? { ...f, content: draft, updatedAt: now } : f));
    draftTouchedRef.current = false;
    onSaveFiles(next);
  };

  const copyFile = async (file: ProjectFile) => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedPath(file.path);
      window.setTimeout(() => setCopiedPath((prev) => (prev === file.path ? null : prev)), 1500);
    } catch {
      // ignore
    }
  };

  const previewErrorReport = (issues: PreviewIssue[]) =>
    issues
      .slice(0, 6)
      .map((issue, index) => `${index + 1}. ${issue.message}${issue.filename ? ` (${issue.filename}${issue.lineno ? `:${issue.lineno}` : ''})` : ''}${issue.stack ? `\n${issue.stack}` : ''}`)
      .join('\n\n');

  const fixPreviewErrors = (issues: PreviewIssue[]) => {
    if (!issues.length || isBusy) return;
    onIterate(`The live preview threw these errors. Fix them and keep the project working:\n\n${previewErrorReport(issues)}`);
  };

  const autoHealPreviewErrors = useCallback((issues: PreviewIssue[]) => {
    if (!issues.length || isBusy || autoHealing) return;
    healBusyRef.current = true;
    setAutoHealing(true);
    setAutoHealRepairs((count) => markAutoHealStarted(count));
    onIterate(`The live preview threw these runtime errors after the latest build. Repair them in one targeted pass and keep the project working:\n\n${previewErrorReport(issues)}`);
  }, [autoHealing, isBusy, onIterate]);

  const cancelAutoHeal = () => {
    setAutoHealCancelled(true);
    setAutoHealing(false);
    healBusyRef.current = true;
    onStop();
  };

  const copyPreviewLink = async () => {
    if (!project.previewPath) return;
    const url = new URL(project.previewPath, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1600);
    } catch {
      window.prompt('Copy this preview link', url);
    }
  };

  const createFile = () => {
    const name = window.prompt('New file name', 'about.html');
    if (!name) return;
    const result = createProjectFile(project.files, name);
    if (result.error || !result.path) {
      setFileActionError(result.error || 'Could not create that file.');
      return;
    }
    setFileActionError(null);
    draftTouchedRef.current = false;
    onSaveFiles(result.files);
    setSelectedPath(result.path);
    setDraft(result.files.find((file) => file.path === result.path)?.content || '');
    setPanel('code');
  };

  const renameFile = (path: string) => {
    const name = window.prompt('Rename file', path);
    if (!name || name === path) return;
    const result = renameProjectFile(project.files, path, name);
    if (result.error || !result.path) {
      setFileActionError(result.error || 'Could not rename that file.');
      return;
    }
    setFileActionError(null);
    onSaveFiles(result.files);
    if (selectedPath === path) setSelectedPath(result.path);
  };

  const removeFile = (path: string) => {
    if (!canDeleteProjectFile(path)) {
      setFileActionError('index.html is required and cannot be deleted.');
      return;
    }
    if (!window.confirm(`Delete ${path}?`)) return;
    const result = deleteProjectFile(project.files, path);
    if (result.error) {
      setFileActionError(result.error);
      return;
    }
    setFileActionError(null);
    onSaveFiles(result.files);
  };

  const applyCodeEdit = (code: string, path: string, language: string) => {
    const existing = project.files.find((f) => f.path === path);
    const now = Date.now();
    const next = existing
      ? project.files.map((f) => (f.path === path ? { ...f, content: code, updatedAt: now } : f))
      : [...project.files, { path, language: languageForPath(path), content: code, updatedAt: now }];
    draftTouchedRef.current = false;
    onSaveFiles(next);
    setSelectedPath(path);
    setDraft(code);
    setEditSnippet(null);
    setPanel('code');
  };

  const lastAssistant = [...project.messages].reverse().find((m) => m.role === 'assistant');
  const streamingAny = project.messages.some((m) => m.streaming);

  return (
    <div className="workspace-view minimal-workspace" ref={rootRef}>
      <header className="ws-topbar minimal-topbar">
        <div className="ws-topbar-side">
          <button type="button" className="icon-btn" onClick={onBack} aria-label="Projects menu" title="Projects">
            <Menu size={19} />
          </button>
        </div>
        <div className="ws-topbar-title">
          <h1 className="ws-title truncate">{project.name}</h1>
        </div>
        <div className="row gap-1 ws-topbar-side end">
          <button
            type="button"
            className={`btn btn-sm ws-preview-btn ${panel === 'preview' ? 'active' : ''}`}
            onClick={() => setPanel(panel === 'preview' ? null : 'preview')}
            aria-pressed={panel === 'preview'}
          >
            <MonitorPlay size={15} />
            <span>Preview</span>
          </button>
          <details className="ws-more">
            <summary className="icon-btn" aria-label="More project tools" title="More">
              <MoreHorizontal size={18} />
            </summary>
            <div className="ws-more-menu" role="menu">
              <button type="button" onClick={() => openPanel('browser')}><Globe size={15} /> Browser</button>
              <button type="button" onClick={() => openPanel('code')}><Code2 size={15} /> Code</button>
              <button type="button" onClick={() => openPanel('files')}><Files size={15} /> Files</button>
              <button type="button" onClick={() => openPanel('data')}><Database size={15} /> Data and secrets</button>
              <button type="button" onClick={() => setHistoryOpen(true)}><History size={15} /> History</button>
              <button type="button" onClick={() => setShareOpen(true)}><Share2 size={15} /> Share</button>
              <button type="button" onClick={() => downloadProjectZip(project)}><Download size={15} /> Download ZIP</button>
              <button type="button" onClick={onToggleTheme}>{effectiveTheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />} Theme</button>
              <button type="button" onClick={onOpenAccount}><UserRound size={15} /> Account</button>
            </div>
          </details>
        </div>
      </header>

      <div className={`ws-simple ${panel ? 'with-panel' : ''}`}>
        <section className="ws-chat-pane" aria-label="Chat with Lurk">
          <div className="ws-chat-head">
            <div className="row gap-2">
              <span className="gnx-avatar"><Sparkles size={15} /></span>
              <div>
                <div className="strong">Lurk</div>
                <div className="muted tiny">{streamingAny ? (isBusy ? 'Working...' : 'Responding...') : 'Ready to build and fix'}</div>
              </div>
            </div>
            <span className="badge badge-soft">{project.files.length} files</span>
          </div>

          <div className="ws-messages" role="log" aria-live="polite">
            {project.messages.length === 0 && (
              <div className="ws-empty-chat">
                <div className="gnx-avatar"><Sparkles size={17} /></div>
                <p className="strong">Tell Lurk what to build or change.</p>
                <p className="muted small">It plans, writes files, tests in the real browser, and fixes problems. You can also ask questions about your project.</p>
              </div>
            )}
            {project.messages.map((message) => (
              <article key={message.id} className={`msg ${message.role}`}>
                <div className={`msg-bubble ${message.role}`}>
                  {message.role === 'assistant' && message.steps && message.steps.length > 0 && (
                    <BuildProgress
                      steps={message.steps}
                      startedAt={message.timestamp}
                      busy={Boolean(message.streaming || (isBusy && message.id === lastAssistant?.id))}
                      content={message.content}
                      onEditCode={(code, language) => { setEditSnippet({ code, language }); }}
                    />
                  )}
                  {message.content && !(message.role === 'assistant' && message.steps && message.steps.length > 0) ? (
                    <MarkdownRenderer
                      content={message.content}
                      onEditCode={message.role === 'assistant' ? (code, language) => { setEditSnippet({ code, language }); } : undefined}
                    />
                  ) : message.role === 'assistant' && message.streaming && (!message.steps || message.steps.length === 0) ? (
                    <div className="thinking-line"><span className="pulse-dot" /> Thinking...</div>
                  ) : null}
                  {message.preview && (
                    <button type="button" className="preview-result-btn" onClick={() => setPanel('preview')}>
                      <MonitorPlay size={16} />
                      <span>
                        <strong>{message.preview.name}</strong>
                        <small>{message.preview.files} files ready - open live preview</small>
                      </span>
                    </button>
                  )}
                  {message.role === 'user' && <span className="msg-time">{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
                </div>
              </article>
            ))}
            {isBusy && streamingAny && !lastAssistant?.steps?.length && !lastAssistant?.content && (
              <div className="msg assistant">
                <div className="msg-bubble assistant"><div className="thinking-line"><span className="pulse-dot" /> Working on it...</div></div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <form
            className="composer ws-composer home-composer"
            onSubmit={(e) => {
              e.preventDefault();
              submitMessage();
            }}
          >
            <textarea
              ref={textareaRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitMessage();
                }
              }}
              rows={1}
              placeholder={isBusy ? 'Lurk is working...' : 'Describe a change, or ask a question...'}
              aria-label="Message Lurk"
              className="composer-input"
              disabled={isBusy}
            />
            {wsAttachments.length > 0 && (
              <div className="composer-files">
                {wsAttachments.map((a, i) => (
                  <span key={a.name + i} className="file-chip">
                    <FileText size={13} />
                    <span className="truncate">{a.name}</span>
                    <button type="button" aria-label={`Remove ${a.name}`} onClick={() => setWsAttachments((prev) => prev.filter((_, idx) => idx !== i))}>
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {wsAttachNote && <div className="attach-note" role="status">{wsAttachNote}</div>}
            <div className="composer-row">
              <button
                type="button"
                className="mic-btn plus-btn"
                onClick={() => wsFileInputRef.current?.click()}
                aria-label="Add files"
                title="Add text or code files"
                disabled={isBusy}
              >
                <Plus size={20} />
              </button>
              <input
                ref={wsFileInputRef}
                type="file"
                multiple
                className="composer-file-input"
                accept=".txt,.md,.markdown,.json,.csv,.html,.css,.js,.jsx,.ts,.tsx,.py,.svg,.xml,.yml,.yaml,.log,.sql,.sh,text/*"
                onChange={(e) => {
                  void addAttachments(e.target.files);
                  e.target.value = '';
                }}
              />
              <div className="composer-actions">
                <MicrophoneButton prompt={prompt} setPrompt={setPrompt} disabled={isBusy} />
                {isBusy ? (
                  <button type="button" className="send-btn stop" onClick={onStop} aria-label="Stop">
                    <Square size={15} fill="currentColor" />
                  </button>
                ) : (
                  <button type="submit" className="send-btn" disabled={!prompt.trim()} aria-label="Send message">
                    <ArrowUp size={19} strokeWidth={2.4} />
                  </button>
                )}
              </div>
            </div>
          </form>
        </section>

        {panel && (
          <section className="ws-side-panel" aria-label="Project panel">
            <div className="ws-side-head">
              <strong>
                {panel === 'preview' ? 'Preview' : panel === 'browser' ? 'Browser' : panel === 'code' ? 'Code' : panel === 'files' ? 'Files' : 'Data and secrets'}
              </strong>
              <div className="row gap-1">
                {panel === 'preview' && (
                  <button type="button" className="icon-btn" onClick={() => void copyPreviewLink()} aria-label="Copy preview link" title={copiedLink ? 'Preview link copied' : 'Copy preview link'} disabled={!project.previewPath}>
                    {copiedLink ? <Check size={17} /> : <Link2 size={17} />}
                  </button>
                )}
                <button type="button" className="icon-btn" onClick={() => setPanel(null)} aria-label="Close panel" title="Back to chat">
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="ws-side-body">
              {panel === 'preview' && (
                <PreviewPane
                  project={project}
                  refreshSignal={refreshSignal}
                  agentBusy={isBusy}
                  autoHealEnabled={autoHealEnabled}
                  autoHealing={autoHealing}
                  autoHealCycleArmed={autoHealCycleArmed}
                  autoHealRepairs={autoHealRepairs}
                  autoHealCancelled={autoHealCancelled}
                  onFixErrors={fixPreviewErrors}
                  onAutoHeal={autoHealPreviewErrors}
                  onCancelAutoHeal={cancelAutoHeal}
                  onToggleAutoHeal={setAutoHealEnabled}
                />
              )}

              {panel === 'browser' && <BrowserPane project={project} refreshSignal={refreshSignal} agentBusy={isBusy} />}

              {panel === 'code' && (
                <div className="code-pane">
                  <div className="pane-toolbar">
                    <div className="file-tree" role="tablist" aria-label="Project files">
                      {project.files.map((file) => (
                        <button
                          key={file.path}
                          type="button"
                          className={`file-chip ${selectedPath === file.path ? 'active' : ''} ${file.path === 'index.html' ? 'entry' : ''}`}
                          onClick={() => pickFile(file.path)}
                        >
                          <FileCode2 size={13} />
                          {file.path}
                          {selectedPath === file.path && dirty && <Circle size={7} fill="currentColor" />}
                        </button>
                      ))}
                    </div>
                    <div className="row gap-2">
                      <button type="button" className="icon-btn" onClick={createFile} disabled={isBusy} aria-label="New file" title="New file">
                        <FilePlus2 size={16} />
                      </button>
                      {selectedFile && selectedFile.path !== 'index.html' && (
                        <button type="button" className="icon-btn" onClick={() => renameFile(selectedFile.path)} disabled={isBusy} aria-label="Rename file" title="Rename">
                          <Pencil size={16} />
                        </button>
                      )}
                      {selectedFile && canDeleteProjectFile(selectedFile.path) && (
                        <button type="button" className="icon-btn" onClick={() => removeFile(selectedFile.path)} disabled={isBusy} aria-label="Delete file" title="Delete">
                          <Trash2 size={16} />
                        </button>
                      )}
                      {selectedFile && (
                        <button type="button" className="icon-btn" onClick={() => void copyFile({ ...selectedFile, content: draft })} aria-label="Copy file" title="Copy">
                          {copiedPath === selectedFile.path ? <Check size={16} /> : <Copy size={16} />}
                        </button>
                      )}
                      <button type="button" className="icon-btn" disabled={!dirty || isBusy} onClick={saveDraft} aria-label="Save file" title="Save">
                        <Check size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="code-editor-wrap">
                    <textarea
                      className="code-editor"
                      value={draft}
                      onChange={(e) => {
                        draftTouchedRef.current = true;
                        setDraft(e.target.value);
                      }}
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      autoComplete="off"
                      aria-label={`Edit ${selectedPath}`}
                      wrap="off"
                      disabled={isBusy}
                    />
                  </div>
                  <div className="code-status">
                    <span>{selectedPath}</span>
                    <span>{dirty ? 'Unsaved changes' : 'Saved'} - {draft.split('\n').length} lines - {formatBytes(draft.length)}</span>
                  </div>
                </div>
              )}

              {panel === 'files' && (
                <div className="files-pane">
                  <div className="pane-toolbar">
                    <div>
                      <div className="strong">{project.files.length} project files</div>
                      <div className="muted tiny">{project.summary || `${project.files.length} files`}</div>
                    </div>
                    <div className="row gap-2">
                      <button type="button" className="icon-btn" onClick={createFile} disabled={isBusy} aria-label="New file" title="New file">
                        <FilePlus2 size={16} />
                      </button>
                      <button type="button" className="icon-btn" onClick={() => downloadProjectZip(project)} aria-label="Download ZIP" title="Download ZIP">
                        <Download size={16} />
                      </button>
                    </div>
                  </div>
                  {fileActionError && <div className="notice notice-error file-action-error" role="alert">{fileActionError}</div>}
                  <div className="file-list">
                    {project.files.map((file) => (
                      <article key={file.path} className={`file-card ${file.path === 'index.html' ? 'entry' : ''}`}>
                        <div className="file-card-icon"><FileCode2 size={19} /></div>
                        <div className="grow min-w-0">
                          <div className="strong truncate">{file.path}{file.path === 'index.html' ? ' - entry' : ''}</div>
                          <div className="muted tiny">{file.language} - {formatBytes(file.content.length)} - {file.content.split('\n').length} lines</div>
                        </div>
                        <div className="row gap-1">
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => void copyFile(file)} aria-label={`Copy ${file.path}`} title="Copy whole file">
                            {copiedPath === file.path ? <Check size={15} /> : <Copy size={15} />}
                          </button>
                          <button type="button" className="icon-btn icon-btn-sm" onClick={() => { pickFile(file.path); setPanel('code'); }} aria-label={`Edit ${file.path}`} title="Edit">
                            <Code2 size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            onClick={() => removeFile(file.path)}
                            disabled={isBusy || !canDeleteProjectFile(file.path)}
                            aria-label={canDeleteProjectFile(file.path) ? `Delete ${file.path}` : 'index.html cannot be deleted'}
                            title={canDeleteProjectFile(file.path) ? `Delete ${file.path}` : 'index.html cannot be deleted'}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}

              {panel === 'data' && (
                <DataInspector
                  data={backendData}
                  secrets={secrets}
                  loading={dataLoading}
                  error={dataError}
                  busy={dataBusy}
                  onRefresh={() => void loadBackend()}
                  onDeleteRecord={(collection, recordId) => void deleteBackendRecord(collection, recordId)}
                  onDeleteKv={(key) => void deleteBackendKv(key)}
                  onReset={() => void resetBackend()}
                  onSaveSecret={async (name, value) => {
                    setDataBusy(true);
                    try {
                      const result = await apiJson<{ secrets: ProjectSecretMeta[] }>(`/api/projects/${encodeURIComponent(project.id)}/secrets/${encodeURIComponent(name)}`, {
                        method: 'PUT',
                        body: JSON.stringify({ value }),
                      });
                      setSecrets(Array.isArray(result.secrets) ? result.secrets : []);
                    } catch (error) {
                      setDataError(error instanceof Error ? error.message : 'Could not save that secret.');
                    } finally {
                      setDataBusy(false);
                    }
                  }}
                  onDeleteSecret={async (name) => {
                    setDataBusy(true);
                    try {
                      const result = await apiJson<{ secrets: ProjectSecretMeta[] }>(`/api/projects/${encodeURIComponent(project.id)}/secrets/${encodeURIComponent(name)}`, {
                        method: 'DELETE',
                      });
                      setSecrets(Array.isArray(result.secrets) ? result.secrets : []);
                    } catch (error) {
                      setDataError(error instanceof Error ? error.message : 'Could not delete that secret.');
                    } finally {
                      setDataBusy(false);
                    }
                  }}
                />
              )}
            </div>
          </section>
        )}
      </div>

      <HistoryPanel
        open={historyOpen}
        versions={versions}
        loading={historyLoading}
        error={historyError}
        restoringId={restoringId}
        disabled={isBusy}
        onClose={() => setHistoryOpen(false)}
        onRefresh={() => void loadVersions()}
        onRestore={(versionId) => void restoreVersion(versionId)}
      />
      <ShareDeployModal open={shareOpen} project={project} onClose={() => setShareOpen(false)} />

      {editSnippet && (
        <CodeEditModal
          code={editSnippet.code}
          language={editSnippet.language}
          existingPaths={project.files.map((f) => f.path)}
          saveLabel="Save to project"
          onClose={() => setEditSnippet(null)}
          onSave={(code, path) => applyCodeEdit(code, path, editSnippet.language)}
        />
      )}
    </div>
  );
};
