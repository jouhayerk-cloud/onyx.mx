/**
 * Item Gallery frames (plan: docs/plans/item-gallery-drive-local-2026-12-20.md, Phase 0).
 *
 * One clean room image + the item's data panel, drawn straight onto a canvas at the exact export size:
 *   portrait  2160x2700 (phones)      -> <tagid>_<NN>_portrait.jpg
 *   landscape 3840x2160 (TV/desktop)  -> <tagid>_<NN>_landscape.jpg
 * Canvas, not html2canvas: pixel-exact at 4K and no CSS colour-function or backdrop-filter quirks.
 * Look: the public tag page's dark stone theme (themes.css #tagview[data-theme="dark"]); the stone colour band
 * is the one signature element. Vendor appears as its code only, never its name.
 */
import { processedImages } from '../../../supabase/functions/artifact/shape.ts';
import { getAdvancedAxoDataUrl, getItemBandShades, getItemExtractedColors, loadImgData, tagQrDataUrl } from '../../lib/pdfExport';
import { normalizeInventoryData } from '../../lib/utils';
import { vendors } from '../../lib/consts';

export type GalleryLayout = 'portrait' | 'landscape';
export const GALLERY_SIZES: Record<GalleryLayout, { w: number; h: number }> = {
    portrait: { w: 2160, h: 2700 },
    landscape: { w: 3840, h: 2160 },
};

const C = { bg: '#0d0b0a', ink: '#f5f5f0', body: '#cfcfc6', dim: '#8a8e85', accent: '#8da388', chip: '#1c1917', rim: '#2a2623' };
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "DM Sans", "Segoe UI", system-ui, sans-serif';

/** Everything a frame shows, taken from one inventory row (local synced columns are enough). */
export interface GalleryItem {
    tagid: string;
    vendorCode: string;
    vendorColor: string;
    title: string;          // shopify_title, else the deterministic invoice_title
    subtitle: string;       // the deterministic invoice_title when the title is the Shopify one
    body: string;
    character: string;
    chips: string[];        // canonical Type + Shopify type
    colors: { name: string; rgb: [number, number, number] }[];
    band: string[];
    images: string[];       // clean room (processed) images only, never raw uploads
    axoUrl: string | null;
    publicUrl: string;
    type: string;           // Drive folder levels
    shape: string;
}

export interface GalleryReadiness { ready: boolean; missing: string[] }

const clean = (v: unknown) => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Flattens an InventoryItem (raw columns on the item, normalized projection in .data) into one row. */
export function galleryRow(item: any): Record<string, any> {
    const { data, ...raw } = item || {};
    return { ...(data || {}), ...raw };
}

export function toGalleryItem(row: Record<string, any>): GalleryItem {
    const tagid = clean(row.book_barcode).toUpperCase();
    const vendorCode = (clean(row.vendor_id) || tagid.slice(0, 2)).toUpperCase();
    const vendorColor = (vendors as any)[vendorCode]?.color || '#9CA3AF';
    const invoiceTitle = clean(row.invoice_title);
    const shopifyTitle = clean(row.shopify_title);
    const norm = normalizeInventoryData(row);
    let colors: GalleryItem['colors'] = [];
    let band: string[] = [];
    try { colors = getItemExtractedColors(norm, row).slice(0, 5); } catch { /* no colour data */ }
    try { band = getItemBandShades(norm, row); } catch { /* no hex map */ }
    const chips = Array.from(new Map(
        [clean(row.canonical_type), clean(row.generated_type)].filter(Boolean).map(c => [c.toLowerCase(), c]),
    ).values());
    return {
        tagid,
        vendorCode,
        vendorColor,
        title: shopifyTitle || invoiceTitle,
        subtitle: shopifyTitle && invoiceTitle && invoiceTitle !== shopifyTitle ? invoiceTitle : '',
        body: clean(row.detailed_description),
        character: clean(row.character_ai),
        chips,
        colors,
        band,
        images: processedImages(row),
        axoUrl: clean(row.axo_icon_url) || null,
        publicUrl: `https://jouhayerk-cloud.github.io/onyx.mx/?tagid=${encodeURIComponent(tagid)}`,
        type: clean(row.canonical_type) || clean(row.short_description) || 'Unclassified',
        shape: clean(row.shape) || 'Unclassified',
    };
}

