import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import {
  ArrowUp,
  Check,
  ClipboardCheck,
  FolderOpen,
  Loader2,
  Plus,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { Project } from '../types/lurk';
import { EffortControl, EffortStep } from './EffortControl';
import { findModel } from '../data/modelCatalog';

interface HomeViewProps {
  onStartBuild: (prompt: string, options?: { effort: number; flash: boolean }) => void;
  recentProjects: Project[];
  onOpenProject: (project: Project) => void;
  isAgentBusy?: boolean;
  currentActivityText?: string;
  selectedModelId?: string;
  onSelectModelId?: (modelId: string) => void;
}

const EXAMPLE_PROMPTS = [
  {
    label: 'AI SaaS Platform',
    prompt: 'Build a next-generation AI SaaS platform with auth, telemetry, and Stripe billing.',
  },
  {
    label: 'Linear Project Tracker',
    prompt: 'Create a full-stack Linear/Kanban project management app with drag-and-drop and team tasks.',
  },
  {
    label: 'E-Commerce Storefront',
    prompt: 'Build a modern full-stack e-commerce store with cart, product filters, and checkout.',
  },
  {
    label: 'Discord Chat UI',
    prompt: 'Create a modern Discord-style chat application with channels, voice badges, and member presence.',
  },
  {
    label: 'Prompt Studio',
    prompt: 'Build an AI prompt engineering studio with model comparison and live outputs.',
  },
  {
    label: 'Voxel Survival Game',
    prompt: 'Build me a playable Minecraft-style voxel survival world.',
  },
  {
    label: '3D Racing Game',
    prompt: 'Make a 3D racing game with procedural tracks and physics.',
  },
  {
    label: 'Precision Calculator',
    prompt: 'Make an interactive precision scientific calculator with history tape.',
  },
];

export const HomeView: React.FC<HomeViewProps> = ({
  onStartBuild,
  recentProjects,
  onOpenProject,
  isAgentBusy = false,
  currentActivityText,
  selectedModelId,
  onSelectModelId,
}) => {
  const [prompt, setPrompt] = useState('');
  const [heroMinHeight, setHeroMinHeight] = useState<number | undefined>(undefined);
  const [openPopover, setOpenPopover] = useState<'add' | null>(null);
  const [effortLevel, setEffortLevel] = useState<EffortStep>('high');
  const [flash, setFlash] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [planText, setPlanText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const currentModelLabel =
    (selectedModelId && findModel(selectedModelId)?.label) || '5.6 Terra';

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, []);

  // Auto-resize textarea dynamically (comfortable 3-4 lines initial height)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 100), 280)}px`;
  }, [prompt]);

  const handleToggleMic = () => {
    const SpeechRec =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (!SpeechRec) return;

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        if (transcript) {
          setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
      recognition.start();
      recognitionRef.current = recognition;
    } catch {
      setIsListening(false);
    }
  };

  useLayoutEffect(() => {
    const updateHeroMinHeight = () => {
      if (scrollContainerRef.current) {
        setHeroMinHeight(Math.max(420, scrollContainerRef.current.clientHeight - 72));
      }
    };
    updateHeroMinHeight();
    window.addEventListener('resize', updateHeroMinHeight);
    window.addEventListener('orientationchange', updateHeroMinHeight);
    return () => {
      window.removeEventListener('resize', updateHeroMinHeight);
      window.removeEventListener('orientationchange', updateHeroMinHeight);
    };
  }, []);

  const buildPlanDraft = (idea: string) => `Goal\n${idea.trim()}\n\nApproach\n- Clarify the core user flow and project structure\n- Implement the primary experience with a responsive interface\n- Add the required data, interactions, and states\n- Verify the result and fix any obvious issues\n\nQuality bar\n- Production-minded code\n- Accessible touch-first UI\n- Clean, maintainable components`;

  const submitBuild = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || isAgentBusy) return;
    const numericEffort =
      effortLevel === 'low'
        ? 20
        : effortLevel === 'medium'
        ? 40
        : effortLevel === 'high'
        ? 60
        : 80;
    onStartBuild(trimmed, { effort: numericEffort, flash });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAgentBusy) return;
    const trimmed = prompt.trim() || 'Build me a playable Minecraft-style survival game.';
    if (!prompt.trim()) setPrompt(trimmed);
    submitBuild(trimmed);
  };

  const handlePlan = () => {
    if (isAgentBusy) return;
    const idea = prompt.trim() || 'Build me a playable Minecraft-style survival game.';
    if (!prompt.trim()) setPrompt(idea);
    setPlanText(buildPlanDraft(idea));
    setPlanOpen(true);
  };

  const handleSelectExample = (examplePrompt: string) => {
    setPrompt(examplePrompt);
    textareaRef.current?.focus();
  };

  return (
    <div
      ref={scrollContainerRef}
      className="flex-1 overflow-y-auto touch-scroll flex flex-col items-center pb-28 md:pb-safe bg-[#09090B]"
    >
      {/* Top Hero Section with Green-White Gradient */}
      <div
        className="relative w-full flex flex-col justify-center min-h-[68dvh] py-10 sm:py-14 pt-safe"
        style={{ minHeight: heroMinHeight }}
      >
        <div
          className="absolute inset-x-0 top-0 bottom-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, #F4FFF7 0%, #CFF8DB 25%, #7BEFA0 55%, #2FE066 80%, #09090B 100%)',
          }}
        />

        <div className="relative z-10 w-full max-w-2xl mx-auto px-4 sm:px-6">
          {/* Headline & Subtitle */}
          <div className="text-center mb-7 sm:mb-9 px-2">
            <h1
              className="text-2xl sm:text-4xl font-bold text-[#04210F] tracking-tight mb-2.5"
              style={{ textWrap: 'balance' }}
            >
              What will you create today?
            </h1>
            <p className="text-sm sm:text-base text-[#14532D] font-medium">
              Start with an idea. Lurk helps you bring it to life.
            </p>
          </div>

          {/* Main Prompt Input Card */}
          <form
            onSubmit={handleSubmit}
            className="relative bg-[#151719]/95 backdrop-blur-xl border border-white/10 focus-within:border-emerald-400/60 shadow-[0_24px_70px_-24px_rgba(16,185,90,0.35)] rounded-[26px] p-5 sm:p-6 transition-colors duration-150 ease-out"
          >
            <textarea
              ref={textareaRef}
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  handleSubmit(e);
                }
              }}
              placeholder="Describe what you want to build…"
              className="w-full bg-transparent text-white placeholder-zinc-500 text-base sm:text-lg resize-none focus:outline-none min-h-[112px] leading-relaxed block"
            />

            {isAgentBusy && currentActivityText && (
              <div className="text-xs text-zinc-400 mt-2">
                {currentActivityText}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 mt-4 pt-3.5 border-t border-white/[0.07] select-none">
              <div
                className="relative flex items-center gap-1.5 min-w-0"
              >
                <button
                  type="button"
                  aria-label="Add"
                  aria-expanded={openPopover === 'add'}
                  onClick={() =>
                    setOpenPopover((prev) => (prev === 'add' ? null : 'add'))
                  }
                  className="h-10 w-10 sm:h-9 sm:w-9 rounded-xl bg-white/[0.055] hover:bg-white/[0.10] active:bg-white/[0.12] text-zinc-200 hover:text-white inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 border border-white/[0.08]"
                >
                  <Plus className="w-5 h-5" strokeWidth={2} />
                </button>


                {openPopover === 'add' && (
                  <div className="absolute bottom-full left-0 mb-2 z-30 w-[min(260px,calc(100vw-2rem))] bg-[#181822] border border-zinc-800 rounded-xl shadow-xl p-1.5">
                    <div
                      aria-disabled="true"
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg opacity-60 cursor-not-allowed flex items-center justify-between gap-2"
                    >
                      <span className="text-xs text-zinc-200 font-medium">
                        Add files &amp; images
                      </span>
                      <span className="text-[11px] text-zinc-500 whitespace-nowrap">
                        Coming soon
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <EffortControl
                modelLabel={currentModelLabel}
                effort={effortLevel}
                onChangeEffort={setEffortLevel}
                selectedModelId={selectedModelId || 'terra-5.6'}
                onSelectModelId={onSelectModelId}
                isAgentBusy={isAgentBusy}
                onSend={() => handleSubmit({ preventDefault: () => {} } as any)}
                canSend={Boolean(prompt.trim())}
                onToggleMic={handleToggleMic}
                isListening={isListening}
                flash={flash}
                onToggleFlash={() => setFlash((v) => !v)}
              />
            </div>
          </form>

          {planOpen && (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-3 sm:p-6">
              <div role="dialog" aria-modal="true" aria-labelledby="plan-title" className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-[#121216] p-4 sm:p-6 shadow-2xl">
                <div className="flex items-start justify-between gap-3 mb-4"><div><h2 id="plan-title" className="text-lg font-semibold text-white flex items-center gap-2"><Sparkles className="w-4 h-4 text-violet-400" /> Build plan</h2><p className="text-sm text-zinc-400 mt-1">Review or edit this plan before Lurk builds.</p></div><button type="button" aria-label="Close plan" onClick={() => setPlanOpen(false)} className="h-10 w-10 rounded-full inline-flex items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-white"><X className="w-5 h-5" /></button></div>
                <textarea value={planText} onChange={(e) => setPlanText(e.target.value)} className="w-full min-h-64 rounded-xl border border-zinc-800 bg-[#09090B] p-3 text-sm leading-relaxed text-zinc-100 resize-y focus:outline-none focus:border-violet-500" aria-label="Editable build plan" />
                <div className="flex justify-end gap-2 mt-4"><button type="button" onClick={() => setPlanOpen(false)} className="min-h-11 px-4 rounded-xl text-sm text-zinc-300 hover:bg-zinc-800">Edit later</button><button type="button" onClick={() => { setPlanOpen(false); submitBuild(`${prompt.trim()}\n\nApproved implementation plan:\n${planText.trim()}`); }} className="min-h-11 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white inline-flex items-center gap-2"><Check className="w-4 h-4" /> Build this</button></div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Below Hero: Example Prompts & Recent Projects in Dark Section */}
      <div className="w-full max-w-2xl mx-auto px-4 sm:px-6 pb-8 sm:pb-12 bg-[#09090B]">
        {/* Example Prompts */}
        <div className="mt-2">
          <div className="text-xs sm:text-sm text-zinc-400 mb-3 text-center">
            Need inspiration?
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {EXAMPLE_PROMPTS.slice(0, 3).map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => handleSelectExample(item.prompt)}
                className="min-h-[42px] px-4 py-2 rounded-full bg-white/[0.045] hover:bg-white/[0.09] active:bg-white/[0.12] border border-white/[0.08] text-sm font-medium text-zinc-300 hover:text-white transition-colors duration-150 cursor-pointer whitespace-nowrap"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Recent Projects Quick List */}
        {recentProjects.length > 0 && (
          <div className="mt-9 sm:mt-11 pt-6 border-t border-white/[0.07]">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm sm:text-base font-semibold text-zinc-200">
                Your recent projects
              </h2>
              <span className="text-xs sm:text-sm text-zinc-400 font-mono tabular-nums">
                {recentProjects.length} saved
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {recentProjects.slice(0, 4).map((proj) => (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => onOpenProject(proj)}
                  className="min-h-[60px] text-left p-4 rounded-2xl bg-white/[0.035] hover:bg-white/[0.07] active:bg-white/[0.08] border border-white/[0.07] hover:border-emerald-500/30 transition-colors duration-150 flex items-center justify-between gap-3 group cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm sm:text-base font-semibold text-white truncate group-hover:text-emerald-300 transition-colors">
                      {proj.name}
                    </div>
                    <div className="text-xs text-zinc-400 mt-1 flex items-center gap-1.5">
                      <span>{proj.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {proj.files.length} files
                      </span>
                    </div>
                  </div>
                  <FolderOpen className="w-5 h-5 text-white shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
