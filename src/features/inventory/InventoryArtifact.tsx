import React, { useState, useMemo, useEffect, useRef } from 'react';
import { usePinchZoomRegion } from '../../lib/usePinchZoomRegion';
import { createPortal } from 'react-dom';
import { useAtomValue, useAtom } from 'jotai';
import {
    inventoryAtom,
    financeDataAtom,
    exchangeRateAtom,
    showFinancialsAtom,
    currencyModeAtom,
    logisticsDataAtom,
    inventoryArtifactConfigAtom,
    userAtom
} from '../../lib/atoms';
import {
    normalizeInventoryData,
    calculateCodesAndPrices,
    getCleanImageUrl,
    isVideoFile,
    getStatusClass,
    cmToImperial,
    formatWeightImperialOnly
} from '../../lib/utils';
import { vendors, DEFAULT_EXCHANGE_RATE } from '../../lib/consts';
import { INVENTORY_SYNC_COLUMNS } from '../../lib/database';
import {
    X,
    Package,
    LayoutList,
    LayoutGrid,
    Layout,
    Maximize2,
    Minimize2,
    Copy,
    Check,
    Printer,
    MessageSquare,
    ExternalLink,
    Box,
    Layers,
    View,
    HardDrive,
    Image as ImageIcon,
    Sparkles
} from 'lucide-react';
import { getItem3DInfo, type Item3DInfo } from '../../lib/artifactUtils';
import { arPreview, isNativeArAvailable } from '../../lib/companionHardware';
import { Model3DModal } from '../../components/Model3DModal';
import { describeAxoIcon, getAxoIcon, peekAxoIcon } from '../../lib/axoIconCache';
import { tr } from '../../lib/i18n';
import { ItemVideo } from '../../components/ItemVideo';
import { ItemTag, resolveItemTag } from '../../components/ui/ItemTag';
import toast from '../onyxIsland/notify/toast';

export interface InventoryArtifactProps {
    ids: (string | number)[];
    onClose: () => void;
    initialView?: 'list' | 'grid' | 'gallery';
    viewMode?: 'modal' | 'sidebar' | 'embedded';
    title?: string;
    onItemClick?: (item: any) => void;
    onStageForPrint?: (items: any[]) => void;
    onAskAgent?: (item: any) => void;
    onOpenPublicTag?: (tagId: string) => void;
    onOpenFullDetails?: (item: any) => void;
}

const PUBLIC_LIKE_ROLES = new Set(['ClientViewer', 'Client']);

function resolveVendorColor(code: string | undefined): string {
    if (!code) return 'var(--ui-accent, #00AEEF)';
    const upper = String(code).trim().toUpperCase();
    const entry = (vendors as Record<string, { name: string; color: string }>)[upper];
    if (entry?.color) return entry.color;
    for (const v of Object.values(vendors as Record<string, { name: string; color: string }>)) {
        if (v.name.toUpperCase() === upper) return v.color;
    }
    return 'var(--ui-accent, #00AEEF)';
}

function splitUrlList(raw: unknown): string[] {
    if (!raw) return [];
    if (Array.isArray(raw)) {
        return raw.flatMap(entry => {
            if (typeof entry === 'string') return [entry.trim()];
            if (entry && typeof entry === 'object') {
                const u = (entry as any).url || (entry as any).src || (entry as any).cutoutUrl || (entry as any).png;
                return typeof u === 'string' ? [u.trim()] : [];
            }
            return [];
        }).filter(Boolean);
    }
    const str = String(raw).trim();
    if (!str) return [];
    if (str.startsWith('[') && str.endsWith(']')) {
        try {
            const parsed = JSON.parse(str);
            if (Array.isArray(parsed)) return splitUrlList(parsed);
        } catch {
            // fall through to comma split
        }
    }
    return str.split(',').map(s => s.trim()).filter(Boolean);
}

function collectArtifactMedia(norm: any, rawData: any): { photos: string[]; cutouts: string[]; all: string[] } {
    const cutouts: string[] = [];
    const photos: string[] = [];
    const pushUnique = (list: string[], url: string) => {
        const clean = getCleanImageUrl(url) || url.trim();
        if (clean && !list.includes(clean)) list.push(clean);
    };

    const cutoutSources = [
        norm.generatedPngUrl,
        rawData?.generated_png_url,
        rawData?.cutout_url,
        norm.cutoutUrl,
        rawData?.cutouts,
        norm.cutouts,
    ];
    for (const src of cutoutSources) {
        for (const u of splitUrlList(src)) pushUnique(cutouts, u);
    }

    const photoSources = [
        norm.image_url,
        rawData?.item_image,
        norm.mediaUrls,
        rawData?.media_urls,
        norm.generatedImageUrls,
        rawData?.generated_image_urls,
    ];
    for (const src of photoSources) {
        for (const u of splitUrlList(src)) pushUnique(photos, u);
    }

    const all = [...cutouts];
    for (const p of photos) {
        if (!all.includes(p)) all.push(p);
    }
    return { photos, cutouts, all };
}

export const WireframeIcon = ({ item, color }: { item: any; color?: string }) => {
    const req = useMemo(() => describeAxoIcon(item, color), [item, color]);
    const [src, setSrc] = useState<string | null>(() => peekAxoIcon(req.key));
    const hostRef = useRef<any>(null);

    useEffect(() => {
        const cached = peekAxoIcon(req.key);
        if (cached) { setSrc(cached); return; }
        setSrc(null);

        let active = true;
        const start = () => {
            getAxoIcon(req).then(url => { if (active && url) setSrc(url); });
        };

        const host = hostRef.current;
        if (!host || typeof IntersectionObserver === 'undefined') { start(); return () => { active = false; }; }

        const io = new IntersectionObserver((entries) => {
            if (entries.some(e => e.isIntersecting)) { io.disconnect(); start(); }
        }, { rootMargin: '400px' });
        io.observe(host);

        return () => { active = false; io.disconnect(); };
    }, [req]);

    if (!src) return <Package ref={hostRef} size={32} strokeWidth={1} />;
    return <img ref={hostRef} src={src} alt="" className="w-[92%] h-[92%] object-contain drop-shadow-md brightness-110 saturate-125" />;
};

export const InventoryArtifact = () => {
    const [config, setConfig] = useAtom(inventoryArtifactConfigAtom);
    if (!config.isOpen) return null;
    return (
        <InventoryArtifactInner
            ids={config.itemIds}
            onClose={() => setConfig({ ...config, isOpen: false })}
            viewMode={config.viewMode}
            title={config.title}
        />
    );
};

