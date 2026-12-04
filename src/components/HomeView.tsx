import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Check, Plus, Sparkles, X, FolderOpen, UserRound, Plug, FileUp, Wrench } from 'lucide-react';
import { Project } from '../types/lurk';
import { EffortControl, EffortStep } from './EffortControl';
import { DEFAULT_MODEL_ID, findModel, getAllProviders } from '../data/modelCatalog';
import { useAuth } from '../contexts/AuthContext';
import { AccountMenu } from './AccountMenu';

interface HomeViewProps {
  onStartBuild: (prompt: string, options?: { effort: number; flash: boolean }) => void;
  onOpenConnectors: () => void;
  onChatMessage: (message: string) => void;
  recentProjects: Project[];
  onOpenProject: (project: Project) => void;
  isAgentBusy?: boolean;
  currentActivityText?: string;
  selectedModelId?: string;
  onSelectModelId?: (modelId: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onStartBuild,
  onOpenConnectors,
  onChatMessage,
  recentProjects,
  onOpenProject,
  isAgentBusy = false,
  currentActivityText,
  selectedModelId,
  onSelectModelId,
}) => {
  const { user, openAuthModal } = useAuth();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [openPopover, setOpenPopover] = useState<'add' | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [effortLevel, setEffortLevel] = useState<EffortStep>('high');
  const [flash, setFlash] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [planText, setPlanText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isVoiceCallActive, setIsVoiceCallActive] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState('');
  const recognitionRef = useRef<any>(null);
  const voiceTranscriptRef = useRef('');
  const voiceSubmitTimerRef = useRef<number | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleHomeFileUpload = async (file?: File) => {
    if (!file) return;
    const isText = file.type.startsWith('text/') || /\.(txt|md|json|js|jsx|ts|tsx|css|html|xml|yaml|yml|py|java|c|cpp|sh)$/i.test(file.name);
    if (!isText) {
      setPrompt((prev) => `${prev}${prev ? '\\n\\n' : ''}[Selected file: ${file.name}. Please ask me to inspect this file.]`);
      setOpenPopover(null);
      return;
    }
    try {
      const contents = await file.text();
      setPrompt((prev) => `${prev}${prev ? '\\n\\n' : ''}[File: ${file.name}]\\n${contents}`);
      setOpenPopover(null);
      requestAnimationFrame(() => textareaRef.current?.focus());
    } catch {
      setPrompt((prev) => `${prev}${prev ? '\\n\\n' : ''}[Could not read file: ${file.name}]`);
    }
  };

  const [catalogVersion, setCatalogVersion] = useState(0);
  const availableModels = useMemo(
    () =>
      getAllProviders().flatMap((provider) =>
        provider.models.map((model) => ({ id: model.id, label: model.label }))
      ),
    [catalogVersion]
  );

  useEffect(() => {
    const handleModelCatalogUpdate = () => setCatalogVersion((version) => version + 1);
    window.addEventListener('lurk-models-updated', handleModelCatalogUpdate);
    // Read the already-cached discovery result too: the app-level request may finish
    // before HomeView mounts, in which case the one-time event would otherwise be missed.
    handleModelCatalogUpdate();
    return () => window.removeEventListener('lurk-models-updated', handleModelCatalogUpdate);
  }, []);

  const currentModelLabel =
    (selectedModelId && findModel(selectedModelId)?.label) || 'Auto';

  // Auto-resize textarea dynamically (comfortable 3-4 lines initial height)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 64), 220)}px`;
  }, [prompt]);

  const handleToggleVoiceCall = () => {
    if (isVoiceCallActive) {
      setIsVoiceCallActive(false);
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      if (voiceSubmitTimerRef.current) window.clearTimeout(voiceSubmitTimerRef.current);
      voiceTranscriptRef.current = '';
      sessionStorage.removeItem('lurk_voice_call_active');
      setIsListening(false);
      setVoiceNotice('');
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNotice('Voice input is not supported in this browser. Try a supported version of Safari or Chrome.');
      return;
    }
    try {
      const globalWindow = window as any;
      const AudioContextCtor = globalWindow.AudioContext || globalWindow.webkitAudioContext;
      if (AudioContextCtor) {
        const context = globalWindow.__lurkVoiceAudioContext || new AudioContextCtor();
        globalWindow.__lurkVoiceAudioContext = context;
        if (context.state === 'suspended') void context.resume().catch(() => {});
      }
      voiceTranscriptRef.current = '';
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      recognition.onstart = () => {
        setIsListening(true);
        setIsVoiceCallActive(true);
        setVoiceNotice('Listening…');
      };
      recognition.onresult = (event: any) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) finalTranscript += event.results[i][0]?.transcript || '';
        }
        if (!finalTranscript.trim()) return;
        voiceTranscriptRef.current += (voiceTranscriptRef.current.trim() ? ' ' : '') + finalTranscript.trim();
        setPrompt(voiceTranscriptRef.current);
        if (voiceSubmitTimerRef.current) window.clearTimeout(voiceSubmitTimerRef.current);
        voiceSubmitTimerRef.current = window.setTimeout(() => {
          const spoken = voiceTranscriptRef.current.trim();
          voiceTranscriptRef.current = '';
          recognition.stop();
          recognitionRef.current = null;
          setIsListening(false);
          if (!spoken) return;
          sessionStorage.setItem('lurk_voice_call_active', '1');
          setVoiceNotice('Connecting you with Lurk…');
          setPrompt('');
          submitBuild(spoken);
        }, 1250);
      };
      recognition.onerror = (event: any) => {
        setIsListening(false);
        recognitionRef.current = null;
        if (event?.error !== 'no-speech' && event?.error !== 'aborted') {
          setVoiceNotice('Microphone unavailable. Check browser permission.');
          setIsVoiceCallActive(false);
        }
      };
      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };
      recognition.start();
      recognitionRef.current = recognition;
    } catch {
      setVoiceNotice('Could not start the microphone. Check permission and try again.');
    }
  };

  const handlePushToTalk = () => {
    if (isAgentBusy || isListening) return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNotice('Voice input is not supported in this browser. Try Safari or Chrome.');
      return;
    }
    try {
      const recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      recognition.onstart = () => { setIsListening(true); setVoiceNotice('Listening for your message…'); };
      recognition.onresult = (event: any) => {
        const spoken = Array.from(event.results || []).map((r: any) => r[0]?.transcript || '').join(' ').trim();
        if (!spoken) return;
        setPrompt('');
        setVoiceNotice('');
        submitBuild(spoken);
      };
      recognition.onerror = () => setVoiceNotice('Microphone unavailable. Check browser permission.');
      recognition.onend = () => setIsListening(false);
      recognition.start();
    } catch {
      setVoiceNotice('Could not start the microphone. Check permission and try again.');
    }
  };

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
    const isBuildRequest = /^(build|create|make|develop|design|generate|implement|code|fix|add|update|change|remove|delete|redesign|refactor)\b/i.test(trimmed) ||
      /\b(build|create|make|develop|implement)\s+(me|a|an|the|this|that|my)\b/i.test(trimmed);
    if (isBuildRequest) {
      onStartBuild(trimmed, { effort: numericEffort, flash });
    } else {
      onChatMessage(trimmed);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAgentBusy) return;
    const trimmed = prompt.trim();
    if (!trimmed) return;
    submitBuild(trimmed);
  };

  const handlePlan = () => {
    if (isAgentBusy) return;
    const idea = prompt.trim();
    if (!idea) return;
    setPlanText(buildPlanDraft(idea));
    setPlanOpen(true);
  };

  return (
    <div
      className="flex-1 min-h-0 overflow-hidden overscroll-none flex flex-col items-center justify-center bg-[#1A1A1A]"
    >
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-[60] pointer-events-none bg-[#1A1A1A]" style={{ height: "env(safe-area-inset-top, 0px)" }} />
      <div aria-hidden="true" className="fixed inset-x-0 bottom-0 z-[60] pointer-events-none bg-[#1A1A1A]" style={{ height: "env(safe-area-inset-bottom, 0px)" }} />
      {!sidebarOpen && (
        <button
          type="button"
          aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen((open) => !open)}
          className="group absolute left-4 z-[61] h-10 w-10 rounded-xl bg-transparent inline-flex items-center justify-center transition-none"
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 1rem)" }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="shrink-0 overflow-visible text-zinc-900 dark:text-zinc-200"
          >
            <rect x="2" y="2" width="20" height="20" rx="5" stroke="currentColor" strokeWidth="1.5" />
            <line x1="8.5" y1="2" x2="8.5" y2="22" stroke="currentColor" strokeWidth="1.5" />
            {sidebarOpen ? (
              <path
                d="M14.5 9.5 L12 12 L14.5 14.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="origin-center transition-transform duration-300 ease-out group-hover:-translate-x-1"
              />
            ) : (
              <path
                d="M11.5 9 L14.5 12 L11.5 15"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="origin-center transition-transform duration-300 ease-out group-hover:translate-x-1"
              />
            )}
          </svg>
        </button>
      )}

      <button
        type="button"
        aria-label="Close sidebar overlay"
        onClick={() => setSidebarOpen(false)}
        tabIndex={sidebarOpen ? 0 : -1}
        aria-hidden={!sidebarOpen}
        className="fixed inset-x-0 bottom-0 top-[env(safe-area-inset-top,0px)] z-40 bg-black/50"
        style={{
          opacity: sidebarOpen ? 1 : 0,
          pointerEvents: sidebarOpen ? 'auto' : 'none',
          transition: 'opacity 520ms cubic-bezier(0.22, 1, 0.36, 1)',
          WebkitTapHighlightColor: 'transparent',
        }}
      />
      <aside
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen}
        className="fixed top-[env(safe-area-inset-top,0px)] bottom-0 left-0 z-50 w-[min(290px,85vw)] border-r border-white/10 bg-[#1A1A1A] shadow-2xl flex flex-col p-4"
        style={{
          transform: sidebarOpen ? 'translate3d(0, 0, 0)' : 'translate3d(-100%, 0, 0)',
          opacity: sidebarOpen ? 1 : 0,
          pointerEvents: sidebarOpen ? 'auto' : 'none',
          transition: 'transform 560ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms ease',
          willChange: 'transform, opacity',
          WebkitBackfaceVisibility: 'hidden',
          backfaceVisibility: 'hidden',
          paddingTop: '1rem',
        }}
      >
            <div className="relative flex w-full min-w-0 items-center mb-7" style={{ minHeight: '44px' }}>
              <span className="block min-w-0 pr-14 text-lg font-semibold tracking-tight text-white">Lurk</span>
              <button
                type="button"
                aria-label="Close sidebar"
                onClick={() => setSidebarOpen(false)}
                className="absolute right-0 top-1/2 h-9 w-9 -translate-y-1/2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 inline-flex items-center justify-center transition-colors"
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="shrink-0">
                  <rect x="2" y="2" width="20" height="20" rx="5" stroke="currentColor" strokeWidth="1.5" />
                  <line x1="8.5" y1="2" x2="8.5" y2="22" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M14.5 9.5 L12 12 L14.5 14.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
            <button type="button" onClick={() => { setSidebarOpen(false); setPrompt(''); textareaRef.current?.focus(); }} className="w-full min-h-10 rounded-lg px-2.5 text-left text-sm text-zinc-300 hover:bg-white/[0.07] hover:text-white flex items-center gap-2.5">
              <Plus className="w-4 h-4 shrink-0 text-zinc-500" /> New project
            </button>
            <button type="button" onClick={() => { setSidebarOpen(false); onOpenConnectors(); }} className="w-full min-h-10 rounded-lg px-2.5 text-left text-sm text-zinc-300 hover:bg-white/[0.07] hover:text-white flex items-center gap-2.5">
              <Plug className="w-4 h-4 shrink-0 text-zinc-500" /> Tools
            </button>
            <div className="mt-7 mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Recent projects</div>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1">
              {recentProjects.length === 0 ? (
                <p className="px-2 py-3 text-sm text-zinc-500">Your projects will appear here.</p>
              ) : recentProjects.slice(0, 12).map((project) => (
                <button key={project.id} type="button" onClick={() => { setSidebarOpen(false); onOpenProject(project); }} className="w-full min-h-10 rounded-lg px-2.5 text-left text-sm text-zinc-300 hover:bg-white/[0.07] hover:text-white flex items-center gap-2.5">
                  <FolderOpen className="w-4 h-4 shrink-0 text-zinc-500" />
                  <span className="truncate">{project.name}</span>
                </button>
              ))}
            </div>
      </aside>

      {/* Top Hero Section with Green-White Gradient */}
      <div
        className="relative w-full flex flex-col justify-center flex-1 min-h-0 py-6 sm:py-10 pt-safe"
      >
        <div
          className="absolute inset-x-0 top-0 bottom-0 pointer-events-none"
          style={{
            background: 'var(--lurk-home-hero, #1A1A1A)',
          }}
        />

        <button
          type="button"
          onClick={() => user ? setAccountMenuOpen(true) : openAuthModal()}
          aria-label={user ? 'Open account menu' : 'Sign in'}
          title={user ? 'Account' : 'Sign in'}
          className={user
            ? "absolute right-4 sm:right-6 z-20 h-10 w-10 overflow-hidden rounded-full border border-white/15 bg-[#242424] shadow-lg inline-flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
            : "absolute right-4 sm:right-6 z-20 min-h-10 rounded-xl border border-white bg-white px-4 text-sm font-medium text-black shadow-lg inline-flex items-center justify-center transition-[transform,background-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-zinc-100 active:scale-[0.985] active:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"}
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 1rem)" }}
        >
          {user ? (
            user.photoURL ? (
              <img
                src={user.photoURL}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <UserRound className="h-5 w-5 text-zinc-300" strokeWidth={1.8} aria-hidden="true" />
            )
          ) : (
            'Sign in'
          )}
        </button>

        <div className="relative z-10 w-full max-w-2xl mx-auto px-4 sm:px-6">
          {/* Animated Lurk brand lockup */}
          <div className="flex justify-center mb-5 sm:mb-6">
            <div className="lurk-home-brand flex items-center justify-center gap-1">
              <img
                src="/lurk-icon.svg?v=3"
                alt=""
                aria-hidden="true"
                width="80"
                height="80"
                className="lurk-home-brand-icon w-16 h-16 sm:w-20 sm:h-20 object-contain drop-shadow-[0_0_24px_rgba(168,85,247,0.28)]"
              />
              <span className="lurk-home-brand-name text-3xl sm:text-4xl font-bold tracking-tight text-white">
                Lurk
              </span>
            </div>
          </div>

          {/* Headline & Subtitle */}
          <div className="relative -top-1 text-center mb-4 sm:mb-6 px-2">
            <h1
              className="text-2xl sm:text-4xl font-bold text-white tracking-tight mb-2.5"
              style={{ textWrap: 'balance' }}
            >
              What will you create today?
            </h1>
          </div>

          {/* Main Prompt Input Card */}
          <form
            onSubmit={handleSubmit}
            className="lurk-home-prompt relative bg-[#1A1A1A] border border-white/[0.09] focus-within:border-white/25 shadow-[0_20px_55px_-28px_rgba(0,0,0,0.8)] rounded-[20px] p-3 sm:p-4 transition-colors duration-150 ease-out"
          >
            <textarea
              ref={textareaRef}
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  handleSubmit(e);
                }
              }}
              placeholder="Describe what you want…"
              className="lurk-home-prompt-input w-full bg-transparent text-white placeholder-zinc-500 text-base sm:text-lg resize-none focus:outline-none min-h-[64px] leading-relaxed block"
            />

            {isAgentBusy && currentActivityText && (
              <div className="text-xs text-zinc-400 mt-2">
                {currentActivityText}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 mt-2 select-none">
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
                  className="h-10 w-10 translate-y-0.5 rounded-xl bg-transparent hover:bg-white/[0.06] active:bg-white/[0.12] text-white inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 border border-transparent"
                >
                  <Plus className="w-5 h-5" strokeWidth={2} />
                </button>




                {openPopover === 'add' && (
                  <div className="absolute bottom-full left-0 mb-2 z-30 w-64 bg-[#181822] border border-zinc-800 rounded-xl shadow-xl p-1.5 text-xs animate-in fade-in zoom-in-95 duration-100 space-y-0.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      accept="image/*,video/*"
                      onChange={(event) => {
                        void handleHomeFileUpload(event.target.files?.[0]);
                        event.currentTarget.value = '';
                      }}
                    />
                    <button type="button" onClick={() => fileInputRef.current?.click()} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800/80 cursor-pointer">
                      <FileUp className="w-3.5 h-3.5 text-zinc-400" /> Upload file
                    </button>
                    <button type="button" onClick={() => { setOpenPopover(null); onChatMessage('Show me the available skills and help me choose one for this project.'); }} className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-zinc-200 hover:bg-white/[0.08] active:bg-white/[0.12]">
                      <Sparkles className="w-3.5 h-3.5 text-violet-400" /> Skills
                    </button>
                    <button type="button" onClick={() => { setOpenPopover(null); onOpenConnectors(); }} className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-zinc-200 hover:bg-white/[0.08] active:bg-white/[0.12]">
                      <Wrench className="w-3.5 h-3.5 text-zinc-400" /> Tools
                    </button>
                  </div>
                )}
              </div>

              {isVoiceCallActive && (
                <div className="mt-1 px-1 text-xs text-violet-300" role="status" aria-live="polite">{voiceNotice || 'Voice call active'}</div>
              )}
              <EffortControl
                modelLabel={currentModelLabel}
                effort={effortLevel}
                onChangeEffort={setEffortLevel}
                availableModels={availableModels}
                selectedModelId={selectedModelId || availableModels[0]?.id || DEFAULT_MODEL_ID}
                onSelectModelId={onSelectModelId}
                isAgentBusy={isAgentBusy}
                onSend={() => handleSubmit({ preventDefault: () => {} } as any)}
                canSend={Boolean(prompt.trim())}
                onToggleMic={handlePushToTalk}
                onToggleVoiceCall={handleToggleVoiceCall}
                isListening={isListening}
                isVoiceCallActive={isVoiceCallActive}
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

      {accountMenuOpen && user && <AccountMenu onClose={() => setAccountMenuOpen(false)} />}
    </div>
  );
};
