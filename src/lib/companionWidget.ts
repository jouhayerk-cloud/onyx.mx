import { calculateCodesAndPrices, collectAllImages, formatDimensionsMetricOnly, getSizedImageUrl } from './utils';
import { DEFAULT_EXCHANGE_RATE, vendors } from './consts';

/** One card of the iOS Home Screen widget (ios/OnyxCompanion/Shared/WidgetSnapshot.swift reads the same keys). */
export interface WidgetCard {
    id: string;
    barcode: string;
    vendorColor: string;
    shape: string;
    desc: string;
    stone: string;
    size: string;
    imageUrl: string | null;
}

const MAX_CARDS = 12;
let lastSent = '';
let timer: ReturnType<typeof setTimeout> | undefined;
let lastWidgetSync: { count: number; syncedAt: string | null } = { count: 0, syncedAt: null };

export function getWidgetSyncStatus(): { count: number; syncedAt: string | null } {
    return { ...lastWidgetSync };
}

/** The newest items as widget cards, in the inventory card's words (UnifiedInventoryCard). */
export function toWidgetCards(records: any[]): WidgetCard[] {
    const time = (r: any) => Date.parse(r.data?.createdAt ?? '') || 0;
    return [...records]
        .sort((a, b) => time(b) - time(a))
        .slice(0, MAX_CARDS)
        .map(r => {
            const norm = r.data ?? {};
            const vendor = String(norm.itemId || '').split('-')[0];
            return {
                id: String(r.row ?? r.id),
                // A stored book_barcode wins: the calculation returns '-' for unpriced rows.
                barcode: norm.book_barcode || calculateCodesAndPrices(norm, DEFAULT_EXCHANGE_RATE, '326').bookBarcode,
                vendorColor: vendors[vendor as keyof typeof vendors]?.color || '#cccccc',
                shape: String(norm.shape || 'OBJ'),
                desc: String(norm.shortDescription || ''),
                stone: [norm.color, norm.material].filter(Boolean).join(' '),
                size: formatDimensionsMetricOnly(norm.widthCm, norm.heightCm, norm.lengthCm),
                imageUrl: getSizedImageUrl(collectAllImages(norm, { dropVideos: true })[0], 200),
            };
        });
}

/** Sends the newest items to the iOS companion's widget. No-op outside the companion app. */
export function pushLatestToWidget(records: any[]): void {
    const handler = (window as any).webkit?.messageHandlers?.onyxWidget;
    if (!handler) return;
    clearTimeout(timer);
    // Debounced: the inventory and production subscriptions fire back to back on every sync.
    timer = setTimeout(() => {
        const cards = toWidgetCards(records);
        const json = JSON.stringify(cards);
        if (json === lastSent) return;
        lastSent = json;
        lastWidgetSync = { count: cards.length, syncedAt: new Date().toISOString() };
        handler.postMessage({ items: cards });
    }, 2000);
}
