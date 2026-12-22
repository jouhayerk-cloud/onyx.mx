
import React, { useEffect, useRef, useState } from 'react';
import { useSetAtom, useAtomValue } from 'jotai';
import { 
    inventoryAtom, 
    storeInventoryAtom,
    financeDataAtom, 
    logisticsDataAtom,
    isSyncingAtom,
    InventoryVersionAtom,
    paymentsVersionAtom,
    userAtom,
    activeViewAtom,
} from '../lib/atoms';
import { useDatabase } from '../lib/hooks';
import { normalizeInventoryData } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { deltaPull, LAST_SYNC_KEY } from '../lib/syncEngine';
import { presenceService } from '../lib/presence/presenceService';
import { colibriRealtimeBridge } from '../lib/ai/colibriRealtimeBridge';
import { pushLatestToWidget } from '../lib/companionWidget';
import { installNavigateHandler, pushSiriIndex } from '../lib/companionSiri';

/** Every finance row, paged. null when the first page fails, so a bad fetch never blanks the list. */
const fetchAllFinance = async (): Promise<any[] | null> => {
    const pageSize = 1000;
    let all: any[] = [];
    for (let page = 0; ; page++) {
        const { data, error } = await supabase.from('finance').select('*').range(page * pageSize, (page + 1) * pageSize - 1);
        if (error) return page === 0 ? null : all;
        if (!data || data.length === 0) break;
        all = [...all, ...data];
        if (data.length < pageSize) break;
    }
    return all;
};

/** Delta finance rows modified since `since` (60s skew buffer). Returns null on error so caller can skip merge. */
const fetchFinanceDelta = async (since: string): Promise<any[] | null> => {
    const cutoff = new Date(Date.parse(since) - 60_000).toISOString();
    const { data, error } = await supabase.from('finance').select('*').gte('updated_at', cutoff);
    if (error) return null;
    return data || [];
};

const mergeFinanceRows = (prev: any[], delta: any[]): any[] => {
    if (!delta.length) return prev;
    const byId = new Map(prev.map(r => [String(r.id), r]));
    for (const row of delta) byId.set(String(row.id), row);
    return Array.from(byId.values());
};

/**
 * DataSyncProvider
 * Centralizes all RxDB subscriptions to ensure data is fetched once
 * and kept in sync across the entire application.
 */
