import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { drawAxoContain, drawContain, drawStoneBand, getAdvancedAxoDataUrl, getHairlineIconDataUrl, loadCutout, loadLogoData, yieldToUi } from './pdfExport';
import { preloadItemsHexMaps } from './hexMapStorage';
import { cmToImperial, getCleanImageUrl, normalizeBrandTerms, normalizeInventoryData } from './utils';
import { resolveItemTag } from '../components/ui/ItemTag';
import { LIVE_APP_URL, buildCleanBarcodeDataUrl, buildFullTagLine } from './crateCatalogPdf';
import { PDF_QR_BLOCK } from '../features/print/design/pdfDesignSystem';
import { buildInvoiceTitle826 } from './taxonomy/onyx826';
import { trackDocumentJob } from '../features/print/jobTracking';

/**
 * Box Set Labels Catalog (Ramses, 2026-12-10; A4 since 2026-12-11): one full-page A4 label per box of a
 * pendant set. A set is ONE inventory row: quantity = pieces in the set, spatial_masks.angle_k
 * = the PNG cutout of box k (one photo per box). 12 cm cylinders ship 9 per custom box; other
 * sets get an even split. The per-box counts are confirmed (and editable) in the export wizard.
 */

export interface BoxSetLabelsOptions {
    title?: string;
    /** One line per set, "EM82672LO: 9,9,9,9,9,9,9". Sets not listed use defaultBoxCounts. */
    boxCounts?: string;
    mode?: 'blob' | 'download';
    /** full: one A4 landscape label per box. half: Cylinder Labels Small, two half-page labels per A4 portrait page. */
    layout?: 'full' | 'half';
    onProgress?: (pct: number, status?: string) => void;
}

export interface BoxSetLabelsResult {
    blob: Blob;
    blobUrl: string;
    filename: string;
    setCount: number;
    boxCount: number;
    totalUnits: number;
}

const CYLINDER_PER_BOX = 9;

/** Box k's PNG cutout from spatial_masks.angle_k (stored as JSON text or object; entry or [entry]). */
export function boxCutoutUrls(raw: any): string[] {
    let masks = normalizeInventoryData(raw).spatialMasks;
    if (typeof masks === 'string') {
        try { masks = JSON.parse(masks); } catch { masks = null; }
    }
    if (!masks || typeof masks !== 'object') return [];
    // A photo whose cutout failed leaves a gap (angle_0, angle_2): keep box positions, blank the gap.
    const last = Math.max(-1, ...Object.keys(masks).map(key => /^angle_(\d+)$/.exec(key)).filter(Boolean).map(m => Number(m![1])));
    const out: string[] = [];
    for (let k = 0; k <= last; k++) {
        let e = (masks as any)[`angle_${k}`];
        if (Array.isArray(e)) e = e[0];
        const url = typeof e === 'string' ? e : e?.mask || e?.cutoutUrl || e?.pngUrl;
        out.push(url ? getCleanImageUrl(url) || '' : '');
    }
    return out;
}

/** Default split: 12 cm cylinders 9 per box (last box the rest); anything else spread evenly over its box photos. */
export function defaultBoxCounts(qty: number, boxes: number, isCylinder12: boolean): number[] {
    if (qty <= 0) return [];
    if (isCylinder12) {
        const n = Math.ceil(qty / CYLINDER_PER_BOX);
        return Array.from({ length: n }, (_, i) => Math.min(CYLINDER_PER_BOX, qty - CYLINDER_PER_BOX * i));
    }
    const n = Math.max(1, Math.min(boxes || 1, qty));
    return Array.from({ length: n }, (_, i) => Math.floor(qty / n) + (i < qty % n ? 1 : 0));
}
console.assert(
    defaultBoxCounts(25, 3, true).join() === '9,9,7' &&
    defaultBoxCounts(63, 7, true).join() === '9,9,9,9,9,9,9' &&
    defaultBoxCounts(27, 5, false).join() === '6,6,5,5,5',
    'defaultBoxCounts'
);

/** Parses "TAG: 9,9,7" lines into a map. */
export function parseBoxCounts(text: string | undefined): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    for (const line of String(text || '').split(/\r?\n/)) {
        const m = /^\s*([A-Za-z0-9-]+)\s*[:=]\s*(.+)$/.exec(line);
        if (!m) continue;
        out[m[1].toUpperCase()] = m[2].split(/[,\s+]+/).filter(Boolean).map(Number);
    }
    return out;
}
console.assert(parseBoxCounts('EM82670LO: 9, 9, 7\nx').EM82670LO?.join() === '9,9,7', 'parseBoxCounts');

