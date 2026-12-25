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

const MAX_CARDS = 24;
let lastSent = '';
let timer: ReturnType<typeof setTimeout> | undefined;
let lastWidgetSync: { count: number; syncedAt: string | null } = { count: 0, syncedAt: null };

export function getWidgetSyncStatus(): { count: number; syncedAt: string | null } {
    return { ...lastWidgetSync };
}

/** The newest items as widget cards, in the inventory card's words (UnifiedInventoryCard). */
export function toWidgetCards(records: any[]): WidgetCard[] {
    const time = (r: any) => Date.parse(String(r?.data?.createdAt ?? '')) || 0;
    return [...(Array.isArray(records) ? records : [])]
        .filter((r) => r?.row !== undefined && r?.row !== null && r?.row !== '' || r?.id !== undefined && r?.id !== null && r?.id !== '')
        .sort((a, b) => time(b) - time(a))
        .slice(0, MAX_CARDS)
        .map((r) => {
            const norm = r.data ?? {};
            const vendor = String(norm.itemId ?? '').split('-')[0] || '';
            const computedBarcode = calculateCodesAndPrices(norm, DEFAULT_EXCHANGE_RATE, '326').bookBarcode;
            const firstImg = collectAllImages(norm, { dropVideos: true })[0];
            const rawImg = firstImg ? getSizedImageUrl(firstImg, 200) : null;
            const safeImg = typeof rawImg === 'string' && rawImg.startsWith('https://') ? rawImg : null;
            return {
                id: String(r.row ?? r.id),
                // Coerce every field so Swift JSONDecoder never drops the whole widget payload.
                barcode: String(norm.book_barcode || computedBarcode || ''),
                vendorColor: String(vendors[vendor as keyof typeof vendors]?.color || '#cccccc'),
                shape: String(norm.shape || 'OBJ'),
                desc: String(norm.shortDescription ?? ''),
                stone: [norm.color, norm.material].filter(Boolean).map(String).join(' '),
                size: String(formatDimensionsMetricOnly(norm.widthCm, norm.heightCm, norm.lengthCm) ?? ''),
                imageUrl: safeImg,
            };
        });
}

/** Sends the newest items to the iOS companion's widget. No-op outside the companion app. */
export function pushLatestToWidget(records: any[]): void {
    if (!Array.isArray(records) || records.length === 0) return;
    const handler = (window as any).webkit?.messageHandlers?.onyxWidget;
    if (!handler) return;
    clearTimeout(timer);
    // Debounced: faster on initial boot push, then 2s when inventory and production fire back to back.
    const delayMs = lastSent === '' ? 500 : 2000;
    timer = setTimeout(() => {
        const cards = toWidgetCards(records);
        if (cards.length === 0) return;
        const json = JSON.stringify(cards);
        if (json === lastSent) return;
        lastSent = json;
        // An older app replies nothing, which counts as saved.
        Promise.resolve(handler.postMessage({ items: cards })).then((res: any) => {
            if (res?.ok === false) throw new Error(res.error || 'Widget cards not saved');
            // A sign-out while the phone was saving has already reset the status.
            if (lastSent === json) lastWidgetSync = { count: cards.length, syncedAt: new Date().toISOString() };
        }).catch(() => {
            // allow the next push to retry
            lastSent = '';
        });
    }, delayMs);
}

/** Sign-out: drops a push that is still waiting and forgets the last one, so the next sign-in sends the cards again. */
export function resetWidgetSync(): void {
    clearTimeout(timer);
    lastSent = '';
    lastWidgetSync = { count: 0, syncedAt: null };
}

/** Immediately pushes the newest cards to the native Home Screen widget, bypassing debounce and dedupe. */
export async function syncWidgetNow(records: any[]): Promise<number> {
    const handler = (window as any).webkit?.messageHandlers?.onyxWidget;
    if (!handler?.postMessage) return 0;
    const cards = toWidgetCards(records);
    if (cards.length === 0) return 0;
    const json = JSON.stringify(cards);
    try {
        const res = await Promise.resolve(handler.postMessage({ items: cards }));
        if (res && res.ok === false) return 0;
        lastSent = json;
        const saved = typeof res?.saved === 'number' ? res.saved : cards.length;
        lastWidgetSync = { count: saved, syncedAt: new Date().toISOString() };
        return saved;
    } catch {
        lastSent = '';
        return 0;
    }
}
