/**
 * syncEngine.ts
 * React hook that manages the full sync lifecycle:
 *  - Detects online / offline transitions
 *  - On reconnect: flushes local change queue → then pulls updates from Supabase
 *  - Provides sync status to all consumers via Jotai atoms
 */
import { useEffect, useCallback } from 'react';
import type { SyncTable } from './syncTables';
import { useAtom, useSetAtom, useAtomValue } from 'jotai';
import { flushQueue, getQueueStats } from './changeQueue';
import {
    isOfflineModeAtom,
    syncStatusAtom,
    syncQueueCountAtom,
    lastSyncedAtAtom,
} from './atoms';
import { getDatabase, syncSelect, SYNC_PAGE_SIZE } from './database';
import { supabase } from './supabase';
import toast from '../features/onyxIsland/notify/toast';
import { tr } from './i18n';

export const LAST_SYNC_KEY = 'onyx_last_synced_at';
/** Per-table checkpoint, so one timed-out table no longer makes every table re-pull. */
const tableSyncKey = (table: string) => `${LAST_SYNC_KEY}_${table}`;
// A page that takes longer than this is abandoned (request aborted) so sync can never hang.
const PULL_TIMEOUT_MS = 30_000;

/** Delta pull: only fetch records updated since last sync, in pages. ok=false when a page failed or timed out. */
export async function deltaPull(table: SyncTable, collection: any, since: string | null): Promise<{ count: number; ok: boolean }> {
    let count = 0;
    // Ordered by id: rows only ever join the updated_at >= since set mid-pull, so offset pages can repeat a row, never skip one.
    for (let page = 0; ; page++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), PULL_TIMEOUT_MS);
        try {
            let query = supabase.from(table).select(syncSelect(table)).order('id')
                .range(page * SYNC_PAGE_SIZE, (page + 1) * SYNC_PAGE_SIZE - 1);
            if (since) {
                // 5 min back: checkpoints come from this device's clock, updated_at from the server or other devices.
                query = query.gte('updated_at', new Date(Date.parse(since) - 5 * 60_000).toISOString());
            }

            const { data, error } = await query.abortSignal(ctrl.signal);
            if (error) {
                console.warn(`[SyncEngine] Delta pull failed for ${table}:`, error.message);
                return { count, ok: false };
            }
            if (!data || data.length === 0) return { count, ok: true };

            // Upsert changed records into local DB
            for (let i = 0; i < data.length; i += 150) {
                const chunk = data.slice(i, i + 150).map((d: any) => ({
                    ...d,
                    id: String(d.id),
                }));
                try {
                    await collection.bulkUpsert(chunk);
                } catch (e) {
                    console.warn(`[SyncEngine] Delta upsert chunk error (${table}):`, e);
                }
            }
            count += data.length;
            if (data.length < SYNC_PAGE_SIZE) return { count, ok: true };
        } catch (err) {
            console.warn(`[SyncEngine] Delta pull failed for ${table}:`, err);
            return { count, ok: false };
        } finally {
            clearTimeout(timer);
        }
    }
}

/** Sync progress lives in the toast island, as one live 'sync' toast updated in place. */
function showSyncProgress(title: string, detail: string, done: number, total: number) {
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    toast.loading(`${title} · ${detail} · ${pct}%`, { id: 'sync' });
}

// Every useSyncEngine() instance (App, SyncStatusBadge, Settings) listens for 'online';
// one shared in-flight run keeps them from starting parallel syncs.
let inFlight: Promise<void> | null = null;
// Whether the current run reports to the user; a manual sync joining a silent run turns this off.
const runState = { silent: true };
// Watchdog for the whole run (push, DB open, upserts): past this the run is abandoned so sync is never stuck.
const RUN_TIMEOUT_MS = 120_000;