interface PreparedSet {
    raw: any;
    norm: any;
    tag: string;
    /** Full printed tag, TAGID-retailAcq. */
    fullTag: string;
    qty: number;
    counts: number[];
    cutouts: string[];
    /** Deterministic title from the record: colour, material, shape, type, size. */
    mainTitle: string;
    /** Stored invoice title, printed as given. */
    shopifyTitle: string;
    tagCodes: { bookBarcodeDisplay: string; bookRetail: string; bookAqCode: string };
    shape: string;
    color: string;
    material: string;
    dims: { w: number; l: number; h: number };
    typeLabel: string;
}

function prepareSet(item: any): PreparedSet {
    const raw = item?.data || item;
    const n = normalizeInventoryData(raw);
    const wb = String(n.workbook || '').replace(/^v/i, '');
    const tag = resolveItemTag(raw, { workbook: wb }).barcode || String(raw.book_barcode || raw.item_id || '');
    const qty = Math.max(0, Math.round(Number(n.quantity ?? raw.quantity) || 0));
    const cutouts = boxCutoutUrls(raw);
    const shape = String(n.shape || raw.shape || '').trim();
    const w = Number(n.widthCm ?? raw.width_cm) || 0;
    const isCylinder12 = /cylind|cilindro/i.test(shape) && Math.round(w) === 12;
    const typeLabel = String(raw.canonical_type || n.shortDescription || 'Pendant').replace(/^./, c => c.toUpperCase());
    let mainTitle = '';
    try { mainTitle = buildInvoiceTitle826(raw); } catch { /* fall back below */ }
    const { fullTagLine, acqCode } = buildFullTagLine(raw, wb);
    const dash = fullTagLine.indexOf('-');
    const priceSuffix = dash >= 0 ? fullTagLine.slice(dash + 1) : '';
    return {
        raw,
        norm: n,
        tag: tag.toUpperCase(),
        fullTag: fullTagLine,
        // Split back into the parts drawFormattedTagCode styles (retail already rounded by buildFullTagLine)
        tagCodes: {
            bookBarcodeDisplay: dash >= 0 ? fullTagLine.slice(0, dash) : fullTagLine,
            bookRetail: acqCode && priceSuffix.endsWith(acqCode) ? priceSuffix.slice(0, -acqCode.length) : priceSuffix,
            bookAqCode: acqCode
        },
        qty,
        counts: defaultBoxCounts(qty, cutouts.length, isCylinder12),
        cutouts,
        mainTitle: mainTitle || [n.color, n.material, shape, typeLabel].filter(Boolean).join(' '),
        shopifyTitle: normalizeBrandTerms(String(raw.shopify_title || raw.invoice_title || '')).replace(/\s+/g, ' ').trim(),
        shape,
        color: String(n.color || raw.color || ''),
        material: String(n.material || raw.material || ''),
        dims: { w, l: Number(n.lengthCm ?? raw.length_cm) || 0, h: Number(n.heightCm ?? raw.height_cm) || 0 },
        typeLabel
    };
}

/** The editable wizard default: one "TAG: counts" line per selected set. */
export function boxCountsTemplate(items: any[]): string {
    return items.map(prepareSet).filter(s => s.qty > 0).map(s => `${s.tag}: ${s.counts.join(',')}`).join('\n');
}

/**
 * Styled QR: round dot modules and rounded finder eyes, slate on white. Level H so the dots still scan
 * (the dots cover less area than squares); 4-module quiet zone as on every other label.
 */
