/**
 * Zero-dependency in-memory cache + extractor for Google Drive lossless hex-map PNGs.
 *
 * Kept free of any imports so low-level helpers (`utils.tsx`, `axonometric.ts`,
 * `itemShades.ts`, `hexMapStorage.ts`) can read it without circular dependencies.
 */

export interface DecodedHexGrid {
    hexString: string;
    cols: number;
    rows: number;
    dimensions: string;
}

const MAX_CACHE = 500;
const DRIVE_ID_RE = /(?:[?&]id=|\/d\/)([A-Za-z0-9_-]{20,})/;
const decodedCache = new Map<string, DecodedHexGrid>();

export function extractHexPngCacheKey(url: string): string {
    const clean = String(url || '').trim();
    if (!clean) return '';
    const m = DRIVE_ID_RE.exec(clean);
    return m ? m[1] : clean;
}

/** Extract Google Drive hex PNG URL from `processed_media_urls._hex_png_url` or `spatial_points[].hex_png_url`. */
export function extractItemHexPngUrl(item: any): string | undefined {
    if (!item || typeof item !== 'object') return undefined;
    const it = item.data && typeof item.data === 'object' ? { ...item.data, ...item } : item;

    let pmu = it.processed_media_urls || it.processedMediaUrls;
    if (typeof pmu === 'string' && pmu.trim().startsWith('{')) {
        try { pmu = JSON.parse(pmu); } catch { pmu = null; }
    }
    if (pmu && typeof pmu === 'object') {
        const direct = pmu._hex_png_url || pmu.hex_png_url;
        if (typeof direct === 'string' && direct.trim()) return direct.trim();
    }

    let sp = it.spatial_points || it.spatialPoints;
    if (typeof sp === 'string' && sp.trim()) {
        try { sp = JSON.parse(sp); } catch { sp = null; }
    }
    const arr = Array.isArray(sp) ? sp : (sp && typeof sp === 'object' ? [sp] : []);
    for (const p of arr) {
        if (p && typeof p === 'object') {
            const u = p.hex_png_url || p.hexPngUrl;
            if (typeof u === 'string' && u.trim()) return u.trim();
        }
    }
    return undefined;
}

export function setDecodedHexPng(url: string, grid: DecodedHexGrid): void {
    const key = extractHexPngCacheKey(url);
    if (!key) return;
    if (decodedCache.size >= MAX_CACHE && !decodedCache.has(key)) {
        const oldest = decodedCache.keys().next().value;
        if (oldest !== undefined) decodedCache.delete(oldest);
    }
    decodedCache.set(key, grid);
}

export function peekDecodedHexPng(url?: string): DecodedHexGrid | undefined {
    if (!url) return undefined;
    const key = extractHexPngCacheKey(url);
    return key ? decodedCache.get(key) : undefined;
}

/** Synchronous check: returns `"COLSxROWS:#HEX,..."` if the item's Drive hex PNG is already decoded in memory. */
export function peekItemFullHexMap(item: any): string | undefined {
    const url = extractItemHexPngUrl(item);
    if (!url) return undefined;
    const hit = peekDecodedHexPng(url);
    return hit?.hexString ? `${hit.dimensions}:${hit.hexString}` : undefined;
}
