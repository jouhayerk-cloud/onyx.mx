import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import ReactMarkdown from 'react-markdown';
import {
    A2uiSurface,
    MarkdownComponentContext,
    type MarkdownComponentProps,
} from '@a2ui/react';
import {
    MessageProcessor,
    RELAXED_VALIDATION,
    type ActionPayload,
    type ProcessableMessage,
    type SurfaceModel,
} from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import {
    onyxCatalog,
    ONYX_CATALOG_META,
} from './onyxCatalog';
import {
    a2uiActiveSurfaceIdAtom,
    a2uiPendingBatchesAtom,
    a2uiSurfaceMetasAtom,
    a2uiWireLogAtom,
    appendWireLog,
    buildCatalogShowcaseMessages,
    buildWelcomeOverviewMessages,
} from './a2uiEngine';
import { OnyxA2uiActionProvider } from './a2uiContext';
import type { OnyxA2uiAction, A2uiSurfaceMeta } from './types';
import type { useOnyxAgentWiring } from '../onyxAgent/useOnyxAgentWiring';
import type { useOnyxVoice } from '../onyxAgent/useOnyxVoice';
import type { Message } from '../onyxAgent/useOnyxAgent';
import { RichAgentMessage } from '../onyxAgent/components/RichAgentMessage';
import { ChanMascotSprite, type Area } from '../welcome/ChanMascotSprite';
import { HomeLauncherDock } from '../home/HomeLauncherDock';
import { homeResetCanvasNonceAtom } from '../home/homeState';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { tr } from '../../lib/i18n';
import {
    Sparkles,
    RotateCcw,
    X,
    Pin,
    PinOff,
    Terminal,
    LayoutGrid,
    Trash2,
    ArrowLeft,
} from 'lucide-react';
import './a2ui.css';

const OnyxMarkdown: React.FC<MarkdownComponentProps> = ({ markdown }) => (
    <ReactMarkdown>{markdown}</ReactMarkdown>
);

export type StageSubTab = 'live' | 'catalog' | 'wire';

export interface OnyxA2uiStageProps {
    role: string;
    greeting: string;
    displayName: string;
    overviewStats: {
        totalItems: number;
        totalUnits: number;
        vendorCount: number;
        season: string;
        stagedPrintCount: number;
    };
    topVendors: Array<{ code: string; name: string; count: number }>;
    sampleItemId?: string;
    agent: ReturnType<typeof useOnyxAgentWiring>['agent'];
    voice: ReturnType<typeof useOnyxVoice>;
    subTab: StageSubTab;
    onSubTabChange: (tab: StageSubTab) => void;
    onAction: (action: OnyxA2uiAction) => void;
    onSelectVendorInHome: (vendor: string) => void;
    onInspectTag: (tagId: string) => void;
    onOpenPrintables: () => void;
}

type TimelineEntry =
    | { kind: 'message'; id: string; timestamp: number; message: Message }
    | { kind: 'surface'; id: string; timestamp: number; surface: SurfaceModel<any>; meta?: A2uiSurfaceMeta };