/** Publish needs at least one clean room image (Ramses: skip and flag); the rest is reported, not blocking. */
export function galleryReadiness(g: GalleryItem): GalleryReadiness {
    const missing: string[] = [];
    if (!g.tagid) missing.push('tagid');
    if (!g.images.length) missing.push('clean room images');
    if (!g.title) missing.push('title');
    if (!g.body) missing.push('description');
    if (!g.colors.length) missing.push('colours');
    if (!g.band.length) missing.push('colour band');
    return { ready: !!g.tagid && g.images.length > 0, missing };
}

export const galleryFileName = (g: GalleryItem, index: number, layout: GalleryLayout) =>
    `${g.tagid}_${String(index + 1).padStart(2, '0')}_${layout}.jpg`;

// ── Image loading ──────────────────────────────────────────────────────────

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`image failed: ${src.slice(0, 80)}`));
        el.src = src;
    });
}

/** Direct CORS load (lh3 answers with CORS headers); the PDF loader's Drive fallbacks when that fails. */
async function loadAny(src: string, maxSize: number): Promise<HTMLImageElement | null> {
    if (!src) return null;
    try { return await loadImage(src); } catch { /* fall through */ }
    const d = await loadImgData(src, maxSize, true, C.bg, 0).catch(() => null);
    return d?.dataUrl ? loadImage(d.dataUrl).catch(() => null) : null;
}

const axoCache = new Map<string, Promise<HTMLImageElement | null>>();
function loadAxo(g: GalleryItem, row: Record<string, any>): Promise<HTMLImageElement | null> {
    const hit = axoCache.get(g.tagid);
    if (hit) return hit;
    const p = (async () => {
        if (g.axoUrl) {
            const img = await loadAny(g.axoUrl, 800);
            if (img) return img;
        }
        const norm = normalizeInventoryData(row);
        const n = { ...norm, widthCm: norm.widthCm || 20, heightCm: norm.heightCm || 20, lengthCm: norm.lengthCm || 20 };
        const url = await getAdvancedAxoDataUrl(n, row, { hairlineColor: '#a3a3a3' }).catch(() => null);
        return url ? loadImage(url).catch(() => null) : null;
    })();
    axoCache.set(g.tagid, p);
    return p;
}

// ── Drawing helpers ────────────────────────────────────────────────────────

function font(px: number, weight = 400, italic = false) {
    return `${italic ? 'italic ' : ''}${weight} ${px}px ${FONT}`;
}

