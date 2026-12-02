import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { buildCrateCatalogData } from '../../lib/crateCatalogPdf';
import { normalizeInventoryData } from '../../lib/utils';

// Public, no sign-in: the `artifact` edge function serves the curated crate record (service role, server side).
const ARTIFACT_FN = `${import.meta.env.VITE_SUPABASE_URL || ''}/functions/v1/artifact`;

/**
 * Live HTML version of the Crate Catalog PDF, opened by the crate QR (?crateid=<logistics id>).
 * Renders from current data, so it always matches the crate as it is now.
 */
export const CrateLiveView: React.FC<{ crateId: string; onClose?: () => void }> = ({ crateId, onClose }) => {
    const [allCrates, setAllCrates] = useState<any[] | null>(null);
    const [allInventory, setAllInventory] = useState<any[]>([]);
    const [error, setError] = useState('');

    useEffect(() => {
        fetch(`${ARTIFACT_FN}?crateid=${encodeURIComponent(crateId)}&format=json`)
            .then(r => r.json())
            .then(body => {
                if (!body?.found) return setError('not found');
                // Same shape as inventoryAtom rows (DataSyncProvider).
                setAllInventory((body.items || []).map((x: any) => ({ ...x, row: x.id, data: normalizeInventoryData(x) })));
                setAllCrates(body.crates || []);
            })
            .catch(e => setError(String(e)));
    }, [crateId]);

    const crate = useMemo(() => {
        const root = allCrates?.find(c => String(c.id) === crateId);
        return root ? buildCrateCatalogData([root], allCrates!, allInventory)[0] : null;
    }, [allCrates, allInventory, crateId]);

    const status = error
        ? `Could not load crate: ${error}`
        : !allCrates
          ? 'Loading crate...'
          : !crate
            ? `Crate ${crateId} not found.`
            : '';

    return (
        <div className="ui-root fixed inset-0 z-[10000] overflow-y-auto bg-white text-slate-900">
            {onClose && (
                <button
                    onClick={onClose}
                    aria-label="Close crate"
                    className="fixed top-4 right-4 p-3 rounded-full bg-black/5 hover:bg-black/10 text-slate-600"
                >
                    <X className="w-5 h-5" />
                </button>
            )}
            <div className="max-w-5xl mx-auto px-4 py-8">
                {status && <p className="text-slate-500">{status}</p>}
                {crate && (
                    <>
                        <p className="text-xs font-semibold tracking-widest text-slate-500">
                            CRATE CATALOG · {crate.kindLabel}{crate.packedDateLabel ? ` · ${crate.packedDateLabel}` : ''}
                        </p>
                        <h1 className="mt-1 text-3xl font-bold">{crate.dynamicId}</h1>
                        <p className="mt-2 text-sm text-slate-600">
                            {crate.widthCm} × {crate.lengthCm} × {crate.heightCm} cm · Net {crate.netWeightKg.toFixed(1)} kg · Brute{' '}
                            {crate.bruteWeightKg ? `${crate.bruteWeightKg.toFixed(1)} kg` : '—'} · Fill {crate.fillPct.toFixed(0)}% ·{' '}
                            {crate.totalUnits} units
                        </p>
                        {crate.notes && <p className="mt-2 text-sm whitespace-pre-wrap">{crate.notes}</p>}

                        <ul className="mt-6 divide-y divide-slate-200 border-y border-slate-200">
                            {crate.items.map((it, i) => (
                                <li key={`${it.rowId}-${i}`} className="flex gap-4 py-3 items-center">
                                    <div className="w-20 h-20 shrink-0 flex items-center justify-center bg-slate-50 rounded">
                                        {(it.cutoutUrl || it.fallbackPhotoUrl) && (
                                            <img
                                                src={it.cutoutUrl || it.fallbackPhotoUrl}
                                                alt={it.title}
                                                loading="lazy"
                                                className="max-w-full max-h-full object-contain"
                                            />
                                        )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-bold">{it.cleanTagDisplay}</p>
                                        <p className="font-semibold truncate">{it.title}</p>
                                        <p className="text-xs text-slate-600">
                                            {[it.color, it.material].filter(Boolean).join(' · ')}
                                            {it.widthCm ? ` · ${it.widthCm} × ${it.heightCm} × ${it.lengthCm} cm` : ''}
                                            {it.unitWeightKg ? ` · ${it.unitWeightKg.toFixed(1)} kg` : ''}
                                        </p>
                                        {it.packetIn && <p className="text-xs font-semibold">Packed inside {it.packetIn}</p>}
                                    </div>
                                    <div className="text-right shrink-0">
                                        <p className="font-bold">×{it.qty}</p>
                                        <p className="text-[11px] text-slate-500 font-mono">{it.fullTagLine}</p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </div>
        </div>
    );
};
