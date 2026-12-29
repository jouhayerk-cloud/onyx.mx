import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Lightbulb, LoaderCircle, Sun, View, X } from 'lucide-react';
import { arCardUrl } from '../../lib/arCard';
import type { Item3DInfo, Item3DVariant } from '../../lib/artifactUtils';
import { arPreview, isNativeArAvailable } from '../../lib/companionHardware';
import { tr, trf } from '../../lib/i18n';
import toast from '../onyxIsland/notify/toast';

function formatVariantLabel(v: Item3DVariant, hasMixedLit: boolean, maxPiece: number): string {
    if (maxPiece === 1 && hasMixedLit) return v.lit ? tr('Lights on') : tr('Lights off');
    if (maxPiece > 1 && hasMixedLit && v.lit) return trf('Piece {n} · Lit', { n: v.piece });
    return trf('Piece {n}', { n: v.piece });
}

/** The only 3D mark of an inventory item: a bare AR icon beside the tag, for AR-ready pieces only (owner's rule, 25 Dec 2026). */
export function ArKey({ info, title, onRoom }: { info: Item3DInfo | null; title: string; onRoom: () => void }) {
    const [busy, setBusy] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [busyVariant, setBusyVariant] = useState<string | null>(null);
    const [litMode, setLitMode] = useState(false);

    const variants = info?.variants ?? [];
    const hasMulti = variants.length > 1;
    const maxPiece = useMemo(() => variants.reduce((max, v) => Math.max(max, v.piece), 1), [variants]);
    const hasLit = useMemo(() => variants.some(v => v.lit), [variants]);
    const hasMixedLit = useMemo(() => hasLit && variants.some(v => !v.lit), [hasLit, variants]);
    const pieceCount = useMemo(() => new Set(variants.map(v => v.piece)).size, [variants]);

    useEffect(() => {
        if (!pickerOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                setPickerOpen(false);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [pickerOpen]);

    if (!info?.arReady) return null;

    const open = async (e: MouseEvent) => {
        e.stopPropagation();
        if (busy) return;
        if (hasMulti) {
            setLitMode(false);
            setPickerOpen(true);
            return;
        }
        if (isNativeArAvailable()) {
            // The iPhone's own AR viewer. A model that is only in Drive takes about 12 s the first time.
            setBusy(true);
            const shown = await arPreview(info.webUsdzUrl, title, undefined, { tag: info.tag, version: info.driveUsdz?.sha256 ?? info.updatedAt });
            setBusy(false);
            if (shown) return;
            // The app has no new windows, so the AR page below cannot open there.
            if (info.viewerUrl) onRoom();
            else toast.error(tr('AR could not open. Check the connection and try again.'));
            return;
        }
        if (info.viewerUrl) onRoom();
        else window.open(arCardUrl(info.tag), '_blank', 'noopener'); // model only in Drive: no room page
    };

    const openVariant = async (v: Item3DVariant) => {
        if (busyVariant) return;
        if (isNativeArAvailable()) {
            setBusyVariant(v.name);
            const label = formatVariantLabel(v, hasMixedLit, maxPiece);
            const shown = await arPreview(
                v.isMain ? info.webUsdzUrl : null,
                `${title} · ${label}`,
                undefined,
                {
                    tag: info.tag,
                    name: v.isMain ? null : v.name,
                    version: v.version ?? info.updatedAt,
                }
            );
            setBusyVariant(null);
            if (!shown) {
                toast.error(tr('AR could not open. Check the connection and try again.'));
            }
            return;
        }
        if (v.isMain && info.viewerUrl) {
            setPickerOpen(false);
            onRoom();
            return;
        }
        const url = v.isMain ? arCardUrl(info.tag) : `${arCardUrl(info.tag)}&model=${encodeURIComponent(v.name)}`;
        window.open(url, '_blank', 'noopener');
    };

    const visibleVariants = hasMixedLit && maxPiece > 1
        ? (() => {
            const byPiece = new Map<number, Item3DVariant>();
            for (const v of variants) {
                const existing = byPiece.get(v.piece);
                if (!existing || v.lit === litMode) {
                    byPiece.set(v.piece, v);
                }
            }
            return Array.from(byPiece.values()).sort((a, b) => a.piece - b.piece);
        })()
        : variants;

    const countLabel = maxPiece > 1
        ? trf('{n} pieces', { n: pieceCount })
        : trf('{n} views', { n: variants.length });

    // ui-root: opts out of the glass that the slab theme puts on every button. The padding is the touch area (44 px on a
    // phone); the negative margin keeps it out of the layout.
    const label = busy ? tr('Preparing AR…') : (hasMulti ? tr('Select model') : tr('Open in AR'));
    const Icon = busy ? LoaderCircle : View;

    return (
        <>
            <button type="button" onClick={open} title={label} aria-label={label} aria-busy={busy}
                aria-haspopup={hasMulti ? 'dialog' : undefined}
                aria-expanded={hasMulti ? pickerOpen : undefined}
                className="ui-root inline-flex shrink-0 cursor-pointer p-[13px] -m-[13px] md:p-1.5 md:-m-1.5 text-(--ui-accent-text)! hover:opacity-70 transition-opacity">
                <Icon size={18} strokeWidth={2} aria-hidden="true" className={busy ? 'animate-spin' : undefined} />
            </button>
            {pickerOpen && createPortal(
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`${info.tag} · ${tr('Select model')}`}
                    onClick={e => { e.stopPropagation(); setPickerOpen(false); }}
                    className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-6"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#1b1715]/90 text-[#f5f5f0] shadow-2xl backdrop-blur-xl overflow-hidden"
                    >
                        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-white/10">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#d6d0c6] uppercase">
                                    <span>{info.tag}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{countLabel}</span>
                                </div>
                                <h2 className="mt-1 text-base font-semibold leading-snug text-[#f5f5f0] truncate">
                                    {title || info.tag}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPickerOpen(false)}
                                aria-label={tr('Close')}
                                className="ui-root inline-flex shrink-0 items-center justify-center w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-[#f5f5f0] cursor-pointer transition-colors"
                            >
                                <X size={18} aria-hidden="true" />
                            </button>
                        </div>

                        {hasMixedLit && maxPiece > 1 && (
                            <div className="px-4 pt-3">
                                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-white/10" role="group" aria-label={tr('Version')}>
                                    <button
                                        type="button"
                                        aria-pressed={!litMode}
                                        onClick={() => setLitMode(false)}
                                        className={`ui-root inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-full text-sm font-semibold cursor-pointer transition-colors ${!litMode ? 'bg-[#f5f5f0] text-[#15110f]' : 'text-[#f5f5f0] hover:bg-white/10'}`}
                                    >
                                        <Sun size={15} aria-hidden="true" />
                                        {tr('Daylight')}
                                    </button>
                                    <button
                                        type="button"
                                        aria-pressed={litMode}
                                        onClick={() => setLitMode(true)}
                                        className={`ui-root inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-full text-sm font-semibold cursor-pointer transition-colors ${litMode ? 'bg-[#f5f5f0] text-[#15110f]' : 'text-[#f5f5f0] hover:bg-white/10'}`}
                                    >
                                        <Lightbulb size={15} aria-hidden="true" />
                                        {tr('Lit')}
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="max-h-[55vh] overflow-y-auto p-3 flex flex-col gap-1.5">
                            {visibleVariants.map(v => {
                                const isBusyRow = busyVariant === v.name;
                                const RowIcon = isBusyRow ? LoaderCircle : (v.lit ? Lightbulb : (maxPiece === 1 && hasMixedLit ? Sun : View));
                                const rowLabel = formatVariantLabel(v, hasMixedLit, maxPiece);
                                return (
                                    <button
                                        key={v.name}
                                        type="button"
                                        disabled={Boolean(busyVariant)}
                                        aria-busy={isBusyRow}
                                        onClick={() => void openVariant(v)}
                                        className="ui-root flex items-center justify-between gap-3 w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-white/8 hover:bg-white/15 active:scale-[0.99] disabled:opacity-60 text-left text-[#f5f5f0] cursor-pointer transition-all"
                                    >
                                        <span className="flex items-center gap-3 min-w-0">
                                            <RowIcon size={18} aria-hidden="true" className={isBusyRow ? 'animate-spin shrink-0' : 'shrink-0 text-[#ffd59a]'} />
                                            <span className="text-sm font-semibold truncate">{rowLabel}</span>
                                        </span>
                                        <span className="text-xs text-[#b9b4aa] shrink-0">
                                            {isBusyRow ? tr('Preparing AR…') : tr('Open in AR')}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="px-4 pb-4 pt-2 border-t border-white/10">
                            <button
                                type="button"
                                onClick={() => {
                                    setPickerOpen(false);
                                    window.open(arCardUrl(info.tag), '_blank', 'noopener');
                                }}
                                className="ui-root inline-flex items-center justify-center gap-2 w-full min-h-[46px] rounded-full bg-white/12 hover:bg-white/20 text-sm font-semibold text-[#f5f5f0] cursor-pointer transition-colors"
                            >
                                <ExternalLink size={16} aria-hidden="true" />
                                {tr('Open 3D Stage')}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </>
    );
}