/** Word-wrapped text, at most maxLines; the last kept line ends in an ellipsis when text was cut. Returns the y after it. */
function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lineH: number, maxLines: number): number {
    if (!text || maxLines <= 0) return y;
    const words = text.split(' ');
    const lines: string[] = [];
    let line = '';
    let i = 0;
    for (; i < words.length; i++) {
        const next = line ? `${line} ${words[i]}` : words[i];
        if (ctx.measureText(next).width <= maxW || !line) { line = next; continue; }
        lines.push(line);
        line = words[i];
        if (lines.length === maxLines) break;
    }
    if (lines.length < maxLines && line) { lines.push(line); line = ''; i = words.length; }
    if (i < words.length || line) {
        let last = lines[lines.length - 1];
        while (last && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
        lines[lines.length - 1] = `${last.trimEnd()}…`;
    }
    lines.forEach((l, n) => ctx.fillText(l, x, y + n * lineH));
    return y + lines.length * lineH;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
}

function drawContain(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
    const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

/** Vendor-coloured code half + the rest of the tag, like ItemTag. Returns its width. */
function drawTag(ctx: CanvasRenderingContext2D, g: GalleryItem, x: number, y: number, px: number): number {
    const padX = px * 0.45, h = px * 1.7;
    ctx.font = font(px, 700);
    const head = g.tagid.slice(0, 2), rest = g.tagid.slice(2);
    const hw = ctx.measureText(head).width + padX * 2;
    const rw = ctx.measureText(rest).width + padX * 2;
    roundRect(ctx, x, y, hw + rw, h, h * 0.22);
    ctx.fillStyle = C.chip; ctx.fill();
    roundRect(ctx, x, y, hw, h, h * 0.22);
    ctx.fillStyle = g.vendorColor; ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0b0b0b'; ctx.fillText(head, x + padX, y + h / 2);
    ctx.fillStyle = C.ink; ctx.fillText(rest, x + hw + padX, y + h / 2);
    ctx.textBaseline = 'alphabetic';
    return hw + rw;
}

/** Type chips then colour dots on one row; stops before overflowing maxW. */
function drawChipsAndColors(ctx: CanvasRenderingContext2D, g: GalleryItem, x: number, y: number, maxW: number, px: number) {
    const h = px * 1.9, gap = px * 0.6, padX = px * 0.8;
    let cx = x;
    ctx.font = font(px, 500);
    ctx.textBaseline = 'middle';
    for (const chip of g.chips) {
        const w = ctx.measureText(chip).width + padX * 2;
        if (cx + w > x + maxW) break;
        roundRect(ctx, cx, y, w, h, h / 2);
        ctx.fillStyle = C.chip; ctx.fill();
        ctx.strokeStyle = C.rim; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = C.ink; ctx.fillText(chip, cx + padX, y + h / 2);
        cx += w + gap;
    }
    if (g.chips.length && g.colors.length) cx += gap;
    const r = px * 0.55;
    ctx.font = font(px, 400);
    for (const col of g.colors) {
        const label = col.name;
        const w = r * 2 + px * 0.4 + ctx.measureText(label).width;
        if (cx + w > x + maxW) break;
        ctx.beginPath(); ctx.arc(cx + r, y + h / 2, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgb(${col.rgb.join(',')})`; ctx.fill();
        ctx.strokeStyle = 'rgba(245,245,240,0.35)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = C.dim; ctx.fillText(label, cx + r * 2 + px * 0.4, y + h / 2);
        cx += w + gap * 1.4;
    }
    ctx.textBaseline = 'alphabetic';
}

function drawBand(ctx: CanvasRenderingContext2D, shades: string[], x: number, y: number, w: number, h: number, vertical: boolean) {
    const list = shades.length ? shades : [C.rim];
    const n = list.length;
    list.forEach((hex, i) => {
        ctx.fillStyle = hex;
        if (vertical) ctx.fillRect(x, y + Math.floor((i * h) / n), w, Math.ceil(h / n) + 1);
        else ctx.fillRect(x + Math.floor((i * w) / n), y, Math.ceil(w / n) + 1, h);
    });
}

async function drawQr(ctx: CanvasRenderingContext2D, g: GalleryItem, x: number, y: number, size: number) {
    const url = await tagQrDataUrl(g.publicUrl).catch(() => null);
    const img = url ? await loadImage(url).catch(() => null) : null;
    if (!img) return;
    roundRect(ctx, x, y, size, size, size * 0.08);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.save();
    ctx.imageSmoothingEnabled = false; // keep QR modules sharp
    ctx.drawImage(img, x + size * 0.04, y + size * 0.04, size * 0.92, size * 0.92);
    ctx.restore();
}

// ── Frame ──────────────────────────────────────────────────────────────────

/** Draws one frame. `row` is the inventory row the GalleryItem came from (axo fallback needs it). */
export async function renderGalleryFrame(g: GalleryItem, row: Record<string, any>, index: number, layout: GalleryLayout): Promise<HTMLCanvasElement> {
    const { w: W, h: H } = GALLERY_SIZES[layout];
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

    const [photo, axo] = await Promise.all([loadAny(g.images[index] || '', 2400), loadAxo(g, row)]);
    const counter = g.images.length > 1 ? `${String(index + 1).padStart(2, '0')} / ${String(g.images.length).padStart(2, '0')}` : '';

    if (layout === 'portrait') {
        const imgH = 1900, band = 20, pad = 96, side = 300; // text budget: title 2 + subtitle 1 + body 2-3 + character 1 lines
        if (photo) drawContain(ctx, photo, 0, 0, W, imgH);
        drawBand(ctx, g.band, 0, imgH, W, band, false);
        const top = imgH + band + 64;
        const textW = W - pad * 2 - side - 64;
        drawTag(ctx, g, pad, top, 34);
        if (counter) { ctx.font = font(32, 500); ctx.fillStyle = C.dim; ctx.fillText(counter, pad + textW - ctx.measureText(counter).width, top + 42); }
        ctx.fillStyle = C.ink; ctx.font = font(70, 600);
        let y = wrap(ctx, g.title, pad, top + 58 + 96, textW, 82, 2);
        if (g.subtitle) { ctx.fillStyle = C.dim; ctx.font = font(32, 400); y = wrap(ctx, g.subtitle, pad, y + 6, textW, 42, 1); }
        ctx.fillStyle = C.body; ctx.font = font(32, 400);
        y = wrap(ctx, g.body, pad, y + 22, textW, 46, g.character ? 2 : 3);
        if (g.character) { ctx.fillStyle = C.accent; ctx.font = font(30, 400, true); wrap(ctx, g.character, pad, y + 10, textW, 42, 1); }
        drawChipsAndColors(ctx, g, pad, H - 64 - 56, textW, 30);
        const rx = W - pad - side;
        if (axo) drawContain(ctx, axo, rx, top - 8, side, 300);
        await drawQr(ctx, g, rx + (side - 236) / 2, H - 64 - 236, 236);
    } else {
        const imgW = 2160, band = 20, pad = 120;
        if (photo) drawContain(ctx, photo, 0, 0, imgW, H);
        drawBand(ctx, g.band, imgW, 0, band, H, true);
        const x = imgW + band + pad;
        const textW = W - x - pad;
        drawTag(ctx, g, x, pad, 44);
        if (counter) { ctx.font = font(40, 500); ctx.fillStyle = C.dim; ctx.fillText(counter, W - pad - ctx.measureText(counter).width, pad + 52); }
        ctx.fillStyle = C.ink; ctx.font = font(100, 600);
        let y = wrap(ctx, g.title, x, pad + 75 + 150, textW, 116, 3);
        if (g.subtitle) { ctx.fillStyle = C.dim; ctx.font = font(42, 400); y = wrap(ctx, g.subtitle, x, y + 10, textW, 56, 2); }
        ctx.fillStyle = C.body; ctx.font = font(44, 400);
        y = wrap(ctx, g.body, x, y + 48, textW, 66, 7); // 7 lines keeps clear of the chips row in the worst case
        if (g.character) { ctx.fillStyle = C.accent; ctx.font = font(40, 400, true); y = wrap(ctx, g.character, x, y + 24, textW, 56, 2); }
        const bottom = H - pad;
        const qr = 320, ax = 420;
        drawChipsAndColors(ctx, g, x, bottom - ax - 60 - 76, textW, 40);
        if (axo) drawContain(ctx, axo, x - 20, bottom - ax, ax, ax);
        await drawQr(ctx, g, W - pad - qr, bottom - qr, qr);
    }
    return canvas;
}

export function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('JPG encode failed (tainted canvas?)'))), 'image/jpeg', quality));
}
