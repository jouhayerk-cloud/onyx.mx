import React, { useState, useRef, useEffect } from 'react';
import { useAtom, useSetAtom, useAtomValue } from 'jotai';
import { 
    onyxMessagesAtom, 
    onyxApiKeyAtom, 
    inventoryArtifactConfigAtom, 
    paymentsArtifactConfigAtom, 
    sentTruckIdAtom,
    languageAtom,
    onyxIsListeningAtom,
    onyxIsTypingAtom,
    onyxRequestSendAtom,
    isBotOrbOpenAtom,
    userAtom
} from '../../lib/atoms';
import { onyxToolDefinitions, onyxToolHandlers } from './onyxTools';
import { Bot, Send, Brain, Key, Eye, EyeOff, AlertCircle, Mic, MicOff, Volume2, Package, CreditCard, Truck, Languages, Layout, RefreshCw, X, ChevronRight, Database, ShieldAlert, Square } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { BotOrb } from './BotOrb';
import { tr } from '../../lib/i18n';
import { getGeminiKey } from '../../lib/ai/keys';
import { requestGeminiKey } from '../../lib/ai/keyPrompt';
import { GEMINI_CHAT_FALLBACK_CHAIN } from '../../lib/ai/models';
import { getProviderConfig } from '../../lib/ai/providerKeys';
import { classifyGeminiChatError } from '../../lib/ai/errors';

const VENDOR_COLORS: Record<string, string> = {
    // Codes (from consts.tsx)
    'jm': '#6BCEBB', 'em': '#00AEEF', 'ca': '#85C1E9', 'an': '#FFED00',
    'su': '#B19CD9', 'te': '#D11C7E', 'dh': '#8DC63F', 'ml': '#F9A17A',
    'ge': '#F7941D', 'fr': '#F36F21', 'et': '#636466', 'am': '#800020',
    'bt': '#603913', 'rf': '#00A591', 'gs': '#FFCB05', 'cp': '#A01E5D',
    'gm': '#E6194B', 'mm': '#911EB4', 'on': '#4B5563', 'ih': '#E8A020',
    // Full Names
    'emmanuel': '#00AEEF', 'gerardo': '#F7941D', 'jose': '#6BCEBB', 'carlos': '#85C1E9',
    'angel': '#FFED00', 'susana': '#B19CD9', 'tellez': '#D11C7E', 'delfino': '#8DC63F',
    'maria': '#F9A17A', 'fountain': '#F36F21', 'eduardo': '#636466', 'alejandro': '#800020',
    'bernardo': '#603913', 'roberto': '#00A591', 'gift': '#FFCB05', 'cantera': '#A01E5D',
    'simona': '#E6194B', 'margarita': '#911EB4', 'ismael': '#E8A020'
};

const ColorizedText = ({ text }: { text: string }) => {
    const tagRegex = /\b(?=[A-Z\d]*\d)(?=[A-Z\d]*[A-Z])[A-Z\d]{8,12}\b/g;
    const vendors = Object.keys(VENDOR_COLORS).join('|');
    const vendorRegex = new RegExp(`\\b(?:${vendors})\\b`, 'gi');
    
    const parts = text.split(new RegExp(`(${tagRegex.source}|${vendorRegex.source})`, 'gi'));
    
    return (
        <>
            {parts.map((part, i) => {
                if (!part) return null;
                const lowerPart = part.toLowerCase();
                if (VENDOR_COLORS[lowerPart]) {
                    const capitalized = part.length <= 2 
                        ? part.toUpperCase() 
                        : (part.charAt(0).toUpperCase() + part.slice(1).toLowerCase());
                    return <span key={i} style={{ color: VENDOR_COLORS[lowerPart] }} className="font-black drop-shadow-[0_0_8px_currentColor]">{capitalized}</span>;
                }
                if (part.match(tagRegex)) {
                    return <span key={i} className="text-(--main-color) font-black underline decoration-dashed decoration-1 underline-offset-4 drop-shadow-[0_0_8px_var(--main-color)]">{part}</span>;
                }
                return part;
            })}
        </>
    );
};

