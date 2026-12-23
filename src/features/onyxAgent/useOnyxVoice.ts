import { useState, useRef, useEffect, useCallback } from 'react';
import { useAtomValue } from 'jotai';
import { languageAtom } from '../../lib/atoms';
import { tr } from '../../lib/i18n';

const TAG_ID_SPEECH_REGEX = /\b(?=[A-Z\d]*\d)(?=[A-Z\d]*[A-Z])[A-Z\d]{6,14}\b/g;

function getSpeechRecognitionCtor(): any {
    if (typeof window === 'undefined') return null;
    return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

function getBestVoice(lang: string): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;
    const prefix = lang === 'es' ? 'es' : 'en';
    const preferred = voices.find((v) => v.lang.toLowerCase().startsWith(prefix) && v.localService);
    return preferred || voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) || voices[0];
}

export interface UseOnyxVoiceOptions {
    onTranscript?: (text: string) => void;
    onFinalTranscript?: (text: string) => void;
    onStart?: () => void;
}

export function useOnyxVoice(options: UseOnyxVoiceOptions = {}) {
    const appLanguage = useAtomValue(languageAtom);
    const [isListening, setIsListening] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [autoSpeak, setAutoSpeak] = useState(false);
    const [voiceError, setVoiceError] = useState<string | null>(null);

    const recognitionRef = useRef<any>(null);
    const isListeningRef = useRef(false);
    const transcriptRef = useRef('');
    // A ref, not state: it changes every animation frame, and state would re-render all of Home.
    const micLevelRef = useRef(0);
    const getMicLevel = useCallback(() => micLevelRef.current, []);
    const audioCtxRef = useRef<AudioContext | null>(null);
    const analyserRef = useRef<AnalyserNode | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const rafRef = useRef<number | null>(null);
    const callbacksRef = useRef(options);
    callbacksRef.current = options;

    const speechSupported = Boolean(getSpeechRecognitionCtor());
    const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

    const cleanupAudio = useCallback(() => {
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
            audioCtxRef.current.close().catch(() => {});
        }
        audioCtxRef.current = null;
        analyserRef.current = null;
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        }
        micLevelRef.current = 0;
    }, []);

    const stopListening = useCallback(() => {
        isListeningRef.current = false;
        setIsListening(false);
        try {
            recognitionRef.current?.stop();
        } catch {
            // ignore stop errors when already stopped
        }
        cleanupAudio();
    }, [cleanupAudio]);

    // abort(), not stop(): stop() still delivers a last result, which would bring back text already sent or retyped.
    const cancelListening = useCallback(() => {
        transcriptRef.current = '';
        try {
            recognitionRef.current?.abort();
        } catch {
            // already stopped
        }
        stopListening();
    }, [stopListening]);

    const stopSpeaking = useCallback(() => {
        if (ttsSupported) {
            try {
                window.speechSynthesis.cancel();
            } catch {
                // ignore
            }
        }
        setIsSpeaking(false);
    }, [ttsSupported]);

    const speak = useCallback(
        (rawText: string) => {
            if (!ttsSupported || !rawText) return;
            const clean = rawText
                .replace(/```[\s\S]*?```/g, '')
                .replace(/[#*_`>|]/g, ' ')
                .replace(TAG_ID_SPEECH_REGEX, '')
                .replace(/\s+/g, ' ')
                .trim();
            if (!clean) return;

            try {
                window.speechSynthesis.cancel();
                const utt = new SpeechSynthesisUtterance(clean);
                utt.lang = appLanguage === 'es' ? 'es-MX' : 'en-US';
                const voice = getBestVoice(appLanguage);
                if (voice) utt.voice = voice;
                utt.onstart = () => setIsSpeaking(true);
                utt.onend = () => setIsSpeaking(false);
                utt.onerror = () => setIsSpeaking(false);
                window.speechSynthesis.speak(utt);
            } catch {
                setIsSpeaking(false);
            }
        },
        [appLanguage, ttsSupported]
    );

    const startListening = useCallback(async () => {
        const Recognition = getSpeechRecognitionCtor();
        if (!Recognition) {
            setVoiceError(tr('Speech recognition not supported in this browser.'));
            return;
        }

        stopSpeaking();
        setVoiceError(null);
        transcriptRef.current = '';
        callbacksRef.current.onStart?.();

        try {
            const rec = new Recognition();
            recognitionRef.current = rec;
            rec.continuous = true;
            rec.interimResults = true;
            rec.lang = appLanguage === 'es' ? 'es-MX' : 'en-US';

            rec.onresult = (event: any) => {
                // Some engines (Android Chrome) repeat the earlier words in each new result, others omit the leading space.
                const text = Array.from(event.results as ArrayLike<any>, (r) => String(r[0].transcript).trim())
                    .filter(Boolean)
                    .reduce((acc, p) => (!acc || `${p} `.toLowerCase().startsWith(`${acc} `.toLowerCase()) ? p : `${acc} ${p}`), '');
                if (text) {
                    transcriptRef.current = text;
                    callbacksRef.current.onTranscript?.(text);
                }
            };

            rec.onerror = (e: any) => {
                if (e?.error === 'not-allowed') setVoiceError(tr('Microphone access denied.'));
                if (e?.error !== 'no-speech') {
                    isListeningRef.current = false;
                    setIsListening(false);
                    cleanupAudio();
                }
            };

            rec.onend = () => {
                const final = transcriptRef.current.trim();
                isListeningRef.current = false;
                setIsListening(false);
                cleanupAudio();
                if (final) {
                    callbacksRef.current.onFinalTranscript?.(final);
                    transcriptRef.current = '';
                }
            };

            isListeningRef.current = true;
            setIsListening(true);
            rec.start();

            if (navigator.mediaDevices?.getUserMedia) {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                if (!isListeningRef.current) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }
                streamRef.current = stream;
                const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
                const ctx = new AudioCtx();
                const source = ctx.createMediaStreamSource(stream);
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 256;
                source.connect(analyser);
                const data = new Uint8Array(analyser.frequencyBinCount);
                audioCtxRef.current = ctx;
                analyserRef.current = analyser;

                const tick = () => {
                    if (!analyserRef.current || !isListeningRef.current) return;
                    analyserRef.current.getByteFrequencyData(data);
                    let sum = 0;
                    for (let i = 0; i < data.length; i++) sum += data[i];
                    const avg = sum / data.length;
                    micLevelRef.current = Math.min(1, (avg / 64) * 1.5);
                    rafRef.current = requestAnimationFrame(tick);
                };
                tick();
            }
        } catch (err: any) {
            setVoiceError(err?.message || tr('Unable to start voice capture.'));
            stopListening();
        }
    }, [appLanguage, cleanupAudio, stopListening, stopSpeaking]);

    const toggleListening = useCallback(() => {
        if (isListeningRef.current) stopListening();
        else startListening();
    }, [startListening, stopListening]);

    useEffect(() => {
        return () => {
            stopListening();
            stopSpeaking();
        };
    }, [stopListening, stopSpeaking]);

    return {
        speechSupported,
        ttsSupported,
        isListening,
        isSpeaking,
        autoSpeak,
        setAutoSpeak,
        getMicLevel,
        voiceError,
        startListening,
        stopListening,
        cancelListening,
        toggleListening,
        speak,
        stopSpeaking,
    };
}
