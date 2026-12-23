import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
    inventoryAtom,
    visibleInventoryAtom,
    exchangeRateAtom,
    showFinancialsAtom,
    userAtom,
    viewerSearchQueryAtom,
} from '../../lib/atoms';
import { useViewItemIds } from '../../lib/viewItems';
import { vendors, DEFAULT_EXCHANGE_RATE } from '../../lib/consts';
import { NON_VENDOR_CODES } from '../entry/entryModel';
import {
    normalizeInventoryData,
    calculateCodesAndPrices,
    getCleanImageUrl,
} from '../../lib/utils';
import {
    buildMaterialColorTree,
    buildGeometryTree,
    rowMatchesMaterialColor,
    rowMatchesShape,
    toggleKey,
} from '../../lib/smartFilters';
import { searchArtifacts, type ResolvedArtifact } from '../../lib/artifactUtils';
import { useHybridSearch, QUERY_VECTOR_DIMS } from '../../lib/embeddings/useHybridSearch';
import type { VectorIndex } from '../../lib/embeddings/vectorIndex';
import { embedSearchQuery } from '../../lib/ai/embeddings';
import { loadSessionVectorIndex } from '../../lib/embeddings/syncToSupabase';
import { ItemTag, resolveItemTag } from '../../components/ui/ItemTag';
import { WireframeIcon } from '../inventory/InventoryArtifact';
import { ScannerCenter } from '../../components/ScannerCenter';
import { tr } from '../../lib/i18n';
import {
    Search,
    QrCode,
    Nfc,
    X,
    Eye,
    Printer,
    MessageSquare,
    ExternalLink,
    LayoutGrid,
    LayoutList,
    Sparkles,
    Filter,
} from 'lucide-react';
import {
    homeSearchQueryAtom,
    homeSelectedVendorsAtom,
    homePrintStagedIdsAtom,
} from './homeState';
import toast from '../onyxIsland/notify/toast';

const PUBLIC_LIKE_ROLES = new Set(['ClientViewer', 'Client']);

function contrastInk(hex: string): string {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return '#ffffff';
    const [r, g, b] = [0, 2, 4]
        .map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.22 ? '#0b0908' : '#ffffff';
}

export interface HomeFastSearchProps {
    onInspectItem: (itemId: string, title?: string) => void;
    onStageForPrint: (itemIds: string[]) => void;
    onAskAgent: (prompt: string) => void;
    onOpenPublicTag: (tagId: string) => void;
}

