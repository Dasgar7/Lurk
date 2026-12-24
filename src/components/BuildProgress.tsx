import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Circle, FileCode2, Loader2, ShieldCheck } from 'lucide-react';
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

function filesMentioned(steps: AgentStep[], files: ProjectFile[]): string[] {
  const paths = files.map((file) => file.path);
  const found: string[] = [];
  for (const step of steps) {
    const detail = step.detail || '';
    for (const filePath of paths) {
      if (detail.includes(filePath) && !found.includes(filePath)) found.push(filePath);
    }
  }
  return found;
}

export const BuildProgress: React.FC<BuildProgressProps> = ({ steps, files, startedAt, busy, iterate = false }) => {
  const [now, setNow] = useState(Date.now());
  const [openThought, setOpenThought] = useState(false);
  const [openRead, setOpenRead] = useState(false);
  const [openWrote, setOpenWrote] = useState(false);
  const [openChecks, setOpenChecks] = useState(false);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const elapsedMs = (busy ? now : Date.now()) - startedAt;
  const elapsed = formatElapsed(elapsedMs);
  const plan = steps.find((step) => step.id === 'plan' || step.type === 'plan');
  const thinking = busy && (!plan || plan.status === 'running');
  const thoughtSeconds = Math.max(1, Math.round(elapsedMs / 1000));

  const filePaths = files.map((file) => file.path);
  const mentioned = filesMentioned(steps, files);
  const writtenFiles = mentioned.length ? mentioned : filePaths;
  const readFiles = iterate ? filePaths : [];

  const checkSteps = steps.filter((step) => step.id === 'check' || step.id === 'browser' || step.type === 'test' || step.type === 'browser');
  const checkLines = checkSteps.flatMap((step) => [step.label, step.detail].filter(Boolean) as string[]);

  const checklist = useMemo(() => {
    const defaults: Array<{ id: string; label: string }> = [
      { id: 'plan', label: iterate ? 'Understanding your change' : 'Planning the app' },
      { id: 'build', label: iterate ? 'Updating project files' : 'Writing app files' },
      { id: 'check', label: 'Checking code' },
      { id: 'browser', label: 'Testing preview' },
      { id: 'fix', label: 'Fixing issues' },
      { id: 'done', label: 'Ready' },
    ];
    return defaults
      .map((item) => {
        const match = steps.find((step) => step.id === item.id);
        return {
          ...item,
          status: match?.status || (item.id === 'fix' && !steps.some((step) => step.id === 'fix') ? 'skip' : 'pending'),
          detail: match?.detail,
          label: match?.label || item.label,
        };
      })
      .filter((item) => item.status !== 'skip');
  }, [iterate, steps]);

  return (
    <div className="build-progress">
      <div className="build-status-line">
        <span className={`status-dot ${busy ? 'live' : ''}`} />
        <span>{busy ? `Running for ${elapsed}` : `Finished in ${elapsed}`}</span>
      </div>

      <div>
        <button type="button" className="activity-row" onClick={() => setOpenThought((value) => !value)}>
          <span className="activity-icon">{thinking ? <Loader2 size={14} className="spin" /> : <Check size={14} />}</span>
          <span className="activity-label">{thinking ? 'Thinking...' : `Thought for ${thoughtSeconds}s`}</span>
          {openThought ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        {openThought && plan?.detail && <p className="activity-note">{plan.detail}</p>}
      </div>

      {readFiles.length > 0 && (
        <div>
          <button type="button" className="activity-row" onClick={() => setOpenRead((value) => !value)}>
            <span className="activity-icon"><FileCode2 size={14} /></span>
            <span className="activity-label">Read {readFiles.length} files</span>
            {openRead ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {openRead && (
            <ul className="activity-files">
              {readFiles.map((path) => <li key={`read-${path}`}>{path}</li>)}
            </ul>
          )}
        </div>
      )}

      {writtenFiles.length > 0 && (
        <div>
          <button type="button" className="activity-row" onClick={() => setOpenWrote((value) => !value)}>
            <span className="activity-icon"><FileCode2 size={14} /></span>
            <span className="activity-label">{iterate ? `Edited ${writtenFiles.length} files` : `Wrote ${writtenFiles.length} files`}</span>
            {openWrote ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {openWrote && (
            <ul className="activity-files">
              {writtenFiles.map((path) => <li key={`wrote-${path}`}>{path}</li>)}
            </ul>
          )}
        </div>
      )}

      {checkSteps.length > 0 && (
        <div>
          <button type="button" className="activity-row" onClick={() => setOpenChecks((value) => !value)}>
            <span className="activity-icon">
              {checkSteps.some((step) => step.status === 'running') ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />}
            </span>
            <span className="activity-label">Ran checks</span>
            {openChecks ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {openChecks && (
            <ul className="activity-files">
              {checkLines.map((line, index) => <li key={`check-${index}`}>{line}</li>)}
            </ul>
          )}
        </div>
      )}

      <ol className="task-checklist" aria-label="Build steps">
        {checklist.map((item) => (
          <li key={item.id} className={`task-item ${item.status}`}>
            <span className="task-icon">
              {item.status === 'done' ? <Check size={14} /> : item.status === 'running' ? <Loader2 size={14} className="spin" /> : <Circle size={13} />}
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
