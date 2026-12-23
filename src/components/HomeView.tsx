import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronRight,
  FileText,
  FolderOpen,
  Menu,
  Mic,
  MicOff,
  Moon,
  Plus,
  Square,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import type { Project } from '../types/lurk';
import { useAuth } from '../contexts/AuthContext';
import { useDictation } from '../hooks/useDictation';
import { isQuestionMessage } from '../utils/intent';
import { streamSse } from '../utils/sse';
import { MarkdownRenderer } from './MarkdownRenderer';
import { CodeEditModal } from './CodeEditModal';
import type { EffectiveTheme } from '../utils/theme';
import { ModelPicker } from './ModelPicker';

interface HomeViewProps {
  onBuild: (prompt: string, model: string) => void;
  model: string;
  onModelChange: (id: string) => void;
  onOpenProject: (project: Project) => void;
  onOpenProjects: () => void;
  recentProjects: Project[];
  onOpenAccount: () => void;
  onSignIn: () => void;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onBuild,
  model,
  onModelChange,
  onOpenProject,
  onOpenProjects,
  recentProjects,
  onOpenAccount,
  onSignIn,
  effectiveTheme,
  onToggleTheme,
}) => {
  const { user } = useAuth();
  const [prompt, setPrompt] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [answer, setAnswer] = useState<{ question: string; text: string; streaming: boolean; error?: string } | null>(null);
  const [editSnippet, setEditSnippet] = useState<{ code: string; language: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [attachments, setAttachments] = useState<{ name: string; content: string }[]>([]);
  const [attachNote, setAttachNote] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const readyRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!ready) return;
    const el = readyRef.current;
    if (!el) return;
    const text = 'You are all set. Now describe your project.';
    el.textContent = '';
    let i = 0;
    text.split(' ').forEach((word) => {
      const w = document.createElement('span');
      w.className = 'w';
      [...word].forEach((ch) => {
        const c = document.createElement('span');
        c.className = 'c';
        c.textContent = ch;
        const R = (n: number) => (Math.random() * 2 - 1) * n;
        c.style.cssText = `--x:${R(300)}px;--y:${R(500)}px;--r:${R(540)}deg;--d:${i * 0.035}s;--i:${i++}`;
        w.appendChild(c);
      });
      el.appendChild(w);
      el.appendChild(document.createTextNode(' '));
    });
    const burst = () => {
      for (let k = 0; k < 28; k++) {
        const sp = document.createElement('i');
        sp.className = 'spark';
        el.appendChild(sp);
        const a = Math.random() * Math.PI * 2;
        const d = 80 + Math.random() * 180;
        sp.animate(
          [
            { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
            { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(0)`, opacity: 0 },
          ],
          { duration: 900 + Math.random() * 600, easing: 'cubic-bezier(.1,.8,.3,1)' },
        ).onfinish = () => sp.remove();
      }
    };
    const glitch = () => {
      el.classList.add('glitch');
      burst();
      window.setTimeout(() => el.classList.remove('glitch'), 700);
    };
    const firstTimer = window.setTimeout(glitch, i * 35 + 900);
    return () => {
      window.clearTimeout(firstTimer);
    };
  }, [ready]);
  const answerAbortRef = useRef<AbortController | null>(null);
  const dictation = useDictation(prompt, setPrompt);

  const canSend = Boolean(prompt.trim());

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 52), 190)}px`;
  }, [prompt]);

  useEffect(() => () => answerAbortRef.current?.abort(), []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('home-doc');
    window.scrollTo(0, 0);
    return () => root.classList.remove('home-doc');
  }, []);

  const askQuestion = async (text: string) => {
    answerAbortRef.current?.abort();
    const controller = new AbortController();
    answerAbortRef.current = controller;
    setPrompt('');
    setAnswer({ question: text, text: '', streaming: true });
    try {
      await streamSse(
        '/api/agent/chat',
        { message: text },
        (event) => {
          if (event.type === 'delta' && typeof event.text === 'string') {
            setAnswer((prev) => (prev ? { ...prev, text: prev.text + event.text } : prev));
          } else if (event.type === 'replace' && typeof event.text === 'string') {
            setAnswer((prev) => (prev ? { ...prev, text: event.text } : prev));
          } else if (event.type === 'done') {
            setAnswer((prev) => (prev ? { ...prev, text: typeof event.text === 'string' && event.text ? event.text : prev.text, streaming: false } : prev));
          } else if (event.type === 'error') {
            setAnswer((prev) => (prev ? { ...prev, streaming: false, error: String(event.message || 'GNX Smith could not answer.') } : prev));
          }
        },
        controller.signal
      );
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setAnswer((prev) => (prev ? { ...prev, streaming: false, error: error instanceof Error ? error.message : 'Could not reach GNX Smith.' } : prev));
      }
    }
  };

  const addFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const next = [...attachments];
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
    setAttachments(next);
    setAttachNote(note);
  };

  const submit = () => {
    let text = prompt.trim();
    if (!text || answer?.streaming) return;
    if (dictation.listening) dictation.stop();
    if (attachments.length > 0) {
      text += '\n\nAttached files:\n' + attachments.map((a) => `--- ${a.name} ---\n${a.content}`).join('\n\n');
    }
    setAnswer(null);
    setPrompt('');
    setAttachments([]);
    setAttachNote('');
    if (attachments.length === 0 && isQuestionMessage(text)) {
      if (!user) {
        onSignIn();
        return;
      }
      void askQuestion(text);
      return;
    }
    onBuild(text.slice(0, 16000), model);
  };

  const stopAnswer = () => {
    answerAbortRef.current?.abort();
    setAnswer((prev) => (prev ? { ...prev, streaming: false } : prev));
  };


  return (
    <div className={`home-view home-doc ${drawerOpen ? 'drawer-open' : ''}`}>
      <button
        type="button"
        className="home-scrim"
        aria-label="Close menu"
        tabIndex={drawerOpen ? 0 : -1}
        onClick={() => setDrawerOpen(false)}
        style={{ opacity: drawerOpen ? 1 : 0, pointerEvents: drawerOpen ? 'auto' : 'none' }}
      />

      <aside className={`home-drawer ${drawerOpen ? 'open' : ''}`}>
        <div className="drawer-head">
          <div className="row gap-2">
            <img src="/lurk-icon.svg?v=4" alt="" width="30" height="30" className="brand-logo" />
            <span className="brand-word">Lurk</span>
          </div>
          <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <div className="drawer-actions">
          <button type="button" className="drawer-link" onClick={() => { setDrawerOpen(false); setPrompt(''); setAnswer(null); requestAnimationFrame(() => textareaRef.current?.focus()); }}>
            <Plus size={17} /> New project
          </button>
          <button type="button" className="drawer-link" onClick={() => { setDrawerOpen(false); onOpenProjects(); }}>
            <FolderOpen size={17} /> All projects
            {recentProjects.length > 0 && <span className="drawer-count">{recentProjects.length}</span>}
          </button>
        </div>
        <div className="drawer-label">Recent projects</div>
        <div className="drawer-recent">
          {recentProjects.length === 0 ? (
            <p className="muted small drawer-empty">Your projects will appear here.</p>
          ) : (
            recentProjects.slice(0, 10).map((project) => (
              <button key={project.id} type="button" className="drawer-link" onClick={() => { setDrawerOpen(false); onOpenProject(project); }}>
                <FolderOpen size={16} />
                <span className="truncate">{project.name}</span>
              </button>
            ))
          )}
        </div>
        <div className="drawer-foot">
          <button type="button" className="drawer-link" onClick={() => { setDrawerOpen(false); user ? onOpenAccount() : onSignIn(); }}>
            <span className="avatar avatar-sm">{user?.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <UserRound size={15} />}</span>
            <span className="truncate">{user ? (user.displayName || 'Account') : 'Sign in'}</span>
          </button>
          <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label={effectiveTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title="Switch theme">
            {effectiveTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </aside>

      <header className="home-topbar">
        <button type="button" className="icon-btn" onClick={() => setDrawerOpen(true)} aria-label="Open menu">
          <Menu size={19} />
        </button>
        <div className="home-topbar-right">
          <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label={effectiveTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title="Switch theme">
            {effectiveTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button type="button" className={`account-pill ${user ? 'signed-in' : ''}`} onClick={() => (user ? onOpenAccount() : onSignIn())}>
            {user ? (
              <>
                <span className="avatar avatar-sm">{user.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <UserRound size={14} />}</span>
                <span className="account-pill-name">{user.displayName || 'Account'}</span>
              </>
            ) : (
              <>
                <UserRound size={16} />
                <span>Sign in</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="home-main">
        <div className="home-hero studio-hero">
          <button
            type="button"
            className={`smith-pill ${ready ? 'celebrate' : ''}`}
            onClick={() => {
              setReady(true);
              window.setTimeout(() => textareaRef.current?.focus(), 900);
            }}
          >
            <img src="/genex-swirl.png" alt="" width={20} height={20} className="pill-logo" />
            <span>GNX Smith is here</span>
            <ChevronRight size={16} className="pill-arrow" aria-hidden="true" />
          </button>
          <h1 className={ready ? 'fade-title' : ''}>The best AI for your work</h1>
          {ready && (
            <h2 className="ready-note crazy" role="status" ref={readyRef}>You are all set. Now describe your project.</h2>
          )}
        </div>

        <form
          className="composer home-composer"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={textareaRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={2}
            placeholder="Describe your app idea"
            aria-label="Describe your app idea"
            className="composer-input"
          />
          {attachments.length > 0 && (
            <div className="composer-files">
              {attachments.map((a, i) => (
                <span key={a.name + i} className="file-chip">
                  <FileText size={13} />
                  <span className="truncate">{a.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${a.name}`}
                    onClick={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {attachNote && <div className="attach-note" role="status">{attachNote}</div>}
          <div className="composer-row">
            <button
              type="button"
              className="mic-btn plus-btn"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Add files"
              title="Add text or code files"
            >
              <Plus size={20} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="composer-file-input"
              accept=".txt,.md,.markdown,.json,.csv,.html,.css,.js,.jsx,.ts,.tsx,.py,.svg,.xml,.yml,.yaml,.log,.sql,.sh,text/*"
              onChange={(e) => {
                void addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="composer-actions">
              <ModelPicker model={model} onChange={onModelChange} compact />
              <button
                type="button"
                className={`mic-btn ${dictation.listening ? 'listening' : ''}`}
                onClick={dictation.toggle}
                aria-label={dictation.listening ? 'Stop dictation' : 'Start dictation'}
                aria-pressed={dictation.listening}
                title={dictation.listening ? 'Stop dictation' : 'Dictate a message'}
              >
                {dictation.listening ? <Square size={16} fill="currentColor" /> : dictation.supported ? <Mic size={19} /> : <MicOff size={19} />}
              </button>
              {answer?.streaming ? (
                <button type="button" className="send-btn" onClick={stopAnswer} aria-label="Stop answer">
                  <Square size={16} fill="currentColor" />
                </button>
              ) : (
                <button type="submit" className="send-btn" disabled={!canSend} aria-label="Send message">
                  <ArrowUp size={20} strokeWidth={2.4} />
                </button>
              )}
            </div>
          </div>
          {dictation.notice && (
            <div className={`dictation-note ${dictation.listening ? 'live' : ''}`} role="status" aria-live="polite">
              {dictation.listening && <span className="pulse-dot" />}
              {dictation.notice}
            </div>
          )}
        </form>

        {answer && (
          <section className="home-answer card">
            <div className="home-answer-head">
              <span className="badge">GNX Smith</span>
              <span className="muted small truncate">{answer.question}</span>
            </div>
            {answer.text ? (
              <MarkdownRenderer
                content={answer.text}
                onEditCode={(code, language) => setEditSnippet({ code, language })}
              />
            ) : (
              <div className="thinking-line">
                <span className="pulse-dot" /> GNX Smith is thinking…
              </div>
            )}
            {answer.error && <div className="notice notice-error">{answer.error}</div>}
          </section>
        )}

        {recentProjects.length > 0 && (
          <section className="recent-block">
            <div className="row-between">
              <div className="section-label">Recent projects</div>
              <button type="button" className="text-btn" onClick={onOpenProjects}>View all</button>
            </div>
            <div className="recent-grid">
              {recentProjects.slice(0, 4).map((project) => (
                <button key={project.id} type="button" className="recent-card card" onClick={() => onOpenProject(project)}>
                  <span className="badge">{project.archetype}</span>
                  <strong>{project.name}</strong>
                  <span className="muted small line-clamp-2">{project.summary || project.prompt}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>

      {editSnippet && (
        <CodeEditModal
          code={editSnippet.code}
          language={editSnippet.language}
          saveLabel="Use in message"
          onClose={() => setEditSnippet(null)}
          onSave={(code, path) => {
            setPrompt(`Use this code in ${path}:\n\n\`\`\`${editSnippet.language || 'text'}\n${code}\n\`\`\``);
            setEditSnippet(null);
          }}
        />
      )}
    </div>
  );
};
