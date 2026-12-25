import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Code2,
  Copy,
  Download,
  FileCode2,
  FilePlus2,
  Files,
  Globe,
  History,
  LayoutPanelLeft,
  Link2,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorPlay,
  Moon,
  Pencil,
  Share2,
  Sparkles,
  Square,
  Sun,
  Database,
  Trash2,
  UserRound,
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

type WorkspaceTab = 'preview' | 'browser' | 'code' | 'files' | 'data' | 'split';
type MobileTab = 'chat' | Exclude<WorkspaceTab, 'split'>;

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
  const [tab, setTab] = useState<WorkspaceTab>('preview');
  const [mobileTab, setMobileTab] = useState<MobileTab>('chat');
  const [prompt, setPrompt] = useState('');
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
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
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
        setTab('preview');
        setMobileTab('preview');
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

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 44), 150)}px`;
  }, [prompt]);

  const openTab = (next: WorkspaceTab) => {
    setTab(next);
    setMobileTab(next === 'split' ? 'code' : next);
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
    if (tab === 'data') void loadBackend();
  }, [tab, loadBackend, project.updatedAt]);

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

  const submitMessage = () => {
    const text = prompt.trim();
    if (!text || isBusy) return;
    setPrompt('');
    if (isQuestionMessage(text)) onChat(text);
    else onIterate(text);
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
    openTab('code');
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
    openTab('code');
  };

  const lastAssistant = [...project.messages].reverse().find((m) => m.role === 'assistant');
  const streamingAny = project.messages.some((m) => m.streaming);

  return (
    <div className="workspace-view">
      <header className="ws-topbar">
        <div className="ws-topbar-side">
          <button type="button" className="icon-btn" onClick={onBack} aria-label="Home" title="Home">
            <Home size={19} />
          </button>
        </div>
        <div className="ws-topbar-title">
          <h1 className="ws-title truncate">{project.name}</h1>
        </div>
        <div className="row gap-1 ws-topbar-side end">
          <button type="button" className="icon-btn" onClick={() => setHistoryOpen(true)} aria-label="Project history" title="History">
            <History size={18} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setShareOpen(true)} aria-label="Share or deploy" title="Share / Deploy">
            <Share2 size={18} />
          </button>
          <button type="button" className="icon-btn" onClick={() => void copyPreviewLink()} aria-label="Copy preview link" title={copiedLink ? 'Preview link copied' : 'Copy preview link'} disabled={!project.previewPath}>
            {copiedLink ? <Check size={18} /> : <Link2 size={18} />}
          </button>
          <button type="button" className="icon-btn" onClick={() => downloadProjectZip(project)} aria-label="Download project ZIP" title="Download ZIP">
            <Download size={18} />
          </button>
          <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label={effectiveTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title="Switch theme">
            {effectiveTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button type="button" className="icon-btn" onClick={onOpenAccount} aria-label="Account and theme" title="Account">
            <UserRound size={18} />
          </button>
        </div>
      </header>

      <div className="ws-layout">
        <section className={`ws-chat-pane ${mobileTab === 'chat' ? 'mobile-active' : ''}`} aria-label="Chat with Lurk">
          <div className="ws-chat-head">
            <div className="row gap-2">
              <span className="gnx-avatar"><Sparkles size={15} /></span>
              <div>
                <div className="strong">Lurk</div>
                <div className="muted tiny">{streamingAny ? (isBusy ? 'Working…' : 'Responding…') : 'Ready to build and fix'}</div>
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
                    <button type="button" className="preview-result-btn" onClick={() => openTab('preview')}>
                      <MonitorPlay size={16} />
                      <span>
                        <strong>{message.preview.name}</strong>
                        <small>{message.preview.files} files ready · open live preview</small>
                      </span>
                    </button>
                  )}
                  {message.role === 'user' && <span className="msg-time">{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
                </div>
              </article>
            ))}
            {isBusy && streamingAny && !lastAssistant?.steps?.length && !lastAssistant?.content && (
              <div className="msg assistant">
                <div className="msg-bubble assistant"><div className="thinking-line"><span className="pulse-dot" /> Working on it…</div></div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <form
            className="composer ws-composer"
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
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submitMessage();
                }
              }}
              rows={1}
              placeholder={isBusy ? 'Lurk is working…' : 'Describe a change, or ask a question…'}
              aria-label="Message Lurk"
              className="composer-input"
              disabled={isBusy}
            />
            <div className="composer-row">
              <div className="ws-composer-left">
                <MicrophoneButton prompt={prompt} setPrompt={setPrompt} disabled={isBusy} />
              </div>
              <div className="composer-actions">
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

        <section className={`ws-main-pane ${mobileTab !== 'chat' ? 'mobile-active' : ''}`} aria-label="Project workspace">
          <div className="ws-tabs" role="tablist" aria-label="Workspace views">
            {([
              { id: 'preview', label: 'Preview', icon: <MonitorPlay size={16} /> },
              { id: 'split', label: 'Split', icon: <LayoutPanelLeft size={16} /> },
              { id: 'browser', label: 'Browser', icon: <Globe size={16} /> },
              { id: 'code', label: 'Code', icon: <Code2 size={16} /> },
              { id: 'files', label: 'Files', icon: <Files size={16} /> },
              { id: 'data', label: 'Data', icon: <Database size={16} /> },
            ] as Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }>).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`ws-tab ${tab === item.id ? 'active' : ''} ${item.id === 'split' ? 'ws-tab-split' : ''}`}
                onClick={() => openTab(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.id === 'preview' && <span className="tab-live-dot" title="Live preview" />}
              </button>
            ))}
          </div>

          <div className="ws-panel">
            <div className={`workspace-stage ${tab === 'split' ? 'split-active' : ''} ${tab === 'files' || tab === 'data' ? 'pane-hidden' : ''}`}>
            <div className={`preview-tab-pane ${tab === 'preview' || tab === 'split' ? '' : 'pane-hidden'}`}>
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
            </div>
            <div className={`browser-tab-pane ${tab === 'browser' ? '' : 'pane-hidden'}`}>
              <BrowserPane project={project} refreshSignal={refreshSignal} agentBusy={isBusy} />
            </div>

            {(tab === 'code' || tab === 'split') && (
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
                    <button type="button" className="icon-btn" onClick={() => openTab('preview')} aria-label="Open preview" title="Preview">
                      <MonitorPlay size={16} />
                    </button>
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
                  <span>{dirty ? 'Unsaved changes' : 'Saved'} · {draft.split('\n').length} lines · {formatBytes(draft.length)}</span>
                </div>
              </div>
            )}
            </div>

            {tab === 'files' && (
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
                        <div className="strong truncate">{file.path}{file.path === 'index.html' ? ' · entry' : ''}</div>
                        <div className="muted tiny">{file.language} · {formatBytes(file.content.length)} · {file.content.split('\n').length} lines</div>
                      </div>
                      <div className="row gap-1">
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => void copyFile(file)} aria-label={`Copy ${file.path}`} title="Copy whole file">
                          {copiedPath === file.path ? <Check size={15} /> : <Copy size={15} />}
                        </button>
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => renameFile(file.path)} disabled={isBusy || file.path === 'index.html'} aria-label={`Rename ${file.path}`} title="Rename">
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          onClick={() => {
                            pickFile(file.path);
                            openTab('code');
                          }}
                          aria-label={`Edit ${file.path}`}
                          title="Edit"
                        >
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

            {tab === 'data' && (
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
      </div>

      <nav className="mobile-nav" aria-label="Workspace navigation">
        <button type="button" className={`mobile-nav-btn ${mobileTab === 'chat' ? 'active' : ''}`} onClick={() => setMobileTab('chat')}>
          <MessageSquare size={19} />
          <span>Chat</span>
          {isBusy && <span className="pulse-dot nav-pulse" />}
        </button>
        {([
          { id: 'preview', label: 'Preview', icon: <MonitorPlay size={19} /> },
          { id: 'browser', label: 'Browser', icon: <Globe size={19} /> },
          { id: 'code', label: 'Code', icon: <Code2 size={19} /> },
          { id: 'files', label: 'Files', icon: <Files size={19} /> },
          { id: 'data', label: 'Data', icon: <Database size={19} /> },
        ] as Array<{ id: Exclude<WorkspaceTab, 'split'>; label: string; icon: React.ReactNode }>).map((item) => (
          <button key={item.id} type="button" className={`mobile-nav-btn ${mobileTab === item.id ? 'active' : ''}`} onClick={() => openTab(item.id)}>
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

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
