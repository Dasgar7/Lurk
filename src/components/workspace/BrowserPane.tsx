import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  X,
  Lock,
  ExternalLink,
  Laptop,
  Smartphone,
  Tablet,
  Terminal,
  Activity,
  Layers,
  Bug,
  Globe,
  Plus,
  Play,
  Square,
  Pause,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Project, LogEntry } from '../../types/lurk';
import { PreviewPane } from './PreviewPane';
import { buildPreviewSrcDoc } from '../../utils/previewCompiler';

export type ViewportMode = 'desktop' | 'mobile' | 'tablet';

interface BrowserTab {
  id: string;
  title: string;
  url: string;
  isProject: boolean;
}

interface BrowserPaneProps {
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
  isAgentBusy?: boolean;
  onAgentStop?: () => void;
  onAgentPause?: () => void;
}

export const BrowserPane: React.FC<BrowserPaneProps> = ({
  project,
  previewKey,
  iframeRef,
  onFocusIframe,
  onLogEntry,
  onRetrySandpack,
  onFixErrorsInCode,
  onPreviewError,
  isAgentBusy = false,
  onAgentStop,
  onAgentPause,
}) => {
  const [tabs, setTabs] = useState<BrowserTab[]>([
    {
      id: 'tab-project',
      title: project.name || 'Project Preview',
      url: 'project://preview',
      isProject: true,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-project');
  const [addressBarUrl, setAddressBarUrl] = useState<string>('project://preview');
  const [viewportMode, setViewportMode] = useState<ViewportMode>('desktop');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDevToolsOpen, setIsDevToolsOpen] = useState<boolean>(false);
  const [devToolsTab, setDevToolsTab] = useState<'console' | 'network' | 'elements' | 'agent'>('console');
  const [liveSnapshot, setLiveSnapshot] = useState<any>(null);
  const [consoleEntries, setConsoleEntries] = useState<Array<{ id: string; type: 'log' | 'warn' | 'error'; text: string; time: number }>>([]);
  const [networkRequests, setNetworkRequests] = useState<Array<{ url: string; status: number; method: string }>>([
    { url: 'project://preview/index.html', status: 200, method: 'GET' },
  ]);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  // Sync tab title with project name changes
  useEffect(() => {
    setTabs((prev) =>
      prev.map((t) =>
        t.isProject ? { ...t, title: project.name || 'Project Preview' } : t
      )
    );
  }, [project.name]);

  // Navigate address bar
  const handleNavigate = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;

    let finalUrl = trimmed;
    if (trimmed.startsWith('project://') || trimmed === 'localhost' || trimmed === 'preview') {
      finalUrl = 'project://preview';
    } else if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      finalUrl = `https://${trimmed}`;
    }

    setAddressBarUrl(finalUrl);
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, url: finalUrl, title: finalUrl.replace(/^https?:\/\//, '') } : t))
    );

    setIsLoading(true);

    // Call real backend browser service if external URL
    if (finalUrl !== 'project://preview') {
      try {
        const res = await fetch('/api/browser/navigate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: project.id,
            url: finalUrl,
            device: viewportMode,
          }),
        });
        const data = await res.json();
        if (data.snapshot) {
          setLiveSnapshot(data.snapshot);
          if (data.snapshot.consoleErrors) {
            data.snapshot.consoleErrors.forEach((err: any) => {
              addConsoleLog('error', err.text);
            });
          }
        }
      } catch (err: any) {
        addConsoleLog('error', `Navigation failed: ${err.message}`);
      }
    } else {
      // Sync project preview
      try {
        const previewHtml = buildPreviewSrcDoc(project.files, project.id);
        fetch('/api/browser/navigate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: project.id,
            url: 'project://preview',
            htmlContent: previewHtml,
            device: viewportMode,
          }),
        }).catch(() => {});
      } catch {}
    }

    setTimeout(() => {
      setIsLoading(false);
    }, 400);
  };

  const handleAddNewTab = () => {
    const newId = `tab-${Date.now()}`;
    const newTab: BrowserTab = {
      id: newId,
      title: 'New Tab',
      url: 'about:blank',
      isProject: false,
    };
    setTabs([...tabs, newTab]);
    setActiveTabId(newId);
    setAddressBarUrl('about:blank');
  };

  const handleCloseTab = (tabId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (tabs.length === 1) return;
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (activeTabId === tabId) {
      setActiveTabId(nextTabs[0].id);
      setAddressBarUrl(nextTabs[0].url);
    }
  };

  const handleOpenExternal = () => {
    if (activeTab.isProject) {
      const srcDoc = buildPreviewSrcDoc(project.files, project.id);
      const blob = new Blob([srcDoc], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
    } else {
      window.open(activeTab.url, '_blank');
    }
  };

  const handleDeviceChange = async (device: ViewportMode) => {
    setViewportMode(device);
    try {
      await fetch('/api/browser/viewport', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: project.id, device }),
      });
    } catch {}
  };

  const addConsoleLog = (type: 'log' | 'warn' | 'error', text: string) => {
    setConsoleEntries((prev) => [
      ...prev.slice(-100),
      { id: `c-${Date.now()}-${Math.random()}`, type, text, time: Date.now() },
    ]);
  };

  return (
    <div className="flex-1 w-full h-full bg-[#09090B] flex flex-col overflow-hidden text-white select-none">
      {/* 1. BROWSER TABS BAR */}
      <div className="h-9 bg-[#111116] border-b border-zinc-800/80 flex items-center px-2 gap-1 overflow-x-auto no-scrollbar shrink-0">
        <div className="flex items-center gap-1 flex-1 min-w-0">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => {
                  setActiveTabId(tab.id);
                  setAddressBarUrl(tab.url);
                }}
                className={`group h-7 px-3 rounded-lg text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors max-w-[200px] border ${
                  isActive
                    ? 'bg-[#1C1C24] text-white border-zinc-700/80 shadow-sm'
                    : 'bg-transparent text-zinc-400 border-transparent hover:bg-zinc-800/50 hover:text-zinc-200'
                }`}
              >
                {tab.isProject ? (
                  <Globe className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                ) : (
                  <Globe className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                )}
                <span className="truncate">{tab.title}</span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => handleCloseTab(tab.id, e)}
                    className="p-0.5 rounded hover:bg-zinc-700 text-zinc-400 hover:text-white shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={handleAddNewTab}
            title="Open new browser tab"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Agent Activity & Control Pill */}
        {isAgentBusy && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-950/70 border border-violet-700/80 text-[11px] font-medium text-violet-200 shrink-0 animate-pulse">
            <span className="w-2 h-2 rounded-full bg-violet-400"></span>
            <span>Agent Controlling Browser</span>
            {onAgentPause && (
              <button
                type="button"
                onClick={onAgentPause}
                title="Pause Agent"
                className="ml-1 p-0.5 hover:bg-violet-800 rounded text-violet-200"
              >
                <Pause className="w-3 h-3" />
              </button>
            )}
            {onAgentStop && (
              <button
                type="button"
                onClick={onAgentStop}
                title="Stop Agent"
                className="p-0.5 hover:bg-red-800 rounded text-red-200"
              >
                <Square className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2. ADDRESS BAR & VIEWPORT CONTROLS */}
      <div className="h-11 bg-[#09090B] border-b border-zinc-800/80 flex items-center px-3 gap-2 shrink-0">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate(addressBarUrl)}
            title="Back"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleNavigate(addressBarUrl)}
            title="Forward"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleNavigate(addressBarUrl)}
            title="Reload"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <RotateCcw className={`w-4 h-4 ${isLoading ? 'animate-spin text-violet-400' : ''}`} />
          </button>
        </div>

        {/* URL Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleNavigate(addressBarUrl);
          }}
          className="flex-1 flex items-center bg-[#15151A] hover:bg-[#1A1A22] focus-within:bg-[#1C1C26] border border-zinc-800 focus-within:border-violet-600 rounded-lg px-3 py-1.5 transition-colors gap-2 min-w-0"
        >
          <Lock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <input
            type="text"
            value={addressBarUrl}
            onChange={(e) => setAddressBarUrl(e.target.value)}
            placeholder="Search or enter URL (e.g. project://preview, localhost:3000, https://...)"
            className="w-full bg-transparent text-xs text-zinc-200 placeholder:text-zinc-500 outline-none font-mono truncate"
          />
          {isLoading && (
            <span className="w-2 h-2 rounded-full bg-violet-500 animate-ping shrink-0" />
          )}
        </form>

        {/* Viewport switchers & External actions */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center bg-[#15151A] border border-zinc-800/80 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => handleDeviceChange('desktop')}
              title="Desktop View (1280px)"
              className={`p-1.5 rounded-md transition-colors ${
                viewportMode === 'desktop' ? 'bg-[#252530] text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleDeviceChange('tablet')}
              title="Tablet View (768px)"
              className={`p-1.5 rounded-md transition-colors ${
                viewportMode === 'tablet' ? 'bg-[#252530] text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleDeviceChange('mobile')}
              title="Mobile View (375px)"
              className={`p-1.5 rounded-md transition-colors ${
                viewportMode === 'mobile' ? 'bg-[#252530] text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleOpenExternal}
            title="Open in new window"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setIsDevToolsOpen(!isDevToolsOpen)}
            title="Toggle Browser DevTools & Console"
            className={`px-2 py-1 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              isDevToolsOpen
                ? 'bg-violet-600/20 border-violet-500 text-violet-300'
                : 'bg-[#15151A] border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Bug className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Inspect</span>
            {isDevToolsOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* 3. BROWSER VIEWPORT CONTAINER */}
      <div className="flex-1 w-full h-full min-h-0 bg-[#09090B] flex items-center justify-center overflow-auto p-1 relative">
        <div
          className={`h-full transition-all duration-300 flex flex-col bg-black overflow-hidden relative shadow-2xl ${
            viewportMode === 'mobile'
              ? 'w-[375px] max-h-[667px] rounded-[32px] border-[6px] border-zinc-800 my-auto'
              : viewportMode === 'tablet'
              ? 'w-[768px] max-h-[1024px] rounded-[24px] border-[6px] border-zinc-800 my-auto'
              : 'w-full rounded-none border-none'
          }`}
        >
          {/* Active Tab View */}
          {activeTab.isProject ? (
            <PreviewPane
              project={project}
              previewKey={previewKey}
              iframeRef={iframeRef}
              onFocusIframe={onFocusIframe}
              onLogEntry={(entry) => {
                onLogEntry?.(entry);
                addConsoleLog(entry.level === 'warn' ? 'warn' : entry.level === 'error' ? 'error' : 'log', entry.text);
              }}
              onRetrySandpack={onRetrySandpack}
              onFixErrorsInCode={onFixErrorsInCode}
              onPreviewError={onPreviewError}
            />
          ) : liveSnapshot?.screenshotBase64 ? (
            <div className="w-full h-full relative overflow-auto bg-[#121217]">
              <img
                src={liveSnapshot.screenshotBase64}
                alt="Rendered Browser Page"
                className="w-full h-auto block"
              />
            </div>
          ) : (
            <iframe
              src={activeTab.url}
              title={activeTab.title}
              sandbox="allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock"
              allow="fullscreen; gamepad; pointer-lock"
              allowFullScreen
              className="w-full h-full border-none"
            />
          )}
        </div>
      </div>

      {/* 4. EMBEDDED DEVTOOLS DRAWER */}
      {isDevToolsOpen && (
        <div className="h-48 border-t border-zinc-800 bg-[#0D0D12] flex flex-col shrink-0">
          <div className="h-8 bg-[#15151C] border-b border-zinc-800/80 px-3 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setDevToolsTab('console')}
                className={`font-medium pb-0.5 border-b-2 transition-colors cursor-pointer ${
                  devToolsTab === 'console'
                    ? 'border-violet-500 text-white'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Console ({consoleEntries.length})
              </button>
              <button
                type="button"
                onClick={() => setDevToolsTab('network')}
                className={`font-medium pb-0.5 border-b-2 transition-colors cursor-pointer ${
                  devToolsTab === 'network'
                    ? 'border-violet-500 text-white'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Network ({networkRequests.length})
              </button>
              <button
                type="button"
                onClick={() => setDevToolsTab('elements')}
                className={`font-medium pb-0.5 border-b-2 transition-colors cursor-pointer ${
                  devToolsTab === 'elements'
                    ? 'border-violet-500 text-white'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                DOM Elements ({liveSnapshot?.interactiveElements?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setDevToolsTab('agent')}
                className={`font-medium pb-0.5 border-b-2 transition-colors cursor-pointer ${
                  devToolsTab === 'agent'
                    ? 'border-violet-500 text-white'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Agent Observations
              </button>
            </div>
            <button
              type="button"
              onClick={() => setIsDevToolsOpen(false)}
              className="text-zinc-400 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-auto p-2 font-mono text-xs">
            {devToolsTab === 'console' && (
              <div className="space-y-1">
                {consoleEntries.length === 0 ? (
                  <div className="text-zinc-500 italic p-2">No console messages or errors logged.</div>
                ) : (
                  consoleEntries.map((log) => (
                    <div
                      key={log.id}
                      className={`flex items-start gap-2 py-0.5 px-2 rounded text-[11px] leading-tight ${
                        log.type === 'error'
                          ? 'bg-red-950/40 text-red-300 border-l-2 border-red-500'
                          : log.type === 'warn'
                          ? 'bg-amber-950/40 text-amber-300 border-l-2 border-amber-500'
                          : 'text-zinc-300'
                      }`}
                    >
                      <span className="text-zinc-500 shrink-0">
                        {new Date(log.time).toLocaleTimeString()}
                      </span>
                      <span className="break-words">{log.text}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {devToolsTab === 'network' && (
              <div className="space-y-1">
                {networkRequests.map((req, idx) => (
                  <div key={idx} className="flex items-center gap-3 py-1 px-2 text-[11px] hover:bg-zinc-800/40 rounded">
                    <span className="text-emerald-400 font-semibold">{req.status}</span>
                    <span className="text-zinc-400 font-bold">{req.method}</span>
                    <span className="text-zinc-300 truncate flex-1">{req.url}</span>
                  </div>
                ))}
              </div>
            )}

            {devToolsTab === 'elements' && (
              <div className="space-y-1">
                {liveSnapshot?.interactiveElements?.map((el: any, idx: number) => (
                  <div key={idx} className="flex items-center gap-2 py-1 px-2 text-[11px] hover:bg-zinc-800/40 rounded">
                    <span className="text-violet-400 font-semibold">&lt;{el.tagName}&gt;</span>
                    <span className="text-zinc-300">{el.selector}</span>
                    {el.text && <span className="text-zinc-400 italic">"{el.text}"</span>}
                  </div>
                )) || <div className="text-zinc-500 p-2">Click Inspect or run an action to snapshot DOM elements.</div>}
              </div>
            )}

            {devToolsTab === 'agent' && (
              <div className="p-2 space-y-2 text-zinc-300 text-[11px]">
                <div className="flex items-center gap-2 text-violet-300 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Real Playwright Chromium Automation Engine Active</span>
                </div>
                <p className="text-zinc-400">
                  The autonomous agent can navigate URLs, click interactive elements, fill forms, run assertions, and capture screenshots directly in this workspace.
                </p>
                {liveSnapshot?.pageStructureSummary && (
                  <div className="p-2 bg-zinc-900 rounded border border-zinc-800">
                    <span className="text-zinc-400 block mb-1 font-semibold">Page Structure Summary:</span>
                    <pre className="text-zinc-300 whitespace-pre-wrap">{liveSnapshot.pageStructureSummary}</pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