// ── Fullscreen Image Viewer ─────────────────────────────────────────────
const FullscreenImageViewer = ({ src, mediaUrls = [], initialIdx = 0, onClose }: { src: string; mediaUrls?: string[]; initialIdx?: number; onClose: () => void }) => {
    usePinchZoomRegion();
    const [currentIdx] = useState(initialIdx);
    const activeSrc = mediaUrls.length > 0 ? mediaUrls[currentIdx] : src;
    const isVideo = isVideoFile(activeSrc);
    return createPortal(
        <div className="fixed inset-0 z-100000 bg-black/95 backdrop-blur-3xl flex items-center justify-center animate-in fade-in duration-300" onClick={onClose}>
            <button onClick={onClose} className="absolute top-8 right-8 z-10 w-12 h-12 rounded-full border border-white/10 flex items-center justify-center text-white/40 hover:text-white transition-all"><X size={24} /></button>
            {isVideo ? (
                <ItemVideo src={activeSrc} controls autoPlay className="max-w-[90vw] max-h-[90vh] rounded-2xl" onClick={(e) => e.stopPropagation()} />
            ) : (
                <img key={currentIdx} src={getCleanImageUrl(activeSrc)} alt="" className="max-w-[90vw] max-h-[90vh] object-contain animate-in fade-in zoom-in-95 duration-300" onClick={(e) => e.stopPropagation()} />
            )}
        </div>, document.body
    );
};