export const OnyxA2uiStage: React.FC<OnyxA2uiStageProps> = ({
    role,
    greeting,
    displayName,
    overviewStats,
    topVendors,
    sampleItemId,
    agent,
    voice,
    subTab,
    onSubTabChange,
    onAction,
    onSelectVendorInHome,
    onInspectTag,
    onOpenPrintables,
}) => {
    const [surfaceMetas, setSurfaceMetas] = useAtom(a2uiSurfaceMetasAtom);
    const [activeSurfaceId, setActiveSurfaceId] = useAtom(a2uiActiveSurfaceIdAtom);
    const [pendingBatches, setPendingBatches] = useAtom(a2uiPendingBatchesAtom);
    const [wireLog, setWireLog] = useAtom(a2uiWireLogAtom);
    const setWireLogDirect = useSetAtom(a2uiWireLogAtom);
    const resetCanvasNonce = useAtomValue(homeResetCanvasNonceAtom);

    const [focusedArea, setFocusedArea] = useState<Area | null>(null);
    const [readText, setReadText] = useState('');

    const streamRef = useRef<HTMLDivElement>(null);
    const onActionRef = useRef(onAction);
    onActionRef.current = onAction;
    const prevStreamCountRef = useRef(0);

    const handleProcessorAction = useCallback((action: ActionPayload) => {
        setWireLogDirect((prev) =>
            appendWireLog(prev, {
                direction: 'out',
                surfaceId: action.surfaceId,
                summary: `action: ${action.name}`,
                payload: action,
            })
        );

        const ctx = action.context || {};
        switch (action.name) {
            case 'inspect_item':
                if (ctx.itemId) onActionRef.current({ type: 'inspect_item', itemId: String(ctx.itemId) });
                break;
            case 'stage_print':
                onActionRef.current({
                    type: 'stage_print',
                    itemIds: Array.isArray(ctx.itemIds) ? ctx.itemIds.map(String) : [],
                    format: ctx.format ? String(ctx.format) : undefined,
                    title: ctx.title ? String(ctx.title) : undefined,
                });
                break;
            case 'filter_vendor':
                if (ctx.vendor) onActionRef.current({ type: 'filter_vendor', vendor: String(ctx.vendor) });
                break;
            case 'navigate_view':
                if (ctx.view) onActionRef.current({ type: 'navigate_view', view: String(ctx.view) });
                break;
            default: {
                const promptText = action.userMessage || (ctx.prompt ? String(ctx.prompt) : `Handle A2UI action "${action.name}" (${JSON.stringify(ctx)})`);
                onActionRef.current({ type: 'send_prompt', prompt: promptText });
                break;
            }
        }
    }, [setWireLogDirect]);

    const [processor] = useState(() => {
        return new MessageProcessor(
            [basicCatalog as any, onyxCatalog as any],
            handleProcessorAction,
            { version: 'v1.0', validationConfig: RELAXED_VALIDATION, reportErrorsOnly: true }
        );
    });

    const [catalogProcessor] = useState(() => {
        return new MessageProcessor(
            [basicCatalog as any, onyxCatalog as any],
            handleProcessorAction,
            { version: 'v1.0', validationConfig: RELAXED_VALIDATION, reportErrorsOnly: true }
        );
    });

    const [surfaces, setSurfaces] = useState<SurfaceModel<any>[]>(() =>
        Array.from(processor.model.surfacesMap.values())
    );
    const [catalogSurfaces, setCatalogSurfaces] = useState<SurfaceModel<any>[]>(() =>
        Array.from(catalogProcessor.model.surfacesMap.values())
    );
    const [dataModelRev, setDataModelRev] = useState(0);

    useEffect(() => {
        const syncLive = () => {
            setSurfaces(Array.from(processor.model.surfacesMap.values()));
            setDataModelRev((r) => r + 1);
        };
        const cSub = processor.onSurfaceCreated(syncLive);
        const dSub = processor.onSurfaceDeleted(syncLive);

        const syncCat = () => setCatalogSurfaces(Array.from(catalogProcessor.model.surfacesMap.values()));
        const ccSub = catalogProcessor.onSurfaceCreated(syncCat);
        const cdSub = catalogProcessor.onSurfaceDeleted(syncCat);

        return () => {
            cSub.unsubscribe();
            dSub.unsubscribe();
            ccSub.unsubscribe();
            cdSub.unsubscribe();
        };
    }, [processor, catalogProcessor]);

    const seedOverview = useCallback(() => {
        const messages = buildWelcomeOverviewMessages(overviewStats, topVendors, role);
        const errors = processor.processMessagesWithErrors(messages as any);
        if (errors.length > 0) {
            console.warn('[a2ui] overview validation warnings:', errors);
        }
        setSurfaces(Array.from(processor.model.surfacesMap.values()));
        setSurfaceMetas((prev) => {
            const exists = prev.some((m) => m.surfaceId === 'home-overview');
            if (exists) return prev;
            return [{ surfaceId: 'home-overview', title: tr('Overview'), createdAt: Date.now(), source: 'system', pinned: true }, ...prev];
        });
        setWireLogDirect((prev) =>
            appendWireLog(prev, {
                direction: 'in',
                surfaceId: 'home-overview',
                summary: `overview (${messages.length} msgs)`,
                payload: messages,
            })
        );
        setDataModelRev((r) => r + 1);
    }, [overviewStats, topVendors, role, processor, setSurfaceMetas, setWireLogDirect]);

    useEffect(() => {
        seedOverview();
    }, [seedOverview]);

    useEffect(() => {
        const msgs = buildCatalogShowcaseMessages(sampleItemId, topVendors, role);
        catalogProcessor.processMessagesWithErrors(msgs as any);
        setCatalogSurfaces(Array.from(catalogProcessor.model.surfacesMap.values()));
    }, [catalogProcessor, sampleItemId, topVendors, role]);

    useEffect(() => {
        if (pendingBatches.length === 0) return;
        const batchQueue = [...pendingBatches];
        setPendingBatches([]);

        for (const batch of batchQueue) {
            const errors = processor.processMessagesWithErrors(batch.messages as any);
            setWireLogDirect((prev) =>
                appendWireLog(prev, {
                    direction: 'in',
                    surfaceId: batch.meta.surfaceId,
                    summary: `${batch.meta.source}: ${batch.meta.title}${errors.length ? ` (${errors.length} err)` : ''}`,
                    payload: errors.length ? { messages: batch.messages, errors } : batch.messages,
                })
            );
            setSurfaceMetas((prev) => {
                const filtered = prev.filter((m) => m.surfaceId !== batch.meta.surfaceId);
                return [batch.meta, ...filtered].slice(0, 8);
            });
            setActiveSurfaceId(batch.meta.surfaceId);
            onSubTabChange('live');
        }
        setSurfaces(Array.from(processor.model.surfacesMap.values()));
        setDataModelRev((r) => r + 1);
    }, [pendingBatches, setPendingBatches, processor, setSurfaceMetas, setActiveSurfaceId, setWireLogDirect, onSubTabChange]);

    // Clear all non-overview dynamic A2UI surfaces when Clear Chat or session restore runs
    useEffect(() => {
        if (resetCanvasNonce === 0) return;
        const currentIds = Array.from(processor.model.surfacesMap.keys()).filter((id) => id !== 'home-overview');
        if (currentIds.length > 0) {
            processor.processMessagesWithErrors(
                currentIds.map((surfaceId) => ({ version: '1.0', deleteSurface: { surfaceId } })) as ProcessableMessage[]
            );
        }
        setSurfaceMetas((prev) => prev.filter((m) => m.surfaceId === 'home-overview'));
        setActiveSurfaceId('home-overview');
        setSurfaces(Array.from(processor.model.surfacesMap.values()));
        setDataModelRev((r) => r + 1);
    }, [resetCanvasNonce, processor, setSurfaceMetas, setActiveSurfaceId]);

    const handleDismissSurface = (surfaceId: string) => {
        if (surfaceId === 'home-overview') return;
        processor.processMessagesWithErrors([{ version: '1.0', deleteSurface: { surfaceId } }] as ProcessableMessage[]);
        setSurfaceMetas((prev) => prev.filter((m) => m.surfaceId !== surfaceId));
        if (activeSurfaceId === surfaceId) {
            setActiveSurfaceId('home-overview');
        }
        setSurfaces(Array.from(processor.model.surfacesMap.values()));
    };

    const togglePinSurface = (surfaceId: string) => {
        setSurfaceMetas((prev) =>
            prev.map((m) => (m.surfaceId === surfaceId ? { ...m, pinned: !m.pinned } : m))
        );
    };

    const overviewSurface = surfaces.find((s) => s.id === 'home-overview');
    const activeSurface =
        surfaces.find((s) => s.id === activeSurfaceId) ||
        overviewSurface ||
        surfaces[0];

    const liveDataModelJson = useMemo(() => {
        void dataModelRev;
        try {
            return processor.getRendererDataModel('v1.0') || {};
        } catch {
            return {};
        }
    }, [processor, dataModelRev]);

    const actionContextValue = useMemo(() => ({
        dispatchAction: (act: OnyxA2uiAction) => {
            setWireLogDirect((prev) =>
                appendWireLog(prev, {
                    direction: 'out',
                    surfaceId: activeSurface?.id,
                    summary: `onyx: ${act.type}`,
                    payload: act,
                })
            );
            onActionRef.current(act);
        },
        role,
    }), [role, activeSurface?.id, setWireLogDirect]);

    // Chronological stream combining visible chat turns + dynamic A2UI surfaces
    const timeline = useMemo<TimelineEntry[]>(() => {
        const entries: TimelineEntry[] = [];
        for (const m of agent.messages) {
            const isVisible =
                m.role === 'user' ||
                m.role === 'model' ||
                (m.role === 'tool' && m.toolName === 'generate_crate_cutfile');
            if (!isVisible) continue;
            entries.push({
                kind: 'message',
                id: `msg-${m.id}`,
                timestamp: m.t || 0,
                message: m,
            });
        }
        const metaMap = new Map(surfaceMetas.map((m) => [m.surfaceId, m]));
        for (const s of surfaces) {
            if (s.id === 'home-overview') continue;
            const meta = metaMap.get(s.id);
            entries.push({
                kind: 'surface',
                id: `surf-${s.id}`,
                timestamp: meta?.createdAt || Date.now(),
                surface: s,
                meta,
            });
        }
        entries.sort((a, b) => a.timestamp - b.timestamp);
        return entries;
    }, [agent.messages, surfaces, surfaceMetas]);

    // Smooth auto-scroll when new conversation turns or surfaces arrive
    useEffect(() => {
        const currentCount = timeline.length + (agent.busy ? 1 : 0);
        if (subTab === 'live' && currentCount > 0 && currentCount >= prevStreamCountRef.current && streamRef.current) {
            streamRef.current.scrollTo({
                top: streamRef.current.scrollHeight,
                behavior: prevStreamCountRef.current === 0 ? 'auto' : 'smooth',
            });
        }
        prevStreamCountRef.current = currentCount;
    }, [timeline.length, agent.busy, subTab]);

    const activePhaseLabel = voice.isListening
        ? tr('Listening...')
        : agent.phase === 'thinking'
        ? tr('Thinking...')
        : agent.phase === 'acting'
        ? tr('Acting...')
        : voice.isSpeaking || agent.phase === 'speaking'
        ? tr('Speaking...')
        : agent.phase === 'error'
        ? tr('Error')
        : '';

    const activeActivityLabel =
        agent.activity.length > 0 ? agent.activity[agent.activity.length - 1].label : tr('Thinking...');

    return (
        <OnyxA2uiActionProvider value={actionContextValue}>
            <MarkdownComponentContext.Provider value={OnyxMarkdown}>
                <div className="onyx-a2ui-stage ui-root">
                    {/* Minimal inspector bar only when user opens Catalog or Wire from Tools */}
                    {subTab !== 'live' && (
                        <div className="onyx-a2ui-header">
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => onSubTabChange('live')}
                                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer"
                                    style={{ background: 'var(--ui-on)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge-hi)' }}
                                >
                                    <ArrowLeft size={13} />
                                    <span>{tr('Back to Live')}</span>
                                </button>
                                <div className="flex items-center gap-1 rounded-full p-0.5" style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}>
                                    {([
                                        { id: 'live', label: tr('Live'), icon: Sparkles },
                                        { id: 'catalog', label: tr('Catalog'), icon: LayoutGrid },
                                        { id: 'wire', label: tr('Wire'), icon: Terminal },
                                    ] as const).map((tab) => {
                                        const IconComp = tab.icon;
                                        const active = subTab === tab.id;
                                        return (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() => onSubTabChange(tab.id)}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors"
                                                style={{
                                                    background: active ? 'var(--ui-on)' : 'transparent',
                                                    color: active ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                                }}
                                            >
                                                <IconComp size={12} />
                                                <span>{tab.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Tab 1: Unified Conversational Live AI Canvas */}
                    {subTab === 'live' && (
                        <div ref={streamRef} className="onyx-live-stream">
                            {/* Turn 0: Round Chan Bubble Hero, Hairline Glass Orbs & Overview */}
                            <section className="onyx-stream-welcome" aria-label={tr('Overview')}>
                                <div className="onyx-chan-hero">
                                    <div className={`onyx-chan-hero-orb ${agent.busy || voice.isListening || voice.isSpeaking ? 'is-active' : ''}`}>
                                        <div className="onyx-chan-hero-sprite">
                                            <ChanMascotSprite
                                                size={112}
                                                focusedArea={focusedArea}
                                                agentPhase={agent.phase}
                                                isListening={voice.isListening}
                                                isSpeaking={voice.isSpeaking}
                                                onBoop={() => setReadText(tr('Ready when you are!'))}
                                            />
                                        </div>
                                    </div>
                                    <div className="onyx-chan-hero-meta">
                                        <h1 className="onyx-chan-hero-greeting">
                                            {greeting}, {displayName}
                                        </h1>
                                        {activePhaseLabel && (
                                            <span className="onyx-chan-hero-status">{activePhaseLabel}</span>
                                        )}
                                    </div>
                                </div>

                                <HomeLauncherDock
                                    focusedArea={focusedArea}
                                    onFocusArea={setFocusedArea}
                                    onReadText={setReadText}
                                    onSelectVendorInHome={onSelectVendorInHome}
                                />

                                {readText && (
                                    <div className="onyx-stream-readout">{readText}</div>
                                )}

                                {overviewSurface && (
                                    <div className="onyx-stream-overview-surface">
                                        <ErrorBoundary
                                            key={overviewSurface.id}
                                            fallbackTitle={tr('Surface render issue')}
                                            onReset={seedOverview}
                                        >
                                            <A2uiSurface surface={overviewSurface} />
                                        </ErrorBoundary>
                                    </div>
                                )}
                            </section>

                            {/* Chronological Chat History & Dynamic Surfaces */}
                            {timeline.map((entry) => {
                                if (entry.kind === 'message') {
                                    const m = entry.message;
                                    const isUser = m.role === 'user';
                                    const isTool = m.role === 'tool';
                                    return (
                                        <div
                                            key={entry.id}
                                            className={`onyx-stream-turn ${isUser ? 'is-user' : 'is-model'}`}
                                        >
                                            {isTool ? (
                                                <div className="max-w-full">
                                                    <RichAgentMessage
                                                        message={m}
                                                        onInspectTag={onInspectTag}
                                                        onFocusA2uiSurface={() => onSubTabChange('live')}
                                                        onOpenPrintables={onOpenPrintables}
                                                    />
                                                </div>
                                            ) : (
                                                <div className={`onyx-stream-bubble ${isUser ? 'is-user' : 'is-model'}`}>
                                                    <RichAgentMessage
                                                        message={m}
                                                        onInspectTag={onInspectTag}
                                                        onFocusA2uiSurface={() => onSubTabChange('live')}
                                                        onOpenPrintables={onOpenPrintables}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    );
                                }

                                const surfaceTitle = entry.meta?.title || entry.surface.id;
                                const isPinned = Boolean(entry.meta?.pinned);
                                return (
                                    <article key={entry.id} className="onyx-stream-surface">
                                        <div className="onyx-stream-surface-head">
                                            <span className="onyx-stream-surface-title">{surfaceTitle}</span>
                                            <div className="onyx-stream-surface-actions">
                                                <button
                                                    type="button"
                                                    onClick={() => togglePinSurface(entry.surface.id)}
                                                    className="onyx-stream-icon-btn"
                                                    title={isPinned ? tr('Unpin') : tr('Pin')}
                                                >
                                                    {isPinned ? <PinOff size={12} /> : <Pin size={12} />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDismissSurface(entry.surface.id)}
                                                    className="onyx-stream-icon-btn"
                                                    title={tr('Close')}
                                                >
                                                    <X size={12} />
                                                </button>
                                            </div>
                                        </div>
                                        <ErrorBoundary
                                            key={entry.surface.id}
                                            fallbackTitle={tr('Surface render issue')}
                                            onReset={seedOverview}
                                        >
                                            <A2uiSurface surface={entry.surface} />
                                        </ErrorBoundary>
                                    </article>
                                );
                            })}

                            {/* Specific Loading Skeleton & Activity State */}
                            {agent.busy && (
                                <div className="onyx-stream-turn is-model">
                                    <div className="onyx-stream-loading" role="status" aria-live="polite">
                                        <div className="onyx-stream-loading-label">{activeActivityLabel}</div>
                                        <div className="onyx-stream-skeleton" style={{ width: '64%' }} />
                                        <div className="onyx-stream-skeleton" style={{ width: '42%' }} />
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Tab 2: Live Guardrail Catalog Inspector */}
                    {subTab === 'catalog' && (
                        <div className="onyx-a2ui-surface-host flex flex-col gap-3">
                            <div className="onyx-a2ui-catalog-grid">
                                {ONYX_CATALOG_META.map((item) => (
                                    <div key={item.name} className="onyx-a2ui-card flex flex-col gap-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-bold font-mono" style={{ color: 'var(--ui-accent-text)' }}>
                                                {item.name}
                                            </span>
                                            <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)' }}>
                                                {item.group}
                                            </span>
                                        </div>
                                        <p className="text-[11px] m-0" style={{ color: 'var(--ui-dim)' }}>{item.desc}</p>
                                    </div>
                                ))}
                            </div>

                            {catalogSurfaces[0] && (
                                <ErrorBoundary fallbackTitle={tr('Catalog showcase issue')}>
                                    <A2uiSurface surface={catalogSurfaces[0]} />
                                </ErrorBoundary>
                            )}
                        </div>
                    )}

                    {/* Tab 3: A2UI v1.0 Wire Messages & Data Model */}
                    {subTab === 'wire' && (
                        <div className="onyx-a2ui-surface-host">
                            <div className="onyx-a2ui-wire-grid">
                                <div className="onyx-a2ui-card flex flex-col gap-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ui-dim)' }}>
                                            {tr('Wire Log (Messages & Actions)')}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setWireLog([])}
                                            className="inline-flex items-center gap-1 text-[11px] cursor-pointer"
                                            style={{ color: 'var(--ui-dim)' }}
                                        >
                                            <Trash2 size={11} />
                                            <span>{tr('Clear')}</span>
                                        </button>
                                    </div>
                                    <div className="flex flex-col gap-2 max-h-[360px] overflow-y-auto">
                                        {wireLog.length === 0 ? (
                                            <div className="text-xs" style={{ color: 'var(--ui-dim)' }}>
                                                {tr('No wire messages recorded yet.')}
                                            </div>
                                        ) : (
                                            wireLog.map((entry) => (
                                                <details key={entry.id} className="rounded-lg p-2" style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}>
                                                    <summary className="cursor-pointer text-[11px] font-semibold flex items-center justify-between gap-2" style={{ color: 'var(--ui-ink)' }}>
                                                        <span>
                                                            {entry.direction === 'in' ? '▼ IN' : '▲ OUT'} · {entry.summary}
                                                        </span>
                                                        <span className="text-[10px] font-mono opacity-60">
                                                            {new Date(entry.timestamp).toLocaleTimeString()}
                                                        </span>
                                                    </summary>
                                                    <pre className="onyx-a2ui-code-pre mt-2">
                                                        {JSON.stringify(entry.payload, null, 2)}
                                                    </pre>
                                                </details>
                                            ))
                                        )}
                                    </div>
                                </div>

                                <div className="onyx-a2ui-card flex flex-col gap-2">
                                    <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ui-dim)' }}>
                                        {tr('Active Surface Data Model')}
                                    </span>
                                    <pre className="onyx-a2ui-code-pre">
                                        {JSON.stringify(liveDataModelJson, null, 2)}
                                    </pre>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </MarkdownComponentContext.Provider>
        </OnyxA2uiActionProvider>
    );
};
