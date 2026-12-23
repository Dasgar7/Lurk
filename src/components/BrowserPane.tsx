import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bug,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import type { Project } from '../types/lurk';
import { apiJson } from '../utils/sse';

type Device = 'desktop' | 'tablet' | 'mobile';

interface BrowserTabInfo {
  id: string;
  title: string;
  url: string;
  isProject: boolean;
  projectId?: string;
}

interface ConsoleEntry {
  id: string;
  type: 'log' | 'info' | 'warn' | 'error';
  text: string;
  location?: string;
  timestamp: number;
}

interface NetworkEntry {
  url: string;
  method: string;
  status?: number;
  failureText?: string;
  timestamp: number;
}

interface BrowserSnapshot {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  device: Device;
  canGoBack: boolean;
  canGoForward: boolean;
  screenshotBase64?: string;
  textExcerpt: string;
  consoleErrors: ConsoleEntry[];
  consoleLogs: ConsoleEntry[];
  networkFailures: NetworkEntry[];
}

interface BrowserState {
  ok: boolean;
  available: boolean;
  error?: string;
  activeTabId: string | null;
  tabs: BrowserTabInfo[];
  viewport: Device;
  snapshot: BrowserSnapshot | null;
}

interface BrowserPaneProps {
  project: Project;
  refreshSignal?: number;
  agentBusy?: boolean;
  embedded?: boolean;
}

const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Phone' };

