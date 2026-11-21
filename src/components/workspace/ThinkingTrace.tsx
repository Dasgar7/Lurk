import { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';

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
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer select-none"
      >
        <span>{running ? 'Thinking…' : 'Thought process'}</span>
        {running && startedAt ? (
          <span className="text-zinc-600 tabular-nums">({elapsedSec}s)</span>
        ) : null}
        <ChevronRight
          className={`w-3 h-3 transition-transform ${open ? 'rotate-90' : ''}`}
        />
      </button>
      {open && (
        <div
          ref={bodyRef}
          className="mt-2 ml-1 max-h-64 overflow-y-auto border-l border-zinc-700 pl-4 text-sm leading-relaxed text-zinc-400 whitespace-pre-wrap"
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