const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

export function useOnyx(props: {
    onProcessingChange?: (proc: boolean) => void;
    onTranscriptChange?: (text: string) => void;
    onVendorDetect?: (color: string) => void;
    onVolumeChange?: (volume: number) => void;
} = {}) {
    const { onProcessingChange, onTranscriptChange, onVendorDetect, onVolumeChange } = props;
    const [messages, setMessages] = useAtom(onyxMessagesAtom);
    const [userApiKey, setOnyxApiKey] = useAtom(onyxApiKeyAtom);
    const [appLanguage, setAppLanguage] = useAtom(languageAtom);
    const [inventoryConfig, setInventoryConfig] = useAtom(inventoryArtifactConfigAtom);
    const setPaymentsConfig = useSetAtom(paymentsArtifactConfigAtom);
    const setTruckId = useSetAtom(sentTruckIdAtom);
    const user = useAtomValue(userAtom);
    const userName = user?.name || 'Operator';

    const [input, setInput] = useState('');
    const [isTyping, setIsTyping] = useAtom(onyxIsTypingAtom);
    const [isListening, setIsListening] = useAtom(onyxIsListeningAtom);
    const [volume, setVolume] = useState(0);
    const [lastError, setLastError] = useState<string | null>(null);
    const [availableModels, setAvailableModels] = useState<string[]>([]);
    
    const recognitionRef = useRef<any>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const analyzerRef = useRef<AnalyserNode | null>(null);
    const dataArrayRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const isAbortedRef = useRef(false);
    const ttsIntervalRef = useRef<any>(null);
    const inputRef = useRef('');
    const isListeningRef = useRef(false);

    useEffect(() => { inputRef.current = input; }, [input]);
    useEffect(() => { isListeningRef.current = isListening; }, [isListening]);

    // Safety: Reset isTyping if stuck for more than 15s (reduced for mobile responsiveness)
    useEffect(() => {
        if (isTyping) {
            const timer = setTimeout(() => {
                setIsTyping(false);
                onProcessingChange?.(false);
            }, 15000);
            return () => clearTimeout(timer);
        }
    }, [isTyping]);

    const streamRef = useRef<MediaStream | null>(null);

    // The key comes from lib/ai/keys like every other AI call. The chat's own
    // key (onyxApiKey, which userApiKey mirrors) is one of the places that
    // resolver reads, so a key saved here still works, and works in the
    // Catalog Hub too.
    const getApiKeyInfo = () => {
        // A key pasted here (userApiKey) wins; otherwise the shared resolver.
        const key = String(userApiKey || '').trim().replace(/['"]/g, '') || getGeminiKey();
        const system = String((import.meta as any).env?.VITE_GEMINI_API_KEY || '').trim().replace(/['"]/g, '');
        return { key, isDefault: !!key && key === system };
    };

    const getBestVoice = (lang: 'en' | 'es') => {
        const voices = window.speechSynthesis.getVoices();
        if (!voices.length) return null;
        const targetLocale = lang === 'es' ? 'es-' : 'en-';
        const matches = voices.filter(v => v.lang.startsWith(targetLocale));
        return matches.find(v => v.name.includes('Natural')) || matches.find(v => v.name.includes('Google')) || matches[0] || null;
    };

    useEffect(() => {
        const handleVoices = () => {
            getBestVoice(appLanguage);
        };
        window.speechSynthesis.addEventListener('voiceschanged', handleVoices);
        return () => window.speechSynthesis.removeEventListener('voiceschanged', handleVoices);
    }, [appLanguage]);

    const unlockTTS = () => {
        try {
            const synth = window.speechSynthesis;
            if (synth.speaking) synth.cancel();
            const utt = new SpeechSynthesisUtterance(' ');
            utt.volume = 0.01;
            synth.speak(utt);
        } catch (e) {
            console.error("Neural TTS Unlock Failed", e);
        }
    };

    const checkForVendor = (text: string) => {
        if (!onVendorDetect) return;
        const lower = text.toLowerCase();
        for (const [name, color] of Object.entries(VENDOR_COLORS)) {
            if (lower.includes(name)) { onVendorDetect(color); break; }
        }
    };

    const callGemini = async (apiKey: string, model: string, contents: any[], tools?: any[]) => {
        // Key in the header, not the URL, where it landed in history and devtools.
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
        const sys = `You are Onyx Intelligence, a sentient warehouse asset discovery engine. You are communicating with ${userName}. Respond in ${appLanguage === 'es' ? 'SPANISH' : 'ENGLISH'}.
TRANSLATION RULE: The core database is in English. If responding in Spanish, automatically translate item descriptions, categories, and details from the search results into natural Spanish for the user.
DOMAIN CONTEXT: Terms like 'Talan' (e.g., Green Talan) and 'Tehuacan' are common COLORS in the inventory database. If a user asks about these terms without specifying "color", treat them as color search parameters in your tool calls.
OPERATIONAL STATUSES: The database uses 'Production', 'Acquisition', 'Available', and 'Requested' for the inventory pipeline. Use these for operational discovery.
FINANCIAL STATUSES: 'PAID' items are typically those in Workbook 825 (v825) or with a pay_date. 'UNPAID' items are often those with status 'Requested' or 'Acquisition'. 
CRITICAL: Never tell the user 'PAID' or 'GREEN' are unrecognized. Instead, search using Workbook 825 or operational filters to find the relevant assets.
CRITICAL IDENTIFIER RULE: DO NOT read out 'book_barcode' (Tag IDs like DH3261HFNN) in your conversational text.
Instead, give a short, helpful verbal summary of what you found (e.g., "I've found two items from Gerardo, deploying the manifest for you now.") along with the artifact deployment.
Use Tag IDs ONLY in tool calls. 
When deploying artifacts via 'deploy_inventory_artifact', you MUST use the database 'id' field if available to ensure reliable manifest resolution. 
Real items (Fluorite) = 65. Deploy artifacts for all inventory lookups.`;
        const payload: any = { contents, system_instruction: { parts: [{ text: sys }] } };
        if (tools) payload.tools = [{ function_declarations: tools }];
        
        try {
            if (import.meta.env.VITE_ONYX_AI_MODE === 'edge') {
                const { supabase } = await import('../../lib/supabase');
                const res = await supabase.functions.invoke('onyx-ai', {
                    body: { messages: payload, model }
                });
                if (res.error) {
                    throw new Error(res.error.message || `Edge Function Error`);
                }
                return res.data;
            }
            const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(payload) });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                const detail = errData.error?.message || res.statusText || 'Request failed';
                throw new Error(`HTTP ${res.status}: ${detail}`);
            }
            const data = await res.json();
            return data;
        } catch (e: any) {
            throw e;
        }
    };

    const detectLanguage = (text: string): 'en' | 'es' => {
        const spanishRegex = /[¿¡áéíóúñ]/i;
        const commonSpanishWords = /\b(el|la|de|que|en|un|es|por|para|con|los|las|sus)\b/i;
        if (spanishRegex.test(text) || commonSpanishWords.test(text)) return 'es';
        return 'en';
    };

    const sendMessage = async (overrideInput?: string) => {
        const finalInput = (overrideInput || inputRef.current).trim();
        if (!finalInput) return;
        
        if (isTyping) {
            console.warn("Onyx is currently processing another query.");
            return;
        }
        setIsTyping(true);
        onProcessingChange?.(true);

        const detected = detectLanguage(finalInput);
        if (detected !== appLanguage) {
            setAppLanguage(detected);
        }
        
        let { key: apiKey, isDefault } = getApiKeyInfo();
        if (!apiKey && await requestGeminiKey()) ({ key: apiKey, isDefault } = getApiKeyInfo());
        if (!apiKey) {
            setLastError("Neural link credentials missing.");
            setIsTyping(false);
            onProcessingChange?.(false);
            return;
        }

        setLastError(null);
        // Optimistic UI: Add message immediately
        setMessages(prev => [...prev, { role: 'user', content: finalInput }]);
        
        isAbortedRef.current = false;
        checkForVendor(finalInput);
        try {
            // Limit history to last 10 messages for mobile performance
            const historyLimit = 10;
            let contents = messages.slice(-historyLimit).filter(m => m.content?.trim()).map(m => ({ 
                role: m.role === 'user' ? 'user' : 'model', 
                parts: [{ text: m.content }] 
            }));
            contents.push({ role: 'user', parts: [{ text: finalInput }] });

            const savedGeminiModel = getProviderConfig('gemini').model?.trim() || undefined;
            const modelsToTry = [
                ...(savedGeminiModel ? [savedGeminiModel] : []),
                ...GEMINI_CHAT_FALLBACK_CHAIN,
            ];
            const uniqueModels = Array.from(new Set(modelsToTry));
            
            let resp = null;
            let used = "";
            const attemptErrors: string[] = [];
            
            for (const m of uniqueModels) {
                try { 
                    resp = await callGemini(apiKey, m, contents, onyxToolDefinitions); 
                    used = m; 
                    break; 
                } catch (e: any) {
                    attemptErrors.push(e?.message || String(e));
                }
            }
            
            if (!resp) {
                throw new Error(classifyGeminiChatError(attemptErrors));
            }
            
            let iter = 0;
            while (iter < 5 && !isAbortedRef.current) {
                const parts = resp.candidates?.[0]?.content?.parts || [];
                const calls = parts.filter((p: any) => p.functionCall);
                const text = parts.find((p: any) => p.text)?.text;

                if (text) {
                    setMessages(prev => [...prev, { role: 'model', content: text }]);
                    const vocalText = text.replace(/\b(?=[A-Z\d]*\d)(?=[A-Z\d]*[A-Z])[A-Z\d]{8,12}\b/g, '').replace(/\s+/g, ' ').trim();
                    if (vocalText && !isAbortedRef.current) {
                        if (ttsIntervalRef.current) clearInterval(ttsIntervalRef.current);
                        const utt = new SpeechSynthesisUtterance(vocalText);
                        utt.lang = appLanguage === 'es' ? 'es-MX' : 'en-US';
                        utt.voice = getBestVoice(appLanguage);
                        utt.onstart = () => { 
                            setIsTyping(true); // Keep typing active while speaking
                            onProcessingChange?.(true);
                            const interval = setInterval(() => {
                                const v = 0.3 + Math.random() * 0.4;
                                onVolumeChange?.(v);
                                setVolume(v);
                            }, 50);
                            ttsIntervalRef.current = interval;
                            if (recognitionRef.current) {
                                try { recognitionRef.current.stop(); } catch (e) {}
                            }
                        };
                        utt.onend = () => { 
                            setIsTyping(false); // Done speaking
                            onProcessingChange?.(false);
                            clearInterval(ttsIntervalRef.current); 
                            ttsIntervalRef.current = null;
                            onVolumeChange?.(0);
                            setVolume(0);
                            if (isListeningRef.current && recognitionRef.current) {
                                try { recognitionRef.current.start(); } catch (e) {}
                            }
                        };
                        utt.onerror = () => {
                            setIsTyping(false);
                            onProcessingChange?.(false);
                            clearInterval(ttsIntervalRef.current);
                            ttsIntervalRef.current = null;
                            onVolumeChange?.(0);
                            if (isListeningRef.current && recognitionRef.current) {
                                try { recognitionRef.current.start(); } catch (e) {}
                            }
                        };
                        window.speechSynthesis.speak(utt);
                    }
                } else {
                    // If no text, we still need to end the typing state
                    setIsTyping(false);
                    onProcessingChange?.(false);
                }

                if (calls.length === 0) break;
                contents.push(resp.candidates[0].content);
                if (isAbortedRef.current) break;
                
                const resps = [];
                for (const c of calls) {
                    const res = await (onyxToolHandlers as any)[c.functionCall.name]?.(c.functionCall.args);
                    resps.push({
                        functionResponse: {
                            ...(c.functionCall.id ? { id: c.functionCall.id } : {}),
                            name: c.functionCall.name,
                            response: { content: res }
                        }
                    });
                }
                contents.push({ role: 'function', parts: resps });
                for (const r of resps) {
                    const d = r.functionResponse.response.content;
                    if (d?.action === 'DEPLOY_INVENTORY') setInventoryConfig({ isOpen: true, itemIds: d.ids, title: d.title, viewMode: 'modal' });
                    else if (d?.action === 'DEPLOY_PAYMENTS') setPaymentsConfig({ isOpen: true, vendor: d.vendor, destination: d.destination, title: d.title });
                    else if (d?.action === 'DEPLOY_CRATES') setTruckId(d.truck_id);
                }
                resp = await callGemini(apiKey, used, contents, onyxToolDefinitions);
                iter++;
            }
        } catch (e: any) {
            setLastError(e.message);
            setMessages(prev => [...prev, { role: 'model', content: `Neural Link Interrupted: ${e.message}` }]);
            setIsTyping(false);
            onProcessingChange?.(false);
        }
    };

    useEffect(() => {
        if (SpeechRecognition) {
            recognitionRef.current = new SpeechRecognition();
            recognitionRef.current.continuous = true;
            recognitionRef.current.interimResults = true;
            recognitionRef.current.lang = appLanguage === 'es' ? 'es-MX' : 'en-US';
            
            recognitionRef.current.onresult = (event: any) => {
                let current = '';
                for (let i = event.resultIndex; i < event.results.length; ++i) {
                    current += event.results[i][0].transcript;
                }
                
                if (current) {
                    if (window.speechSynthesis.speaking) return;
                    const final = current.trim();
                    setInput(final);
                    checkForVendor(final);
                    if (onTranscriptChange) onTranscriptChange(final);
                }
            };

            recognitionRef.current.onend = () => {
                const currentText = inputRef.current.trim();
                // If we were listening and it stopped unexpectedly (mobile), try to restart
                if (isListeningRef.current) {
                    try { recognitionRef.current.start(); } catch (e) {}
                } else if (currentText && !onyxIsTypingAtom) {
                    // Only auto-send if not already processing
                    sendMessage(currentText);
                    setInput('');
                    if (onTranscriptChange) onTranscriptChange('');
                }
            };

            recognitionRef.current.onerror = (e: any) => {
                if (e.error === 'not-allowed') setLastError("Microphone access denied.");
                if (e.error !== 'no-speech') setIsListening(false);
            };
        }
    }, [appLanguage]);

    useEffect(() => {
        if (!recognitionRef.current) return;
        isListeningRef.current = isListening;
        if (isListening) {
            if (window.speechSynthesis.speaking) return;
            setInput('');
            try { recognitionRef.current.start(); } catch (e) {}
        } else {
            try { recognitionRef.current.stop(); } catch (e) {}
        }
    }, [isListening]);

    const startAudioCapture = async () => {
        if (!isListening || !onVolumeChange) return;
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamRef.current = stream;
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
            const ctx = new AudioCtx();
            const source = ctx.createMediaStreamSource(stream);
            const analyzer = ctx.createAnalyser();
            analyzer.fftSize = 256;
            source.connect(analyzer);
            const dataArray = new Uint8Array(analyzer.frequencyBinCount);
            audioContextRef.current = ctx;
            analyzerRef.current = analyzer;
            dataArrayRef.current = dataArray;
            const updateVolume = () => {
                if (!analyzerRef.current || !dataArrayRef.current) return;
                analyzerRef.current.getByteFrequencyData(dataArrayRef.current);
                const avg = dataArrayRef.current.reduce((a, b) => a + b, 0) / dataArrayRef.current.length;
                const v = Math.min(1, (avg / 64) * 1.5);
                setVolume(v);
                onVolumeChange?.(v);
                animationFrameRef.current = requestAnimationFrame(updateVolume);
            };
            updateVolume();
        } catch (e) {
            console.error("Audio capture failed", e);
        }
    };

    useEffect(() => {
        if (isListening) {
            startAudioCapture();
        }
        return () => {
            if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
            if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
                audioContextRef.current.close().catch(() => {});
            }
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(t => t.stop());
                streamRef.current = null;
            }
            if (onVolumeChange) onVolumeChange(0);
            setVolume(0);
        };
    }, [isListening]);

    const [requestSend] = useAtom(onyxRequestSendAtom);
    useEffect(() => {
        if (requestSend > 0 && input.trim() && !isTyping) {
            sendMessage();
        }
    }, [requestSend]);

    const discoverModels = async () => {
        const { key } = getApiKeyInfo();
        if (!key || key.length < 10) return;
        try {
            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models`, { headers: { 'x-goog-api-key': key } });
            if (res.ok) {
                const data = await res.json();
                setAvailableModels(data.models?.map((m: any) => m.name.replace('models/', '')) || []);
            }
        } catch (e) {}
    };

    useEffect(() => { discoverModels(); }, [userApiKey]);

    const resetNeuralKey = () => {
        localStorage.removeItem('onyxApiKey');
        setOnyxApiKey('');
        setLastError("Neural credentials reset to system default.");
        setTimeout(() => discoverModels(), 500);
    };

    const stopVoice = () => {
        isAbortedRef.current = true;
        window.speechSynthesis.cancel();
        if (ttsIntervalRef.current) {
            clearInterval(ttsIntervalRef.current);
            ttsIntervalRef.current = null;
        }
        setIsTyping(false);
        onProcessingChange?.(false);
        if (onVolumeChange) onVolumeChange(0);
    };

    const handleFormSubmit = (e?: React.FormEvent) => {
        e?.preventDefault();
        unlockTTS();
        sendMessage();
    };

    return {
        input, setInput,
        messages, setMessages,
        isTyping, setIsTyping,
        isListening, setIsListening,
        sendMessage, lastError,
        resetNeuralKey, stopVoice,
        getApiKeyInfo,
        handleFormSubmit,
        volume,
        appLanguage, setAppLanguage,
        inventoryConfig, setInventoryConfig,
        unlockTTS,
        startAudioCapture,
        setOnyxApiKey,
        setLastError
    };
}

export function OnyxChatHistory({ messages, isTyping }: { messages: any[], isTyping: boolean }) {
    const user = useAtomValue(userAtom);
    const userName = user?.name || 'Operator';
    const scrollRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, [messages, isTyping]);

    return (
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 md:p-12 space-y-6 md:space-y-8 scrollbar-hide flex flex-col items-end h-full pointer-events-auto">
            <div className="flex-1" />
            <div className="w-full max-w-2xl space-y-6 md:space-y-8 pb-32">
                {messages.map((m, idx) => (
                    <div key={idx} className="flex flex-col items-end text-right animate-in fade-in slide-in-from-right duration-700 pointer-events-auto">
                        <div className="flex items-center gap-3 mb-2 opacity-20">
                            <span className="text-[9px] font-black uppercase tracking-widest text-white">
                                {m.role === 'user' ? userName : tr("Neural Core")}
                            </span>
                            <div className="h-px w-6 bg-white/40" />
                        </div>
                        <div className={`p-5 md:p-6 rounded-[1.5rem] md:rounded-[2rem] transition-all duration-700 ${
                            m.role === 'user' ? 'bg-white/[0.02] border border-white/5 text-white/70' : 'bg-(--main-color)/5 border border-(--main-color)/20 text-white shadow-2xl'
                        } backdrop-blur-3xl inline-block max-w-[90%]`}>
                            <div className="text-[13px] md:text-sm leading-relaxed tracking-tight prose prose-invert max-w-none text-right">
                                <ReactMarkdown components={{
                                    p: ({ children }) => {
                                        if (typeof children === 'string') return <p><ColorizedText text={children} /></p>;
                                        return <p>{children}</p>;
                                    }
                                }}>{m.content}</ReactMarkdown>
                            </div>
                        </div>
                    </div>
                ))}
                {isTyping && (
                    <div className="flex justify-end px-2">
                        <div className="bg-(--main-color)/10 border border-(--main-color)/20 px-6 py-3 rounded-full animate-pulse backdrop-blur-3xl">
                            <div className="flex gap-2">
                                {[0, 1, 2].map(i => <div key={i} className="w-1.5 h-1.5 rounded-full bg-(--main-color)/40 animate-bounce" style={{ animationDelay: `${i * 150}ms` }} />)}
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

export function OnyxChatControls(props: {
    input: string;
    setInput: (v: string) => void;
    sendMessage: (v: string) => void;
    isListening: boolean;
    setIsListening: (v: boolean) => void;
    stopVoice?: () => void;
    isTyping?: boolean;
    unlockTTS?: () => void;
    startAudioCapture?: () => void;
}) {
    const { input, setInput, sendMessage, isListening, setIsListening, stopVoice, unlockTTS, startAudioCapture } = props;

    const handleInternalSubmit = (overrideInput?: string) => {
        const finalInput = (overrideInput || input).trim();
        if (!finalInput) return;
        
        // Prevent input clearing/sending if already processing
        if (props.isTyping) return;

        unlockTTS?.();
        sendMessage?.(finalInput);
        
        // Only clear input if we actually started sending
        if (!props.isTyping) {
            setInput('');
        }
    };

    return (
        <div className="w-full flex flex-col md:flex-row md:items-center gap-4 md:gap-8 p-6 md:p-6 bg-white/[0.03] border-t border-white/10 backdrop-blur-3xl overflow-hidden animate-in slide-in-from-bottom duration-700 pointer-events-auto">
            {/* INPUT SECTION */}
            <div className="flex-1 flex items-center gap-4 min-w-0 bg-white/[0.05] md:bg-transparent border-b-2 md:border-b border-white/10 md:border-white/20 focus-within:border-(--main-color) transition-all duration-500 px-4 md:px-2 rounded-xl md:rounded-none">
                <input 
                    type="text"
                    inputMode="text"
                    enterKeyHint="send"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            handleInternalSubmit();
                            (e.target as HTMLInputElement).blur();
                        }
                    }}
                    placeholder={tr("NEURAL QUERY...")}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck="false"
                    className="flex-1 bg-transparent py-5 md:py-2 text-[20px] md:text-[16px] font-black tracking-[0.2em] text-white outline-none transition-all placeholder:text-white/5 uppercase min-w-0"
                />

                <button 
                    type="button"
                    disabled={!input.trim() || props.isTyping}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (input.trim()) handleInternalSubmit();
                    }}
                    className={`flex items-center justify-center transition-all duration-500 shrink-0 p-4 md:p-1 ${input.trim() && !props.isTyping ? 'text-(--main-color) drop-shadow-[0_0_30px_var(--main-color)] cursor-pointer hover:scale-110 opacity-100' : 'opacity-10 pointer-events-none'}`}
                >
                    <Send size={32} strokeWidth={3} className="md:w-6 md:h-6" />
                </button>
            </div>

            {/* CONTROLS SECTION */}
            <div className="flex items-center justify-between md:justify-start gap-8 md:gap-4 px-2 md:px-0">
                {/* STOP BUTTON */}
                <div className="w-20 md:w-14 flex justify-center">
                    {props.isTyping && (
                        <button 
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                stopVoice?.();
                            }}
                            className="flex items-center justify-center text-red-500 hover:scale-110 transition-all duration-300 animate-in fade-in zoom-in h-20 md:h-14 w-20 md:w-14 bg-red-500/10 rounded-full border border-red-500/20"
                            title={tr("Stop Neural Response")}
                        >
                            <Square size={32} strokeWidth={2.5} fill="currentColor" className="md:w-6 md:h-6" />
                        </button>
                    )}
                </div>

                {/* MIC BUTTON */}
                <div className="relative">
                    <button 
                        type="button"
                        onClick={(e) => { 
                            e.stopPropagation(); 
                            props.unlockTTS?.();
                            if (!props.isListening) props.startAudioCapture?.();
                            props.setIsListening(!props.isListening); 
                        }}
                        className={`relative flex items-center justify-center transition-all duration-300 group/mic ${isListening ? 'scale-125' : 'hover:scale-110'} touch-none w-24 md:w-16 h-24 md:h-16 rounded-full bg-white/5 border border-white/10`}
                    >
                        <div className={`transition-all duration-700 relative z-10 ${
                            isListening ? 'text-red-500 drop-shadow-[0_0_40px_rgba(239,68,68,0.8)]' : 'text-white hover:text-(--main-color)'
                        }`}>
                            {isListening ? <MicOff size={48} strokeWidth={2.5} className="md:w-8 md:h-8" /> : <Mic size={48} strokeWidth={2.5} className="md:w-8 md:h-8" />}
                        </div>
                        {isListening && (
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                <div className="w-28 md:w-20 h-28 md:h-20 rounded-full border-4 border-red-500/40 animate-ping" />
                            </div>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}

export function OnyxChat(props: OnyxChatProps) {
    const onyx = useOnyx(props);
    return (
        <div className="flex flex-col h-full w-full bg-black overflow-hidden">
            {onyx.getApiKeyInfo().isDefault && (
                <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 px-6 py-2 rounded-full bg-amber-500/10 border border-amber-500/30 backdrop-blur-xl animate-in fade-in slide-in-from-top-4 duration-1000">
                    <p className="text-[9px] font-black uppercase tracking-[0.2em] text-amber-500/90 text-center">
                        {tr("⚠️ SYSTEM NEURAL KEY ACTIVE • RESTRICT KEY IN CLOUD CONSOLE FOR PRODUCTION")}
                    </p>
                </div>
            )}
            {onyx.lastError && (
                <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-red-500/10 border border-red-500/20 backdrop-blur-xl">
                    <p className="text-[10px] font-black uppercase tracking-widest text-red-500/80">{onyx.lastError}</p>
                </div>
            )}
            <div className="flex-1 flex flex-col relative overflow-hidden bg-black font-['Inter']">
                <OnyxChatHistory messages={onyx.messages} isTyping={onyx.isTyping} />
            </div>
            <OnyxChatControls 
                input={onyx.input}
                setInput={onyx.setInput}
                sendMessage={onyx.sendMessage}
                isListening={onyx.isListening}
                setIsListening={onyx.setIsListening}
                stopVoice={onyx.stopVoice}
                isTyping={onyx.isTyping}
                unlockTTS={onyx.unlockTTS}
                startAudioCapture={onyx.startAudioCapture}
            />
        </div>
    );
}

export interface OnyxChatProps {
    onProcessingChange?: (proc: boolean) => void;
    onTranscriptChange?: (text: string) => void;
    onVendorDetect?: (color: string) => void;
    onVolumeChange?: (volume: number) => void;
}