function shortUrl(url: string): string {
  if (!url || url === 'about:blank') return 'New Tab';
  try {
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) return 'Project preview';
  } catch {
    // ignore
  }
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function displayUrl(url: string, tabs: BrowserTabInfo[], activeTabId: string | null): string {
  if (!url || url === 'about:blank') return '';
  const active = tabs.find((t) => t.id === activeTabId);
  if (active?.isProject || /^http:\/\/(127\.0\.0\.1|localhost):\d+\/api\/preview\//.test(url)) return '';
  return url;
}

export const BrowserPane: React.FC<BrowserPaneProps> = ({ project, refreshSignal = 0, agentBusy = false, embedded = false }) => {
  const [state, setState] = useState<BrowserState | null>(null);
  const [address, setAddress] = useState('');
  const [typeText, setTypeText] = useState('');
  const [maskInput, setMaskInput] = useState(false);
  const [busy, setBusy] = useState(false);
  const [booting, setBooting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [devtoolsOpen, setDevtoolsOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const screenRef = useRef<HTMLDivElement>(null);
  const typeInputRef = useRef<HTMLInputElement>(null);
  const bootedRef = useRef(false);
  const loadingRef = useRef(false);
  const autoOpenedRef = useRef(false);
  const lastRefreshRef = useRef(refreshSignal);
  const pendingRefreshRef = useRef(false);
  const requestSeqRef = useRef(0);
  const projectIdRef = useRef(project.id);
  projectIdRef.current = project.id;

  const applyState = useCallback((next: BrowserState) => {
    setState(next);
    if (!next.ok) {
      setError(next.error || 'The browser could not complete that action.');
      return;
    }
    setError(null);
    const url = next.snapshot?.url || '';
    setAddress(displayUrl(url, next.tabs, next.activeTabId));
  }, []);

  const run = useCallback(async (path: string, body: Record<string, unknown> = {}) => {
    const seq = ++requestSeqRef.current;
    setBusy(true);
    setError(null);
    try {
      const next = await apiJson<BrowserState>(path, { method: 'POST', body: JSON.stringify(body) });
      if (seq === requestSeqRef.current) applyState(next);
    } catch (err) {
      if (seq === requestSeqRef.current) setError(err instanceof Error ? err.message : 'The browser request failed.');
    } finally {
      if (seq === requestSeqRef.current) setBusy(false);
    }
  }, [applyState]);

  const openProject = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setBusy(true);
    setError(null);
    try {
      const next = await apiJson<BrowserState>('/api/browser/tab', {
        method: 'POST',
        body: JSON.stringify({ action: 'project', projectId: projectIdRef.current }),
      });
      if (seq === requestSeqRef.current) applyState(next);
    } catch (err) {
      if (seq === requestSeqRef.current) setError(err instanceof Error ? err.message : 'Could not open the project in the browser.');
    } finally {
      if (seq === requestSeqRef.current) setBusy(false);
    }
  }, [applyState]);

  const loadInitial = useCallback(async () => {
    // React StrictMode runs mount effects twice; only one initial load may run.
    if (loadingRef.current) return;
    loadingRef.current = true;
    setBooting(true);
    setError(null);
    try {
      const next = await apiJson<BrowserState>('/api/browser/state', { credentials: 'include' });
      if (!next.ok) {
        bootedRef.current = true;
        applyState(next);
        return;
      }
      if (!autoOpenedRef.current) {
        // Always focus this project's preview on open so a tab from an older project is never shown.
        autoOpenedRef.current = true;
        bootedRef.current = true;
        await openProject();
        return;
      }
      bootedRef.current = true;
      applyState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach the browser service.');
      setState({ ok: false, available: false, error: 'Could not reach the browser service.', activeTabId: null, tabs: [], viewport: 'desktop', snapshot: null });
    } finally {
      loadingRef.current = false;
      setBooting(false);
    }
  }, [applyState, openProject]);

  useEffect(() => {
    if (!bootedRef.current) void loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (refreshSignal === lastRefreshRef.current) return;
    lastRefreshRef.current = refreshSignal;
    if (!bootedRef.current) {
      pendingRefreshRef.current = true;
      return;
    }
    void openProject();
  }, [refreshSignal, openProject]);

  useEffect(() => {
    if (!booting && bootedRef.current && pendingRefreshRef.current) {
      pendingRefreshRef.current = false;
      void openProject();
    }
  }, [booting, openProject]);

  const activeTab = state?.tabs.find((t) => t.id === state.activeTabId) || null;
  const snapshot = state?.snapshot || null;
  const viewport = state?.viewport || 'desktop';

  const navigate = (raw: string) => {
    const value = raw.trim();
    if (!value) return;
    void run('/api/browser/navigate', { url: value, tabId: state?.activeTabId || undefined });
  };

  const openInNewWindow = () => {
    if (!snapshot) return;
    const url = snapshot.url;
    if (!url || url === 'about:blank') return;
    if (/^http:\/\/(127\.0\.0\.1|localhost):\d+\/api\/preview\//.test(url)) {
      if (project.previewPath) window.open(project.previewPath, '_blank', 'noopener,noreferrer');
      else window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const clickSnapshot = (event: React.MouseEvent<HTMLImageElement>) => {
    if (!snapshot || busy || !snapshot.viewport.width || !snapshot.viewport.height) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.round(((event.clientX - rect.left) / rect.width) * snapshot.viewport.width);
    const y = Math.round(((event.clientY - rect.top) / rect.height) * snapshot.viewport.height);
    void run('/api/browser/action', { action: 'click', x, y, tabId: state?.activeTabId || undefined });
    window.setTimeout(() => typeInputRef.current?.focus({ preventScroll: true }), 120);
  };

  const sendKeys = (key: string) => {
    void run('/api/browser/action', { action: 'key', key, tabId: state?.activeTabId || undefined });
  };

  const insertText = () => {
    const text = typeText;
    if (!text) return;
    setTypeText('');
    void run('/api/browser/action', { action: 'type', text, tabId: state?.activeTabId || undefined });
  };

  const consoleLogs = snapshot?.consoleLogs || [];
  const totalProblems = (snapshot?.consoleErrors.length || 0) + (snapshot?.networkFailures.length || 0);

  if (booting && !state) {
    return (
      <div className={`browser-pane ${embedded ? '' : 'card'}`}>
        <div className="browser-empty">
          <Loader2 size={26} className="spin" />
          <h3>Starting your private browser</h3>
          <p className="muted small">Loading your saved tabs and sign-ins…</p>
        </div>
      </div>
    );
  }

  if (state && !state.available) {
    return (
      <div className={`browser-pane ${embedded ? '' : 'card'}`}>
        <div className="browser-empty">
          <AlertCircle size={28} />
          <h3>Browser engine is not available</h3>
          <p className="muted small">{state.error || 'The browser could not start on this server.'}</p>
          <button type="button" className="btn" onClick={() => void loadInitial()}>
            <RefreshCw size={15} /> Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`browser-pane ${embedded ? '' : 'card'} ${fullscreen ? 'browser-fullscreen' : ''}`}>
      <div className="browser-tabs-row">
        <div className="browser-tabs" role="tablist" aria-label="Browser tabs">
          {(state?.tabs || []).map((tab) => (
            <div key={tab.id} className={`browser-tab ${tab.id === state?.activeTabId ? 'active' : ''}`}>
              <button
                type="button"
                role="tab"
                aria-selected={tab.id === state?.activeTabId}
                className="browser-tab-main"
                onClick={() => void run('/api/browser/tab', { action: 'select', tabId: tab.id })}
                title={tab.isProject ? 'Project preview' : tab.url}
              >
                {tab.isProject ? <Lock size={12} /> : <Globe size={12} />}
                <span className="truncate">{tab.isProject ? (tab.title && tab.title !== 'New Tab' ? tab.title : 'Project') : (tab.title && tab.title !== 'about:blank' ? tab.title : 'New Tab')}</span>
              </button>
              <button
                type="button"
                className="browser-tab-close"
                aria-label={`Close tab ${tab.title || 'New Tab'}`}
                onClick={() => void run('/api/browser/tab', { action: 'close', tabId: tab.id })}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="browser-newtab" onClick={() => void run('/api/browser/tab', { action: 'open' })} aria-label="Open new tab" title="New tab">
          <Plus size={17} />
        </button>
      </div>

      <div className="browser-nav">
        <div className="browser-nav-buttons">
          <button type="button" className="icon-btn icon-btn-sm" disabled={busy || !snapshot?.canGoBack} onClick={() => void run('/api/browser/action', { action: 'back', tabId: state?.activeTabId || undefined })} aria-label="Back" title="Back">
            <ArrowLeft size={17} />
          </button>
          <button type="button" className="icon-btn icon-btn-sm" disabled={busy || !snapshot?.canGoForward} onClick={() => void run('/api/browser/action', { action: 'forward', tabId: state?.activeTabId || undefined })} aria-label="Forward" title="Forward">
            <ArrowRight size={17} />
          </button>
          <button type="button" className="icon-btn icon-btn-sm" disabled={busy} onClick={() => void run('/api/browser/action', { action: 'reload', tabId: state?.activeTabId || undefined })} aria-label="Reload page" title="Reload">
            <RefreshCw size={16} />
          </button>
        </div>
        <form
          className="address-bar"
          onSubmit={(e) => {
            e.preventDefault();
            navigate(address);
          }}
        >
          {activeTab?.isProject ? <Lock size={14} /> : <Globe size={14} />}
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Search or enter address"
            aria-label="Address bar"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            enterKeyHint="go"
          />
        </form>
        <button type="button" className="icon-btn icon-btn-sm" disabled={!snapshot?.url || snapshot.url === 'about:blank'} onClick={openInNewWindow} aria-label="Open in new window" title="Open in new window">
          <ExternalLink size={16} />
        </button>
      </div>

      <div className="browser-tools">
        <div className="segmented" role="group" aria-label="Viewport size">
          {(['desktop', 'tablet', 'mobile'] as Device[]).map((device) => (
            <button
              key={device}
              type="button"
              className={`seg-btn ${viewport === device ? 'active' : ''}`}
              onClick={() => void run('/api/browser/viewport', { device })}
              aria-pressed={viewport === device}
              title={`${DEVICE_LABEL[device]} view`}
            >
              {device === 'desktop' ? <Monitor size={14} /> : device === 'tablet' ? <Tablet size={14} /> : <Smartphone size={14} />}
              <span>{DEVICE_LABEL[device]}</span>
            </button>
          ))}
        </div>
        <div className="browser-tools-right">
          <button type="button" className={`btn btn-sm ${totalProblems > 0 ? 'btn-warn-soft' : ''}`} onClick={() => setDevtoolsOpen((v) => !v)} aria-expanded={devtoolsOpen}>
            <Bug size={14} />
            <span>Console{totalProblems > 0 ? ` (${totalProblems})` : ''}</span>
            {devtoolsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void openProject()} title="Open this project in the browser">
            <RotateCcw size={14} /> <span>Project</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="notice notice-error browser-notice" role="alert">
          <AlertCircle size={15} />
          <span>{error}</span>
          <button type="button" className="text-btn" onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}

      {devtoolsOpen && (
        <div className="devtools">
          <div className="devtools-col">
            <div className="devtools-title">Console ({consoleLogs.length})</div>
            {consoleLogs.length ? (
              consoleLogs.slice().reverse().map((entry) => (
                <div key={entry.id} className={`devtools-entry ${entry.type === 'error' ? 'error' : ''}`}>
                  <span className="devtools-text">{entry.text}</span>
                  {entry.location && <span className="devtools-loc">{entry.location}</span>}
                </div>
              ))
            ) : (
              <p className="muted small">No console messages yet.</p>
            )}
          </div>
          <div className="devtools-col">
            <div className="devtools-title">Failed requests ({snapshot?.networkFailures.length || 0})</div>
            {snapshot?.networkFailures.length ? (
              snapshot.networkFailures.slice().reverse().map((entry, i) => (
                <div key={`${entry.url}-${entry.timestamp}-${i}`} className="devtools-entry error">
                  <span className="devtools-text">{entry.method} {shortUrl(entry.url)}</span>
                  <span className="devtools-loc">{entry.failureText || (entry.status ? `HTTP ${entry.status}` : 'Failed')}</span>
                </div>
              ))
            ) : (
              <p className="muted small">No failed requests.</p>
            )}
          </div>
        </div>
      )}

      <div className="browser-stage">
        <div className={`browser-frame device-${viewport}`} ref={screenRef}>
          {snapshot?.screenshotBase64 ? (
            <img
              src={snapshot.screenshotBase64.startsWith('data:') ? snapshot.screenshotBase64 : `data:image/jpeg;base64,${snapshot.screenshotBase64}`}
              alt={snapshot.title ? `Browser page: ${snapshot.title}` : 'Browser page'}
              className="browser-shot"
              onClick={clickSnapshot}
              draggable={false}
            />
          ) : (
            <div className="browser-blank">
              {busy ? <Loader2 size={24} className="spin" /> : <Globe size={26} />}
              <p className="muted small">{busy ? 'Loading page…' : 'This tab is empty. Type an address above or open your project.'}</p>
            </div>
          )}
          {(busy || agentBusy) && (
            <div className="browser-busy" aria-live="polite">
              <Loader2 size={15} className="spin" />
              <span>{agentBusy ? 'Lurk agent is using the browser…' : 'Working…'}</span>
            </div>
          )}
          <button
            type="button"
            className="browser-expand-btn"
            onClick={(e) => { e.stopPropagation(); setFullscreen((v) => !v); }}
            aria-label={fullscreen ? 'Exit full screen preview' : 'Open full screen preview'}
            title={fullscreen ? 'Exit full screen preview' : 'Full screen preview'}
          >
            {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        </div>
      </div>

      <div className="browser-input-row">
        <form
          className="browser-type-form"
          onSubmit={(e) => {
            e.preventDefault();
            insertText();
          }}
        >
          <input
            ref={typeInputRef}
            value={typeText}
            onChange={(e) => setTypeText(e.target.value)}
            type={maskInput ? 'password' : 'text'}
            placeholder="Tap a field on the page, then type here…"
            aria-label="Type into the focused field on the browser page"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            enterKeyHint="send"
          />
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => setMaskInput((v) => !v)} aria-label={maskInput ? 'Show typed text' : 'Hide typed text'} title={maskInput ? 'Show typed text' : 'Hide typed text'}>
            {maskInput ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !typeText}>
            <Send size={14} /> <span className="hide-xs">Insert</span>
          </button>
        </form>
        <div className="browser-keys">
          <button type="button" className="key-btn" disabled={busy} onClick={() => sendKeys('Tab')}>Tab</button>
          <button type="button" className="key-btn" disabled={busy} onClick={() => sendKeys('Enter')}>Enter</button>
          <button type="button" className="key-btn" disabled={busy} onClick={() => sendKeys('Backspace')}>⌫</button>
        </div>
      </div>

      <div className="browser-foot">
        <span className="browser-foot-note">
          <ShieldCheck size={13} /> Private to your account. Sign in on the page itself; never type passwords into chat. Text in the bar above goes straight to the page.
        </span>
        <button
          type="button"
          className="text-btn danger"
          disabled={busy}
          onClick={() => {
            if (window.confirm('Clear saved sign-ins and tabs in your Lurk browser? Your Lurk account is not affected.')) {
              bootedRef.current = false;
              autoOpenedRef.current = false;
              void run('/api/browser/reset').then(() => loadInitial());
            }
          }}
        >
          Clear browser data
        </button>
      </div>
    </div>
  );
};
