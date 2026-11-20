import { useEffect, useRef, useState } from 'react';
import { Brain, ChevronRight } from 'lucide-react';

interface ThinkingTraceProps {
  /** Live reasoning text streamed from the model, if the provider exposes it. */
  text?: string;
  /** True while the agent is still working on this message. */
  running: boolean;
  /** Unix ms when the reasoning started, used for the live elapsed timer. */
  startedAt?: number;
}

const MAX_CHARS = 8000;

/**
 * Expandable "Thinking" block that shows the model's real reasoning stream.
 * Open by default while the build runs, collapses automatically when it ends,
 * and can always be re-opened by hand.
 */
export default function ThinkingTrace({
  text,
  running,
  startedAt,
}: ThinkingTraceProps) {
  const [open, setOpen] = useState(running);
  const [elapsedSec, setElapsedSec] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const wasRunning = useRef(running);

  useEffect(() => {
    if (running && !wasRunning.current) setOpen(true);
    if (!running && wasRunning.current) setOpen(false);
    wasRunning.current = running;
  }, [running]);

  useEffect(() => {
    if (!running || !startedAt) return;
    const tick = () =>
      setElapsedSec(Math.max(0, Math.round((Date.now() - startedAt) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [running, startedAt]);

  useEffect(() => {
    if (open && running && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [text, open, running]);

  if (!text || !text.trim()) return null;

  const shown =
    text.length > MAX_CHARS ? `…${text.slice(-MAX_CHARS)}` : text;

  return (
    <div className="my-1.5">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer select-none"
      >
        <Brain className="w-3 h-3 shrink-0" />
        <span>{running ? 'Thinking…' : 'Thought process'}</span>
        {running && startedAt ? (
          <span className="text-zinc-600 tabular-nums">({elapsedSec}s)</span>
        ) : (
          <span className="text-zinc-600">
            ({Math.round(text.length / 1000)}k chars)
          </span>
        )}
        <ChevronRight
          className={`w-3 h-3 transition-transform ${open ? 'rotate-90' : ''}`}
        />
      </button>
      {open && (
        <div
          ref={bodyRef}
          className="mt-1.5 max-h-64 overflow-y-auto rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-[11px] leading-relaxed text-zinc-400 whitespace-pre-wrap font-mono"
        >
          {shown}
          {running && (
            <span className="ml-0.5 text-zinc-500 animate-pulse" aria-hidden="true">
              ▍
            </span>
          )}
        </div>
      )}
    </div>
  );
}
