import { getDefaultStore } from 'jotai';
import {
    activeViewAtom,
    inventoryAtom,
    inventorySearchTermAtom,
    isInventorySearchOpenAtom,
    SelectedItemDataAtom,
    SelectedItemRowAtom,
    selectedCrateIdAtom,
    storeInventoryAtom,
    userAtom,
} from './atoms';
import { DEFAULT_EXCHANGE_RATE, SCRIPT_URL } from './consts';
import { calculateCodesAndPrices } from './utils';
import { syncSiriNow } from './companionSiri';
import { syncWidgetNow } from './companionWidget';

export interface NativeScannerAvailability {
    supported: boolean;
    available: boolean;
}

export interface NativeScanItem {
    payload: string;
    symbology: string;
}

export type NativeScanOnceResult =
    | { cancelled: true }
    | { cancelled: false; payload: string; symbology: string };

export interface NativeBatchScanResult {
    cancelled: boolean;
    items: NativeScanItem[];
    count: number;
}

export type NativeMediaResult =
    | { cancelled: true }
    | {
          cancelled: false;
          url: string;
          mimeType: string;
          bytes: number;
          width: number;
          height: number;
      };

export type OnyxHardwareEvent =
    | { type: 'scan'; payload: string; symbology: string }
    | { type: 'dockScan'; payload: string; symbology: string }
    | { type: string; [key: string]: unknown };

export type NfcTagTarget =
    | { type: 'item'; barcode: string }
    | { type: 'crate'; crateId: string };

export interface NfcTagLinks {
    httpsUrl: string;
    companionUrl: string;
}

export interface OnyxHardwareBridgeAPI {
    isAvailable: () => boolean;
    isScannerAvailable: () => Promise<NativeScannerAvailability>;
    scanOnce: (options?: { symbologies?: string[] }) => Promise<NativeScanOnceResult>;
    startBatchScan: (
        onScan: (scan: NativeScanItem) => void,
        options?: { symbologies?: string[] }
    ) => Promise<NativeBatchScanResult>;
    capturePhoto: (options?: {
        source?: 'camera' | 'library';
        maxDimension?: number;
        quality?: number;
    }) => Promise<NativeMediaResult>;
    captureVideo: (options?: {
        source?: 'camera' | 'library';
        maxDurationSec?: number;
    }) => Promise<NativeMediaResult>;
    fetchMediaBlob: (localUrl: string) => Promise<Blob>;
    releaseMedia: (localUrl: string) => Promise<void>;
    setDockVisible: (visible: boolean) => void;
    buildNfcTagLinks: (target: NfcTagTarget) => NfcTagLinks;
}

const APP_BASE_URL = 'https://jouhayerk-cloud.github.io/onyx.mx/';

function getMessageHandlers(): Record<string, { postMessage: (body: unknown) => Promise<any> | void }> | undefined {
    if (typeof window === 'undefined') return undefined;
    return (window as any).webkit?.messageHandlers;
}

function compactBarcode(value: unknown): string {
    return String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '');
}

function getItemBarcode(record: any): string {
    const norm = record?.data ?? {};
    return (
        norm.book_barcode ||
        calculateCodesAndPrices(norm, DEFAULT_EXCHANGE_RATE, '326').bookBarcode
    );
}

function parseScannedTarget(rawPayload: string): { kind: 'crate' | 'item'; query: string } {
    const trimmed = rawPayload.trim();
    if (!trimmed) return { kind: 'item', query: '' };

    if (/^(https?|onyxcompanion):/i.test(trimmed)) {
        try {
            const url = new URL(trimmed);
            const crateParam = url.searchParams.get('crate');
            if (crateParam && crateParam.trim()) {
                return { kind: 'crate', query: crateParam.trim() };
            }

            const tagParam = url.searchParams.get('tagid') || url.searchParams.get('tagID');
            if (tagParam && tagParam.trim()) {
                return { kind: 'item', query: tagParam.trim() };
            }

            if (url.protocol.toLowerCase() === 'onyxcompanion:') {
                const host = url.hostname.toLowerCase();
                const firstSegment = url.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
                const decoded = decodeURIComponent(firstSegment).trim();
                if (decoded) {
                    if (host === 'crate') return { kind: 'crate', query: decoded };
                    if (host === 'tag' || host === 'item') return { kind: 'item', query: decoded };
                }
            }
        } catch {
            // Fall through to raw payload string when URL parsing fails.
        }
    }

    return { kind: 'item', query: trimmed };
}

