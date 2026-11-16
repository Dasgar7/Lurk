import React, { useState, useRef, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Mic,
  ArrowUp,
  Loader2,
  Check,
  Zap,
} from 'lucide-react';

export type EffortStep = 'low' | 'medium' | 'high' | 'max';

export interface EffortControlProps {
  modelLabel?: string;
  effort?: EffortStep;
  onChangeEffort?: (effort: EffortStep) => void;
  availableModels?: Array<{ id: string; label: string }>;
  selectedModelId?: string;
  onSelectModelId?: (modelId: string) => void;
  isAgentBusy?: boolean;
  onSend?: () => void;
  canSend?: boolean;
  onToggleMic?: () => void;
  isListening?: boolean;
  flash?: boolean;
  onToggleFlash?: () => void;
  className?: string;
}

const EFFORT_STEPS: Array<{ id: EffortStep; label: string; desc: string }> = [
  { id: 'low', label: 'Low', desc: 'Fastest generation, minimal reasoning' },
  { id: 'medium', label: 'Medium', desc: 'Balanced speed and code quality' },
  { id: 'high', label: 'High', desc: 'Thorough planning and deep reasoning' },
  { id: 'max', label: 'Max', desc: 'Maximum effort, comprehensive verification' },
];

// Dot positions in percent across the track
const STEP_POSITIONS = [14, 38, 62, 86];

