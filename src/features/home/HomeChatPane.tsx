import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAtomValue, useSetAtom } from 'jotai';
import { userAtom } from '../../lib/atoms';
import { OnyxFace } from '../onyxAgent/face/OnyxFace';
import { useGaze } from '../onyxAgent/face/useGaze';
import { mapWireExpression, type FaceExpression } from '../onyxAgent/face/expressions';
import { useOnyxAgentWiring } from '../onyxAgent/useOnyxAgentWiring';
import { useOnyxVoice } from '../onyxAgent/useOnyxVoice';
import { RichAgentMessage } from '../onyxAgent/components/RichAgentMessage';
import { OnyxContextModal } from '../onyx/OnyxContextModal';
import { isColibriAvailable, isCompanionAvailable } from '../../lib/ai/providers';
import { getRoute, setRoute } from '../../lib/ai/routing';
import { AI_CONFIG_EVENT } from '../../lib/ai/providerKeys';
import { tr } from '../../lib/i18n';
import {
    Send,
    Square,
    RotateCcw,
    Mic,
    MicOff,
    Volume2,
    VolumeX,
    Info,
    Wrench,
    Map,
    Bot,
    AlertTriangle,
    Check,
    X,
    ChevronRight,
    Cpu,
    Sparkles,
} from 'lucide-react';
import { homeActiveStageAtom, homeInspectedIdsAtom, homeInspectedTitleAtom } from './homeState';

type ProviderChoice = 'gemini' | 'colibri' | 'companion';

export interface HomeChatPaneProps {
    agentWiring: ReturnType<typeof useOnyxAgentWiring>;
    draftInput?: string;
    onDraftConsumed?: () => void;
    onFocusStage?: (stage: 'canvas' | 'search' | 'viewer' | 'print') => void;
}

