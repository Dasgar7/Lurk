import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  Files,
  Globe,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  Moon,
  Pencil,
  RefreshCw,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  UserRound,
  XCircle,
} from 'lucide-react';
import type { AgentStep, FileLanguage, Project, ProjectFile } from '../types/lurk';
import { useDictation } from '../hooks/useDictation';
import { isQuestionMessage } from '../utils/intent';
import { downloadProjectZip } from '../utils/download';
import { MarkdownRenderer } from './MarkdownRenderer';
import { CodeEditModal } from './CodeEditModal';
import { BrowserPane } from './BrowserPane';
import type { EffectiveTheme } from '../utils/theme';

type WorkspaceTab = 'preview' | 'browser' | 'code' | 'files';
type MobileTab = 'chat' | WorkspaceTab;

interface WorkspaceViewProps {
  project: Project;
  onBack: () => void;
  onIterate: (message: string) => void;
  onChat: (message: string) => void;
  onStop: () => void;
  isBusy: boolean;
  onSaveFiles: (files: ProjectFile[]) => void;
  refreshSignal: number;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
  onOpenAccount: () => void;
}

function inferenceLanguage(path: string): FileLanguage {
  const lower = path.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  return 'plaintext';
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
  onSaveFiles,
  refreshSignal,
  effectiveTheme,
  onToggleTheme,
  onOpenAccount,
}) => {
  const [tab, setTab] = useState<WorkspaceTab>('preview');
  const [mobileTab, setMobileTab] = useState<MobileTab>('chat');
  const [prompt, setPrompt] = useState('');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'phone'>('desktop');
  const [previewNonce, setPreviewNonce] = useState(0);
  const [selectedPath, setSelectedPath] = useState(project.files[0]?.path || 'index.html');
  const [draft, setDraft] = useState(project.files[0]?.content || '');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [editSnippet, setEditSnippet] = useState<{ code: string; language: string } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastUpdatedRef = useRef(project.updatedAt);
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
      setPreviewNonce((n) => n + 1);
      // New build result or saved file: show the saved content, not a stale draft.
      draftTouchedRef.current = false;
    }
  }, [project.updatedAt]);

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
    setMobileTab(next);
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

  const applyCodeEdit = (code: string, path: string, language: string) => {
    const existing = project.files.find((f) => f.path === path);
    const now = Date.now();
    const next = existing
      ? project.files.map((f) => (f.path === path ? { ...f, content: code, updatedAt: now } : f))
      : [...project.files, { path, language: inferenceLanguage(path), content: code, updatedAt: now }];
    draftTouchedRef.current = false;
    onSaveFiles(next);
    setSelectedPath(path);
    setDraft(code);
    setEditSnippet(null);
    openTab('code');
  };

  const lastAssistant = [...project.messages].reverse().find((m) => m.role === 'assistant');
  const streamingAny = project.messages.some((m) => m.streaming);

  const previewToolbar = (
    <div className="pane-toolbar">
      <div className="row gap-2 min-w-0">
        <span className="badge">{project.archetype}</span>
        <span className="muted small truncate">{project.name}</span>
      </div>
      <div className="row gap-2">
        <div className="segmented" role="group" aria-label="Preview size">
          <button type="button" className={`seg-btn ${previewDevice === 'desktop' ? 'active' : ''}`} onClick={() => setPreviewDevice('desktop')} title="Desktop preview" aria-label="Desktop preview">
            <Monitor size={14} />
          </button>
          <button type="button" className={`seg-btn ${previewDevice === 'phone' ? 'active' : ''}`} onClick={() => setPreviewDevice('phone')} title="Phone preview" aria-label="Phone preview">
            <Smartphone size={14} />
          </button>
        </div>
        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setPreviewNonce((n) => n + 1)} aria-label="Refresh preview" title="Refresh preview">
          <RefreshCw size={15} />
        </button>
        {project.previewPath && (
          <a className="icon-btn icon-btn-sm" href={project.previewPath} target="_blank" rel="noopener noreferrer" aria-label="Open preview in new tab" title="Open preview in new tab">
            <Files size={15} />
          </a>
        )}
      </div>
    </div>
  );

  return (
    <div className="workspace-view">
      <header className="ws-topbar">
        <div className="row gap-2 min-w-0">
          <button type="button" className="icon-btn" onClick={onBack} aria-label="Back to home" title="Back to home">
            <ArrowLeft size={19} />
          </button>
          <img src="/lurk-icon.svg?v=3" alt="" width="28" height="28" className="brand-logo" />
          <div className="min-w-0">
            <h1 className="ws-title truncate">{project.name}</h1>
            <div className="ws-subtitle"><span className="status-dot" /> GNX Smith · {project.files.length} files</div>
          </div>
        </div>
        <div className="row gap-1">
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
        <section className={`ws-chat-pane ${mobileTab === 'chat' ? 'mobile-active' : ''}`} aria-label="Chat with GNX Smith">
          <div className="ws-chat-head">
            <div className="row gap-2">
              <span className="gnx-avatar"><Sparkles size={15} /></span>
              <div>
                <div className="strong">GNX Smith</div>
                <div className="muted tiny">{streamingAny ? (isBusy ? 'Working…' : 'Responding…') : 'Ready to build and fix'}</div>
              </div>
            </div>
            <span className="badge badge-soft">Free</span>
          </div>

          <div className="ws-messages" role="log" aria-live="polite">
            {project.messages.length === 0 && (
              <div className="ws-empty-chat">
                <div className="gnx-avatar"><Sparkles size={17} /></div>
                <p className="strong">Tell GNX Smith what to build or change.</p>
                <p className="muted small">It plans, writes files, tests in the real browser, and fixes problems. You can also ask questions about your project.</p>
              </div>
            )}
            {project.messages.map((message) => (
              <article key={message.id} className={`msg ${message.role}`}>
                <div className={`msg-bubble ${message.role}`}>
                  {message.role === 'assistant' && message.steps && message.steps.length > 0 && (
                    <StepsList steps={message.steps} />
                  )}
                  {message.content ? (
                    <MarkdownRenderer
                      content={message.content}
                      onEditCode={message.role === 'assistant' ? (code, language) => { setEditSnippet({ code, language }); } : undefined}
                    />
                  ) : message.role === 'assistant' && message.streaming && (!message.steps || message.steps.length === 0) ? (
                    <div className="thinking-line"><span className="pulse-dot" /> GNX Smith is thinking…</div>
                  ) : null}
                  {message.preview && (
                    <button type="button" className="preview-result-btn" onClick={() => openTab('preview')}>
                      <Eye size={16} />
                      <span>
                        <strong>{message.preview.name}</strong>
                        <small>{message.preview.files} files ready · {message.preview.archetype}</small>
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
              placeholder={isBusy ? 'GNX Smith is working…' : 'Describe a change, or ask a question…'}
              aria-label="Message GNX Smith"
              className="composer-input"
              disabled={isBusy}
            />
            <div className="composer-row">
              <MicrophoneButton prompt={prompt} setPrompt={setPrompt} disabled={isBusy} />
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
              { id: 'preview', label: 'Preview', icon: <Eye size={16} /> },
              { id: 'browser', label: 'Browser', icon: <Globe size={16} /> },
              { id: 'code', label: 'Code', icon: <Code2 size={16} /> },
              { id: 'files', label: 'Files', icon: <Files size={16} /> },
            ] as Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }>).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`ws-tab ${tab === item.id ? 'active' : ''}`}
                onClick={() => openTab(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.id === 'browser' && <span className="tab-live-dot" title="Real browser" />}
              </button>
            ))}
          </div>

          <div className="ws-panel">
            {tab === 'preview' && (
              <div className="preview-pane">
                {previewToolbar}
                {project.previewPath ? (
                  <div className={`preview-stage preview-${previewDevice}`}>
                    <iframe
                      key={`${project.id}-${previewNonce}`}
                      src={`${project.previewPath}${project.previewPath.includes('?') ? '&' : '?'}v=${previewNonce}`}
                      title={`${project.name} preview`}
                      className="preview-frame"
                      sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
                    />
                  </div>
                ) : (
                  <div className="preview-empty">
                    {isBusy ? <Loader2 size={26} className="spin" /> : <Eye size={28} />}
                    <h3>{isBusy ? 'Building your preview…' : 'Preview is not ready yet'}</h3>
                    <p className="muted small">{isBusy ? 'GNX Smith is writing files and testing the app. The preview opens here automatically.' : 'Describe what you want in the chat and GNX Smith will build it.'}</p>
                  </div>
                )}
              </div>
            )}

            {tab === 'browser' && (
              <div className="browser-tab-pane">
                <BrowserPane project={project} refreshSignal={refreshSignal} agentBusy={isBusy} />
              </div>
            )}

            {tab === 'code' && (
              <div className="code-pane">
                <div className="pane-toolbar">
                  <div className="file-chips" role="tablist" aria-label="Project files">
                    {project.files.map((file) => (
                      <button
                        key={file.path}
                        type="button"
                        className={`file-chip ${selectedPath === file.path ? 'active' : ''}`}
                        onClick={() => pickFile(file.path)}
                      >
                        <FileCode2 size={13} />
                        {file.path}
                        {selectedPath === file.path && dirty && <Circle size={7} fill="currentColor" />}
                      </button>
                    ))}
                  </div>
                  <div className="row gap-2">
                    {selectedFile && (
                      <button type="button" className="btn btn-sm" onClick={() => void copyFile({ ...selectedFile, content: draft })}>
                        {copiedPath === selectedFile.path ? <Check size={14} /> : <Copy size={14} />}
                        <span className="hide-xs">{copiedPath === selectedFile.path ? 'Copied' : 'Copy all'}</span>
                      </button>
                    )}
                    <button type="button" className="btn btn-primary btn-sm" disabled={!dirty} onClick={saveDraft}>
                      Save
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
                  />
                </div>
                <div className="code-status">
                  <span>{selectedPath}</span>
                  <span>{dirty ? 'Unsaved changes' : 'Saved'} · {draft.split('\n').length} lines · {formatBytes(draft.length)}</span>
                </div>
              </div>
            )}

            {tab === 'files' && (
              <div className="files-pane">
                <div className="pane-toolbar">
                  <div>
                    <div className="strong">{project.files.length} project files</div>
                    <div className="muted tiny">Built with GNX Smith · {project.summary}</div>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => downloadProjectZip(project)}>
                    <Download size={14} /> ZIP
                  </button>
                </div>
                <div className="file-list">
                  {project.files.map((file) => (
                    <article key={file.path} className="file-card">
                      <div className="file-card-icon"><FileCode2 size={19} /></div>
                      <div className="grow min-w-0">
                        <div className="strong truncate">{file.path}</div>
                        <div className="muted tiny">{file.language} · {formatBytes(file.content.length)} · {file.content.split('\n').length} lines</div>
                      </div>
                      <div className="row gap-1">
                        <button type="button" className="icon-btn icon-btn-sm" onClick={() => void copyFile(file)} aria-label={`Copy ${file.path}`} title="Copy whole file">
                          {copiedPath === file.path ? <Check size={15} /> : <Copy size={15} />}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            pickFile(file.path);
                            openTab('code');
                          }}
                        >
                          <Pencil size={13} /> Edit
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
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
          { id: 'preview', label: 'Preview', icon: <Eye size={19} /> },
          { id: 'browser', label: 'Browser', icon: <Globe size={19} /> },
          { id: 'code', label: 'Code', icon: <Code2 size={19} /> },
          { id: 'files', label: 'Files', icon: <Files size={19} /> },
        ] as Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }>).map((item) => (
          <button key={item.id} type="button" className={`mobile-nav-btn ${mobileTab === item.id ? 'active' : ''}`} onClick={() => openTab(item.id)}>
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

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
