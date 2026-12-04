import React from 'react';
import { Mic, ArrowUp, Loader2 } from 'lucide-react';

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

/**
 * Compact composer actions. Model selection and response-effort controls are
 * intentionally absent; Lurk selects its model automatically.
 */
export const EffortControl: React.FC<EffortControlProps> = ({
  isAgentBusy = false,
  onSend,
  canSend = true,
  onToggleMic,
  isListening = false,
  className = '',
}) => (
  <div className={`relative inline-flex items-center gap-1 ${className}`}>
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

    {onSend && (
      <button
        type="button"
        onClick={onSend}
        disabled={!canSend || isAgentBusy}
        aria-label="Send"
        className={`h-10 w-10 rounded-xl shrink-0 inline-flex items-center justify-center bg-violet-600 text-white shadow-none transition-colors duration-150 ${
          canSend && !isAgentBusy
            ? 'hover:bg-violet-500 active:bg-violet-700 cursor-pointer'
            : 'opacity-35 cursor-not-allowed pointer-events-none'
        }`}
        style={{ WebkitTapHighlightColor: 'transparent' }}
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