export function useSyncEngine() {
    const [isOffline, setIsOffline] = useAtom(isOfflineModeAtom);
    const setSyncStatus = useSetAtom(syncStatusAtom);
    const setSyncQueueCount = useSetAtom(syncQueueCountAtom);
    const setLastSynced = useSetAtom(lastSyncedAtAtom);

    /** Update queue count badge */
    const refreshQueueCount = useCallback(() => {
        const { count } = getQueueStats();
        setSyncQueueCount(count);
    }, [setSyncQueueCount]);

    /** Full sync: push local queue → delta pull from Supabase */
    const runSync = useCallback(async (silent = false): Promise<void> => {
        if (isOffline) return;
        if (!navigator.onLine) return;
        if (inFlight) {
            if (!silent && runState.silent) {
                runState.silent = false;
                toast.loading(tr("Syncing with cloud…"), { id: 'sync' });
            }
            return inFlight;
        }
        runState.silent = silent;

        const run = async () => {
            setSyncStatus('syncing');
            if (!silent) toast.loading(tr("Syncing with cloud…"), { id: 'sync' });

            try {
                // Step 1: Push local changes
                const { count: queueSize } = getQueueStats();
                if (queueSize > 0) {
                    showSyncProgress(tr("Uploading Changes"), `0/${queueSize}`, 0, queueSize);
                    const { success, failed } = await flushQueue((done, total) => {
                        showSyncProgress(tr("Uploading Changes"), `${done}/${total}`, done, total);
                    });
                    if (!runState.silent) {
                        if (failed > 0) toast.error(`${failed} changes failed to upload`, { id: 'sync' });
                        else if (success > 0) toast.success(`${success} changes uploaded`, { id: 'sync' });
                    }
                }

                // Step 2: Delta pull from Supabase
                // Older installs only have the shared key: it seeds each table's first checkpoint.
                const sharedSince = localStorage.getItem(LAST_SYNC_KEY);
                const startedAt = new Date().toISOString();
                const db = await getDatabase();
                const tables = [
                    { name: 'inventory' as const, col: db.inventory },
                    { name: 'logistics' as const, col: db.logistics },
                    { name: 'finance' as const, col: db.finance },
                    { name: 'production' as const, col: db.production },
                    // Pulled like any other table. Rows are written directly to
                    // Supabase by the wizard rather than queued locally, so this
                    // only ever needs to come down.
                    { name: 'item_segmentation' as const, col: db.item_segmentation },
                ];

                let totalPulled = 0;
                const failedTables: string[] = [];
                for (let i = 0; i < tables.length; i++) {
                    const { name, col } = tables[i];
                    if (!col) continue;
                    showSyncProgress(tr("Pulling Updates"), name, i, tables.length);
                    const since = localStorage.getItem(tableSyncKey(name)) ?? sharedSince;
                    const { count, ok } = await deltaPull(name, col, since);
                    totalPulled += count;
                    if (ok) localStorage.setItem(tableSyncKey(name), startedAt);
                    else failedTables.push(name);
                }

                // Each table advances its own checkpoint above; the shared one (read by the manual poll and
                // shown as last synced) only advances when every table came down. The start time is used so rows changed mid-sync are re-pulled.
                if (failedTables.length === 0) {
                    localStorage.setItem(LAST_SYNC_KEY, startedAt);
                    setLastSynced(startedAt);
                }
                setSyncStatus(failedTables.length ? 'error' : 'idle');
                refreshQueueCount();

                if (failedTables.length) {
                    toast.error(`${tr("Sync incomplete")} · ${failedTables.join(', ')}`, { id: 'sync' });
                } else if (!runState.silent && totalPulled > 0) {
                    toast.success(`Sync complete · ${totalPulled} records updated`, { id: 'sync' });
                } else {
                    toast.dismiss('sync');
                }
            } catch (err) {
                console.error('[SyncEngine] Sync failed:', err);
                setSyncStatus('error');
                if (!runState.silent) toast.error(tr("Sync failed — will retry on next connection"), { id: 'sync' });
                else toast.dismiss('sync');
            }
        };

        let watchdog: ReturnType<typeof setTimeout> | undefined;
        const timedOut = new Promise<void>(resolve => {
            watchdog = setTimeout(() => {
                console.warn('[SyncEngine] Sync run timed out');
                setSyncStatus('error');
                toast.error(tr("Sync incomplete"), { id: 'sync' });
                resolve();
            }, RUN_TIMEOUT_MS);
        });
        inFlight = Promise.race([run(), timedOut]).finally(() => { clearTimeout(watchdog); inFlight = null; });
        return inFlight;
    }, [isOffline, setSyncStatus, setLastSynced, refreshQueueCount]);

    // Listen for online/offline events
    useEffect(() => {
        const handleOnline = () => {
            if (!isOffline) {
                console.log('[SyncEngine] Connection restored — starting sync');
                toast.success(tr("Back online · syncing…"), { duration: 2000 });
                runSync(false);
            }
        };

        const handleOffline = () => {
            console.warn('[SyncEngine] Connection lost');
            setSyncStatus('pending');
            toast(tr("Working offline — changes queued"), {
                icon: '📵',
                duration: 3000,
            });
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        // Initial queue count
        refreshQueueCount();

        // If we're online on mount and there's a pending queue, sync silently
        if (navigator.onLine && !isOffline) {
            const { count } = getQueueStats();
            if (count > 0) {
                console.log(`[SyncEngine] ${count} pending changes found on mount — syncing`);
                runSync(true);
            }
        }

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, [isOffline, runSync, refreshQueueCount, setSyncStatus]);

    /** Toggle offline mode manually (from Settings) */
    const goOffline = useCallback(() => {
        setIsOffline(true);
        setSyncStatus('pending');
        localStorage.setItem('offlineMode', 'true');
        toast(tr("Offline mode ON — all changes saved locally"), { icon: '📵' });
    }, [setIsOffline, setSyncStatus]);

    const goOnline = useCallback(async () => {
        setIsOffline(false);
        localStorage.setItem('offlineMode', 'false');
        toast(tr("Going online…"));
        await runSync(false);
    }, [setIsOffline, runSync]);

    return { runSync, goOffline, goOnline, refreshQueueCount };
}
