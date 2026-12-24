import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useAtomValue, useSetAtom } from 'jotai';
import { userAtom, activeViewAtom, sidebarStateAtom, themeAtom } from '../../lib/atoms';
import { isPrintCenterOpenAtom } from '../print/printState';
import { canSee } from '../../lib/navAccess';
import type { PastChatSession } from '../onyxAgent/agentHistory';
import { useOnyxAgentWiring } from '../onyxAgent/useOnyxAgentWiring';
import { useOnyxVoice } from '../onyxAgent/useOnyxVoice';
import { RichAgentMessage } from '../onyxAgent/components/RichAgentMessage';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { OnyxContextModal } from '../onyx/OnyxContextModal';
import { isColibriAvailable, isCompanionAvailable } from '../../lib/ai/providers';
import { getRoute, setRoute } from '../../lib/ai/routing';
import { AI_CONFIG_EVENT } from '../../lib/ai/providerKeys';
import type { StageSubTab } from '../a2ui/OnyxA2uiStage';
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
    Cpu,
    Sparkles,
    MessageSquare,
    SlidersHorizontal,
    LayoutDashboard,
    Store,
    Printer,
    Sliders,
    Archive,
    Search,
    Eye,
    Columns3,
    Terminal,
    LayoutGrid,
    Trash2,
    ArrowLeft,
    Clock,
    type LucideIcon,
} from 'lucide-react';
import {
    homeActiveStageAtom,
    homeInspectedIdsAtom,
    homeInspectedTitleAtom,
    type HomeStageTab,
} from './homeState';

const VoiceBeam = lazy(() => import('voice-glow').then((m) => ({ default: m.VoiceBeam })));

type ProviderChoice = 'gemini' | 'colibri' | 'companion';
export type CommandBarPanel = 'none' | 'chat' | 'activity' | 'tools';

export interface HomeCommandBarProps {
    agentWiring: ReturnType<typeof useOnyxAgentWiring>;
    voice: ReturnType<typeof useOnyxVoice>;
    text: string;
    onTextChange: (value: string) => void;
    draftInput?: string;
    onDraftConsumed?: () => void;
    onFocusStage?: (stage: HomeStageTab) => void;
    openPanel: CommandBarPanel;
    onOpenPanelChange: (panel: CommandBarPanel) => void;
    activeStage: HomeStageTab;
    onSelectStage: (stage: HomeStageTab) => void;
    a2uiSubTab: StageSubTab;
    onA2uiSubTabChange: (tab: StageSubTab) => void;
    stageBadges: { search?: number; viewer?: number; print?: number };
    showSplitToggle?: boolean;
    splitInspector?: boolean;
    onToggleSplit?: () => void;
    pastChats: PastChatSession[];
    onClearChat: () => void;
    onRestorePastChat: (session: PastChatSession) => void;
    onDeletePastChat: (sessionId: string) => void;
}

