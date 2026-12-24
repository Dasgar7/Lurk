import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bug,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Monitor,
  RefreshCw,
  Smartphone,
  Square,
  Tablet,
  Wand2,
} from 'lucide-react';
import type { Project } from '../types/lurk';
import { canStartAutoHeal } from '../utils/autoHeal';
import { PREVIEW_IFRAME_SANDBOX } from '../utils/previewSandbox';

type Device = 'desktop' | 'tablet' | 'mobile';

export interface PreviewIssue {
  id: string;
  message: string;
  stack?: string;
  filename?: string;
  lineno?: number;
}

interface PreviewPaneProps {
  project: Project;
  refreshSignal: number;
  agentBusy?: boolean;
  autoHealEnabled?: boolean;
  autoHealing?: boolean;
  autoHealCycleArmed?: boolean;
  autoHealRepairs?: number;
  autoHealCancelled?: boolean;
  onFixErrors?: (issues: PreviewIssue[]) => void;
  onAutoHeal?: (issues: PreviewIssue[]) => void;
  onCancelAutoHeal?: () => void;
  onToggleAutoHeal?: (enabled: boolean) => void;
}

const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Phone' };

function issueText(issue: PreviewIssue): string {
  const location = issue.filename ? ` (${issue.filename}${issue.lineno ? `:${issue.lineno}` : ''})` : '';
  return `${issue.message}${location}${issue.stack ? `\n${issue.stack}` : ''}`;
}

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  project,
  refreshSignal,
  agentBusy = false,
  autoHealEnabled = true,
  autoHealing = false,
  autoHealCycleArmed = false,
  autoHealRepairs = 0,
  autoHealCancelled = false,
  onFixErrors,
  onAutoHeal,
  onCancelAutoHeal,
  onToggleAutoHeal,
}) => {
  const [device, setDevice] = useState<Device>('desktop');
  const [frameKey, setFrameKey] = useState(0);
  const [issues, setIssues] = useState<PreviewIssue[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const healTimerRef = useRef<number | null>(null);
  const previewSrc = useMemo(() => {
    if (!project.previewPath) return '';
    const join = project.previewPath.includes('?') ? '&' : '?';
    return `${project.previewPath}${join}v=${project.updatedAt}-${refreshSignal}-${frameKey}`;
  }, [project.previewPath, project.updatedAt, refreshSignal, frameKey]);

  const reload = useCallback(() => {
    setIssues([]);
    setLoaded(false);
    setFrameKey((n) => n + 1);
  }, []);

  useEffect(() => {
    setIssues([]);
    setLoaded(false);
  }, [project.id, project.previewPath, project.updatedAt, refreshSignal]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.source !== 'lurk-preview') return;
      if (iframeRef.current && event.source && event.source !== iframeRef.current.contentWindow) return;
      if (data.type === 'ready') {
        setLoaded(true);
        return;
      }
      if (data.type === 'error' || (data.type === 'console' && data.level === 'error')) {
        const message = String(data.message || data.text || 'Preview error');
        setIssues((prev) => {
          if (prev.some((issue) => issue.message === message && issue.stack === data.stack)) return prev;
          return [
            ...prev,
            {
              id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              message,
              stack: typeof data.stack === 'string' ? data.stack : undefined,
              filename: typeof data.filename === 'string' ? data.filename : undefined,
              lineno: typeof data.lineno === 'number' ? data.lineno : undefined,
            },
          ].slice(-20);
        });
        setConsoleOpen(true);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (healTimerRef.current) window.clearTimeout(healTimerRef.current);
    if (
      !onAutoHeal ||
      !canStartAutoHeal({
        enabled: autoHealEnabled,
        agentBusy,
        healing: autoHealing,
        cancelled: autoHealCancelled,
        cycleArmed: autoHealCycleArmed,
        repairsThisCycle: autoHealRepairs,
        issueCount: issues.length,
      })
    ) {
      return;
    }
    healTimerRef.current = window.setTimeout(() => {
      onAutoHeal(issues);
    }, 700);
    return () => {
      if (healTimerRef.current) window.clearTimeout(healTimerRef.current);
    };
  }, [issues, autoHealEnabled, agentBusy, autoHealing, autoHealCancelled, autoHealCycleArmed, autoHealRepairs, onAutoHeal]);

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

  if (!project.previewPath) {
    return (
      <div className="preview-pane">
        <div className="preview-empty">
          <RefreshCw size={26} />
          <h3>Preview is not ready yet</h3>
          <p>Lurk is still writing the first files. The live preview will appear here as soon as the project is saved.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="preview-pane">
      <div className="pane-toolbar preview-toolbar">
        <div className="segmented" role="group" aria-label="Preview viewport">
          {(['desktop', 'tablet', 'mobile'] as Device[]).map((item) => (
            <button
              key={item}
              type="button"
              className={`seg-btn ${device === item ? 'active' : ''}`}
              onClick={() => setDevice(item)}
              aria-pressed={device === item}
              title={`${DEVICE_LABEL[item]} view`}
            >
              {item === 'desktop' ? <Monitor size={14} /> : item === 'tablet' ? <Tablet size={14} /> : <Smartphone size={14} />}
              <span>{DEVICE_LABEL[item]}</span>
            </button>
          ))}
        </div>
        <div className="row gap-2 preview-toolbar-actions">
          <label className={`auto-heal-toggle ${autoHealEnabled ? 'on' : ''}`}>
            <input
              type="checkbox"
              checked={autoHealEnabled}
              onChange={(event) => onToggleAutoHeal?.(event.target.checked)}
            />
            <span>Auto-heal</span>
          </label>
          <button type="button" className={`btn btn-sm ${issues.length ? 'btn-warn-soft' : ''}`} onClick={() => setConsoleOpen((v) => !v)} aria-expanded={consoleOpen}>
            <Bug size={14} />
            <span>Console{issues.length ? ` (${issues.length})` : ''}</span>
            {consoleOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void copyPreviewLink()} aria-label="Copy preview link" title="Copy preview link">
            {copiedLink ? <Check size={14} /> : <Copy size={14} />}
            <span className="hide-xs">{copiedLink ? 'Copied' : 'Copy link'}</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={reload} aria-label="Refresh preview" title="Refresh preview">
            <RefreshCw size={14} />
            <span className="hide-xs">Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => window.open(project.previewPath, '_blank', 'noopener,noreferrer')}
            aria-label="Open preview in a new window"
            title="Open in new window"
          >
            <ExternalLink size={14} />
          </button>
        </div>
      </div>

      {autoHealing && (
        <div className="notice preview-heal-banner" role="status" aria-live="polite">
          <Wand2 size={15} />
          <span className="status-pill">Auto-healing runtime error...</span>
          {onCancelAutoHeal && (
            <button type="button" className="btn btn-sm" onClick={onCancelAutoHeal}>
              <Square size={12} fill="currentColor" /> Cancel
            </button>
          )}
        </div>
      )}

      {issues.length > 0 && !autoHealing && (
        <div className="notice notice-error preview-error-banner" role="alert">
          <AlertCircle size={15} />
          <span>{issues[0].message}</span>
          {onFixErrors && (
            <button type="button" className="btn btn-sm btn-primary" disabled={agentBusy} onClick={() => onFixErrors(issues)}>
              <Wand2 size={14} /> Fix with AI
            </button>
          )}
        </div>
      )}

      {consoleOpen && (
        <div className="devtools preview-console">
          <div className="devtools-col">
            <div className="devtools-title">Preview errors ({issues.length})</div>
            {issues.length ? (
              issues.slice().reverse().map((issue) => (
                <div key={issue.id} className="devtools-entry error">
                  <span className="devtools-text">{issueText(issue)}</span>
                </div>
              ))
            ) : (
              <p className="muted small">No preview errors. The live page is running cleanly.</p>
            )}
          </div>
        </div>
      )}

      <div className={`preview-stage preview-${device}`}>
        <iframe
          key={previewSrc}
          ref={iframeRef}
          className="preview-frame"
          title={`${project.name} live preview`}
          src={previewSrc}
          sandbox={PREVIEW_IFRAME_SANDBOX}
          onLoad={() => setLoaded(true)}
        />
        {(agentBusy || !loaded) && (
          <div className="preview-busy" aria-live="polite">
            {agentBusy ? 'Updating preview…' : 'Loading preview…'}
          </div>
        )}
      </div>
    </div>
  );
};
