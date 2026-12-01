import React, { useMemo } from 'react';
import { z } from 'zod';
import { Catalog, type ComponentApi } from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import { CommonSchemas } from '@a2ui/web_core/v1_0';
import { createComponentImplementation } from '@a2ui/react';
import { useAtomValue } from 'jotai';
import {
    inventoryAtom,
    exchangeRateAtom,
    showFinancialsAtom,
    userAtom,
} from '../../lib/atoms';
import { vendors, DEFAULT_EXCHANGE_RATE } from '../../lib/consts';
import {
    normalizeInventoryData,
    calculateCodesAndPrices,
    getCleanImageUrl,
} from '../../lib/utils';
import { tr } from '../../lib/i18n';
import { ItemTag, resolveItemTag } from '../../components/ui/ItemTag';
import { InventoryArtifactInner, WireframeIcon } from '../inventory/InventoryArtifact';
import { LaserCutfileCard } from '../onyxAgent/components/LaserCutfileCard';
import { useOnyxA2uiActions } from './a2uiContext';
import {
    Package,
    Printer,
    MessageSquare,
    ExternalLink,
    CreditCard,
    Truck,
    ArrowRight,
    Sparkles,
    Tag,
} from 'lucide-react';

export const ONYX_CATALOG_ID = 'https://onyx.mx/a2ui/catalogs/v1.json';

const PUBLIC_LIKE_ROLES = new Set(['ClientViewer', 'Client']);
const FINANCE_ROLES = new Set(['Developer', 'Admin', 'ClientBoss', 'ClientAccounting']);
const LOGISTICS_ROLES = new Set(['Developer', 'Admin']);

function findInventoryRow(items: readonly any[], rawId: string) {
    const q = String(rawId || '').trim().toUpperCase();
    if (!q) return null;
    return items.find((i) => {
        const d = i?.data || i;
        return (
            String(i?.row) === rawId ||
            String(d?.id) === rawId ||
            String(d?.item_id || '').toUpperCase() === q ||
            String(d?.book_barcode || '').toUpperCase() === q
        );
    }) || null;
}

function getContrastInk(hex: string): string {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return '#ffffff';
    const [r, g, b] = [0, 2, 4]
        .map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.22 ? '#0b0908' : '#ffffff';
}

// ── 1. OnyxMetricStrip ──────────────────────────────────────────────────
export const OnyxMetricStripApi = {
    name: 'OnyxMetricStrip',
    schema: z.object({
        title: CommonSchemas.DynamicString.optional(),
        metrics: CommonSchemas.DynamicValue,
    }),
};