export const InventoryArtifactInner: React.FC<InventoryArtifactProps> = ({
    ids,
    onClose,
    initialView,
    viewMode: propViewMode,
    title: propTitle,
    onItemClick,
    onStageForPrint,
    onAskAgent,
    onOpenPublicTag,
    onOpenFullDetails,
}) => {
    const [config, setConfig] = useAtom(inventoryArtifactConfigAtom);
    const viewMode = propViewMode || config.viewMode || 'modal';
    const isEmbedded = viewMode === 'embedded';
    const isSidebar = viewMode === 'sidebar';

    const user = useAtomValue(userAtom);
    const items = useAtomValue(inventoryAtom);
    const financeDocs = useAtomValue(financeDataAtom);
    const logisticsDocs = useAtomValue(logisticsDataAtom);
    const exchangeRate = useAtomValue(exchangeRateAtom) || DEFAULT_EXCHANGE_RATE;
    const showFinancials = useAtomValue(showFinancialsAtom);
    const currencyMode = useAtomValue(currencyModeAtom);

    const isPublicLike = !user?.role || PUBLIC_LIKE_ROLES.has(user.role);
    const canShowMxn = !isPublicLike && showFinancials;

    const [displayMode, setDisplayMode] = useState<'list' | 'grid' | 'gallery'>(
        config.displayMode || initialView || (isEmbedded ? 'grid' : 'gallery')
    );

    const [showViewer, setShowViewer] = useState(false);
    const [active3dModel, setActive3dModel] = useState<{ info: Item3DInfo; title: string } | null>(null);
    const [viewerIdx, setViewerIdx] = useState(0);
    const [viewerUrls, setViewerUrls] = useState<string[]>([]);
    const [selectedEmbeddedId, setSelectedEmbeddedId] = useState<string | null>(null);
    const [embeddedMediaTab, setEmbeddedMediaTab] = useState<'all' | 'cutout' | 'axo' | 'specs'>('all');
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [isFetchingMissing, setIsFetchingMissing] = useState(false);

    const targetIds = useMemo(() => {
        const safeIds = Array.isArray(ids) ? ids : (ids ? [ids] : []);
        return safeIds.map(id => String(id)).filter(Boolean);
    }, [ids]);

    const filteredItems = useMemo(() => {
        const logMap = new Map();
        logisticsDocs.forEach(l => {
            const rel = l.related_ids || l.related_inventory_ids || '';
            const relArray = typeof rel === 'string' ? rel.split(',').map(s => s.trim()) : Array.isArray(rel) ? rel.map(id => String(id)) : [];
            relArray.forEach(rid => {
                if (!logMap.has(rid)) logMap.set(rid, []);
                logMap.get(rid).push(l);
            });
        });
        return targetIds.map(id => {
            const baseItem = items.find(i => {
                const norm = i.data || i;
                return String(i.row) === id
                    || String(norm.id) === id
                    || String(norm.item_id).toUpperCase() === id.toUpperCase()
                    || String(norm.book_barcode).toUpperCase() === id.toUpperCase();
            });
            if (baseItem) return { ...baseItem, logistics: logMap.get(id) || [], artifactType: 'inventory' };

            const logItem = logisticsDocs.find(l => String(l.id) === id || String(l.crate_id) === id);
            if (logItem) return { data: logItem, row: logItem.id, artifactType: 'logistics' };

            return null;
        }).filter((item): item is NonNullable<typeof item> => Boolean(item));
    }, [targetIds, items, logisticsDocs]);

    const { partialPayIds, fullPayIds } = useMemo(() => {
        const pIds = new Set<string>();
        const fIds = new Set<string>();
        financeDocs.forEach(d => {
            const rel = d.related_ids || d.related_inventory_ids || '';
            const relArray = typeof rel === 'string' ? rel.split(',').map(s => s.trim()) : Array.isArray(rel) ? rel.map(id => String(id)) : [];
            if (String(d.status).toLowerCase().includes('partial')) relArray.forEach(id => pIds.add(id));
            else if (d.status === 'Paid') relArray.forEach(id => fIds.add(id));
        });
        return { partialPayIds: pIds, fullPayIds: fIds };
    }, [financeDocs]);

    const [fetchedItems, setFetchedItems] = useState<any[]>([]);
    const attemptedIdsRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        const resolvedIds = new Set([
            ...filteredItems.map(fi => String(fi.row)),
            ...filteredItems.map(fi => String(fi.data?.id)),
            ...filteredItems.map(fi => String(fi.data?.item_id || '').toUpperCase()),
            ...filteredItems.map(fi => String(fi.data?.book_barcode || '').toUpperCase()),
            ...fetchedItems.map(fi => String(fi.row)),
            ...fetchedItems.map(fi => String(fi.data?.item_id || '').toUpperCase()),
            ...fetchedItems.map(fi => String(fi.data?.book_barcode || '').toUpperCase()),
        ]);
        const missingIds = targetIds.filter(
            id => !resolvedIds.has(id) && !resolvedIds.has(id.toUpperCase()) && !attemptedIdsRef.current.has(id)
        );
        if (missingIds.length > 0) {
            missingIds.forEach(id => attemptedIdsRef.current.add(id));
            setIsFetchingMissing(true);
            import('../../lib/supabase').then(async ({ supabase }) => {
                try {
                    const numericIds = missingIds.filter(id => /^\d+$/.test(id));
                    const clauses: string[] = [];
                    if (numericIds.length > 0) {
                        clauses.push(`id.in.(${numericIds.join(',')})`);
                    }
                    clauses.push(`item_id.in.(${missingIds.join(',')})`);
                    clauses.push(`book_barcode.in.(${missingIds.join(',')})`);
                    const { data } = await supabase.from('inventory').select(INVENTORY_SYNC_COLUMNS).or(clauses.join(','));
                    if (data) {
                        setFetchedItems(prev => {
                            const known = new Set(prev.map(p => String(p.row)));
                            const additions = data.filter(d => !known.has(String(d.id))).map(d => ({ row: d.id, data: d }));
                            return additions.length > 0 ? [...prev, ...additions] : prev;
                        });
                    }
                } finally {
                    setIsFetchingMissing(false);
                }
            });
        }
    }, [targetIds, filteredItems, fetchedItems]);

    const allResolvedItems = useMemo(() => {
        const combined = [...filteredItems, ...fetchedItems];
        const seen = new Set();
        return combined.filter(item => {
            const id = String(item.row || item.data?.id);
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
        });
    }, [filteredItems, fetchedItems]);

    const aggregateFinancials = useMemo(() => {
        let listValue = 0;
        let retailUsdTotal = 0;
        let totalUnits = 0;
        let netPaid = 0;
        let taxes = 0;
        allResolvedItems.forEach((item: any) => {
            const isLog = item.artifactType === 'logistics';
            const data = item.data || item;
            const qty = Number(data.quantity || 1);
            totalUnits += qty;
            if (isLog) {
                listValue += Number(data.cost_mxn || 0) * qty;
            } else {
                const norm = normalizeInventoryData(data);
                listValue += Number(norm.price || 0) * qty;
                const codes = calculateCodesAndPrices(norm as any, exchangeRate, String(norm.workbook || '826'));
                retailUsdTotal += Number(codes.bookRetail || 0) * qty;
            }
        });
        const relatedPayments = financeDocs.filter(d => {
            const rel = d.related_ids || d.related_inventory_ids || '';
            const relArray = typeof rel === 'string' ? rel.split(',').map(s => s.trim()) : Array.isArray(rel) ? rel.map(id => String(id)) : [];
            return relArray.some(rid => targetIds.includes(rid));
        });
        relatedPayments.forEach(p => { netPaid += (p.amount || 0); taxes += (p.commission || 0); });
        return { listValue, retailUsdTotal, totalUnits, netPaid, taxes, total: netPaid + taxes };
    }, [allResolvedItems, financeDocs, targetIds, exchangeRate]);

    // Auto-select first resolved item when embedded inspector has none selected
    useEffect(() => {
        if (!isEmbedded || allResolvedItems.length === 0) return;
        const stillExists = selectedEmbeddedId && allResolvedItems.some(i => String(i.row || i.data?.id) === selectedEmbeddedId);
        if (!stillExists) {
            setSelectedEmbeddedId(String(allResolvedItems[0].row || allResolvedItems[0].data?.id));
        }
    }, [isEmbedded, allResolvedItems, selectedEmbeddedId]);

    if (!isEmbedded && (!config.isOpen || allResolvedItems.length === 0)) return null;

    const getStatusLabel = (s: string) => s === 'GREEN' ? tr('Paid') : s === 'YELLOW' ? tr('Requested') : s === 'RED' ? tr('Partial') : tr('New');

    const handleCopyTag = (e: React.MouseEvent, barcode: string) => {
        e.stopPropagation();
        if (!barcode) return;
        navigator.clipboard?.writeText(barcode);
        setCopiedId(barcode);
        toast.success(`${tr('Copied')} ${barcode}`);
        setTimeout(() => setCopiedId(curr => (curr === barcode ? null : curr)), 1600);
    };

    const handleItemAction = (item: any, urls: string[], idx: number) => {
        if (onItemClick) {
            onItemClick(item);
            return;
        }
        if (isEmbedded) {
            setSelectedEmbeddedId(String(item.row || item.data?.id));
            return;
        }
        if (urls.length > 0) {
            setViewerUrls(urls);
            setViewerIdx(idx);
            setShowViewer(true);
        }
    };

    // ── Embedded Inline Studio Viewer (Home / CratePackingManager) ──────────
    if (isEmbedded) {
        if (targetIds.length === 0) {
            return (
                <div className="ui-root w-full h-full flex flex-col items-center justify-center p-6 text-center gap-3">
                    <Package size={32} className="opacity-30" style={{ color: 'var(--ui-dim)' }} />
                    <div className="text-sm font-semibold" style={{ color: 'var(--ui-ink)' }}>{tr('No item selected')}</div>
                    <div className="text-xs max-w-xs" style={{ color: 'var(--ui-dim)' }}>
                        {tr('Pick an item from Fast Search or ask OnyxChan to inspect a tag ID.')}
                    </div>
                </div>
            );
        }

        if (isFetchingMissing && allResolvedItems.length === 0) {
            return (
                <div className="ui-root w-full h-full flex flex-col gap-3 p-4">
                    <div className="h-9 rounded-lg animate-pulse" style={{ background: 'var(--ui-well)' }} />
                    <div className="h-48 rounded-xl animate-pulse" style={{ background: 'var(--ui-well)' }} />
                    <div className="h-24 rounded-xl animate-pulse" style={{ background: 'var(--ui-well)' }} />
                </div>
            );
        }

        if (allResolvedItems.length === 0) {
            return (
                <div className="ui-root w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2">
                    <Package size={28} className="opacity-35" style={{ color: 'var(--ui-dim)' }} />
                    <div className="text-xs font-semibold" style={{ color: 'var(--ui-ink)' }}>{tr('No matching items found')}</div>
                    <div className="text-[11px]" style={{ color: 'var(--ui-dim)' }}>{targetIds.join(', ')}</div>
                </div>
            );
        }

        const focusedItem = !onItemClick
            ? (allResolvedItems.find(i => String(i.row || i.data?.id) === selectedEmbeddedId) || allResolvedItems[0])
            : null;

        const renderFocusedSpotlight = () => {
            if (!focusedItem) return null;
            const isLog = focusedItem.artifactType === 'logistics';
            const rawData = focusedItem.data || focusedItem;
            const norm = isLog ? {
                id: rawData.id,
                price: rawData.cost_mxn,
                quantity: rawData.quantity || 1,
                shape: String(rawData.type || tr('Unit')).toUpperCase(),
                shortDescription: rawData.description || tr('Logistic Unit'),
                color: rawData.vendors || 'N/A',
                material: rawData.status || 'N/A',
                vendor: rawData.vendors,
                width_cm: rawData.width_cm || rawData.w,
                height_cm: rawData.height_cm || rawData.h,
                length_cm: rawData.length_cm || rawData.l,
                weight_kg: rawData.weight_kg,
                book_barcode: rawData.crate_id || rawData.id,
            } : normalizeInventoryData(rawData);

            const book = String(norm.workbook || '826');
            const calculated = !isLog ? calculateCodesAndPrices(norm as any, exchangeRate, book) : { bookBarcode: norm.book_barcode, bookRetail: 0, bookAqCode: '', bookLandCode: '' };
            const tagParts = !isLog ? resolveItemTag(rawData, { exchangeRate, workbook: book }) : null;
            const displayTag = tagParts?.barcode || calculated.bookBarcode || String(norm.id || '');
            const media = isLog ? { photos: [], cutouts: [], all: [] } : collectArtifactMedia(norm, rawData);
            const model3d = !isLog ? getItem3DInfo(rawData) : null;
            const activeMediaList = embeddedMediaTab === 'cutout' ? media.cutouts : media.all;
            const heroUrl = activeMediaList[0];

            return (
                <div
                    className="rounded-xl p-3 flex flex-col gap-3 shrink-0"
                    style={{
                        background: 'var(--ui-surface)',
                        border: '1px solid var(--ui-edge)',
                    }}
                >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="flex flex-col gap-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                {!isLog ? (
                                    <ItemTag item={rawData} exchangeRate={exchangeRate} workbook={book} hideCode={isPublicLike} />
                                ) : (
                                    <span className="text-xs font-bold px-2 py-0.5 rounded" style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)' }}>{displayTag}</span>
                                )}
                                <button
                                    type="button"
                                    onClick={(e) => handleCopyTag(e, displayTag)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors"
                                    style={{ background: 'var(--ui-well)', color: 'var(--ui-dim)' }}
                                    title={tr('Copy Tag ID')}
                                >
                                    {copiedId === displayTag ? <Check size={12} /> : <Copy size={12} />}
                                    <span>{copiedId === displayTag ? tr('Copied') : tr('Copy')}</span>
                                </button>
                            </div>
                            <h3 className="text-sm font-bold truncate" style={{ color: 'var(--ui-ink)' }}>
                                {[norm.shape, norm.shortDescription || norm.detailedDescription].filter(Boolean).join(' · ') || displayTag}
                            </h3>
                            <div className="text-[11px]" style={{ color: 'var(--ui-dim)' }}>
                                {[norm.color, norm.material, `Qty ×${norm.quantity || 1}`].filter(Boolean).join(' · ')}
                            </div>
                        </div>

                        <div className="text-right shrink-0">
                            {!isLog && Number(calculated.bookRetail || 0) > 0 && (
                                <div className="text-base font-extrabold tabular-figures" style={{ color: 'var(--ui-accent-text)' }}>
                                    ${Math.ceil(Number(calculated.bookRetail)).toLocaleString()} USD
                                </div>
                            )}
                            {canShowMxn && Number(norm.price || 0) > 0 && (
                                <div className="text-[11px] font-semibold tabular-figures" style={{ color: 'var(--ui-dim)' }}>
                                    ${Math.ceil(Number(norm.price)).toLocaleString()} MXN
                                    {currencyMode === 'USD' ? ` (~$${Math.ceil(Number(norm.price) / exchangeRate).toLocaleString()} USD)` : ''}
                                </div>
                            )}
                            {canShowMxn && (calculated.bookAqCode || calculated.bookLandCode) && (
                                <div className="text-[10px] font-mono mt-0.5" style={{ color: 'var(--ui-faint)' }}>
                                    {calculated.bookAqCode ? `AQ ${calculated.bookAqCode}` : ''}
                                    {calculated.bookAqCode && calculated.bookLandCode ? ' · ' : ''}
                                    {calculated.bookLandCode ? `LD ${calculated.bookLandCode}` : ''}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Media stage switcher */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1">
                            {([
                                { id: 'all', label: tr('Photos'), icon: ImageIcon, count: media.all.length },
                                { id: 'cutout', label: tr('Cutouts'), icon: Sparkles, count: media.cutouts.length },
                                { id: 'axo', label: tr('Axo'), icon: Box },
                                { id: 'specs', label: tr('Specs'), icon: Layers },
                            ] as const).map(tab => {
                                const IconComp = tab.icon;
                                const active = embeddedMediaTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setEmbeddedMediaTab(tab.id)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors"
                                        style={{
                                            background: active ? 'var(--ui-on)' : 'transparent',
                                            color: active ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                            border: active ? '1px solid var(--ui-edge-hi)' : '1px solid transparent',
                                        }}
                                    >
                                        <IconComp size={12} />
                                        <span>{tab.label}</span>
                                        {'count' in tab && tab.count > 0 ? <span className="opacity-65">({tab.count})</span> : null}
                                    </button>
                                );
                            })}
                        </div>
                        {activeMediaList.length > 0 && embeddedMediaTab !== 'axo' && embeddedMediaTab !== 'specs' && (
                            <button
                                type="button"
                                onClick={() => {
                                    setViewerUrls(activeMediaList);
                                    setViewerIdx(0);
                                    setShowViewer(true);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                                style={{ color: 'var(--ui-dim)' }}
                            >
                                <Maximize2 size={12} />
                                <span>{tr('Zoom')}</span>
                            </button>
                        )}
                    </div>

                    {embeddedMediaTab === 'specs' ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs p-2.5 rounded-lg" style={{ background: 'var(--ui-well)' }}>
                            <div>
                                <div className="text-[10px] uppercase" style={{ color: 'var(--ui-faint)' }}>{tr('Dimensions')}</div>
                                <div className="font-semibold tabular-figures" style={{ color: 'var(--ui-ink)' }}>
                                    {[norm.width_cm, norm.length_cm, norm.height_cm].filter(Boolean).join(' × ') || '—'} cm
                                </div>
                                <div className="text-[10px]" style={{ color: 'var(--ui-dim)' }}>
                                    {[norm.width_cm && cmToImperial(norm.width_cm), norm.length_cm && cmToImperial(norm.length_cm), norm.height_cm && cmToImperial(norm.height_cm)].filter(Boolean).join(' × ') || ''}
                                </div>
                            </div>
                            <div>
                                <div className="text-[10px] uppercase" style={{ color: 'var(--ui-faint)' }}>{tr('Weight')}</div>
                                <div className="font-semibold tabular-figures" style={{ color: 'var(--ui-ink)' }}>
                                    {norm.weight_kg ? `${norm.weight_kg} kg` : '—'}
                                </div>
                                <div className="text-[10px]" style={{ color: 'var(--ui-dim)' }}>
                                    {norm.weight_kg ? formatWeightImperialOnly(norm.weight_kg) : ''}
                                </div>
                            </div>
                            <div>
                                <div className="text-[10px] uppercase" style={{ color: 'var(--ui-faint)' }}>{tr('Status')}</div>
                                <div className="font-semibold" style={{ color: 'var(--ui-ink)' }}>
                                    {norm.status || tr('Active')}
                                </div>
                                <div className="text-[10px]" style={{ color: 'var(--ui-dim)' }}>Book {book}</div>
                            </div>
                        </div>
                    ) : (
                        <div
                            className="relative h-44 rounded-lg overflow-hidden flex items-center justify-center"
                            style={{ background: 'var(--ui-well)' }}
                        >
                            {embeddedMediaTab === 'axo' || !heroUrl ? (
                                <div className="w-40 h-40 flex items-center justify-center">
                                    <WireframeIcon item={norm} color={tagParts?.color} />
                                </div>
                            ) : isVideoFile(heroUrl) ? (
                                <ItemVideo src={heroUrl} controls className="w-full h-full object-contain" embedClassName="w-full h-full" />
                            ) : (
                                <img
                                    src={heroUrl}
                                    alt={displayTag}
                                    onClick={() => { setViewerUrls(activeMediaList); setViewerIdx(0); setShowViewer(true); }}
                                    className="w-full h-full object-contain cursor-zoom-in"
                                />
                            )}
                            {activeMediaList.length > 1 && embeddedMediaTab !== 'axo' && (
                                <div className="absolute bottom-2 right-2 flex items-center gap-1 bg-black/55 backdrop-blur-md rounded-md p-1">
                                    {activeMediaList.slice(0, 4).map((url, idx) => (
                                        <button
                                            key={url}
                                            type="button"
                                            onClick={() => { setViewerUrls(activeMediaList); setViewerIdx(idx); setShowViewer(true); }}
                                            className="w-7 h-7 rounded overflow-hidden border border-white/20 cursor-pointer"
                                        >
                                            <img src={url} alt="" className="w-full h-full object-cover" />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Action strip */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {model3d?.viewerUrl && (
                            <button
                                type="button"
                                onClick={() => setActive3dModel({ info: model3d, title: displayTag })}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-raise)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                            >
                                <Box size={13} aria-hidden="true" />
                                <span>{tr('View in 3D')}</span>
                            </button>
                        )}
                        {model3d?.webUsdzUrl && (
                            <a
                                rel="ar"
                                href={model3d.webUsdzUrl}
                                onClick={(e) => {
                                    if (!isNativeArAvailable()) return;
                                    e.preventDefault();
                                    void arPreview(model3d.webUsdzUrl!, displayTag);
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold"
                                style={{ background: 'var(--ui-raise)', color: 'var(--ui-accent-text)', border: '1px solid var(--ui-edge)' }}
                            >
                                <View size={13} aria-hidden="true" />
                                <span>{model3d.arReady ? tr('AR Ready') : tr('AR')}</span>
                            </a>
                        )}
                        {onStageForPrint && (
                            <button
                                type="button"
                                onClick={() => onStageForPrint([focusedItem])}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                            >
                                <Printer size={13} />
                                <span>{tr('+ Print')}</span>
                            </button>
                        )}
                        {onAskAgent && (
                            <button
                                type="button"
                                onClick={() => onAskAgent(focusedItem)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-raise)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                            >
                                <MessageSquare size={13} />
                                <span>{tr('Ask Chan')}</span>
                            </button>
                        )}
                        {onOpenFullDetails && (
                            <button
                                type="button"
                                onClick={() => onOpenFullDetails(focusedItem)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-raise)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                            >
                                <Box size={13} />
                                <span>{tr('3D / Details')}</span>
                            </button>
                        )}
                        {onOpenPublicTag && displayTag && (
                            <button
                                type="button"
                                onClick={() => onOpenPublicTag(displayTag)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-raise)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                            >
                                <ExternalLink size={13} />
                                <span>{tr('Public Tag')}</span>
                            </button>
                        )}
                    </div>
                    {!isPublicLike && model3d && (model3d.driveGlb || model3d.driveUsdz) && (
                        <div
                            className="flex items-center gap-2 flex-wrap px-2.5 py-1.5 rounded-lg text-[11px]"
                            style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)', color: 'var(--ui-dim)' }}
                        >
                            <HardDrive size={12} aria-hidden="true" />
                            <span className="font-semibold" style={{ color: 'var(--ui-ink)' }}>{tr('Drive Masters')}:</span>
                            {model3d.driveGlb && (
                                <a
                                    href={model3d.driveGlb.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 hover:underline"
                                    style={{ color: 'var(--ui-accent-text)' }}
                                >
                                    <span>GLB</span>
                                    <ExternalLink size={10} aria-hidden="true" />
                                </a>
                            )}
                            {model3d.driveUsdz && (
                                <a
                                    href={model3d.driveUsdz.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 hover:underline"
                                    style={{ color: 'var(--ui-accent-text)' }}
                                >
                                    <span>USDZ</span>
                                    <ExternalLink size={10} aria-hidden="true" />
                                </a>
                            )}
                        </div>
                    )}
                </div>
            );
        };

        return (
            <div className="ui-root w-full h-full flex flex-col gap-3 overflow-hidden">
                {showViewer && (
                    <FullscreenImageViewer
                        src={viewerUrls[viewerIdx]}
                        mediaUrls={viewerUrls}
                        initialIdx={viewerIdx}
                        onClose={() => setShowViewer(false)}
                    />
                )}
                {active3dModel?.info.viewerUrl && (
                    <Model3DModal
                        isOpen
                        onClose={() => setActive3dModel(null)}
                        viewerUrl={active3dModel.info.viewerUrl}
                        title={active3dModel.title}
                        usdzUrl={active3dModel.info.webUsdzUrl}
                        arReady={active3dModel.info.arReady}
                    />
                )}

                {/* Compact Embedded Header */}
                <div
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl shrink-0 flex-wrap"
                    style={{ background: 'var(--ui-bar)', border: '1px solid var(--ui-edge)' }}
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <Package size={16} style={{ color: 'var(--ui-accent-text)' }} />
                        <span className="text-xs font-bold uppercase tracking-wider truncate" style={{ color: 'var(--ui-ink)' }}>
                            {propTitle || tr('Manifest')}
                        </span>
                        <span className="text-[11px] tabular-figures" style={{ color: 'var(--ui-dim)' }}>
                            {allResolvedItems.length} {tr('items')} · {aggregateFinancials.totalUnits} {tr('units')}
                        </span>
                    </div>

                    <div className="flex items-center gap-2">
                        {canShowMxn && aggregateFinancials.listValue > 0 && (
                            <span className="text-[11px] font-semibold tabular-figures" style={{ color: 'var(--ui-dim)' }}>
                                ${Math.ceil(aggregateFinancials.listValue).toLocaleString()} MXN
                            </span>
                        )}
                        {onStageForPrint && allResolvedItems.length > 1 && (
                            <button
                                type="button"
                                onClick={() => onStageForPrint(allResolvedItems)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-raise)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                            >
                                <Printer size={12} />
                                <span>{tr('Stage All')}</span>
                            </button>
                        )}
                        <div className="flex items-center rounded-md p-0.5" style={{ background: 'var(--ui-well)' }}>
                            {(['list', 'grid'] as const).map(mode => (
                                <button
                                    key={mode}
                                    type="button"
                                    onClick={() => setDisplayMode(mode)}
                                    className="p-1.5 rounded cursor-pointer"
                                    style={{
                                        background: displayMode === mode ? 'var(--ui-on)' : 'transparent',
                                        color: displayMode === mode ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                    }}
                                    title={mode}
                                >
                                    {mode === 'list' ? <LayoutList size={13} /> : <LayoutGrid size={13} />}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto flex flex-col gap-3 pr-0.5">
                    {renderFocusedSpotlight()}

                    <div className={displayMode === 'list' ? 'flex flex-col gap-2' : 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'}>
                        {allResolvedItems.map((item: any) => {
                            const isLog = item.artifactType === 'logistics';
                            const data = item.data || item;
                            const norm = isLog ? {
                                id: data.id,
                                price: data.cost_mxn,
                                quantity: data.quantity || 1,
                                shape: String(data.type || tr('Unit')).toUpperCase(),
                                shortDescription: data.description || tr('Logistic Unit'),
                                color: data.vendors || 'N/A',
                                material: data.status || 'N/A',
                                vendor: data.vendors,
                                width_cm: data.width_cm || data.w,
                                book_barcode: data.crate_id || data.id,
                            } : normalizeInventoryData(data);

                            const book = String(norm.workbook || '826');
                            const calculated = !isLog ? calculateCodesAndPrices(norm as any, exchangeRate, book) : { bookBarcode: norm.book_barcode, bookRetail: 0 };
                            const payStatus = !isLog ? getStatusClass(norm as any, partialPayIds, fullPayIds) : (data.pay_req === 'true' || data.pay_req === 'paid' ? 'GREEN' : (data.cost_mxn > 0 ? 'YELLOW' : 'BLUE'));
                            const accentColor = payStatus === 'GREEN' ? '#22c55e' : payStatus === 'YELLOW' ? '#eab308' : payStatus === 'RED' ? '#ef4444' : '#38bdf8';
                            const media = !isLog ? collectArtifactMedia(norm, data) : { all: [] as string[] };
                            const row3d = !isLog ? getItem3DInfo(data) : null;
                            const mainImageUrl = media.all[0] || null;
                            const itemKey = String(item.row || norm.id);
                            const isSelected = !onItemClick && selectedEmbeddedId === itemKey;

                            return (
                                <div
                                    key={itemKey}
                                    onClick={() => handleItemAction(item, media.all, 0)}
                                    className={`flex gap-2.5 p-2.5 rounded-xl cursor-pointer transition-all ${
                                        displayMode === 'list' ? 'flex-row items-center' : 'flex-col'
                                    }`}
                                    style={{
                                        background: isSelected ? 'var(--ui-on)' : 'var(--ui-surface)',
                                        border: isSelected ? '1px solid var(--ui-accent)' : '1px solid var(--ui-edge)',
                                    }}
                                >
                                    <div
                                        className={`relative flex items-center justify-center rounded-lg overflow-hidden shrink-0 ${
                                            displayMode === 'list' ? 'w-14 h-14' : 'h-28 w-full'
                                        }`}
                                        style={{ background: 'var(--ui-well)' }}
                                    >
                                        {mainImageUrl ? (
                                            <img src={mainImageUrl} alt="" className="w-full h-full object-contain" />
                                        ) : (
                                            <WireframeIcon item={norm} color={resolveVendorColor(norm.vendor)} />
                                        )}
                                        <span
                                            className="absolute top-1.5 left-1.5 w-2 h-2 rounded-full"
                                            style={{ backgroundColor: accentColor }}
                                            title={getStatusLabel(payStatus || '')}
                                        />
                                        {row3d && (
                                            <span
                                                className="absolute bottom-1 right-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-black/65 backdrop-blur-md text-sky-200 border border-white/15"
                                                title={row3d.arReady ? tr('3D & AR Ready') : tr('3D Model Available')}
                                            >
                                                <Box size={9} aria-hidden="true" />
                                                {row3d.webUsdzUrl || row3d.arReady ? 'AR' : '3D'}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-1 min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-2">
                                            {!isLog ? (
                                                <ItemTag item={data} exchangeRate={exchangeRate} workbook={book} hideCode={isPublicLike} />
                                            ) : (
                                                <span className="text-xs font-bold truncate" style={{ color: 'var(--ui-ink)' }}>{calculated.bookBarcode}</span>
                                            )}
                                            <span className="text-[11px] font-bold tabular-figures shrink-0" style={{ color: 'var(--ui-accent-text)' }}>
                                                {!isLog && Number(calculated.bookRetail || 0) > 0
                                                    ? `$${Math.ceil(Number(calculated.bookRetail)).toLocaleString()} USD`
                                                    : (canShowMxn && norm.price ? `$${Math.ceil(Number(norm.price)).toLocaleString()}` : '')}
                                            </span>
                                        </div>
                                        <div className="text-xs font-semibold truncate" style={{ color: 'var(--ui-ink)' }}>
                                            {[norm.shape, norm.shortDescription].filter(Boolean).join(' ') || calculated.bookBarcode}
                                        </div>
                                        <div className="text-[11px] truncate" style={{ color: 'var(--ui-dim)' }}>
                                            {[norm.color, norm.material, `×${norm.quantity || 1}`].filter(Boolean).join(' · ')}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        );
    }

    // ── Modal & Sidebar Portal Presentation (existing callers) ─────────────
    const containerClasses = isSidebar
        ? 'fixed top-0 right-0 h-full w-full sm:w-[500px] z-[9999] animate-in slide-in-from-right duration-700 flex flex-col bg-transparent backdrop-blur-[60px]'
        : 'fixed inset-0 z-[9999] flex items-center justify-center p-0 animate-in fade-in duration-300 bg-transparent';

    const artifactContent = (
        <div className="ui-root relative w-full h-full flex flex-col overflow-hidden pointer-events-none">
            <div className={`absolute top-12 left-12 right-12 z-50 flex items-center justify-between pointer-events-auto transition-all duration-1000 ${isSidebar ? 'px-4 top-8' : ''}`}>
                <div className="flex items-center gap-6">
                    <Package size={24} className="text-white/40" />
                    <div className="flex flex-col">
                        <h2 className="text-xl md:text-2xl font-black text-white uppercase tracking-tight">{propTitle || tr('Manifest')}</h2>
                        <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-white/40">
                            {allResolvedItems.length} {tr('Linked Assets')} · {aggregateFinancials.totalUnits} {tr('units')}
                            {canShowMxn && aggregateFinancials.listValue > 0 ? ` · $${Math.ceil(aggregateFinancials.listValue).toLocaleString()} MXN` : ''}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                        <button onClick={() => setDisplayMode('list')} className={`p-2 transition-all ${displayMode === 'list' ? 'text-white' : 'text-white/25 hover:text-white/60'}`}><LayoutList size={16} /></button>
                        <button onClick={() => setDisplayMode('grid')} className={`p-2 transition-all ${displayMode === 'grid' ? 'text-white' : 'text-white/25 hover:text-white/60'}`}><LayoutGrid size={16} /></button>
                        <button onClick={() => setDisplayMode('gallery')} className={`p-2 transition-all ${displayMode === 'gallery' ? 'text-white' : 'text-white/25 hover:text-white/60'}`}><Layout size={16} /></button>
                    </div>
                    {isSidebar ? (
                        <button onClick={() => setConfig(prev => ({ ...prev, viewMode: 'modal' }))} className="p-2 text-white/30 hover:text-white/70 transition-all"><Maximize2 size={18} /></button>
                    ) : (
                        <button onClick={() => setConfig(prev => ({ ...prev, viewMode: 'sidebar' }))} className="p-2 text-white/30 hover:text-white/70 transition-all"><Minimize2 size={18} /></button>
                    )}
                    <button onClick={onClose} className="p-2 text-white/40 hover:text-white transition-all"><X size={20} /></button>
                </div>
            </div>

            <div className={`flex-1 overflow-y-auto no-scrollbar pointer-events-auto transition-all duration-700 ${isSidebar ? 'pt-32 px-8' : 'pt-40 px-12 md:px-32'}`}>
                <div className={`grid transition-all duration-700 ${
                    displayMode === 'list' ? 'grid-cols-1 gap-6' :
                    displayMode === 'grid' ? (isSidebar ? 'grid-cols-1 gap-8' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-10 md:gap-16') :
                    'grid-cols-1 gap-16 md:gap-32 max-w-5xl mx-auto'
                }`}>
                    {allResolvedItems.map((item: any) => {
                        const isLog = item.artifactType === 'logistics';
                        const data = item.data || item;
                        const norm = isLog ? {
                            id: data.id,
                            price: data.cost_mxn,
                            quantity: data.quantity || 1,
                            shape: String(data.type || tr('Unit')).toUpperCase(),
                            shortDescription: data.description || tr('Logistic Unit'),
                            color: data.vendors || 'N/A',
                            material: data.status || 'N/A',
                            vendor: data.vendors,
                            width_cm: data.width_cm || data.w,
                            book_barcode: data.crate_id || data.id,
                        } : normalizeInventoryData(data);

                        const book = String(norm.workbook || '826');
                        const calculated = !isLog ? calculateCodesAndPrices(norm as any, exchangeRate, book) : { bookBarcode: norm.book_barcode, bookRetail: 0 };
                        const payStatus = !isLog ? getStatusClass(norm as any, partialPayIds, fullPayIds) : (data.pay_req === 'true' || data.pay_req === 'paid' ? 'GREEN' : (data.cost_mxn > 0 ? 'YELLOW' : 'BLUE'));
                        const accentColor = payStatus === 'GREEN' ? '#22c55e' : payStatus === 'YELLOW' ? '#eab308' : payStatus === 'RED' ? '#ef4444' : '#38bdf8';
                        const media = !isLog ? collectArtifactMedia(norm, data) : { all: [] as string[] };
                        const card3d = !isLog ? getItem3DInfo(data) : null;
                        const mainImageUrl = media.all[0] || null;
                        const vendorColor = resolveVendorColor(norm.vendor);

                        const displayPrice = canShowMxn && Number(norm.price || 0) > 0
                            ? `$${Math.ceil(Number(norm.price)).toLocaleString()} MXN`
                            : (!isLog && Number(calculated.bookRetail || 0) > 0 ? `$${Math.ceil(Number(calculated.bookRetail)).toLocaleString()} USD` : '');

                        return (
                            <div
                                key={item.row || norm.id}
                                onClick={() => handleItemAction(item, media.all, 0)}
                                className={`group relative flex transition-all duration-700 cursor-pointer ${
                                    displayMode === 'list' ? 'flex-row items-center gap-8 min-h-[140px] border-b border-white/10 pb-6' :
                                    displayMode === 'gallery' ? 'flex-col gap-10 pb-24 border-b border-white/10' : 'flex-col min-h-[340px]'
                                }`}
                            >
                                <div className={`relative flex items-center justify-center bg-black/15 overflow-hidden rounded-[32px] transition-all duration-700 group-hover:bg-black/30 shrink-0 ${
                                    displayMode === 'list' ? 'w-32 h-32' :
                                    displayMode === 'gallery' ? 'aspect-video w-full' : 'aspect-[4/3] w-full'
                                }`}>
                                    {mainImageUrl ? (
                                        <img src={mainImageUrl} alt="" className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-700 opacity-85 group-hover:opacity-100" />
                                    ) : (
                                        <div className="flex flex-col items-center justify-center w-full h-full p-4 group-hover:scale-105 transition-transform duration-700">
                                            <WireframeIcon item={norm} color={vendorColor} />
                                        </div>
                                    )}
                                    {displayPrice && (
                                        <div className={`absolute top-6 right-8 font-black text-white/80 group-hover:text-white transition-colors tabular-nums ${displayMode === 'gallery' ? 'text-2xl' : 'text-sm'}`}>
                                            {displayPrice}
                                        </div>
                                    )}
                                    <div className="absolute top-6 left-8 flex items-center gap-2">
                                        <div className={`rounded-full ${displayMode === 'gallery' ? 'w-3 h-3' : 'w-2 h-2'}`} style={{ backgroundColor: accentColor, boxShadow: `0 0 10px ${accentColor}` }} />
                                        <span className={`${displayMode === 'gallery' ? 'text-xs' : 'text-[9px]'} font-black uppercase tracking-widest text-white/50 group-hover:text-white/80`}>{getStatusLabel(payStatus || '')}</span>
                                        {card3d && (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-black/55 backdrop-blur-md text-sky-200 border border-white/15">
                                                <Box size={10} aria-hidden="true" />
                                                <span>{card3d.webUsdzUrl || card3d.arReady ? 'AR' : '3D'}</span>
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <div className="p-4 flex flex-col gap-4">
                                    <div className="flex flex-col gap-1">
                                        <h3 className="text-lg md:text-xl font-black text-white/90 group-hover:text-white uppercase tracking-tighter transition-colors truncate">
                                            {(norm.shape || '') + ' ' + (norm.shortDescription || '')}
                                        </h3>
                                        <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-white/40 group-hover:text-white/60 transition-colors">
                                            {norm.color} · {norm.material}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-6 flex-wrap opacity-85 group-hover:opacity-100 transition-opacity">
                                        <div className="flex flex-col">
                                            <span className="text-[9px] font-bold text-white/40 uppercase">{tr('Qty')}</span>
                                            <span className="text-xs font-black text-white">×{norm.quantity || 1}</span>
                                        </div>
                                        <div className="flex flex-col border-l border-white/10 pl-6">
                                            <span className="text-[9px] font-bold text-white/40 uppercase">{isLog ? tr('Unit ID') : tr('Tag')}</span>
                                            {!isLog ? (
                                                <ItemTag item={data} exchangeRate={exchangeRate} workbook={book} hideCode={isPublicLike} />
                                            ) : (
                                                <span className="text-xs font-black text-(--main-color)">{calculated.bookBarcode}</span>
                                            )}
                                        </div>
                                        {norm.vendor && (
                                            <div className="flex flex-col border-l border-white/10 pl-6">
                                                <span className="text-[9px] font-bold text-white/40 uppercase">{tr('Vendor')}</span>
                                                <div className="flex items-center gap-2">
                                                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: vendorColor }} />
                                                    <span className="text-xs font-black uppercase tracking-widest" style={{ color: vendorColor }}>{norm.vendor}</span>
                                                </div>
                                            </div>
                                        )}
                                        <div className="flex flex-col border-l border-white/10 pl-6">
                                            <span className="text-[9px] font-bold text-white/40 uppercase">{tr('Dims')}</span>
                                            <span className="text-xs font-black text-white">{norm.width_cm || '—'}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
                <div className="h-48" />
            </div>

            <div className={`absolute bottom-10 left-12 right-12 z-50 flex items-center justify-between pointer-events-auto transition-all duration-1000 ${isSidebar ? 'flex-col gap-6 items-start bottom-6 px-4' : ''}`}>
                <div className="flex items-center gap-12">
                    <div className="flex flex-col gap-0.5">
                        <span className="text-[9px] font-bold text-white/30 uppercase tracking-[0.4em]">{tr('Session ID')}</span>
                        <span className="text-lg font-black text-white/50 tabular-nums">#{targetIds[0]?.slice(-4).toUpperCase() || 'NULL'}</span>
                    </div>
                    {canShowMxn && aggregateFinancials.total > 0 && (
                        <div className="flex flex-col gap-0.5">
                            <span className="text-[9px] font-bold text-white/30 uppercase tracking-[0.4em]">{tr('Linked Paid')}</span>
                            <span className="text-lg font-black text-emerald-400 tabular-nums">${Math.ceil(aggregateFinancials.total).toLocaleString()} MXN</span>
                        </div>
                    )}
                </div>

                <button onClick={onClose} className="text-[11px] font-black uppercase tracking-[0.4em] text-white/40 hover:text-white transition-all">{tr('Dismiss Artifact')}</button>
            </div>
        </div>
    );

    return createPortal(
        <div className={containerClasses}>
            {!isSidebar && <div className="absolute inset-0 bg-black/50 backdrop-blur-[80px]" onClick={onClose} />}
            {showViewer && <FullscreenImageViewer src={viewerUrls[viewerIdx]} mediaUrls={viewerUrls} initialIdx={viewerIdx} onClose={() => setShowViewer(false)} />}
            {active3dModel?.info.viewerUrl && (
                <Model3DModal
                    isOpen
                    onClose={() => setActive3dModel(null)}
                    viewerUrl={active3dModel.info.viewerUrl}
                    title={active3dModel.title}
                    usdzUrl={active3dModel.info.webUsdzUrl}
                    arReady={active3dModel.info.arReady}
                />
            )}
            {artifactContent}
        </div>, document.body
    );
};
