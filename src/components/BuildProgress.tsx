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

function filesFromSteps(steps: AgentStep[]): string[] {
  const found: string[] = [];
  for (const step of steps) {
    const detail = `${step.label} ${step.detail || ''}`;
    for (const match of detail.matchAll(/\b[\w./-]+\.(?:html|css|js|svg|png|md)\b/g)) {
      if (!found.includes(match[0])) found.push(match[0]);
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
  const thinking = Boolean(plan && plan.status === 'running');

  const writtenFiles = filesFromSteps(steps);
  const readStep = steps.find((step) => /read \d+ files/i.test(`${step.label} ${step.detail || ''}`));
  const readFiles = iterate && readStep ? files.map((file) => file.path) : [];

  const checkSteps = steps.filter((step) => step.id === 'check' || step.id === 'browser' || step.type === 'test' || step.type === 'browser');
  const checkLines = checkSteps.flatMap((step) => [step.label, step.detail].filter(Boolean) as string[]);

  const checklist = useMemo(() => steps.map((step) => ({
    id: step.id,
    label: step.label,
    status: step.status,
    detail: step.detail,
  })), [steps]);

  return (
    <div className="build-progress">
      <div className="build-status-line">
        <span className={`status-dot ${busy ? 'live' : ''}`} />
        <span>{busy ? `Running for ${elapsed}` : `Finished in ${elapsed}`}</span>
      </div>

      {plan && (
        <div>
          <button type="button" className="activity-row" onClick={() => setOpenThought((value) => !value)}>
            <span className="activity-icon">{thinking ? <Loader2 size={14} className="spin" /> : <Check size={14} />}</span>
            <span className="activity-label">{thinking ? (plan.detail || plan.label) : plan.label}</span>
            {openThought ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {openThought && plan.detail && <p className="activity-note">{plan.detail}</p>}
        </div>
      )}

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
            <span className="activity-label">{checkSteps.some((step) => step.status === 'running') ? 'Running checks' : 'Ran checks'}</span>
            {openChecks ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {openChecks && (
            <ul className="activity-files">
              {checkLines.map((line, index) => <li key={`check-${index}`}>{line}</li>)}
            </ul>
          )}
        </div>
      )}

      {checklist.length > 0 && (
        <ol className="task-checklist" aria-label="Build steps">
          {checklist.map((item) => (
            <li key={item.id} className={`task-item ${item.status}`}>
              <span className="task-icon">
                {item.status === 'done' ? <Check size={14} /> : item.status === 'running' ? <Loader2 size={14} className="spin" /> : <Circle size={13} />}
              </span>
              <span className="task-body">
                <span className="task-label">{item.label}</span>
                {item.detail && <span className="task-detail">{item.detail}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
