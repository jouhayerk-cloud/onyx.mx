
import React, { useState, useEffect, useCallback } from 'react';
import { useAtom, useAtomValue } from 'jotai/react';
import { uploadItemDataAtom, userAtom } from '../../lib/atoms';
import { supabase } from '../../lib/supabase';
import { INVENTORY_SYNC_COLUMNS } from '../../lib/database';
import { RefreshCw } from 'lucide-react';
import { Key } from '../../components/ui';
import { tr, trf } from '../../lib/i18n';

interface InventoryStats {
    total: number;
    byStatus: Record<string, number>;
    byVendor: Record<string, number>;
    byCategory: Record<string, number>;
    recentlyAdded: { item_id: string; name: string; created_at: string }[];
}

function Breakdown({ data, title }: { data: Record<string, number>; title: string }) {
    const total = Object.values(data).reduce((a, b) => a + b, 0);
    const sorted = Object.entries(data).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (sorted.length === 0) return null;

    return (
        <section className="gb-card">
            <div className="gb-head"><h2>{title}</h2></div>
            <ul className="ctl-breakdown">
                {sorted.map(([key, count]) => (
                    <li key={key}>
                        <span>{key}</span>
                        <span className="gb-dim gb-num">{count.toLocaleString()}</span>
                        <div className="ctl-bar" aria-hidden="true">
                            <i style={{ width: `${total > 0 ? (count / total) * 100 : 0}%` }} />
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** Control panel with inventory counts by status, vendor and category, refreshed on demand. */
export function DatabaseStatsPanel() {
    const [stats, setStats] = useState<InventoryStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
    const [itemData, setItemData] = useAtom(uploadItemDataAtom);
    const user = useAtomValue(userAtom);
    const isDev = user?.role === 'Developer';

    const fetchStats = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const { data, error } = await supabase
                .from('inventory')
                .select('id, item_id, status, shape');

            if (error) throw error;

            const rows = (data || []) as { id: string; item_id: string; status: string; shape: string }[];

            const byStatus: Record<string, number> = {};
            const byVendor: Record<string, number> = {};
            const byCategory: Record<string, number> = {};

            for (const row of rows) {
                const status = row.status || 'Unknown';
                const vendor = row.item_id ? String(row.item_id).split('-')[0] : 'Unknown';
                const category = row.shape || 'Uncategorized';

                byStatus[status] = (byStatus[status] || 0) + 1;
                byVendor[vendor] = (byVendor[vendor] || 0) + 1;
                byCategory[category] = (byCategory[category] || 0) + 1;
            }

            setStats({
                total: rows.length,
                byStatus,
                byVendor,
                byCategory,
                recentlyAdded: [],
            });
            setLastRefreshed(new Date());
        } catch (err: any) {
            setError(err.message || 'Failed to fetch inventory stats.');
        }
        setLoading(false);
    }, []);

    const [delRequests, setDelRequests] = useState<any[]>([]);
    const [isActing, setIsActing] = useState<string | null>(null);

    const fetchDelRequests = useCallback(async () => {
        const { data: invData, error: invError } = await supabase
            .from('inventory')
            .select(INVENTORY_SYNC_COLUMNS)
            .eq('is_hidden', true);
        
        const { data: prodData, error: prodError } = await supabase
            .from('production')
            .select('*')
            .eq('is_hidden', true);

        const all = [...(invData || []), ...(prodData || [])].map(item => ({
            ...item,
            source: invData?.find(i => i.id === item.id) ? 'inventory' : 'production'
        }));
        
        if (!invError && !prodError) setDelRequests(all);
    }, []);

    const handleAuthorize = async (id: string, source: 'inventory' | 'production') => {
        if (!confirm(tr('Delete this record permanently?'))) return;
        setIsActing(id);
        try {
            const { error } = await supabase.from(source).delete().eq('id', id);
            if (error) throw error;
            fetchDelRequests();
            fetchStats();
        } catch (err: any) { alert(err.message); }
        setTimeout(() => setIsActing(null), 500);
    };

    const handleRestore = async (id: string, source: 'inventory' | 'production') => {
        setIsActing(id);
        try {
            const { error } = await supabase.from(source).update({ is_hidden: false, hidden_reason: null }).eq('id', id);
            if (error) throw error;
            fetchDelRequests();
            fetchStats();
        } catch (err: any) { alert(err.message); }
        setIsActing(null);
    };

    const handleSetBook = () => {
        const newV = prompt("Sync Override - WorkBook ID:", itemData.workbook || 'v326');
        if (newV) {
            setItemData(prev => ({ ...prev, workbook: newV }));
        }
    };

    useEffect(() => { fetchStats(); fetchDelRequests(); }, [fetchStats, fetchDelRequests]);

    if (loading && !stats) return <section className="gb-card"><p className="gb-note">{tr('Loading inventory…')}</p></section>;

    if (error) return (
        <section className="gb-card" role="alert">
            <div className="gb-head">
                <h2>{tr('Could not load the inventory')}</h2>
                <Key busy={loading} onClick={() => { fetchStats(); fetchDelRequests(); }}>{tr('Retry')}</Key>
            </div>
            <p className="gb-dim">{error}</p>
        </section>
    );

    if (!stats) return null;

    // undefined when no row has one of these statuses: shown as "—", not 0.
    const activeCount: number | undefined = stats.byStatus['YES'] || stats.byStatus['Active'] || stats.byStatus['active'] || stats.byStatus['Catalog'] || undefined;
    const kpis = [
        { label: tr('Items'), value: stats.total.toLocaleString() },
        {
            label: tr('Active'),
            value: activeCount?.toLocaleString() ?? '—',
            sub: activeCount && stats.total > 0 ? `${Math.round(activeCount / stats.total * 100)}%` : undefined,
        },
        { label: tr('Vendors'), value: Object.keys(stats.byVendor).length.toLocaleString() },
        { label: tr('Shapes'), value: Object.keys(stats.byCategory).length.toLocaleString() },
    ];

    return (
        <>
            <section className="gb-card">
                <div className="gb-head">
                    <h2>{tr('Inventory')}</h2>
                    {lastRefreshed && <span className="gb-dim gb-num">{trf('Updated {time}', { time: lastRefreshed.toLocaleTimeString() })}</span>}
                    <Key variant="quiet" iconOnly icon={<RefreshCw size={16} />} label={tr('Refresh')} busy={loading}
                        onClick={() => { fetchStats(); fetchDelRequests(); }} />
                </div>
                <dl className="ctl-kpis gb-num">
                    {kpis.map(k => (
                        <div key={k.label}>
                            <dt className="gb-dim">{k.label}</dt>
                            <dd>{k.value}{k.sub && <span className="gb-dim"> {k.sub}</span>}</dd>
                        </div>
                    ))}
                </dl>
                {isDev && (
                    <div className="gb-row ctl-split">
                        <span className="gb-row__main">
                            <b>{tr('Workbook for sync')}</b>
                            <span className="gb-dim gb-num">{itemData.workbook || '—'}</span>
                        </span>
                        <Key onClick={handleSetBook}>{tr('Change')}</Key>
                    </div>
                )}
            </section>

            {delRequests.length > 0 && (
                <section className="gb-card">
                    <div className="gb-head">
                        <h2>{tr('Waiting for deletion')}</h2>
                        <span className="gb-dim gb-num">{delRequests.length}</span>
                    </div>
                    <ul className="gb-list">
                        {delRequests.map(req => (
                            <li key={req.id} className="gb-row">
                                <span className="gb-row__main">
                                    <b className="gb-num">{req.item_id || req.itemId}</b>
                                    <span className="gb-dim">{req.source === 'inventory' ? tr('Inventory') : tr('Production')} · {req.shape || tr('Unknown')}</span>
                                </span>
                                <span className="ctl-acts">
                                    <Key disabled={isActing === req.id} onClick={() => handleRestore(req.id, req.source)}>{tr('Restore')}</Key>
                                    <Key variant="stop" disabled={isActing === req.id} onClick={() => handleAuthorize(req.id, req.source)}>{tr('Delete permanently')}</Key>
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            <div className="ctl-grid">
                <Breakdown data={stats.byStatus} title={tr('By status')} />
                <Breakdown data={stats.byVendor} title={tr('By vendor')} />
                <Breakdown data={stats.byCategory} title={tr('By shape')} />
            </div>

            {isDev && (
                <section className="gb-card">
                    <div className="gb-head"><h2>{tr('Reset data')}</h2></div>
                    <ul className="gb-list">
                        <li className="gb-row">
                            <span className="gb-row__main ctl-wrap">
                                <b>{tr('Delete cloud inventory')}</b>
                                <span className="gb-dim">{tr('Removes every inventory item from the cloud. This cannot be undone.')}</span>
                            </span>
                            <span className="ctl-acts">
                                <Key variant="stop" onClick={async () => {
                                    if (!confirm(tr('Delete every inventory item from the cloud? This cannot be undone.'))) return;
                                    try {
                                        const { error } = await supabase.from('inventory').delete().neq('item_id', 'FORCE');
                                        if (error) throw error;
                                        fetchStats();
                                    } catch (err: any) { alert(err.message); }
                                }}>{tr('Delete all')}</Key>
                            </span>
                        </li>
                        <li className="gb-row">
                            <span className="gb-row__main ctl-wrap">
                                <b>{tr('Clear data on this device')}</b>
                                <span className="gb-dim">{tr('Deletes the local copy, reloads the app and syncs again.')}</span>
                            </span>
                            <span className="ctl-acts">
                                <Key variant="stop" onClick={async () => {
                                    const dbs = await window.indexedDB.databases();
                                    await Promise.all(dbs.filter((d: any) => d.name?.startsWith('onyxdb')).map((d: any) => window.indexedDB.deleteDatabase(d.name!)));
                                    window.location.reload();
                                }}>{tr('Clear and reload')}</Key>
                            </span>
                        </li>
                    </ul>
                </section>
            )}
        </>
    );
}