export const HomeChatPane: React.FC<HomeChatPaneProps> = ({
    agentWiring,
    draftInput,
    onDraftConsumed,
    onFocusStage,
}) => {
    const { agent, robot, mirror, setMirror } = agentWiring;
    const user = useAtomValue(userAtom);
    const setInspectedIds = useSetAtom(homeInspectedIdsAtom);
    const setInspectedTitle = useSetAtom(homeInspectedTitleAtom);
    const setActiveStage = useSetAtom(homeActiveStageAtom);

    const faceRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const isNearBottomRef = useRef(true);
    const lastSpokenIdRef = useRef<string | null>(null);

    const [text, setText] = useState('');
    const [isComposing, setIsComposing] = useState(false);
    const [contextOpen, setContextOpen] = useState(false);
    const [colibriReady, setColibriReady] = useState(false);
    const [companionReady, setCompanionReady] = useState(false);
    const [activeProvider, setActiveProvider] = useState<ProviderChoice>(() => {
        const p = getRoute('chat').provider;
        return p === 'colibri' || p === 'companion' ? p : 'gemini';
    });

    useGaze(faceRef);

    const voice = useOnyxVoice({
        onTranscript: (t) => setText(t),
        onFinalTranscript: (final) => {
            if (final && !agent.busy) {
                agent.send(final);
                setText('');
            }
        },
    });

    // Sync external draft triggers (e.g., "Ask Chan" on an item card)
    useEffect(() => {
        if (draftInput && draftInput.trim()) {
            setText(draftInput);
            onDraftConsumed?.();
            textareaRef.current?.focus();
        }
    }, [draftInput, onDraftConsumed]);

    // Poll local SLM availability
    useEffect(() => {
        let alive = true;
        const refresh = async () => {
            const [col, comp] = await Promise.all([
                isColibriAvailable().catch(() => false),
                Promise.resolve(isCompanionAvailable()),
            ]);
            if (!alive) return;
            setColibriReady(col);
            setCompanionReady(comp);
            const curr = getRoute('chat').provider;
            setActiveProvider(curr === 'colibri' || curr === 'companion' ? curr : 'gemini');
        };
        refresh();
        const timer = setInterval(refresh, 20_000);
        window.addEventListener(AI_CONFIG_EVENT, refresh);
        return () => {
            alive = false;
            clearInterval(timer);
            window.removeEventListener(AI_CONFIG_EVENT, refresh);
        };
    }, []);

    // Speak finished assistant replies when autoSpeak is enabled
    useEffect(() => {
        if (!voice.autoSpeak || agent.phase !== 'idle') return;
        const lastModel = [...agent.messages].reverse().find((m) => m.role === 'model' && m.text.trim());
        if (lastModel && lastModel.id !== lastSpokenIdRef.current) {
            lastSpokenIdRef.current = lastModel.id;
            voice.speak(lastModel.text);
        }
    }, [agent.messages, agent.phase, voice.autoSpeak, voice.speak]);

    const onScroll = () => {
        if (!scrollRef.current) return;
        const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
        isNearBottomRef.current = scrollHeight - scrollTop - clientHeight < 50;
    };

    useEffect(() => {
        if (isNearBottomRef.current && scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [agent.messages, agent.phase, agent.activity, agent.pendingConfirm]);

    const switchProvider = (next: ProviderChoice) => {
        setActiveProvider(next);
        if (next === 'gemini') setRoute('chat', { provider: 'gemini', model: 'gemini-4-hydrogen' });
        else if (next === 'colibri') setRoute('chat', { provider: 'colibri', model: 'auto' });
        else setRoute('chat', { provider: 'companion', model: 'qwen2.5-1.5b-instruct' });
    };

    const handleSend = () => {
        if (text.trim() && !agent.busy) {
            agent.send(text);
            setText('');
            if (textareaRef.current) textareaRef.current.style.height = 'auto';
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey && !isComposing) {
            e.preventDefault();
            handleSend();
        }
    };

    const selectedRobot = robot.selectedId ? robot.devices.find((d) => d.id === robot.selectedId) : null;
    let faceExpression: FaceExpression = 'calm';
    if (selectedRobot && selectedRobot.online && selectedRobot.expression) {
        faceExpression = mapWireExpression(selectedRobot.expression);
    } else if (voice.isListening) {
        faceExpression = 'listening';
    } else {
        switch (agent.phase) {
            case 'listening': faceExpression = 'listening'; break;
            case 'thinking': faceExpression = 'thinking'; break;
            case 'acting': faceExpression = 'alert'; break;
            case 'speaking': faceExpression = 'speaking'; break;
            case 'error': faceExpression = 'error'; break;
            default: faceExpression = 'calm'; break;
        }
    }

    const role = user?.role || 'Client';
    const isFinanceRole = ['Developer', 'Admin', 'ClientBoss', 'ClientAccounting'].includes(role);
    const isAdminRole = ['Developer', 'Admin'].includes(role);

    const quickPrompts = [
        tr('Show Book 826 onyx lamps in an A2UI grid'),
        tr('Stage top 6 items for a Ribbon Labels PDF'),
        ...(isFinanceRole ? [tr('Summarize recent vendor payments')] : []),
        ...(isAdminRole ? [tr('Check packed crates & shipping status')] : []),
    ];

    const handleInspectTag = (tagId: string) => {
        setInspectedIds([tagId]);
        setInspectedTitle(tagId);
        setActiveStage('viewer');
        onFocusStage?.('viewer');
    };

    return (
        <div className="onyx-home-pane">
            <OnyxContextModal isOpen={contextOpen} onClose={() => setContextOpen(false)} />

            {/* Header */}
            <div className="onyx-home-pane-header">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div ref={faceRef} className="shrink-0">
                        <OnyxFace
                            size={44}
                            expression={faceExpression}
                            speakingLevel={agent.phase === 'speaking' || voice.isSpeaking ? 0.55 : voice.isListening ? Math.max(0.2, voice.micLevel) : 0}
                        />
                    </div>
                    <div className="min-w-0">
                        <div className="text-xs font-extrabold uppercase tracking-wider truncate" style={{ color: 'var(--ui-ink)' }}>
                            {tr('OnyxChan AI')}
                        </div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--ui-dim)' }}>
                            {voice.isListening ? tr('Listening...') : agent.phase === 'thinking' ? tr('Thinking...') : tr('A2UI v1.0 Ready')}
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                    {/* Provider Switcher */}
                    <div className="flex items-center gap-0.5 rounded-full p-0.5" style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}>
                        <button
                            type="button"
                            onClick={() => switchProvider('gemini')}
                            className="px-2 py-1 rounded-full text-[10px] font-bold cursor-pointer"
                            style={{
                                background: activeProvider === 'gemini' ? 'var(--ui-on)' : 'transparent',
                                color: activeProvider === 'gemini' ? 'var(--ui-ink)' : 'var(--ui-dim)',
                            }}
                        >
                            Gemini
                        </button>
                        {colibriReady && (
                            <button
                                type="button"
                                onClick={() => switchProvider('colibri')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold cursor-pointer"
                                style={{
                                    background: activeProvider === 'colibri' ? 'var(--ui-on)' : 'transparent',
                                    color: activeProvider === 'colibri' ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                }}
                            >
                                <Cpu size={10} />
                                <span>Colibrì</span>
                            </button>
                        )}
                        {companionReady && (
                            <button
                                type="button"
                                onClick={() => switchProvider('companion')}
                                className="px-2 py-1 rounded-full text-[10px] font-bold cursor-pointer"
                                style={{
                                    background: activeProvider === 'companion' ? 'var(--ui-on)' : 'transparent',
                                    color: activeProvider === 'companion' ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                }}
                            >
                                LiteRT
                            </button>
                        )}
                    </div>

                    {voice.ttsSupported && (
                        <button
                            type="button"
                            onClick={() => {
                                const next = !voice.autoSpeak;
                                voice.setAutoSpeak(next);
                                if (!next) voice.stopSpeaking();
                            }}
                            className="p-1.5 rounded-full cursor-pointer"
                            style={{
                                background: voice.autoSpeak ? 'var(--ui-on)' : 'var(--ui-well)',
                                color: voice.autoSpeak ? 'var(--ui-accent-text)' : 'var(--ui-dim)',
                                border: '1px solid var(--ui-edge)',
                            }}
                            title={voice.autoSpeak ? tr('Auto-speak On') : tr('Auto-speak Off')}
                        >
                            {voice.autoSpeak ? <Volume2 size={13} /> : <VolumeX size={13} />}
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => setContextOpen(true)}
                        className="p-1.5 rounded-full cursor-pointer"
                        style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)', border: '1px solid var(--ui-edge)' }}
                        title={tr('Onyx Intelligence Context')}
                    >
                        <Info size={13} />
                    </button>
                </div>
            </div>

            {/* Robot Mirror Bar (Developer / Admin) */}
            {robot.canUse && robot.devices.length > 0 && (
                <div
                    className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px] shrink-0"
                    style={{ borderBottom: '1px solid var(--ui-edge)', background: 'var(--ui-well)' }}
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <Bot size={13} style={{ color: 'var(--ui-accent-text)' }} />
                        <select
                            value={robot.selectedId || ''}
                            onChange={(e) => robot.onSelect(e.target.value || null)}
                            className="bg-transparent text-xs font-semibold outline-none max-w-[130px] truncate"
                            style={{ color: 'var(--ui-ink)' }}
                            aria-label={tr('Select robot')}
                        >
                            <option value="">{tr('None')}</option>
                            {robot.devices.map((d) => (
                                <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                        </select>
                        {selectedRobot && (
                            <span
                                className="w-2 h-2 rounded-full"
                                style={{ background: selectedRobot.online ? '#22c55e' : '#ef4444' }}
                                title={selectedRobot.online ? 'Online' : 'Offline'}
                            />
                        )}
                    </div>

                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none" style={{ color: 'var(--ui-dim)' }}>
                        <span>{tr('Mirror')}</span>
                        <input
                            type="checkbox"
                            checked={mirror}
                            disabled={!selectedRobot || !selectedRobot.online}
                            onChange={(e) => setMirror(e.target.checked)}
                        />
                    </label>
                </div>
            )}

            {/* Message Feed */}
            <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
                {agent.messages.length === 0 && (
                    <div className="my-auto flex flex-col items-center text-center gap-3 py-4">
                        <Sparkles size={20} style={{ color: 'var(--ui-accent-text)' }} />
                        <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ui-ink)' }}>
                            {tr('Ask OnyxChan anything')}
                        </div>
                        <div className="flex flex-col gap-1.5 w-full max-w-xs">
                            {quickPrompts.map((p) => (
                                <button
                                    key={p}
                                    type="button"
                                    onClick={() => agent.send(p)}
                                    className="px-3 py-2 rounded-xl text-xs font-medium text-left cursor-pointer transition-colors"
                                    style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                                >
                                    {p}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                <AnimatePresence initial={false}>
                    {agent.messages.map((m) => {
                        const isUser = m.role === 'user';
                        const isTool = m.role === 'tool';
                        return (
                            <motion.div
                                key={m.id}
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.18 }}
                                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                            >
                                {isTool ? (
                                    <div className="max-w-[95%]">
                                        <RichAgentMessage
                                            message={m}
                                            onInspectTag={handleInspectTag}
                                            onFocusA2uiSurface={() => { setActiveStage('canvas'); onFocusStage?.('canvas'); }}
                                            onOpenPrintables={() => { setActiveStage('print'); onFocusStage?.('print'); }}
                                        />
                                    </div>
                                ) : (
                                    <div
                                        className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                                            isUser ? 'rounded-tr-sm' : 'rounded-tl-sm'
                                        }`}
                                        style={{
                                            background: isUser ? 'var(--ui-on)' : 'var(--ui-well)',
                                            border: `1px solid ${isUser ? 'var(--ui-edge-hi)' : 'var(--ui-edge)'}`,
                                            color: 'var(--ui-ink)',
                                        }}
                                    >
                                        <RichAgentMessage
                                            message={m}
                                            onInspectTag={handleInspectTag}
                                            onFocusA2uiSurface={() => { setActiveStage('canvas'); onFocusStage?.('canvas'); }}
                                            onOpenPrintables={() => { setActiveStage('print'); onFocusStage?.('print'); }}
                                        />
                                    </div>
                                )}
                            </motion.div>
                        );
                    })}
                </AnimatePresence>

                {agent.phase === 'thinking' && (
                    <div className="flex justify-start">
                        <div className="px-3.5 py-2.5 rounded-2xl rounded-tl-sm flex items-center gap-1.5" style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}>
                            <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--ui-accent)' }} />
                            <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--ui-accent)', animationDelay: '150ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--ui-accent)', animationDelay: '300ms' }} />
                        </div>
                    </div>
                )}

                {(agent.error || voice.voiceError) && (
                    <div className="p-2.5 rounded-xl text-xs font-semibold" style={{ background: 'rgba(239,68,68,0.12)', color: 'var(--ui-bad, #f87171)', border: '1px solid rgba(239,68,68,0.28)' }}>
                        {agent.error || voice.voiceError}
                    </div>
                )}

                {agent.pendingConfirm && (
                    <div className="p-3 rounded-xl flex flex-col gap-2.5" style={{ background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)' }}>
                        <div className="text-xs font-bold" style={{ color: 'var(--ui-ink)' }}>{agent.pendingConfirm.summary}</div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => agent.confirm(agent.pendingConfirm!.id, false)}
                                className="px-3 py-1 rounded-md text-xs font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)' }}
                            >
                                {tr('Decline')}
                            </button>
                            <button
                                type="button"
                                onClick={() => agent.confirm(agent.pendingConfirm!.id, true)}
                                className="px-3 py-1 rounded-md text-xs font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                            >
                                {tr('Approve')}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Collapsible Activity Log */}
            {agent.activity.length > 0 && (
                <div className="px-3 py-1 shrink-0" style={{ borderTop: '1px solid var(--ui-edge)', background: 'var(--ui-bar)' }}>
                    <details className="group">
                        <summary className="text-[10px] font-bold uppercase tracking-wider cursor-pointer list-none flex items-center gap-1.5 py-1" style={{ color: 'var(--ui-dim)' }}>
                            <ChevronRight size={12} className="group-open:rotate-90 transition-transform" />
                            <span>{tr('What I did')} ({agent.activity.length})</span>
                        </summary>
                        <div className="flex flex-col gap-1 pb-2 max-h-24 overflow-y-auto">
                            {[...agent.activity].reverse().slice(0, 6).map((act) => (
                                <div key={act.id} className="flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md" style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)' }}>
                                    {act.kind === 'tool' && <Wrench size={11} />}
                                    {act.kind === 'navigate' && <Map size={11} />}
                                    {act.kind === 'robot' && <Bot size={11} />}
                                    {act.kind === 'error' && <AlertTriangle size={11} className="text-red-400" />}
                                    <span className="flex-1 font-mono truncate">{act.label}</span>
                                    {act.ok ? <Check size={11} className="text-emerald-400" /> : <X size={11} className="text-rose-400" />}
                                </div>
                            ))}
                        </div>
                    </details>
                </div>
            )}

            {/* Composer */}
            <div className="p-2.5 shrink-0 flex items-end gap-2" style={{ borderTop: '1px solid var(--ui-edge)', background: 'var(--ui-bar)' }}>
                <button
                    type="button"
                    onClick={agent.reset}
                    title={tr('Reset conversation')}
                    aria-label={tr('Reset conversation')}
                    className="p-2 rounded-full cursor-pointer shrink-0"
                    style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)' }}
                >
                    <RotateCcw size={15} />
                </button>

                {voice.speechSupported && (
                    <button
                        type="button"
                        onClick={voice.toggleListening}
                        title={voice.isListening ? tr('Stop voice') : tr('Voice input')}
                        aria-label={voice.isListening ? tr('Stop voice') : tr('Voice input')}
                        className="p-2 rounded-full cursor-pointer shrink-0 transition-transform"
                        style={{
                            background: voice.isListening ? '#ef4444' : 'var(--ui-well)',
                            color: voice.isListening ? '#ffffff' : 'var(--ui-dim)',
                            transform: voice.isListening ? `scale(${1 + voice.micLevel * 0.18})` : undefined,
                        }}
                    >
                        {voice.isListening ? <MicOff size={15} /> : <Mic size={15} />}
                    </button>
                )}

                <textarea
                    ref={textareaRef}
                    value={text}
                    onChange={(e) => {
                        setText(e.target.value);
                        e.target.style.height = 'auto';
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 108)}px`;
                    }}
                    onKeyDown={handleKeyDown}
                    onCompositionStart={() => setIsComposing(true)}
                    onCompositionEnd={() => setIsComposing(false)}
                    placeholder={tr('Ask OnyxChan or describe a UI...')}
                    rows={1}
                    className="flex-1 rounded-xl px-3 py-2 text-[13px] resize-none outline-none min-h-[38px] max-h-[108px]"
                    style={{
                        background: 'var(--ui-well)',
                        border: '1px solid var(--ui-edge)',
                        color: 'var(--ui-ink)',
                    }}
                />

                {agent.busy ? (
                    <button
                        type="button"
                        onClick={agent.stop}
                        aria-label={tr('Stop')}
                        className="p-2.5 rounded-full cursor-pointer shrink-0"
                        style={{ background: 'rgba(239,68,68,0.2)', color: '#f87171', border: '1px solid rgba(239,68,68,0.35)' }}
                    >
                        <Square size={14} fill="currentColor" />
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={handleSend}
                        disabled={!text.trim()}
                        aria-label={tr('Send message')}
                        className="p-2.5 rounded-full cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-not-allowed"
                        style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                    >
                        <Send size={14} />
                    </button>
                )}
            </div>
        </div>
    );
};