export const HomeCommandBar: React.FC<HomeCommandBarProps> = ({
    agentWiring,
    voice,
    text,
    onTextChange,
    draftInput,
    onDraftConsumed,
    onFocusStage,
    openPanel,
    onOpenPanelChange,
    activeStage,
    onSelectStage,
    a2uiSubTab,
    onA2uiSubTabChange,
    stageBadges,
    showSplitToggle,
    splitInspector,
    onToggleSplit,
    pastChats,
    onClearChat,
    onRestorePastChat,
    onDeletePastChat,
}) => {
    const { agent, robot, mirror, setMirror } = agentWiring;
    const user = useAtomValue(userAtom);
    const setActiveView = useSetAtom(activeViewAtom);
    const setSidebarState = useSetAtom(sidebarStateAtom);
    const setPrintCenterOpen = useSetAtom(isPrintCenterOpenAtom);
    const setInspectedIds = useSetAtom(homeInspectedIdsAtom);
    const setInspectedTitle = useSetAtom(homeInspectedTitleAtom);
    const setActiveStage = useSetAtom(homeActiveStageAtom);

    const wrapRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const lastSpokenIdRef = useRef<string | null>(null);

    const [isComposing, setIsComposing] = useState(false);
    const [contextOpen, setContextOpen] = useState(false);
    const theme = useAtomValue(themeAtom);
    const reducedMotion = useReducedMotion();
    // Stays mounted after the first use, so the glow can fade out.
    const [voiceBeamUsed, setVoiceBeamUsed] = useState(false);
    if (voice.isListening && !voiceBeamUsed) setVoiceBeamUsed(true);
    const [chatTab, setChatTab] = useState<'past' | 'current'>(() => (pastChats.length > 0 ? 'past' : 'current'));
    const [viewingSessionId, setViewingSessionId] = useState<string | null>(null);
    const [colibriReady, setColibriReady] = useState(false);
    const [companionReady, setCompanionReady] = useState(false);
    const [activeProvider, setActiveProvider] = useState<ProviderChoice>(() => {
        const p = getRoute('chat').provider;
        return p === 'colibri' || p === 'companion' ? p : 'gemini';
    });

    useEffect(() => {
        if (draftInput && draftInput.trim()) {
            onTextChange(draftInput);
            onDraftConsumed?.();
            textareaRef.current?.focus();
        }
    }, [draftInput, onDraftConsumed, onTextChange]);

    useEffect(() => {
        if (openPanel === 'chat') {
            setChatTab(pastChats.length > 0 ? 'past' : 'current');
            setViewingSessionId(null);
        }
    }, [openPanel, pastChats.length]);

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

    useEffect(() => {
        if (!voice.autoSpeak || agent.phase !== 'idle') return;
        const lastModel = [...agent.messages].reverse().find((m) => m.role === 'model' && m.text.trim());
        if (lastModel && lastModel.id !== lastSpokenIdRef.current) {
            lastSpokenIdRef.current = lastModel.id;
            voice.speak(lastModel.text);
        }
    }, [agent.messages, agent.phase, voice.autoSpeak, voice.speak]);

    useEffect(() => {
        if (openPanel === 'chat' && chatTab === 'current' && scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [openPanel, chatTab, agent.messages, agent.phase]);

    useEffect(() => {
        if (openPanel === 'none') return;
        const onPointerDown = (e: PointerEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
                onOpenPanelChange('none');
            }
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onOpenPanelChange('none');
        };
        window.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [openPanel, onOpenPanelChange]);

    const switchProvider = (next: ProviderChoice) => {
        setActiveProvider(next);
        if (next === 'gemini') setRoute('chat', { provider: 'gemini', model: 'gemini-4-hydrogen' });
        else if (next === 'colibri') setRoute('chat', { provider: 'colibri', model: 'auto' });
        else setRoute('chat', { provider: 'companion' });
    };

    const handleSend = () => {
        if (text.trim() && !agent.busy) {
            if (activeStage !== 'canvas') {
                onSelectStage('canvas');
            }
            voice.cancelListening();   // or the recogniser sends the same words again when it ends
            agent.send(text);
            onTextChange('');
            if (textareaRef.current) textareaRef.current.style.height = 'auto';
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey && !isComposing) {
            e.preventDefault();
            handleSend();
        }
    };

    const togglePanel = (target: Exclude<CommandBarPanel, 'none'>) => {
        onOpenPanelChange(openPanel === target ? 'none' : target);
    };

    const handleChatButtonClick = () => {
        if (activeStage !== 'canvas') {
            onSelectStage('canvas');
            onOpenPanelChange('none');
            return;
        }
        togglePanel('chat');
    };

    const handleModeClick = (mode: Exclude<HomeStageTab, 'canvas'>) => {
        onOpenPanelChange('none');
        onSelectStage(activeStage === mode ? 'canvas' : mode);
    };

    const navigateTo = (view: any) => {
        onOpenPanelChange('none');
        setActiveView(view);
        if (typeof window !== 'undefined' && window.innerWidth <= 768) {
            setSidebarState('hidden');
        }
    };

    const handleInspectTag = (tagId: string) => {
        setInspectedIds([tagId]);
        setInspectedTitle(tagId);
        setActiveStage('viewer');
        onFocusStage?.('viewer');
        onOpenPanelChange('none');
    };

    const role = user?.role || 'Client';
    const isFinanceRole = ['Developer', 'Admin', 'ClientBoss', 'ClientAccounting'].includes(role);
    const isAdminRole = ['Developer', 'Admin'].includes(role);

    const quickPrompts = [
        tr('Book 826 Lamps'),
        tr('Ribbon Labels PDF'),
        ...(isFinanceRole ? [tr('Payments')] : []),
        ...(isAdminRole ? [tr('Crates')] : []),
    ];

    const secondaryTools: Array<{ id: string; label: string; icon: LucideIcon; visible: boolean; onClick: () => void }> = [
        { id: 'dashboard', label: tr('Dashboard'), icon: LayoutDashboard, visible: canSee(role, 'dashboard'), onClick: () => navigateTo('dashboard') },
        { id: 'showroom', label: tr('Showroom'), icon: Store, visible: canSee(role, 'showroom'), onClick: () => navigateTo('showroom') },
        { id: 'print', label: tr('Print Center'), icon: Printer, visible: canSee(role, 'inventory'), onClick: () => { onOpenPanelChange('none'); setPrintCenterOpen(true); } },
        { id: 'control', label: tr('Control'), icon: Sliders, visible: canSee(role, 'control'), onClick: () => navigateTo('control') },
        { id: 'archived', label: tr('Archived'), icon: Archive, visible: canSee(role, 'archived'), onClick: () => navigateTo('workbook') },
        { id: 'devices', label: tr('Devices'), icon: Cpu, visible: canSee(role, 'devices'), onClick: () => navigateTo('devices') },
    ].filter((item) => item.visible);

    const selectedRobot = robot.selectedId ? robot.devices.find((d) => d.id === robot.selectedId) : null;
    const messageCount = agent.messages.filter((m) => m.role !== 'tool').length;
    const hasCurrentWork = messageCount > 0 || agent.activity.length > 0;
    const viewedSession = viewingSessionId ? pastChats.find((s) => s.id === viewingSessionId) || null : null;

    return (
        <div ref={wrapRef} className="onyx-cmdbar-wrap">
            <OnyxContextModal isOpen={contextOpen} onClose={() => setContextOpen(false)} />

            {/* Deployable Upward Popover */}
            <AnimatePresence>
                {openPanel !== 'none' && (
                    <motion.div
                        key={openPanel}
                        initial={{ opacity: 0, y: 10, scale: 0.99 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.99 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="onyx-cmdbar-popover"
                        role="dialog"
                        aria-label={
                            openPanel === 'chat'
                                ? tr('Chat')
                                : openPanel === 'activity'
                                ? tr('What I did')
                                : tr('Tools')
                        }
                    >
                        <div className="onyx-cmdbar-popover-head">
                            <div className="flex items-center gap-2 text-xs font-bold min-w-0" style={{ color: 'var(--ui-ink)' }}>
                                {openPanel === 'chat' && (
                                    <div className="flex items-center gap-1 rounded-full p-0.5" style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}>
                                        <button
                                            type="button"
                                            onClick={() => { setChatTab('past'); setViewingSessionId(null); }}
                                            className="px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer"
                                            style={{
                                                background: chatTab === 'past' ? 'var(--ui-on)' : 'transparent',
                                                color: chatTab === 'past' ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                            }}
                                        >
                                            {tr('Past Chats')} ({pastChats.length})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => { setChatTab('current'); setViewingSessionId(null); }}
                                            className="px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer"
                                            style={{
                                                background: chatTab === 'current' ? 'var(--ui-on)' : 'transparent',
                                                color: chatTab === 'current' ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                            }}
                                        >
                                            {tr('Current')} ({messageCount})
                                        </button>
                                    </div>
                                )}
                                {openPanel === 'activity' && (
                                    <>
                                        <Wrench size={13} style={{ color: 'var(--ui-accent-text)' }} />
                                        <span>{tr('What I did')} ({agent.activity.length})</span>
                                    </>
                                )}
                                {openPanel === 'tools' && (
                                    <>
                                        <SlidersHorizontal size={13} style={{ color: 'var(--ui-accent-text)' }} />
                                        <span>{tr('Tools')}</span>
                                    </>
                                )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                                {openPanel === 'chat' && hasCurrentWork && (
                                    <button
                                        type="button"
                                        onClick={onClearChat}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                                        style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)', border: '1px solid var(--ui-edge)' }}
                                    >
                                        <RotateCcw size={11} />
                                        <span>{tr('Clear chat')}</span>
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => onOpenPanelChange('none')}
                                    className="p-1 rounded-full cursor-pointer"
                                    style={{ color: 'var(--ui-dim)', background: 'var(--ui-well)' }}
                                    aria-label={tr('Close')}
                                >
                                    <X size={13} />
                                </button>
                            </div>
                        </div>

                        <div ref={openPanel === 'chat' ? scrollRef : undefined} className="onyx-cmdbar-popover-body">
                            {openPanel === 'chat' && chatTab === 'past' && (
                                viewedSession ? (
                                    <div className="flex flex-col gap-3">
                                        <div className="flex items-center justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--ui-edge)' }}>
                                            <button
                                                type="button"
                                                onClick={() => setViewingSessionId(null)}
                                                className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                                                style={{ color: 'var(--ui-dim)' }}
                                            >
                                                <ArrowLeft size={12} />
                                                <span>{tr('Back')}</span>
                                            </button>
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => onRestorePastChat(viewedSession)}
                                                    className="px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer"
                                                    style={{ background: 'var(--ui-on)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge-hi)' }}
                                                >
                                                    {tr('Restore')}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        onDeletePastChat(viewedSession.id);
                                                        setViewingSessionId(null);
                                                    }}
                                                    className="p-1.5 rounded-full cursor-pointer"
                                                    style={{ color: 'var(--ui-dim)', background: 'var(--ui-well)' }}
                                                    title={tr('Delete')}
                                                >
                                                    <Trash2 size={12} />
                                                </button>
                                            </div>
                                        </div>

                                        {viewedSession.messages
                                            .filter((m) => m.role !== 'tool')
                                            .map((m) => (
                                                <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                                    <div
                                                        className="max-w-[90%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed"
                                                        style={{
                                                            background: m.role === 'user' ? 'var(--ui-on)' : 'var(--ui-well)',
                                                            border: `1px solid ${m.role === 'user' ? 'var(--ui-edge-hi)' : 'var(--ui-edge)'}`,
                                                            color: 'var(--ui-ink)',
                                                        }}
                                                    >
                                                        <RichAgentMessage
                                                            message={m}
                                                            onInspectTag={handleInspectTag}
                                                            onFocusA2uiSurface={() => {
                                                                setActiveStage('canvas');
                                                                onFocusStage?.('canvas');
                                                                onOpenPanelChange('none');
                                                            }}
                                                            onOpenPrintables={() => {
                                                                setActiveStage('print');
                                                                onFocusStage?.('print');
                                                                onOpenPanelChange('none');
                                                            }}
                                                        />
                                                    </div>
                                                </div>
                                            ))}
                                    </div>
                                ) : pastChats.length === 0 ? (
                                    <div className="text-xs py-3 text-center" style={{ color: 'var(--ui-dim)' }}>
                                        {tr('No past chats yet')}
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-1.5">
                                        {pastChats.map((s) => {
                                            const turnCount = s.messages.filter((m) => m.role !== 'tool').length;
                                            return (
                                                <div
                                                    key={s.id}
                                                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl"
                                                    style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => setViewingSessionId(s.id)}
                                                        className="flex-1 min-w-0 text-left cursor-pointer"
                                                    >
                                                        <div className="text-xs font-semibold truncate" style={{ color: 'var(--ui-ink)' }}>
                                                            {s.title}
                                                        </div>
                                                        <div className="flex items-center gap-2 text-[10px]" style={{ color: 'var(--ui-dim)' }}>
                                                            <span className="inline-flex items-center gap-1">
                                                                <Clock size={10} />
                                                                {new Date(s.updatedAt).toLocaleString()}
                                                            </span>
                                                            <span>· {turnCount} msgs</span>
                                                        </div>
                                                    </button>
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => onRestorePastChat(s)}
                                                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                                                            style={{ background: 'var(--ui-on)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                                                        >
                                                            {tr('Restore')}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeletePastChat(s.id)}
                                                            className="p-1.5 rounded-full cursor-pointer"
                                                            style={{ color: 'var(--ui-dim)' }}
                                                            title={tr('Delete')}
                                                        >
                                                            <Trash2 size={12} />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )
                            )}

                            {openPanel === 'chat' && chatTab === 'current' && (
                                <div className="flex flex-col gap-3">
                                    {agent.messages.length === 0 ? (
                                        <div className="flex flex-wrap justify-center gap-1.5 py-2">
                                            {quickPrompts.map((p) => (
                                                <button
                                                    key={p}
                                                    type="button"
                                                    onClick={() => {
                                                        onOpenPanelChange('none');
                                                        agent.send(p);
                                                    }}
                                                    className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
                                                    style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                                                >
                                                    {p}
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        agent.messages.map((m) => {
                                            const isUser = m.role === 'user';
                                            const isTool = m.role === 'tool';
                                            return (
                                                <div key={m.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                                                    {isTool ? (
                                                        <div className="max-w-[95%]">
                                                            <RichAgentMessage
                                                                message={m}
                                                                onInspectTag={handleInspectTag}
                                                                onFocusA2uiSurface={() => {
                                                                    setActiveStage('canvas');
                                                                    onFocusStage?.('canvas');
                                                                    onOpenPanelChange('none');
                                                                }}
                                                                onOpenPrintables={() => {
                                                                    setActiveStage('print');
                                                                    onFocusStage?.('print');
                                                                    onOpenPanelChange('none');
                                                                }}
                                                            />
                                                        </div>
                                                    ) : (
                                                        <div
                                                            className={`max-w-[90%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${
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
                                                                onFocusA2uiSurface={() => {
                                                                    setActiveStage('canvas');
                                                                    onFocusStage?.('canvas');
                                                                    onOpenPanelChange('none');
                                                                }}
                                                                onOpenPrintables={() => {
                                                                    setActiveStage('print');
                                                                    onFocusStage?.('print');
                                                                    onOpenPanelChange('none');
                                                                }}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            )}

                            {openPanel === 'activity' && (
                                <div className="flex flex-col gap-1.5">
                                    {agent.activity.length === 0 ? (
                                        <div className="flex flex-wrap gap-1.5 py-1">
                                            {quickPrompts.map((p) => (
                                                <button
                                                    key={p}
                                                    type="button"
                                                    onClick={() => {
                                                        onOpenPanelChange('none');
                                                        agent.send(p);
                                                    }}
                                                    className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
                                                    style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                                                >
                                                    {p}
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        [...agent.activity].reverse().map((act) => (
                                            <div
                                                key={act.id}
                                                className="flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-xl"
                                                style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)', border: '1px solid var(--ui-edge)' }}
                                            >
                                                {act.kind === 'tool' && <Wrench size={12} />}
                                                {act.kind === 'navigate' && <Map size={12} />}
                                                {act.kind === 'robot' && <Bot size={12} />}
                                                {act.kind === 'error' && <AlertTriangle size={12} className="text-red-400" />}
                                                <span className="flex-1 font-mono truncate" style={{ color: 'var(--ui-ink)' }}>{act.label}</span>
                                                {act.ok ? <Check size={12} className="text-emerald-400" /> : <X size={12} className="text-rose-400" />}
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {openPanel === 'tools' && (
                                <div className="flex flex-col gap-3">
                                    {/* AI Provider & Voice Row */}
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <div className="flex items-center gap-1 rounded-full p-0.5" style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}>
                                            <button
                                                type="button"
                                                onClick={() => switchProvider('gemini')}
                                                className="px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer"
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
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer"
                                                    style={{
                                                        background: activeProvider === 'colibri' ? 'var(--ui-on)' : 'transparent',
                                                        color: activeProvider === 'colibri' ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                                    }}
                                                >
                                                    <Cpu size={11} />
                                                    <span>Colibrì</span>
                                                </button>
                                            )}
                                            {companionReady && (
                                                <button
                                                    type="button"
                                                    onClick={() => switchProvider('companion')}
                                                    className="px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer"
                                                    style={{
                                                        background: activeProvider === 'companion' ? 'var(--ui-on)' : 'transparent',
                                                        color: activeProvider === 'companion' ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                                    }}
                                                >
                                                    LiteRT
                                                </button>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            {voice.ttsSupported && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const next = !voice.autoSpeak;
                                                        voice.setAutoSpeak(next);
                                                        if (!next) voice.stopSpeaking();
                                                    }}
                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                                                    style={{
                                                        background: voice.autoSpeak ? 'var(--ui-on)' : 'var(--ui-well)',
                                                        color: voice.autoSpeak ? 'var(--ui-accent-text)' : 'var(--ui-dim)',
                                                        border: '1px solid var(--ui-edge)',
                                                    }}
                                                >
                                                    {voice.autoSpeak ? <Volume2 size={12} /> : <VolumeX size={12} />}
                                                    <span>{voice.autoSpeak ? tr('Auto-speak On') : tr('Auto-speak Off')}</span>
                                                </button>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => setContextOpen(true)}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                                                style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                                            >
                                                <Info size={12} style={{ color: 'var(--ui-accent-text)' }} />
                                                <span>{tr('Onyx Intelligence Context')}</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={onClearChat}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                                                style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)', border: '1px solid var(--ui-edge)' }}
                                            >
                                                <RotateCcw size={12} />
                                                <span>{tr('Clear chat')}</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* A2UI Inspector Switcher */}
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        {([
                                            { id: 'live', label: tr('Live'), icon: Sparkles },
                                            { id: 'catalog', label: tr('Catalog'), icon: LayoutGrid },
                                            { id: 'wire', label: tr('Wire'), icon: Terminal },
                                        ] as const).map((tab) => {
                                            const IconComp = tab.icon;
                                            const active = activeStage === 'canvas' && a2uiSubTab === tab.id;
                                            return (
                                                <button
                                                    key={tab.id}
                                                    type="button"
                                                    onClick={() => {
                                                        onA2uiSubTabChange(tab.id);
                                                        onSelectStage('canvas');
                                                        onOpenPanelChange('none');
                                                    }}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                                                    style={{
                                                        background: active ? 'var(--ui-on)' : 'var(--ui-well)',
                                                        color: active ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                                        border: `1px solid ${active ? 'var(--ui-edge-hi)' : 'var(--ui-edge)'}`,
                                                    }}
                                                >
                                                    <IconComp size={12} />
                                                    <span>{tab.label}</span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* Robot Mirror Bar (Developer / Admin) */}
                                    {robot.canUse && robot.devices.length > 0 && (
                                        <div
                                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs"
                                            style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                <Bot size={14} style={{ color: 'var(--ui-accent-text)' }} />
                                                <select
                                                    value={robot.selectedId || ''}
                                                    onChange={(e) => robot.onSelect(e.target.value || null)}
                                                    className="bg-transparent text-xs font-semibold outline-none max-w-[160px] truncate"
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

                                    {/* Secondary Studio Destinations (role-gated, Viewer excluded) */}
                                    {secondaryTools.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {secondaryTools.map((sc) => {
                                                const IconComp = sc.icon;
                                                return (
                                                    <button
                                                        key={sc.id}
                                                        type="button"
                                                        onClick={sc.onClick}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                                                        style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                                                    >
                                                        <IconComp size={13} style={{ color: 'var(--ui-accent-text)' }} />
                                                        <span>{sc.label}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Inline Pending Confirmation Strip */}
            {agent.pendingConfirm && (
                <div
                    className="mb-2 px-3 py-2 rounded-2xl flex items-center justify-between gap-3 flex-wrap"
                    style={{ background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.38)' }}
                >
                    <div className="text-xs font-bold" style={{ color: 'var(--ui-ink)' }}>{agent.pendingConfirm.summary}</div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => agent.confirm(agent.pendingConfirm!.id, false)}
                            className="min-h-11 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer"
                            style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)' }}
                        >
                            {tr('Decline')}
                        </button>
                        <button
                            type="button"
                            onClick={() => agent.confirm(agent.pendingConfirm!.id, true)}
                            className="min-h-11 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer"
                            style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                        >
                            {tr('Approve')}
                        </button>
                    </div>
                </div>
            )}

            {/* Inline Error Banner */}
            {(agent.error || voice.voiceError) && (
                <div
                    role="alert"
                    className="mb-2 px-3 py-1.5 rounded-xl text-xs font-semibold break-words whitespace-pre-line max-h-[30vh] overflow-y-auto"
                    style={{ background: 'rgba(239,68,68,0.12)', color: 'var(--ui-bad, #f87171)', border: '1px solid rgba(239,68,68,0.28)' }}
                >
                    {[agent.error, voice.voiceError].filter(Boolean).join(' ')}
                </div>
            )}

            {/* Two-Tier Liquid Glass Composer: Row 1 Button Bar ON TOP of Row 2 LARGE Input */}
            <div className="onyx-cmdbar-dock">
                {/* voice-glow (Libraries.dev, MIT): moves with the voice, also under reduced motion, so not mounted then. */}
                {voiceBeamUsed && !reducedMotion && (
                    <ErrorBoundary fallback={null}>
                        <Suspense fallback={null}>
                            <VoiceBeam
                                aria-hidden
                                className="onyx-cmdbar-voice"
                                active={voice.isListening}
                                level={voice.getMicLevel}
                                colorVariant="mono"
                                theme={theme === 'aqua' ? 'light' : 'dark'}
                                idle={0.08}
                                distortion={0}
                                borderRadius={19}
                            >
                                <div style={{ height: '100%' }} />
                            </VoiceBeam>
                        </Suspense>
                    </ErrorBoundary>
                )}
                <div className="onyx-cmdbar-bar">
                    <div className="onyx-cmdbar-bar-group">
                        <button
                            type="button"
                            onClick={handleChatButtonClick}
                            className={`onyx-cmdbar-pill ${openPanel === 'chat' ? 'is-open' : ''}`}
                            aria-expanded={openPanel === 'chat'}
                        >
                            <MessageSquare size={13} />
                            <span>{tr('Chat')}</span>
                            {pastChats.length > 0 && <span className="onyx-home-badge">{pastChats.length}</span>}
                        </button>

                        <button
                            type="button"
                            onClick={() => togglePanel('activity')}
                            className={`onyx-cmdbar-pill ${openPanel === 'activity' ? 'is-open' : ''}`}
                            aria-expanded={openPanel === 'activity'}
                        >
                            <Wrench size={13} />
                            <span>{tr('What I did')}</span>
                            {(agent.activity.length > 0 || agent.busy) && (
                                <span className="onyx-home-badge">{agent.activity.length}</span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => togglePanel('tools')}
                            className={`onyx-cmdbar-pill ${openPanel === 'tools' ? 'is-open' : ''}`}
                            aria-expanded={openPanel === 'tools'}
                        >
                            <SlidersHorizontal size={13} />
                            <span>{tr('Tools')}</span>
                        </button>

                        {hasCurrentWork && (
                            <button
                                type="button"
                                onClick={onClearChat}
                                className="onyx-cmdbar-pill"
                                title={tr('Clear chat')}
                                aria-label={tr('Clear chat')}
                            >
                                <RotateCcw size={12} />
                                <span className="hidden sm:inline">{tr('Clear chat')}</span>
                            </button>
                        )}
                    </div>

                    <div className="onyx-cmdbar-bar-group">
                        <button
                            type="button"
                            onClick={() => handleModeClick('search')}
                            className={`onyx-cmdbar-pill ${activeStage === 'search' ? 'is-open' : ''}`}
                            aria-pressed={activeStage === 'search'}
                            aria-label={tr('Search')}
                        >
                            <Search size={12} />
                            <span className="hidden sm:inline">{tr('Search')}</span>
                            {stageBadges.search ? <span className="onyx-home-badge">{stageBadges.search}</span> : null}
                        </button>

                        <button
                            type="button"
                            onClick={() => handleModeClick('viewer')}
                            className={`onyx-cmdbar-pill ${activeStage === 'viewer' ? 'is-open' : ''}`}
                            aria-pressed={activeStage === 'viewer'}
                            aria-label={tr('Item Viewer')}
                        >
                            <Eye size={12} />
                            <span className="hidden sm:inline">{tr('Item Viewer')}</span>
                            {stageBadges.viewer ? <span className="onyx-home-badge">{stageBadges.viewer}</span> : null}
                        </button>

                        <button
                            type="button"
                            onClick={() => handleModeClick('print')}
                            className={`onyx-cmdbar-pill ${activeStage === 'print' ? 'is-open' : ''}`}
                            aria-pressed={activeStage === 'print'}
                            aria-label={tr('Print')}
                        >
                            <Printer size={12} />
                            <span className="hidden sm:inline">{tr('Print')}</span>
                            {stageBadges.print ? <span className="onyx-home-badge">{stageBadges.print}</span> : null}
                        </button>

                        {showSplitToggle && onToggleSplit && (
                            <button
                                type="button"
                                onClick={onToggleSplit}
                                className={`onyx-cmdbar-pill ${splitInspector ? 'is-open' : ''}`}
                                title={tr('Toggle 3-pane Item Inspector')}
                            >
                                <Columns3 size={12} />
                                <span className="hidden md:inline">{tr('Split')}</span>
                            </button>
                        )}

                        {activeProvider !== 'gemini' && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ color: 'var(--ui-accent-text)', background: 'var(--ui-well)' }}>
                                {activeProvider === 'colibri' ? 'Colibrì' : 'LiteRT'}
                            </span>
                        )}

                        {voice.speechSupported && (
                            <button
                                type="button"
                                onClick={voice.toggleListening}
                                title={voice.isListening ? tr('Stop voice') : tr('Voice input')}
                                aria-label={voice.isListening ? tr('Stop voice') : tr('Voice input')}
                                className="onyx-cmdbar-icon-btn"
                                style={{
                                    background: voice.isListening ? '#ef4444' : 'var(--ui-well)',
                                    color: voice.isListening ? '#ffffff' : 'var(--ui-dim)',
                                }}
                            >
                                {voice.isListening ? <MicOff size={14} /> : <Mic size={14} />}
                            </button>
                        )}
                    </div>
                </div>

                <div className="onyx-cmdbar-input-row">
                    <textarea
                        ref={textareaRef}
                        value={text}
                        onChange={(e) => {
                            voice.cancelListening();   // typing takes over, so the next result cannot overwrite it
                            onTextChange(e.target.value);
                            e.target.style.height = 'auto';
                            e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
                        }}
                        onKeyDown={handleKeyDown}
                        onCompositionStart={() => setIsComposing(true)}
                        onCompositionEnd={() => setIsComposing(false)}
                        placeholder={tr('Ask OnyxChan or describe a live UI...')}
                        rows={2}
                        className="onyx-cmdbar-textarea"
                    />

                    {agent.busy ? (
                        <button
                            type="button"
                            onClick={agent.stop}
                            aria-label={tr('Stop')}
                            className="onyx-cmdbar-send"
                            style={{ background: 'rgba(239,68,68,0.2)', color: '#f87171', border: '1px solid rgba(239,68,68,0.35)' }}
                        >
                            <Square size={15} fill="currentColor" />
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={handleSend}
                            disabled={!text.trim()}
                            aria-label={tr('Send message')}
                            className="onyx-cmdbar-send disabled:opacity-35 disabled:cursor-not-allowed"
                            style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                        >
                            <Send size={15} />
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};
