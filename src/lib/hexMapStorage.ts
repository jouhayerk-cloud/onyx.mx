/**
 * Lossless Google Drive storage for 1:1 hex-map grids (120x120 = ~4-12 KB PNG on Drive
 * instead of ~115 KB CSV string inside Postgres `spatial_points` / `processed_media_urls`).
 *
 * Postgres retains:
 * - `_hex_png_url` / `spatial_points[].hex_png_url`: Google Drive file URL
 * - `_pixel_map_hex`: compact <=12x12 downsampled preview (~1.1 KB) for instant card swatches & colour filter
 * - `_band_shades`: precomputed 6-colour bar shades
 */
import { extractFileId, extractItemHexString, fetchImageBatch } from './utils';
import { extractItemHexMapString, parseHexMapString } from './axonometric';
import { isHexMapBackground } from './canonicalColors';
import {
    type DecodedHexGrid,
    extractItemHexPngUrl,
    peekDecodedHexPng,
    peekItemFullHexMap,
    setDecodedHexPng,
} from './hexPngCache';

export { type DecodedHexGrid, extractItemHexPngUrl, peekDecodedHexPng, peekItemFullHexMap };

const DEFAULT_CACHE_MAX = 300;
const decodeCache = new Map<string, Promise<DecodedHexGrid | null>>();

function stripDimsPrefix(raw: string): { body: string; cols?: number; rows?: number } {
    const m = /^\s*(\d+)x(\d+):([\s\S]+)$/.exec(raw || '');
    if (!m) return { body: raw || '' };
    const cols = parseInt(m[1], 10);
    const rows = parseInt(m[2], 10);
    return {
        body: m[3],
        cols: Number.isFinite(cols) && cols > 0 ? cols : undefined,
        rows: Number.isFinite(rows) && rows > 0 ? rows : undefined,
    };
}

function parseHexRgb(raw: string): [number, number, number] | null {
    const m = /^#?([0-9a-f]{6})/i.exec((raw || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function toHex(r: number, g: number, b: number): string {
    const c = (n: number) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
    return (`#${c(r)}${c(g)}${c(b)}`).toUpperCase();
}

