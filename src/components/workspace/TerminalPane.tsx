import React, { useState, useEffect, useRef } from 'react';
import { Terminal as TerminalIcon, Play, Trash2, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { Project } from '../../types/lurk';

interface TerminalPaneProps {
  project: Project;
}

interface CommandHistoryItem {
  id: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  timestamp: number;
}

export const TerminalPane: React.FC<TerminalPaneProps> = ({ project }) => {
  const [commandInput, setCommandInput] = useState<string>('');
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [history, setHistory] = useState<CommandHistoryItem[]>([
    {
      id: 'init-1',
      command: 'node -v && npm -v',
      stdout: 'v20.18.0\n10.8.2\nIsolated Project Workspace Ready in .lurk_workspaces/' + project.id,
      stderr: '',
      exitCode: 0,
      durationMs: 45,
      timestamp: Date.now() - 60000,
    },
  ]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history]);

  const handleRunCommand = async (cmdToRun?: string) => {
    const cmd = (cmdToRun || commandInput).trim();
    if (!cmd || isRunning) return;

    setCommandInput('');
    setIsRunning(true);

    try {
      // Sync latest project files to workspace first
      await fetch('/api/workspace/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          files: project.files,
        }),
      });

      const res = await fetch('/api/workspace/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          command: cmd,
          timeoutMs: 30000,
        }),
      });

      const data = await res.json();
      setHistory((prev) => [
        ...prev,
        {
          id: `cmd-${Date.now()}`,
          command: cmd,
          stdout: data.stdout || '',
          stderr: data.stderr || (data.error ? String(data.error) : ''),
          exitCode: typeof data.exitCode === 'number' ? data.exitCode : 0,
          durationMs: data.durationMs || 100,
          timestamp: Date.now(),
        },
      ]);
    } catch (err: any) {
      setHistory((prev) => [
        ...prev,
        {
          id: `cmd-${Date.now()}`,
          command: cmd,
          stdout: '',
          stderr: err.message || 'Execution error',
          exitCode: 1,
          durationMs: 0,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setIsRunning(false);
      setHistoryIndex(-1);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleRunCommand();
    } else if (e.key === 'ArrowUp') {
      if (history.length === 0) return;
      const nextIdx = historyIndex === -1 ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIdx);
      setCommandInput(history[nextIdx].command);
    } else if (e.key === 'ArrowDown') {
      if (historyIndex === -1) return;
      const nextIdx = historyIndex + 1;
      if (nextIdx >= history.length) {
        setHistoryIndex(-1);
        setCommandInput('');
      } else {
        setHistoryIndex(nextIdx);
        setCommandInput(history[nextIdx].command);
      }
    }
  };

  return (
    <div className="flex-1 w-full h-full bg-[#09090B] flex flex-col font-mono text-xs text-zinc-300 overflow-hidden select-text">
      {/* Terminal Toolbar */}
      <div className="h-9 bg-[#111116] border-b border-zinc-800/80 px-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <TerminalIcon className="w-3.5 h-3.5 text-violet-400" />
          <span className="font-semibold text-white">Project Terminal</span>
          <span className="text-[10px] text-zinc-500">.lurk_workspaces/{project.id.slice(0, 8)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleRunCommand('npm test')}
            disabled={isRunning}
            className="px-2 py-0.5 rounded bg-[#1C1C24] hover:bg-zinc-800 border border-zinc-700/80 text-[11px] text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            Run Tests
          </button>
          <button
            type="button"
            onClick={() => handleRunCommand('ls -la')}
            disabled={isRunning}
            className="px-2 py-0.5 rounded bg-[#1C1C24] hover:bg-zinc-800 border border-zinc-700/80 text-[11px] text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            ls -la
          </button>
          <button
            type="button"
            onClick={() => setHistory([])}
            title="Clear Terminal Output"
            className="p-1 rounded text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Terminal Output History */}
      <div className="flex-1 overflow-auto p-4 space-y-3">
        {history.map((item) => (
          <div key={item.id} className="space-y-1">
            <div className="flex items-center gap-2 text-zinc-400">
              <span className="text-violet-400 font-bold">$</span>
              <span className="text-white font-semibold">{item.command}</span>
              <span className="text-[10px] text-zinc-600">({item.durationMs}ms)</span>
              {item.exitCode === 0 ? (
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              ) : (
                <AlertCircle className="w-3 h-3 text-red-400" />
              )}
            </div>
            {item.stdout && (
              <pre className="text-zinc-300 whitespace-pre-wrap pl-4 leading-relaxed font-mono">
                {item.stdout}
              </pre>
            )}
            {item.stderr && (
              <pre className="text-red-400 whitespace-pre-wrap pl-4 leading-relaxed font-mono bg-red-950/20 p-2 rounded border border-red-900/40">
                {item.stderr}
              </pre>
            )}
          </div>
        ))}
        {isRunning && (
          <div className="flex items-center gap-2 text-violet-400 pl-4 py-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Executing command...</span>
          </div>
        )}
        <div ref={scrollRef} />
      </div>

      {/* Terminal Input Bar */}
      <div className="h-10 bg-[#111116] border-t border-zinc-800/80 px-3 flex items-center gap-2 shrink-0">
        <span className="text-violet-400 font-bold text-sm">$</span>
        <input
          type="text"
          value={commandInput}
          onChange={(e) => setCommandInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isRunning}
          placeholder="Type terminal command (e.g. npm test, ls -la, node -c app.js)..."
          className="flex-1 bg-transparent text-white text-xs outline-none placeholder:text-zinc-600 font-mono"
        />
        <button
          type="button"
          onClick={() => handleRunCommand()}
          disabled={isRunning || !commandInput.trim()}
          className="px-3 py-1 rounded bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          {isRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
          <span>Run</span>
        </button>
      </div>
    </div>
  );
};
