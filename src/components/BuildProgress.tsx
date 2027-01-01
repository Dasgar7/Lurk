import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Check,
  FileCode2,
  FilePlus2,
  Globe,
  Image as ImageIcon,
  List,
  Loader2,
  MonitorPlay,
  Pencil,
  Search,
  Terminal,
  Video,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AgentStep, AgentStepKind } from '../types/lurk';
import { MarkdownRenderer } from './MarkdownRenderer';

interface BuildProgressProps {
  steps: AgentStep[];
  startedAt: number;
  busy: boolean;
  content?: string;
  onEditCode?: (code: string, language: string) => void;
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

function kindOf(step: AgentStep): AgentStepKind {
  if (step.kind) return step.kind;
  if (step.id === 'plan' || step.type === 'plan') return 'think';
  if (step.type === 'browser') return 'browser';
  if (step.type === 'test') return 'check';
  if (step.type === 'fix') return 'fix';
  if (step.type === 'success') return 'done';
  if (step.type === 'file') return 'write';
  return 'command';
}

function StepKindIcon({ step }: { step: AgentStep }) {
  const size = 14;
  switch (kindOf(step)) {
    case 'read':
      return <FileCode2 size={size} />;
    case 'list':
      return <List size={size} />;
    case 'search':
      return <Search size={size} />;
    case 'command':
      return <Terminal size={size} />;
    case 'write':
      return <FilePlus2 size={size} />;
    case 'edit':
      return <Pencil size={size} />;
    case 'install':
      return <Terminal size={size} />;
    case 'research':
      return <Globe size={size} />;
    case 'image':
      return <ImageIcon size={size} />;
    case 'video':
      return <Video size={size} />;
    case 'browser':
      return <MonitorPlay size={size} />;
    case 'fix':
      return <Wrench size={size} />;
    case 'check':
      return <Check size={size} />;
    case 'done':
      return <Check size={size} />;
    default:
      return <Terminal size={size} />;
  }
}

function tailLines(text: string, maxLines: number): string {
  const lines = text.replace(/\r/g, '').split('\n');
  return lines.slice(-maxLines).join('\n');
}

function StatusMark({ status }: { status: AgentStep['status'] }) {
  if (status === 'running') return <Loader2 size={13} className="spin" />;
  if (status === 'error') return <XCircle size={13} />;
  return <Check size={13} />;
}

export const BuildProgress: React.FC<BuildProgressProps> = ({
  steps,
  startedAt,
  busy,
  content = '',
  onEditCode,
}) => {
  const [now, setNow] = useState(Date.now());
  const [thoughtDoneAt, setThoughtDoneAt] = useState<number | null>(null);
  const thoughtRef = useRef<AgentStep | null>(null);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const thinkStep = useMemo(() => steps.find((step) => kindOf(step) === 'think'), [steps]);

  useEffect(() => {
    if (!thinkStep) return;
    if (thinkStep.status !== 'running' && thoughtDoneAt === null) setThoughtDoneAt(Date.now());
  }, [thinkStep, thoughtDoneAt]);

  useEffect(() => {
    thoughtRef.current = thinkStep || null;
  }, [thinkStep]);

  const elapsedMs = (busy ? now : Date.now()) - startedAt;
  const thinking = Boolean(busy && thinkStep && thinkStep.status === 'running');
  const thoughtMs = thoughtDoneAt ? thoughtDoneAt - startedAt : elapsedMs;
  const thoughtSeconds = Math.max(1, Math.round(thoughtMs / 1000));
  const toolSteps = steps.filter((step) => kindOf(step) !== 'think');

  return (
    <div className="build-progress agent-trace">
      <div className="build-status-line">
        <span className={`status-dot ${busy ? 'live' : ''}`} />
        <span>{busy ? `Running for ${formatElapsed(elapsedMs)}` : `Finished in ${formatElapsed(Math.max(elapsedMs, 0))}`}</span>
      </div>

      {thinkStep && (
        <div className={`trace-thought ${thinking ? 'live' : ''}`}>
          <span className="trace-thought-icon"><Brain size={15} /></span>
          <span className="trace-thought-label">
            {thinking ? `Thinking... ${Math.max(1, Math.round(elapsedMs / 1000))}s` : `Thought for ${thoughtSeconds} seconds`}
          </span>
        </div>
      )}

      {content.trim() && (
        <div className="trace-narrative">
          <MarkdownRenderer content={content} onEditCode={onEditCode} />
        </div>
      )}

      {toolSteps.length > 0 && (
        <ol className="trace-lines" aria-label="Build steps">
          {toolSteps.map((step) => (
            <li key={step.id} className={`trace-line ${step.status}`}>
              <span className="trace-kind"><StepKindIcon step={step} /></span>
              <span className="trace-label">
                {step.label}
                {step.detail && <span className="trace-detail">{step.detail}</span>}
                {busy && step.status === 'running' && step.stream && step.stream.trim() && (
                  <code className="trace-stream" aria-label={`${step.label} live output`}>
                    {tailLines(step.stream, 6)}
                    <span className="trace-cursor" aria-hidden="true">▌</span>
                  </code>
                )}
              </span>
              <span className="trace-status"><StatusMark status={step.status} /></span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