export const DataSyncProvider: React.FC = () => {
    const db = useDatabase();
    const setInventory = useSetAtom(inventoryAtom);
    const setStoreInventory = useSetAtom(storeInventoryAtom);
    const setFinance = useSetAtom(financeDataAtom);
    const setLogistics = useSetAtom(logisticsDataAtom);
    const setIsSyncing = useSetAtom(isSyncingAtom);
    const inventoryVersion = useAtomValue(InventoryVersionAtom);
    const lastPollRef = useRef<string | null>(null);
    const lastInvPollAtRef = useRef<number>(0);
    const financeLastFetchRef = useRef<number>(0);
    const financeSinceRef = useRef<string | null>(null);
    const paymentsVersion = useAtomValue(paymentsVersionAtom);

    const [isInitialSyncComplete, setIsInitialSyncComplete] = useState(false);

    useEffect(() => {
        if (!db) return;

        console.log('🔄 [DataSync] Centralized synchronization active.');

        const subscriptions: any[] = [];

        // 1. Unified Inventory (Inventory + Production)
        // We observe both collections and combine them into a single inventoryAtom
        let currentInventoryDocs: any[] = [];
        let currentProductionDocs: any[] = [];

        // An unchanged document keeps its record object across syncs (same RxDB revision), so the per-row caches
        // keyed by that object (hex maps, colour bars, memoised rows) survive instead of being rebuilt every sync.
        const recordCache = new Map<string, { rev: string; rec: any }>();
        const toRecord = (doc: any, source: 'inventory' | 'production') => {
            const key = `${source}:${doc.primary ?? doc.id}`;
            const rev = String(doc.revision ?? '');
            const hit = recordCache.get(key);
            if (hit && rev && hit.rev === rev) return hit.rec;
            const x = doc.toJSON();
            const rec = { ...x, source, row: x.id, data: normalizeInventoryData(x) };
            recordCache.set(key, { rev, rec });
            return rec;
        };

        const updateInventoryAtom = () => {
            const allRecords = [
                ...currentInventoryDocs.map(x => toRecord(x, 'inventory')),
                ...currentProductionDocs.map(x => toRecord(x, 'production'))
            ];

            const storeStatuses = ['available', 'avaiable', 'catalog', 'store', 'market'];
            const wipItems = allRecords.filter(r => {
                const status = (r.data.status || '').trim().toLowerCase();
                const isStoreStatus = storeStatuses.includes(status);
                const payReq = String(r.data.payReq || r.data.pay_req || '').toLowerCase();
                const hasPaymentReq = payReq !== '' && payReq !== 'false' && payReq !== 'undefined' && payReq !== 'null';
                
                // Inventory (WIP) includes items with payment activity or items NOT in store statuses
                return hasPaymentReq || !isStoreStatus;
            });

            const storeItems = allRecords.filter(r => {
                const status = (r.data.status || '').trim().toLowerCase();
                const isStoreStatus = storeStatuses.includes(status);
                const payReq = String(r.data.payReq || r.data.pay_req || '').toLowerCase();
                const hasPaymentReq = payReq !== '' && payReq !== 'false' && payReq !== 'undefined' && payReq !== 'null';

                // Store only includes items in store statuses WITHOUT payment activity
                return isStoreStatus && !hasPaymentReq;
            });

            setInventory(wipItems);
            setStoreInventory(storeItems);
            pushLatestToWidget(allRecords);
            pushSiriIndex(allRecords);
        };

        subscriptions.push(
            db.inventory.find({ 
                selector: { 
                    status: { $ne: 'Pending Deletion' }, 
                    is_hidden: { $ne: true } 
                } 
            }).$.subscribe((docs: any[]) => {
                currentInventoryDocs = docs;
                updateInventoryAtom();
                setIsInitialSyncComplete(true);
                setIsSyncing(false);
            })
        );

        subscriptions.push(
            db.production.find({ 
                selector: { 
                    is_hidden: { $ne: true } 
                } 
            }).$.subscribe((docs: any[]) => {
                currentProductionDocs = docs;
                updateInventoryAtom();
            })
        );

        // 2. Finance - Direct Supabase Sync (Bypassing RxDB for reliability)
        const financeStartedAt = new Date().toISOString();
        fetchAllFinance()
            .then(rows => {
                if (rows) {
                    setFinance(rows);
                    financeSinceRef.current = financeStartedAt;
                    financeLastFetchRef.current = Date.now();
                }
            })
            .catch(err => console.error('[DataSync] Failed to fetch initial finance data:', err));

        // 3. Logistics
        subscriptions.push(
            db.logistics.find().$.subscribe((docs: any[]) => {
                const data = docs.map(d => d.toJSON());
                setLogistics(data);
            })
        );

        // 4. Supabase Real-Time Subscriptions
        const applyRealtimeChange = async (collection: any, payload: any) => {
            if (!collection) return;
            try {
                if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
                    const docInfo = { ...payload.new, id: String(payload.new.id) };
                    // Hex maps stay out of the local DB (see INVENTORY_SYNC_COLUMNS).
                    if (payload.table === 'inventory') delete docInfo.spatial_points;
                    if (docInfo.workbook !== undefined && docInfo.workbook !== null) {
                        docInfo.workbook = String(docInfo.workbook);
                    }
                    await collection.upsert(docInfo);
                } else if (payload.eventType === 'DELETE') {
                    const id = String(payload.old.id);
                    const doc = await collection.findOne({ selector: { id } }).exec();
                    if (doc) await doc.remove();
                }
            } catch (err) {
                console.error(`[DataSync] Realtime merge error in ${payload.table}:`, err);
            }
        };

        const realtimeChannel = supabase.channel('global-db-changes')
            // inventory omitted from Realtime: full-row broadcasts include ~0.5 MB spatial_points on every edit.
            // Lightweight 60s delta polling below keeps inventory fresh via updated_at without spatial_points.
            .on('postgres_changes', { event: '*', schema: 'public', table: 'production' }, payload => applyRealtimeChange(db.production, payload))
            .on('postgres_changes', { event: '*', schema: 'public', table: 'logistics' }, payload => applyRealtimeChange(db.logistics, payload))
            .on('postgres_changes', { event: '*', schema: 'public', table: 'finance' }, payload => {
                // Direct memory update for Finance, on the current list (a version refetch may have replaced it).
                setFinance(prev => {
                    if (payload.eventType === 'INSERT') return [...prev, payload.new];
                    if (payload.eventType === 'UPDATE') return prev.map(d => String(d.id) === String((payload.new as any).id) ? payload.new : d);
                    if (payload.eventType === 'DELETE') return prev.filter(d => String(d.id) !== String((payload.old as any).id));
                    return prev;
                });
            })
            .subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    console.log('📡 [DataSync] Real-time multiplayer synchronization established.');
                }
            });

        const pollInventoryDelta = async () => {
            if (document.visibilityState !== 'visible') return;
            const now = Date.now();
            if (now - lastInvPollAtRef.current < 30_000) return;
            const since = lastPollRef.current || localStorage.getItem(LAST_SYNC_KEY);
            if (!since) return;
            lastInvPollAtRef.current = now;
            const startedAt = new Date().toISOString();
            const res = await deltaPull('inventory', db.inventory, since);
            if (res.ok) lastPollRef.current = startedAt;
        };

        const invPollTimer = setInterval(() => {
            void pollInventoryDelta();
        }, 60_000);
        const onInvVisible = () => {
            if (document.visibilityState === 'visible') void pollInventoryDelta();
        };
        document.addEventListener('visibilitychange', onInvVisible);

        return () => {
            console.log('🔌 [DataSync] Cleaning up global subscriptions.');
            clearInterval(invPollTimer);
            document.removeEventListener('visibilitychange', onInvVisible);
            subscriptions.forEach(sub => sub.unsubscribe());
            supabase.removeChannel(realtimeChannel);
        };
    }, [db, setInventory, setStoreInventory, setFinance, setLogistics]);

    // 5. Manual Sync Trigger (Version-based)
    // Debounced: waits 500ms after the last version bump before fetching.
    // Prevents waterfall fetches when the user makes rapid back-to-back changes.
    useEffect(() => {
        if (!db) return;
        
        const timer = setTimeout(async () => {
            console.log(`📡 [DataSync] Explicit sync triggered (v${inventoryVersion})`);
            try {
                // Rows changed since the last poll (else since the last full sync), in pages and without the
                // hex maps: this used to pull both whole tables with select('*') on every save.
                const startedAt = new Date().toISOString();
                const since = lastPollRef.current || localStorage.getItem(LAST_SYNC_KEY);
                // No checkpoint yet: the initial pull in database.ts is already fetching everything.
                if (!since) return;
                const [inv, prod] = await Promise.all([
                    deltaPull('inventory', db.inventory, since),
                    deltaPull('production', db.production, since),
                ]);
                if (inv.ok && prod.ok) lastPollRef.current = startedAt;
                console.log('✅ [DataSync] Explicit manual poll complete.');
            } catch (err) {
                console.error('[DataSync] Manual sync failed:', err);
            }
        }, 500);

        return () => clearTimeout(timer);
    }, [db, inventoryVersion]);

        const refreshFinanceIncremental = async (ignoreCooldown = false) => {
            if (!ignoreCooldown && Date.now() - financeLastFetchRef.current < 60_000) return;
            const startedAt = new Date().toISOString();
            const since = financeSinceRef.current;
            if (since) {
                const delta = await fetchFinanceDelta(since);
                if (delta) {
                    setFinance(prev => mergeFinanceRows(prev, delta));
                    financeSinceRef.current = startedAt;
                    financeLastFetchRef.current = Date.now();
                    return;
                }
            }
            const rows = await fetchAllFinance();
            if (rows) {
                setFinance(rows);
                financeSinceRef.current = startedAt;
                financeLastFetchRef.current = Date.now();
            }
        };

    // 5b. Finance refetch. finance is not in the supabase_realtime publication, so a payment write here never
    // comes back as an event: every write bumps paymentsVersion and fetches only the updated rows since last sync.
    useEffect(() => {
        if (paymentsVersion === 0) return; // the mount fetch above covers the first load
        const timer = setTimeout(() => {
            refreshFinanceIncremental(true).catch(err => console.error('[DataSync] Finance refetch failed:', err));
        }, 300);
        return () => clearTimeout(timer);
    }, [paymentsVersion, setFinance]);

    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState !== 'visible') return;
            refreshFinanceIncremental(false).catch(() => { });
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [setFinance]);

    // 6. Colibrì Realtime Bridge Initialization
    // Engages G7 host mode if loopback is reachable or client wss:// relay listener
    useEffect(() => {
        void colibriRealtimeBridge.init();
        return () => {
            colibriRealtimeBridge.destroy();
        };
    }, []);

    useEffect(() => {
        installNavigateHandler();
    }, []);

    // 7. Global User & Device Fleet Telemetry Heartbeat
    // Emits continuous presence across all views (Home, Inventory, Warehouse, Finance, Dashboard)
    const user = useAtomValue(userAtom);
    const activeView = useAtomValue(activeViewAtom);

    const userId = user?.id;
    const userEmail = user?.email;
    const userName = user?.name;
    const userRole = user?.role;
    const signedIn = !!userId;

    // Heartbeat lifecycle follows the login only (not every view change): no heartbeat for the logged-out screen,
    // so anonymous visitors never write presence rows. The public Realtime channel carries no identity (see
    // presenceService.ts); the identity reaches user_active_sessions through the ping RPC, from the caller's JWT.
    useEffect(() => {
        if (!signedIn) return;
        presenceService.startPresenceHeartbeat({
            user: { id: userId, email: userEmail, name: userName, role: userRole },
            currentView: activeView,
        });
        return () => {
            presenceService.stopPresenceHeartbeat();
        };
        // activeView is pushed by the effect below, so it is deliberately not a dependency here
    }, [signedIn, userId]);

    // View and profile changes update the running heartbeat in place
    useEffect(() => {
        if (!signedIn) return;
        presenceService.setContext({
            user: { id: userId, email: userEmail, name: userName, role: userRole },
            currentView: activeView,
        });
    }, [signedIn, userId, userEmail, userName, userRole, activeView]);

    // This component renders nothing, it just manages side-effects
    return null;
};
