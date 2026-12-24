import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Circle, FileCode2, Loader2 } from 'lucide-react';
import type { AgentStep, ProjectFile } from '../types/lurk';

interface BuildProgressProps {
  steps: AgentStep[];
  files: ProjectFile[];
  startedAt: number;
  busy: boolean;
  iterate?: boolean;
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

function thoughtLabel(steps: AgentStep[], elapsedMs: number, busy: boolean): string {
  const plan = steps.find((step) => step.id === 'plan' || step.type === 'plan');
  if (!plan || plan.status === 'running') return busy ? 'Thinking...' : 'Thought for a moment';
  return `Thought for ${formatElapsed(Math.min(elapsedMs, 56_000) || 1000)}`;
}

export const BuildProgress: React.FC<BuildProgressProps> = ({ steps, files, startedAt, busy, iterate = false }) => {
  const [now, setNow] = useState(Date.now());
  const [openRead, setOpenRead] = useState(false);
  const [openWrote, setOpenWrote] = useState(false);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const elapsed = formatElapsed((busy ? now : Date.now()) - startedAt);
  const filePaths = files.map((file) => file.path);
  const wroteCount = filePaths.length;
  const readCount = iterate ? Math.max(wroteCount, 1) : 0;
  const checklist = useMemo(() => {
    const defaults: Array<{ id: string; label: string }> = [
      { id: 'plan', label: 'Planning the app' },
      { id: 'build', label: iterate ? 'Updating project files' : 'Writing app files' },
      { id: 'check', label: 'Checking code' },
      { id: 'browser', label: 'Testing preview' },
      { id: 'fix', label: 'Fixing issues' },
      { id: 'done', label: 'Ready' },
    ];
    return defaults.map((item) => {
      const match = steps.find((step) => step.id === item.id);
      return {
        ...item,
        status: match?.status || (item.id === 'fix' && !steps.some((step) => step.id === 'fix') ? 'skip' : 'pending'),
        detail: match?.detail,
        label: match?.label || item.label,
      };
    }).filter((item) => item.status !== 'skip');
  }, [iterate, steps]);

  return (
    <div className="build-progress">
      <div className="build-status-line">
        <span className={`status-dot ${busy ? 'live' : ''}`} />
        <span>{busy ? `Running for ${elapsed}` : `Finished in ${elapsed}`}</span>
      </div>

      <button type="button" className="activity-row" onClick={() => setOpenRead((value) => !value)}>
        <span className="activity-icon">{busy && !steps.some((step) => step.status === 'done') ? <Loader2 size={14} className="spin" /> : <Check size={14} />}</span>
        <span className="activity-label">{thoughtLabel(steps, now - startedAt, busy && steps.every((step) => step.id === 'plan' || step.status === 'running'))}</span>
        {openRead ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>

      {readCount > 0 && (
        <div>
          <button type="button" className="activity-row" onClick={() => setOpenRead((value) => !value)}>
            <span className="activity-icon"><FileCode2 size={14} /></span>
            <span className="activity-label">Read {readCount} files</span>
            {openRead ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {openRead && (
            <ul className="activity-files">
              {filePaths.map((path) => <li key={`read-${path}`}>{path}</li>)}
            </ul>
          )}
        </div>
      )}

      {wroteCount > 0 && (
        <div>
          <button type="button" className="activity-row" onClick={() => setOpenWrote((value) => !value)}>
            <span className="activity-icon"><FileCode2 size={14} /></span>
            <span className="activity-label">{iterate ? `Edited ${wroteCount} files` : `Wrote ${wroteCount} files`}</span>
            {openWrote ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {openWrote && (
            <ul className="activity-files">
              {filePaths.map((path) => <li key={`wrote-${path}`}>{path}</li>)}
            </ul>
          )}
        </div>
      )}

      <ol className="task-checklist" aria-label="Build steps">
        {checklist.map((item) => (
          <li key={item.id} className={`task-item ${item.status}`}>
            <span className="task-icon">
              {item.status === 'done' ? <Check size={14} /> : item.status === 'running' ? <Loader2 size={14} className="spin" /> : item.status === 'error' ? <Circle size={14} /> : <Circle size={13} />}
            </span>
            <span className="task-body">
              <span className="task-label">{item.label}</span>
              {item.detail && item.status === 'running' && <span className="task-detail">{item.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
};