/** The loaded inventory record for a row id or a barcode (stored or computed), if any. */
export function findItemByCode(code: string): any | undefined {
    const store = getDefaultStore();
    const query = code.trim();
    const normalizedQuery = compactBarcode(query);
    const records = [...store.get(inventoryAtom), ...store.get(storeInventoryAtom)];
    return records.find((record: any) => {
        const rowId = String(record?.row ?? record?.id ?? '').trim();
        if (rowId === query) return true;
        if (!normalizedQuery) return false;
        return (
            compactBarcode(rowId) === normalizedQuery ||
            compactBarcode(getItemBarcode(record)) === normalizedQuery
        );
    });
}

function routeDockScan(payload: string): void {
    const parsed = parseScannedTarget(payload);
    if (!parsed.query) return;

    const store = getDefaultStore();

    if (parsed.kind === 'crate') {
        store.set(activeViewAtom, 'warehouse');
        store.set(selectedCrateIdAtom, parsed.query);
        return;
    }

    const query = parsed.query;
    const matched = findItemByCode(query);

    store.set(activeViewAtom, 'inventory');
    if (matched) {
        store.set(SelectedItemRowAtom, (matched as any).row ?? (matched as any).id ?? query);
        store.set(SelectedItemDataAtom, (matched as any).data ?? null);
    } else {
        store.set(inventorySearchTermAtom, query);
        store.set(isInventorySearchOpenAtom, true);
    }
}

/** Returns true when running inside the iOS Onyx Companion WebView with native hardware handlers. */
export function isCompanionHardwareAvailable(): boolean {
    const handlers = getMessageHandlers();
    return Boolean(handlers?.onyxScan || handlers?.onyxCamera);
}

/** Checks scanner support and camera permission on the native device. */
export async function isNativeScannerAvailable(): Promise<NativeScannerAvailability> {
    const handler = getMessageHandlers()?.onyxScan;
    if (!handler) return { supported: false, available: false };
    try {
        const res = await handler.postMessage({ op: 'isAvailable' });
        return {
            supported: Boolean(res?.supported),
            available: Boolean(res?.available),
        };
    } catch {
        return { supported: false, available: false };
    }
}

/** Opens the native scanner for a single barcode/QR scan. */
export async function scanBarcodeOnce(options?: {
    symbologies?: string[];
}): Promise<NativeScanOnceResult> {
    const handler = getMessageHandlers()?.onyxScan;
    if (!handler) {
        throw new Error('Native scanner bridge is not available');
    }

    const res = await handler.postMessage({
        op: 'scanOnce',
        ...(options?.symbologies?.length ? { symbologies: options.symbologies } : {}),
    });

    if (res?.error) {
        throw new Error(String(res.error));
    }
    if (res?.cancelled) {
        return { cancelled: true };
    }
    return {
        cancelled: false,
        payload: String(res?.payload ?? ''),
        symbology: String(res?.symbology ?? ''),
    };
}

/** Opens the native scanner in continuous batch mode, streaming unique scans via `onScan`. */
export async function startBatchBarcodeScan(
    onScan: (scan: NativeScanItem) => void,
    options?: { symbologies?: string[] }
): Promise<NativeBatchScanResult> {
    const handler = getMessageHandlers()?.onyxScan;
    if (!handler) {
        throw new Error('Native scanner bridge is not available');
    }

    const onHardwareEvent = (event: Event) => {
        const detail = (event as CustomEvent<OnyxHardwareEvent>).detail;
        if (!detail || detail.type !== 'scan') return;
        onScan({
            payload: String(detail.payload ?? ''),
            symbology: String(detail.symbology ?? ''),
        });
    };

    window.addEventListener('onyx:hardware', onHardwareEvent);
    try {
        const res = await handler.postMessage({
            op: 'startBatch',
            ...(options?.symbologies?.length ? { symbologies: options.symbologies } : {}),
        });

        if (res?.error) {
            throw new Error(String(res.error));
        }

        const rawItems = Array.isArray(res?.items) ? res.items : [];
        const items: NativeScanItem[] = rawItems.map((item: any) => ({
            payload: String(item?.payload ?? ''),
            symbology: String(item?.symbology ?? ''),
        }));
        return {
            cancelled: Boolean(res?.cancelled),
            items,
            count: typeof res?.count === 'number' ? res.count : items.length,
        };
    } finally {
        window.removeEventListener('onyx:hardware', onHardwareEvent);
    }
}

