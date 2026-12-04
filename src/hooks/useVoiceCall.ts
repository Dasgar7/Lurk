import { useCallback, useEffect, useRef, useState } from 'react';

type SpeechRecognitionResult = {
  isFinal: boolean;
  0: { transcript: string };
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResult>;
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

const SESSION_KEY = 'lurk_voice_call_active';
const SPEECH_EVENT = 'lurk-voice-speech-state';

export function useVoiceCall(onTranscript: (text: string) => void) {
  const [isActive, setIsActive] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeRef = useRef(false);
  const pausedRef = useRef(false);
  const callbackRef = useRef(onTranscript);
  const restartRef = useRef<number | null>(null);

  useEffect(() => { callbackRef.current = onTranscript; }, [onTranscript]);

  const stop = useCallback(() => {
    activeRef.current = false;
    pausedRef.current = false;
    setIsActive(false);
    try { sessionStorage.removeItem(SESSION_KEY); } catch {}
    if (restartRef.current !== null) window.clearTimeout(restartRef.current);
    restartRef.current = null;
    try { recognitionRef.current?.stop(); } catch {}
    recognitionRef.current = null;
  }, []);

  const start = useCallback(() => {
    const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      window.dispatchEvent(new CustomEvent('lurk-voice-unavailable'));
      return;
    }
    if (activeRef.current) return;
    activeRef.current = true;
    pausedRef.current = false;
    setIsActive(true);
    try { sessionStorage.setItem(SESSION_KEY, '1'); } catch {}

    const beginRecognition = () => {
      if (!activeRef.current || pausedRef.current) return;
      try {
        const recognition = new SpeechRecognitionCtor() as SpeechRecognitionLike;
        recognition.continuous = true;
        recognition.interimResults = false;
        recognition.lang = 'en-US';
        recognition.onstart = () => setIsActive(true);
        recognition.onresult = (event) => {
          const parts: string[] = [];
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const item = event.results[i];
            if (item?.isFinal && item[0]?.transcript) parts.push(item[0].transcript.trim());
          }
          const transcript = parts.join(' ').trim();
          if (transcript) callbackRef.current(transcript);
        };
        recognition.onerror = (event) => {
          if (event.error === 'not-allowed' || event.error === 'service-not-allowed') stop();
        };
        recognition.onend = () => {
          if (activeRef.current && !pausedRef.current) {
            restartRef.current = window.setTimeout(beginRecognition, 250);
          }
        };
        recognitionRef.current = recognition;
        recognition.start();
      } catch {
        if (activeRef.current) stop();
      }
    };
    beginRecognition();
  }, [stop]);

  const toggle = useCallback(() => {
    if (activeRef.current) stop();
    else start();
  }, [start, stop]);

  useEffect(() => {
    const handleSpeechState = (event: Event) => {
      const speaking = Boolean((event as CustomEvent).detail?.speaking);
      pausedRef.current = speaking;
      if (speaking) {
        if (restartRef.current !== null) window.clearTimeout(restartRef.current);
        restartRef.current = null;
        try { recognitionRef.current?.stop(); } catch {}
      } else if (activeRef.current) {
        if (restartRef.current !== null) window.clearTimeout(restartRef.current);
        restartRef.current = window.setTimeout(() => {
          recognitionRef.current = null;
          if (activeRef.current && !pausedRef.current) {
            const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
            if (!SpeechRecognitionCtor) return;
            try {
              const recognition = new SpeechRecognitionCtor() as SpeechRecognitionLike;
              recognition.continuous = true;
              recognition.interimResults = false;
              recognition.lang = 'en-US';
              recognition.onresult = (resultEvent: SpeechRecognitionEventLike) => {
                const parts: string[] = [];
                for (let i = resultEvent.resultIndex; i < resultEvent.results.length; i++) {
                  const item = resultEvent.results[i];
                  if (item?.isFinal && item[0]?.transcript) parts.push(item[0].transcript.trim());
                }
                const transcript = parts.join(' ').trim();
                if (transcript) callbackRef.current(transcript);
              };
              recognition.onerror = (errorEvent: { error?: string }) => {
                if (errorEvent.error === 'not-allowed' || errorEvent.error === 'service-not-allowed') stop();
              };
              recognition.onend = () => {
                if (activeRef.current && !pausedRef.current) {
                  restartRef.current = window.setTimeout(() => {
                    recognitionRef.current = null;
                    if (activeRef.current && !pausedRef.current) startRecognitionAgain();
                  }, 250);
                }
              };
              recognitionRef.current = recognition;
              recognition.start();
            } catch {}
          }
        }, 250);
      }
    };
    const startRecognitionAgain = () => {
      if (!activeRef.current || pausedRef.current) return;
      recognitionRef.current = null;
      start();
    };
    window.addEventListener(SPEECH_EVENT, handleSpeechState);
    return () => window.removeEventListener(SPEECH_EVENT, handleSpeechState);
  }, [start, stop]);

  useEffect(() => {
    let shouldResume = false;
    try { shouldResume = sessionStorage.getItem(SESSION_KEY) === '1'; } catch {}
    if (shouldResume) start();
    return () => {
      if (restartRef.current !== null) window.clearTimeout(restartRef.current);
      try { recognitionRef.current?.stop(); } catch {}
    };
  }, [start]);

  return { isActive, toggle, stop };
}

export function announceVoiceSpeech(speaking: boolean) {
  window.dispatchEvent(new CustomEvent(SPEECH_EVENT, { detail: { speaking } }));
}