export const HomeFastSearch: React.FC<HomeFastSearchProps> = ({
    onInspectItem,
    onStageForPrint,
    onAskAgent,
    onOpenPublicTag,
}) => {
    const visibleInventory = useAtomValue(visibleInventoryAtom);
    const allInventory = useAtomValue(inventoryAtom);
    const exchangeRate = useAtomValue(exchangeRateAtom) || DEFAULT_EXCHANGE_RATE;
    const showFinancials = useAtomValue(showFinancialsAtom);
    const user = useAtomValue(userAtom);
    const setViewerSearchQuery = useSetAtom(viewerSearchQueryAtom);

    const [query, setQuery] = useAtom(homeSearchQueryAtom);
    const [selectedVendors, setSelectedVendors] = useAtom(homeSelectedVendorsAtom);
    const stagedPrintIds = useAtomValue(homePrintStagedIdsAtom);

    const [bookFilter, setBookFilter] = useState<'all' | '826' | '326' | '825'>('all');
    const [statusFilter, setStatusFilter] = useState<string>('All');
    const [matColorSel, setMatColorSel] = useState<string[]>([]);
    const [shapeSel, setShapeSel] = useState<string[]>([]);
    const [showSmartFilters, setShowSmartFilters] = useState(false);
    const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');
    const [scannerMode, setScannerMode] = useState<'qr' | 'nfc' | null>(null);
    const [remoteResults, setRemoteResults] = useState<ResolvedArtifact[]>([]);
    const [isRemoteLoading, setIsRemoteLoading] = useState(false);
    const [vectorIndex, setVectorIndex] = useState<VectorIndex | null>(null);

    const isPublicLike = !user?.role || PUBLIC_LIKE_ROLES.has(user.role);
    const canShowMxn = !isPublicLike && showFinancials;

    useEffect(() => {
        let alive = true;
        loadSessionVectorIndex()
            .then((idx) => {
                if (alive && idx) setVectorIndex(idx);
            })
            .catch(() => {});
        return () => { alive = false; };
    }, []);

    const sourcePool = useMemo(
        () => (visibleInventory.length > 0 ? visibleInventory : allInventory),
        [visibleInventory, allInventory]
    );

    // Pre-normalize pool once for fast client-side matching & smart filter trees
    const indexedPool = useMemo(() => {
        return sourcePool.map((row: any) => {
            const raw = row?.data || row;
            const norm = normalizeInventoryData(raw);
            const id = String(row?.row || raw?.id || '');
            const vendorPrefix = String(norm.vendorId || norm.itemId || '').split('-')[0].toUpperCase();
            const book = String(norm.workbook || '').replace(/v/gi, '');
            const searchBlob = [
                id,
                raw?.book_barcode,
                norm.itemId,
                norm.shape,
                norm.shortDescription,
                norm.detailedDescription,
                norm.material,
                norm.color,
                vendorPrefix,
                book,
                norm.status,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return { id, row, raw, norm, vendorPrefix, book, searchBlob };
        });
    }, [sourcePool]);

    const vendorStrip = useMemo(() => {
        const counts = new Map<string, number>();
        for (const entry of indexedPool) {
            if (entry.vendorPrefix && !NON_VENDOR_CODES.has(entry.vendorPrefix)) {
                counts.set(entry.vendorPrefix, (counts.get(entry.vendorPrefix) || 0) + 1);
            }
        }
        return Object.entries(vendors as Record<string, { name: string; color: string }>)
            .filter(([code]) => !NON_VENDOR_CODES.has(code) && (counts.get(code) || 0) > 0)
            .map(([code, meta]) => ({ code, name: meta.name, color: meta.color, count: counts.get(code) || 0 }))
            .sort((a, b) => b.count - a.count);
    }, [indexedPool]);

    const matColorTree = useMemo(() => buildMaterialColorTree(indexedPool.map((p) => p.norm)), [indexedPool]);
    const geometryTree = useMemo(() => buildGeometryTree(indexedPool.map((p) => p.norm)), [indexedPool]);

    const facetPredicate = useCallback(
        (entry: (typeof indexedPool)[number]) => {
            if (selectedVendors.length > 0 && !selectedVendors.includes(entry.vendorPrefix)) return false;
            if (bookFilter !== 'all' && !entry.book.includes(bookFilter)) return false;
            if (statusFilter !== 'All' && String(entry.norm.status || '').toLowerCase() !== statusFilter.toLowerCase()) {
                return false;
            }
            if (matColorSel.length > 0 && !rowMatchesMaterialColor(entry.norm, matColorSel)) return false;
            if (shapeSel.length > 0 && !rowMatchesShape(entry.norm, shapeSel)) return false;
            return true;
        },
        [selectedVendors, bookFilter, statusFilter, matColorSel, shapeSel]
    );

    const keywordMatchIds = useMemo(() => {
        const trimmed = query.trim().toLowerCase();
        const terms = trimmed ? trimmed.split(/[\s,;|]+/).filter(Boolean) : [];
        const matched: string[] = [];
        for (const entry of indexedPool) {
            if (!facetPredicate(entry)) continue;
            if (terms.length === 0 || terms.every((t) => entry.searchBlob.includes(t))) {
                matched.push(entry.id);
            }
        }
        return matched;
    }, [indexedPool, facetPredicate, query]);

    const embedQuery = useCallback((q: string) => embedSearchQuery(q, QUERY_VECTOR_DIMS), []);

    const hybrid = useHybridSearch({
        query,
        items: indexedPool,
        keywordMatchIds,
        vectorIndex,
        filter: facetPredicate,
        limit: 40,
        embedQuery: vectorIndex ? embedQuery : undefined,
    });

    const triggerRemoteFallback = useCallback(
        async (searchStr: string) => {
            const q = searchStr.trim();
            if (!q) {
                setRemoteResults([]);
                return;
            }
            setViewerSearchQuery(q);
            setIsRemoteLoading(true);
            try {
                const res = await searchArtifacts(q, { exchangeRate, workbookPrefix: '826' });
                setRemoteResults(res);
            } catch {
                // local results remain visible
            } finally {
                setIsRemoteLoading(false);
            }
        },
        [exchangeRate, setViewerSearchQuery]
    );

    const toggleVendor = (code: string) => {
        setSelectedVendors((prev) =>
            prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
        );
    };

    const clearAll = () => {
        setQuery('');
        setSelectedVendors([]);
        setBookFilter('all');
        setStatusFilter('All');
        setMatColorSel([]);
        setShapeSel([]);
        setRemoteResults([]);
    };

    useViewItemIds(useMemo(() => hybrid.results.map((entry) => entry.id), [hybrid.results]));

    const displayItems = useMemo(() => {
        if (hybrid.results.length > 0) {
            return hybrid.results.map((entry) => ({ kind: 'local' as const, entry }));
        }
        if (remoteResults.length > 0) {
            return remoteResults.map((artifact) => ({ kind: 'remote' as const, artifact }));
        }
        return [];
    }, [hybrid.results, remoteResults]);

    const handleStageAll = () => {
        const ids = displayItems.map((item) =>
            item.kind === 'local'
                ? item.entry.id
                : String(item.artifact.data?.id || item.artifact.codes?.bookBarcode || '')
        ).filter(Boolean);
        if (ids.length === 0) return;
        onStageForPrint(ids);
        toast.success(`${tr('Staged')} ${ids.length} ${tr('items')}`);
    };

    const stagedSet = useMemo(() => new Set(stagedPrintIds.map(String)), [stagedPrintIds]);

    return (
        <div className="flex flex-col gap-2.5 h-full min-h-0">
            {scannerMode && (
                <ScannerCenter
                    initialMode={scannerMode}
                    onStepCapture={(ids) => {
                        const joined = ids.join(' ');
                        setQuery(joined);
                    }}
                    onComplete={(ids) => {
                        setScannerMode(null);
                        const joined = ids.join(' ');
                        setQuery(joined);
                        triggerRemoteFallback(joined);
                    }}
                    onClose={() => setScannerMode(null)}
                />
            )}

            {/* Omnibox + QR/NFC Scan */}
            <div className="flex items-center gap-2 flex-wrap">
                <div
                    className="flex-1 min-w-[200px] flex items-center gap-2 px-3 py-2 rounded-xl"
                    style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}
                >
                    <Search size={15} style={{ color: 'var(--ui-dim)' }} />
                    <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') triggerRemoteFallback(query);
                        }}
                        placeholder={tr('Search tag IDs, barcodes, shapes, materials, vendors...')}
                        className="flex-1 bg-transparent text-xs outline-none min-w-0"
                        style={{ color: 'var(--ui-ink)' }}
                    />
                    {hybrid.isVectorActive && (
                        <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold"
                            style={{ background: 'var(--ui-on)', color: 'var(--ui-accent-text)' }}
                            title={tr('Semantic Hybrid Search Active')}
                        >
                            <Sparkles size={10} />
                            <span>AI</span>
                        </span>
                    )}
                    {query && (
                        <button
                            type="button"
                            onClick={() => { setQuery(''); setRemoteResults([]); }}
                            className="p-0.5 cursor-pointer"
                            style={{ color: 'var(--ui-dim)' }}
                            aria-label={tr('Clear')}
                        >
                            <X size={13} />
                        </button>
                    )}
                </div>

                <button
                    type="button"
                    onClick={() => setScannerMode('qr')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                    title={tr('Scan QR / Barcode')}
                >
                    <QrCode size={14} />
                    <span>QR</span>
                </button>

                <button
                    type="button"
                    onClick={() => setScannerMode('nfc')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                    title={tr('Scan NFC Tag')}
                >
                    <Nfc size={14} />
                    <span>NFC</span>
                </button>

                <button
                    type="button"
                    onClick={() => triggerRemoteFallback(query)}
                    disabled={!query.trim() || isRemoteLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-40"
                    style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                >
                    <span>{isRemoteLoading ? tr('Searching...') : tr('Deep Lookup')}</span>
                </button>
            </div>

            {/* Vendor Color Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                {vendorStrip.map((v) => {
                    const active = selectedVendors.includes(v.code);
                    return (
                        <button
                            key={v.code}
                            type="button"
                            onClick={() => toggleVendor(v.code)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0 transition-transform"
                            style={{
                                backgroundColor: v.color,
                                color: contrastInk(v.color),
                                outline: active ? '2px solid var(--ui-ink)' : 'none',
                                outlineOffset: '1px',
                                opacity: selectedVendors.length > 0 && !active ? 0.52 : 1,
                            }}
                            title={`${v.code} · ${v.name}`}
                        >
                            <span>{v.code}</span>
                            <span className="opacity-75 font-medium text-[10px]">{v.count}</span>
                        </button>
                    );
                })}
            </div>

            {/* Book / Status / Smart Filters / Layout / Stage All */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                    {(['all', '826', '326', '825'] as const).map((bk) => (
                        <button
                            key={bk}
                            type="button"
                            onClick={() => setBookFilter(bk)}
                            className="px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer"
                            style={{
                                background: bookFilter === bk ? 'var(--ui-on)' : 'var(--ui-well)',
                                color: bookFilter === bk ? 'var(--ui-ink)' : 'var(--ui-dim)',
                                border: '1px solid var(--ui-edge)',
                            }}
                        >
                            {bk === 'all' ? tr('All Books') : `Book ${bk}`}
                        </button>
                    ))}

                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="px-2 py-1 rounded-md text-[11px] font-semibold outline-none cursor-pointer"
                        style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                    >
                        <option value="All">{tr('All Status')}</option>
                        <option value="Paid">{tr('Paid')}</option>
                        <option value="Requested">{tr('Requested')}</option>
                        <option value="Partial">{tr('Partial')}</option>
                        <option value="New">{tr('New')}</option>
                    </select>

                    <button
                        type="button"
                        onClick={() => setShowSmartFilters((v) => !v)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer"
                        style={{
                            background: showSmartFilters || matColorSel.length > 0 || shapeSel.length > 0 ? 'var(--ui-on)' : 'var(--ui-well)',
                            color: 'var(--ui-ink)',
                            border: '1px solid var(--ui-edge)',
                        }}
                    >
                        <Filter size={11} />
                        <span>{tr('Attributes')}</span>
                        {(matColorSel.length + shapeSel.length) > 0 && (
                            <span className="onyx-home-badge">{matColorSel.length + shapeSel.length}</span>
                        )}
                    </button>

                    {(query || selectedVendors.length > 0 || bookFilter !== 'all' || statusFilter !== 'All' || matColorSel.length > 0 || shapeSel.length > 0) && (
                        <button
                            type="button"
                            onClick={clearAll}
                            className="px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer"
                            style={{ color: 'var(--ui-dim)' }}
                        >
                            {tr('Reset')}
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-[11px] tabular-figures" style={{ color: 'var(--ui-dim)' }}>
                        {displayItems.length} / {keywordMatchIds.length}
                    </span>
                    <button
                        type="button"
                        onClick={handleStageAll}
                        disabled={displayItems.length === 0}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-35"
                        style={{ background: 'var(--ui-well)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                    >
                        <Printer size={11} />
                        <span>{tr('Stage All to Print')}</span>
                    </button>
                    <div className="flex items-center rounded-md p-0.5" style={{ background: 'var(--ui-well)' }}>
                        <button
                            type="button"
                            onClick={() => setLayoutMode('grid')}
                            className="p-1 rounded cursor-pointer"
                            style={{ background: layoutMode === 'grid' ? 'var(--ui-on)' : 'transparent', color: 'var(--ui-ink)' }}
                            aria-label="Grid"
                        >
                            <LayoutGrid size={12} />
                        </button>
                        <button
                            type="button"
                            onClick={() => setLayoutMode('list')}
                            className="p-1 rounded cursor-pointer"
                            style={{ background: layoutMode === 'list' ? 'var(--ui-on)' : 'transparent', color: 'var(--ui-ink)' }}
                            aria-label="List"
                        >
                            <LayoutList size={12} />
                        </button>
                    </div>
                </div>
            </div>

            {/* Collapsible Smart Attribute Filters */}
            {showSmartFilters && (
                <div
                    className="p-2.5 rounded-xl flex flex-col gap-2 max-h-40 overflow-y-auto"
                    style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}
                >
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-bold uppercase mr-1" style={{ color: 'var(--ui-dim)' }}>{tr('Geometry')}:</span>
                        {geometryTree.filter((n) => n.count > 0).map((node) => {
                            const active = shapeSel.includes(node.key);
                            return (
                                <button
                                    key={node.key}
                                    type="button"
                                    onClick={() => setShapeSel((prev) => toggleKey(prev, node.key))}
                                    className="px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer"
                                    style={{
                                        background: active ? 'var(--ui-accent)' : 'var(--ui-surface)',
                                        color: active ? 'var(--ui-accent-ink)' : 'var(--ui-ink)',
                                        border: '1px solid var(--ui-edge)',
                                    }}
                                >
                                    {node.label} ({node.count})
                                </button>
                            );
                        })}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-bold uppercase mr-1" style={{ color: 'var(--ui-dim)' }}>{tr('Material')}:</span>
                        {matColorTree.slice(0, 14).map((node) => {
                            const active = matColorSel.includes(node.key);
                            return (
                                <button
                                    key={node.key}
                                    type="button"
                                    onClick={() => setMatColorSel((prev) => toggleKey(prev, node.key))}
                                    className="px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer"
                                    style={{
                                        background: active ? 'var(--ui-accent)' : 'var(--ui-surface)',
                                        color: active ? 'var(--ui-accent-ink)' : 'var(--ui-ink)',
                                        border: '1px solid var(--ui-edge)',
                                    }}
                                >
                                    {node.label} ({node.count})
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Results Grid / List */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
                {displayItems.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center gap-2 py-8">
                        <Search size={24} className="opacity-35" style={{ color: 'var(--ui-dim)' }} />
                        <div className="text-xs font-semibold" style={{ color: 'var(--ui-ink)' }}>
                            {tr('No local matches')}
                        </div>
                        {query.trim() && (
                            <button
                                type="button"
                                onClick={() => triggerRemoteFallback(query)}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                            >
                                {tr('Query Supabase for')} "{query}"
                            </button>
                        )}
                    </div>
                ) : (
                    <div className={layoutMode === 'list' ? 'flex flex-col gap-2' : 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'}>
                        {displayItems.map((entryWrap) => {
                            const raw = entryWrap.kind === 'local' ? entryWrap.entry.raw : entryWrap.artifact.data;
                            const norm = entryWrap.kind === 'local' ? entryWrap.entry.norm : normalizeInventoryData(raw);
                            const id = entryWrap.kind === 'local'
                                ? entryWrap.entry.id
                                : String(raw?.id || entryWrap.artifact.codes?.bookBarcode || '');
                            const book = String(norm.workbook || '826');
                            const codes = entryWrap.kind === 'local'
                                ? calculateCodesAndPrices(norm as any, exchangeRate, book)
                                : entryWrap.artifact.codes;
                            const tagParts = resolveItemTag(raw, { exchangeRate, workbook: book });
                            const displayTag = tagParts.barcode || codes?.bookBarcode || codes?.bookBardcode || norm.itemId || id;
                            const imgUrl = entryWrap.kind === 'local'
                                ? getCleanImageUrl(norm.generatedPngUrl || norm.image_url || (norm.mediaUrls && String(norm.mediaUrls).split(',')[0]) || '')
                                : (entryWrap.artifact.images[0] || '');
                            const isStaged = stagedSet.has(id);

                            return (
                                <div
                                    key={id}
                                    className={`p-2.5 rounded-xl flex gap-2.5 transition-colors ${
                                        layoutMode === 'list' ? 'flex-row items-center' : 'flex-col'
                                    }`}
                                    style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}
                                >
                                    <div
                                        onClick={() => onInspectItem(id, displayTag)}
                                        className={`rounded-lg overflow-hidden flex items-center justify-center shrink-0 cursor-pointer ${
                                            layoutMode === 'list' ? 'w-16 h-16' : 'h-28 w-full'
                                        }`}
                                        style={{ background: 'var(--ui-surface)' }}
                                    >
                                        {imgUrl ? (
                                            <img src={imgUrl} alt={displayTag} className="w-full h-full object-contain" />
                                        ) : (
                                            <WireframeIcon item={norm} color={tagParts.color} />
                                        )}
                                    </div>

                                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <ItemTag item={raw} exchangeRate={exchangeRate} workbook={book} hideCode={isPublicLike} />
                                            <div className="text-right shrink-0">
                                                {Number(codes?.bookRetail || 0) > 0 && (
                                                    <span className="text-xs font-extrabold tabular-figures" style={{ color: 'var(--ui-accent-text)' }}>
                                                        ${Math.ceil(Number(codes.bookRetail)).toLocaleString()} USD
                                                    </span>
                                                )}
                                                {canShowMxn && Number(norm.price || 0) > 0 && (
                                                    <div className="text-[10px] tabular-figures" style={{ color: 'var(--ui-dim)' }}>
                                                        ${Math.ceil(Number(norm.price)).toLocaleString()} MXN
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="text-xs font-semibold truncate" style={{ color: 'var(--ui-ink)' }}>
                                            {[norm.shape, norm.shortDescription].filter(Boolean).join(' · ') || displayTag}
                                        </div>
                                        <div className="text-[11px] truncate" style={{ color: 'var(--ui-dim)' }}>
                                            {[norm.color, norm.material, norm.width_cm ? `${norm.width_cm}cm` : '', `×${norm.quantity || 1}`].filter(Boolean).join(' · ')}
                                        </div>

                                        <div className="flex items-center gap-1 flex-wrap pt-0.5">
                                            <button
                                                type="button"
                                                onClick={() => onInspectItem(id, displayTag)}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                                style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                                            >
                                                <Eye size={11} />
                                                <span>{tr('Inspect')}</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onStageForPrint([id])}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                                style={{
                                                    background: isStaged ? 'var(--ui-on)' : 'var(--ui-surface)',
                                                    color: 'var(--ui-ink)',
                                                    border: '1px solid var(--ui-edge)',
                                                }}
                                            >
                                                <Printer size={11} />
                                                <span>{isStaged ? tr('Staged') : tr('+ Print')}</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onAskAgent(`Tell me details, pricing, and status for ${displayTag}`)}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                                style={{ background: 'var(--ui-surface)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                                                title={tr('Ask Chan')}
                                            >
                                                <MessageSquare size={11} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onOpenPublicTag(displayTag)}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                                style={{ background: 'var(--ui-surface)', color: 'var(--ui-dim)', border: '1px solid var(--ui-edge)' }}
                                                title={tr('Public Tag')}
                                            >
                                                <ExternalLink size={11} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};