/** Encode a hex grid (1 pixel = 1 hex cell) to a lossless PNG data URL. */
export function encodeHexGridToPngDataUrl(hexString: string, cols: number, rows: number): string {
    if (typeof document === 'undefined' || !hexString) return '';
    const parsed = stripDimsPrefix(hexString);
    const w = Math.max(1, Math.round(cols || parsed.cols || 20));
    const h = Math.max(1, Math.round(rows || parsed.rows || 20));
    const cells = parseHexMapString(parsed.body);
    if (!cells.length) return '';

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const imgData = ctx.createImageData(w, h);
    const buf = imgData.data;
    const total = w * h;
    for (let i = 0; i < total; i++) {
        const rgb = parseHexRgb(cells[i] || '#FFFFFF');
        const off = i * 4;
        if (rgb) {
            buf[off] = rgb[0];
            buf[off + 1] = rgb[1];
            buf[off + 2] = rgb[2];
        } else {
            buf[off] = 255;
            buf[off + 1] = 255;
            buf[off + 2] = 255;
        }
        buf[off + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
}

/**
 * Downsample a hex grid to <= `maxDim` per side (~12x12 = ~1.1 KB CSV) while preserving aspect ratio
 * and preferring non-background stone pixels inside each source block.
 */
export function downsampleHexGrid(hexString: string, cols: number, rows: number, maxDim = 12): DecodedHexGrid {
    const parsed = stripDimsPrefix(hexString);
    const srcCols = Math.max(1, Math.round(cols || parsed.cols || 20));
    const srcRows = Math.max(1, Math.round(rows || parsed.rows || 20));
    const cells = parseHexMapString(parsed.body);

    if (srcCols <= maxDim && srcRows <= maxDim && cells.length > 0) {
        const clean = cells.slice(0, srcCols * srcRows).map(c => c.toUpperCase());
        return {
            hexString: clean.join(','),
            cols: srcCols,
            rows: srcRows,
            dimensions: `${srcCols}x${srcRows}`,
        };
    }

    const outCols = srcCols >= srcRows
        ? Math.min(srcCols, maxDim)
        : Math.max(1, Math.round((Math.min(srcRows, maxDim) * srcCols) / srcRows));
    const outRows = srcRows >= srcCols
        ? Math.min(srcRows, maxDim)
        : Math.max(1, Math.round((Math.min(srcCols, maxDim) * srcRows) / srcCols));

    const out: string[] = [];
    for (let or = 0; or < outRows; or++) {
        const r0 = Math.floor((or * srcRows) / outRows);
        const r1 = Math.max(r0 + 1, Math.floor(((or + 1) * srcRows) / outRows));
        for (let oc = 0; oc < outCols; oc++) {
            const c0 = Math.floor((oc * srcCols) / outCols);
            const c1 = Math.max(c0 + 1, Math.floor(((oc + 1) * srcCols) / outCols));

            let stoneR = 0, stoneG = 0, stoneB = 0, stoneN = 0;
            for (let r = r0; r < r1; r++) {
                for (let c = c0; c < c1; c++) {
                    const rgb = parseHexRgb(cells[r * srcCols + c] || '#FFFFFF');
                    if (!rgb) continue;
                    if (!isHexMapBackground(rgb[0], rgb[1], rgb[2])) {
                        stoneR += rgb[0];
                        stoneG += rgb[1];
                        stoneB += rgb[2];
                        stoneN++;
                    }
                }
            }
            out.push(stoneN > 0 ? toHex(stoneR / stoneN, stoneG / stoneN, stoneB / stoneN) : '#FFFFFF');
        }
    }

    return {
        hexString: out.join(','),
        cols: outCols,
        rows: outRows,
        dimensions: `${outCols}x${outRows}`,
    };
}

async function loadImageElement(src: string, crossOrigin?: 'anonymous'): Promise<HTMLImageElement | null> {
    if (typeof Image === 'undefined') return null;
    return await new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        if (crossOrigin) img.crossOrigin = crossOrigin;
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

async function fetchBlobImage(fetchUrl: string): Promise<HTMLImageElement | null> {
    try {
        const resp = await fetch(fetchUrl, { mode: 'cors' });
        if (!resp.ok) return null;
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        try {
            return await loadImageElement(objUrl);
        } finally {
            URL.revokeObjectURL(objUrl);
        }
    } catch {
        return null;
    }
}

async function fetchLosslessHexPngElement(url: string): Promise<HTMLImageElement | null> {
    const fileId = extractFileId(url);
    // 1. Try Google CDN lossless original (=s0) first: fast, works both anonymous (public QR pages) & signed in.
    if (fileId) {
        const cdnImg = await fetchBlobImage(`https://lh3.googleusercontent.com/d/${fileId}=s0`);
        if (cdnImg) return cdnImg;

        try {
            const res = await fetchImageBatch(fileId);
            if (res?.base64) {
                const img = await loadImageElement(`data:${res.mimeType || 'image/png'};base64,${res.base64}`);
                if (img) return img;
            }
        } catch { /* fallback below */ }
    }

    const directImg = await fetchBlobImage(url);
    if (directImg) return directImg;

    return await loadImageElement(url, 'anonymous');
}

/** Decode a 1:1 hex-map PNG from Google Drive (cached in memory per file ID / URL). */
export function decodeHexPngFromUrl(url: string): Promise<DecodedHexGrid | null> {
    const key = extractFileId(url) || url.trim();
    if (!key || typeof document === 'undefined') return Promise.resolve(null);

    const syncHit = peekDecodedHexPng(url);
    if (syncHit) return Promise.resolve(syncHit);

    const cached = decodeCache.get(key);
    if (cached) return cached;

    const job = (async (): Promise<DecodedHexGrid | null> => {
        const img = await fetchLosslessHexPngElement(url);
        if (!img || !img.naturalWidth || !img.naturalHeight) return null;

        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const out: string[] = new Array(w * h);
        for (let i = 0; i < w * h; i++) {
            const off = i * 4;
            out[i] = data[off + 3] < 128 ? '#FFFFFF' : toHex(data[off], data[off + 1], data[off + 2]);
        }
        const grid: DecodedHexGrid = {
            hexString: out.join(','),
            cols: w,
            rows: h,
            dimensions: `${w}x${h}`,
        };
        setDecodedHexPng(url, grid);
        return grid;
    })();

    if (decodeCache.size >= DEFAULT_CACHE_MAX) {
        const firstKey = decodeCache.keys().next().value;
        if (firstKey) decodeCache.delete(firstKey);
    }
    decodeCache.set(key, job);
    return job.catch(() => {
        decodeCache.delete(key);
        return null;
    });
}

/** Preload Google Drive hex PNGs for a list of items/artifacts into the sync memory cache. */
export async function preloadItemsHexMaps(items: readonly any[], concurrency = 6): Promise<void> {
    if (!items?.length || typeof document === 'undefined') return;
    const urls: string[] = [];
    const seen = new Set<string>();
    for (const item of items) {
        const url = extractItemHexPngUrl(item) || extractItemHexPngUrl(item?.data);
        if (!url) continue;
        const key = extractFileId(url) || url;
        if (seen.has(key) || peekDecodedHexPng(url)) continue;
        seen.add(key);
        urls.push(url);
    }
    if (!urls.length) return;

    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, urls.length) }, async () => {
        while (cursor < urls.length) {
            const u = urls[cursor++];
            try { await decodeHexPngFromUrl(u); } catch { /* keep going */ }
        }
    });
    await Promise.all(workers);
}

/** Resolve full-resolution hex map (Drive PNG when stored, else inline DB string). */
export async function resolveItemFullHexMap(item: any): Promise<string | undefined> {
    const pngUrl = extractItemHexPngUrl(item);
    if (pngUrl) {
        const decoded = await decodeHexPngFromUrl(pngUrl);
        if (decoded?.hexString) return `${decoded.dimensions}:${decoded.hexString}`;
    }
    return extractItemHexMapString(item) || extractItemHexString(item);
}
