import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
    userAtom,
    inventoryAtom,
    visibleInventoryAtom,
    visibleWorkbooksAtom,
    activeViewAtom,
    paymentsArtifactConfigAtom,
    sentTruckIdAtom,
    tagIdAtom,
    universalViewAtom,
    inventoryVendorFilterAtom,
} from '../../lib/atoms';
import { vendors } from '../../lib/consts';
import { NON_VENDOR_CODES } from '../entry/entryModel';
import { viewAllowed } from '../../lib/navAccess';
import { tr } from '../../lib/i18n';
import { onyxAgentActivityAtom } from '../onyxAgent/agentState';
import {
    buildPastChatSession,
    onyxAgentMessagesAtom,
    onyxPastChatsAtom,
    onyxPastChatsOwnerAtom,
    saveHistory,
    savePastChats,
    type PastChatSession,
} from '../onyxAgent/agentHistory';
import type { Message } from '../onyxAgent/useOnyxAgent';
import { useOnyxAgentWiring } from '../onyxAgent/useOnyxAgentWiring';
import { useOnyxVoice } from '../onyxAgent/useOnyxVoice';
import { OnyxA2uiStage, type StageSubTab } from '../a2ui/OnyxA2uiStage';
import type { OnyxA2uiAction } from '../a2ui/types';
import { InventoryArtifactInner } from '../inventory/InventoryArtifact';
import { ItemDetailsModal } from '../inventory/ItemDetailsModal';
import { LaserStencilModal } from '../print/LaserStencilModal';
import { HomeCommandBar, type CommandBarPanel } from './HomeCommandBar';
import { HomeFastSearch } from './HomeFastSearch';
import { HomePrintablesStudio } from './HomePrintablesStudio';
import {
    homeActiveStageAtom,
    homeInspectedIdsAtom,
    homeInspectedTitleAtom,
    homePrintStagedIdsAtom,
    homePrintFormatAtom,
    homeResetCanvasNonceAtom,
    homeSearchQueryAtom,
    homeSelectedVendorsAtom,
    homeSplitInspectorAtom,
    type HomeStageTab,
} from './homeState';
import './home.css';