/** Captures or selects a photo natively, returning a lightweight `onyx-local://` URL. */
export async function captureNativePhoto(options?: {
    source?: 'camera' | 'library';
    maxDimension?: number;
    quality?: number;
}): Promise<NativeMediaResult> {
    const handler = getMessageHandlers()?.onyxCamera;
    if (!handler) {
        throw new Error('Native camera bridge is not available');
    }

    const res = await handler.postMessage({
        op: 'capturePhoto',
        source: options?.source ?? 'camera',
        ...(options?.maxDimension != null ? { maxDimension: options.maxDimension } : {}),
        ...(options?.quality != null ? { quality: options.quality } : {}),
    });

    if (res?.error) {
        throw new Error(String(res.error));
    }
    if (res?.cancelled) {
        return { cancelled: true };
    }
    return {
        cancelled: false,
        url: String(res?.url ?? ''),
        mimeType: String(res?.mimeType ?? 'image/jpeg'),
        bytes: Number(res?.bytes ?? 0),
        width: Number(res?.width ?? 0),
        height: Number(res?.height ?? 0),
    };
}

/** Captures or selects a video natively, returning a lightweight `onyx-local://` URL. */
export async function captureNativeVideo(options?: {
    source?: 'camera' | 'library';
    maxDurationSec?: number;
}): Promise<NativeMediaResult> {
    const handler = getMessageHandlers()?.onyxCamera;
    if (!handler) {
        throw new Error('Native camera bridge is not available');
    }

    const res = await handler.postMessage({
        op: 'captureVideo',
        source: options?.source ?? 'camera',
        ...(options?.maxDurationSec != null ? { maxDurationSec: options.maxDurationSec } : {}),
    });

    if (res?.error) {
        throw new Error(String(res.error));
    }
    if (res?.cancelled) {
        return { cancelled: true };
    }
    return {
        cancelled: false,
        url: String(res?.url ?? ''),
        mimeType: String(res?.mimeType ?? 'video/quicktime'),
        bytes: Number(res?.bytes ?? 0),
        width: Number(res?.width ?? 0),
        height: Number(res?.height ?? 0),
    };
}

/** Fetches the binary Blob for a native `onyx-local://` media URL without base64 overhead. */
export async function fetchNativeMediaBlob(localUrl: string): Promise<Blob> {
    const response = await fetch(localUrl);
    if (!response.ok) {
        throw new Error(`Failed to fetch native media (${response.status})`);
    }
    return response.blob();
}

/** Releases a temporary native `onyx-local://` media file once uploaded or discarded. */
export async function releaseNativeMedia(localUrl: string): Promise<void> {
    if (!localUrl) return;
    const handler = getMessageHandlers()?.onyxCamera;
    if (!handler) return;
    const res = await handler.postMessage({ op: 'release', url: localUrl });
    if (res?.error) {
        throw new Error(String(res.error));
    }
}

/** Deletes every native `onyx-local://` media file (sign-out). No-op outside the companion app. */
export function releaseAllNativeMedia(): void {
    const handler = getMessageHandlers()?.onyxCamera;
    if (handler) void Promise.resolve(handler.postMessage({ op: 'releaseAll' })).catch(() => {});
}

/** Shows or hides the native Liquid Glass floating hardware dock. No-op outside the companion app. */
export function setNativeDockVisible(visible: boolean): void {
    const handler = getMessageHandlers()?.onyxChrome;
    if (!handler) return;
    handler.postMessage({ op: 'setDockVisible', visible: Boolean(visible) });
}

const cameraTriggerCovers = new Set<string>();

/** Hides the native camera trigger while anything covers its corner (tools tray, open island). No-op outside the companion app. */
export function setNativeCameraTriggerCovered(by: 'tray' | 'island', covered: boolean): void {
    if (covered) cameraTriggerCovers.add(by);
    else cameraTriggerCovers.delete(by);
    getMessageHandlers()?.onyxChrome?.postMessage({ op: 'setCameraTriggerVisible', visible: cameraTriggerCovers.size === 0 });
}

/** Gives the native controls (status pill, camera trigger, status bar) the app theme's look. No-op outside the companion app. */
export function setNativeTheme(theme: 'light' | 'dark'): void {
    getMessageHandlers()?.onyxChrome?.postMessage({ op: 'setTheme', theme });
}

/** Triggers a subtle native iOS haptic pulse via onyxChrome. No-op outside the companion app. */
export function triggerNativeHaptic(style: 'light' | 'medium' = 'light'): void {
    if (typeof window === 'undefined') return;
    try {
        (window as any).webkit?.messageHandlers?.onyxChrome?.postMessage({ op: 'haptic', style });
    } catch {
        // No-op outside iOS companion.
    }
}

/** Returns true when the native iOS Onyx Companion AR Quick Look handler (`onyxAR`) is registered. */
export function isNativeArAvailable(): boolean {
    return Boolean(getMessageHandlers()?.onyxAR);
}