export const EffortControl: React.FC<EffortControlProps> = ({
  modelLabel = '5.6 Terra',
  effort = 'high',
  onChangeEffort,
  availableModels = [
    { id: 'terra-5.6', label: '5.6 Terra' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    { id: 'kimi-k3', label: 'Kimi K3' },
    { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  ],
  selectedModelId = 'terra-5.6',
  onSelectModelId,
  isAgentBusy = false,
  onSend,
  canSend = true,
  onToggleMic,
  isListening = false,
  flash = false,
  onToggleFlash,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isAdvancedExpanded, setIsAdvancedExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const stepIndex = Math.max(
    0,
    EFFORT_STEPS.findIndex((s) => s.id === effort)
  );
  const currentStep = stepIndex === -1 ? 2 : stepIndex; // default High (2)

  // Close popover on outside click
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        setIsAdvancedExpanded(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setIsAdvancedExpanded(false);
      }
    };
    if (isOpen) {
      document.addEventListener('pointerdown', handlePointerDown);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const setStepFromIndex = (idx: number) => {
    const clamped = Math.max(0, Math.min(EFFORT_STEPS.length - 1, idx));
    onChangeEffort?.(EFFORT_STEPS[clamped].id);
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const ratio = x / rect.width;

    // Find closest step
    let closestIdx = 0;
    let minDiff = Infinity;
    STEP_POSITIONS.forEach((pos, idx) => {
      const diff = Math.abs(ratio - pos / 100);
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = idx;
      }
    });

    setStepFromIndex(closestIdx);
    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const ratio = x / rect.width;

    let closestIdx = 0;
    let minDiff = Infinity;
    STEP_POSITIONS.forEach((pos, idx) => {
      const diff = Math.abs(ratio - pos / 100);
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = idx;
      }
    });
    setStepFromIndex(closestIdx);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDragging(false);
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  const thumbLeft = STEP_POSITIONS[currentStep];
  const activeEffortObj = EFFORT_STEPS[currentStep];

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center gap-1 ${className}`}
    >
      {/* Anchor for model and effort controls */}
      <div className="relative inline-flex items-center">
        {isOpen && (
          <>
            {/* Mobile backdrop */}
            <button
              type="button"
              aria-label="Close model menu"
              onClick={() => { setIsOpen(false); setIsAdvancedExpanded(false); }}
              className="model-sheet-backdrop sm:hidden fixed inset-0 z-40 bg-black/55"
            />
            {/* Bottom sheet on mobile, anchored popover on desktop */}
            <div
              role="dialog"
              aria-label="Model selector and effort settings"
              aria-modal="true"
              className="model-sheet-panel touch-scroll fixed inset-x-0 bottom-0 z-50 w-full max-h-[82dvh] overflow-y-auto overscroll-contain rounded-t-[26px] border border-zinc-700/80 bg-[#202024] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-[0_-10px_30px_rgba(0,0,0,0.38)] sm:absolute sm:inset-auto sm:bottom-full sm:left-auto sm:right-0 sm:mb-2.5 sm:z-40 sm:w-[280px] sm:max-h-[min(80vh,560px)] sm:rounded-2xl sm:border-zinc-800/90 sm:bg-[#202024] sm:p-3.5 sm:shadow-[0_12px_40px_rgba(0,0,0,0.45)] sm:backdrop-blur-md sm:animate-in sm:fade-in sm:duration-150"
            >
              <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-zinc-600 sm:hidden" />
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-base font-semibold text-white sm:text-sm">Choose a model</h2>
                  <p className="mt-0.5 text-xs text-zinc-500 sm:hidden">Select the model Lurk will use</p>
                </div>
                <button type="button" aria-label="Close model menu" onClick={() => setIsOpen(false)} className="h-8 w-8 rounded-full text-zinc-400 hover:bg-white/10 hover:text-white inline-flex items-center justify-center sm:hidden">
                  <span className="text-xl leading-none">×</span>
                </button>
              </div>
              <div className="touch-scroll space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {availableModels.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => { onSelectModelId?.(m.id); }}
                    className={`w-full min-h-11 flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm text-left transition-colors cursor-pointer ${
                      selectedModelId === m.id
                        ? 'bg-white/12 text-white font-semibold border border-white/20'
                        : 'text-zinc-300 border border-transparent hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <span className="truncate">{m.label}</span>
                    {selectedModelId === m.id && <Check className="w-4 h-4 text-white shrink-0" />}
                  </button>
                ))}
              </div>
          {/* Header row: "Advanced >" */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setIsAdvancedExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[13px] font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer select-none group"
            >
              <span>Advanced</span>
              <ChevronRight
                className={`w-3.5 h-3.5 text-zinc-400 group-hover:text-zinc-200 transition-transform ${
                  isAdvancedExpanded ? 'rotate-90' : ''
                }`}
              />
            </button>

            <span className="text-[11px] font-medium text-zinc-400 select-none">
              {activeEffortObj.label}
            </span>
          </div>

          {/* Effort Slider Track matching screenshot */}
          <div className="mt-3">
            <div
              ref={trackRef}
              onPointerDown={handleTrackPointerDown}
              onPointerMove={handleTrackPointerMove}
              onPointerUp={handleTrackPointerUp}
              className="relative w-full h-[22px] bg-[#2E2E36] rounded-full overflow-hidden select-none cursor-pointer flex items-center touch-none"
              style={{
                boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.4)',
              }}
            >
              {/* Vibrant Electric Blue active portion */}
              <div
                className="absolute top-0 bottom-0 left-0 bg-white rounded-full transition-all duration-150"
                style={{
                  width: `${thumbLeft}%`,
                }}
              />

              {/* Step Dots */}
              {STEP_POSITIONS.map((pos, idx) => {
                const isUnderThumb = idx === currentStep;
                const isBeforeThumb = idx < currentStep;

                if (isUnderThumb) return null;

                return (
                  <div
                    key={idx}
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none transition-colors duration-150"
                    style={{ left: `${pos}%` }}
                  >
                    <div
                      className={`w-1.5 h-1.5 rounded-full ${
                        isBeforeThumb
                          ? 'bg-blue-100/70 shadow-[0_0_2px_rgba(255,255,255,0.8)]'
                          : 'bg-zinc-500/70'
                      }`}
                    />
                  </div>
                );
              })}

              {/* Crisp White Circular Thumb */}
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none transition-all duration-150"
                style={{ left: `${thumbLeft}%` }}
              >
                <div
                  className="w-5 h-5 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.5),0_0_0_1px_rgba(0,0,0,0.06)]"
                  style={{
                    transform: isDragging ? 'scale(1.08)' : 'scale(1)',
                    transition: 'transform 100ms ease',
                  }}
                />
              </div>
            </div>

            {/* Labels below track */}
            <div className="flex justify-between px-1.5 mt-2 text-[10px] text-zinc-400 font-medium select-none">
              {EFFORT_STEPS.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStepFromIndex(idx)}
                  className={`text-zinc-400 hover:text-zinc-300 transition-colors cursor-pointer ${
                    s.id === effort ? 'font-semibold' : ''
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Advanced options dropdown / drawer */}
          {isAdvancedExpanded && (
            <div className="mt-3 pt-3 border-t border-zinc-800/80 space-y-2.5 animate-in fade-in duration-150">
              {/* Flash Speed Toggle */}
              {onToggleFlash && (
                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-1.5 text-xs text-zinc-300">
                    <Zap className="w-3.5 h-3.5 text-amber-400" />
                    <span>Flash Mode</span>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleFlash}
                    className={`relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                      flash ? 'bg-white' : 'bg-zinc-800'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-lg transition duration-200 ease-in-out ${
                        flash ? 'translate-x-3' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>
          )}
            </div>
          </>
        )}
      </div>

      {/* Trigger Button: compact text label with small chevron */}
      <button
        type="button"
        disabled={isAgentBusy}
        aria-label={`Model and effort: ${modelLabel} ${activeEffortObj.label}`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className="h-10 px-3 translate-x-3 rounded-xl inline-flex items-center justify-center gap-1.5 bg-transparent border border-transparent hover:bg-white/[0.06] active:bg-white/[0.12] text-[13px] font-medium text-white transition-colors duration-150 cursor-pointer disabled:opacity-60 shrink min-w-0"
      >
        <span className="truncate max-w-[112px] sm:max-w-[150px] text-white">
          {modelLabel}
        </span>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-zinc-400">
          <span>{activeEffortObj.label}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>


      {/* Microphone Icon Button: small, simple icon button */}
      {onToggleMic && (
        <button
          type="button"
          disabled={isAgentBusy}
          aria-label={isListening ? 'Stop listening' : 'Start voice input'}
          onClick={onToggleMic}
          className={`h-10 w-10 rounded-xl shrink-0 inline-flex items-center justify-center transition-colors duration-150 active:bg-transparent cursor-pointer border border-transparent bg-transparent ${
            isListening ? 'text-red-300' : 'text-white'
          }`}
        >
          <Mic className="w-5 h-5" />
        </button>
      )}

      {/* Send Button: compact square / softly rounded button */}
      {onSend && (
        <button
          type="button"
          onClick={onSend}
          disabled={!canSend || isAgentBusy}
          aria-label="Send"
          className="h-10 w-10 rounded-xl shrink-0 inline-flex items-center justify-center bg-white hover:bg-zinc-200 active:bg-zinc-300 disabled:opacity-35 text-black shadow-none transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed"
        >
          {isAgentBusy ? (
            <Loader2 className="w-[18px] h-[18px] animate-spin" />
          ) : (
            <ArrowUp className="w-5 h-5" strokeWidth={2.25} />
          )}
        </button>
      )}
    </div>
  );
};
