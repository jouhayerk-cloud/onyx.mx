import { getDefaultStore } from 'jotai';
import {
    activeViewAtom,
    inventoryAtom,
    SelectedItemDataAtom,
    SelectedItemRowAtom,
    selectedCrateIdAtom,
    storeInventoryAtom,
} from './atoms';
import { DEFAULT_EXCHANGE_RATE } from './consts';
import { calculateCodesAndPrices, formatDimensionsMetricOnly } from './utils';

/** One inventory entry sent to the iOS companion's Siri / Spotlight index (whitelisted fields only: no cost, no vendor names). */
export interface SiriIndexItem {
    /** `inventory:<row>` or `production:<row>`: the two collections can share row ids. */
    id: string;
    barcode: string;
    shape: string;
    shortDescription: string;
    stone: string;
    status: string;
    crateId: string;
    size: string;
    /** First segment of the item id (vendor code), never the vendor name. */
    vendorCode: string;
    book: string;
}

export interface OnyxNavigateRoute {
    type: 'item' | 'view' | 'crate';
    id: string;
}

const VALID_VIEWS = [
    'create', 'inventory', 'logistics', 'warehouse', 'trucking', 'packing',
    'finance', 'upload', 'control', 'dashboard', 'overview', 'workbook',
    'typeboard', 'store', 'process', 'viewer', 'welcome', 'onyx',
    'pico-bridge', 'onyx-reg', 'devices', 'threed', 'image-canvas',
] as const;

type OnyxView = (typeof VALID_VIEWS)[number];
const VALID_VIEW_SET = new Set<string>(VALID_VIEWS);

let lastSent = '';
let timer: ReturnType<typeof setTimeout> | undefined;
let lastSiriSync: { count: number; syncedAt: string | null } = { count: 0, syncedAt: null };

export function getSiriSyncStatus(): { count: number; syncedAt: string | null } {
    return { ...lastSiriSync };
}

function toSiriItems(records: any[]): SiriIndexItem[] {
    const out: SiriIndexItem[] = [];
    for (const r of records) {
        const rawId = r?.row ?? r?.id;
        if (rawId === undefined || rawId === null || rawId === '') continue;
        const norm = r.data ?? {};
        out.push({
            id: `${r.source === 'production' ? 'production' : 'inventory'}:${rawId}`,
            // A stored book_barcode wins: the calculation returns '-' for unpriced rows.
            barcode: norm.book_barcode || calculateCodesAndPrices(norm, DEFAULT_EXCHANGE_RATE, '326').bookBarcode,
            shape: String(norm.shape || ''),
            shortDescription: String(norm.shortDescription || ''),
            stone: [norm.color, norm.material].filter(Boolean).join(' '),
            status: String(norm.status || ''),
            crateId: String(norm.crateId || ''),
            size: formatDimensionsMetricOnly(norm.widthCm, norm.heightCm, norm.lengthCm),
            vendorCode: String(norm.itemId || '').split('-')[0],
            book: String(norm.workbook || ''),
        });
    }
    return out;
}

/** Sends all inventory items to the iOS companion's Spotlight / Siri index. No-op outside the companion app. */
export function pushSiriIndex(records: any[]): void {
    if (typeof window === 'undefined') return;
    const handler = (window as any).webkit?.messageHandlers?.onyxSiri;
    if (!handler) return;
    clearTimeout(timer);
    // Debounced: the inventory and production subscriptions fire back to back on every sync.
    timer = setTimeout(() => {
        const items = toSiriItems(records);
        const json = JSON.stringify(items);
        if (json === lastSent) return;
        lastSent = json;
        const syncedAt = new Date().toISOString();
        lastSiriSync = { count: items.length, syncedAt };
        handler.postMessage({ op: 'index', items, syncedAt });
    }, 2000);
}

/** Tells the iOS companion to delete the Siri / Spotlight index and the widget cache. Call when the user signs out. */
export function clearSiriIndex(): void {
    if (typeof window === 'undefined') return;
    const handler = (window as any).webkit?.messageHandlers?.onyxSiri;
    if (!handler) return;
    clearTimeout(timer);
    lastSent = '';
    lastSiriSync = { count: 0, syncedAt: null };
    handler.postMessage({ op: 'clear' });
}