export interface ArModelRequest {
    tag: string;
    name?: string | null;
    version: string | null;
    title?: string;
}

/**
 * Opens a .usdz in native AR Quick Look (Drive links allowed). Returns false outside the companion or on failure.
 * Without a `url`, the app gets the model of `model.tag` from the private Drive folder. A new `model.version` makes it
 * download the file again.
 */
export async function arPreview(
    url: string | null,
    title?: string,
    canonicalUrl?: string,
    model?: { tag: string; name?: string | null; version: string | null }
): Promise<boolean> {
    const handler = getMessageHandlers()?.onyxAR;
    if (!handler) return false;
    try {
        const cleanName = model?.name && model.name !== model.tag ? model.name : undefined;
        const res = await handler.postMessage({
            op: 'preview',
            title,
            canonicalUrl,
            // The app downloads the file itself, so a path on this site must become a full address.
            ...(url && { url: new URL(url, window.location.href).href }),
            ...(model && {
                tag: model.tag,
                version: model.version,
                ...(cleanName ? { name: cleanName } : {}),
                scriptUrl: SCRIPT_URL,
            }),
        });
        return !res?.error;
    } catch {
        return false;
    }
}

/** Opens multiple .usdz models in a single native AR Quick Look carousel. Returns false outside the companion or on failure. */
export async function arPreviewMany(
    models: ArModelRequest[],
    canonicalUrl?: string
): Promise<boolean> {
    const handler = getMessageHandlers()?.onyxAR;
    if (!handler || !models.length) return false;
    try {
        const res = await handler.postMessage({
            op: 'preview',
            models: models.map(m => ({
                tag: m.tag,
                ...(m.name && m.name !== m.tag ? { name: m.name } : {}),
                version: m.version,
                ...(m.title ? { title: m.title } : {}),
            })),
            scriptUrl: SCRIPT_URL,
            ...(canonicalUrl ? { canonicalUrl } : {}),
        });
        return !res?.error;
    } catch {
        return false;
    }
}

/** Builds zero-entitlement NFC NDEF HTTPS + Companion app handoff URLs for an item barcode or crate ID. */
export function buildNfcTagLinks(target: NfcTagTarget): NfcTagLinks {
    if (target.type === 'item') {
        const encoded = encodeURIComponent(target.barcode.trim());
        return {
            httpsUrl: `${APP_BASE_URL}?tagid=${encoded}`,
            companionUrl: `onyxcompanion://tag/${encoded}`,
        };
    }

    const encoded = encodeURIComponent(target.crateId.trim());
    return {
        httpsUrl: `${APP_BASE_URL}?crate=${encoded}`,
        companionUrl: `onyxcompanion://crate/${encoded}`,
    };
}

/** Installs `window.__onyxHardwareEvent` and `window.onyxHardware`, returning a cleanup function. */
export function installHardwareBridge(): () => void {
    if (typeof window === 'undefined') return () => {};

    const api: OnyxHardwareBridgeAPI = {
        isAvailable: isCompanionHardwareAvailable,
        isScannerAvailable: isNativeScannerAvailable,
        scanOnce: scanBarcodeOnce,
        startBatchScan: startBatchBarcodeScan,
        capturePhoto: captureNativePhoto,
        captureVideo: captureNativeVideo,
        fetchMediaBlob: fetchNativeMediaBlob,
        releaseMedia: releaseNativeMedia,
        setDockVisible: setNativeDockVisible,
        buildNfcTagLinks,
    };

    const eventReceiver = (detail: OnyxHardwareEvent) => {
        if (!detail || typeof detail !== 'object') return;
        window.dispatchEvent(new CustomEvent('onyx:hardware', { detail }));
        if (detail.type === 'dockScan' && typeof detail.payload === 'string') {
            routeDockScan(detail.payload);
        } else if (detail.type === 'requestNativeSync') {
            const store = getDefaultStore();
            if (!store.get(userAtom)) return; // signed out: the phone must stay empty
            const all = [...store.get(inventoryAtom), ...store.get(storeInventoryAtom)];
            void syncSiriNow(all);
            void syncWidgetNow(all);
        }
    };

    (window as any).__onyxHardwareEvent = eventReceiver;
    (window as any).onyxHardware = api;
    // Asked by the native Add Item sheet; loaded only then.
    (window as any).onyxEntry = async (op: string, input: unknown) =>
        (await import('../features/entry/nativeEntry')).nativeEntry(op, input);

    return () => {
        if ((window as any).__onyxHardwareEvent === eventReceiver) {
            delete (window as any).__onyxHardwareEvent;
        }
        if ((window as any).onyxHardware === api) {
            delete (window as any).onyxHardware;
        }
    };
}
