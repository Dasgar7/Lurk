import { useCallback, useEffect, useRef, useState } from 'react';

export interface DictationState {
  supported: boolean;
  listening: boolean;
  notice: string;
  toggle: () => void;
  stop: () => void;
}

/**
 * Dictation only: spoken words are typed into the message box live.
 * It never sends the message. Tapping the mic again stops listening.
 */
export function useDictation(
  value: string,
  onChange: (next: string) => void,
  disabled = false
): DictationState {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState('');
  const recognitionRef = useRef<any>(null);
  const wantRef = useRef(false);
  const baseRef = useRef('');
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const disabledRef = useRef(disabled);

  valueRef.current = value;
  onChangeRef.current = onChange;
  disabledRef.current = disabled;

  useEffect(() => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setSupported(false);
      setNotice('Speech typing is not supported in this browser. Use Safari on iPhone or Chrome on Android or computer.');
    }
    return () => {
      wantRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    };
  }, []);

  const stop = useCallback(() => {
    wantRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListening(false);
    setNotice((prev) => {
      if (prev.includes('not supported')) return prev;
      return 'Stopped listening. Edit your text, then tap Send when ready.';
    });
  }, []);

  const startSession = useCallback(() => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setSupported(false);
      setNotice('Speech typing is not supported in this browser. Use Safari on iPhone or Chrome on Android or computer.');
      return;
    }
    try {
      const recognition = new SpeechRec();
      recognitionRef.current = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setListening(true);
        setNotice('Listening… tap the mic again to stop.');
      };

      recognition.onresult = (event: any) => {
        let transcript = '';
        const results = event.results || [];
        for (let i = 0; i < results.length; i++) {
          const part = results[i]?.[0]?.transcript || '';
          transcript += part;
        }
        const clean = transcript.replace(/\s+/g, ' ').trim();
        const base = baseRef.current.trimEnd();
        const next = clean ? (base ? `${base} ${clean}` : clean) : base;
        onChangeRef.current(next);
      };

      recognition.onerror = (event: any) => {
        const code = String(event?.error || '');
        if (code === 'aborted') return;
        if (code === 'no-speech') {
          wantRef.current = false;
          setListening(false);
          setNotice('I did not hear anything. Tap the mic to try again.');
          return;
        }
        let message = 'Microphone could not start. Check permission and try again.';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          message = 'Microphone permission is blocked. Allow microphone access for Lurk in browser settings, then try again.';
        } else if (code === 'audio-capture') {
          message = 'No microphone was found. Check that a microphone is connected and available.';
        } else if (code === 'network') {
          message = 'Speech typing needs an internet connection in this browser. Check your connection and try again.';
        } else if (code === 'language-not-supported') {
          message = 'Your browser does not support speech typing for this language.';
        }
        wantRef.current = false;
        recognitionRef.current = null;
        setListening(false);
        setNotice(message);
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (wantRef.current && !disabledRef.current) {
          // Mobile Safari ends recognition after a pause; start a fresh pass and keep all text.
          baseRef.current = valueRef.current;
          window.setTimeout(() => {
            if (wantRef.current && !disabledRef.current) startSession();
          }, 220);
          return;
        }
        setListening(false);
      };

      baseRef.current = valueRef.current;
      recognition.start();
      recognitionRef.current = recognition;
      setListening(true);
      setNotice('Starting microphone…');
    } catch {
      wantRef.current = false;
      recognitionRef.current = null;
      setListening(false);
      setNotice('Could not start the microphone. Check permission and try again.');
    }
  }, []);

  const toggle = useCallback(() => {
    if (disabledRef.current) return;
    if (wantRef.current || listening) {
      stop();
      return;
    }
    setNotice('');
    wantRef.current = true;
    startSession();
  }, [listening, startSession, stop]);

  return { supported, listening, notice, toggle, stop };
}
