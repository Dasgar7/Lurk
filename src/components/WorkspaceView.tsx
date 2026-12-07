import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { GnxPalGenerationCard } from './GnxPalGenerationCard';
import {
  Play,
  Download,
  Loader2,
  RotateCcw,
  RefreshCw,
  ExternalLink,
  Edit3,
  X,
  Globe,
  Check,
  Code2,
  FolderTree,
  Terminal,
  PanelLeftClose,
  PanelLeftOpen,
  Wrench,
  Sparkles,
  MoreHorizontal,
  ArrowLeft,
  ArrowUp,
  PhoneCall,
  PhoneOff,
  Mic,
  AudioLines,
  Plus,
  ChevronsUpDown,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Music,
  Film,
  Layers,
  CheckCircle2,
  AlertCircle,
  Copy,
  Eye,
  Database,
  Bug,
} from 'lucide-react';
import { SandpackProvider } from '@codesandbox/sandpack-react';
import { Project, WorkspaceSettings, LogEntry, ArtifactItem } from '../types/lurk';
import {
  buildPreviewSrcDoc,
  downloadProjectBundle,
  getProjectFileDataUrl,
  normalizeAssetPath,
} from '../utils/previewCompiler';
import { toSandpackFiles } from '../utils/sandpackAdapter';
import { PreviewPane } from './workspace/PreviewPane';
import { BrowserPane } from './workspace/BrowserPane';
import { CodePane } from './workspace/CodePane';
import { FilesPane } from './workspace/FilesPane';
import { ConsolePane } from './workspace/ConsolePane';
import { TerminalPane } from './workspace/TerminalPane';
import { IntegrationsPane } from './workspace/IntegrationsPane';
import { useIsDesktop } from './Sidebar';
import { findModel, getAllProviders } from '../data/modelCatalog';
import { MarkdownRenderer } from './MarkdownRenderer';
import {
  registerApplicationActionHandlers,
  unregisterApplicationActionHandlers,
} from '../utils/agentActionDispatcher';

export type WorkspacePanelTab = 'chat' | 'preview';
export type WorkspaceSubTab = 'preview' | 'browser' | 'code' | 'files' | 'terminal' | 'integrations' | 'console';