export const HomeView: React.FC = () => {
    const user = useAtomValue(userAtom);
    const visibleInventory = useAtomValue(visibleInventoryAtom);
    const allInventory = useAtomValue(inventoryAtom);
    const visibleWorkbooks = useAtomValue(visibleWorkbooksAtom);

    const setActiveView = useSetAtom(activeViewAtom);
    const setPaymentsConfig = useSetAtom(paymentsArtifactConfigAtom);
    const setSentTruckId = useSetAtom(sentTruckIdAtom);
    const setTagId = useSetAtom(tagIdAtom);
    const setUniversalView = useSetAtom(universalViewAtom);
    const setInventoryVendorFilter = useSetAtom(inventoryVendorFilterAtom);
    const setActivity = useSetAtom(onyxAgentActivityAtom);
    const setAgentMessages = useSetAtom(onyxAgentMessagesAtom);
    const setResetCanvasNonce = useSetAtom(homeResetCanvasNonceAtom);

    const [pastChats, setPastChats] = useAtom(onyxPastChatsAtom);
    const [pastChatsOwner, setPastChatsOwner] = useAtom(onyxPastChatsOwnerAtom);

    const [activeStage, setActiveStage] = useAtom(homeActiveStageAtom);
    const [inspectedIds, setInspectedIds] = useAtom(homeInspectedIdsAtom);
    const [inspectedTitle, setInspectedTitle] = useAtom(homeInspectedTitleAtom);
    const [printStagedIds, setPrintStagedIds] = useAtom(homePrintStagedIdsAtom);
    const setPrintFormat = useSetAtom(homePrintFormatAtom);
    const setSearchQuery = useSetAtom(homeSearchQueryAtom);
    const setSelectedVendors = useSetAtom(homeSelectedVendorsAtom);
    const [splitInspector, setSplitInspector] = useAtom(homeSplitInspectorAtom);

    const [isWide, setIsWide] = useState(() =>
        typeof window !== 'undefined' ? window.innerWidth >= 1440 : false
    );
    const [a2uiSubTab, setA2uiSubTab] = useState<StageSubTab>('live');
    const [commandText, setCommandText] = useState('');
    const [chatDraft, setChatDraft] = useState<string | undefined>(undefined);
    const [openPanel, setOpenPanel] = useState<CommandBarPanel>('none');
    const [fullDetailsItem, setFullDetailsItem] = useState<any | null>(null);
    const [laserModalOpen, setLaserModalOpen] = useState(false);

    const agentWiring = useOnyxAgentWiring();
    const { agent } = agentWiring;

    const userId = user?.id != null ? String(user.id) : null;

    // Keep Past Chats scoped to logged-in user
    useEffect(() => {
        if (userId && pastChatsOwner !== userId) {
            if (pastChatsOwner !== null || pastChats.length > 0) {
                setPastChats([]);
                savePastChats(userId, []);
            }
            setPastChatsOwner(userId);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId]);

    const archiveMessages = useCallback(
        (msgs: readonly Message[]) => {
            const built = buildPastChatSession(msgs);
            if (!built) return;
            setPastChats((prev) => {
                const latest = prev[0];
                if (latest && latest.id === built.id) return prev;
                const next = [built, ...prev.filter((s) => s.id !== built.id)].slice(0, 20);
                savePastChats(userId, next);
                return next;
            });
        },
        [setPastChats, userId]
    );

    // Separate prior-session chat into Past Chats on new browser session so live canvas loads clean
    const didBootSeparateRef = useRef(false);
    useEffect(() => {
        if (didBootSeparateRef.current) return;
        didBootSeparateRef.current = true;
        try {
            if (sessionStorage.getItem('onyx_home_live_session')) return;
            sessionStorage.setItem('onyx_home_live_session', '1');
        } catch {
            return;
        }
        if (agent.messages.length > 0) {
            archiveMessages(agent.messages);
            agent.reset();
            setActivity([]);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const voice = useOnyxVoice({
        onTranscript: (t) => setCommandText(t),
        onFinalTranscript: (final) => {
            if (final && !agent.busy) {
                setActiveStage('canvas');
                agent.send(final);
                setCommandText('');
            }
        },
    });

    useEffect(() => {
        const mqWide = window.matchMedia('(min-width: 1440px)');
        const onChange = () => setIsWide(mqWide.matches);
        mqWide.addEventListener('change', onChange);
        return () => mqWide.removeEventListener('change', onChange);
    }, []);

    const role = user?.role || 'Client';
    const displayName =
        user?.name && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.name)
            ? user.name.split(' ')[0]
            : user?.email?.split('@')[0] || 'User';

    const greeting = useMemo(() => {
        const h = new Date().getHours();
        if (h < 12) return tr('Good morning');
        if (h < 18) return tr('Good afternoon');
        return tr('Good evening');
    }, []);

    const pool = useMemo(
        () => (visibleInventory.length > 0 ? visibleInventory : allInventory),
        [visibleInventory, allInventory]
    );

    const { overviewStats, topVendors, sampleItemId } = useMemo(() => {
        let totalUnits = 0;
        const counts = new Map<string, number>();
        let firstId: string | undefined;

        for (const row of pool as any[]) {
            const d = row?.data || row;
            if (!firstId && (row?.row || d?.id)) firstId = String(row?.row || d?.id);
            totalUnits += Number(d?.quantity || 1);
            const v = String(d?.item_id || '').split('-')[0].toUpperCase();
            if (v && !NON_VENDOR_CODES.has(v)) {
                counts.set(v, (counts.get(v) || 0) + 1);
            }
        }

        const vendorList = Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([code, count]) => ({
                code,
                name: (vendors as Record<string, { name: string }>)[code]?.name || code,
                count,
            }));

        const season = visibleWorkbooks?.v826 ? '826' : visibleWorkbooks?.v825 ? '825' : '326';
        return {
            overviewStats: {
                totalItems: pool.length,
                totalUnits,
                vendorCount: counts.size,
                season,
                stagedPrintCount: printStagedIds.length,
            },
            topVendors: vendorList,
            sampleItemId: firstId,
        };
    }, [pool, visibleWorkbooks, printStagedIds.length]);

    const searchMatchedIds = useMemo(() => {
        return (pool as any[]).slice(0, 24).map((r) => String(r.row || r.data?.id || '')).filter(Boolean);
    }, [pool]);

    const focusStage = useCallback(
        (stage: HomeStageTab) => {
            setActiveStage(stage);
        },
        [setActiveStage]
    );

    const handleClearChat = useCallback(() => {
        if (agent.messages.length > 0) {
            archiveMessages(agent.messages);
        }
        agent.reset();
        setActivity([]);
        setResetCanvasNonce((n) => n + 1);
        setA2uiSubTab('live');
        focusStage('canvas');
        setOpenPanel('none');
    }, [agent, archiveMessages, setActivity, setResetCanvasNonce, focusStage]);

    const handleRestorePastChat = useCallback(
        (session: PastChatSession) => {
            if (agent.messages.length > 0) {
                archiveMessages(agent.messages);
            }
            setAgentMessages(session.messages);
            saveHistory(userId, session.messages);
            setResetCanvasNonce((n) => n + 1);
            setA2uiSubTab('live');
            focusStage('canvas');
            setOpenPanel('none');
        },
        [agent.messages, archiveMessages, setAgentMessages, userId, setResetCanvasNonce, focusStage]
    );

    const handleDeletePastChat = useCallback(
        (sessionId: string) => {
            setPastChats((prev) => {
                const next = prev.filter((s) => s.id !== sessionId);
                savePastChats(userId, next);
                return next;
            });
        },
        [setPastChats, userId]
    );

    const handleInspectItem = useCallback(
        (itemId: string, title?: string) => {
            setInspectedIds([itemId]);
            setInspectedTitle(title || itemId);
            if (!(isWide && splitInspector)) {
                focusStage('viewer');
            }
        },
        [setInspectedIds, setInspectedTitle, isWide, splitInspector, focusStage]
    );

    const handleStageForPrint = useCallback(
        (ids: string[]) => {
            const clean = ids.map(String).filter(Boolean);
            if (clean.length === 0) return;
            setPrintStagedIds((prev) => Array.from(new Set([...prev, ...clean])));
        },
        [setPrintStagedIds]
    );

    const handleOpenPublicTag = useCallback(
        (tagId: string) => {
            if (!tagId) return;
            setTagId(tagId);
            setUniversalView('tag');
        },
        [setTagId, setUniversalView]
    );

    const handleA2uiAction = useCallback(
        (action: OnyxA2uiAction) => {
            switch (action.type) {
                case 'inspect_item':
                    handleInspectItem(action.itemId, action.itemId);
                    break;
                case 'inspect_items':
                    setInspectedIds(action.itemIds);
                    setInspectedTitle(action.title || tr('Item Viewer'));
                    if (!(isWide && splitInspector)) focusStage('viewer');
                    break;
                case 'stage_print':
                    handleStageForPrint(action.itemIds);
                    if (action.format) setPrintFormat(action.format);
                    focusStage('print');
                    break;
                case 'run_export':
                    handleStageForPrint(action.itemIds);
                    setPrintFormat(action.format);
                    focusStage('print');
                    break;
                case 'filter_vendor':
                    setSelectedVendors([action.vendor]);
                    setInventoryVendorFilter([action.vendor]);
                    focusStage('search');
                    break;
                case 'filter_search':
                    setSearchQuery(action.query);
                    focusStage('search');
                    break;
                case 'navigate_view':
                    if (viewAllowed(role, action.view)) setActiveView(action.view as any);
                    break;
                case 'open_payments':
                    setPaymentsConfig({
                        isOpen: true,
                        vendor: action.vendor,
                        paymentIds: action.paymentIds,
                        itemIds: action.itemIds,
                        title: action.title || tr('Payments Ledger'),
                    });
                    break;
                case 'open_crates':
                    if (action.truckId) setSentTruckId(action.truckId);
                    else if (viewAllowed(role, 'warehouse')) setActiveView('warehouse' as any);
                    break;
                case 'open_public_tag':
                    handleOpenPublicTag(action.tagId);
                    break;
                case 'send_prompt':
                    focusStage('canvas');
                    setA2uiSubTab('live');
                    agent.send(action.prompt);
                    break;
            }
        },
        [
            handleInspectItem,
            setInspectedIds,
            setInspectedTitle,
            isWide,
            splitInspector,
            focusStage,
            handleStageForPrint,
            setPrintFormat,
            setSelectedVendors,
            setInventoryVendorFilter,
            setSearchQuery,
            role,
            setActiveView,
            setPaymentsConfig,
            setSentTruckId,
            handleOpenPublicTag,
            agent,
        ]
    );

    const handleInspectTag = useCallback(
        (tagId: string) => {
            setInspectedIds([tagId]);
            setInspectedTitle(tagId);
            focusStage('viewer');
        },
        [setInspectedIds, setInspectedTitle, focusStage]
    );

    const showSplitPane = isWide && splitInspector && inspectedIds.length > 0;

    const renderStageContent = (tab: HomeStageTab) => {
        if (tab === 'canvas') {
            return (
                <OnyxA2uiStage
                    role={role}
                    greeting={greeting}
                    displayName={displayName}
                    overviewStats={overviewStats}
                    topVendors={topVendors}
                    sampleItemId={sampleItemId}
                    agent={agent}
                    voice={voice}
                    subTab={a2uiSubTab}
                    onSubTabChange={setA2uiSubTab}
                    onAction={handleA2uiAction}
                    onSelectVendorInHome={(vendor) => {
                        setSelectedVendors([vendor]);
                        focusStage('search');
                    }}
                    onInspectTag={handleInspectTag}
                    onOpenPrintables={() => focusStage('print')}
                />
            );
        }
        if (tab === 'search') {
            return (
                <HomeFastSearch
                    onInspectItem={handleInspectItem}
                    onStageForPrint={handleStageForPrint}
                    onAskAgent={(prompt) => setChatDraft(prompt)}
                    onOpenPublicTag={handleOpenPublicTag}
                />
            );
        }
        if (tab === 'viewer') {
            return (
                <InventoryArtifactInner
                    ids={inspectedIds}
                    onClose={() => setInspectedIds([])}
                    viewMode="embedded"
                    title={inspectedTitle}
                    onStageForPrint={(items) => {
                        handleStageForPrint(items.map((i: any) => String(i.row || i.data?.id || '')).filter(Boolean));
                        focusStage('print');
                    }}
                    onAskAgent={(item) => {
                        const d = item?.data || item;
                        const tag = d?.book_barcode || d?.item_id || item?.row;
                        setChatDraft(`Analyze item ${tag}`);
                    }}
                    onOpenPublicTag={handleOpenPublicTag}
                    onOpenFullDetails={(item) => setFullDetailsItem(item)}
                />
            );
        }
        return (
            <HomePrintablesStudio
                searchMatchedIds={searchMatchedIds}
                onOpenLaserStencil={() => setLaserModalOpen(true)}
            />
        );
    };

    return (
        <div className="ui-root wl-root onyx-home">
            {fullDetailsItem && (
                <ItemDetailsModal
                    isOpen={Boolean(fullDetailsItem)}
                    onClose={() => setFullDetailsItem(null)}
                    item={fullDetailsItem}
                />
            )}

            {laserModalOpen && (
                <LaserStencilModal
                    isOpen={laserModalOpen}
                    onClose={() => setLaserModalOpen(false)}
                />
            )}

            {/* Open Conversational Canvas Middle */}
            <main className={`onyx-home-stage-grid ${showSplitPane ? 'has-split-inspector' : ''}`}>
                <section className={`onyx-home-stage-wrap ${activeStage === 'canvas' ? 'is-stream' : 'is-utility'}`}>
                    {renderStageContent(activeStage)}
                </section>

                {showSplitPane && (
                    <aside className="onyx-home-stage-wrap is-utility">
                        {renderStageContent('viewer')}
                    </aside>
                )}
            </main>

            {/* Bottom Two-Tier Liquid Glass Composer: Bar ON TOP of LARGE Input */}
            <HomeCommandBar
                agentWiring={agentWiring}
                voice={voice}
                text={commandText}
                onTextChange={setCommandText}
                draftInput={chatDraft}
                onDraftConsumed={() => setChatDraft(undefined)}
                onFocusStage={focusStage}
                openPanel={openPanel}
                onOpenPanelChange={setOpenPanel}
                activeStage={activeStage}
                onSelectStage={focusStage}
                a2uiSubTab={a2uiSubTab}
                onA2uiSubTabChange={setA2uiSubTab}
                stageBadges={{
                    search: overviewStats.totalItems,
                    viewer: inspectedIds.length || undefined,
                    print: printStagedIds.length || undefined,
                }}
                showSplitToggle={isWide && inspectedIds.length > 0}
                splitInspector={splitInspector}
                onToggleSplit={() => setSplitInspector((v) => !v)}
                pastChats={pastChats}
                onClearChat={handleClearChat}
                onRestorePastChat={handleRestorePastChat}
                onDeletePastChat={handleDeletePastChat}
            />
        </div>
    );
};
