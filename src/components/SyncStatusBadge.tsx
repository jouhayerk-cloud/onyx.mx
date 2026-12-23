/**
 * SyncStatusBadge.tsx
 * Floating teal/amber/red pill showing online status + queue count.
 * Mounts in the top bar alongside other status indicators.
 */
import React from 'react';
import { useAtomValue } from 'jotai';
import { syncStatusAtom, syncQueueCountAtom, isOfflineModeAtom, lastSyncedAtAtom } from '../lib/atoms';
import { useSyncEngine } from '../lib/syncEngine';
import { Wifi, WifiOff, RefreshCw, CloudOff, AlertCircle } from 'lucide-react';
import { tr, trf, getI18nLang } from '../lib/i18n';

function formatLastSync(iso: string | null): string {
    if (!iso) return tr('Never');
    const d = new Date(iso);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return tr('Just now');
    if (diffMin < 60) return trf('{m}m ago', { m: diffMin });
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return trf('{h}h ago', { h: diffH });
    return d.toLocaleDateString(getI18nLang() === 'es' ? 'es-MX' : 'en-US', { month: 'short', day: 'numeric' });
}

export const SyncStatusBadge: React.FC = () => {
    const syncStatus = useAtomValue(syncStatusAtom);
    const queueCount = useAtomValue(syncQueueCountAtom);
    const isOffline = useAtomValue(isOfflineModeAtom);
    const lastSynced = useAtomValue(lastSyncedAtAtom);
    const { runSync } = useSyncEngine();

    const isActuallyOnline = navigator.onLine && !isOffline;

    // Determine color and status label
    let statusColor = '#4ade80'; // Default online green
    let label = '';   // empty while online: the dot alone says it
    let isPulsating = true;

    if (isOffline || !navigator.onLine) {
        statusColor = '#fbbf24'; // Offline orange
        label = tr('OFFLINE');
    } else if (syncStatus === 'syncing') {
        statusColor = '#38bdf8'; // Syncing blue
        label = tr('SYNCING');
    } else if (syncStatus === 'error') {
        statusColor = '#f87171'; // Error red
        label = tr('SYNC ERR');
    } else if (queueCount > 0) {
        statusColor = '#fbbf24'; // Pending orange
        label = trf('{n} PENDING', { n: queueCount });
    }

    const summary = trf('{label} · Last sync: {time}', { label: label || tr('Online'), time: formatLastSync(lastSynced) });

    return (
        <button
            type="button"
            onClick={() => runSync(false)}
            title={summary}
            aria-label={`${tr('Sync now')}. ${summary}`}
            className="flex items-center gap-2 px-2 py-1 rounded-full transition-all hover:bg-white/5 active:scale-95"
        >
            {/* Pulsating Indicator */}
            <div className="relative flex h-2 w-2">
                {isPulsating && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                        style={{ backgroundColor: statusColor }}></span>
                )}
                <span className="relative inline-flex rounded-full h-2 w-2"
                    style={{ backgroundColor: statusColor }}></span>
            </div>

            {/* Label + Queue Count */}
            <span className="text-[10px] font-black uppercase tracking-widest opacity-40 group-hover:opacity-100 transition-opacity"
                style={{ color: statusColor }}>
                {label}
            </span>

            {queueCount > 0 && !label && (
                <span className="px-1 py-0.5 rounded-sm text-[8px] font-black"
                    style={{ background: `${statusColor}20`, color: statusColor }}>
                    {queueCount}
                </span>
            )}
        </button>
    );
};