/** Reveals the exact file content received from the agent inside the chat activity. */
const ChatLiveCodeBlock: React.FC<{
  path: string;
  content: string;
  status: 'running' | 'done';
}> = ({ path, content, status }) => {
  const [visibleChars, setVisibleChars] = useState(0);

  useEffect(() => {
    setVisibleChars(0);
    if (!content) return;
    let count = 0;
    const timer = window.setInterval(() => {
      count = Math.min(content.length, count + 24);
      setVisibleChars(count);
      if (count >= content.length) window.clearInterval(timer);
    }, 24);
    return () => window.clearInterval(timer);
  }, [path, content]);

  const visibleCode = content.slice(0, visibleChars);
  const lines = visibleCode.split('\\n');

  return (
    <div className="mt-2 ml-5 max-w-3xl overflow-hidden rounded-xl border border-zinc-800/90 bg-[#09090d]">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 bg-[#111116] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Code2 className="h-3.5 w-3.5 shrink-0 text-violet-400" />
          <span className="truncate font-mono text-[11px] text-zinc-300">{path}</span>
        </div>
        <span className="shrink-0 text-[10px] text-zinc-500">
          {visibleChars < content.length ? 'WRITING CODE' : status === 'running' ? 'SAVED · PROCESSING' : 'SAVED'}
        </span>
      </div>
      <div className="max-h-64 overflow-auto py-2 font-mono text-[11px] leading-[1.65]">
        <div className="flex min-w-max">
          <div className="sticky left-0 select-none border-r border-zinc-800/70 bg-[#09090d] px-3 text-right text-zinc-600">
            {lines.map((_, index) => <div key={index}>{index + 1}</div>)}
          </div>
          <pre className="min-w-0 whitespace-pre px-3 text-zinc-300">{visibleCode}
            {visibleChars < content.length && <span className="ml-0.5 animate-pulse text-violet-400">▍</span>}
          </pre>
        </div>
      </div>
    </div>
  );
};


interface WorkspaceViewProps {
  project: Project;
  settings: WorkspaceSettings;
  onUpdateFile: (path: string, newContent: string) => void;
  onAddFile: (path: string, content: string, mimeType?: string) => void;
  onDeleteFile: (path: string) => void;
  onRenameFile: (oldPath: string, newPath: string) => void;
  onRenameProject: (newName: string) => void;
  onIterateProject: (instruction: string) => void;
  onRetryBuild?: (messageId: string) => void;
  onTriggerErrorRepairDemo: () => void;
  onFixWithAi?: (entry: LogEntry) => void;
  onLogEntry?: (entry: LogEntry) => void;
  onPreviewError?: (error: {
    message: string;
    file?: string;
    line?: number;
    kind: 'build' | 'runtime';
  }) => void;
  onUserTyping?: () => void;
  onRetryAutoFix?: () => void;
  isAgentBusy: boolean;
  onStopAgent?: () => void;
  storageError?: string | null;
  onDismissStorageError?: () => void;
  selectedModelId?: string;
  onSelectModelId?: (modelId: string) => void;
  onUpdateSettings?: (settings: WorkspaceSettings) => void;
  onOpenConnectors?: () => void;
}

const EFFORT_STEPS: Array<{ id: 'low' | 'medium' | 'high' | 'max'; label: string; desc: string }> = [
  { id: 'low', label: 'Low', desc: 'Fastest generation' },
  { id: 'medium', label: 'Medium', desc: 'Balanced speed & reasoning' },
  { id: 'high', label: 'High', desc: 'Deep planning & reasoning' },
  { id: 'max', label: 'Max', desc: 'Maximum verification' },
];
const STEP_POSITIONS = [14, 38, 62, 86];

const LurkTypingIndicator: React.FC = () => (
  <span className="lurk-typing-indicator" aria-hidden="true">
    <style>{`
      .lurk-typing-indicator {
        display: inline-grid;
        grid-template-columns: repeat(3, 4px);
        grid-template-rows: repeat(3, 4px);
        gap: 2px;
        width: 16px;
        height: 16px;
        flex: 0 0 16px;
        vertical-align: middle;
        color: #d4d4d8;
      }
      .lurk-typing-indicator i {
        display: block;
        width: 4px;
        height: 4px;
        border-radius: 50%;
        background: currentColor;
        opacity: .16;
        animation: lurk-dot-chase 1.6s cubic-bezier(.4,0,.2,1) infinite;
        animation-delay: calc((var(--n) - 8) * .2s);
        will-change: opacity, transform;
      }
      .lurk-typing-indicator i.core {
        animation: lurk-dot-core 1.6s ease-in-out infinite;
      }
      @keyframes lurk-dot-chase {
        0% { opacity: 1; transform: scale(1.15); }
        50%, 100% { opacity: .16; transform: scale(.78); }
      }
      @keyframes lurk-dot-core {
        0%, 100% { opacity: .16; transform: scale(.72); }
        50% { opacity: .65; transform: scale(1); }
      }
      @media (prefers-reduced-motion: reduce) {
        .lurk-typing-indicator i { animation-duration: 3.2s; }
      }
    `}</style>
    <i style={{ '--n': 0 } as React.CSSProperties} />
    <i style={{ '--n': 1 } as React.CSSProperties} />
    <i style={{ '--n': 2 } as React.CSSProperties} />
    <i style={{ '--n': 7 } as React.CSSProperties} />
    <i className="core" />
    <i style={{ '--n': 3 } as React.CSSProperties} />
    <i style={{ '--n': 6 } as React.CSSProperties} />
    <i style={{ '--n': 5 } as React.CSSProperties} />
    <i style={{ '--n': 4 } as React.CSSProperties} />
  </span>
);


const LurkDocumentActivity: React.FC<{ mode: 'reading' | 'writing' }> = ({ mode }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (mode !== 'writing' || !svgRef.current) return;
    const paths = Array.from(svgRef.current.querySelectorAll<SVGPathElement>('.wr'));
    const pen = svgRef.current.querySelector<SVGGElement>('.pen-follow');
    const lines = svgRef.current.querySelector<SVGGElement>('.writing-lines');
    if (!paths.length || !pen || !lines) return;
    const lengths = paths.map((path) => path.getTotalLength());
    const total = lengths.reduce((sum, length) => sum + length, 0);
    paths.forEach((path, index) => {
      path.style.strokeDasharray = String(lengths[index]);
      path.style.strokeDashoffset = String(lengths[index]);
    });
    let frame = 0;
    let start: number | null = null;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 9000 : 4600;
    const animate = (time: number) => {
      if (start === null) start = time;
      const cycle = ((time - start) % duration) / duration;
      const progress = Math.min(cycle / 0.78, 1);
      const distance = progress * total;
      let offset = 0;
      let activeIndex = 0;
      let activeDistance = 0;
      paths.forEach((path, index) => {
        const drawn = Math.max(0, Math.min(distance - offset, lengths[index]));
        path.style.strokeDashoffset = String(lengths[index] - drawn);
        if (distance >= offset) { activeIndex = index; activeDistance = drawn; }
        offset += lengths[index];
      });
      const point = paths[activeIndex].getPointAtLength(activeDistance);
      const bob = progress < 1 ? Math.sin(time / 55) * 0.9 : 0;
      const lift = cycle > 0.8 ? Math.min((cycle - 0.8) / 0.1, 1) * 10 : 0;
      pen.setAttribute('transform', `translate(${point.x + lift},${point.y + bob - lift})`);
      const opacity = cycle > 0.9 ? 1 - (cycle - 0.9) / 0.1 : 1;
      lines.style.opacity = String(opacity);
      pen.style.opacity = String(opacity);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [mode]);

  return (
    <span className={`lurk-document-activity lurk-document-activity--${mode}`} role="img" aria-label={mode === 'reading' ? 'Reading file' : 'Writing file'}>
      <style>{`
        .lurk-document-activity{position:relative;display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;flex:0 0 42px;color:#fff}
        .lurk-document-activity .halo{position:absolute;inset:3px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.09),transparent 68%);animation:lurk-write-breathe 3s ease-in-out infinite}
        .lurk-document-activity svg{position:relative;width:40px;height:38px;overflow:visible;animation:lurk-write-float 3s ease-in-out infinite}
        .lurk-document-activity .paper{fill:none;stroke:currentColor;stroke-width:2.2;stroke-linejoin:round;opacity:.5}
        .lurk-document-activity .ln{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;opacity:.12}
        .lurk-document-activity .wr{fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 4px rgba(255,255,255,.6))}
        .lurk-document-activity .pen{fill:#0e0e10;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round;filter:drop-shadow(0 0 4px rgba(255,255,255,.6))}
        .lurk-document-activity--reading .writing-lines,.lurk-document-activity--reading .pen-follow{display:none}
        .lurk-document-activity--reading .scan{display:block;stroke:currentColor;stroke-width:1.5;opacity:.8;filter:drop-shadow(0 0 3px currentColor);animation:lurk-write-scan 2.2s ease-in-out infinite}
        .lurk-document-activity .scan{display:none}
        @keyframes lurk-write-breathe{50%{transform:scale(1.15);opacity:.6}}
        @keyframes lurk-write-float{50%{transform:translateY(-2px)}}
        @keyframes lurk-write-scan{0%{transform:translateY(0);opacity:0}15%{opacity:.85}85%{opacity:.85}100%{transform:translateY(22px);opacity:0}}
        .lurk-document-activity--reading svg{width:40px;height:36px}
        .lurk-document-activity--reading .book-page{fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;opacity:.55}
        .lurk-document-activity--reading .book-spine{fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;opacity:.22}
        .lurk-document-activity--reading .book-lines path{fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;opacity:.16}
        .lurk-document-activity--reading .book-reading-lines path{fill:none;stroke:currentColor;stroke-width:2.8;stroke-linecap:round;stroke-dasharray:32 68;stroke-dashoffset:32;opacity:0;filter:drop-shadow(0 0 4px currentColor);animation:lurk-book-read 2.8s cubic-bezier(.4,0,.3,1) infinite;animation-delay:calc((var(--n) - 8) * .35s)}
        .lurk-document-activity--reading .book-flip{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;opacity:0;transform-box:view-box;transform-origin:60px 50px;animation:lurk-book-flip 2.8s cubic-bezier(.5,0,.3,1) infinite}
        @keyframes lurk-book-read{0%{stroke-dashoffset:32;opacity:1}12%{stroke-dashoffset:-68;opacity:1}13%,100%{stroke-dashoffset:-68;opacity:0}}
        @keyframes lurk-book-flip{0%,84%{transform:scaleX(1);opacity:0}86%{transform:scaleX(1);opacity:.55}100%{transform:scaleX(-1);opacity:0}}
        @media(prefers-reduced-motion:reduce){.lurk-document-activity *{animation-duration:9s!important}}
      `}</style>
      <span className="halo" />
      {mode === 'reading' ? (
        <svg viewBox="0 0 120 100" aria-hidden="true">
          <path className="book-page" d="M60 22C50 16 34 15 18 20V78C34 73 50 74 60 80Z" />
          <path className="book-page" d="M60 22C70 16 86 15 102 20V78C86 73 70 74 60 80Z" />
          <path className="book-spine" d="M60 22V80" />
          <g className="book-lines">
            <path d="M27 32H52"/><path d="M27 42H52"/><path d="M27 52H52"/><path d="M27 62H42"/>
            <path d="M68 32H93"/><path d="M68 42H93"/><path d="M68 52H93"/><path d="M68 62H83"/>
          </g>
          <g className="book-reading-lines">
            <path style={{'--n':0} as React.CSSProperties} d="M27 32H52"/><path style={{'--n':1} as React.CSSProperties} d="M27 42H52"/>
            <path style={{'--n':2} as React.CSSProperties} d="M27 52H52"/><path style={{'--n':3} as React.CSSProperties} d="M27 62H42"/>
            <path style={{'--n':4} as React.CSSProperties} d="M68 32H93"/><path style={{'--n':5} as React.CSSProperties} d="M68 42H93"/>
            <path style={{'--n':6} as React.CSSProperties} d="M68 52H93"/><path style={{'--n':7} as React.CSSProperties} d="M68 62H83"/>
          </g>
          <path className="book-flip" d="M60 22C70 16 86 15 102 20V78C86 73 70 74 60 80Z" />
        </svg>
      ) : (
        <svg ref={svgRef} viewBox="0 0 120 112" aria-hidden="true">
          <rect className="paper" x="26" y="14" width="68" height="84" rx="8" />
          <g>
            <path className="ln" d="M38 42q4-10 8 0t8 0t8 0t8 0t8 0" />
            <path className="ln" d="M38 58q4-8 8 0t8 0t8 0t8 0t8 0" />
            <path className="ln" d="M38 74q4-10 8 0t8 0t8 0" />
          </g>
          <g className="writing-lines">
            <path className="wr" d="M38 42q4-10 8 0t8 0t8 0t8 0t8 0" />
            <path className="wr" d="M38 58q4-8 8 0t8 0t8 0t8 0t8 0" />
            <path className="wr" d="M38 74q4-10 8 0t8 0t8 0" />
          </g>
          <path className="scan" d="M34 34H86" />
          <g className="pen-follow"><g className="pen" transform="rotate(35)"><path d="M0 0L-3.5-9V-32H3.5V-9Z" /><path fill="none" d="M-3.5-9H3.5M-3.5-28H3.5" /></g></g>
        </svg>
      )}
    </span>
  );
};

const LurkWebSearchActivity: React.FC = () => (
  <span className="lurk-web-search-activity" role="img" aria-label="Searching the web">
    <style>{`
      .lurk-web-search-activity{position:relative;display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;flex:0 0 42px;color:currentColor}
      .lurk-web-search-activity .halo{position:absolute;inset:3px;border-radius:50%;background:radial-gradient(circle,currentColor,transparent 68%);opacity:.08;animation:lurk-web-halo 3s ease-in-out infinite}
      .lurk-web-search-activity svg{position:relative;width:42px;height:42px;overflow:visible;animation:lurk-web-float 3s ease-in-out infinite}
      .lurk-web-search-activity .gl{fill:none;stroke:currentColor;stroke-width:2.2;opacity:.5}
      .lurk-web-search-activity .gr{fill:none;stroke:currentColor;stroke-width:1.5;opacity:.18}
      .lurk-web-search-activity .tr{fill:none;stroke:currentColor;stroke-width:2.2;stroke-dasharray:24 76;stroke-dashoffset:24;opacity:0;filter:drop-shadow(0 0 4px currentColor);animation:lurk-web-trace 3.3s cubic-bezier(.4,0,.3,1) infinite;animation-delay:calc(var(--n) * 1.1s)}
      .lurk-web-search-activity .nd{fill:currentColor;opacity:0;animation:lurk-web-dot 3.3s ease-out infinite;animation-delay:calc(var(--n) * 1.1s)}
      .lurk-web-search-activity .rg{fill:none;stroke:currentColor;opacity:0;animation:lurk-web-ring 3.3s ease-out infinite;animation-delay:calc(var(--n) * 1.1s)}
      .lurk-web-search-activity .mag{animation:lurk-web-scan 3.3s cubic-bezier(.55,.05,.25,1) infinite}
      .lurk-web-search-activity .lens{fill:#18181b;fill-opacity:.72;stroke:currentColor;stroke-width:2.4}
      .lurk-web-search-activity .hdl{fill:none;stroke:currentColor;stroke-width:2.8;stroke-linecap:round}
      .lurk-web-search-activity .glint{fill:none;stroke:currentColor;stroke-width:1.4;opacity:.45}
      @keyframes lurk-web-scan{0%,16%,100%{transform:translate(45px,38px)}33.3%,49.3%{transform:translate(71px,49px)}66.6%,82.6%{transform:translate(51px,61px)}}
      @keyframes lurk-web-trace{0%{stroke-dashoffset:24;opacity:0}6%{opacity:.95}24%{stroke-dashoffset:-76;opacity:.95}28%,100%{stroke-dashoffset:-76;opacity:0}}
      @keyframes lurk-web-dot{0%,22%,100%{opacity:0;transform:scale(.6)}5%,15%{opacity:1;transform:scale(1)}}
      @keyframes lurk-web-ring{0%{opacity:0;transform:scale(.7)}5%{opacity:.55}24%,100%{opacity:0;transform:scale(2.8)}}
      @keyframes lurk-web-halo{50%{transform:scale(1.15);opacity:.14}}
      @keyframes lurk-web-float{50%{transform:translateY(-2px)}}
      @media(prefers-reduced-motion:reduce){.lurk-web-search-activity *{animation-duration:6.6s!important}}
    `}</style>
    <span className="halo" />
    <svg viewBox="0 0 120 100" aria-hidden="true">
      <circle className="gl" cx="58" cy="49" r="28"/>
      <g><ellipse className="gr" cx="58" cy="49" rx="13" ry="28"/><path className="gr" d="M34 35Q58 40 82 35"/><path className="gr" d="M30 49H86"/><path className="gr" d="M34 63Q58 58 82 63"/></g>
      <g><path className="tr" pathLength="100" style={{'--n':0} as React.CSSProperties} d="M34 35Q58 40 82 35"/><path className="tr" pathLength="100" style={{'--n':1} as React.CSSProperties} d="M30 49H86"/><path className="tr" pathLength="100" style={{'--n':2} as React.CSSProperties} d="M34 63Q58 58 82 63"/></g>
      <g transform="translate(45 38)"><circle className="rg" r="3" style={{'--n':0} as React.CSSProperties}/><circle className="nd" r="2.2" style={{'--n':0} as React.CSSProperties}/></g>
      <g transform="translate(71 49)"><circle className="rg" r="3" style={{'--n':1} as React.CSSProperties}/><circle className="nd" r="2.2" style={{'--n':1} as React.CSSProperties}/></g>
      <g transform="translate(51 61)"><circle className="rg" r="3" style={{'--n':2} as React.CSSProperties}/><circle className="nd" r="2.2" style={{'--n':2} as React.CSSProperties}/></g>
      <g className="mag"><circle className="lens" cx="0" cy="0" r="11.5"/><path className="glint" d="M-5.5 -4.2A7 7 0 0 1 1.2 -6.8"/><path className="hdl" d="M8.3 8.3L16.5 16.5"/></g>
    </svg>
  </span>
);

const LurkThinkingIndicator: React.FC = () => (
  <span className="lurk-thinking-indicator" role="img" aria-label="Thinking">
    <style>{`
      .lurk-thinking-indicator{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;flex:0 0 20px;vertical-align:middle;color:#d4d4d8}
      .lurk-thinking-indicator svg{width:20px;height:20px;overflow:visible;animation:lurk-think-float 3s ease-in-out infinite}
      .lurk-thinking-indicator .base,.lurk-thinking-indicator .run{fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round}
      .lurk-thinking-indicator .base{stroke-width:2.2;opacity:.2}
      .lurk-thinking-indicator .run{stroke-width:2.6;stroke-dasharray:24 76;stroke-dashoffset:24;animation:lurk-think-travel 2.2s cubic-bezier(.45,.05,.35,1) infinite;filter:drop-shadow(0 0 3px currentColor)}
      .lurk-thinking-indicator .fold.base{stroke-width:1.6;opacity:.14}
      .lurk-thinking-indicator .fold.run{stroke-width:1.8;stroke-dasharray:30 70;stroke-dashoffset:30;animation-duration:2.2s}
      .lurk-thinking-indicator .node{fill:currentColor;opacity:.18;transform-box:fill-box;transform-origin:center;animation:lurk-think-fire 2.2s ease-in-out infinite}
      @keyframes lurk-think-travel{to{stroke-dashoffset:-76}}
      @keyframes lurk-think-fire{0%,100%{opacity:.18;transform:scale(.8)}18%{opacity:1;transform:scale(1.9);filter:drop-shadow(0 0 4px currentColor)}40%{opacity:.18;transform:scale(.8)}}
      @keyframes lurk-think-float{50%{transform:translateY(-1px)}}
      @media(prefers-reduced-motion:reduce){.lurk-thinking-indicator svg,.lurk-thinking-indicator .run,.lurk-thinking-indicator .node{animation-duration:5s}}
    `}</style>
    <svg viewBox="0 0 120 112" aria-hidden="true">
      <defs><g id="lurk-thinking-half">
        <path className="base" d="M60 18C52 10 38 12 33 22C22 22 14 32 18 43C10 50 11 64 20 69C18 80 26 90 36 90C41 98 54 100 60 94" pathLength="100"/>
        <path className="run" d="M60 18C52 10 38 12 33 22C22 22 14 32 18 43C10 50 11 64 20 69C18 80 26 90 36 90C41 98 54 100 60 94" pathLength="100"/>
        <path className="fold base" d="M33 22C38 34 48 34 52 28"/><path className="fold run" style={{animationDelay:'.3s'}} d="M33 22C38 34 48 34 52 28"/>
        <path className="fold base" d="M18 43C28 46 34 42 38 50C42 56 50 54 54 48"/><path className="fold run" style={{animationDelay:'.6s'}} d="M18 43C28 46 34 42 38 50C42 56 50 54 54 48"/>
        <path className="fold base" d="M20 69C30 66 36 70 40 62C44 56 50 62 54 66"/><path className="fold run" style={{animationDelay:'.9s'}} d="M20 69C30 66 36 70 40 62C44 56 50 62 54 66"/>
        <path className="fold base" d="M36 90C38 80 46 78 50 72"/><path className="fold run" style={{animationDelay:'1.2s'}} d="M36 90C38 80 46 78 50 72"/>
        <circle className="node" style={{animationDelay:'.2s'}} cx="38" cy="30" r="2.2"/><circle className="node" style={{animationDelay:'.5s'}} cx="38" cy="50" r="2.2"/><circle className="node" style={{animationDelay:'.8s'}} cx="40" cy="62" r="2.2"/><circle className="node" style={{animationDelay:'1.1s'}} cx="48" cy="76" r="2.2"/><circle className="node" style={{animationDelay:'1.4s'}} cx="26" cy="56" r="2.2"/>
      </g></defs>
      <use href="#lurk-thinking-half"/><use href="#lurk-thinking-half" transform="matrix(-1 0 0 1 120 0)"/>
      <path d="M60 18V94" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".16"/>
    </svg>
  </span>
);

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  project,
  settings,
  onRenameProject,
  onIterateProject,
  onRetryBuild,
  onUpdateFile,
  onFixWithAi,
  onLogEntry,
  onAddFile,
  onDeleteFile,
  onRenameFile,
  onPreviewError,
  onUserTyping,
  onRetryAutoFix,
  isAgentBusy,
  storageError,
  onDismissStorageError,
  selectedModelId,
  onSelectModelId,
  onUpdateSettings,
  onOpenConnectors,
}) => {
  const isDesktop = useIsDesktop();
  const isReact = project.kind === 'react';

  const hasIndexHtml = project.files.some(
    (f) =>
      f.path
        .trim()
        .replace(/^(\.\/)+/, '')
        .replace(/^\/+/, '')
        .toLowerCase() === 'index.html'
  );

  const [showTaskIntro, setShowTaskIntro] = useState<boolean>(false);
  const taskIntroProjectRef = useRef<string | null>(null);

  const [activePanel, setActivePanel] = useState<WorkspacePanelTab>('chat');
  const [activeSubTab, setActiveSubTab] = useState<WorkspaceSubTab>('preview');
  const [isChatCollapsed, setIsChatCollapsed] = useState<boolean>(false);
  const [activeCodeFilePath, setActiveCodeFilePath] = useState<string | null>(null);
  const [consoleLogs, setConsoleLogs] = useState<LogEntry[]>([]);

  const [previewKey, setPreviewKey] = useState<number>(0);
  const [isStandalonePreviewOpen, setIsStandalonePreviewOpen] = useState<boolean>(false);
  const [chatInput, setChatInput] = useState<string>('');
  const [isRenamingProject, setIsRenamingProject] = useState<boolean>(false);
  const [renameProjectValue, setRenameProjectValue] = useState<string>(project.name);

  // Popover menus state
  const [isOverflowMenuOpen, setIsOverflowMenuOpen] = useState<boolean>(false);
  const [isModelMenuOpen, setIsModelMenuOpen] = useState<boolean>(false);
  const [catalogVersion, setCatalogVersion] = useState<number>(0);
  const [isEffortMenuOpen, setIsEffortMenuOpen] = useState<boolean>(false);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState<boolean>(false);

  // Live Agent process tracking & artifacts state
  const [expandedStepIds, setExpandedStepIds] = useState<Record<string, boolean>>({});
  const [isPlanExpanded, setIsPlanExpanded] = useState<boolean>(true);
  const [isComposerPlanOpen, setIsComposerPlanOpen] = useState<boolean>(false);
  const [isArtifactsGalleryOpen, setIsArtifactsGalleryOpen] = useState<boolean>(false);
  const [selectedArtifact, setSelectedArtifact] = useState<ArtifactItem | null>(null);
  const [artifactFilter, setArtifactFilter] = useState<'all' | 'image' | 'audio' | 'video'>('all');
  const [browserTestBanner, setBrowserTestBanner] = useState<{
    success: boolean;
    elementCount: number;
    details: string;
  } | null>(null);

  const toggleStepExpanded = (stepId: string) => {
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  const autoExpandedActivityRef = useRef<string | null>(null);
  useEffect(() => {
    const activeMessage = [...project.messages]
      .reverse()
      .find((message) => message.role === 'assistant' && message.buildSteps?.length);
    const activeStep = activeMessage?.buildSteps?.find((step) => step.status === 'running');
    if (!activeMessage || !activeStep) return;
    const activityKey = `${activeMessage.id}:${activeStep.id}`;
    if (autoExpandedActivityRef.current === activityKey) return;
    autoExpandedActivityRef.current = activityKey;
    setExpandedStepIds((prev) => ({ ...prev, [activeStep.id]: true }));
  }, [project.id, project.messages]);

  const availableModels = useMemo(
    () => getAllProviders().flatMap((provider) => provider.models),
    [catalogVersion, isModelMenuOpen]
  );
  const currentModelLabel =
    (selectedModelId && findModel(selectedModelId)?.label) || 'Auto';

  useEffect(() => {
    const handleModelCatalogUpdate = () => setCatalogVersion((version) => version + 1);
    window.addEventListener('lurk-models-updated', handleModelCatalogUpdate);
    // Read the already-cached discovery result too: the app-level request may finish
    // before HomeView mounts, in which case the one-time event would otherwise be missed.
    handleModelCatalogUpdate();
    return () => window.removeEventListener('lurk-models-updated', handleModelCatalogUpdate);
  }, []);


  const [isListening, setIsListening] = useState<boolean>(false);
  const [isVoiceCallActive, setIsVoiceCallActive] = useState<boolean>(false);
  const [voiceNotice, setVoiceNotice] = useState<string>('');
  const recognitionRef = useRef<any>(null);
  const voiceCallRef = useRef(false);
  const agentBusyRef = useRef(isAgentBusy);
  const voiceTranscriptRef = useRef('');
  agentBusyRef.current = isAgentBusy;
  const voiceSubmitTimerRef = useRef<number | null>(null);
  const lastSpokenStepRef = useRef<string>('');
  const lastSpokenReplyRef = useRef<string>('');
  const isSpeakingRef = useRef(false);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceAudioContextRef = useRef<AudioContext | null>(null);
  const voiceSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const speechQueueRef = useRef<string[]>([]);
  const playNextVoiceReplyRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => { voiceCallRef.current = isVoiceCallActive; }, [isVoiceCallActive]);

  const startVoiceRecognition = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNotice('Voice input is not supported in this browser. Try a supported version of Safari or Chrome.');
      setIsVoiceCallActive(false);
      voiceCallRef.current = false;
      sessionStorage.removeItem('lurk_voice_call_active');
      return;
    }
    if (!voiceCallRef.current || recognitionRef.current || agentBusyRef.current || isSpeakingRef.current) return;
    try {
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      recognition.onstart = () => { setIsListening(true); setVoiceNotice('Listening…'); };
      recognition.onresult = (event: any) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) finalTranscript += event.results[i][0]?.transcript || '';
        }
        if (!finalTranscript.trim()) return;
        voiceTranscriptRef.current = voiceTranscriptRef.current + (voiceTranscriptRef.current.trim() ? ' ' : '') + finalTranscript.trim();
        setChatInput(voiceTranscriptRef.current);
        if (voiceSubmitTimerRef.current) window.clearTimeout(voiceSubmitTimerRef.current);
        voiceSubmitTimerRef.current = window.setTimeout(() => {
          recognition.stop();
          recognitionRef.current = null;
          setIsListening(false);
          setVoiceNotice('Sending your request…');
          const spoken = voiceTranscriptRef.current.trim();
          voiceTranscriptRef.current = '';
          if (spoken && !agentBusyRef.current) {
            setChatInput('');
            onUserTyping?.();
            onIterateProject(spoken);
            setVoiceNotice('Lurk is working…');
          }
        }, 1250);
      };
      recognition.onerror = (event: any) => {
        setIsListening(false);
        recognitionRef.current = null;
        if (event?.error !== 'no-speech' && event?.error !== 'aborted') {
          setVoiceNotice('Microphone unavailable. Check browser permission.');
        }
      };
      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
        if (voiceCallRef.current && !agentBusyRef.current && !isSpeakingRef.current && speechQueueRef.current.length === 0) {
          window.setTimeout(() => startVoiceRecognition(), 400);
        }
      };
      recognition.start();
      recognitionRef.current = recognition;
    } catch {
      setVoiceNotice('Could not start the microphone. Check permission and try again.');
    }
  };

  const playVoiceBlob = async (blob: Blob) => {
    const globalWindow = window as any;
    const context = voiceAudioContextRef.current || globalWindow.__lurkVoiceAudioContext || null;
    if (context) {
      voiceAudioContextRef.current = context;
      await context.resume().catch(() => {});
      const encoded = await blob.arrayBuffer();
      const decoded = await context.decodeAudioData(encoded.slice(0));
      if (!voiceCallRef.current) return;
      await new Promise<void>((resolve, reject) => {
        const source = context.createBufferSource();
        source.buffer = decoded;
        source.connect(context.destination);
        voiceSourceRef.current = source;
        source.onended = () => {
          if (voiceSourceRef.current === source) voiceSourceRef.current = null;
          resolve();
        };
        try {
          source.start(0);
        } catch (error) {
          if (voiceSourceRef.current === source) voiceSourceRef.current = null;
          reject(error instanceof Error ? error : new Error('Voice playback could not start.'));
        }
      });
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.preload = 'auto';
      (audio as any).playsInline = true;
      voiceAudioRef.current = audio;
      const finish = (error?: Error) => {
        URL.revokeObjectURL(url);
        if (voiceAudioRef.current === audio) voiceAudioRef.current = null;
        if (error) reject(error); else resolve();
      };
      audio.onended = () => finish();
      audio.onpause = () => { if (!audio.ended && audio.currentTime > 0) finish(); };
      audio.onerror = () => finish(new Error('Voice audio could not be played.'));
      audio.play().catch((error) => finish(error instanceof Error ? error : new Error('Audio playback was blocked.')));
    });
  };

  const playNextVoiceReply = async () => {
    if (!voiceCallRef.current || isSpeakingRef.current) return;
    const spokenText = speechQueueRef.current.shift();
    if (!spokenText) {
      if (!agentBusyRef.current) window.setTimeout(() => startVoiceRecognition(), 250);
      return;
    }

    isSpeakingRef.current = true;
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setIsListening(false);

    try {
      const response = await fetch('/api/voice/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spokenText }),
      });
      if (!response.ok) throw new Error(`Voice provider returned HTTP ${response.status}`);
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const payload = await response.json();
        const segments = Array.isArray(payload?.segments) ? payload.segments : [];
        if (!segments.length) throw new Error('No voice audio was returned.');
        for (const segment of segments) {
          if (!voiceCallRef.current) break;
          const binary = atob(String(segment.audio || ''));
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          await playVoiceBlob(new Blob([bytes], { type: segment.mimeType || 'audio/wav' }));
        }
      } else {
        await playVoiceBlob(await response.blob());
      }
    } catch {
      // Keep voice calls usable when a free provider is rate-limited or unavailable.
      if (voiceCallRef.current && 'speechSynthesis' in window) {
        await new Promise<void>((resolve) => {
          const utterance = new SpeechSynthesisUtterance(spokenText.slice(0, 1800));
          utterance.lang = 'en-US';
          utterance.rate = 1;
          utterance.onend = () => resolve();
          utterance.onerror = () => resolve();
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utterance);
        });
      }
    } finally {
      isSpeakingRef.current = false;
      if (voiceAudioRef.current) {
        voiceAudioRef.current.pause();
        voiceAudioRef.current = null;
      }
      if (voiceCallRef.current && speechQueueRef.current.length > 0) {
        window.setTimeout(() => { void playNextVoiceReply(); }, 100);
      } else if (voiceCallRef.current && !agentBusyRef.current) {
        window.setTimeout(() => startVoiceRecognition(), 250);
      }
    }
  };
  playNextVoiceReplyRef.current = playNextVoiceReply;

  const speakForVoiceCall = (text: string) => {
    const trimmed = text.trim();
    if (!voiceCallRef.current || !trimmed) return;
    speechQueueRef.current.push(trimmed.slice(0, 1800));
    if (!isSpeakingRef.current) void playNextVoiceReplyRef.current?.();
  };

  const handlePushToTalk = () => {
    if (isAgentBusy || isListening) return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) { setVoiceNotice('Voice input is not supported in this browser. Try Safari or Chrome.'); return; }
    try {
      const recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      recognition.onstart = () => { setIsListening(true); setVoiceNotice('Listening for your message…'); };
      recognition.onresult = (event: any) => {
        const spoken = Array.from(event.results || []).map((r: any) => r[0]?.transcript || '').join(' ').trim();
        if (spoken && !agentBusyRef.current) {
          setChatInput('');
          setVoiceNotice('');
          onUserTyping?.();
          onIterateProject(spoken);
        }
      };
      recognition.onerror = () => setVoiceNotice('Microphone unavailable. Check browser permission.');
      recognition.onend = () => setIsListening(false);
      recognition.start();
    } catch { setVoiceNotice('Could not start the microphone. Check permission and try again.'); }
  };

  const handleToggleMic = () => {
    if (isVoiceCallActive) {
      setIsVoiceCallActive(false);
      voiceCallRef.current = false;
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      if (voiceSubmitTimerRef.current) window.clearTimeout(voiceSubmitTimerRef.current);
      speechQueueRef.current = [];
      voiceSourceRef.current?.stop();
      voiceSourceRef.current = null;
      voiceAudioRef.current?.pause();
      voiceAudioRef.current = null;
      isSpeakingRef.current = false;
      window.speechSynthesis?.cancel();
      setIsListening(false);
      setVoiceNotice('');
      return;
    }
    setVoiceNotice('');
    const globalWindow = window as any;
    const AudioContextCtor = globalWindow.AudioContext || globalWindow.webkitAudioContext;
    if (AudioContextCtor) {
      const context = globalWindow.__lurkVoiceAudioContext || new AudioContextCtor();
      globalWindow.__lurkVoiceAudioContext = context;
      voiceAudioContextRef.current = context;
      if (context.state === 'suspended') void context.resume().catch(() => {});
    }
    setIsVoiceCallActive(true);
    voiceCallRef.current = true;
    startVoiceRecognition();
  };

  useEffect(() => {
    if (!isVoiceCallActive) return;
    const latestAssistant = [...project.messages].reverse().find((message) => message.role === 'assistant');
    // Voice Call speaks only the assistant's completed chat message.
    // Build-step labels and transient status text (Connecting/Working/etc.) stay silent.
    if (isAgentBusy) return;
    const finalReply = latestAssistant?.content?.trim() || '';
    const isTransientStatus = /^(connecting|working|thinking|listening|starting your task|lurk is (working|replying)|please wait|voice (is )?(on|off|started|stopped)|microphone (is )?(on|off)|mic (is )?(on|off)|stop|call (ended|started))[.!…\s]*$/i.test(finalReply);
    const replyKey = String(latestAssistant?.id || '') + ':' + finalReply;
    if (finalReply && !isTransientStatus && finalReply !== 'Thinking…' && replyKey !== lastSpokenReplyRef.current) {
      lastSpokenReplyRef.current = replyKey;
      speakForVoiceCall(finalReply);
    }
  }, [isVoiceCallActive, isAgentBusy, project.messages]);

  useEffect(() => {
    if (sessionStorage.getItem('lurk_voice_call_active') !== '1') return;
    sessionStorage.removeItem('lurk_voice_call_active');
    voiceCallRef.current = true;
    setIsVoiceCallActive(true);
    window.setTimeout(() => startVoiceRecognition(), 350);
  }, []);

  useEffect(() => () => {
    voiceCallRef.current = false;
    sessionStorage.removeItem('lurk_voice_call_active');
    recognitionRef.current?.stop();
    if (voiceSubmitTimerRef.current) window.clearTimeout(voiceSubmitTimerRef.current);
    speechQueueRef.current = [];
    voiceSourceRef.current?.stop();
    voiceSourceRef.current = null;
    voiceAudioRef.current?.pause();
    voiceAudioRef.current = null;
    isSpeakingRef.current = false;
    window.speechSynthesis?.cancel();
  }, []);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatScrollContainerRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollChatRef = useRef(true);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const overflowMenuRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const effortMenuRef = useRef<HTMLDivElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const prevProjectIdRef = useRef<string>(project.id);

  useEffect(() => {
    if (!isAgentBusy || taskIntroProjectRef.current === project.id) return;
    taskIntroProjectRef.current = project.id;
    setShowTaskIntro(true);
    // Do not cancel this timer when isAgentBusy changes to false. Cancelling it
    // here can leave the full-screen intro permanently visible on fast tasks.
    window.setTimeout(() => setShowTaskIntro(false), 1000);
  }, [isAgentBusy, project.id]);

  useEffect(() => {
    setRenameProjectValue(project.name);
  }, [project.name]);

  // Auto-resize chat textarea dynamically to fit message length
  useEffect(() => {
    const el = chatInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [chatInput]);

  // Close menus on outside click
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (overflowMenuRef.current && !overflowMenuRef.current.contains(target)) {
        setIsOverflowMenuOpen(false);
      }
      if (modelMenuRef.current && !modelMenuRef.current.contains(target)) {
        setIsModelMenuOpen(false);
      }
      if (effortMenuRef.current && !effortMenuRef.current.contains(target)) {
        setIsEffortMenuOpen(false);
      }
      if (plusMenuRef.current && !plusMenuRef.current.contains(target)) {
        setIsPlusMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  // Reset state when switching to a different project
  useEffect(() => {
    if (prevProjectIdRef.current !== project.id) {
      prevProjectIdRef.current = project.id;
      setActivePanel('chat');
      setActiveSubTab('preview');
      setActiveCodeFilePath(null);
      setConsoleLogs([]);
    }
  }, [project.id]);

  // Re-render the iframe every time a file is added or updated (for static projects)
  const filesSignature = project.files
    .map((f) => `${f.path}:${f.updatedAt}:${f.content.length}`)
    .join('|');

  useEffect(() => {
    setPreviewKey((k) => k + 1);
  }, [filesSignature]);

  // Keep following streamed content only while the user is already near the bottom.
  // Scrolling upward to read earlier messages must never be overridden by new tokens.
  useEffect(() => {
    const container = chatScrollContainerRef.current;
    if (!container || !(isDesktop || activePanel === 'chat') || !shouldAutoScrollChatRef.current) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: isAgentBusy ? 'auto' : 'smooth',
    });
  }, [project.messages, activePanel, isDesktop, isAgentBusy]);

  // Listen for browser automation results from iframe
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === 'LURK_BROWSER_RESULT') {
        setBrowserTestBanner({
          success: !!e.data.success,
          elementCount: Number(e.data.elementCount || 0),
          details: String(e.data.details || ''),
        });
        setTimeout(() => {
          setBrowserTestBanner(null);
        }, 7000);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const runAutomatedBrowserTest = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(
      {
        type: 'LURK_BROWSER_ACTION',
        action: {
          id: `browser_test_${Date.now()}`,
          action: 'inspect',
        },
      },
      '*'
    );
  }, []);

  const derivedArtifacts: ArtifactItem[] = useMemo(() => {
    const existing = project.artifacts || [];
    const existingPaths = new Set(
      existing.map((a) => a.assetPath?.toLowerCase()).filter(Boolean)
    );
    const fromFiles: ArtifactItem[] = project.files
      .filter((f) => {
        const p = f.path.toLowerCase();
        return (
          (p.startsWith('assets/') || f.language === 'asset') &&
          !existingPaths.has(f.path.toLowerCase())
        );
      })
      .map((f) => {
        const lower = f.path.toLowerCase();
        const type: 'image' | 'audio' | 'video' =
          lower.endsWith('.wav') || lower.endsWith('.mp3') || lower.endsWith('.ogg')
            ? 'audio'
            : lower.endsWith('.mp4') || lower.endsWith('.webm')
            ? 'video'
            : 'image';
        return {
          id: `derived_${f.path}`,
          type,
          title: f.path.split('/').pop() || f.path,
          status: 'completed' as const,
          base64Data: f.content,
          mimeType:
            f.mimeType ||
            (type === 'audio'
              ? 'audio/wav'
              : type === 'video'
              ? 'video/mp4'
              : 'image/png'),
          byteLength: f.content ? f.content.length : undefined,
          createdAt: f.updatedAt || Date.now(),
          projectId: project.id,
          assetPath: f.path,
        };
      });
    return [...existing, ...fromFiles];
  }, [project.artifacts, project.files, project.id]);

  const srcDoc = useMemo(() => {
    if (isReact) return '';
    return hasIndexHtml ? buildPreviewSrcDoc(project.files, project.id) : '';
  }, [isReact, hasIndexHtml, project.files, project.id]);

  const sandpackSetup = useMemo(() => {
    if (!isReact) return null;
    return toSandpackFiles(project.files);
  }, [isReact, project.files]);

  const focusPreviewIframe = () => {
    setTimeout(() => {
      iframeRef.current?.focus();
      iframeRef.current?.contentWindow?.focus();
    }, 60);
  };

  const handleRunPreview = () => {
    setPreviewKey((k) => k + 1);
    setActiveSubTab('preview');
    focusPreviewIframe();
  };

  const handleRestartPreview = () => {
    setPreviewKey((k) => k + 1);
    setActiveSubTab('preview');
    focusPreviewIframe();
  };

  const handleRefreshPreview = () => {
    setPreviewKey((k) => k + 1);
    focusPreviewIframe();
  };

  const [queuedMessages, setQueuedMessages] = useState<string[]>([]);
  const queueDispatchRef = useRef(false);

  useEffect(() => {
    if (isAgentBusy) {
      queueDispatchRef.current = false;
      return;
    }
    if (queueDispatchRef.current || queuedMessages.length === 0) return;
    queueDispatchRef.current = true;
    const [nextMessage, ...remaining] = queuedMessages;
    setQueuedMessages(remaining);
    onIterateProject(nextMessage);
  }, [isAgentBusy, queuedMessages, onIterateProject]);

  const handleSendChat = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    setChatInput('');
    if (isAgentBusy || queueDispatchRef.current) {
      setQueuedMessages((prev) => [...prev, trimmed]);
      return;
    }
    onIterateProject(trimmed);
  };

  const handleRenameProjectSubmit = () => {
    setIsRenamingProject(false);
    if (renameProjectValue.trim()) {
      onRenameProject(renameProjectValue.trim());
    } else {
      setRenameProjectValue(project.name);
    }
  };

  // Runtime console and error handler
  const handleLogEntry = useCallback((entry: LogEntry) => {
    setConsoleLogs((prev) => {
      const isDup = prev.some(
        (e) =>
          e.level === entry.level &&
          e.text === entry.text &&
          e.file === entry.file &&
          e.line === entry.line &&
          Math.abs(e.at - entry.at) < 1500
      );
      if (isDup) return prev;
      return [...prev.slice(-199), entry];
    });
    onLogEntry?.(entry);
  }, [onLogEntry]);

  const [previewErrorState, setPreviewErrorState] = useState<{
    message: string;
    file?: string;
    line?: number;
    kind: 'build' | 'runtime';
  } | null>(null);

  const handleClearConsole = useCallback(() => {
    setConsoleLogs([]);
    setPreviewErrorState(null);
  }, []);

  const handleFixWithAi = useCallback(
    (entry: LogEntry) => {
      const loc = entry.file ? ` (${entry.file}${entry.line ? `:${entry.line}` : ''})` : '';
      const prompt = `Fix this error in the code:\n${entry.text}${loc}\nPlease inspect the file and correct the issue so the app runs cleanly.`;
      onIterateProject(prompt);
      if (!isDesktop) {
        setActivePanel('chat');
      }
    },
    [onIterateProject, isDesktop]
  );

  const handleFixErrorsInCode = useCallback(() => {
    const errorItems: string[] = [];
    if (project.runtimeError) {
      errorItems.push(`Runtime error: ${project.runtimeError}`);
    }
    const errorLogs = consoleLogs.filter((l) => l.level === 'error');
    for (const log of errorLogs.slice(-6)) {
      const loc = log.file ? ` (${log.file}${log.line ? `:${log.line}` : ''})` : '';
      errorItems.push(`- ${log.text}${loc}`);
    }
    if (previewErrorState) {
      const loc = previewErrorState.file ? ` (${previewErrorState.file}${previewErrorState.line ? `:${previewErrorState.line}` : ''})` : '';
      errorItems.push(`- [${previewErrorState.kind}] ${previewErrorState.message}${loc}`);
    }

    const prompt =
      errorItems.length > 0
        ? `Fix errors in code:\n${errorItems.join('\n')}\nExamine the failing files, resolve the root cause of these errors, and ensure all inputs, buttons, and views function cleanly without errors.`
        : `Examine the code for syntax, runtime, or rendering errors, and fix them so the app runs smoothly.`;

    onIterateProject(prompt);
    if (!isDesktop) {
      setActivePanel('chat');
    }
  }, [project.runtimeError, consoleLogs, previewErrorState, onIterateProject, isDesktop]);

  const handleReviewAndClean = useCallback(() => {
    const prompt = `Review everything in this project and give me a clean, fully working app or game:
1. Verify all inputs, chat/message bars, textareas, and buttons are responsive and properly wired (check onChange, onSubmit, and disabled attributes).
2. Check and fix any syntax or runtime errors, missing imports, or unhandled null/undefined values.
3. Clean up the code structure, ensure smooth state transitions, and polish the visual UI and layout.`;
    onIterateProject(prompt);
    if (!isDesktop) {
      setActivePanel('chat');
    }
  }, [onIterateProject, isDesktop]);

  const handleOpenFileInCodeTab = useCallback((filePath: string) => {
    setActiveCodeFilePath(filePath);
    setActiveSubTab('code');
    if (!isDesktop) {
      setActivePanel('preview');
    }
  }, [isDesktop]);

  // Connect Lurk Agent real application tools to live workspace handlers
  useEffect(() => {
    registerApplicationActionHandlers({
      openPreview: () => {
        setActiveSubTab('preview');
        if (!isDesktop) setActivePanel('preview');
        setIsChatCollapsed(false);
        focusPreviewIframe();
      },
      restartPreview: () => {
        handleRestartPreview();
        if (!isDesktop) setActivePanel('preview');
      },
      focusPreview: () => {
        focusPreviewIframe();
      },
      openFileInEditor: (path: string) => {
        handleOpenFileInCodeTab(path);
      },
      fixErrorsInCode: () => {
        handleFixErrorsInCode();
      },
      sendBrowserAction: (action, target, value) => {
        return new Promise((resolve) => {
          const iframe = iframeRef.current;
          if (!iframe || !iframe.contentWindow) {
            resolve({
              success: false,
              summary: 'Preview iframe is not currently active.',
            });
            return;
          }
          const actionId = `action_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const timer = setTimeout(() => {
            window.removeEventListener('message', listener);
            resolve({
              success: false,
              summary: 'Browser action timed out waiting for preview response.',
            });
          }, 3500);

          const listener = (event: MessageEvent) => {
            if (
              event.data &&
              event.data.type === 'LURK_BROWSER_RESULT' &&
              (event.data.id === actionId || !event.data.id)
            ) {
              clearTimeout(timer);
              window.removeEventListener('message', listener);
              resolve({
                success: !!event.data.success,
                summary:
                  event.data.summary ||
                  (event.data.success ? 'Action executed' : 'Action failed'),
                elementCount: event.data.elements
                  ? (event.data.elements.buttons || 0) +
                    (event.data.elements.inputs || 0) +
                    (event.data.elements.canvas || 0)
                  : undefined,
                details: JSON.stringify(event.data.elements || {}),
              });
            }
          };

          window.addEventListener('message', listener);
          try {
            iframe.contentWindow.postMessage(
              {
                type: 'LURK_BROWSER_ACTION',
                id: actionId,
                action,
                target,
                value,
              },
              '*'
            );
          } catch (postErr) {
            clearTimeout(timer);
            window.removeEventListener('message', listener);
            resolve({
              success: false,
              summary: `Failed to dispatch action: ${String(postErr)}`,
            });
          }
        });
      },
      getDiagnostics: () => {
        return {
          errorCount:
            consoleLogs.filter((l) => l.level === 'error').length +
            (project.runtimeError ? 1 : 0) +
            (previewErrorState ? 1 : 0),
          runtimeError: project.runtimeError || (previewErrorState ? previewErrorState.message : null),
          recentErrors: consoleLogs
            .filter((l) => l.level === 'error')
            .map((l) => l.text),
          hasFiles: project.files.length > 0,
          fileCount: project.files.length,
          projectId: project.id,
        };
      },
    });

    return () => {
      unregisterApplicationActionHandlers();
    };
  }, [
    isDesktop,
    project.files.length,
    project.runtimeError,
    previewErrorState,
    consoleLogs,
    handleRestartPreview,
    handleFixErrorsInCode,
    handleOpenFileInCodeTab,
  ]);

  const errorCount = useMemo(() => {
    return consoleLogs.filter((l) => l.level === 'error').length;
  }, [consoleLogs]);

  const hasCodeErrors = errorCount > 0 || !!project.runtimeError || !!previewErrorState;

  // Effort mapping
  const currentEffortStep: 'low' | 'medium' | 'high' | 'max' =
    settings?.agentSpeed === 'fast'
      ? 'low'
      : settings?.agentSpeed === 'detailed'
      ? 'high'
      : 'medium';

  const currentEffortIndex = Math.max(
    0,
    EFFORT_STEPS.findIndex((s) => s.id === currentEffortStep)
  );

  const handleSetEffort = (step: 'low' | 'medium' | 'high' | 'max') => {
    if (!onUpdateSettings || !settings) return;
    const mappedSpeed =
      step === 'low'
        ? 'fast'
        : step === 'high' || step === 'max'
        ? 'detailed'
        : 'balanced';
    onUpdateSettings({ ...settings, agentSpeed: mappedSpeed });
  };

  // Render the workspace content tabs
  const renderTabPanes = () => {
    return (
      <div className="flex-1 flex flex-col min-h-0 w-full h-full relative overflow-hidden bg-[#1A1A1A]">
        {/* 1. Real Browser Pane (replaces basic preview with full browser experience) */}
        <div
          className={
            activeSubTab === 'preview' || activeSubTab === 'browser'
              ? 'w-full h-full flex flex-col min-h-0 flex-1 overflow-hidden'
              : 'hidden'
          }
        >
          {browserTestBanner && (
            <div
              className={`px-3.5 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0 ${
                browserTestBanner.success
                  ? 'bg-emerald-950/90 border-emerald-800/80 text-emerald-200'
                  : 'bg-red-950/90 border-red-800/80 text-red-200'
              }`}
            >
              <div className="flex items-center gap-2 truncate">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-medium">
                  Autonomous Browser Test: Verified {browserTestBanner.elementCount} interactive elements
                </span>
                <span className="text-zinc-300 truncate hidden sm:inline">
                  ({browserTestBanner.details})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setBrowserTestBanner(null)}
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {hasCodeErrors && (
            <div className="px-3.5 py-1.5 bg-red-950/90 border-b border-red-800/80 text-xs text-red-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 truncate">
                <Wrench className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span className="truncate font-mono">
                  {project.runtimeError || previewErrorState?.message || `${errorCount} error${errorCount > 1 ? 's' : ''} detected`}
                </span>
              </div>
              <button
                type="button"
                onClick={handleFixErrorsInCode}
                className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Wrench className="w-3 h-3" />
                <span>Fix errors</span>
              </button>
            </div>
          )}
          <BrowserPane
            project={project}
            previewKey={previewKey}
            iframeRef={iframeRef}
            onFocusIframe={focusPreviewIframe}
            onLogEntry={handleLogEntry}
            onRetrySandpack={handleRestartPreview}
            onFixErrorsInCode={handleFixErrorsInCode}
            onPreviewError={(err) => {
              setPreviewErrorState(err);
              onPreviewError?.(err);
            }}
            isAgentBusy={isAgentBusy}
          />
        </div>

        {/* 2. Code Pane */}
        <div
          className={
            activeSubTab === 'code'
              ? 'w-full h-full flex flex-col min-h-0'
              : 'hidden'
          }
        >
          <CodePane
            project={project}
            onUpdateFile={onUpdateFile}
            isAgentBusy={isAgentBusy}
            activeFilePath={activeCodeFilePath}
            onSelectFile={(path) => setActiveCodeFilePath(path)}
          />
        </div>

        {/* 3. Files Pane */}
        <div
          className={
            activeSubTab === 'files'
              ? 'w-full h-full flex flex-col min-h-0'
              : 'hidden'
          }
        >
          <FilesPane
            project={project}
            onOpenFileInCodeTab={handleOpenFileInCodeTab}
          />
        </div>

        {/* 4. Terminal Pane */}
        <div
          className={
            activeSubTab === 'terminal'
              ? 'w-full h-full flex flex-col min-h-0'
              : 'hidden'
          }
        >
          <TerminalPane project={project} />
        </div>

        {/* 5. Database & Payment Integrations Pane */}
        <div
          className={
            activeSubTab === 'integrations'
              ? 'w-full h-full flex flex-col min-h-0'
              : 'hidden'
          }
        >
          <IntegrationsPane project={project} />
        </div>

        {/* 6. Console Pane */}
        <div
          className={
            activeSubTab === 'console'
              ? 'w-full h-full flex flex-col min-h-0'
              : 'hidden'
          }
        >
          <ConsolePane
            logs={consoleLogs}
            onClear={handleClearConsole}
            onFixWithAi={onFixWithAi || handleFixWithAi}
            onFixAllErrors={handleFixErrorsInCode}
          />
        </div>
      </div>
    );
  };

  // Reusable Overflow Menu
  const renderOverflowMenu = () => (
    <div className="relative" ref={overflowMenuRef}>
      <button
        type="button"
        onClick={() => setIsOverflowMenuOpen((v) => !v)}
        aria-label="More options"
        className="w-8 h-8 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 flex items-center justify-center transition-colors cursor-pointer"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {isOverflowMenuOpen && (
        <div className="absolute right-0 top-full mt-1.5 z-50 w-52 bg-[#121218] border border-zinc-800 rounded-xl shadow-2xl p-1.5 text-xs animate-in fade-in zoom-in-95 duration-100">
          <button
            onClick={() => {
              setActiveSubTab('code');
              if (!isDesktop) setActivePanel('preview');
              setIsOverflowMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/70 cursor-pointer"
          >
            <Code2 className="w-4 h-4 text-violet-400" />
            <span>Code Editor</span>
          </button>
          <button
            onClick={() => {
              setActiveSubTab('files');
              if (!isDesktop) setActivePanel('preview');
              setIsOverflowMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/70 cursor-pointer"
          >
            <FolderTree className="w-4 h-4 text-violet-400" />
            <span>Files Explorer</span>
          </button>
          <button
            onClick={() => {
              setActiveSubTab('console');
              if (!isDesktop) setActivePanel('preview');
              setIsOverflowMenuOpen(false);
            }}
            className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/70 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-violet-400" />
              <span>Console Logs</span>
            </div>
            {errorCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-red-950 text-red-300 border border-red-800/80">
                {errorCount}
              </span>
            )}
          </button>
          <button
            onClick={() => {
              setIsArtifactsGalleryOpen(true);
              setIsOverflowMenuOpen(false);
            }}
            className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/70 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-violet-400" />
              <span>Project Artifacts</span>
            </div>
            {derivedArtifacts.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-violet-950 text-violet-300 border border-violet-800/80">
                {derivedArtifacts.length}
              </span>
            )}
          </button>
          <button
            onClick={() => {
              setActiveSubTab('preview');
              if (!isDesktop) setActivePanel('preview');
              runAutomatedBrowserTest();
              setIsOverflowMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/70 cursor-pointer"
          >
            <Play className="w-4 h-4 text-emerald-400" />
            <span>Automated Browser Test</span>
          </button>
          <div className="my-1 border-t border-zinc-800/80" />
          {hasCodeErrors && (
            <button
              onClick={() => {
                handleFixErrorsInCode();
                setIsOverflowMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-red-300 hover:bg-red-950/60 cursor-pointer"
            >
              <Wrench className="w-4 h-4 text-red-400" />
              <span>Fix errors in code</span>
            </button>
          )}
          <button
            onClick={() => {
              handleReviewAndClean();
              setIsOverflowMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/70 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span>Review & Clean up</span>
          </button>
          <button
            onClick={() => {
              handleRestartPreview();
              setIsOverflowMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/70 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 text-zinc-400" />
            <span>Restart Preview</span>
          </button>
          <button
            onClick={() => {
              downloadProjectBundle(project);
              setIsOverflowMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/70 cursor-pointer"
          >
            <Download className="w-4 h-4 text-zinc-400" />
            <span>Download ZIP</span>
          </button>
        </div>
      )}
    </div>
  );

  const latestComposerPlanMessage = [...project.messages]
    .reverse()
    .find((message) =>
      message.role === 'assistant' &&
      Boolean(message.plan || message.buildRun?.plan)
    );
  const latestComposerPlan = latestComposerPlanMessage?.plan || latestComposerPlanMessage?.buildRun?.plan;
  const composerPlanSteps = latestComposerPlanMessage?.buildSteps || [];
  const composerPlanTodos = latestComposerPlan?.todos || latestComposerPlanMessage?.todos || [];
  const composerPlanDoneCount = composerPlanSteps.filter((step) => step.status === 'done').length;
  const composerPlanActiveStep = composerPlanSteps.find((step) => step.status === 'running');
  const composerPlanErrorCount = composerPlanSteps.filter((step) => step.status === 'error').length;
  const composerPlanTotal = composerPlanSteps.length || composerPlanTodos.length;
  const composerPlanStatus = composerPlanActiveStep
    ? 'Working on ' + (composerPlanActiveStep.liveLabel || composerPlanActiveStep.label)
    : composerPlanErrorCount > 0
    ? 'Needs attention'
    : composerPlanTotal > 0 && composerPlanDoneCount === composerPlanTotal
    ? 'All steps done'
    : composerPlanTotal > 0
    ? composerPlanDoneCount + ' of ' + composerPlanTotal + ' done'
    : 'Plan ready';

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#1A1A1A]">
      {/* 1. COMPACT MINIMAL PROJECT HEADER (Bolt-inspired) */}
      <header className="h-12 shrink-0 px-3.5 sm:px-4 border-b border-zinc-800/80 bg-[#1A1A1A] flex items-center justify-between gap-3">
        {/* Left: Lurk Logo + Project Name */}
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/lurk-icon.svg?v=3" alt="Lurk" width="24" height="24" className="w-6 h-6 object-contain shrink-0" />

          {isRenamingProject ? (
            <input
              type="text"
              value={renameProjectValue}
              onChange={(e) => setRenameProjectValue(e.target.value)}
              onBlur={handleRenameProjectSubmit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRenameProjectSubmit();
                if (e.key === 'Escape') {
                  setRenameProjectValue(project.name);
                  setIsRenamingProject(false);
                }
              }}
              autoFocus
              className="bg-zinc-900 border border-violet-500 text-white text-sm font-medium px-2 py-0.5 rounded focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setIsRenamingProject(true)}
              className="text-sm font-medium text-white hover:text-violet-300 truncate max-w-[170px] sm:max-w-xs cursor-pointer text-left"
              title="Click to rename"
            >
              <span className="truncate">{project.name}</span>
            </button>
          )}
        </div>

        {/* Mobile Chat / Preview switcher */}
        {!isDesktop && (
          <div className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-[#111114] p-1 shrink-0" role="tablist" aria-label="Workspace panels">
            <button type="button" role="tab" aria-selected={activePanel === 'chat'} onClick={() => setActivePanel('chat')} className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${activePanel === 'chat' ? 'bg-[#292933] text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'}`}>
              <PanelLeftOpen className="w-3.5 h-3.5" /> Chat
            </button>
            <button type="button" role="tab" aria-selected={activePanel === 'preview'} onClick={() => setActivePanel('preview')} className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${activePanel === 'preview' ? 'bg-violet-600 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'}`}>
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
          </div>
        )}
      </header>

      {storageError && (
        <div className="px-4 py-2 bg-red-950/60 border-b border-red-800/80 text-xs text-red-200 flex items-center justify-between gap-3 shrink-0">
          <span className="break-words">{storageError}</span>
          {onDismissStorageError && (
            <button
              type="button"
              onClick={onDismissStorageError}
              className="px-2 py-0.5 rounded bg-red-900/60 hover:bg-red-800 text-red-100 font-semibold shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* 2. WORKSPACE BODY: Mobile clean switch / Desktop split layout */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden bg-[#1A1A1A]">
        {/* CHAT / CONVERSATION COLUMN */}
        {(isDesktop ? !isChatCollapsed : activePanel === 'chat') && (
          <div
            className={
              isDesktop
                ? 'flex flex-col overflow-hidden min-h-0 h-full w-[360px] lg:w-[400px] flex-none border-r border-zinc-800/80 bg-[#1A1A1A]'
                : 'flex-1 flex flex-col overflow-hidden bg-[#1A1A1A]'
            }
          >
            {/* Desktop chat collapse toggle */}
            {isDesktop && (
              <div className="h-9 px-3 border-b border-zinc-800/60 flex items-center justify-between shrink-0 text-xs text-zinc-400">
                <span className="font-medium text-zinc-300">Conversation</span>
                <button
                  type="button"
                  onClick={() => setIsChatCollapsed(true)}
                  title="Hide Chat (Maximize Preview)"
                  className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Continuous Conversation Message List (Spacious & Minimal) */}
            <div
              ref={chatScrollContainerRef}
              onScroll={(event) => {
                const element = event.currentTarget;
                shouldAutoScrollChatRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120;
              }}
              className="flex-1 overflow-y-auto touch-scroll px-4 sm:px-5 py-5 sm:py-6 space-y-7 max-w-2xl w-full mx-auto"
            >
              {project.messages.map((msg, msgIndex) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end pt-1">
                      <div className="bg-[#2F2F2F] text-white text-base sm:text-[17px] px-4 py-3 rounded-2xl max-w-[88%] leading-relaxed">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                // AI Message: Clean typography without heavy cards
                const isLatestAssistantMessage = !project.messages.slice(msgIndex + 1).some((next) => next.role === 'assistant');
                const showTypingIndicator = isAgentBusy && isLatestAssistantMessage;
                const generatedImageFile = msg.imageAssetPath
                  ? project.files.find((file) => file.path === msg.imageAssetPath)
                  : undefined;
                const generatedImageUrl = generatedImageFile ? getProjectFileDataUrl(generatedImageFile) : '';
                return (
                  <div key={msg.id} className="space-y-3 pt-1">
                    {msg.content === 'Thinking…' ? null : msg.content && (
                      <MarkdownRenderer content={msg.content} />
                    )}
                    {generatedImageUrl && (
                      <div className="mt-3 max-w-[440px] overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
                        <img src={generatedImageUrl} alt={msg.imagePrompt || 'Image generated by GNX PAL'} className="block h-auto w-full" />
                        <div className="px-3 py-2 text-[11px] text-zinc-500">
                          GNX PAL · {msg.imageModel || 'Image model'}
                        </div>
                      </div>
                    )}
                    {/* Compact collapsible TODO plan section */}
                    {((msg.todos && msg.todos.length > 0) || (msg.plan?.todos && msg.plan.todos.length > 0)) && (
                      <div className="pt-0.5 pb-1">
                        <button
                          type="button"
                          onClick={() => setIsPlanExpanded(!isPlanExpanded)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 hover:text-zinc-200 cursor-pointer"
                        >
                          <ChevronRight
                            className={`w-3 h-3 text-zinc-500 transition-transform ${
                              isPlanExpanded ? 'rotate-90' : ''
                            }`}
                          />
                          <span className="font-medium text-zinc-300">Plan & Tasks</span>
                          <span className="text-[10px] text-zinc-500">
                            ({(msg.todos || msg.plan?.todos || []).length} steps)
                          </span>
                        </button>
                        {isPlanExpanded && (
                          <div className="mt-1.5 ml-1.5 pl-3 border-l border-zinc-800/80 space-y-1 text-xs font-mono">
                            {(msg.todos || msg.plan?.todos || []).map((todo, tIdx) => (
                              <div key={tIdx} className="flex items-center gap-2 text-zinc-400 py-0.5">
                                <span className="text-zinc-600 text-xs">○</span>
                                <span className="leading-tight">{todo}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Inline activity feed: muted text, no card or progress container */}
                    {msg.buildSteps && msg.buildSteps.length > 0 && (
                      <div className="space-y-1.5 font-sans text-[13px] text-zinc-500">
                        {msg.buildSteps.filter((step) => project.summary === 'Chat conversation' ? step.status === 'running' || (step.status === 'done' && step.id.startsWith('file:')) || step.toolType === 'web_search' || /\b(web search|searching (the )?web)\b/i.test(step.liveLabel || step.label) : step.status !== 'pending').map((step) => {
                          const activityLabel = step.liveLabel || step.label;
                          const isWebSearch = step.toolType === 'web_search' || /\b(web search|searching (the )?web)\b/i.test(activityLabel);
                          const isWriting = (step.status === 'running' || step.status === 'done') && /\b(writing|editing|creating|generating|typing|updating|implementing|coding)\b/i.test(activityLabel);
                          const isReading = step.status === 'running' && !isWebSearch && /\b(reading|opening|inspecting|loading|analyzing|reviewing|fetching|browsing)\b/i.test(activityLabel);
                          const isDocumentActivity = isWriting || isReading || isWebSearch;
                          const isThinking = step.toolType === 'thinking' || /thinking/i.test(activityLabel);
                          const isExpanded = expandedStepIds[step.id] ?? (isThinking || isWriting);
                          const displayLabel =
                            project.summary === 'Chat conversation' && step.status === 'running'
                              ? (isThinking ? 'Thinking' : isDocumentActivity ? activityLabel : activityLabel && activityLabel !== step.label ? activityLabel : 'Working')
                              : step.status === 'running' && step.liveLabel
                              ? step.liveLabel
                              : step.label;
                          const targetCodePath = step.id.startsWith('file:')
                            ? step.id.slice(5)
                            : (activityLabel.match(/(?:Editing|Creating|Writing|Updating)\\s+(.+?)(?:…|$)/i)?.[1] || '');
                          const liveCodeFile = isWriting && targetCodePath
                            ? project.files.find((f) =>
                                normalizeAssetPath(f.path).toLowerCase() ===
                                normalizeAssetPath(targetCodePath).toLowerCase()
                              )
                            : undefined;
                          const matchedAssetFile =
                            step.assetPath && step.status === 'done'
                              ? project.files.find(
                                  (f) =>
                                    normalizeAssetPath(f.path).toLowerCase() ===
                                    normalizeAssetPath(step.assetPath!).toLowerCase()
                                )
                              : undefined;
                          const assetDataUrl =
                            matchedAssetFile && matchedAssetFile.content
                              ? getProjectFileDataUrl(matchedAssetFile)
                              : '';

                          return (
                            <div
                              key={step.id}
                              className={project.summary === "Chat conversation" ? "py-0.5" : "group py-0.5 transition-colors"}
                            >
                              <div
                                onClick={() => { if (project.summary !== "Chat conversation" || isThinking) toggleStepExpanded(step.id); }}
                                className={project.summary === "Chat conversation" && !isThinking ? "flex items-start gap-2" : "flex items-start gap-2 cursor-pointer select-none"}
                              >
                                {step.status === 'running' ? (
                                  isWebSearch ? <LurkWebSearchActivity /> : isThinking ? <LurkThinkingIndicator /> : isDocumentActivity ? <LurkDocumentActivity mode={isReading ? 'reading' : 'writing'} /> : <LurkTypingIndicator />
                                ) : step.status === 'done' ? (
                                  <span className="text-zinc-600 shrink-0 text-xs leading-none mt-0.5">✓</span>
                                ) : step.status === 'error' ? (
                                  <span className="text-zinc-500 shrink-0 text-xs leading-none mt-0.5">✕</span>
                                ) : (
                                  <span className="text-zinc-700 shrink-0 text-xs leading-none mt-0.5">○</span>
                                )}

                                <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                                  <span
                                    className={
                                      step.status === 'running'
                                        ? 'text-zinc-400 font-normal'
                                        : step.status === 'done'
                                        ? 'text-zinc-600'
                                        : step.status === 'error'
                                        ? 'text-zinc-400 font-normal'
                                        : 'text-zinc-600'
                                    }
                                  >
                                    {displayLabel}
                                    {isWriting && <span className="ml-1 text-zinc-500 animate-pulse" aria-hidden="true">▍</span>}
                                  </span>
                                  {(project.summary !== "Chat conversation" || isThinking) && <ChevronRight
                                    className={`w-3 h-3 text-zinc-600 group-hover:text-zinc-400 shrink-0 transition-transform ${
                                      isExpanded ? 'rotate-90' : ''
                                    }`}
                                  />}
                                </div>
                              </div>

                              {project.summary === "Chat conversation" && step.toolType === 'image' && step.status === 'running' && (
                                <div className="mt-3 ml-5">
                                  <GnxPalGenerationCard />
                                </div>
                              )}

                              {project.summary === "Chat conversation" && step.toolType === 'image' && step.status === 'done' && assetDataUrl && (
                                <div className="mt-3 ml-5 overflow-hidden rounded-2xl border border-zinc-800 bg-[#0b0b10]">
                                  <div className="px-3 py-2 text-[11px] font-medium tracking-wide text-zinc-400">GENERATED IMAGE</div>
                                  <img
                                    src={assetDataUrl}
                                    alt={step.assetPath || step.label || 'Generated image'}
                                    className="block w-full max-h-[420px] object-contain bg-zinc-950"
                                  />
                                </div>
                              )}

                              {/* Collapsed quick previews */}
                              {project.summary !== "Chat conversation" && !isExpanded && (
                                <div className="ml-5">
                                  {/* Web search source badges */}
                                  {step.toolType === 'web_search' &&
                                    step.status === 'done' &&
                                    step.sources &&
                                    step.sources.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5 mt-1 font-sans">
                                        {step.sources.slice(0, 3).map((src, sIdx) => (
                                          <a
                                            key={`${src.uri}-${sIdx}`}
                                            href={src.uri}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[11px] text-violet-300 hover:text-violet-200 truncate max-w-xs"
                                          >
                                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                            <span className="truncate">{src.title || src.uri}</span>
                                          </a>
                                        ))}
                                      </div>
                                    )}

                                  {/* Image small thumbnail */}
                                  {step.toolType === 'image' && step.status === 'done' && assetDataUrl && (
                                    <div className="mt-1.5">
                                      <img
                                        src={assetDataUrl}
                                        alt={step.assetPath || step.label}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const art = derivedArtifacts.find(
                                            (a) => a.assetPath === step.assetPath
                                          );
                                          if (art) setSelectedArtifact(art);
                                          else toggleStepExpanded(step.id);
                                        }}
                                        referrerPolicy="no-referrer"
                                        className="w-16 h-16 object-cover rounded-lg border border-zinc-800 bg-zinc-950 cursor-pointer hover:border-violet-500 transition-colors"
                                      />
                                    </div>
                                  )}
                                </div>
                              )}

                              {project.summary === "Chat conversation" && isThinking && isExpanded && (
                                <div className="mt-2 ml-5 max-w-3xl text-[13px] leading-relaxed text-zinc-400 whitespace-pre-wrap">
                                  {step.thinkingSummary || step.summary || "Analyzing your request, identifying the main requirements, and preparing the steps before building."}
                                  {step.status === 'running' && <span className="ml-0.5 text-zinc-500 animate-pulse" aria-hidden="true">▍</span>}
                                </div>
                              )}

                              {project.summary === "Chat conversation" && isWriting && isExpanded && (
                                liveCodeFile && liveCodeFile.encoding !== 'base64' && liveCodeFile.language !== 'asset' ? (
                                  <ChatLiveCodeBlock
                                    key={`${targetCodePath}:${liveCodeFile.updatedAt}`}
                                    path={targetCodePath}
                                    content={liveCodeFile.content}
                                    status={step.status === 'running' ? 'running' : 'done'}
                                  />
                                ) : (
                                  <div className="mt-2 ml-5 max-w-3xl rounded-xl border border-zinc-800/90 bg-[#09090d] px-3 py-3 font-mono text-[11px] text-zinc-500">
                                    {step.liveLabel || 'Waiting for code…'}
                                    <span className="ml-1 animate-pulse text-violet-400">▍</span>
                                  </div>
                                )
                              )}
                              {/* Expandable Rich Activity Details (Terminal, Tests, Code, Thinking, Media) */}
                              {project.summary !== "Chat conversation" && isExpanded && (
                                <div className="mt-2.5 ml-5 space-y-2 font-sans text-xs">
                                  {/* 1. Terminal Command Execution Details */}
                                  {(step.command || step.toolType === 'command') && (
                                    <div className="p-3 rounded-lg bg-[#0b0b10] border border-zinc-800/80 font-mono text-[11px]">
                                      <div className="flex items-center justify-between text-zinc-400 pb-1.5 mb-1.5 border-b border-zinc-800/60">
                                        <div className="flex items-center gap-1.5">
                                          <Terminal className="w-3.5 h-3.5 text-violet-400" />
                                          <span className="text-zinc-300">{step.cwd || '.'}</span>
                                        </div>
                                        <span
                                          className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                                            step.exitCode === 0
                                              ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/60'
                                              : 'bg-red-950/80 text-red-400 border border-red-800/60'
                                          }`}
                                        >
                                          Exit: {step.exitCode ?? (step.status === 'done' ? 0 : 1)}
                                        </span>
                                      </div>
                                      <div className="text-violet-300 select-all">$ {step.command || step.label}</div>
                                      {step.stdout && (
                                        <div className="mt-2">
                                          <div className="text-[10px] text-zinc-500 uppercase tracking-wide">Output</div>
                                          <pre className="mt-0.5 p-2 rounded bg-zinc-950 text-zinc-300 max-h-36 overflow-y-auto whitespace-pre-wrap text-[11px]">
                                            {step.stdout}
                                          </pre>
                                        </div>
                                      )}
                                      {step.stderr && (
                                        <div className="mt-2">
                                          <div className="text-[10px] text-red-400 uppercase tracking-wide">Errors</div>
                                          <pre className="mt-0.5 p-2 rounded bg-red-950/40 text-red-300 max-h-24 overflow-y-auto whitespace-pre-wrap text-[11px]">
                                            {step.stderr}
                                          </pre>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {/* 2. Test & Verification Execution Details */}
                                  {(step.testResult || step.toolType === 'test') && (
                                    <div className="p-3 rounded-lg bg-[#0b0b10] border border-zinc-800/80">
                                      <div className="flex items-center justify-between mb-1.5">
                                        <div className="flex items-center gap-1.5">
                                          <CheckCircle2
                                            className={`w-3.5 h-3.5 ${
                                              step.testResult?.passed !== false
                                                ? 'text-emerald-400'
                                                : 'text-red-400'
                                            }`}
                                          />
                                          <span className="font-medium text-white">
                                            {step.testResult?.action || 'Static Validation & Type Check'}
                                          </span>
                                        </div>
                                        <span
                                          className={`text-[11px] font-semibold ${
                                            step.testResult?.passed !== false
                                              ? 'text-emerald-400'
                                              : 'text-red-400'
                                          }`}
                                        >
                                          {step.testResult?.passed !== false ? '✓ PASSED' : '✕ FAILED'}
                                        </span>
                                      </div>
                                      <p className="text-zinc-300 text-xs leading-relaxed">
                                        {step.testResult?.output ||
                                          `All project files passed AST parsing, syntax validation, and module dependency checks.`}
                                      </p>
                                    </div>
                                  )}

                                  {/* 3. Browser Automation / Test Details */}
                                  {(step.browserResult || step.toolType === 'browser') && (
                                    <div className="p-3 rounded-lg bg-[#0b0b10] border border-zinc-800/80">
                                      <div className="flex items-center justify-between mb-1.5">
                                        <div className="flex items-center gap-1.5">
                                          <Play className="w-3.5 h-3.5 text-emerald-400" />
                                          <span className="font-medium text-white">
                                            Browser Preview Interaction Test
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            runAutomatedBrowserTest();
                                            setActiveSubTab('preview');
                                            if (!isDesktop) setActivePanel('preview');
                                          }}
                                          className="px-2 py-0.5 rounded bg-violet-600/30 text-violet-300 hover:bg-violet-600/50 text-[11px] font-medium transition-colors"
                                        >
                                          Re-run in Preview
                                        </button>
                                      </div>
                                      <p className="text-zinc-300 text-xs">
                                        {step.browserResult?.details ||
                                          `Interactive DOM elements inspected: ${
                                            step.browserResult?.elementCount ?? 0
                                          } buttons, links, inputs & canvas responsive.`}
                                      </p>
                                    </div>
                                  )}

                                  {/* 4. Thinking & Architecture Plan */}
                                  {(step.thinkingSummary || step.toolType === 'thinking') && (
                                    <div className="max-w-3xl text-[13px] leading-relaxed text-zinc-400 whitespace-pre-wrap">
                                      {step.thinkingSummary || step.summary || 'Analyzing the request and preparing the build plan.'}
                                      {step.status === 'running' && <span className="ml-0.5 text-zinc-500 animate-pulse" aria-hidden="true">▍</span>}
                                    </div>
                                  )}

                                  {/* 5. Code File Operation */}
                                  {step.label && (step.label.includes('.') || step.toolType === 'code') && (
                                    <div className="p-2.5 rounded-lg bg-[#0b0b10] border border-zinc-800/80 flex items-center justify-between gap-3">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <Code2 className="w-4 h-4 text-violet-400 shrink-0" />
                                        <span className="font-mono text-xs text-zinc-200 truncate">
                                          {step.label.replace(/^✓\s*|^✎\s*|^Wrote\s*|^Created\s*|^Updated\s*/, '')}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const match = step.label.match(/([a-zA-Z0-9_\-./]+\.[a-zA-Z0-9]+)/);
                                          if (match) handleOpenFileInCodeTab(match[1]);
                                        }}
                                        className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-violet-300 text-xs font-medium cursor-pointer whitespace-nowrap transition-colors"
                                      >
                                        Open in Editor →
                                      </button>
                                    </div>
                                  )}

                                  {/* 6. Media Artifacts: Image, Audio, Video */}
                                  {step.toolType === 'image' && assetDataUrl && (
                                    <div className="p-3 rounded-lg bg-[#0b0b10] border border-zinc-800/80 space-y-2">
                                      <div className="flex items-center justify-between">
                                        <span className="font-medium text-white">Generated Image</span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            const art = derivedArtifacts.find(
                                              (a) => a.assetPath === step.assetPath
                                            );
                                            if (art) setSelectedArtifact(art);
                                          }}
                                          className="text-violet-400 hover:text-violet-300 text-xs"
                                        >
                                          Expand Fullscreen
                                        </button>
                                      </div>
                                      <img
                                        src={assetDataUrl}
                                        alt={step.assetPath || step.label}
                                        className="w-full max-h-56 object-contain rounded-lg border border-zinc-800 bg-zinc-950"
                                      />
                                      {step.summary && (
                                        <p className="text-zinc-400 text-xs">{step.summary}</p>
                                      )}
                                    </div>
                                  )}

                                  {step.toolType === 'audio' && assetDataUrl && (
                                    <div className="p-3 rounded-lg bg-[#0b0b10] border border-zinc-800/80 space-y-2">
                                      <div className="flex items-center gap-1.5 text-violet-400 font-medium">
                                        <Music className="w-4 h-4" />
                                        <span className="text-white">Generated Audio</span>
                                      </div>
                                      <audio controls src={assetDataUrl} className="w-full h-8" />
                                      {step.summary && (
                                        <p className="text-zinc-400 text-xs">{step.summary}</p>
                                      )}
                                    </div>
                                  )}

                                  {step.toolType === 'video' && assetDataUrl && (
                                    <div className="p-3 rounded-lg bg-[#0b0b10] border border-zinc-800/80 space-y-2">
                                      <div className="flex items-center gap-1.5 text-violet-400 font-medium">
                                        <Film className="w-4 h-4" />
                                        <span className="text-white">Generated Video</span>
                                      </div>
                                      <video
                                        controls
                                        playsInline
                                        src={assetDataUrl}
                                        className="w-full max-h-56 rounded-lg bg-black"
                                      />
                                    </div>
                                  )}

                                  {/* 7. Web Search Expanded Summary & Sources */}
                                  {step.toolType === 'web_search' && (
                                    <div className="p-3 rounded-lg bg-[#0b0b10] border border-zinc-800/80 space-y-2">
                                      <div className="font-medium text-white flex items-center gap-1.5">
                                        <Globe className="w-3.5 h-3.5 text-violet-400" />
                                        <span>Web Research Findings</span>
                                      </div>
                                      {step.summary && (
                                        <p className="text-zinc-300 text-xs leading-relaxed">
                                          {step.summary}
                                        </p>
                                      )}
                                      {step.sources && step.sources.length > 0 && (
                                        <div className="space-y-1 pt-1">
                                          <div className="text-[10px] text-zinc-500 uppercase tracking-wide">
                                            Verified Sources
                                          </div>
                                          {step.sources.map((src, sIdx) => (
                                            <a
                                              key={sIdx}
                                              href={src.uri}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="flex items-center gap-1.5 text-violet-400 hover:text-violet-300 text-xs truncate"
                                            >
                                              <ExternalLink className="w-3 h-3 shrink-0" />
                                              <span className="truncate">{src.title || src.uri}</span>
                                            </a>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Grouped file operations */}
                    {msg.changes && msg.changes.length > 0 && !msg.buildSteps && (
                      <div className="text-xs font-mono text-zinc-400 flex flex-wrap gap-x-3 gap-y-1 pt-1">
                        {msg.changes.map((c, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1 text-zinc-400">
                            <span className="text-emerald-400">✓</span> {c}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Retry on failed step */}
                    {((msg.canRetryFix && onRetryAutoFix) ||
                      (msg.buildSteps?.some((s) => s.status === 'error') && onRetryBuild)) && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              msg.buildSteps?.some((s) => s.status === 'error') &&
                              onRetryBuild
                            ) {
                              onRetryBuild(msg.id);
                            } else if (onRetryAutoFix) {
                              onRetryAutoFix();
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-300 text-xs font-medium cursor-pointer transition-colors"
                        >
                          <RotateCcw className="w-3 h-3 text-violet-400" />
                          <span>Retry failed step</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>

            {/* 3. MINIMAL AI COMPOSER */}
            <div className="px-3 sm:px-4 pb-[calc(0.65rem+env(safe-area-inset-bottom,0px))] pt-2 bg-[#1A1A1A] shrink-0">
              <div className="max-w-2xl w-full mx-auto">
                {latestComposerPlanMessage && (
                  <div className="mb-2 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#202020] shadow-[0_12px_35px_-25px_rgba(0,0,0,0.9)]">
                    <button
                      type="button"
                      aria-expanded={isComposerPlanOpen}
                      aria-controls="lurk-composer-build-plan"
                      onClick={() => setIsComposerPlanOpen((open) => !open)}
                      className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.035]"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.045]">
                        <Sparkles className="h-4 w-4 text-zinc-200" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-zinc-100">
                          {latestComposerPlan?.projectName || 'Build plan'}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-zinc-500">
                          {composerPlanStatus}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full border border-white/[0.08] bg-black/15 px-2 py-1 text-[10px] font-medium tabular-nums text-zinc-400">
                        {composerPlanDoneCount}/{composerPlanTotal} done
                      </span>
                      <ChevronDown className={'h-4 w-4 shrink-0 text-zinc-500 transition-transform ' + (isComposerPlanOpen ? 'rotate-180' : '')} />
                    </button>

                    {isComposerPlanOpen && (
                      <div
                        id="lurk-composer-build-plan"
                        className="max-h-[min(42vh,320px)] overflow-y-auto border-t border-white/[0.07] px-3.5 py-3"
                      >
                        {latestComposerPlan?.summary && (
                          <p className="mb-3 text-xs leading-relaxed text-zinc-400">
                            {latestComposerPlan.summary}
                          </p>
                        )}

                        {composerPlanTodos.length > 0 && (
                          <div className="mb-3">
                            <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-600">
                              Plan goals
                            </div>
                            <div className="space-y-1.5">
                              {composerPlanTodos.map((todo, index) => (
                                <div key={index} className="flex items-start gap-2 text-xs leading-relaxed text-zinc-400">
                                  <span className="mt-[2px] text-zinc-600">{index + 1}.</span>
                                  <span className="min-w-0">{todo}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-600">
                            Execution steps
                          </div>
                          {composerPlanActiveStep && (
                            <span className="inline-flex items-center gap-1.5 text-[10px] text-zinc-400">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              In progress
                            </span>
                          )}
                        </div>

                        {composerPlanSteps.length > 0 ? (
                          <div className="space-y-1">
                            {composerPlanSteps.map((step) => (
                              <div key={step.id} className="rounded-xl px-2.5 py-2 transition-colors hover:bg-white/[0.035]">
                                <div className="flex items-start gap-2.5">
                                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                                    {step.status === 'running' ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-200" />
                                    ) : step.status === 'done' ? (
                                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                    ) : step.status === 'error' ? (
                                      <AlertCircle className="h-4 w-4 text-red-400" />
                                    ) : (
                                      <span className="h-2 w-2 rounded-full border border-zinc-700" />
                                    )}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className={'block text-xs leading-relaxed ' + (
                                      step.status === 'running'
                                        ? 'font-medium text-zinc-100'
                                        : step.status === 'done'
                                        ? 'text-zinc-400'
                                        : step.status === 'error'
                                        ? 'text-red-300'
                                        : 'text-zinc-500'
                                    )}>
                                      {step.liveLabel || step.label}
                                    </span>
                                    {step.status === 'done' && (
                                      <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400">
                                        <Check className="h-3 w-3" />
                                        Done
                                      </span>
                                    )}
                                    {step.error && (
                                      <span className="mt-1 block text-[11px] leading-relaxed text-red-400">
                                        {step.error}
                                      </span>
                                    )}
                                    {step.status === 'running' && step.elapsedSec !== undefined && (
                                      <span className="mt-0.5 block text-[10px] text-zinc-600">
                                        {step.elapsedSec}s
                                      </span>
                                    )}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {composerPlanTodos.map((todo, index) => (
                              <div key={index} className="flex items-center gap-2 text-xs text-zinc-400">
                                <Loader2 className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                                <span>{todo}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <form
                  onSubmit={handleSendChat}
                  className="relative bg-[#1A1A1A] border border-white/[0.09] focus-within:border-white/25 shadow-[0_20px_55px_-28px_rgba(0,0,0,0.8)] rounded-[20px] p-3 sm:p-4 transition-colors duration-150 ease-out"
                >
                  {/* Clean text input / textarea */}
                  <textarea
                    ref={chatInputRef}
                    rows={2}
                    value={chatInput}
                    onChange={(e) => {
                      setChatInput(e.target.value);
                      if (e.target.value) onUserTyping?.();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendChat();
                      }
                    }}
                    placeholder="Ask Lurk to change anything…"
                    className="w-full bg-transparent text-white placeholder-zinc-500 text-base sm:text-lg resize-none focus:outline-none min-h-[64px] max-h-36 leading-relaxed block"
                  />

                  {isVoiceCallActive && (
                    <div className="mt-1 px-1 text-xs text-violet-300" role="status" aria-live="polite">
                      {voiceNotice || (isListening ? 'Listening…' : 'Voice call active')}
                    </div>
                  )}
                  {/* Compact composer bottom toolbar row */}
                    {queuedMessages.length > 0 && (
                      <div className="absolute left-3 right-3 -top-10 flex items-center justify-between rounded-xl border border-white/10 bg-[#242424] px-3 py-2 text-xs text-zinc-300 shadow-lg">
                        <span>{queuedMessages.length} message{queuedMessages.length === 1 ? '' : 's'} queued</span>
                        <button type="button" onClick={() => setQueuedMessages([])} className="text-zinc-400 hover:text-white">Clear queue</button>
                      </div>
                    )}
                  <div className="flex items-center justify-between gap-2 mt-2 select-none">
                    {/* Left Group: (+) Plus, Model Selector, Plan */}
                    <div className="flex items-center gap-1 min-w-0">

                      {/* Plus button with quick suggestions */}
                      <div className="relative" ref={plusMenuRef}>
                        <button
                          type="button"
                          onClick={() => setIsPlusMenuOpen((v) => !v)}
                          aria-label="Add options"
                          className="h-10 w-10 translate-y-0.5 rounded-xl bg-transparent hover:bg-white/[0.06] active:bg-white/[0.12] text-white inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 border border-transparent"
                        >
                          <Plus className="w-5 h-5" strokeWidth={2} />
                        </button>

                        <input
                          ref={uploadInputRef}
                          type="file"
                          className="hidden"
                          accept="image/*,video/*,.txt,.md,.json,.html,.css,.js,.jsx,.ts,.tsx,.csv,.xml,.yaml,.yml,.svg"
                          onChange={async (event) => {
                            const file = event.target.files?.[0];
                            if (!file) return;
                            const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-');
                            const isMedia = file.type.startsWith('image/') || file.type.startsWith('video/');
                            if (isMedia) {
                              if (file.size > 8 * 1024 * 1024) {
                                window.alert('Please choose an image or video smaller than 8 MB.');
                                event.target.value = '';
                                return;
                              }
                              const reader = new FileReader();
                              reader.onload = () => {
                                const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                                const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : '';
                                if (base64) onAddFile(`assets/${safeName}`, base64, file.type);
                                setIsPlusMenuOpen(false);
                                event.target.value = '';
                              };
                              reader.onerror = () => {
                                window.alert('Could not read that media file. Please try again.');
                                event.target.value = '';
                              };
                              reader.readAsDataURL(file);
                            } else {
                              const content = await file.text();
                              onAddFile(safeName, content);
                              setIsPlusMenuOpen(false);
                              event.target.value = '';
                            }
                          }}
                        />
                        {isPlusMenuOpen && (
                          <div className="absolute bottom-full left-0 mb-2 z-30 w-64 bg-[#2F2F2F] border border-[#484848] rounded-xl shadow-xl p-1.5 text-xs animate-in fade-in zoom-in-95 duration-100 space-y-0.5">
                            <button type="button" onClick={() => uploadInputRef.current?.click()} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[#F0F0F0] hover:text-white hover:bg-[#454545] cursor-pointer transition-colors">
                              <FolderTree className="w-3.5 h-3.5 text-[#C4C4C4]" /><span>Upload images &amp; videos</span>
                            </button>
                            <button type="button" onClick={() => { setChatInput('Show me the available skills for this project.'); setIsPlusMenuOpen(false); chatInputRef.current?.focus(); }} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[#F0F0F0] hover:text-white hover:bg-[#454545] cursor-pointer transition-colors">
                              <Sparkles className="w-3.5 h-3.5 text-[#C4C4C4]" /><span>Skills</span>
                            </button>
                            <button type="button" onClick={() => { setActiveSubTab('integrations'); setActivePanel('preview'); setIsPlusMenuOpen(false); }} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[#F0F0F0] hover:text-white hover:bg-[#454545] cursor-pointer transition-colors">
                              <Wrench className="w-3.5 h-3.5 text-[#C4C4C4]" /><span>Tools</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Keep the action button mounted; swap only its icon to avoid a flash on typing. */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button type="button" disabled={isAgentBusy || isListening} onClick={handlePushToTalk} aria-label="Speak a message to Lurk" title="Speak a message (text reply)" className={`h-10 w-10 rounded-full shrink-0 inline-flex items-center justify-center text-white hover:bg-white/[0.06] transition-none ${isListening ? 'bg-white/10 text-violet-300' : 'bg-transparent'}`}>
                        <Mic className="w-5 h-5" />
                      </button>
                      <button
                        type={isAgentBusy ? "button" : chatInput.trim() ? "submit" : "button"}
                        disabled={!isAgentBusy && !chatInput.trim() && !isVoiceCallActive}
                        onClick={isAgentBusy ? () => onStopAgent?.() : chatInput.trim() ? undefined : handleToggleMic}
                        aria-label={isAgentBusy ? "Stop Lurk response" : chatInput.trim() ? "Send" : isVoiceCallActive ? "End voice call with Lurk" : "Start voice call with Lurk"}
                        title={isAgentBusy ? "Stop response" : chatInput.trim() ? "Send message" : isVoiceCallActive ? "End voice call" : "Voice call (spoken replies)"}
                        className={`h-10 w-10 rounded-full shrink-0 inline-flex items-center justify-center border border-transparent text-white transition-colors ${isAgentBusy ? 'bg-zinc-700 hover:bg-red-600' : 'bg-violet-600 hover:bg-violet-500 active:bg-violet-700'} disabled:opacity-35 disabled:cursor-not-allowed`}
                      >
                        {isAgentBusy ? <span className="block h-3.5 w-3.5 rounded-[3px] bg-white" aria-hidden="true" /> : chatInput.trim() ? <ArrowUp className="w-5 h-5" strokeWidth={2.25} /> : isVoiceCallActive ? <PhoneOff className="w-5 h-5" /> : <AudioLines className="w-5 h-5" strokeWidth={2.1} />}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}

        {/* PREVIEW / WORKSPACE RIGHT COLUMN */}
        {(isDesktop || activePanel === 'preview') && (
          <div
            className={
              isDesktop
                ? 'flex-1 min-w-0 min-h-0 h-full flex flex-col overflow-hidden bg-[#1A1A1A]'
                : 'flex-1 flex flex-col overflow-hidden bg-[#1A1A1A]'
            }
          >
            {/* Desktop Toolbar Tab Header */}
            {isDesktop && (
              <div className="h-10 px-4 border-b border-zinc-800/80 bg-[#1A1A1A] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-3 h-full">
                  {isChatCollapsed && (
                    <button
                      type="button"
                      onClick={() => setIsChatCollapsed(false)}
                      title="Show Chat Panel"
                      className="px-2 py-0.5 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 text-xs inline-flex items-center gap-1 cursor-pointer mr-2"
                    >
                      <PanelLeftOpen className="w-3.5 h-3.5 text-violet-400" />
                      <span>Chat</span>
                    </button>
                  )}

                  <div className="h-full flex items-center gap-3 overflow-x-auto no-scrollbar">
                    {([
                      { id: 'browser', label: 'Browser', icon: Globe },
                      { id: 'code', label: 'Code', icon: Code2 },
                      { id: 'files', label: 'Files', icon: FolderTree },
                      { id: 'terminal', label: 'Terminal', icon: Terminal },
                      { id: 'integrations', label: 'Integrations', icon: Database },
                      { id: 'console', label: 'Logs', icon: Bug },
                    ] as const).map((item) => {
                      const isActive =
                        activeSubTab === item.id ||
                        (item.id === 'browser' && activeSubTab === 'preview');
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setActiveSubTab(item.id as WorkspaceSubTab)}
                          className={`h-full inline-flex items-center gap-1.5 px-1.5 border-b-2 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                            isActive
                              ? 'border-violet-500 text-white font-semibold'
                              : 'border-transparent text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{item.label}</span>
                          {item.id === 'console' && errorCount > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-red-950 text-red-300 border border-red-800/80">
                              {errorCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleRestartPreview}
                    title="Restart Preview"
                    className="w-7 h-7 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRefreshPreview}
                    title="Refresh Preview"
                    className="w-7 h-7 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsStandalonePreviewOpen(true)}
                    title="Open in new window"
                    className="w-7 h-7 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Provider wrapped for React; native for Static */}
            {isReact && sandpackSetup ? (
              <SandpackProvider
                key={`sandpack-provider-${project.id}-${previewKey}`}
                template="react-ts"
                files={sandpackSetup.files}
                customSetup={sandpackSetup.customSetup}
                options={sandpackSetup.options}
                theme="dark"
                className="flex-1 flex flex-col min-h-0 w-full h-full"
                style={{
                  height: '100%',
                  width: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  flex: 1,
                  minHeight: 0,
                }}
              >
                {renderTabPanes()}
              </SandpackProvider>
            ) : (
              renderTabPanes()
            )}
          </div>
        )}
      </div>

      {/* Full-Window Open Preview Modal */}
      {isStandalonePreviewOpen && (hasIndexHtml || isReact) && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col p-2 sm:p-4 pt-safe pb-safe">
          <div className="h-12 px-4 bg-[#141419] border border-zinc-800 rounded-t-xl flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-mono text-white truncate">
              <Globe className="w-4 h-4 text-violet-400 shrink-0" />
              <span className="truncate">{project.name} — Live Preview</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleRestartPreview}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C1C24] hover:bg-zinc-800 text-xs text-white border border-zinc-700 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart</span>
              </button>
              <button
                type="button"
                onClick={() => setIsStandalonePreviewOpen(false)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Close</span>
              </button>
            </div>
          </div>
          <div className="flex-1 bg-[#1A1A1A] border-x border-b border-zinc-800 rounded-b-xl overflow-hidden flex flex-col min-h-0">
            {isReact && sandpackSetup ? (
              <SandpackProvider
                key={`sandpack-modal-${project.id}-${previewKey}`}
                template="react-ts"
                files={sandpackSetup.files}
                customSetup={sandpackSetup.customSetup}
                options={sandpackSetup.options}
                theme="dark"
                className="flex-1 flex flex-col min-h-0 w-full h-full"
                style={{
                  height: '100%',
                  width: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  flex: 1,
                  minHeight: 0,
                }}
              >
                <PreviewPane
                  project={project}
                  previewKey={previewKey}
                  onLogEntry={handleLogEntry}
                  onFixErrorsInCode={handleFixErrorsInCode}
                  onPreviewError={(err) => {
                    setPreviewErrorState(err);
                    onPreviewError?.(err);
                  }}
                />
              </SandpackProvider>
            ) : (
              <iframe
                key={`full-${project.id}-${previewKey}`}
                title={`Full Preview - ${project.name}`}
                srcDoc={srcDoc}
                sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock"
                className="w-full h-full border-0"
              />
            )}
          </div>
        </div>
      )}
      {/* 4. PROJECT ARTIFACTS GALLERY MODAL */}
      {isArtifactsGalleryOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-[#0c0c12] border border-zinc-800 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Modal Header */}
            <div className="h-14 px-4 sm:px-6 border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Layers className="w-4 h-4 text-violet-400 shrink-0" />
                <h3 className="text-sm font-semibold text-white truncate">
                  Project Artifacts ({derivedArtifacts.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsArtifactsGalleryOpen(false)}
                className="w-8 h-8 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filter Tabs */}
            <div className="px-4 sm:px-6 py-2.5 border-b border-zinc-800/60 flex items-center gap-2 shrink-0">
              {(['all', 'image', 'audio', 'video'] as const).map((tab) => {
                const count =
                  tab === 'all'
                    ? derivedArtifacts.length
                    : derivedArtifacts.filter((a) => a.type === tab).length;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setArtifactFilter(tab)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      artifactFilter === tab
                        ? 'bg-violet-600 text-white shadow-sm'
                        : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    {tab.charAt(0).toUpperCase() + tab.slice(1)} ({count})
                  </button>
                );
              })}
            </div>

            {/* Artifacts Grid */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 min-h-0">
              {derivedArtifacts.filter((a) => artifactFilter === 'all' || a.type === artifactFilter).length === 0 ? (
                <div className="py-12 text-center text-zinc-500 text-sm">
                  <Layers className="w-8 h-8 mx-auto text-zinc-600 mb-2 opacity-50" />
                  <p>No {artifactFilter === 'all' ? '' : artifactFilter} artifacts found in this project.</p>
                  <p className="text-xs text-zinc-600 mt-1">
                    Ask Lurk to generate custom artwork, sound effects, or video clips anytime.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {derivedArtifacts
                    .filter((a) => artifactFilter === 'all' || a.type === artifactFilter)
                    .map((art) => {
                      const dataUrl = art.base64Data
                        ? `data:${art.mimeType};base64,${art.base64Data}`
                        : art.url || '';
                      return (
                        <div
                          key={art.id}
                          className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800/80 flex flex-col gap-2 hover:border-zinc-700/80 transition-colors"
                        >
                          <div className="flex items-center justify-between text-xs text-zinc-400">
                            <span className="font-mono truncate max-w-[170px] text-zinc-200">
                              {art.title}
                            </span>
                            <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                              {art.type}
                            </span>
                          </div>

                          {art.type === 'image' && dataUrl && (
                            <img
                              src={dataUrl}
                              alt={art.title}
                              onClick={() => setSelectedArtifact(art)}
                              className="w-full h-32 object-cover rounded-lg border border-zinc-800 bg-zinc-950 cursor-pointer hover:border-violet-500 transition-colors"
                            />
                          )}

                          {art.type === 'audio' && dataUrl && (
                            <div className="py-2">
                              <audio controls src={dataUrl} className="w-full h-8" />
                            </div>
                          )}

                          {art.type === 'video' && dataUrl && (
                            <video
                              controls
                              playsInline
                              src={dataUrl}
                              className="w-full max-h-36 rounded-lg bg-black"
                            />
                          )}

                          {art.prompt && (
                            <p className="text-[11px] text-zinc-400 line-clamp-2 italic">
                              "{art.prompt}"
                            </p>
                          )}

                          <div className="flex items-center justify-between pt-1 border-t border-zinc-800/60 text-xs">
                            <span className="text-[11px] font-mono text-zinc-500">
                              {art.assetPath || `assets/${art.title}`}
                            </span>
                            {dataUrl && (
                              <a
                                href={dataUrl}
                                download={art.title}
                                className="inline-flex items-center gap-1 text-violet-400 hover:text-violet-300 text-xs"
                              >
                                <Download className="w-3 h-3" />
                                <span>Save</span>
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5. SINGLE ARTIFACT FULLSCREEN VIEWER MODAL */}
      {selectedArtifact && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setSelectedArtifact(null)}
        >
          <div
            className="bg-[#0c0c12] border border-zinc-800 rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-12 px-4 border-b border-zinc-800 flex items-center justify-between text-xs text-zinc-300">
              <span className="font-mono text-white truncate">{selectedArtifact.title}</span>
              <div className="flex items-center gap-2">
                {selectedArtifact.base64Data && (
                  <a
                    href={`data:${selectedArtifact.mimeType};base64,${selectedArtifact.base64Data}`}
                    download={selectedArtifact.title}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium text-xs transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedArtifact(null)}
                  className="w-8 h-8 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-zinc-950">
              {selectedArtifact.type === 'image' && (
                <img
                  src={`data:${selectedArtifact.mimeType};base64,${selectedArtifact.base64Data}`}
                  alt={selectedArtifact.title}
                  className="max-h-[60vh] max-w-full object-contain rounded-lg shadow-lg border border-zinc-800"
                />
              )}
              {selectedArtifact.type === 'video' && (
                <video
                  controls
                  autoPlay
                  playsInline
                  src={`data:${selectedArtifact.mimeType};base64,${selectedArtifact.base64Data}`}
                  className="max-h-[60vh] max-w-full rounded-lg shadow-lg"
                />
              )}
              {selectedArtifact.type === 'audio' && (
                <div className="w-full max-w-md p-6 bg-zinc-900 rounded-xl border border-zinc-800 text-center space-y-4">
                  <Music className="w-10 h-10 text-violet-400 mx-auto" />
                  <audio
                    controls
                    autoPlay
                    src={`data:${selectedArtifact.mimeType};base64,${selectedArtifact.base64Data}`}
                    className="w-full"
                  />
                </div>
              )}
            </div>

            {selectedArtifact.prompt && (
              <div className="p-3 border-t border-zinc-800 text-xs text-zinc-400 bg-zinc-900/40">
                <span className="text-zinc-500 font-mono">Prompt:</span> {selectedArtifact.prompt}
              </div>
            )}
          </div>
        </div>
      )}
      {showTaskIntro && (
        <div className="fixed inset-0 z-[90] flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#0f0f11]" role="status" aria-live="polite" aria-label="Starting your task">
          <div className="flex flex-col items-center gap-7">
            <div className="relative h-16 w-16" aria-hidden="true">
              <img src="/lurk-icon.svg?v=3" alt="" className="h-full w-full object-contain drop-shadow-[0_0_22px_rgba(168,85,247,0.35)]" style={{ animation: 'lurk-loader-spin 2.8s cubic-bezier(0.45, 0, 0.55, 1) infinite' }} />
            </div>
            <span className="lurk-loader-text text-[14px] font-medium uppercase tracking-[0.08em] text-zinc-400" style={{ animation: 'lurk-loader-fade 1.8s ease-in-out infinite' }}>
              Starting your task
            </span>
          </div>
        </div>
      )}
    </div>
  );
};