/** Registers window.onyxNavigate so native Siri Intents and deep links can route inside the web app. */
export function installNavigateHandler(): void {
    if (typeof window === 'undefined') return;
    const store = getDefaultStore();
    let unsubs: Array<() => void> = [];

    // Returns false only when an item route cannot be resolved yet (data still loading).
    const apply = (route: OnyxNavigateRoute): boolean => {
        if (!route || typeof route !== 'object') return true;
        // Native item ids carry the collection prefix (`inventory:12`); the row id is the part after it.
        const id = typeof route.id === 'string' ? route.id.trim().replace(/^(inventory|production):/, '') : '';
        if (!id) return true;

        if (route.type === 'item') {
            store.set(activeViewAtom, 'inventory');
            const compact = (s: unknown) => String(s || '').toLowerCase().replace(/[\s-]+/g, '');
            const compactId = compact(id);
            // WIP items live in inventoryAtom, store-status items in storeInventoryAtom.
            const item = [...store.get(inventoryAtom), ...store.get(storeInventoryAtom)]
                .find((r: any) => {
                    if (String(r?.row ?? r?.id) === id) return true;
                    const barcode =
                        r?.data?.book_barcode ||
                        calculateCodesAndPrices(r?.data ?? {}, DEFAULT_EXCHANGE_RATE, '326').bookBarcode;
                    return compactId !== '' && compact(barcode) === compactId;
                });
            if (!item) return false;
            store.set(SelectedItemRowAtom, (item as any).row ?? (item as any).id ?? id);
            store.set(SelectedItemDataAtom, (item as any).data ?? null);
        } else if (route.type === 'crate') {
            store.set(activeViewAtom, 'warehouse');
            store.set(selectedCrateIdAtom, id);
        } else if (route.type === 'view') {
            if (VALID_VIEW_SET.has(id)) {
                store.set(activeViewAtom, id as OnyxView);
            }
        }
        return true;
    };

    const navigate = (route: OnyxNavigateRoute) => {
        (window as any).__onyxPendingRoute = undefined;
        unsubs.forEach((u) => u());
        unsubs = [];
        if (apply(route)) return;
        // Cold launch: retry until RxDB fills the atoms, then stop.
        const retry = () => {
            if (!apply(route)) return;
            unsubs.forEach((u) => u());
            unsubs = [];
        };
        unsubs = [store.sub(inventoryAtom, retry), store.sub(storeInventoryAtom, retry)];
    };
    (window as any).onyxNavigate = navigate;

    // Native parks a cold-launch route here before this handler exists.
    const pending = (window as any).__onyxPendingRoute;
    if (pending) navigate(pending);
}

/** Keeps the iOS companion's active item context in sync with SelectedItemRowAtom. No-op outside the companion app. */
export function installCurrentItemSync(): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (window as any).webkit?.messageHandlers?.onyxSiri;
    if (!handler) return () => {};

    const store = getDefaultStore();
    let lastItemId: string | null | undefined;

    const push = () => {
        const row = store.get(SelectedItemRowAtom);
        // Same id form as the Siri index entities (inventory:<id>), so the on-screen item resolves.
        const itemId = row != null && row !== '' ? `inventory:${row}` : null;
        if (itemId === lastItemId) return;
        lastItemId = itemId;
        handler.postMessage({ op: 'current', itemId });
    };

    push();
    return store.sub(SelectedItemRowAtom, push);
}

export interface NativeSiriStatus {
    cloudConfigured: boolean;
    endpoint: string;
    indexedCount: number;
    widgetCount: number;
    hasAppGroup: boolean;
}

async function callNativeSiri<T = any>(payload: Record<string, unknown>): Promise<T | null> {
    if (typeof window === 'undefined') return null;
    const handler = (window as any).webkit?.messageHandlers?.onyxSiri;
    if (!handler?.postMessage) return null;
    try {
        const res = await handler.postMessage(payload);
        return (res ?? null) as T | null;
    } catch {
        return null;
    }
}

export async function getNativeSiriStatus(): Promise<NativeSiriStatus | null> {
    const res = await callNativeSiri<NativeSiriStatus & { ok?: boolean }>({ op: 'status' });
    if (!res || res.ok === false) return null;
    return {
        cloudConfigured: Boolean(res.cloudConfigured),
        endpoint: String(res.endpoint || ''),
        indexedCount: Number(res.indexedCount || 0),
        widgetCount: Number(res.widgetCount || 0),
        hasAppGroup: Boolean(res.hasAppGroup),
    };
}

export async function configureNativeSiriCloud(params: {
    token: string;
    endpoint: string;
    lang: 'en' | 'es';
}): Promise<boolean> {
    const res = await callNativeSiri<{ ok?: boolean; cloudConfigured?: boolean }>({
        op: 'configureCloud',
        token: params.token,
        endpoint: params.endpoint,
        lang: params.lang,
    });
    return Boolean(res?.ok && res?.cloudConfigured);
}

export async function clearNativeSiriCloud(): Promise<boolean> {
    const res = await callNativeSiri<{ ok?: boolean }>({ op: 'clearCloud' });
    return Boolean(res?.ok);
}

export async function openNativeShortcutsSheet(): Promise<boolean> {
    const res = await callNativeSiri<{ ok?: boolean }>({ op: 'openShortcuts' });
    return Boolean(res?.ok);
}
