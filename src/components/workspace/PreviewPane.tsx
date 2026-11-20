import React, { useState, useEffect, useRef } from 'react';
import { RotateCcw, AlertTriangle, Wrench } from 'lucide-react';
import { SandpackPreview, useSandpack } from '@codesandbox/sandpack-react';
import { Project, LogEntry } from '../../types/lurk';
import { buildPreviewSrcDoc } from '../../utils/previewCompiler';

interface PreviewPaneProps {
  project: Project;
  previewKey: number;
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
  onFocusIframe?: () => void;
  onLogEntry?: (entry: LogEntry) => void;
  onRetrySandpack?: () => void;
  onFixErrorsInCode?: () => void;
  onPreviewError?: (error: {
    message: string;
    file?: string;
    line?: number;
    kind: 'build' | 'runtime';
  }) => void;
}

const BUNDLER_TIMEOUT_MS = 25000;

/**
 * Inner component to hook into SandpackContext for error/console listening and timeout tracking.
 */
const ReactSandpackPreviewContent: React.FC<{
  onLogEntry?: (entry: LogEntry) => void;
  onRetrySandpack?: () => void;
  onFixErrorsInCode?: () => void;
  onPreviewError?: (error: {
    message: string;
    file?: string;
    line?: number;
    kind: 'build' | 'runtime';
  }) => void;
  previewKey: number;
}> = ({ onLogEntry, onRetrySandpack, onFixErrorsInCode, onPreviewError, previewKey }) => {
  const { sandpack, listen } = useSandpack();
  const [hasTimedOut, setHasTimedOut] = useState<boolean>(false);
  const [technicalReason, setTechnicalReason] = useState<string>('');
  const isLoadedRef = useRef<boolean>(false);
  const lastReportedErrorRef = useRef<string | null>(null);

  // Monitor bundler status
  useEffect(() => {
    if (sandpack.status === 'idle' || sandpack.status === 'done') {
      isLoadedRef.current = true;
      setHasTimedOut(false);
    }
  }, [sandpack.status]);

  // 25-second loading timeout
  useEffect(() => {
    isLoadedRef.current = false;
    setHasTimedOut(false);
    setTechnicalReason('');

    const timer = setTimeout(() => {
      if (!isLoadedRef.current && sandpack.status !== 'idle' && sandpack.status !== 'done') {
        setHasTimedOut(true);
        setTechnicalReason(
          sandpack.error?.message
            ? `Bundler error: ${sandpack.error.message}`
            : `Client bundler did not become ready within 25s (status: ${sandpack.status || 'initializing'}).`
        );
      }
    }, BUNDLER_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [previewKey, sandpack.status, sandpack.error]);

  // Capture active Sandpack build / runtime errors
  useEffect(() => {
    if (!sandpack.error) return;

    const err = sandpack.error;
    const errSig = `${err.title || ''}:${err.message}:${err.path || ''}:${err.line || ''}`;
    if (lastReportedErrorRef.current === errSig) return;
    lastReportedErrorRef.current = errSig;

    const errMsg = err.title ? `${err.title}: ${err.message}` : err.message;

    if (onLogEntry) {
      const entry: LogEntry = {
        id: `sandpack-err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        level: 'error',
        text: errMsg,
        file: err.path,
        line: err.line,
        at: Date.now(),
      };
      onLogEntry(entry);
    }

    onPreviewError?.({
      message: errMsg,
      file: err.path,
      line: err.line,
      kind: 'build',
    });
  }, [sandpack.error, onLogEntry, onPreviewError]);

  // Capture Sandpack console messages and dispatched error actions
  useEffect(() => {
    if (!listen) return;

    const unsubscribe = listen((msg: any) => {
      if (!msg) return;

      if (msg.type === 'done' || (msg.type === 'status' && (msg.status === 'idle' || msg.status === 'done'))) {
        isLoadedRef.current = true;
        setHasTimedOut(false);
      }

      if (msg.type === 'console') {
        const payloadLog = Array.isArray(msg.log) ? msg.log : [msg.log];
        for (const item of payloadLog) {
          if (!item) continue;
          const method = item.method || 'log';
          if (method === 'clear') continue;

          const level =
            method === 'error' ? 'error' :
            method === 'warn' ? 'warn' :
            method === 'info' ? 'info' : 'log';

          const text = Array.isArray(item.data)
            ? item.data
                .map((d: any) => {
                  if (typeof d === 'string') return d;
                  try {
                    return JSON.stringify(d);
                  } catch {
                    return String(d);
                  }
                })
                .join(' ')
            : String(item.data || '');

          if (!text.trim()) continue;

          onLogEntry?.({
            id: `console-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            level,
            text,
            at: Date.now(),
          });
        }
      } else if (msg.type === 'action' && msg.action === 'show-error') {
        isLoadedRef.current = true;
        const errMsg = msg.message || msg.title || 'Runtime Error in React component';
        onLogEntry?.({
          id: `runtime-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          level: 'error',
          text: errMsg,
          file: msg.path,
          line: msg.line,
          at: Date.now(),
        });
        onPreviewError?.({
          message: errMsg,
          file: msg.path,
          line: msg.line,
          kind: 'runtime',
        });
      } else if (msg.type === 'error') {
        const errMsg = msg.message || 'Build Error';
        onLogEntry?.({
          id: `bundler-err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          level: 'error',
          text: errMsg,
          file: msg.path,
          line: msg.line,
          at: Date.now(),
        });
        onPreviewError?.({
          message: errMsg,
          file: msg.path,
          line: msg.line,
          kind: 'build',
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [listen, onLogEntry, onPreviewError]);

  if (hasTimedOut) {
    return (
      <div className="flex-1 w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#09090B]">
        <div className="w-12 h-12 rounded-2xl bg-red-950/60 border border-red-800/80 flex items-center justify-center mb-4">
          <AlertTriangle className="w-6 h-6 text-red-400" />
        </div>
        <h3 className="text-sm font-semibold text-white mb-1.5">
          Preview engine could not load. Check your connection or try again.
        </h3>
        {technicalReason && (
          <p className="text-xs text-zinc-400 font-mono mb-4 max-w-md break-words">
            {technicalReason}
          </p>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setHasTimedOut(false);
              onRetrySandpack?.();
            }}
            className="px-4 py-2 rounded-xl bg-[#1C1C24] hover:bg-zinc-800 border border-zinc-700/80 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
          {onFixErrorsInCode && (
            <button
              type="button"
              onClick={onFixErrorsInCode}
              className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Fix errors in code</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 w-full h-full min-h-0 min-w-0 bg-[#09090B] overflow-hidden relative flex flex-col">
      {sandpack.error && (
        <div className="absolute top-2 left-2 right-2 z-20 p-2.5 rounded-xl bg-red-950/90 border border-red-800 text-xs text-red-200 flex items-center justify-between gap-3 shadow-lg backdrop-blur">
          <div className="flex items-center gap-2 truncate">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span className="truncate font-mono">{sandpack.error.message}</span>
          </div>
          {onFixErrorsInCode && (
            <button
              type="button"
              onClick={onFixErrorsInCode}
              className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
            >
              <Wrench className="w-3 h-3" />
              <span>Fix errors in code</span>
            </button>
          )}
        </div>
      )}
      <SandpackPreview
        showNavigator={false}
        showRefreshButton={true}
        showOpenNewtab={true}
        showOpenInCodeSandbox={false}
        style={{ height: '100%', width: '100%', border: 'none', flex: 1, minHeight: 0 }}
      />
    </div>
  );
};

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  project,
  previewKey,
  iframeRef,
  onFocusIframe,
  onLogEntry,
  onRetrySandpack,
  onFixErrorsInCode,
  onPreviewError,
}) => {
  const isReact = project.kind === 'react';

  const hasIndexHtml = project.files.some(
    (f) =>
      f.path
        .trim()
        .replace(/^(\.\/)+/, '')
        .replace(/^\/+/, '')
        .toLowerCase() === 'index.html'
  );

  if (isReact) {
    return (
      <ReactSandpackPreviewContent
        key={`sandpack-content-${previewKey}`}
        onLogEntry={onLogEntry}
        onRetrySandpack={onRetrySandpack}
        onFixErrorsInCode={onFixErrorsInCode}
        onPreviewError={onPreviewError}
        previewKey={previewKey}
      />
    );
  }

  // Static (HTML/JS) projects keep working exactly as today
  const srcDoc = hasIndexHtml
    ? buildPreviewSrcDoc(project.files, project.id)
    : '';

  if (!hasIndexHtml) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 text-sm text-zinc-400 font-mono">
        Building… see Chat
      </div>
    );
  }

  return (
    <div
      onClick={onFocusIframe}
      className="flex-1 bg-[#09090B] overflow-hidden relative w-full h-full flex flex-col min-h-0"
    >
      <iframe
        ref={iframeRef}
        key={`${project.id}-${previewKey}`}
        title={`Live Preview - ${project.name}`}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock allow-downloads"
        allow="fullscreen; gamepad; pointer-lock"
        allowFullScreen
        className="w-full h-full border-0 flex-1 min-h-0 block"
      />
    </div>
  );
};
