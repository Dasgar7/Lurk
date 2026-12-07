import React from 'react';
import { AudioLines, PhoneOff, Mic, ArrowUp, Loader2 } from 'lucide-react';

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
  onToggleVoiceCall?: () => void;
  isListening?: boolean;
  isVoiceCallActive?: boolean;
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
  onToggleVoiceCall,
  isListening = false,
  isVoiceCallActive = false,
  className = '',
}) => (
  <div className={`relative inline-flex items-center gap-1 ${className}`}>
    {onToggleMic && (
      <button type="button" disabled={isAgentBusy} onClick={onToggleMic} aria-label={isListening ? 'Listening for your message' : 'Speak a message to Lurk'} title="Speak a message (text reply)" className={`h-10 w-10 rounded-full shrink-0 inline-flex items-center justify-center transition-colors duration-150 ${isListening ? 'bg-white/10 text-violet-300' : 'bg-transparent text-white hover:bg-white/[0.06]'}`}>
        <Mic className="w-5 h-5" />
      </button>
    )}
    {canSend && onSend ? (
      <button type="button" onClick={onSend} disabled={isAgentBusy} aria-label="Send" title="Send message" className={`h-10 w-10 rounded-full shrink-0 inline-flex items-center justify-center bg-violet-600 text-white transition-colors duration-150 ${!isAgentBusy ? 'hover:bg-violet-500 active:bg-violet-700 cursor-pointer' : 'opacity-35 cursor-not-allowed'}`}>
        {isAgentBusy ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <ArrowUp className="w-5 h-5" strokeWidth={2.25} />}
      </button>
    ) : onToggleVoiceCall ? (
      <button type="button" disabled={isAgentBusy && !isVoiceCallActive} onClick={onToggleVoiceCall} aria-label={isVoiceCallActive ? 'End voice call with Lurk' : 'Start voice call with Lurk'} title={isVoiceCallActive ? 'End voice call' : 'Voice call (spoken replies)'} className={`h-10 w-10 rounded-full shrink-0 inline-flex items-center justify-center transition-colors duration-150 border border-transparent ${isVoiceCallActive ? 'bg-violet-700 text-white hover:bg-violet-600' : 'bg-violet-600 text-white hover:bg-violet-500 active:bg-violet-700'}`}>
        {isVoiceCallActive ? <PhoneOff className="w-5 h-5" /> : <AudioLines className="w-5 h-5" strokeWidth={2.1} />}
      </button>
    ) : null}
  </div>
);
