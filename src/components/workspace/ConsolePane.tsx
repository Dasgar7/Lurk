import React from 'react';
import { Trash2, AlertCircle, AlertTriangle, Info, Terminal, Sparkles, Wrench } from 'lucide-react';
import { LogEntry } from '../../types/lurk';

interface ConsolePaneProps {
  logs: LogEntry[];
  onClear: () => void;
  onFixWithAi: (entry: LogEntry) => void;
  onFixAllErrors?: () => void;
}

function formatTime(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const ConsolePane: React.FC<ConsolePaneProps> = ({
  logs,
  onClear,
  onFixWithAi,
  onFixAllErrors,
}) => {
  const errorCount = logs.filter((l) => l.level === 'error').length;
  const warnCount = logs.filter((l) => l.level === 'warn').length;

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full bg-[#09090B] overflow-hidden">
      {/* Console Header */}
      <div className="h-10 px-4 border-b border-zinc-800 bg-[#0D0D11] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-zinc-400" />
          <span className="text-xs font-semibold text-zinc-300">Console</span>
          {logs.length > 0 && (
            <div className="flex items-center gap-1.5 text-[11px] font-mono ml-2">
              {errorCount > 0 && (
                <span className="text-red-400 bg-red-950/60 px-1.5 py-0.5 rounded border border-red-800/60">
                  {errorCount} {errorCount === 1 ? 'error' : 'errors'}
                </span>
              )}
              {warnCount > 0 && (
                <span className="text-amber-400 bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-800/60">
                  {warnCount} {warnCount === 1 ? 'warn' : 'warns'}
                </span>
              )}
              <span className="text-zinc-500">({logs.length} total)</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {errorCount > 0 && onFixAllErrors && (
            <button
              type="button"
              onClick={onFixAllErrors}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-white" />
              <span>Fix errors in code ({errorCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClear}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="Clear console"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Log items list */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2 font-mono text-xs touch-scroll">
        {logs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center text-zinc-500 space-y-2">
            <Terminal className="w-8 h-8 text-zinc-700" />
            <p className="text-xs">No console messages yet.</p>
            <p className="text-[11px] text-zinc-600 max-w-xs font-sans">
              console.log, console.warn, runtime errors, and bundler output will stream here.
            </p>
          </div>
        ) : (
          logs.map((entry) => {
            const isError = entry.level === 'error';
            const isWarn = entry.level === 'warn';
            const isInfo = entry.level === 'info';

            return (
              <div
                key={entry.id}
                className={`p-3 rounded-xl border leading-relaxed break-words whitespace-pre-wrap ${
                  isError
                    ? 'bg-red-950/30 border-red-800/60 text-red-200'
                    : isWarn
                    ? 'bg-amber-950/30 border-amber-800/60 text-amber-200'
                    : isInfo
                    ? 'bg-blue-950/30 border-blue-800/60 text-blue-200'
                    : 'bg-[#121216] border-zinc-800/80 text-zinc-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-sans pb-1 mb-1 border-b border-zinc-800/60">
                  <div className="flex items-center gap-1.5">
                    {isError && (
                      <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    )}
                    {isWarn && (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    {isInfo && (
                      <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    )}
                    <span
                      className={`font-semibold uppercase text-[10px] tracking-wider ${
                        isError
                          ? 'text-red-400'
                          : isWarn
                          ? 'text-amber-400'
                          : isInfo
                          ? 'text-blue-400'
                          : 'text-zinc-500'
                      }`}
                    >
                      {entry.level}
                    </span>
                    <span className="text-zinc-500 font-mono">
                      {formatTime(entry.at)}
                    </span>
                  </div>

                  {(entry.file || entry.line) && (
                    <span className="text-zinc-400 font-mono text-[11px] truncate max-w-xs">
                      {entry.file}
                      {entry.line ? `:${entry.line}` : ''}
                    </span>
                  )}
                </div>

                <div className="text-xs">{entry.text}</div>

                {isError && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => onFixWithAi(entry)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 active:bg-red-700 text-white text-xs font-semibold font-sans shadow-sm transition-colors cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5 text-white" />
                      <span>Fix error in code</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