export const OnyxMetricStrip = createComponentImplementation(OnyxMetricStripApi, ({ props }) => {
    const list = Array.isArray(props.metrics) ? (props.metrics as Array<Record<string, any>>) : [];
    const toneStyle = (tone?: string): React.CSSProperties => {
        if (tone === 'ok') return { color: 'var(--ui-ok, #34d399)' };
        if (tone === 'warn') return { color: 'var(--ui-warn, #fbbf24)' };
        if (tone === 'bad') return { color: 'var(--ui-bad, #f87171)' };
        if (tone === 'accent') return { color: 'var(--ui-accent-text, var(--ui-accent))' };
        return { color: 'var(--ui-ink)' };
    };

    return (
        <div className="flex flex-col gap-2">
            {props.title && (
                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--ui-dim)' }}>
                    {props.title}
                </div>
            )}
            <div className="onyx-a2ui-metric-grid">
                {list.slice(0, 6).map((m, idx) => (
                    <div key={`${m.label || 'm'}-${idx}`} className="onyx-a2ui-metric-tile">
                        <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ui-dim)' }}>
                            {String(m.label ?? '')}
                        </span>
                        <span className="text-lg font-extrabold tabular-figures" style={toneStyle(m.tone)}>
                            {String(m.value ?? '—')}
                        </span>
                        {m.sub && (
                            <span className="text-[11px] truncate" style={{ color: 'var(--ui-faint)' }}>
                                {String(m.sub)}
                            </span>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
});

// ── 2. OnyxVendorStrip ──────────────────────────────────────────────────
export const OnyxVendorStripApi = {
    name: 'OnyxVendorStrip',
    schema: z.object({
        title: CommonSchemas.DynamicString.optional(),
        vendors: CommonSchemas.DynamicValue,
    }),
};

export const OnyxVendorStrip = createComponentImplementation(OnyxVendorStripApi, ({ props }) => {
    const { dispatchAction } = useOnyxA2uiActions();
    const list = Array.isArray(props.vendors) ? (props.vendors as Array<any>) : [];

    return (
        <div className="flex flex-col gap-1.5">
            {props.title && (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--ui-dim)' }}>
                    <Tag size={12} />
                    <span>{props.title}</span>
                </div>
            )}
            <div className="onyx-a2ui-vendor-strip">
                {list.map((entry, idx) => {
                    const code = String(typeof entry === 'string' ? entry : entry?.code || '').toUpperCase();
                    if (!code) return null;
                    const meta = (vendors as Record<string, { name: string; color: string }>)[code];
                    const bg = meta?.color || '#4b5563';
                    const ink = getContrastInk(bg);
                    const name = (typeof entry === 'object' && entry?.name) || meta?.name || code;
                    const count = typeof entry === 'object' && entry?.count !== undefined ? Number(entry.count) : undefined;

                    return (
                        <button
                            key={`${code}-${idx}`}
                            type="button"
                            onClick={() => dispatchAction({ type: 'filter_vendor', vendor: code })}
                            className="onyx-a2ui-vendor-pill"
                            style={{ backgroundColor: bg, color: ink }}
                            title={`${code} · ${name}`}
                        >
                            <span>{code}</span>
                            {count !== undefined && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/20">{count}</span>
                            )}
                        </button>
                    );
                })}
            </div>
        </div>
    );
});

// ── 3. OnyxItemCard ─────────────────────────────────────────────────────
export const OnyxItemCardApi = {
    name: 'OnyxItemCard',
    schema: z.object({
        itemId: CommonSchemas.DynamicString,
        subtitle: CommonSchemas.DynamicString.optional(),
        badge: CommonSchemas.DynamicString.optional(),
    }),
};

export const OnyxItemCard = createComponentImplementation(OnyxItemCardApi, ({ props }) => {
    const { dispatchAction, role } = useOnyxA2uiActions();
    const allInventory = useAtomValue(inventoryAtom);
    const exchangeRate = useAtomValue(exchangeRateAtom) || DEFAULT_EXCHANGE_RATE;
    const showFinancials = useAtomValue(showFinancialsAtom);
    const user = useAtomValue(userAtom);

    const effectiveRole = user?.role || role;
    const isPublicLike = !effectiveRole || PUBLIC_LIKE_ROLES.has(effectiveRole);
    const canShowMxn = !isPublicLike && showFinancials;

    const row = useMemo(() => findInventoryRow(allInventory, props.itemId), [allInventory, props.itemId]);
    const raw = row?.data || row;
    const norm = raw ? normalizeInventoryData(raw) : null;
    const book = String(norm?.workbook || '826');
    const codes = norm ? calculateCodesAndPrices(norm as any, exchangeRate, book) : null;
    const tag = raw ? resolveItemTag(raw, { exchangeRate, workbook: book }) : null;
    const imageUrl = norm
        ? getCleanImageUrl(norm.generatedPngUrl || norm.image_url || (norm.mediaUrls && String(norm.mediaUrls).split(',')[0]) || '')
        : '';

    const resolvedId = String(row?.row || raw?.id || props.itemId);

    return (
        <div className="onyx-a2ui-card flex flex-col sm:flex-row gap-3 items-stretch">
            <div
                className="w-full sm:w-28 h-28 rounded-xl overflow-hidden flex items-center justify-center shrink-0"
                style={{ background: 'var(--ui-well)' }}
            >
                {imageUrl ? (
                    <img src={imageUrl} alt={props.itemId} className="w-full h-full object-contain" />
                ) : norm ? (
                    <WireframeIcon item={norm} color={tag?.color} />
                ) : (
                    <Package size={24} className="opacity-35" style={{ color: 'var(--ui-dim)' }} />
                )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex flex-col gap-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            {raw ? (
                                <ItemTag item={raw} exchangeRate={exchangeRate} workbook={book} hideCode={isPublicLike} />
                            ) : (
                                <span className="text-xs font-bold" style={{ color: 'var(--ui-ink)' }}>{props.itemId}</span>
                            )}
                            {props.badge && (
                                <span
                                    className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase"
                                    style={{ background: 'var(--ui-well)', color: 'var(--ui-accent-text)' }}
                                >
                                    {props.badge}
                                </span>
                            )}
                        </div>
                        <div className="text-sm font-bold truncate" style={{ color: 'var(--ui-ink)' }}>
                            {norm ? [norm.shape, norm.shortDescription || norm.detailedDescription].filter(Boolean).join(' · ') : props.itemId}
                        </div>
                        <div className="text-xs truncate" style={{ color: 'var(--ui-dim)' }}>
                            {props.subtitle || (norm ? [norm.color, norm.material, norm.width_cm ? `${norm.width_cm}cm` : '', `×${norm.quantity || 1}`].filter(Boolean).join(' · ') : tr('Loading item record...'))}
                        </div>
                    </div>

                    <div className="text-right shrink-0">
                        {codes && Number(codes.bookRetail || 0) > 0 && (
                            <div className="text-sm font-extrabold tabular-figures" style={{ color: 'var(--ui-accent-text)' }}>
                                ${Math.ceil(Number(codes.bookRetail)).toLocaleString()} USD
                            </div>
                        )}
                        {canShowMxn && norm && Number(norm.price || 0) > 0 && (
                            <div className="text-[11px] tabular-figures" style={{ color: 'var(--ui-dim)' }}>
                                ${Math.ceil(Number(norm.price)).toLocaleString()} MXN
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                        type="button"
                        onClick={() => dispatchAction({ type: 'inspect_item', itemId: resolvedId })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer"
                        style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                    >
                        <span>{tr('Inspect')}</span>
                        <ArrowRight size={12} />
                    </button>
                    <button
                        type="button"
                        onClick={() => dispatchAction({ type: 'stage_print', itemIds: [resolvedId] })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer"
                        style={{ background: 'var(--ui-raise)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                    >
                        <Printer size={12} />
                        <span>{tr('+ Print')}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => dispatchAction({ type: 'send_prompt', prompt: `Tell me full details and status for ${tag?.barcode || props.itemId}` })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer"
                        style={{ background: 'var(--ui-raise)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                    >
                        <MessageSquare size={12} />
                        <span>{tr('Ask Chan')}</span>
                    </button>
                </div>
            </div>
        </div>
    );
});

// ── 4. OnyxItemGrid ─────────────────────────────────────────────────────
export const OnyxItemGridApi = {
    name: 'OnyxItemGrid',
    schema: z.object({
        title: CommonSchemas.DynamicString.optional(),
        itemIds: CommonSchemas.DynamicStringList,
        displayMode: CommonSchemas.DynamicString.optional(),
    }),
};

export const OnyxItemGrid = createComponentImplementation(OnyxItemGridApi, ({ props }) => {
    const { dispatchAction } = useOnyxA2uiActions();
    const ids = Array.isArray(props.itemIds) ? props.itemIds.map(String) : [];
    const mode = props.displayMode === 'list' ? 'list' : 'grid';

    return (
        <div className="rounded-xl overflow-hidden" style={{ maxHeight: 420, minHeight: 220, display: 'flex', flexDirection: 'column' }}>
            <InventoryArtifactInner
                ids={ids}
                onClose={() => {}}
                viewMode="embedded"
                initialView={mode}
                title={props.title || tr('Inventory Results')}
                onStageForPrint={(staged) =>
                    dispatchAction({
                        type: 'stage_print',
                        itemIds: staged.map((i: any) => String(i.row || i.data?.id || '')).filter(Boolean),
                        title: props.title,
                    })
                }
                onAskAgent={(item) => {
                    const d = item?.data || item;
                    const tag = d?.book_barcode || d?.item_id || item?.row;
                    dispatchAction({ type: 'send_prompt', prompt: `Analyze item ${tag}` });
                }}
                onOpenPublicTag={(tagId) => dispatchAction({ type: 'open_public_tag', tagId })}
                onItemClick={(item) => {
                    const id = String(item?.row || item?.data?.id || '');
                    if (id) dispatchAction({ type: 'inspect_item', itemId: id });
                }}
            />
        </div>
    );
});

// ── 5. OnyxPrintCard ────────────────────────────────────────────────────
export const OnyxPrintCardApi = {
    name: 'OnyxPrintCard',
    schema: z.object({
        title: CommonSchemas.DynamicString,
        format: CommonSchemas.DynamicString,
        description: CommonSchemas.DynamicString.optional(),
        itemIds: CommonSchemas.DynamicStringList,
    }),
};

export const OnyxPrintCard = createComponentImplementation(OnyxPrintCardApi, ({ props }) => {
    const { dispatchAction } = useOnyxA2uiActions();
    const itemIds = Array.isArray(props.itemIds) ? props.itemIds.map(String) : [];
    const format = String(props.format || 'compact');

    return (
        <div className="onyx-a2ui-card flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                    <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: 'var(--ui-well)', color: 'var(--ui-accent-text)' }}
                    >
                        <Printer size={16} />
                    </div>
                    <div>
                        <div className="text-sm font-bold" style={{ color: 'var(--ui-ink)' }}>{props.title}</div>
                        <div className="text-[11px]" style={{ color: 'var(--ui-dim)' }}>
                            {format} · {itemIds.length} {tr('items')}
                        </div>
                    </div>
                </div>
                <span
                    className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase"
                    style={{ background: 'var(--ui-well)', color: 'var(--ui-accent-text)' }}
                >
                    {format}
                </span>
            </div>

            {props.description && (
                <p className="text-xs m-0" style={{ color: 'var(--ui-dim)' }}>{props.description}</p>
            )}

            <div className="flex items-center gap-2 flex-wrap">
                <button
                    type="button"
                    onClick={() => dispatchAction({ type: 'run_export', format, itemIds, title: props.title })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                    style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                >
                    <Printer size={13} />
                    <span>{tr('Preview & Generate')}</span>
                </button>
                <button
                    type="button"
                    onClick={() => dispatchAction({ type: 'stage_print', format, itemIds, title: props.title })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                    style={{ background: 'var(--ui-raise)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                >
                    <span>{tr('Open in Printables Studio')}</span>
                    <ArrowRight size={12} />
                </button>
            </div>
        </div>
    );
});

// ── 6. OnyxPaymentsCard ─────────────────────────────────────────────────
export const OnyxPaymentsCardApi = {
    name: 'OnyxPaymentsCard',
    schema: z.object({
        title: CommonSchemas.DynamicString,
        vendor: CommonSchemas.DynamicString.optional(),
        summary: CommonSchemas.DynamicString.optional(),
        paymentIds: CommonSchemas.DynamicStringList.optional(),
        itemIds: CommonSchemas.DynamicStringList.optional(),
    }),
};

export const OnyxPaymentsCard = createComponentImplementation(OnyxPaymentsCardApi, ({ props }) => {
    const { dispatchAction, role } = useOnyxA2uiActions();
    const user = useAtomValue(userAtom);
    const effectiveRole = user?.role || role;
    if (!FINANCE_ROLES.has(effectiveRole)) {
        return (
            <div className="onyx-a2ui-card text-xs" style={{ color: 'var(--ui-dim)' }}>
                {tr('Financial ledger details are restricted for this role.')}
            </div>
        );
    }

    return (
        <div className="onyx-a2ui-card flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--ui-well)', color: '#f2b53c' }}>
                    <CreditCard size={16} />
                </div>
                <div className="min-w-0">
                    <div className="text-sm font-bold truncate" style={{ color: 'var(--ui-ink)' }}>{props.title}</div>
                    <div className="text-xs truncate" style={{ color: 'var(--ui-dim)' }}>
                        {props.summary || [props.vendor && `${tr('Vendor')}: ${props.vendor}`, props.paymentIds?.length && `${props.paymentIds.length} payments`].filter(Boolean).join(' · ') || tr('Payments & Vendor Ledger')}
                    </div>
                </div>
            </div>

            <button
                type="button"
                onClick={() => dispatchAction({
                    type: 'open_payments',
                    vendor: props.vendor,
                    paymentIds: props.paymentIds?.map(String),
                    itemIds: props.itemIds?.map(String),
                    title: props.title,
                })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
            >
                <span>{tr('Open Payments Artifact')}</span>
                <ExternalLink size={12} />
            </button>
        </div>
    );
});

// ── 7. OnyxShipmentCard ─────────────────────────────────────────────────
export const OnyxShipmentCardApi = {
    name: 'OnyxShipmentCard',
    schema: z.object({
        title: CommonSchemas.DynamicString,
        truckId: CommonSchemas.DynamicString.optional(),
        crateId: CommonSchemas.DynamicString.optional(),
        status: CommonSchemas.DynamicString.optional(),
        summary: CommonSchemas.DynamicString.optional(),
    }),
};

export const OnyxShipmentCard = createComponentImplementation(OnyxShipmentCardApi, ({ props }) => {
    const { dispatchAction, role } = useOnyxA2uiActions();
    const user = useAtomValue(userAtom);
    const effectiveRole = user?.role || role;
    if (!LOGISTICS_ROLES.has(effectiveRole)) {
        return (
            <div className="onyx-a2ui-card text-xs" style={{ color: 'var(--ui-dim)' }}>
                {tr('Logistics & crate controls are restricted to Admin/Developer.')}
            </div>
        );
    }

    return (
        <div className="onyx-a2ui-card flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--ui-well)', color: '#ff7a45' }}>
                    <Truck size={16} />
                </div>
                <div className="min-w-0">
                    <div className="text-sm font-bold truncate" style={{ color: 'var(--ui-ink)' }}>{props.title}</div>
                    <div className="text-xs truncate" style={{ color: 'var(--ui-dim)' }}>
                        {props.summary || [props.crateId, props.truckId, props.status].filter(Boolean).join(' · ') || tr('Crates & Trucking Manifest')}
                    </div>
                </div>
            </div>

            <button
                type="button"
                onClick={() => dispatchAction({ type: 'open_crates', truckId: props.truckId, crateId: props.crateId })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
            >
                <span>{tr('Open Logistics')}</span>
                <ArrowRight size={12} />
            </button>
        </div>
    );
});

// ── 8. OnyxLaserCutfileCard ─────────────────────────────────────────────
export const OnyxLaserCutfileCardApi = {
    name: 'OnyxLaserCutfileCard',
    schema: z.object({
        crateId: CommonSchemas.DynamicString,
        generator: CommonSchemas.DynamicString.optional(),
        xMm: CommonSchemas.DynamicNumber,
        yMm: CommonSchemas.DynamicNumber,
        hMm: CommonSchemas.DynamicNumber,
        materialThicknessMm: CommonSchemas.DynamicNumber.optional(),
        burnMm: CommonSchemas.DynamicNumber.optional(),
    }),
};

const clamp = (v: unknown, fb: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : fb;
};

export const OnyxLaserCutfileCard = createComponentImplementation(OnyxLaserCutfileCardApi, ({ props }) => (
    <LaserCutfileCard
        crateId={String(props.crateId || 'Crate').replace(/[^A-Za-z0-9 _.-]/g, '').slice(0, 40) || 'Crate'}
        generator={String(props.generator || 'UniversalBox').replace(/[^A-Za-z0-9]/g, '').slice(0, 40) || 'UniversalBox'}
        dimensionsMm={{
            x: clamp(props.xMm, 600, 10, 5000),
            y: clamp(props.yMm, 600, 10, 5000),
            h: clamp(props.hMm, 400, 10, 5000),
        }}
        materialThicknessMm={clamp(props.materialThicknessMm, 6, 0.5, 30)}
        burnMm={clamp(props.burnMm, 0.1, 0.01, 2)}
        cliCommand=""
    />
));

// ── 9. OnyxActionChips ──────────────────────────────────────────────────
export const OnyxActionChipsApi = {
    name: 'OnyxActionChips',
    schema: z.object({
        title: CommonSchemas.DynamicString.optional(),
        actions: CommonSchemas.DynamicValue,
    }),
};

export const OnyxActionChips = createComponentImplementation(OnyxActionChipsApi, ({ props }) => {
    const { dispatchAction } = useOnyxA2uiActions();
    const actions = Array.isArray(props.actions) ? (props.actions as Array<Record<string, any>>) : [];

    const handleClick = (a: Record<string, any>) => {
        if (a.prompt) dispatchAction({ type: 'send_prompt', prompt: String(a.prompt) });
        else if (a.view) dispatchAction({ type: 'navigate_view', view: String(a.view) });
        else if (a.vendor) dispatchAction({ type: 'filter_vendor', vendor: String(a.vendor) });
        else if (a.search) dispatchAction({ type: 'filter_search', query: String(a.search) });
        else if (a.format) dispatchAction({
            type: 'stage_print',
            format: String(a.format),
            itemIds: Array.isArray(a.itemIds) ? a.itemIds.map(String) : [],
            title: a.label ? String(a.label) : undefined,
        });
    };

    return (
        <div className="flex flex-col gap-1.5">
            {props.title && (
                <div className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--ui-dim)' }}>
                    <Sparkles size={11} />
                    <span>{props.title}</span>
                </div>
            )}
            <div className="flex flex-wrap gap-1.5">
                {actions.slice(0, 10).map((a, idx) => (
                    <button
                        key={`${a.label || 'act'}-${idx}`}
                        type="button"
                        onClick={() => handleClick(a)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors"
                        style={{
                            background: 'var(--ui-well)',
                            color: 'var(--ui-ink)',
                            border: '1px solid var(--ui-edge)',
                        }}
                    >
                        <span>{String(a.label || 'Action')}</span>
                    </button>
                ))}
            </div>
        </div>
    );
});

// ── Unified Onyx Studio Catalog (includes Basic v1 + Onyx Components) ───
export const ONYX_REACT_COMPONENTS = [
    OnyxMetricStrip,
    OnyxVendorStrip,
    OnyxItemCard,
    OnyxItemGrid,
    OnyxPrintCard,
    OnyxPaymentsCard,
    OnyxShipmentCard,
    OnyxLaserCutfileCard,
    OnyxActionChips,
] as const;

export const ONYX_CATALOG_META = [
    { name: 'OnyxMetricStrip', group: 'Onyx', desc: 'KPI metric tiles (1–6) with semantic tones & tabular numerals' },
    { name: 'OnyxVendorStrip', group: 'Onyx', desc: 'Vendor-colored filter pills sourced from lib/consts.tsx' },
    { name: 'OnyxItemCard', group: 'Onyx', desc: 'Single item card with photo/axo, ItemTag, role-safe price, Inspect/+Print/Ask Chan' },
    { name: 'OnyxItemGrid', group: 'Onyx', desc: 'Embedded InventoryArtifact grid/list viewer with inline spotlight & print staging' },
    { name: 'OnyxPrintCard', group: 'Onyx', desc: 'Printable/export card (PDF, Thermal, XLSX, CSV, Laser) with preview & launch' },
    { name: 'OnyxPaymentsCard', group: 'Onyx', desc: 'Finance summary card opening PaymentsArtifact (role-gated)' },
    { name: 'OnyxShipmentCard', group: 'Onyx', desc: 'Crate & trucking summary card opening Logistics (Admin/Dev only)' },
    { name: 'OnyxLaserCutfileCard', group: 'Onyx', desc: 'Boxes.py crate stencil card with safe dimension clamping & SVG/lbrn2 export' },
    { name: 'OnyxActionChips', group: 'Onyx', desc: 'Interactive chip row dispatching prompt, view, vendor, search, or print actions' },
] as const;

const mergedComponents: ComponentApi[] = [
    ...Array.from(basicCatalog.components.values()),
    ...(ONYX_REACT_COMPONENTS as unknown as ComponentApi[]),
];

export const ONYX_CATALOG_SUMMARY_PROMPT = `A2UI v1.0 GENERATIVE UI:
When the user asks for an overview, comparison, item gallery, printable job, financial summary, crate/shipment card, or interactive dashboard inside the Home screen, call \`render_a2ui_surface\`.
Catalog ID: "${ONYX_CATALOG_ID}" (protocolVersion "1.0").
Available components:
- Basic: Column, Row, Card, Text, Divider, Tabs, List, Button
- Onyx:
  - OnyxMetricStrip { title?, metrics: [{ label, value, sub?, tone?: "default"|"accent"|"ok"|"warn"|"bad" }] }
  - OnyxVendorStrip { title?, vendors: [{ code, name?, count? }] }
  - OnyxItemCard { itemId, subtitle?, badge? }
  - OnyxItemGrid { title?, itemIds: string[], displayMode?: "grid"|"list" }
  - OnyxPrintCard { title, format: "grid"|"single"|"compact"|"compactGrid"|"largeColor"|"ribbonCanoe"|"letterCanoe"|"flatRibbon"|"control"|"phomemo50x30"|"phomemo50x50"|"xlsx_selected"|"xlsx_v3"|"xlsx_v2"|"csv_archive", description?, itemIds: string[] }
  - OnyxPaymentsCard { title, vendor?, summary?, paymentIds?, itemIds? }
  - OnyxShipmentCard { title, truckId?, crateId?, status?, summary? }
  - OnyxLaserCutfileCard { crateId, generator?, xMm, yMm, hMm, materialThicknessMm?, burnMm? }
  - OnyxActionChips { title?, actions: [{ label, prompt?, view?, vendor?, search?, format?, variant?: "primary"|"default" }] }
You may pass either \`preset\` ("inventory_grid"|"printable"|"payments"|"shipment"|"overview") OR explicit A2UI v1.0 \`messages\` ([createSurface, updateComponents, updateDataModel]). Rules: component \`id\` values must be UAX #31 identifiers (letters/digits/underscores, no hyphens); Text \`variant\` is "body" or "caption" (use Markdown ### for headings).`;

export const onyxCatalog = new Catalog<ComponentApi, any>(
    ONYX_CATALOG_ID,
    '1.0',
    mergedComponents,
    Array.from(basicCatalog.functions.values()),
    {
        title: 'Onyx.mx Studio Catalog',
        description: 'Official A2UI v1.0 catalog combining A2UI Basic primitives with Onyx.mx inventory, printables, finance, and logistics components.',
        instructions: ONYX_CATALOG_SUMMARY_PROMPT,
    }
);