function styledQrDataUrl(data: string): string | null {
    try {
        const qr = QRCode.create(data, { errorCorrectionLevel: 'H' });
        const n = qr.modules.size;
        const q = PDF_QR_BLOCK.quietZone;
        const px = 16;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = (n + q * 2) * px;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#0f172a';
        const eye = (r: number, c: number) => r < 7 && c < 7 ? [0, 0] : r < 7 && c >= n - 7 ? [0, n - 7] : r >= n - 7 && c < 7 ? [n - 7, 0] : null;
        const rr = (x: number, y: number, w: number, rad: number) => {
            ctx.beginPath();
            ctx.roundRect(x, y, w, w, rad);
            ctx.fill();
        };
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                if (!qr.modules.get(r, c) || eye(r, c)) continue;
                ctx.beginPath();
                ctx.arc((c + q + 0.5) * px, (r + q + 0.5) * px, px * 0.46, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        for (const [er, ec] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
            const x = (ec + q) * px;
            const y = (er + q) * px;
            rr(x, y, 7 * px, 2.2 * px);
            ctx.fillStyle = '#ffffff';
            rr(x + px, y + px, 5 * px, 1.6 * px);
            ctx.fillStyle = '#0f172a';
            rr(x + 2 * px, y + 2 * px, 3 * px, 1 * px);
        }
        return canvas.toDataURL('image/png');
    } catch {
        return null;
    }
}

const INK: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [100, 116, 139];
const RULE: [number, number, number] = [226, 232, 240];
// Three sizes only (owner, 2026-12-10: few sizes, larger text, smaller counts); the half label scales them down.
type Sizes = { s: number; m: number; l: number };
const FS: Sizes = { s: 9, m: 13, l: 24 };
const FS_HALF: Sizes = { s: 7.5, m: 10.5, l: 18 };
// Exact A4 (owner, 2026-12-11); 10 mm all round clears every laser / inkjet unprintable border (about 6.4 mm).
const MARGIN = 10;

/**
 * Deterministic title split for display, order kept: "Orange Zebra Onyx Cylinder Pendant, 12 x 35 cm" ->
 * words + sizes line. Shape and type words are bold, the rest regular (catalog title rule, 2026-12-11).
 */
export function splitTitle(title: string, boldWords: string[]): { words: Array<{ t: string; bold: boolean }>; sizes: string } {
    const m = title.match(/^(.*?),\s*(\d[\d.,]*(?:\s*x\s*\d[\d.,]*)*\s*(?:cm|in)\b.*)$/i);
    const head = (m ? m[1] : title).trim();
    const bold = new Set(boldWords.flatMap(w => w.toLowerCase().split(/\s+/)).filter(Boolean));
    return { words: head.split(/\s+/).filter(Boolean).map(t => ({ t, bold: bold.has(t.toLowerCase().replace(/[,.]$/, '')) })), sizes: m ? m[2].trim() : '' };
}
{
    const t = splitTitle('Orange Zebra Onyx Cylinder Pendant, 12 x 35 cm', ['Cylinder', 'Pendant']);
    console.assert(t.sizes === '12 x 35 cm' && t.words.length === 5 && t.words[3].bold && !t.words[0].bold, 'splitTitle');
}

const dimsCm = (d: PreparedSet['dims']) => {
    const cm = [d.w, d.l, d.h].filter(v => v > 0);
    return cm.length ? `${cm.join(' x ')} cm` : '';
};
const dimsIn = (d: PreparedSet['dims']) => [d.w, d.l, d.h].filter(v => v > 0).map(v => cmToImperial(v)).filter(Boolean).join(' x ');

export async function generateBoxSetLabelsPdf(items: any[], options: BoxSetLabelsOptions = {}): Promise<BoxSetLabelsResult> {
    const sets = items.map(prepareSet).filter(s => s.qty > 0);
    if (!sets.length) throw new Error('No sets with a quantity selected.');

    // Owner-entered counts override the defaults; they must add up to the set quantity.
    const entered = parseBoxCounts(options.boxCounts);
    const problems: string[] = [];
    for (const s of sets) {
        const c = entered[s.tag];
        if (c) s.counts = c;
        const sum = s.counts.reduce((a, b) => a + b, 0);
        if (s.counts.some(v => !Number.isInteger(v) || v <= 0)) problems.push(`${s.tag}: counts must be whole numbers above 0`);
        else if (sum !== s.qty) problems.push(`${s.tag}: boxes add up to ${sum}, the set has ${s.qty}`);
    }
    if (problems.length) throw new Error(problems.join('; '));

    const boxCount = sets.reduce((a, s) => a + s.counts.length, 0);
    const totalUnits = sets.reduce((a, s) => a + s.qty, 0);
    const report = (pct: number, status?: string) => options.onProgress?.(Math.round(Math.min(100, Math.max(0, pct))), status);

    const half = options.layout === 'half';
    const kindName = half ? 'Cylinder Labels Small' : 'Box Set Labels';

    const runExport = async (): Promise<BoxSetLabelsResult> => {
        report(3, `Preparing ${kindName.toLowerCase()}...`);
        await yieldToUi(true);
        await preloadItemsHexMaps(items);

        // full: A4 landscape, one label a page. half: A4 portrait cut in two, one label a half.
        const doc = new jsPDF({ orientation: half ? 'portrait' : 'landscape', unit: 'mm', format: 'a4', compress: true });
        const PW = half ? 210 : 297;
        const PH = half ? 297 : 210;
        const fs = half ? FS_HALF : FS;
        const sc = half ? 0.75 : 1; // spacing scale for the half label
        const x0 = MARGIN;
        const xr = PW - MARGIN;

        const base = (import.meta as any).env?.BASE_URL || '/';
        const [regLogo, aodLogo] = await Promise.all([
            loadLogoData(`${base}REG_Logo.png`).catch(() => null),
            loadLogoData(`${base}ArtOfDecorLogo.png`).catch(() => null)
        ]);
        const printed = new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD, file name only
        doc.setProperties({ title: options.title?.trim() || `${kindName} Catalog` });

        // One font family (Helvetica = Arial metrics) for the whole document.
        const text = (t: string | string[], x: number, y: number, o: { size?: number; bold?: boolean; muted?: boolean; align?: 'right' | 'center' } = {}) => {
            doc.setFont('helvetica', o.bold ? 'bold' : 'normal').setFontSize(o.size ?? fs.m).setTextColor(...(o.muted ? MUTED : INK));
            doc.text(t, x, y, o.align ? { align: o.align } : undefined);
        };
        const hline = (xa: number, xb: number, y: number) => {
            doc.setDrawColor(...RULE).setLineWidth(0.25);
            doc.line(xa, y, xb, y);
        };
        const LH = (size: number) => size * 0.42; // mm per line
        /** Tag id with no spaces or dashes (owner, 2026-12-11): EM82672LO bold, then retail + acq code regular (741HH). */
        const tagLine = (s: PreparedSet, x: number, y: number, size: number) => {
            text(s.tag, x, y, { size, bold: true });
            doc.setFont('helvetica', 'bold').setFontSize(size);
            const w = doc.getTextWidth(s.tag);
            text(`${s.tagCodes.bookRetail}${s.tagCodes.bookAqCode}`, x + w, y, { size });
        };
        /** Word-wrapped mixed bold / regular run; returns the baseline of its last line. */
        const rich = (words: Array<{ t: string; bold: boolean }>, x: number, y: number, w: number, size: number, maxLines: number) => {
            let cx = x, cy = y, line = 1;
            for (const wd of words) {
                doc.setFont('helvetica', wd.bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...INK);
                const ww = doc.getTextWidth(wd.t);
                if (cx > x && cx + ww > x + w) {
                    if (line === maxLines) break;
                    cx = x; cy += LH(size); line++;
                }
                doc.text(wd.t, cx, cy);
                cx += ww + doc.getTextWidth(' ');
            }
            return cy;
        };
        /** Rare Earth Gallery (larger) then Art of Decor, from x on the baseline y. */
        const logoH = 14 * sc;
        const drawLogos = (x: number, yBottom: number) => {
            for (const logo of [regLogo, aodLogo]) {
                if (!logo?.dataUrl) continue;
                const h = logo === aodLogo ? logoH * 0.42 : logoH;
                const w = h * logo.aspectRatio;
                doc.addImage(logo.dataUrl, logo.dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG', x, yBottom - h - (logoH - h) / 2, w, h, undefined, 'FAST');
                x += w + 6 * sc;
            }
        };

        // No summary page and no print date on the labels (owner, 2026-12-11).
        const footerPages: number[] = [];

        // ── Labels: full = one a page; half = two a portrait page with a dashed cut line between ──
        const frames = half
            ? [{ x: x0, y: MARGIN, w: xr - x0, h: PH / 2 - 2 * MARGIN }, { x: x0, y: PH / 2 + MARGIN, w: xr - x0, h: PH / 2 - 2 * MARGIN }]
            : [{ x: x0, y: MARGIN, w: xr - x0, h: PH - 2 * MARGIN }];
        let slot = frames.length; // forces a new page for the first label
        let done = 0;
        for (const s of sets) {
            const qr = styledQrDataUrl(`${LIVE_APP_URL}?tagid=${encodeURIComponent(s.tag)}`);
            const bar = buildCleanBarcodeDataUrl(s.tag);
            // Axo of one item with its dimensions, as on the crate catalog; hairline type icon when it fails.
            const axo = await getAdvancedAxoDataUrl(s.norm, s.raw, {
                showBoundingBox: true,
                showDimensionLabels: true,
                showMeasurementTicks: true,
                hairlineColor: '#334155',
                unit: 'cm',
                noSaturationBoost: true
            }).catch(() => null);
            const axoIcon = axo || getHairlineIconDataUrl(s.typeLabel.toLowerCase(), s.shape, '#334155', 'transparent');
            const title = splitTitle(s.mainTitle, [s.shape, s.typeLabel]);
            const N = s.counts.length;
            const full = Math.max(...s.counts);
            for (let k = 0; k < N; k++) {
                const inBox = s.counts[k];
                if (slot === frames.length) {
                    if (doc.getNumberOfPages() > 1 || footerPages.length) doc.addPage('a4', half ? 'portrait' : 'landscape');
                    footerPages.push(doc.getNumberOfPages());
                    slot = 0;
                    if (half) {
                        doc.setDrawColor(203, 213, 225).setLineWidth(0.2);
                        doc.setLineDashPattern([2, 2], 0);
                        doc.line(0, PH / 2, PW, PH / 2);
                        doc.setLineDashPattern([], 0);
                    }
                }
                const F = frames[slot++];
                const yEnd = F.y + F.h;

                // Left column: stone colour bar on top, cutout, logos on the bottom line
                const lw = F.w * 0.44;
                drawStoneBand(doc, s.norm, s.raw, F.x, F.y, lw, 3 * sc, 'horizontal');
                const iy = F.y + 3 * sc + 4 * sc;
                const ih = yEnd - logoH - 6 * sc - iy;
                const url = s.cutouts[k] || '';
                const img = url ? await loadCutout(s.raw, url, half ? 700 : 1000).catch(() => null) : null;
                if (img) {
                    const ir = img.w / img.h;
                    const dh = Math.min(ih - 4, lw / ir);
                    doc.setFillColor(241, 245, 249);
                    doc.ellipse(F.x + lw / 2, iy + (ih - 4 + dh) / 2 + 2, Math.min(lw, dh * ir) * 0.34, 1.8 * sc, 'F');
                    drawContain(doc, img, F.x, iy, lw, ih - 4);
                } else {
                    doc.setDrawColor(...RULE).setLineWidth(0.3);
                    doc.setLineDashPattern([1.5, 1.5], 0);
                    doc.roundedRect(F.x + lw * 0.2, iy + 6, lw * 0.6, ih - 16, 3, 3, 'S');
                    doc.setLineDashPattern([], 0);
                    text(url ? 'Cutout did not load' : `No cutout for box ${k + 1}`, F.x + lw / 2, iy + ih / 2, { size: fs.s, muted: true, align: 'center' });
                }
                drawLogos(F.x, yEnd);

                // Right panel
                const rx = F.x + lw + 10 * sc;
                const rw = F.x + F.w - rx;
                const xR = F.x + F.w;

                // Scan block, top right: Code128 with the house tag line under it, styled QR at the corner
                const qrS = 26 * sc;
                if (qr) doc.addImage(qr, 'PNG', xR - qrS, F.y, qrS, qrS, undefined, 'FAST');
                // Barcode kept near the house 40 mm width so its bars stay scannable but not stretched
                const bw = Math.min(rw - qrS - 6 * sc, 52 * sc);
                const bh = 15 * sc;
                if (bar) doc.addImage(bar, 'PNG', rx, F.y + 1, bw, bh, undefined, 'FAST');
                tagLine(s, rx, F.y + 1 + bh + 6 * sc, fs.m);
                hline(rx, xR, F.y + qrS + 4 * sc);

                // Counts: box n/N, pieces in this box, pieces in the set
                const hy = F.y + qrS + 11 * sc;
                const col = rw / 3;
                ['BOX', 'IN BOX', 'IN SET'].forEach((c, i) => text(c, rx + i * col, hy, { size: fs.s, bold: true, muted: true }));
                const ny = hy + fs.l * 0.4;
                text(`${k + 1}`, rx - 0.3, ny, { size: fs.l, bold: true });
                doc.setFont('helvetica', 'bold').setFontSize(fs.l);
                const nW = doc.getTextWidth(`${k + 1}`);
                text(`/${N}`, rx + nW + 0.8, ny, { size: fs.m, muted: true });
                text(String(inBox), rx + col - 0.3, ny, { size: fs.l, bold: true });
                text(String(s.qty), rx + 2 * col - 0.3, ny, { size: fs.l, bold: true, muted: true });
                if (inBox < full) text(`Partial, ${inBox} of ${full}`, rx + col, ny + 4.5 * sc, { size: fs.s, muted: true });
                hline(rx, xR, ny + 8.5 * sc);

                // Title: shape and type bold, the rest regular; sizes, Shopify title, inches
                let ty = ny + 8.5 * sc + 7 * sc;
                ty = rich(title.words, rx, ty, rw, fs.m, 3);
                const extra = [
                    title.sizes,
                    s.shopifyTitle && s.shopifyTitle.toLowerCase() !== s.mainTitle.toLowerCase() ? s.shopifyTitle : '',
                    dimsIn(s.dims) ? `${dimsIn(s.dims)} in` : ''
                ].filter(Boolean);
                for (const [i, t] of extra.entries()) {
                    doc.setFont('helvetica', 'normal').setFontSize(fs.m);
                    const l = doc.splitTextToSize(t, rw).slice(0, 2);
                    ty += LH(fs.m) + (i === 0 ? 0 : 1);
                    text(l, rx, ty, { muted: i > 0 });
                    ty += (l.length - 1) * LH(fs.m);
                }

                // Box strip above the footer: soft tiles, no frames; this box a shade darker
                const gap = 1.4 * sc;
                const bs = Math.min(11 * sc, (rw - gap * (N - 1)) / N);
                const by = yEnd - 6 * sc - bs;
                text('BOXES IN THIS SET', rx, by - 2.5 * sc, { size: fs.s, bold: true, muted: true });
                s.counts.forEach((c, j) => {
                    const bx = rx + j * (bs + gap);
                    const here = j === k;
                    doc.setFillColor(...(here ? RULE : [248, 250, 252] as [number, number, number]));
                    doc.roundedRect(bx, by, bs, bs, 1.4, 1.4, 'F');
                    text(String(c), bx + bs / 2, by + bs / 2 + fs.m * 0.13, { size: fs.m, bold: here, muted: !here, align: 'center' });
                });

                // Axo icon in the free space between the text and the box strip
                const axoTop = ty + 4 * sc;
                const axoS = Math.min(56 * sc, by - 8 * sc - axoTop);
                if (axoIcon && axoS > 14) drawAxoContain(doc, axoIcon, rx, axoTop, axoS, axoS, axo ? 1 : 0.8);

                done++;
                report(8 + (done / boxCount) * 88, `Label ${done} of ${boxCount} (${s.tag} box ${k + 1})`);
                await yieldToUi();
            }
        }

        // Footer, bottom right of each page: page n / total
        const total = doc.getNumberOfPages();
        for (const p of footerPages) {
            doc.setPage(p);
            text(`${p} / ${total}`, xr, PH - MARGIN - 0.5, { size: fs.s, muted: true, align: 'right' });
        }

        report(98, 'Finalizing PDF...');
        const blob = doc.output('blob') as Blob;
        const blobUrl = URL.createObjectURL(blob);
        const slug = sets.length === 1 ? sets[0].tag : `${sets.length}_sets`;
        const filename = `${half ? 'Cylinder_Labels_Small' : 'Box_Set_Labels'}_${slug}_${printed}.pdf`;
        if (options.mode === 'download') doc.save(filename);
        report(100, `${kindName} ready`);
        return { blob, blobUrl, filename, setCount: sets.length, boxCount, totalUnits };
    };

    return await trackDocumentJob(
        {
            templateId: half ? 'pdf-cylinder-labels-small' : 'pdf-box-set-labels',
            kind: 'pdf',
            season: sets.some(s => /826/.test(s.tag)) ? '826' : 'legacy',
            itemCount: totalUnits,
            params: { setCount: sets.length, boxCount, layout: half ? 'half' : 'full' }
        },
        runExport
    );
}
