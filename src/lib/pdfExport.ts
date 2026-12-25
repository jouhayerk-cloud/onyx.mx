import { jsPDF } from 'jspdf';
import { DEFAULT_EXCHANGE_RATE } from './consts';
import { calculateCodesAndPrices, toTitleCase, getCleanImageUrl, collectExportImages, collectAllImages, isGoogleHostedUrl, cmToImperial, formatWeightImperialOnly, normalizeInventoryData, extractFileId, fetchImageBatch, extractItemHexString, extractRawItemHexString, trimTransparentCanvas, getProductCategoryAndType, normalizeBrandTerms, isVideoFile, isVideoMime } from './utils';
import QRCode from 'qrcode';
import { getVendorColor } from './excelStyles';
import { unitPhotoIndex, photosPerUnit, unitPhotoGroups } from './unitPhoto';
import JsBarcode from 'jsbarcode';
import { generateAxonometricDataUrl, resolveItemColor, normalizeHexMapTexture, parseHexMapString, extractItemHexMapString } from './axonometric';
import { preloadItemsHexMaps, resolveItemFullHexMap } from './hexMapStorage';
import { itemBandShades, isCanoeItem } from './canonicalColors';
import { trackDocumentJob } from '../features/print/jobTracking';

// We accept a generalized artifact structure so different modules can use it
export interface CatalogArtifact {
    data: any;
    codes: {
        bookBarcode: string;
        bookBardcode?: string;
        bookAqCode?: string;
        bookLandCode?: string;
        bookRetail?: string;
        primaryPriceLabel?: string;
        primaryPriceValue?: string;
        [key: string]: any;
    };
    images: string[];
    /**
     * 'catalog-grid' is set by the batch wizard for a single item with several
     * images, and three places here branch on it. It was missing from this
     * union and assigned through an `as any` cast, so every one of those
     * comparisons type-checked as impossible while working fine at runtime.
     */
    exportType?: 'regular' | 'catalog' | 'catalog-grid';
    /** Payment status colour (inventory list indicator): Control PDF draws it as a rim band. */
    payColor?: string;
}

function formatQuantityText(qty: any): string {
    const n = parseInt(qty) || 1;
    const words: Record<number, string> = {
        1: 'ONE', 2: 'TWO', 3: 'THREE', 4: 'FOUR', 5: 'FIVE',
        6: 'SIX', 7: 'SEVEN', 8: 'EIGHT', 9: 'NINE', 10: 'TEN',
        11: 'ELEVEN', 12: 'TWELVE', 13: 'THIRTEEN', 14: 'FOURTEEN', 15: 'FIFTEEN',
        16: 'SIXTEEN', 17: 'SEVENTEEN', 18: 'EIGHTEEN', 19: 'NINETEEN', 20: 'TWENTY',
        24: 'TWENTY-FOUR', 25: 'TWENTY-FIVE', 30: 'THIRTY', 50: 'FIFTY', 100: 'ONE HUNDRED'
    };
    return words[n] || String(n);
}

/** Public tag page for a tag ID, the same URL the printed labels use. */
function tagPageUrl(tagId: string): string {
    return `https://jouhayerk-cloud.github.io/onyx.mx/?tagid=${encodeURIComponent(tagId.replace(/\s+/g, ''))}`;
}

/**
 * QR for PDF pages. Nothing is drawn over the code, so level M (~15% recovery) is
 * enough, and it keeps the grid small: a tag-page URL is 33x33 modules at M vs 41x41
 * at H, i.e. ~24% bigger modules at the same printed size, which is what fast and
 * small-size scans need. margin 4 is the quiet zone the QR spec asks for.
 *
 * Pure black on white for readability (vendor colour was removed, 2026-12-02).
 * Encodes `data` as given: labels and catalogs carry the bare tag id; only the Season Catalog
 * passes the public tag-page link (tagPageUrl), 2026-12-03.
 */
export async function tagQrDataUrl(data: string, _vendorArgb?: string): Promise<string> {
    const qr = QRCode.create(data, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const margin = 4;
    const px = 12; // pixels per module, keeps edges sharp in print
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = (n + margin * 2) * px;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            if (!qr.modules.get(r, c)) continue;
            ctx.fillStyle = '#000000';
            ctx.fillRect((c + margin) * px, (r + margin) * px, px, px);
        }
    }
    return canvas.toDataURL('image/png');
}

/** Vendor colour (ARGB "FFRRGGBB" or "#RRGGBB"), darkened until its contrast with white is >= 4.5:1. */
export function qrSafeColor(color: string): string {
    const hex = color.replace('#', '').slice(-6);
    let rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) || 0);
    const lum = (v: number[]) => {
        const [r, g, b] = v.map(x => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (let i = 0; i < 40 && 1.05 / (lum(rgb) + 0.05) < 4.5; i++) rgb = rgb.map(x => Math.round(x * 0.9));
    return '#' + rgb.map(x => x.toString(16).padStart(2, '0')).join('');
}

function drawFormattedTagCode(
    doc: jsPDF, 
    codes: any, 
    x: number, 
    y: number, 
    fontSize: number = 9, 
    hideRetail: boolean = false, 
    fallbackData?: any,
    targetWidth?: number,
    maxFontSize: number = 11.5,
    angle: 0 | 90 = 0
) {
    let barcode = (codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || fallbackData?.bookBarcode || '').trim();
    const acqCode = (codes.bookAqCode && codes.bookAqCode !== '-') ? codes.bookAqCode.trim() : (fallbackData?.bookAqCode && fallbackData.bookAqCode !== '-' ? fallbackData.bookAqCode.trim() : '');
    
    let rawRetail = (!hideRetail && codes.bookRetail && codes.bookRetail !== '-') ? codes.bookRetail : '';
    if (!rawRetail && !hideRetail && fallbackData) {
        rawRetail = fallbackData.bookRetail || fallbackData.retailPrice || fallbackData.Retail || fallbackData['Retail USD'] || '';
    }
    const secRetail = rawRetail ? String(rawRetail).replace(/[^0-9.]/g, '') : '';
    const num = parseFloat(secRetail);
    const cleanRetail = !isNaN(num) && num > 0 ? (num % 1 === 0 ? Math.round(num).toString() : num.toFixed(2)) : '';

    // If barcode contains acqCode at the end (e.g. "GE82611HNN-XEF"), strip it to format TAGID-retailAcqCode
    if (acqCode && barcode.endsWith('-' + acqCode)) {
        barcode = barcode.slice(0, -(acqCode.length + 1)).trim();
    } else if (acqCode && barcode.endsWith(' ' + acqCode)) {
        barcode = barcode.slice(0, -(acqCode.length + 1)).trim();
    }

    // Format: TAGID + retail + Acq Code -> e.g. GE82611HNN-5989XEF
    let retailAndAcq = '';
    if (cleanRetail && acqCode) {
        retailAndAcq = `${cleanRetail}${acqCode}`;
    } else if (cleanRetail) {
        retailAndAcq = cleanRetail;
    } else if (acqCode) {
        retailAndAcq = acqCode;
    }

    const suffix = retailAndAcq ? (barcode ? '-' : '') + retailAndAcq : '';
    const fullStr = barcode + suffix;
    if (!fullStr) return;

    let activeFontSize = fontSize;
    if (targetWidth && targetWidth > 0) {
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        const testW = doc.getTextWidth(fullStr);
        if (testW > 0) {
            const scaled = 10 * (targetWidth / testW);
            activeFontSize = Math.max(7.0, Math.min(maxFontSize, scaled));
        }
    }

    doc.setFontSize(activeFontSize);
    doc.setTextColor(20, 20, 20);

    // Sectioned formatting: Vendor Book regular (EM826), Item index landed code bold (29OLE), Retail acq code regular (3183MND)
    let part1 = barcode; // Vendor Book (regular)
    let part2 = '';      // Item index landed code (bold)
    const vbMatch = barcode.match(/^([A-Za-z]+[-]?\d{3}[-]?)(.*)$/);
    if (vbMatch) {
        part1 = vbMatch[1];
        part2 = vbMatch[2];
    } else {
        const altMatch = barcode.match(/^([A-Za-z]+)(.*)$/);
        if (altMatch) {
            part1 = altMatch[1];
            part2 = altMatch[2];
        }
    }
    const part3 = suffix; // Retail acquisition code e.g. -3183MND (regular)

    doc.setFont('helvetica', 'normal');
    const w1 = part1 ? doc.getTextWidth(part1) : 0;
    doc.setFont('helvetica', 'bold');
    const w2 = part2 ? doc.getTextWidth(part2) : 0;
    doc.setFont('helvetica', 'normal');
    const w3 = part3 ? doc.getTextWidth(part3) : 0;
    const totalMeasured = w1 + w2 + w3;

    let startX = x;
    if (targetWidth && targetWidth > totalMeasured) {
        startX = x + (targetWidth - totalMeasured) / 2;
    }

    // angle 90: x is the baseline, y the start, and the text runs upward from y (targetWidth is then a length).
    let pos = angle === 90 ? y - (startX - x) : startX;
    const put = (text: string, bold: boolean, w: number) => {
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        if (angle === 90) { doc.text(text, x, pos, { angle: 90 }); pos -= w; }
        else { doc.text(text, pos, y); pos += w; }
    };
    if (part1) put(part1, false, w1);
    if (part2) put(part2, true, w2);
    if (part3) put(part3, false, w3);
}

/** An image turned 90 degrees counter-clockwise (so it reads bottom to top), for the ribbon's vertical codes and logos; cw turns it clockwise. */
async function rotateCcw(src: string | HTMLCanvasElement, cw = false): Promise<{ dataUrl: string; w: number; h: number } | null> {
    try {
        let el: CanvasImageSource, w: number, h: number;
        if (typeof src === 'string') {
            const img = new Image();
            img.src = src;
            await img.decode();
            el = img; w = img.naturalWidth; h = img.naturalHeight;
        } else { el = src; w = src.width; h = src.height; }
        if (!w || !h) return null;
        const c = document.createElement('canvas');
        c.width = h; c.height = w;
        const ctx = c.getContext('2d')!;
        if (cw) { ctx.translate(h, 0); ctx.rotate(Math.PI / 2); } else { ctx.translate(0, w); ctx.rotate(-Math.PI / 2); }
        ctx.drawImage(el, 0, 0);
        return { dataUrl: c.toDataURL('image/png'), w: c.width, h: c.height };
    } catch { return null; }
}

interface ImgData { dataUrl: string; w: number; h: number; }

/** A label/page cutout. Canoe top views always lie horizontal (2026-11-25): a portrait cutout turns 90 degrees. */
export async function loadCutout(item: any, url: string, maxSize: number): Promise<ImgData | null> {
    const c = await loadImgData(url, maxSize, true);
    if (!c || c.h <= c.w) return c;
    const n = normalizeInventoryData(item?.data || item);
    if (!/canoe/i.test(`${n.shape || ''} ${n.shortDescription || ''} ${n.generatedType || n.type || ''}`)) return c;
    return (await rotateCcw(c.dataUrl)) ?? c;
}

/**
 * URLs the loader positively identified as NOT stills (a video, so far).
 *
 * isVideoFile can only judge by extension, and a Drive link of the form
 * `file/d/<id>/view` -- or the `uc?export=download&id=<id>` that getCleanImageUrl
 * rewrites it to -- carries no extension at all, so it reaches the loader looking
 * exactly like an image. The proxy hands back the real MIME type, which is the
 * first honest answer available, so record it there. Counting one of these as a
 * "missing image" would tell the user a page is blank because something broke,
 * when really a clip was never catalogue material.
 */
const nonImageUrls = new Set<string>();

/** What the caller needs to tell the user the catalogue came out degraded. */
export interface CatalogExportStats { imagesTotal: number; imagesFailed: number; payloadChars: number; }

async function loadImgDataUncached(url: string, maxSize = 800, keepPng = true, bgColor = '#FFFFFF', padding = 4): Promise<ImgData | null> {
    try {
        if (!url) return null;
        const cleanUrl = getCleanImageUrl(url) || url;
        let img: HTMLImageElement;

        const isDataOrBlob = cleanUrl.startsWith('data:') || cleanUrl.startsWith('blob:');

        if (isDataOrBlob) {
            // Data or Blob URLs: load directly, no CORS issues
            img = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('Data/Blob URL load failed'));
                el.src = cleanUrl;
                setTimeout(() => reject(new Error('Data URL timeout')), 5000);
            });
        } else {
            // For ALL external URLs: convert to data URL via fetch first to avoid
            // canvas tainting. Canvas operations (getImageData, toDataURL) throw
            // SecurityError on cross-origin images even with crossOrigin='anonymous'
            // if the server doesn't send proper CORS headers.
            img = await loadExternalImageAsDataUrl(cleanUrl);
        }

        if (img.decode) {
            try { await img.decode(); } catch (e) {}
        }
        let imgW = img.naturalWidth || img.width || 0;
        let imgH = img.naturalHeight || img.height || 0;
        if (!imgW || !imgH) {
            if (imgW > 0 && !imgH) imgH = imgW;
            else if (imgH > 0 && !imgW) imgW = imgH;
            else { imgW = 800; imgH = 800; }
        }

        const scale = Math.min(maxSize / imgW, maxSize / imgH, 1);
        const w = Math.max(1, Math.round(imgW * scale));
        const h = Math.max(1, Math.round(imgH * scale));

        let canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        
        ctx.drawImage(img, 0, 0, w, h);

        if (cleanUrl.includes('mask') || cleanUrl.includes('png') || cleanUrl.startsWith('data:image/png') || keepPng) {
            try {
                canvas = trimTransparentCanvas(canvas, padding);
            } catch (e) {
                // trimTransparentCanvas may fail on tainted canvas, use original
            }
        }

        // Encode PNG only when the caller actually needs transparency.
        //
        // Asking the pixels whether there is alpha -- which is what this used to
        // do -- is the right question for correctness and the wrong one for
        // size. These are background-REMOVED product shots, so most catalogue
        // images do carry alpha, and a lossless PNG of an 800px photo measures
        // ~1.2MB against ~80KB for the same picture as JPEG. Measured on real
        // catalogue images: five opaque ones came out 33-117KB, the one with
        // alpha came out 1210KB. Across 484 pages that is the difference
        // between a ~40MB document and one over half a gigabyte, and jsPDF
        // builds the whole PDF as a single string via Array.join, so the big
        // one died with "Invalid string length" after thirteen minutes.
        //
        // Transparent pixels are composited onto bgColor, which is the page's
        // own white. Catalogue images are drawn straight onto the page with no
        // frame behind them, so white is the only value that disappears; any
        // other colour would show as a rectangle around the cut-out product.
        // Every call in this file passes keepPng: false; callers that do want
        // real transparency (masks, label art) keep the alpha probe.
        const flattenTo = bgColor;
        let dataUrl: string;

        if (!keepPng) {
            const flat = document.createElement('canvas');
            flat.width = canvas.width;
            flat.height = canvas.height;
            const fctx = flat.getContext('2d')!;
            fctx.fillStyle = flattenTo;
            fctx.fillRect(0, 0, flat.width, flat.height);
            fctx.drawImage(canvas, 0, 0);
            dataUrl = flat.toDataURL('image/jpeg', 0.85);
        } else {
            let hasAlpha = true;
            try {
                const probe = canvas.getContext('2d', { willReadFrequently: true });
                const px = probe?.getImageData(0, 0, canvas.width, canvas.height).data;
                if (px) {
                    hasAlpha = false;
                    for (let i = 3; i < px.length; i += 4) {
                        if (px[i] < 250) { hasAlpha = true; break; }
                    }
                }
            } catch (e) {
                // Tainted canvas: keep the old lossless behaviour for this one image.
            }
            dataUrl = hasAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85);
        }

        return { 
            dataUrl, 
            w: Math.max(1, canvas.width), 
            h: Math.max(1, canvas.height)
        };
    } catch (err) { 
        console.error("Failed to load image for PDF:", url, err);
        return null; 
    }
}

/**
 * Loads an external image by fetching it as a blob and converting to a data URL,
 * which makes it same-origin and prevents canvas tainting.
 * Falls back through multiple strategies:
 *   1. fetch() → blob → data URL (bypasses CORS canvas taint)
 *   2. Google Drive batch API (for drive.google.com file IDs)
 *   3. CORS anonymous Image() as last resort
 */
async function loadExternalImageAsDataUrl(cleanUrl: string): Promise<HTMLImageElement> {
    // Google never sends Access-Control-Allow-Origin for Drive or lh3 content,
    // so strategy 1 cannot succeed for those hosts -- it just spends a failed
    // round trip per image before we fall through to the proxy that does work.
    // Every image in the catalogue used to pay for that. Skipping it changes no
    // outcome: a Drive URL that the proxy cannot fetch still ends up at
    // strategy 3 exactly as before.
    // Shared with the Shopify export so both agree on what "a Google host" is.
    // The inline regex this replaced anchored only the start of the label, so
    // `drive.google.com.evil.tld` counted as Google-hosted.
    const isGoogleHosted = isGoogleHostedUrl(cleanUrl);

    // Strategy 1: fetch → blob → dataURL (preferred, avoids canvas tainting)
    // Timed for the same reason the Drive proxy is: an un-aborted fetch waits
    // forever, and this strategy now carries the background-replaced images,
    // so one unreachable host would hang the export rather than fall through.
    if (!isGoogleHosted) try {
        const ac = new AbortController();
        const stall = setTimeout(() => ac.abort(), 15_000);
        const resp = await fetch(cleanUrl, { mode: 'cors', signal: ac.signal })
            .finally(() => clearTimeout(stall));
        if (resp.ok) {
            const blob = await resp.blob();
            if (blob.size > 0) {
                const dataUrl = await new Promise<string>((res, rej) => {
                    const reader = new FileReader();
                    reader.onloadend = () => res(reader.result as string);
                    reader.onerror = rej;
                    reader.readAsDataURL(blob);
                });
                return await new Promise<HTMLImageElement>((res, rej) => {
                    const el = new Image();
                    el.onload = () => res(el);
                    el.onerror = rej;
                    el.src = dataUrl;
                    setTimeout(() => rej(new Error('Fetch data URL image timeout')), 5000);
                });
            }
        }
    } catch (e) {
        // fetch failed (CORS blocked, network error, etc.) — try next strategy
    }

    // Strategy 2: Google Drive batch API
    const fileId = extractFileId(cleanUrl);
    if (fileId) {
        try {
            const res = await fetchImageBatch(fileId);
            if (isVideoMime(res.mimeType)) {
                nonImageUrls.add(cleanUrl);
                throw new Error(`Not a still image (${res.mimeType})`);
            }
            return await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = reject;
                el.src = `data:${res.mimeType};base64,${res.base64}`;
                setTimeout(() => reject(new Error('Drive batch image timeout')), 8000);
            });
        } catch (e) {
            // Drive batch failed, try next
        }
    }

    // Strategy 3: CORS anonymous Image() as last resort
    // WARNING: This may taint the canvas — getImageData/toDataURL will throw.
    // But at least the image will be visible if addImage accepts HTMLImageElement.
    return await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`All image loading strategies failed for: ${cleanUrl}`));
        el.src = cleanUrl;
        setTimeout(() => reject(new Error('CORS image timeout')), 8000);
    });
}

export function drawContain(doc: any, img: ImgData, cx: number, cy: number, cw: number, ch: number, scale = 1.0, overrideBgColor?: string) {
    if (!img || !img.dataUrl || !img.w || !img.h) return;

    // 1. Optional background plate. Catalogue pages pass nothing and get none:
    //    the photograph sits directly on the white page, which is what the
    //    printed catalogue is meant to look like. This used to paint a dark
    //    rounded rectangle across the whole box on every image -- nominally the
    //    image's own sampled edge colour, but extractEdgeColor was never
    //    imported into this module, so it always threw and every frame came out
    //    the same hardcoded near-black.
    if (overrideBgColor && overrideBgColor !== 'transparent') {
        const hex = overrideBgColor.replace('#', '');
        const r = parseInt(hex.substring(0, 2), 16) || 255;
        const g = parseInt(hex.substring(2, 4), 16) || 255;
        const b = parseInt(hex.substring(4, 6), 16) || 255;
        doc.setFillColor(r, g, b);
        doc.roundedRect(cx, cy, cw, ch, 2, 2, 'F');
    }

    // 2. Draw the image centered in the box.
    //    No inset: the 6% that used to sit here kept the photo clear of the
    //    frame's rounded corners, and there is no frame any more. The image is
    //    aspect-contained, so filling the box cannot overflow it.
    const availW = Math.max(1, cw);
    const availH = Math.max(1, ch);
    const ir = (img.w && img.h) ? (img.w / img.h) : 1; 
    const cr = availW / availH;
    let dw: number, dh: number;
    if (ir > cr) { dw = availW; dh = availW / ir; } else { dh = availH; dw = availH * ir; }
    dw *= scale; dh *= scale;

    const imgX = cx + (cw - dw) / 2;
    const imgY = cy + (ch - dh) / 2;
    const format = img.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
    doc.addImage(img.dataUrl, format, imgX, imgY, dw, dh);
}

/**
 * Draws an axonometric wireframe data URL strictly aspect-contained (1:1 square)
 * inside a container box of (cx, cy, cw, ch), with symmetric centering and zero deformation.
 */
export function drawAxoContain(
    doc: any,
    axoDataUrl: string,
    cx: number,
    cy: number,
    cw: number,
    ch: number,
    scale = 0.94
) {
    if (!axoDataUrl) return;
    const pad = 1.0;
    const availW = Math.max(1, cw - 2 * pad);
    const availH = Math.max(1, ch - 2 * pad);
    const size = Math.min(availW, availH) * scale;
    const axoX = cx + pad + (availW - size) / 2;
    const axoY = cy + pad + (availH - size) / 2;
    const format = axoDataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
    doc.addImage(axoDataUrl, format, axoX, axoY, size, size, undefined, 'FAST');
}

const toImp = (val: any, type: 'in' | 'lbs' | 'ft' = 'in') => {
    const v = parseFloat(val); if (!v || isNaN(v)) return '';
    if (type === 'lbs') return formatWeightImperialOnly(v);
    return cmToImperial(v);
};

async function drawHeader(doc: any, item: CatalogArtifact, M: number, PW: number, startY: number, exportType: 'regular' | 'catalog' = 'regular', pageInfo?: { current: number, total: number }): Promise<number> {
    const norm = normalizeInventoryData(item.data); 
    const codes = item.codes; 
    
    // Draw 3D Axonometric representation in the top right corner
    const shapeStr = norm.shape || '';
    const descStr = norm.shortDescription || norm.description || '';
    let wCm = parseFloat(norm.widthCm) || 0;
    let hCm = parseFloat(norm.heightCm) || 0;
    let dCm = parseFloat(norm.lengthCm) || 0;
    
    if (wCm || hCm || dCm) {
        
        
        
    }
    // Generate QR Code
    let qrDataUrl = '';
    const barcode = codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || '—';
    try {
        qrDataUrl = await tagQrDataUrl(barcode.replace(/\s+/g, ''), getVendorColor(barcode));
    } catch (e) { console.error('QR code err', e); }

    let barDataUrl = '';
    try {
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 40, lineColor: '#141414' });
        barDataUrl = canvas.toDataURL('image/png');
    } catch (e) { console.error('Barcode err', e); }

    const qrSize = 18; 
    const barWidth = 50;
    const barHeight = 11;
    
    let row1Y = startY + 4;
    
    // 1. QR Code
    let currentX = M + 4;
    if (qrDataUrl) {
        doc.addImage(qrDataUrl, 'PNG', currentX, row1Y, qrSize, qrSize);
        currentX += qrSize + 4;
    }
    
    // 2. Barcode & Codes
    let codesX = currentX;
    if (barDataUrl) {
        doc.addImage(barDataUrl, 'PNG', codesX, row1Y, barWidth, barHeight);
    }
    
    const tagIdY = row1Y + barHeight + 5;
    drawFormattedTagCode(doc, codes, codesX, tagIdY, 10);
    
    // 3. Dimensions Block
    const dimX = M + 85;
    const dimsMetric = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).join('x') + (norm.lengthCm ? 'cm' : '');
    const dimsImp = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).map(v => toImp(v, 'in')).join(' x ');
    
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text('DIMENSIONS', dimX, row1Y + 3);
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(20, 20, 20);
    const mVal = dimsMetric || '—';
    doc.text(mVal, dimX, row1Y + 8);
    
    if (dimsMetric) {
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 100, 100);
        doc.text(`(${dimsImp})`, dimX, row1Y + 12);
    }
    
    // 4. Weight Block
    const weightX = dimX + 55;
    const weightImp = toImp(norm.weightKg, 'lbs');
    
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text('WEIGHT', weightX, row1Y + 3);
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(20, 20, 20);
    const wVal = norm.weightKg ? `${norm.weightKg}kg` : '—';
    doc.text(wVal, weightX, row1Y + 8);
    
    if (norm.weightKg) {
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 100, 100);
        doc.text(`(${weightImp})`, weightX, row1Y + 12);
    }
    
    // 5. Axonometric icon (made larger)
    const axoSize = 27;
    const axoX = PW - M - axoSize;
    if (wCm || hCm || dCm) {
        try {
            const axoDataUrl = await generateAxonometricDataUrl(wCm, hCm, dCm, shapeStr, descStr, resolveItemColor(item.data), true, (await resolveItemFullHexMap(item.data)) || undefined, { noSaturationBoost: true });
            if (axoDataUrl) {
                doc.addImage(axoDataUrl, 'JPEG', axoX, row1Y - 2, axoSize, axoSize);
            }
        } catch (e) {
            console.error("Failed to draw axonometric box", e);
        }
    }

    // Row 2
    let row2Y = row1Y + 28;
    
    const shape = norm.shape || '';
    const type = norm.shortDescription || '';
    let nameStr = normalizeBrandTerms(item.data.title || item.data.generatedTitle || item.data.generated_title || item.data.description || item.data.detailed_description || norm.description || norm.detailedDescription || '');
    if (!nameStr) {
        nameStr = (shape && type && shape !== type) ? `${shape} - ${type}` : (shape || type || 'Artifact');
    }
    
    doc.setFontSize(11.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(20, 20, 20);
    const maxTitleWidth = PW - M * 2 - 40; 
    const finalNameStr = nameStr.toUpperCase() + (item.data.partSuffix ? ` ${item.data.partSuffix.toUpperCase()}` : '');
    const splitTitle = doc.splitTextToSize(finalNameStr, maxTitleWidth);
    doc.text(splitTitle, M + 4, row2Y);
    
    const titleLines = splitTitle.length;
    let currentY = row2Y + (titleLines * 4.5) + 1;
    
    const color = norm.color || item.data.color || item.data.Color || '';
    const material = norm.material || item.data.material || item.data.Material || '';
    const genColor = norm.generatedColor || (Array.isArray(norm.dominantColors) ? norm.dominantColors.join(', ') : (norm.dominantColors || ''));
    
    let colorLine = [shape, type, color, material].filter(Boolean).join(' · ');
    if (colorLine) {
        doc.setFontSize(9.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(60, 60, 60);
        doc.text(colorLine.toUpperCase(), M + 4, currentY);
        currentY += 5;
    }

    const catAndType = getProductCategoryAndType(norm);
    let subParts = [];
    subParts.push(catAndType.category);
    subParts.push(catAndType.type);
    if (genColor) subParts.push(genColor);
    if (subParts.length > 0) {
        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(90, 90, 90);
        doc.text(subParts.join('  |  ').toUpperCase(), M + 4, currentY);
        currentY += 5;
    }
    
    // QTY and Page
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(20, 20, 20);
    const qtyStr = `QTY ${norm.quantity || 1}`;
    doc.text(qtyStr, PW - M - doc.getTextWidth(qtyStr), row2Y - 2);
    
    if (pageInfo && pageInfo.total > 0) {
        doc.setFontSize(8);
        doc.setFont('helvetica', 'normal');
        const pageStr = `${pageInfo.current} OF ${pageInfo.total}`;
        doc.text(pageStr, PW - M - doc.getTextWidth(pageStr), row2Y + 3);
    }
    
    return currentY + 4;
}

function drawHeaderCompact(doc: any, item: CatalogArtifact, M: number, PW: number, startY: number, pageNum: number, totalPages: number): number {
    const norm = normalizeInventoryData(item.data);
    const hY = startY + 4;
    doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(80, 80, 80);
    doc.text(`${item.codes.bookBarcodeDisplay || item.codes.bookBarcode || item.codes.bookTagId || '—'}  \xb7  PAGE ${pageNum} OF ${totalPages}`, M + 4, hY);
    doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 20, 20);
    doc.text((norm.shortDescription || norm.shape || 'Stone Piece').toUpperCase(), M + 4, hY + 8);
    doc.setDrawColor(245, 245, 245); doc.setLineWidth(0.2); doc.line(M + 4, hY + 9, PW - M, hY + 9);
    return hY + 12;
}

import { ART_OF_DECOR_LOGO } from './artOfDecorLogo';
import { buildTypeFigure } from '../features/entry/hairline/typeFigures';
import { buildMotifFigure } from '../features/entry/hairline/figures/motifFigures';
import { buildFamilyFigure } from '../features/entry/hairline/figures/familyFigures';
import type { FigurePart } from '../features/entry/hairline/types';
import { classifyGeometry } from './geometry';
import { motifFor } from './shapeTypeLibrary';
import { canonicalType, foldCatalogType } from './canonicalType';

const hairlineIconCache = new Map<string, string>();

/**
 * Renders canonical Add Entry hairline figures (archetypal, un-scaled by dimensions)
 * into a crisp PNG Data URL for the Executive Summary manifest headers and rows.
 */
export function getHairlineIconDataUrl(
    typeId?: string | null,
    shape?: string | null,
    strokeColor: string = '#1E293B',
    bgColor: string = 'transparent'
): string | null {
    if (typeof document === 'undefined') return null;

    const s = (shape ?? '').trim();
    const t = (typeId ?? '').trim();
    const cacheKey = `${t}|${s}|${strokeColor}|${bgColor}`;
    const cached = hairlineIconCache.get(cacheKey);
    if (cached) return cached;

    // 1. Resolve canonical type
    const canon = canonicalType(t, s);
    const resolvedTypeId = canon.id ?? (t ? t.toLowerCase().replace(/\s+/g, '-') : null);

    // 2. Resolve geometry & motif
    const { motif, holes } = motifFor(s, t);
    const { geom, isMirror } = classifyGeometry(s, t);

    // 3. Obtain figure parts in standard Add Entry priority order
    let parts: FigurePart[] | null = null;
    if (resolvedTypeId) {
        parts = buildTypeFigure(resolvedTypeId, null, holes, s || null, null);
    }
    if (!parts && motif) {
        parts = buildMotifFigure(motif, null, holes);
    }
    if (!parts) {
        parts = buildFamilyFigure(geom, isMirror, null);
    }

    if (!parts || parts.length === 0) return null;

    const size = 340;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (bgColor !== 'transparent') {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, size, size);
    }

    // Scale and center FIGURE_VB = { w: 400, h: 320 } inside the canvas
    const scale = (size * 0.94) / 400;
    const offsetX = (size - 400 * scale) / 2;
    const offsetY = (size - 320 * scale) / 2;

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const COLOR_PLATE = strokeColor === '#1E293B' ? '#F8FAFC' : '#F1F5F9';
    const COLOR_FACE = strokeColor === '#1E293B' ? '#EDF2F7' : '#E2E8F0';
    const COLOR_SLOT = '#0F172A';
    const COLOR_CREASE = '#64748B';

    for (const part of parts) {
        try {
            const p = new Path2D(part.d);
            switch (part.kind) {
                case 'plate':
                    ctx.fillStyle = COLOR_PLATE;
                    ctx.fill(p);
                    ctx.strokeStyle = strokeColor;
                    ctx.lineWidth = 2.8;
                    ctx.stroke(p);
                    break;
                case 'face':
                    ctx.fillStyle = COLOR_FACE;
                    ctx.fill(p);
                    ctx.strokeStyle = strokeColor;
                    ctx.lineWidth = 2.8;
                    ctx.stroke(p);
                    break;
                case 'crease':
                    ctx.strokeStyle = COLOR_CREASE;
                    ctx.lineWidth = 1.8;
                    ctx.stroke(p);
                    break;
                case 'slot':
                    ctx.fillStyle = COLOR_SLOT;
                    ctx.fill(p);
                    break;
                case 'mark':
                case 'bright':
                    ctx.fillStyle = strokeColor;
                    ctx.fill(p);
                    break;
            }
        } catch {
            // Path2D error fallback
        }
    }
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/png');
    hairlineIconCache.set(cacheKey, dataUrl);
    return dataUrl;
}

/** Returns the y the text stopped at (y when there is no text). */
function renderStyledMarketingHtml(doc: any, html: string, x: number, y: number, width: number, maxH: number): number {
    if (!html) return y;
    let currentY = y;
    const endYLimit = y + maxH;

    let clean = html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<\/li>/gi, '\n')
        .replace(/<\/h[1-6]>/gi, '\n\n');

    clean = clean.replace(/<li[^>]*>/gi, '• ');
    const blocks = clean.split(/\n+/).map(b => b.trim()).filter(Boolean);

    for (let block of blocks) {
        if (currentY > endYLimit - 6) break;

        const isBullet = block.startsWith('• ');
        if (isBullet) {
            block = block.substring(2).trim();
        }

        let boldPrefix = '';
        let remainderText = block;
        const boldMatch = block.match(/^<(?:strong|b)[^>]*>(.*?)<\/(?:strong|b)>\s*(.*)$/i);
        if (boldMatch) {
            boldPrefix = boldMatch[1].replace(/<[^>]+>/g, '').trim();
            remainderText = boldMatch[2].replace(/<[^>]+>/g, '').trim();
        } else {
            remainderText = block.replace(/<[^>]+>/g, '').trim();
        }

        if (!boldPrefix && !remainderText) continue;

        let textX = x;
        let textW = width;
        if (isBullet) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(160, 60, 30);
            doc.text('•', x, currentY);
            textX = x + 4;
            textW = width - 4;
        }

        if (boldPrefix) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(20, 20, 20);
            const prefixStr = boldPrefix + (remainderText && !remainderText.startsWith(':') ? ' ' : '');
            const prefixW = doc.getTextWidth(prefixStr);

            if (prefixW < textW * 0.45 && remainderText) {
                doc.text(prefixStr, textX, currentY);
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(50, 50, 50);
                
                const remW = textW - prefixW;
                const remLines = doc.splitTextToSize(remainderText, remW);
                doc.text(remLines[0] || '', textX + prefixW, currentY);
                
                if (remLines.length > 1) {
                    const nextLines = doc.splitTextToSize(remLines.slice(1).join(' '), textW);
                    for (let l = 0; l < nextLines.length; l++) {
                        currentY += 4.2;
                        if (currentY > endYLimit - 4) break;
                        doc.text(nextLines[l], textX, currentY);
                    }
                }
                currentY += 5.5;
                continue;
            } else {
                const pLines = doc.splitTextToSize(prefixStr, textW);
                for (let l = 0; l < pLines.length; l++) {
                    doc.text(pLines[l], textX, currentY);
                    currentY += 4.2;
                }
                if (!remainderText) {
                    currentY += 2;
                    continue;
                }
            }
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(50, 50, 50);
        const lines = doc.splitTextToSize(remainderText, textW);
        for (let l = 0; l < lines.length; l++) {
            if (currentY > endYLimit - 4) break;
            doc.text(lines[l], textX, currentY);
            currentY += 4.2;
        }
        currentY += 3.5;
    }
    return currentY;
}

interface LogoData {
    dataUrl: string;
    w: number;
    h: number;
    aspectRatio: number;
}

export async function loadLogoData(logoBase64Url: string): Promise<LogoData | null> {
    if (!logoBase64Url) return null;
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = (e) => reject(e);
            el.src = logoBase64Url;
            setTimeout(() => reject(new Error('Logo load timeout')), 4000);
        });
        const w = img.naturalWidth || img.width || 400;
        const h = img.naturalHeight || img.height || 100;

        let finalDataUrl = logoBase64Url;
        if (logoBase64Url.startsWith('data:image/svg+xml') || logoBase64Url.includes('<svg')) {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = Math.min(1024, Math.max(w * 2, 512));
                canvas.height = Math.round(canvas.width / ((w && h) ? (w / h) : 1));
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    finalDataUrl = canvas.toDataURL('image/png');
                }
            } catch (canvasErr) {
                console.warn('Canvas rasterization failed for SVG logo:', canvasErr);
            }
        }

        return {
            dataUrl: finalDataUrl,
            w,
            h,
            aspectRatio: (w && h) ? (w / h) : 3.5
        };
    } catch (e) {
        console.error('Failed to load logo data:', e);
        return null;
    }
}

/**
 * Clean one stored URL for the PDF, dropping anything that is not a still.
 *
 * Videos have to be rejected BEFORE getCleanImageUrl, never after: that helper
 * turns a Drive video into `uc?export=download&id=<id>`, which has no file
 * extension left for isVideoFile to recognise, so a filter applied downstream
 * silently keeps every Drive-hosted clip. collectAllImages already learned this
 * the hard way -- see its dropVideos comment.
 */
function cleanStillUrl(raw: any): string | null {
    if (!raw) return null;
    const str = String(raw).trim();
    if (!str || isVideoFile(str)) return null;
    return getCleanImageUrl(str) || null;
}


export async function getAdvancedAxoDataUrl(norm: any, itemData: any, customOptions?: any): Promise<string | null> {
    const wVal = parseFloat(norm.widthCm) || null;
    const hVal = parseFloat(norm.heightCm) || null;
    const dVal = parseFloat(norm.lengthCm) || null;
    const shape = norm.shape || '';
    const shortDesc = norm.shortDescription || norm.description || '';
    const itemDataObj = itemData || norm;
    const hexMap = (await resolveItemFullHexMap(itemDataObj)) || (await resolveItemFullHexMap(norm));
    const wireColor = resolveItemColor(itemDataObj);

    // 3D axonometric with authentic stone hex map colors, mineral strata, bounding box, ticks, and dimensions
    try {
        return await generateAxonometricDataUrl(
            wVal || 20, hVal || 30, dVal || 20,
            shape, shortDesc,
            wireColor,
            false,
            hexMap,
            {
                showBoundingBox: true,
                showDimensionLabels: true,
                showMeasurementTicks: true,
                hairlineColor: '#334155',
                unit: 'in',
                noSaturationBoost: true,
                ...customOptions
            }
        );
    } catch (e) {
        console.error('[pdfExport] Failed to generate 3D axonometric with hex map:', e);
        return null;
    }
}

/**
 * Checks if a URL represents a raw hex map bitmap rather than a product photo.
 */
function isHexMapUrl(url?: string): boolean {
    if (!url || typeof url !== 'string') return false;
    const lower = url.toLowerCase();
    return lower.includes('hex_map') || 
           lower.includes('hexmap') || 
           lower.includes('pixel_map') || 
           lower.includes('_bitmap_') ||
           lower.includes('spatial_points');
}

export interface ExtractedColorInfo {
    name: string;
    rgb: [number, number, number];
}

const STONE_COLOR_PALETTE_MAP: Record<string, [number, number, number]> = {
    black: [25, 25, 25],
    white: [245, 245, 245],
    gray: [130, 130, 130],
    grey: [130, 130, 130],
    cream: [255, 253, 208],
    tan: [210, 180, 140],
    brown: [139, 69, 19],
    bronze: [205, 127, 50],
    copper: [184, 115, 51],
    gold: [218, 165, 32],
    'rose gold': [183, 110, 121],
    silver: [192, 192, 192],
    red: [220, 30, 30],
    orange: [255, 140, 0],
    yellow: [255, 215, 0],
    green: [40, 160, 40],
    blue: [30, 100, 220],
    teal: [0, 128, 128],
    'turquoise/aqua': [64, 224, 208],
    turquoise: [64, 224, 208],
    aqua: [0, 255, 255],
    purple: [128, 0, 128],
    pink: [255, 192, 203],
    amber: [255, 191, 0],
    rust: [183, 65, 14],
    slate: [112, 128, 144],
    beige: [245, 245, 220],
    honey: [235, 180, 50],
    caramel: [198, 137, 88],
    chocolate: [123, 63, 0],
    multicolor: [180, 120, 80],
};

export function getItemExtractedColors(norm: any, itemData: any): ExtractedColorInfo[] {
    const rawList: string[] = [];
    
    if (Array.isArray(norm.dominantColors)) {
        norm.dominantColors.forEach((c: any) => { if (typeof c === 'string' && c.trim()) rawList.push(c.trim()); });
    } else if (typeof norm.dominantColors === 'string' && norm.dominantColors.trim()) {
        norm.dominantColors.split(/[,·|/]/).forEach((c: string) => { if (c.trim()) rawList.push(c.trim()); });
    }

    if (rawList.length === 0 && norm.generatedColor) {
        if (Array.isArray(norm.generatedColor)) {
            norm.generatedColor.forEach((c: any) => { if (typeof c === 'string' && c.trim()) rawList.push(c.trim()); });
        } else if (typeof norm.generatedColor === 'string') {
            norm.generatedColor.split(/[,·|/]/).forEach((c: string) => { if (c.trim()) rawList.push(c.trim()); });
        }
    }

    if (rawList.length === 0) {
        const dColors = itemData?.dominant_colors || itemData?.dominantColors || itemData?.colors;
        if (Array.isArray(dColors)) {
            dColors.forEach((c: any) => { if (typeof c === 'string' && c.trim()) rawList.push(c.trim()); });
        } else if (typeof dColors === 'string') {
            dColors.split(/[,·|/]/).forEach((c: string) => { if (c.trim()) rawList.push(c.trim()); });
        }
    }

    if (rawList.length === 0) {
        const rawCol = norm.color || itemData?.Color || itemData?.color;
        if (rawCol && typeof rawCol === 'string') {
            rawCol.split(/[,·|/]/).forEach((c: string) => { if (c.trim()) rawList.push(c.trim()); });
        }
    }

    const out: ExtractedColorInfo[] = [];
    const seen = new Set<string>();

    for (const raw of rawList) {
        const clean = raw.trim().replace(/^#/, '');
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);

        if (/^[0-9a-f]{6}$/i.test(clean)) {
            const r = parseInt(clean.substring(0, 2), 16);
            const g = parseInt(clean.substring(2, 4), 16);
            const b = parseInt(clean.substring(4, 6), 16);
            out.push({ name: '#' + clean.toUpperCase(), rgb: [r, g, b] });
        } else if (STONE_COLOR_PALETTE_MAP[lower]) {
            out.push({ name: clean.toUpperCase(), rgb: STONE_COLOR_PALETTE_MAP[lower] });
        } else {
            const match = Object.keys(STONE_COLOR_PALETTE_MAP).find(k => lower.includes(k) || k.includes(lower));
            if (match) {
                out.push({ name: clean.toUpperCase(), rgb: STONE_COLOR_PALETTE_MAP[match] });
            } else {
                out.push({ name: clean.toUpperCase(), rgb: [160, 160, 160] });
            }
        }
        if (out.length >= 5) break;
    }
    return out;
}

function drawColorBubbles(
    doc: any,
    colors: ExtractedColorInfo[],
    startX: number,
    startY: number,
    maxW?: number
): number {
    if (!colors || colors.length === 0) return 0;
    
    let curX = startX;
    const bubbleR = 2.0;
    const bubbleDiameter = bubbleR * 2;
    
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    
    for (const c of colors) {
        const textW = doc.getTextWidth(c.name);
        const itemW = bubbleDiameter + 2.0 + textW + 4;
        
        if (maxW && (curX + itemW - startX > maxW)) break;
        
        const circleCenterX = curX + bubbleR;
        const circleCenterY = startY;
        
        doc.setFillColor(c.rgb[0], c.rgb[1], c.rgb[2]);
        doc.circle(circleCenterX, circleCenterY, bubbleR, 'F');
        
        doc.setDrawColor(200, 205, 215);
        doc.setLineWidth(0.18);
        doc.circle(circleCenterX, circleCenterY, bubbleR, 'S');
        
        doc.setTextColor(51, 65, 85);
        doc.text(c.name, curX + bubbleDiameter + 2.0, startY + 1.0);
        
        curX += itemW;
    }
    return curX - startX;
}

/**
 * Draws liquid glass color bubble indicators stacked vertically under the classification subtitle.
 * Follows Apple HIG Simplicity & Craft: specular highlight reflection, subtle rim, crisp uppercase typography.
 */
function drawVerticalColorBubbles(
    doc: any,
    colors: ExtractedColorInfo[],
    startX: number,
    startY: number,
    maxCount: number = 4
): number {
    if (!colors || colors.length === 0) return startY;
    
    let curY = startY;
    const bubbleR = 1.6;
    const rowH = 3.6;
    const toRender = colors.slice(0, maxCount);

    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'bold');

    for (const c of toRender) {
        const [r, g, b] = c.rgb;
        const cy = curY + 1.2;
        const cx = startX + bubbleR + 0.2;

        // Glass sphere / bubble: base fill
        doc.setFillColor(r, g, b);
        doc.circle(cx, cy, bubbleR, 'F');

        // Specular highlight (glass reflection on upper-left)
        doc.setFillColor(255, 255, 255);
        doc.circle(cx - 0.45, cy - 0.45, 0.5, 'F');

        // Subtle hairline rim
        const isLight = (r * 299 + g * 587 + b * 114) / 1000 > 210;
        doc.setDrawColor(isLight ? 200 : r, isLight ? 200 : g, isLight ? 200 : b);
        doc.setLineWidth(0.18);
        doc.circle(cx, cy, bubbleR, 'S');

        // Color name label next to bubble
        doc.setTextColor(71, 85, 105);
        doc.text(c.name.toUpperCase(), cx + bubbleR + 2.2, curY + 2.4);

        curY += rowH;
    }

    return curY;
}

/**
 * Renders a normalized hex map stretched to a square with no empty/white spaces.
 */
/**
 * Renders a normalized vein mask stretched to fill a square with no empty/white margins.
 * Extracts vein mask / cutout URL (vein_svg_urls, spatial_masks, maskUrl, generatedPngUrl)
 * and draws it stretched across a square canvas over the stone's base strata texture,
 * falling back cleanly to continuous veined strata hex texture if no mask is available.
 */
export async function generateNormalizedVeinMaskSquareDataUrl(
    itemData: any,
    norm: any,
    sizePx: number = 140
): Promise<string | null> {
    try {
        const it = itemData || norm || {};
        await resolveItemFullHexMap(it);
        let maskUrl: string | null = null;

        // 1. Check vein_svg_urls
        const vUrls = it.vein_svg_urls || it.veinSvgUrls || (it.processed_media_urls && typeof it.processed_media_urls === 'object' ? it.processed_media_urls.vein_svg_urls : undefined);
        if (vUrls) {
            if (typeof vUrls === 'string') maskUrl = vUrls.split(',')[0].trim();
            else if (Array.isArray(vUrls) && vUrls.length > 0) maskUrl = String(vUrls[0]);
            else if (typeof vUrls === 'object') {
                const vals = Object.values(vUrls);
                if (vals.length > 0) maskUrl = String(vals[0]);
            }
        }

        // 2. Check spatial_masks
        if (!maskUrl) {
            const spMasks = it.spatial_masks || it.spatialMasks || norm.spatialMasks || norm.spatial_masks;
            if (spMasks) {
                let mObj = spMasks;
                if (typeof spMasks === 'string' && spMasks.trim().startsWith('{')) {
                    try { mObj = JSON.parse(spMasks); } catch {}
                }
                if (typeof mObj === 'object' && mObj) {
                    if (Array.isArray(mObj) && mObj.length > 0) {
                        maskUrl = mObj[0].cutoutUrl || mObj[0].pngUrl || mObj[0].mask || null;
                    } else {
                        const angle0 = (mObj as any).angle_0 || Object.values(mObj)[0];
                        if (angle0) {
                            if (Array.isArray(angle0) && angle0.length > 0) {
                                maskUrl = angle0[0].cutoutUrl || angle0[0].mask || angle0[0].pngUrl || null;
                            } else if (typeof angle0 === 'string') {
                                maskUrl = angle0;
                            }
                        }
                    }
                }
            }
        }

        // 3. Check generated PNG cutout or mask_url
        if (!maskUrl) {
            maskUrl = it.generated_png_url || norm.generatedPngUrl || it.mask_url || norm.maskUrl || it.cutoutUrl || null;
        }

        const canvas = document.createElement('canvas');
        canvas.width = sizePx;
        canvas.height = sizePx;
        const ctx = canvas.getContext('2d');
        if (!ctx) return generateNormalizedHexSquareDataUrl(itemData, norm, sizePx);

        // First paint the base stone strata (no empty spaces)
        const baseHexSquare = generateNormalizedHexSquareDataUrl(itemData, norm, sizePx);
        if (baseHexSquare) {
            const baseImg = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject();
                el.src = baseHexSquare;
            }).catch(() => null);
            if (baseImg) {
                ctx.drawImage(baseImg, 0, 0, sizePx, sizePx);
            }
        } else {
            ctx.fillStyle = '#c8b69b';
            ctx.fillRect(0, 0, sizePx, sizePx);
        }

        // If vein mask / cutout URL exists, load and stretch to fill square
        if (maskUrl) {
            const cleanUrl = getCleanImageUrl(maskUrl) || maskUrl;
            const maskImg = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.crossOrigin = 'anonymous';
                el.onload = () => resolve(el);
                el.onerror = () => reject();
                el.src = cleanUrl;
                setTimeout(() => reject(new Error('timeout')), 4000);
            }).catch(() => null);

            if (maskImg) {
                ctx.drawImage(maskImg, 0, 0, sizePx, sizePx);
            }
        }

        return canvas.toDataURL('image/png');
    } catch {
        return generateNormalizedHexSquareDataUrl(itemData, norm, sizePx);
    }
}

export function generateNormalizedHexSquareDataUrl(
    itemData: any,
    norm: any,
    sizePx: number = 140
): string | null {
    try {
        const hexMapString = extractItemHexString(itemData);
        let sCols = 20, sRows = 20;
        let rawHexList: string[] = [];

        if (hexMapString) {
            let hexStrToParse = hexMapString;
            const dimMatch = hexMapString.match(/^(\d+)x(\d+):([\s\S]+)$/);
            if (dimMatch) {
                sCols = parseInt(dimMatch[1], 10);
                sRows = parseInt(dimMatch[2], 10);
                hexStrToParse = dimMatch[3];
            }
            rawHexList = parseHexMapString(hexStrToParse);
            if (!dimMatch && rawHexList.length > 0) {
                const len = rawHexList.length;
                if (len === 3600) { sCols = 60; sRows = 60; }
                else if (len === 14400) { sCols = 120; sRows = 120; }
                else if (len === 400) { sCols = 20; sRows = 20; }
                else if (len === 100) { sCols = 10; sRows = 10; }
                else if (len === 64) { sCols = 8; sRows = 8; }
                else if (len % 20 === 0) { sCols = 20; sRows = len / 20; }
                else if (len % 16 === 0) { sCols = 16; sRows = len / 16; }
                else {
                    sCols = Math.max(1, Math.round(Math.sqrt(len)));
                    sRows = Math.ceil(len / sCols);
                }
            }
        }

        const targetGridSize = 24;
        let normalizedColors: string[] = [];

        if (rawHexList.length > 0) {
            normalizedColors = normalizeHexMapTexture(rawHexList, sCols, sRows, targetGridSize, targetGridSize);
        }

        if (!normalizedColors || normalizedColors.length === 0) {
            const extColors = getItemExtractedColors(norm, itemData);
            const hexes = extColors.map(c => `rgb(${c.rgb.join(',')})`);
            const baseHexes = hexes.length > 0 ? hexes : ['#e2d7c5', '#c8b69b', '#9b8064', '#5a4634'];
            normalizedColors = normalizeHexMapTexture(baseHexes, 4, 4, targetGridSize, targetGridSize);
        }

        if (!normalizedColors || normalizedColors.length === 0) return null;

        const canvas = document.createElement('canvas');
        canvas.width = sizePx;
        canvas.height = sizePx;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const cellW = sizePx / targetGridSize;
        const cellH = sizePx / targetGridSize;

        for (let r = 0; r < targetGridSize; r++) {
            for (let c = 0; c < targetGridSize; c++) {
                const color = normalizedColors[r * targetGridSize + c] || '#d5c4a1';
                ctx.fillStyle = color;
                ctx.fillRect(c * cellW, r * cellH, cellW + 0.5, cellH + 0.5);
            }
        }

        return canvas.toDataURL('image/png');
    } catch (e) {
        return null;
    }
}

/**
 * Checks if a URL represents an SVG vector rather than a bitmap photo.
 */
function isSvgUrl(url?: string): boolean {
    if (!url || typeof url !== 'string') return false;
    const lower = url.toLowerCase();
    return lower.includes('.svg') || lower.endsWith('.svg') || lower.includes('image/svg');
}

/**
 * Checks if a URL represents a transparent cutout mask PNG rather than a studio room photo.
 */
function isPngCutoutUrl(url?: string): boolean {
    if (!url || typeof url !== 'string') return false;
    const lower = url.toLowerCase();
    return lower.includes('mask') || 
           lower.includes('cutout') || 
           lower.includes('segmentation') || 
           lower.includes('generated_png') || 
           lower.includes('_label_png');
}

/**
 * Resolves the Shopify/product title to display as a subtitle directly under the deterministic title.
 */
function getShopifyTitleSubtitle(norm: any, itemDataObj: any, mainTitleStr: string): string {
    const raw = (
        itemDataObj?.shopifyTitle || 
        itemDataObj?.shopify_title || 
        norm?.shopifyTitle ||
        itemDataObj?.invoiceTitle || 
        itemDataObj?.invoice_title || 
        itemDataObj?.generatedTitle || 
        itemDataObj?.generated_title ||
        itemDataObj?.title ||
        ''
    );
    if (!raw) return '';
    const clean = normalizeBrandTerms(String(raw)).replace(/\s+/g, ' ').trim().toUpperCase();
    if (clean === mainTitleStr.toUpperCase() || clean === 'SCULPTURAL FORM' || clean === 'STONE PIECE') {
        return '';
    }
    return clean;
}

/**
 * Normalizes and cleans single product types from category paths or plurals (e.g. "HOME DECOR > DECORATIVE BOWLS" -> "BOWL").
 */
function cleanSingleTypeName(t: string): string {
    if (!t) return '';
    let res = t.trim();
    // Remove leading "Decorative "
    res = res.replace(/^decorative\s+/i, '');
    
    // Map common plurals or specific categories to standard clean product types
    const upper = res.toUpperCase();
    const map: Record<string, string> = {
        'BOWLS': 'BOWL',
        'DECORATIVE BOWLS': 'BOWL',
        'FLOOR LAMPS': 'FLOOR LAMP',
        'TOWER LAMPS': 'TOWER LAMP',
        'TABLE LAMPS': 'TABLE LAMP',
        'DESK LAMPS': 'DESK LAMP',
        'LAMPS': 'LAMP',
        'PENDANT LIGHTS': 'PENDANT LIGHT',
        'WALL PANELS': 'WALL PANEL',
        'PLATES': 'PLATE',
        'DECORATIVE PLATES': 'PLATE',
        'TRAYS': 'TRAY',
        'DECORATIVE TRAYS': 'TRAY',
        'SINKS': 'SINK',
        'WASHBASINS': 'SINK',
        'SCULPTURES': 'SCULPTURE',
        'SCULPTURES & STATUES': 'SCULPTURE',
        'STATUES': 'SCULPTURE',
        'VASES': 'VASE',
        'TABLES': 'TABLE',
        'PEDESTALS': 'PEDESTAL',
        'STANDS': 'STAND',
        'BATHTUBS': 'BATHTUB',
        'FOUNTAINS': 'FOUNTAIN',
        'MIRRORS': 'MIRROR',
        'COASTERS': 'COASTER',
        'CANDLEHOLDERS': 'CANDLEHOLDER',
        'CANDLES': 'CANDLEHOLDER',
        'WINE RACKS': 'WINE RACK',
        'WINE STOPPERS': 'WINE STOPPER',
        'CHESS SETS': 'CHESS SET',
    };

    if (map[upper]) {
        return map[upper];
    }

    if (upper.endsWith('S') && !upper.endsWith('SS')) {
        return upper.slice(0, -1);
    }

    return upper;
}

/**
 * Resolves clean product type (e.g. "BOWL", "FLOOR LAMP", "TOWER LAMP") eliminating taxonomy paths like "HOME DECOR > ...".
 */
function resolveCleanProductType(norm: any, itemDataObj: any, shapeStr?: string): string {
    // 1. Staff ground truth shortDescription if distinct from shape and not containing hierarchy
    const sd = (norm?.shortDescription || itemDataObj?.short_description || itemDataObj?.shortDescription || '').trim();
    if (sd && !sd.includes('>') && !sd.includes('›')) {
        const cleanSd = cleanSingleTypeName(sd);
        if (!shapeStr || cleanSd.toLowerCase() !== shapeStr.toLowerCase()) {
            return cleanSd;
        }
    }

    // 2. Raw type or generated type
    let raw = (
        norm?.generatedType || 
        itemDataObj?.generated_type || 
        itemDataObj?.generatedType || 
        norm?.canonicalType || 
        norm?.type || 
        itemDataObj?.type || 
        itemDataObj?.Type || 
        ''
    ).trim();

    if (raw.includes('>') || raw.includes('›')) {
        raw = raw.split(/[>›]/).pop()?.trim() || '';
    }

    if (raw) {
        const cleanRaw = cleanSingleTypeName(raw);
        if (!shapeStr || cleanRaw.toLowerCase() !== shapeStr.toLowerCase()) {
            return cleanRaw;
        }
    }

    // 3. Fallback to shortDescription if it had hierarchy
    if (sd) {
        let t = sd;
        if (t.includes('>') || t.includes('›')) {
            t = t.split(/[>›]/).pop()?.trim() || '';
        }
        const cleanSd = cleanSingleTypeName(t);
        if (cleanSd) return cleanSd;
    }

    return '';
}

/**
 * Resolves transparent cutout PNG(s) for an item to float in the header:
 * - Single item / single photo: strictly 1 cutout PNG (no duplicates!).
 * - Floor lamps / lamps: uses lights ON rule (photos 1 and 3 in gallery, i.e. angle_0 and angle_2).
 * - Multi-quantity items with multiple photos: shows multiple cutouts (up to quantity).
 * - Prefers cutout of element with lights ON.
 */

/** A per-unit label copy of a qty-N item (see expandUnits): label k of N. */
type UnitItem = CatalogArtifact & { _unit?: number; _unitTotal?: number };
const unitOf = (item: any): { k: number; n: number } | undefined => item?._unitTotal > 1 ? { k: item._unit, n: item._unitTotal } : undefined;
/** Compact labels: a qty-N item becomes N copies tagged with their unit; qty 1 stays as is. Pages only: summaries keep the originals. */
const expandUnits = (items: CatalogArtifact[]): CatalogArtifact[] => items.flatMap(it => {
    const n = parseInt(String(normalizeInventoryData(it.data || it).quantity), 10) || 1;
    return n > 1 ? Array.from({ length: n }, (_, i) => ({ ...it, _unit: i + 1, _unitTotal: n } as UnitItem)) : [it];
});
/** The cutouts one compact label draws: exactly one for a unit copy, else the item's own list (max 3). */
const labelCutouts = (item: any): string[] => getItemCutoutPngs(item, unitOf(item)).slice(0, 3);
/** Canoe labels: all 3 angles of this unit (top view first); missing angles are skipped, never duplicated. */
const canoeCutouts = (item: any): string[] => getItemCutoutPngs(item, unitOf(item), true).slice(0, 3);
/** The canoe label's loaded cutouts: the 1st and 2nd horizontal, the 3rd turned clockwise so it stands vertical. */
async function loadCanoeCutouts(item: any, maxSize: number): Promise<{ dataUrl: string; w: number; h: number }[]> {
    const out: { dataUrl: string; w: number; h: number }[] = [];
    for (const u of canoeCutouts(item)) {
        try {
            let c = await loadCutout(item, u, maxSize);
            if (c && out.length === 2) c = (await rotateCcw(c.dataUrl, true)) ?? c;
            if (c && c.dataUrl && c.w && c.h) out.push({ dataUrl: c.dataUrl, w: c.w, h: c.h });
        } catch (e) {}
    }
    return out;
}

export function getItemCutoutPngs(item: any, unit?: { k: number; n: number }, allAngles = false): string[] {
    if (!item) return [];
    const it = item.data || item;
    const norm = normalizeInventoryData(it);

    const qty = parseInt(norm.quantity || it.quantity || it.Quantity || '1', 10) || 1;

    // Count available still photos to guard against duplicating when only 1 photo exists
    const rawStills = collectAllImages(norm, { dropVideos: true });
    const studioPhotos = getItemImages(item).filter(u => !isPngCutoutUrl(u));
    const totalPhotos = Math.max(rawStills.length, studioPhotos.length);

    // If item only has 1 photo or qty <= 1, strictly return at most 1 cutout (no duplicates!)
    const maxCutouts = (qty > 1 && totalPhotos > 1) ? Math.min(qty, totalPhotos) : 1;

    // shape AND short description: "Squared" + "Table Lamp" must still count as a lamp
    const shapeStr = `${norm.shape || it.Shape || ''} ${norm.shortDescription || ''}`.toLowerCase();
    const typeStr = (norm.generatedType || norm.canonicalType || norm.type || it.Type || '').toLowerCase();
    const descStr = (norm.description || norm.title || it.Title || '').toLowerCase();
    const isLamp = shapeStr.includes('lamp') || shapeStr.includes('lantern') || shapeStr.includes('pendant') || 
                   shapeStr.includes('light') || shapeStr.includes('sconce') || typeStr.includes('lamp') || descStr.includes('lamp');
    const perUnit = photosPerUnit(`${shapeStr} ${typeStr}`, isLamp);

    // Parse spatial_masks angle map
    const spMasks = it.spatial_masks || it.spatialMasks || norm.spatialMasks || norm.spatial_masks;
    let maskMap: Record<string, any> = {};
    if (spMasks) {
        if (typeof spMasks === 'string') {
            try { maskMap = JSON.parse(spMasks) || {}; } catch (e) {}
        } else if (typeof spMasks === 'object' && spMasks) {
            maskMap = spMasks;
        }
    }

    const getAngleCutout = (idx: number): string | null => {
        const entry = maskMap[`angle_${idx}`];
        if (entry) {
            if (Array.isArray(entry) && entry.length > 0) {
                const u = entry[0].cutoutUrl || entry[0].mask || entry[0].pngUrl;
                if (u && typeof u === 'string') return getCleanImageUrl(u) || u;
            } else if (typeof entry === 'string') {
                return getCleanImageUrl(entry) || entry;
            } else if (typeof entry === 'object' && entry) {
                const u = entry.cutoutUrl || entry.mask || entry.pngUrl;
                if (u && typeof u === 'string') return getCleanImageUrl(u) || u;
            }
        }
        return null;
    };

    const resolvedCutouts: string[] = [];
    const seenFileIds = new Set<string>();

    const addCutout = (url?: string | null) => {
        if (!url || typeof url !== 'string') return;
        const clean = getCleanImageUrl(url) || url;
        if (!clean || !/^https?:\/\//i.test(clean) || isHexMapUrl(clean) || isVideoFile(clean)) return;
        const fid = extractFileId(clean) || clean;
        if (seenFileIds.has(fid)) return;
        seenFileIds.add(fid);
        resolvedCutouts.push(clean);
    };

    if (allAngles && perUnit === 3) {
        // Canoe label: this unit's 3 angles, angle_(3(k-1)) .. +2.
        const first = unitPhotoIndex(unit?.k ?? 1, unit?.n ?? 1, totalPhotos, perUnit);
        for (let j = 0; j < 3; j++) addCutout(getAngleCutout(first + j));
        if (resolvedCutouts.length) return resolvedCutouts;
    }

    // Panel sets (spatial_masks.panels, one PNG per panel, panel_num 1..N): label k shows panel k's own cutout.
    const panels: any[] = Array.isArray(maskMap.panels) ? maskMap.panels : [];
    if (unit && panels.length) {
        const p = panels.find(e => Number(e?.panel_num) === unit.k) ?? panels[unit.k - 1];
        const ref = String(p?.mask || p?.fileId || '');
        addCutout(/^https?:\/\//i.test(ref) ? ref : ref ? `https://drive.google.com/uc?export=view&id=${ref}` : null);
        if (resolvedCutouts.length) return resolvedCutouts;
    }

    if (unit) {
        // One label of a qty-N item: this unit's own photo, cutout from spatial_masks, else the index-aligned generated PNG.
        const i = unitPhotoIndex(unit.k, unit.n, totalPhotos, perUnit);
        const gen = it.generated_image_urls ?? it.generatedImageUrls;
        const g = (Array.isArray(gen) ? gen : String(gen ?? '').split(/[,;]/).map(s => s.trim()).filter(Boolean))[i];
        addCutout(getAngleCutout(i) || (typeof g === 'string' && isPngCutoutUrl(g) ? g : null));
        if (resolvedCutouts.length) return resolvedCutouts;
    }

    if (perUnit === 3) {
        // Canoes (2026-11-25): 3 photos per unit, top view first, so unit k is angle_(3(k-1)).
        for (let k = 1; k <= maxCutouts; k++) addCutout(getAngleCutout(unitPhotoIndex(k, qty, totalPhotos, perUnit)));
    } else if (isLamp && totalPhotos >= 2) {
        // Lamps (2026-11-25): photos stored [on, off] per unit, so lights ON is angle_0 (lamp 1) and angle_2 (lamp 2).
        const on1 = getAngleCutout(0), off1 = getAngleCutout(1);
        const on2 = getAngleCutout(2), off2 = getAngleCutout(3);
        addCutout(on1 || off1);
        if (maxCutouts >= 2) addCutout(on2 || off2);
    } else {
        // Non-lamp items: collect distinct angles up to maxCutouts
        for (let idx = 0; idx < 6 && resolvedCutouts.length < maxCutouts; idx++) {
            const c = getAngleCutout(idx);
            if (c) addCutout(c);
        }
    }

    // Fallbacks if spatial_masks didn't yield enough cutouts:
    if (resolvedCutouts.length === 0) {
        const candidates = [
            norm.generatedPngUrl,
            it.generated_png_url,
            it.generatedPngUrl,
            norm.maskUrl,
            it.maskUrl,
            it.mask_url,
            it.cutoutUrl
        ];
        for (const c of candidates) {
            addCutout(c);
            if (resolvedCutouts.length >= maxCutouts) break;
        }
    }

    // Check item.images for transparent PNG cutouts
    if (resolvedCutouts.length < maxCutouts) {
        const imgs = item.images || it.images;
        if (Array.isArray(imgs)) {
            for (const u of imgs) {
                if (typeof u === 'string' && isPngCutoutUrl(u)) {
                    addCutout(u);
                    if (resolvedCutouts.length >= maxCutouts) break;
                }
            }
        }
    }

    // Guard: If only 1 distinct photo exists or maxCutouts === 1, strictly at most 1 cutout
    if (unit) return [resolvedCutouts[unit.k - 1] ?? resolvedCutouts[0]].filter(Boolean);
    if (maxCutouts === 1 && resolvedCutouts.length > 1) {
        return [resolvedCutouts[0]];
    }

    return resolvedCutouts.slice(0, maxCutouts);
}

/**
 * Resolves the primary transparent cutout PNG for backward compatibility.
 */
export function getItemCutoutPng(item: any): string | null {
    const list = getItemCutoutPngs(item);
    return list.length > 0 ? list[0] : null;
}

/**
 * Resolves images for catalogue export:
 * - Clean room studio photos are prioritized as the large HERO image.
 * - Raw uploaded warehouse photos and SVG vectors are STRICTLY EXCLUDED.
 * - For lamps (any shape: tower, squared, cylinder...): photos are stored [on, off] per unit; exported in that order, hero (lights on) first.
 * - For bowls: photo 1 is side view (Hero), photo 2 is top view.
 * - For mirrors/panels: photo 1 is front view lights on (Hero).
 * - Transparent PNG cutouts are placed AFTER studio photos to render as smaller secondary grid images.
 * - Deduplicates by file ID so the same cutout is never rendered twice.
 */
export function getItemImages(item: any): string[] {
    if (!item) return [];

    const norm = normalizeInventoryData(item.data || item);
    const itemDataObj = item.data || item;

    const isClean = (u?: string): u is string => {
        if (!u || typeof u !== 'string') return false;
        if (isHexMapUrl(u)) return false;
        if (isVideoFile(u)) return false;
        if (isSvgUrl(u)) return false;
        return /^https?:\/\//i.test(u);
    };

    // 1. Parse processed_media_urls to get true clean room studio replacements
    let processedMap: Record<string, any> = {};
    const rawProcessed = norm.processedMediaUrls || norm.processed_media_urls || itemDataObj.processed_media_urls || itemDataObj.processedMediaUrls;
    if (rawProcessed) {
        if (typeof rawProcessed === 'object') {
            processedMap = rawProcessed as Record<string, any>;
        } else {
            const str = String(rawProcessed).trim();
            if (str.startsWith('{')) {
                try { processedMap = JSON.parse(str) || {}; } catch (e) {}
            }
        }
    }

    // Set of known raw source warehouse photos that must NOT be exported unless substituted
    const rawSourceStills = new Set<string>();
    const allRaw = collectAllImages(norm, { dropVideos: true });
    for (const r of allRaw) {
        const c = cleanStillUrl(r);
        if (c) rawSourceStills.add(c);
        const fid = extractFileId(r);
        if (fid) rawSourceStills.add(fid);
    }

    // Clean room studio photos collected
    const studioPhotos: string[] = [];
    const seenFileIds = new Set<string>();

    const addStudioPhoto = (u: string) => {
        const c = cleanStillUrl(u);
        if (!c || !isClean(c) || isPngCutoutUrl(c)) return;
        const fid = extractFileId(c) || c;
        if (seenFileIds.has(fid)) return;
        seenFileIds.add(fid);
        studioPhotos.push(c);
    };

    // A) ProcessedMap substitutions: for each source still, if there is a clean room replacement, use the replacement!
    for (const rawUrl of allRaw) {
        const hit = processedMap[rawUrl];
        if (typeof hit === 'string' && isClean(hit)) {
            addStudioPhoto(hit);
        }
    }

    // B) Any other non-metadata value in processedMap that is a clean room photo
    for (const [key, val] of Object.entries(processedMap)) {
        if (key.startsWith('_') || isHexMapUrl(key)) continue;
        if (typeof val === 'string' && isClean(val)) {
            addStudioPhoto(val);
        }
    }

    // 2. Collect transparent PNG cutouts (rendered in smaller secondary grid, never raw warehouse photos)
    const pngCutouts: string[] = [];
    const addPngCutout = (u?: string) => {
        if (!u) return;
        const c = cleanStillUrl(u);
        if (!c || !isClean(c)) return;
        const fid = extractFileId(c) || c;
        if (seenFileIds.has(fid)) return;
        // Strict guard: if this URL is an un-cleaned raw warehouse photo, do NOT treat it as a clean PNG!
        if (rawSourceStills.has(fid) || rawSourceStills.has(c)) {
            return;
        }
        seenFileIds.add(fid);
        pngCutouts.push(c);
    };

    // Add explicit generated cutout PNGs
    addPngCutout(norm.generatedPngUrl);
    addPngCutout(item.generated_png_url);
    addPngCutout(item.generatedPngUrl);
    addPngCutout(itemDataObj.generated_png_url);
    addPngCutout(itemDataObj.generatedPngUrl);
    addPngCutout(norm.maskUrl);
    addPngCutout(item.maskUrl);
    addPngCutout(itemDataObj.mask_url);

    // 3. Normalize ordering of Clean Room Studio Photos based on product shape / type rules:
    // shape AND short description: "Squared" + "Table Lamp" must still count as a lamp
    const shapeStr = `${norm.shape || itemDataObj.Shape || ''} ${norm.shortDescription || ''}`.toLowerCase();
    const typeStr = (norm.generatedType || norm.canonicalType || norm.type || itemDataObj.Type || '').toLowerCase();
    const descStr = (norm.description || norm.title || itemDataObj.Title || '').toLowerCase();

    const isLamp = shapeStr.includes('lamp') || shapeStr.includes('lantern') || shapeStr.includes('pendant') || 
                   shapeStr.includes('light') || shapeStr.includes('sconce') || typeStr.includes('lamp') || descStr.includes('lamp');
    const isBowl = shapeStr.includes('bowl') || shapeStr.includes('sink') || shapeStr.includes('basin') || 
                   shapeStr.includes('vessel') || shapeStr.includes('tray') || shapeStr.includes('plate') || shapeStr.includes('dish') || typeStr.includes('bowl');
    const isMirrorOrPanel = shapeStr.includes('mirror') || shapeStr.includes('panel') || shapeStr.includes('slab') || 
                            shapeStr.includes('wall') || typeStr.includes('mirror') || descStr.includes('mirror');

    let orderedStudioPhotos = [...studioPhotos];

    if (isLamp && orderedStudioPhotos.length >= 2) {
        // Natural order (2026-11-25): photos stored [on, off] per unit, so photo 1 (lights on) is the hero, photo 2 lights off
    } else if (isBowl && orderedStudioPhotos.length >= 2) {
        // Natural order: photo0 side view (Hero), photo1 top view
    } else if (isMirrorOrPanel && orderedStudioPhotos.length >= 2) {
        // Natural order: photo0 front view lights on (Hero)
    }

    // User requirement: Gallery images must show authentic clean room photos only, NO PNG or SVG cutouts in gallery
    if (orderedStudioPhotos.length > 0) {
        return orderedStudioPhotos;
    }

    // Fallback if no clean room photos exist at all
    if (pngCutouts.length > 0) {
        return pngCutouts;
    }

    return [];
}

/**
 * Renders an item in Vertical Portrait mode: Full width title on top, larger hero image,
 * smaller secondary grid, color bubbles, larger axo, and NO retail price.
 */
/**
 * Builds the canonical deterministic title including text quantity, attributes, and metric dimensions,
 * matching exactly across Grid, Portrait, and Compact catalog pages.
 */
export function buildDeterministicTitle(norm: any, itemDataObj: any, includeImperial: boolean = false): string {
    const qtyWord = formatQuantityText(norm.quantity || 1);
    const rawShape = (norm.shape || (itemDataObj ? itemDataObj.Shape : '') || '').trim();
    const cleanType = resolveCleanProductType(norm, itemDataObj, rawShape);

    let shape = rawShape;
    if (!shape && norm.shortDescription && cleanType !== cleanSingleTypeName(norm.shortDescription)) {
        shape = norm.shortDescription.trim();
    }

    const color = (norm.color || (itemDataObj ? itemDataObj.Color : '') || '').trim();
    const material = (norm.material || (itemDataObj ? itemDataObj.Material : '') || 'Mexican Onyx').trim();

    const attrParts = [shape, cleanType, color, material].filter(Boolean);
    if (attrParts.length === 0) {
        attrParts.push('SCULPTURAL FORM');
    }
    const attrStr = Array.from(new Set(attrParts)).join(' · ').replace(/\s+/g, ' ').trim().toUpperCase();

    const dimsMetric = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).join('x') + (norm.lengthCm || norm.widthCm || norm.heightCm ? 'cm' : '');

    let dimsStr = dimsMetric;
    if (includeImperial) {
        const dImp = cmToImperial(norm.lengthCm || norm.length_cm) || (norm.lengthInches ? `${norm.lengthInches}"` : '');
        const wImp = cmToImperial(norm.widthCm || norm.width_cm) || (norm.widthInches ? `${norm.widthInches}"` : '');
        const hImp = cmToImperial(norm.heightCm || norm.height_cm) || (norm.heightInches ? `${norm.heightInches}"` : '');
        const dimsImperial = [dImp, wImp, hImp].filter(Boolean).map(s => s.toUpperCase()).join(' x ');
        if (dimsMetric && dimsImperial) {
            dimsStr = `${dimsMetric} (${dimsImperial})`;
        } else if (dimsImperial) {
            dimsStr = dimsImperial;
        }
    }

    let mainTitleStr = `${qtyWord} • ${attrStr}`;
    if (dimsStr) {
        mainTitleStr += ` • ${dimsStr}`;
    }
    return mainTitleStr;
}

/**
 * A multi-quantity canoe / lamp's photos as captioned cells: canoes one unit per row (top, side, side), lamps on/off pairs,
 * tower lamps up to 3 units a row so the tall photos stay large. Photos past the last unit follow uncaptioned.
 */
/** Units of a multi-quantity canoe / lamp shown per catalog page (2026-12-03): a qty-6 canoe takes 3 pages. */
const UNITS_PER_PAGE = 2;

/** This page's slice of the item's unit photo groups (page is 0-based); null when the item is not grouped. */
function pageUnitGroups(item: CatalogArtifact, page: number): { groups: string[][]; rest: string[]; firstUnit: number } | null {
    const norm = normalizeInventoryData(item.data || item);
    const all = unitPhotoGroups(getItemImages(item).filter(u => !isHexMapUrl(u)), parseInt(String(norm.quantity), 10) || 1, itemPhotosPerUnit(item));
    if (!all) return null;
    const pages = Math.ceil(all.groups.length / UNITS_PER_PAGE);
    const p = Math.min(Math.max(0, page), pages - 1);
    const groups = all.groups.slice(p * UNITS_PER_PAGE, (p + 1) * UNITS_PER_PAGE);
    return { groups, rest: p === pages - 1 ? all.rest : [], firstUnit: p * UNITS_PER_PAGE + 1 };
}

/** How many catalog pages an item takes: one per UNITS_PER_PAGE units when grouped, else one. */
function itemCatalogPages(item: CatalogArtifact): number {
    const norm = normalizeInventoryData(item.data || item);
    const all = unitPhotoGroups(getItemImages(item).filter(u => !isHexMapUrl(u)), parseInt(String(norm.quantity), 10) || 1, itemPhotosPerUnit(item));
    return all ? Math.ceil(all.groups.length / UNITS_PER_PAGE) : 1;
}

/** The header cutouts for a unit page: one per unit on it. Null when the item is not grouped. */
function pageUnitCutouts(item: CatalogArtifact, page: number): string[] | null {
    const g = pageUnitGroups(item, page);
    if (!g) return null;
    const n = parseInt(String(normalizeInventoryData(item.data || item).quantity), 10) || 1;
    return g.groups.flatMap((_, i) => getItemCutoutPngs(item, { k: g.firstUnit + i, n }).slice(0, 1));
}

async function drawUnitPhotoGrid(doc: any, unitGroups: { groups: string[][]; rest: string[]; firstUnit?: number }, perUnit: number, tower: boolean, x: number, y: number, w: number, h: number) {
    const capOf = (j: number) => perUnit === 3 ? (j === 0 ? 'TOP' : 'SIDE') : (j === 0 ? 'LIGHTS ON' : 'LIGHTS OFF');
    const first = unitGroups.firstUnit ?? 1;
    const cells = unitGroups.groups.flatMap((g, u) => g.map((url, j) => ({ url, cap: `UNIT ${first + u} · ${capOf(j)}` })))
        .concat(unitGroups.rest.map(url => ({ url, cap: '' })));
    const cols = perUnit === 3 ? 3 : Math.min(cells.length, tower ? 6 : 4);
    const rows = Math.ceil(cells.length / cols);
    const gap = 3, capH = 5;
    const cellW = (w - (cols - 1) * gap) / cols;
    const cellH = h / rows;
    for (let i = 0; i < cells.length; i++) {
        const gx = x + (i % cols) * (cellW + gap);
        const gy = y + Math.floor(i / cols) * cellH;
        const data = await loadImgData(cells[i].url, 800, false, '#FFFFFF', 4);
        if (data) drawContain(doc, data, gx, gy, cellW, cellH - capH - 1, 1.0);
        if (cells[i].cap) {
            doc.setFontSize(6.5);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(100, 116, 139);
            doc.text(cells[i].cap, gx + cellW / 2, gy + cellH - 2, { align: 'center' });
        }
    }
    return rows;
}

async function drawCatalogHubPagePortrait(
    doc: any, 
    item: CatalogArtifact, 
    M: number, 
    PW: number, 
    PH: number, 
    pageInfo?: { current: number; total: number },
    imageIndex: number = 0,
    linkQr = false,
    /** Which UNITS_PER_PAGE slice of a multi-quantity canoe / lamp this page shows (0-based). */
    unitPage = 0
) {
    const norm = normalizeInventoryData(item.data || item); 
    const codes: Partial<CatalogArtifact['codes']> = item.codes || {};
    const barcode = codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || '—';
    const itemDataObj = item.data || item;
    const fullW = PW - 2 * M;

    // 1. Uploaded quantity, shape, type, color, material, sizes attributes for main title
    const qtyWord = formatQuantityText(norm.quantity || 1);
    const rawShape = (norm.shape || (item.data ? item.data.Shape : '') || '').trim();
    const cleanType = resolveCleanProductType(norm, itemDataObj, rawShape);

    let shape = rawShape;
    if (!shape && norm.shortDescription && cleanType !== cleanSingleTypeName(norm.shortDescription)) {
        shape = norm.shortDescription.trim();
    }

    const color = (norm.color || (item.data ? item.data.Color : '') || '').trim();
    const material = (norm.material || (item.data ? item.data.Material : '') || 'Mexican Onyx').trim();

    const attrParts = [shape, cleanType, color, material].filter(Boolean);
    if (attrParts.length === 0) {
        attrParts.push('SCULPTURAL FORM');
    }
    const attrStr = Array.from(new Set(attrParts)).join(' · ').replace(/\s+/g, ' ').trim().toUpperCase();

    // Metric dimensions: e.g. 30x30x220cm
    const dimsMetric = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).join('x') + (norm.lengthCm || norm.widthCm || norm.heightCm ? 'cm' : '');

    // Full title: TWO • SQUARED · FLOOR LAMP · GALAXY · ONYX • 30x30x220cm
    let mainTitleStr = `${qtyWord} • ${attrStr}`;
    if (dimsMetric) {
        mainTitleStr += ` • ${dimsMetric}`;
    }

    // Classification below main title
    const catAndTypeGrid = getProductCategoryAndType(norm);
    const classificationStr = [catAndTypeGrid.category, catAndTypeGrid.type].filter(Boolean).join('  ›  ').toUpperCase();

    // Resolve cutout PNG(s) to place to the left of the title (multi-cutout if qty matches & lights on)
    const topY = M;
    const cutoutUrls = pageUnitCutouts(item, unitPage) ?? getItemCutoutPngs(item);
    interface LoadedCutout { dataUrl: string; w: number; h: number; }
    const loadedCutouts: LoadedCutout[] = [];
    // Cutouts get their own row left of the codes block (48 mm), the title then runs full width below
    const maxCutoutH = 24;
    const cutoutGap = 3;
    // Color bubbles sit right of the cutouts in the same row (about 34 mm with their names)
    const headerColors = getItemExtractedColors(norm, itemDataObj);
    const cutoutRowW = PW - 2 * M - 48 - 4 - (headerColors.length ? 34 : 0);
    const maxEachCutoutW = Math.min(48, (cutoutRowW - (cutoutUrls.length - 1) * cutoutGap) / Math.max(1, cutoutUrls.length));

    for (const cUrl of cutoutUrls) {
        try {
            const cData = await loadCutout(item, cUrl, 400);
            if (cData && cData.dataUrl && cData.w && cData.h) {
                const aspect = cData.w / cData.h;
                const boxAspect = maxEachCutoutW / maxCutoutH;
                let cw: number, ch: number;
                if (aspect > boxAspect) {
                    cw = maxEachCutoutW;
                    ch = maxEachCutoutW / aspect;
                } else {
                    ch = maxCutoutH;
                    cw = maxCutoutH * aspect;
                }
                loadedCutouts.push({ dataUrl: cData.dataUrl, w: cw, h: ch });
            }
        } catch (e) {
            console.warn('[pdfExport] Failed to load cutout PNG for title:', e);
        }
    }

    const totalCutoutsW = loadedCutouts.reduce((sum, c, idx) => sum + c.w + (idx > 0 ? cutoutGap : 0), 0);
    const maxCutoutActualH = loadedCutouts.reduce((max, c) => Math.max(max, c.h), 0);

    // Top Right Corner Block: Barcode + Small QR Code (same height as barcode) + TagID/Retail/Acq matching width
    // The QR carries the tag-page URL (33x33 modules + quiet zone); at 12 mm each module is
    // ~0.32 mm, which fast phone scans read reliably (8 mm, 0.22 mm modules, did not).
    const qrSize = 12.0;
    const barH = qrSize;
    const codeGap = 2.0;
    const barW = 48.0 - codeGap - qrSize;
    const totalCodesW = barW + codeGap + qrSize; // 48.0mm
    const rightEdge = PW - M;
    const blockX = rightEdge - totalCodesW;
    const barX = blockX;
    const qrX = blockX + barW + codeGap;

    let qrDataUrl = '';
    try {
        qrDataUrl = await tagQrDataUrl(linkQr ? tagPageUrl(barcode) : barcode.replace(/\s+/g, ''), getVendorColor(barcode));
    } catch (e) {}

    let barDataUrl = '';
    try {
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 30, lineColor: '#141414' });
        barDataUrl = canvas.toDataURL('image/png');
    } catch (e) {}

    if (barDataUrl) {
        doc.addImage(barDataUrl, 'PNG', barX, topY, barW, barH);
    }

    if (qrDataUrl) {
        doc.addImage(qrDataUrl, 'PNG', qrX, topY, qrSize, qrSize);
    }

    // TAGID + Retail + Acquisition Code line: EXACT same width as [ Barcode ] [ QR ]
    const tagTextY = topY + barH + 3.2;
    drawFormattedTagCode(doc, codes, blockX, tagTextY, 9, false, itemDataObj, totalCodesW);
    // Clicking the barcode, QR or tag id opens the item's public viewer page (?tagid=)
    if (barcode && barcode !== '—') doc.link(blockX, topY, totalCodesW, tagTextY + 1.5 - topY, { url: tagPageUrl(barcode) });

    // Row 1: cutouts (left) beside the codes block; the title starts below that row. No cutouts: title beside the codes.
    const hasCutouts = loadedCutouts.length > 0 && totalCutoutsW > 0;
    const cutoutRowH = Math.max(maxCutoutActualH, tagTextY + 2.0 - topY);
    if (hasCutouts) {
        let currCutX = M;
        for (const c of loadedCutouts) {
            doc.addImage(c.dataUrl, 'PNG', currCutX, topY + (cutoutRowH - c.h) / 2, c.w, c.h);
            currCutX += c.w + cutoutGap;
        }
        if (headerColors.length) {
            const nb = Math.min(4, headerColors.length);
            drawVerticalColorBubbles(doc, headerColors, M + totalCutoutsW + 5, topY + Math.max(0, (cutoutRowH - nb * 3.6) / 2), 4);
        }
    }
    const titleTop = hasCutouts ? topY + cutoutRowH + 4 : topY;
    const titleX = M;
    const titleW = hasCutouts ? fullW : blockX - titleX - 4.0;

    // 2. Main Title, Shopify Subtitle, and Classification
    const shopifySubTitle = getShopifyTitleSubtitle(norm, itemDataObj, mainTitleStr);

    // Line steps sized to the fonts (12.5-13 pt is ~4.6 mm tall): the old 4.3 mm steps made lines collide
    doc.setFontSize(12.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const splitTitle = doc.splitTextToSize(mainTitleStr, titleW);
    doc.text(splitTitle, titleX, titleTop + 4.5, { lineHeightFactor: 1.2 });

    let currTitleY = titleTop + 4.5 + (splitTitle.length - 1) * 12.5 * 0.3528 * 1.2;

    // Shopify Title as Subtitle directly under deterministic title
    if (shopifySubTitle) {
        currTitleY += 5.2;
        doc.setFontSize(9.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(51, 65, 85);
        const splitShopify = doc.splitTextToSize(shopifySubTitle, titleW);
        doc.text(splitShopify, titleX, currTitleY, { lineHeightFactor: 1.2 });
        currTitleY += (splitShopify.length - 1) * 9.5 * 0.3528 * 1.2;
    }

    // Classification line (wrapped: it used to run off the page edge)
    if (classificationStr) {
        currTitleY += 4.6;
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(100, 116, 139);
        const splitClass = doc.splitTextToSize(classificationStr, titleW);
        doc.text(splitClass, titleX, currTitleY, { lineHeightFactor: 1.2 });
        currTitleY += (splitClass.length - 1) * 8 * 0.3528 * 1.2;
    }

    // Book 826 character_ai: the item's saved visual fingerprint (2 to 5 words, e.g. "honey bands, milky top")
    const characterAi = String(norm.character_ai || itemDataObj.character_ai || '').trim();
    if (characterAi) {
        currTitleY += 4.8;
        doc.setFontSize(9);
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(51, 65, 85);
        const splitChar = doc.splitTextToSize(characterAi.charAt(0).toUpperCase() + characterAi.slice(1), titleW);
        doc.text(splitChar, titleX, currTitleY, { lineHeightFactor: 1.2 });
        currTitleY += (splitChar.length - 1) * 9 * 0.3528 * 1.2;
    }

    // Color glass bubble indicators stacked vertically under the classification subtitle
    // Without cutouts the bubbles stay under the titles
    let afterBubblesY = currTitleY + 2.0;
    if (headerColors.length > 0 && !hasCutouts) {
        afterBubblesY = drawVerticalColorBubbles(doc, headerColors, titleX, currTitleY + 2.0, 4);
    }

    let subY = afterBubblesY + 1.5;

    // Body text full width under the titles (2026-12-03), capped so the photos keep the page
    const bodyHtml = normalizeBrandTerms(item.data?.marketing_description || item.data?.generatedDescription || item.data?.generated_description || '');
    // The item's stone color bar, full width, separates the titles from the body
    const bandY = Math.max(subY, tagTextY + 2.0) + 1.5;
    drawStoneBand(doc, norm, itemDataObj, M, bandY, fullW, 2.4, 'horizontal');
    const titlesEndY = bandY + 2.4;
    const bodyEndY = bodyHtml ? renderStyledMarketingHtml(doc, bodyHtml, M, titlesEndY + 5, fullW, PW > PH ? 18 : 26) : 0;
    const headerBottomY = Math.max(titlesEndY, bodyEndY - 2);

    // 4. Content Zone
    const contentY = headerBottomY + 3.5;
    const contentH = PH - 78 - contentY; // axo top at PH - 74, sizes panel ends PH - 19, footer rule PH - 16
    const imgs = getItemImages(item).filter(u => !isHexMapUrl(u));
    // Multi-quantity canoes (3 photos a unit) and lamps (on / off a unit) show every unit's group on this one page
    const perUnit = itemPhotosPerUnit(item);
    const unitGroups = pageUnitGroups(item, unitPage);

    const shopifyOrInvoiceTitle = normalizeBrandTerms(
        itemDataObj.shopifyTitle || 
        itemDataObj.shopify_title || 
        itemDataObj.invoiceTitle || 
        itemDataObj.invoice_title || 
        itemDataObj.title || 
        itemDataObj.generatedTitle || 
        itemDataObj.generated_title || 
        itemDataObj.detailed_description || 
        itemDataObj.description || 
        norm.description || 
        ''
    ).replace(/\s+/g, ' ').trim().toUpperCase();

    if (imgs.length === 0) {
        try {
            const heroAxo = await getAdvancedAxoDataUrl(norm, itemDataObj);
            if (heroAxo) {
                const axoSize = Math.min(fullW * 0.75, contentH * 0.5, 95);
                doc.addImage(heroAxo, heroAxo.startsWith('data:image/png') ? 'PNG' : 'JPEG', M + (fullW - axoSize) / 2, contentY + 2, axoSize, axoSize);
            }
        } catch (e) {}

    } else if (imgs.length === 1) {
        const imgBoxH = contentH;
        const currentImgUrl = imgs[0];
        const imgData = await loadImgData(currentImgUrl, 800, false, '#FFFFFF', 6);
        if (imgData) {
            drawContain(doc, imgData, M, contentY, fullW, imgBoxH, 1.0);
        }
    } else if (unitGroups) {
        await drawUnitPhotoGrid(doc, unitGroups, perUnit, isTowerLamp(norm, itemDataObj, cleanType), M, contentY, fullW, contentH);
    } else {
        // Multiple clean room images: FIRST IMAGE LARGER, SECONDARY IMAGES & PNGS SMALLER GRID
        const heroH = contentH * 0.62;
        const heroImgData = await loadImgData(imgs[0], 800, false, '#FFFFFF', 6);
        if (heroImgData) {
            drawContain(doc, heroImgData, M, contentY, fullW, heroH, 1.0);
        }

        const secY = contentY + heroH + 2.5;
        const secH = contentH * 0.34;
        // Up to 8 secondary photos, 4 a row (a single lamp can carry several)
        const secImgs = imgs.slice(1, 9);
        const gap = 3;
        const secCols = Math.min(secImgs.length, 4);
        const secRows = Math.ceil(secImgs.length / 4);
        const colW = (fullW - (secCols - 1) * gap) / secCols;
        const rowH = (secH - (secRows - 1) * gap) / secRows;

        for (let idx = 0; idx < secImgs.length; idx++) {
            const secData = await loadImgData(secImgs[idx], 800, false, '#FFFFFF', 4);
            const gx = M + (idx % 4) * (colW + gap);
            const gy = secY + Math.floor(idx / 4) * (rowH + gap);
            if (secData) {
                drawContain(doc, secData, gx, gy, colW, rowH, 0.96);
                doc.setDrawColor(241, 245, 249);
                doc.setLineWidth(0.2);
                doc.roundedRect(gx, gy, colW, rowH, 1, 1, 'S');
            }
        }

    }

    // 5. Advanced Axonometric icon & Horizontal Dimensions Panel at bottom
    const iconSize = 44;
    const bottomY = PH - 68;
    const axoX = M + (fullW - iconSize) / 2;
    
    try {
        const smallAxoUrl = await getAdvancedAxoDataUrl(norm, item.data || item);
        if (smallAxoUrl) {
            doc.addImage(smallAxoUrl, smallAxoUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG', axoX, bottomY - 6, iconSize, iconSize);
        }
    } catch (e) {}

    const wImp = cmToImperial(norm.widthCm) || toImp(norm.widthCm, 'in') || '—';
    const hImp = cmToImperial(norm.heightCm) || toImp(norm.heightCm, 'in') || '—';
    const dImp = cmToImperial(norm.lengthCm) || toImp(norm.lengthCm, 'in') || '—';
    const wtImp = toImp(norm.weightKg, 'lbs') || '—';
    const ovImp = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).map(v => toImp(v, 'in')).join(' x ') || '—';

    // Horizontal imperial sizes panel underneath the Axo
    const specCols = [
        { label: 'WIDTH', val: wImp },
        { label: 'HEIGHT', val: hImp },
        { label: 'DEPTH', val: dImp },
        { label: 'WEIGHT', val: wtImp },
    ];
    const colGap = 3.5;
    const cellW = (fullW - (specCols.length - 1) * colGap) / specCols.length;
    const cellH = 8.5;
    const sizesY = bottomY - 6 + iconSize + 2.5;

    specCols.forEach((col, idx) => {
        const cx = M + idx * (cellW + colGap);
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(cx, sizesY, cellW, cellH, 0.8, 0.8, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.18);
        doc.roundedRect(cx, sizesY, cellW, cellH, 0.8, 0.8, 'S');

        doc.setFontSize(6.2);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(100, 116, 139);
        doc.text(col.label, cx + cellW / 2, sizesY + 3.0, { align: 'center' });

        doc.setFontSize(7.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(col.val, cx + cellW / 2, sizesY + 6.8, { align: 'center' });
    });

    // Overall line eliminated per design guidelines
}

/**
 * Draws vertically stacked imperial sizes card (WIDTH, HEIGHT, DEPTH, WEIGHT)
 * designed with Apple HIG precision to sit next to the Axo in the bottom carousel.
 * Redundant 'OVERALL' text eliminated.
 */
/** Width, height, depth and weight in one row of four cells inside a single card (Season Catalog bottom strip). */
function drawHorizontalImperialSizesCard(doc: any, norm: any, x: number, y: number, w: number, h: number) {
    const cols = [
        { label: 'WIDTH', val: cmToImperial(norm.widthCm) || toImp(norm.widthCm, 'in') || '—' },
        { label: 'HEIGHT', val: cmToImperial(norm.heightCm) || toImp(norm.heightCm, 'in') || '—' },
        { label: 'DEPTH', val: cmToImperial(norm.lengthCm) || toImp(norm.lengthCm, 'in') || '—' },
        { label: 'WEIGHT', val: toImp(norm.weightKg, 'lbs') || '—' },
    ];
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, y, w, h, 1.2, 1.2, 'S');
    const cellW = w / cols.length;
    cols.forEach((c, i) => {
        const cx = x + i * cellW;
        if (i > 0) doc.line(cx, y + 5, cx, y + h - 5);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text(c.label, cx + cellW / 2, y + h / 2 - 2.5, { align: 'center' });
        doc.setFontSize(12);
        doc.setTextColor(15, 23, 42);
        doc.text(c.val, cx + cellW / 2, y + h / 2 + 5, { align: 'center' });
    });
}

function drawVerticalImperialSizesCard(
    doc: any,
    norm: any,
    x: number,
    y: number,
    w: number,
    h: number
) {
    const wImp = cmToImperial(norm.widthCm) || toImp(norm.widthCm, 'in') || '—';
    const hImp = cmToImperial(norm.heightCm) || toImp(norm.heightCm, 'in') || '—';
    const dImp = cmToImperial(norm.lengthCm) || toImp(norm.lengthCm, 'in') || '—';
    const wtImp = toImp(norm.weightKg, 'lbs') || '—';

    // Outer card container
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, w, h, 1.0, 1.0, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, y, w, h, 1.0, 1.0, 'S');

    const specs = [
        { label: 'WIDTH', val: wImp },
        { label: 'HEIGHT', val: hImp },
        { label: 'DEPTH', val: dImp },
        { label: 'WEIGHT', val: wtImp },
    ];

    const rowH = h / specs.length;

    specs.forEach((spec, idx) => {
        const rowY = y + idx * rowH;

        // Subtle row hairline divider between rows
        if (idx > 0) {
            doc.setDrawColor(241, 245, 249);
            doc.setLineWidth(0.18);
            doc.line(x + 2, rowY, x + w - 2, rowY);
        }

        // Label on left
        doc.setFontSize(5.2);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(100, 116, 139);
        doc.text(spec.label, x + 3.0, rowY + rowH / 2 + 1.2);

        // Value on right
        doc.setFontSize(6.8);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(spec.val, x + w - 3.0, rowY + rowH / 2 + 1.2, { align: 'right' });
    });
}

/**
 * Detects whether an item is a tower lamp / floor lamp with tall monolithic form factor.
 */
function isTowerLamp(norm: any, itemDataObj: any, cleanType?: string): boolean {
    const text = [
        cleanType || '',
        norm?.shortDescription || '',
        itemDataObj?.short_description || '',
        itemDataObj?.shortDescription || '',
        norm?.type || '',
        itemDataObj?.type || '',
        itemDataObj?.Type || '',
        norm?.canonicalType || '',
        norm?.generatedType || '',
        itemDataObj?.generated_type || '',
        itemDataObj?.generatedType || '',
        norm?.shape || '',
        itemDataObj?.Shape || ''
    ].join(' ').toLowerCase();

    return text.includes('tower lamp') || 
           text.includes('floor lamp') || 
           text.includes('lampara torre') || 
           text.includes('lampara de torre') || 
           text.includes('lamp tower') || 
           text.includes('pillar') ||
           cleanType === 'TOWER LAMP' || 
           cleanType === 'FLOOR LAMP';
}

/**
 * Renders an item in Horizontal Landscape mode: Full width title on top, multiple clean room images
 * with hero larger on top and secondary grid below, color bubbles, larger axo, and NO retail price.
 */
async function drawCatalogHubPageLandscapeGrid(
    doc: any, 
    item: CatalogArtifact, 
    M: number, 
    PW: number, 
    PH: number, 
    pageInfo?: { current: number; total: number },
    /** Season Catalog page: the QR opens the public tag page (elsewhere it carries the bare tag id), photos at equal
     *  size and a bottom strip with the sizes and the axo in separate cards. */
    season = false,
    /** Which UNITS_PER_PAGE slice of a multi-quantity canoe / lamp this page shows (0-based). */
    unitPage = 0
) {
    const norm = normalizeInventoryData(item.data || item); 
    const codes: Partial<CatalogArtifact['codes']> = item.codes || {};
    const barcode = codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || '—';
    const itemDataObj = item.data || item;
    const fullW = PW - 2 * M;

    // 1. Uploaded quantity, shape, type, color, material, sizes attributes for main title
    const qtyWord = formatQuantityText(norm.quantity || 1);
    const rawShape = (norm.shape || (item.data ? item.data.Shape : '') || '').trim();
    const cleanType = resolveCleanProductType(norm, itemDataObj, rawShape);

    let shape = rawShape;
    if (!shape && norm.shortDescription && cleanType !== cleanSingleTypeName(norm.shortDescription)) {
        shape = norm.shortDescription.trim();
    }

    const color = (norm.color || (item.data ? item.data.Color : '') || '').trim();
    const material = (norm.material || (item.data ? item.data.Material : '') || 'Mexican Onyx').trim();

    const attrParts = [shape, cleanType, color, material].filter(Boolean);
    if (attrParts.length === 0) {
        attrParts.push('SCULPTURAL FORM');
    }
    const attrStr = Array.from(new Set(attrParts)).join(' · ').replace(/\s+/g, ' ').trim().toUpperCase();

    // Metric dimensions: e.g. 30x30x220cm
    const dimsMetric = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).join('x') + (norm.lengthCm || norm.widthCm || norm.heightCm ? 'cm' : '');

    // Full title: TWO • SQUARED · FLOOR LAMP · GALAXY · ONYX • 30x30x220cm
    let mainTitleStr = `${qtyWord} • ${attrStr}`;
    if (dimsMetric) {
        mainTitleStr += ` • ${dimsMetric}`;
    }

    // Classification below main title
    const catAndTypeGrid = getProductCategoryAndType(norm);
    const classificationStr = [catAndTypeGrid.category, catAndTypeGrid.type].filter(Boolean).join('  ›  ').toUpperCase();

    // Resolve cutout PNG(s) to place to the left of the title (multi-cutout if qty matches & lights on)
    const topY = M;
    const cutoutUrls = pageUnitCutouts(item, unitPage) ?? getItemCutoutPngs(item);
    interface LoadedCutout { dataUrl: string; w: number; h: number; }
    const loadedCutouts: LoadedCutout[] = [];
    // Cutouts get their own row left of the codes block (48 mm), the title then runs full width below
    const maxCutoutH = 24;
    const cutoutGap = 3;
    // Color bubbles sit right of the cutouts in the same row (about 34 mm with their names)
    const headerColors = getItemExtractedColors(norm, itemDataObj);
    const cutoutRowW = PW - 2 * M - 48 - 4 - (headerColors.length ? 34 : 0);
    const maxEachCutoutW = Math.min(48, (cutoutRowW - (cutoutUrls.length - 1) * cutoutGap) / Math.max(1, cutoutUrls.length));

    for (const cUrl of cutoutUrls) {
        try {
            const cData = await loadCutout(item, cUrl, 400);
            if (cData && cData.dataUrl && cData.w && cData.h) {
                const aspect = cData.w / cData.h;
                const boxAspect = maxEachCutoutW / maxCutoutH;
                let cw: number, ch: number;
                if (aspect > boxAspect) {
                    cw = maxEachCutoutW;
                    ch = maxEachCutoutW / aspect;
                } else {
                    ch = maxCutoutH;
                    cw = maxCutoutH * aspect;
                }
                loadedCutouts.push({ dataUrl: cData.dataUrl, w: cw, h: ch });
            }
        } catch (e) {
            console.warn('[pdfExport] Failed to load cutout PNG for title:', e);
        }
    }

    const totalCutoutsW = loadedCutouts.reduce((sum, c, idx) => sum + c.w + (idx > 0 ? cutoutGap : 0), 0);
    const maxCutoutActualH = loadedCutouts.reduce((max, c) => Math.max(max, c.h), 0);

    // Top Right Corner Block: Barcode + Small QR Code (same height as barcode) + TagID/Retail/Acq matching width
    // The QR carries the tag-page URL (33x33 modules + quiet zone); at 12 mm each module is
    // ~0.32 mm, which fast phone scans read reliably (8 mm, 0.22 mm modules, did not).
    const qrSize = 12.0;
    const barH = qrSize;
    const codeGap = 2.0;
    const barW = 48.0 - codeGap - qrSize;
    const totalCodesW = barW + codeGap + qrSize; // 48.0mm
    const rightEdge = PW - M;
    const blockX = rightEdge - totalCodesW;
    const barX = blockX;
    const qrX = blockX + barW + codeGap;

    let qrDataUrl = '';
    try {
        qrDataUrl = await tagQrDataUrl(season ? tagPageUrl(barcode) : barcode.replace(/\s+/g, ''), getVendorColor(barcode));
    } catch (e) {}

    let barDataUrl = '';
    try {
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 30, lineColor: '#141414' });
        barDataUrl = canvas.toDataURL('image/png');
    } catch (e) {}

    if (barDataUrl) {
        doc.addImage(barDataUrl, 'PNG', barX, topY, barW, barH);
    }

    if (qrDataUrl) {
        doc.addImage(qrDataUrl, 'PNG', qrX, topY, qrSize, qrSize);
    }

    // TAGID + Retail + Acquisition Code line: EXACT same width as [ Barcode ] [ QR ]
    const tagTextY = topY + barH + 3.2;
    drawFormattedTagCode(doc, codes, blockX, tagTextY, 9, false, itemDataObj, totalCodesW);
    // Clicking the barcode, QR or tag id opens the item's public viewer page (?tagid=)
    if (barcode && barcode !== '—') doc.link(blockX, topY, totalCodesW, tagTextY + 1.5 - topY, { url: tagPageUrl(barcode) });

    // Row 1: cutouts (left) beside the codes block; the title starts below that row. No cutouts: title beside the codes.
    const hasCutouts = loadedCutouts.length > 0 && totalCutoutsW > 0;
    const cutoutRowH = Math.max(maxCutoutActualH, tagTextY + 2.0 - topY);
    if (hasCutouts) {
        let currCutX = M;
        for (const c of loadedCutouts) {
            doc.addImage(c.dataUrl, 'PNG', currCutX, topY + (cutoutRowH - c.h) / 2, c.w, c.h);
            currCutX += c.w + cutoutGap;
        }
        if (headerColors.length) {
            const nb = Math.min(4, headerColors.length);
            drawVerticalColorBubbles(doc, headerColors, M + totalCutoutsW + 5, topY + Math.max(0, (cutoutRowH - nb * 3.6) / 2), 4);
        }
    }
    const titleTop = hasCutouts ? topY + cutoutRowH + 4 : topY;
    const titleX = M;
    const titleW = hasCutouts ? fullW : blockX - titleX - 4.0;

    // 2. Main Title, Shopify Subtitle, and Classification
    const shopifySubTitle = getShopifyTitleSubtitle(norm, itemDataObj, mainTitleStr);

    // Line steps sized to the fonts (12.5-13 pt is ~4.6 mm tall): the old 4.3 mm steps made lines collide
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const splitTitle = doc.splitTextToSize(mainTitleStr, titleW);
    doc.text(splitTitle, titleX, titleTop + 4.5, { lineHeightFactor: 1.2 });

    let currTitleY = titleTop + 4.5 + (splitTitle.length - 1) * 13 * 0.3528 * 1.2;

    // Shopify Title as Subtitle directly under deterministic title
    if (shopifySubTitle) {
        currTitleY += 5.2;
        doc.setFontSize(9.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(51, 65, 85);
        const splitShopify = doc.splitTextToSize(shopifySubTitle, titleW);
        doc.text(splitShopify, titleX, currTitleY, { lineHeightFactor: 1.2 });
        currTitleY += (splitShopify.length - 1) * 9.5 * 0.3528 * 1.2;
    }

    // Classification line (wrapped: it used to run off the page edge)
    if (classificationStr) {
        currTitleY += 4.6;
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(100, 116, 139);
        const splitClass = doc.splitTextToSize(classificationStr, titleW);
        doc.text(splitClass, titleX, currTitleY, { lineHeightFactor: 1.2 });
        currTitleY += (splitClass.length - 1) * 8 * 0.3528 * 1.2;
    }

    // Book 826 character_ai: the item's saved visual fingerprint (2 to 5 words, e.g. "honey bands, milky top")
    const characterAi = String(norm.character_ai || itemDataObj.character_ai || '').trim();
    if (characterAi) {
        currTitleY += 4.8;
        doc.setFontSize(9);
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(51, 65, 85);
        const splitChar = doc.splitTextToSize(characterAi.charAt(0).toUpperCase() + characterAi.slice(1), titleW);
        doc.text(splitChar, titleX, currTitleY, { lineHeightFactor: 1.2 });
        currTitleY += (splitChar.length - 1) * 9 * 0.3528 * 1.2;
    }

    // Color glass bubble indicators stacked vertically under the classification subtitle
    // Without cutouts the bubbles stay under the titles
    let afterBubblesY = currTitleY + 2.0;
    if (headerColors.length > 0 && !hasCutouts) {
        afterBubblesY = drawVerticalColorBubbles(doc, headerColors, titleX, currTitleY + 2.0, 4);
    }

    let subY = afterBubblesY + 1.5;

    // Body text full width under the titles (2026-12-03), capped so the photos keep the page
    const bodyHtml = normalizeBrandTerms(item.data?.marketing_description || item.data?.generatedDescription || item.data?.generated_description || '');
    // The item's stone color bar, full width, separates the titles from the body
    const bandY = Math.max(subY, tagTextY + 2.0) + 1.5;
    drawStoneBand(doc, norm, itemDataObj, M, bandY, fullW, 2.4, 'horizontal');
    const titlesEndY = bandY + 2.4;
    const bodyEndY = bodyHtml ? renderStyledMarketingHtml(doc, bodyHtml, M, titlesEndY + 5, fullW, PW > PH ? 18 : 26) : 0;
    const headerBottomY = Math.max(titlesEndY, bodyEndY - 2);

    // 4. Content Area: Dynamic Image Grid
    // Rules:
    // - Single-image items: third size gallery completely hidden, single image shown larger (full contentH), Axo falls to medium size space under description (no double axo).
    // - Tower lamps with two portrait images as main image: third size gallery hidden, two portrait images shown larger side-by-side (full contentH), Axo falls to medium size panel under description.
    // - Multi-image items: 3-tier dynamic grid with bottom carousel.
    const contentY = headerBottomY + 3.5;
    const contentH = PH - 19 - contentY; // stop above the footer rule at PH - 16
    const imgs = getItemImages(item).filter(u => !isHexMapUrl(u));
    const isTower = isTowerLamp(norm, itemDataObj, cleanType);
    const perUnit = itemPhotosPerUnit(item);
    const unitGroups = pageUnitGroups(item, unitPage);

    const isSingleImg = imgs.length <= 1;
    const isTowerTwoImg = isTower && (imgs.length === 2 || imgs.length === 3);
    const hideBottomCarousel = isSingleImg || isTowerTwoImg;

    if (season) {
        // =========================================================================
        // SEASON: photos at equal size full width; below, the sizes card and the axo card side by side, apart
        // =========================================================================
        const stripH = 30, stripGap = 6;
        const photosH = contentH - stripH - stripGap;
        if (unitGroups) {
            await drawUnitPhotoGrid(doc, unitGroups, perUnit, isTower, M, contentY, fullW, photosH);
        } else if (imgs.length > 0) {
            // One row up to 4 photos (a single bowl's 3 views), two rows past that, at most 8
            const shown = imgs.slice(0, 8);
            const cols = shown.length <= 4 ? shown.length : Math.ceil(shown.length / 2);
            const rows = Math.ceil(shown.length / cols);
            const gap = 6;
            const cellW = (fullW - (cols - 1) * gap) / cols;
            const cellH = (photosH - (rows - 1) * gap) / rows;
            for (let i = 0; i < shown.length; i++) {
                const data = await loadImgData(shown[i], 800, false, '#FFFFFF', 4);
                if (data) drawContain(doc, data, M + (i % cols) * (cellW + gap), contentY + Math.floor(i / cols) * (cellH + gap), cellW, cellH, 1.0);
            }
        } else {
            try {
                const heroAxo = await getAdvancedAxoDataUrl(norm, itemDataObj);
                if (heroAxo) drawAxoContain(doc, heroAxo, M, contentY, fullW, photosH, 0.8);
            } catch (e) {}
        }

        const stripY = contentY + contentH - stripH;
        const axoW = 64;
        const sizesW = fullW - axoW - 10;
        drawHorizontalImperialSizesCard(doc, norm, M, stripY, sizesW, stripH);
        const axoX = M + sizesW + 10;
        let axoDataUrl: string | null = null;
        try { axoDataUrl = await getAdvancedAxoDataUrl(norm, itemDataObj); } catch (e) {}
        if (axoDataUrl && imgs.length > 0) drawAxoContain(doc, axoDataUrl, axoX, stripY, axoW, stripH, 0.92);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        doc.roundedRect(axoX, stripY, axoW, stripH, 1.2, 1.2, 'S');
        return;
    }

    if (unitGroups) {
        // =========================================================================
        // CASE U: Multi-quantity canoe / lamp: every unit's photo group left, description + axo + sizes right
        // =========================================================================
        const rightW = 70;
        const gridW = fullW - rightW - 6;
        const rightX = M + gridW + 6;
        await drawUnitPhotoGrid(doc, unitGroups, perUnit, isTower, M, contentY, gridW, contentH);

        const midY = contentY;
        const midH = contentH;
        let axoDataUrl: string | null = null;
        try { axoDataUrl = await getAdvancedAxoDataUrl(norm, itemDataObj); } catch (e) {}
        const axoH = midH * 0.55;
        if (axoDataUrl) drawAxoContain(doc, axoDataUrl, rightX, midY, rightW, axoH, 0.94);
        doc.setDrawColor(241, 245, 249);
        doc.setLineWidth(0.2);
        doc.roundedRect(rightX, midY, rightW, axoH, 1, 1, 'S');
        drawVerticalImperialSizesCard(doc, norm, rightX, midY + axoH + 3, rightW, midH - axoH - 3);
    } else if (hideBottomCarousel) {
        // =========================================================================
        // CASE A: Single Image or Tower Lamp 2-Portrait Main Images (No Bottom Carousel)
        // =========================================================================
        const leftW = isTowerTwoImg ? 162 : 158;
        const rightX = M + leftW + 8;
        const rightW = fullW - leftW - 8;

        // LEFT SECTION: Large Hero Image(s) occupying FULL content height
        if (isTowerTwoImg && imgs.length >= 2) {
            // Two large portrait images side by side
            const largeGap = 4.0;
            const eachLargeW = (leftW - largeGap) / 2;
            for (let i = 0; i < 2; i++) {
                const lx = M + i * (eachLargeW + largeGap);
                const lData = await loadImgData(imgs[i], 800, false, '#FFFFFF', 6);
                if (lData) {
                    drawContain(doc, lData, lx, contentY, eachLargeW, contentH, 0.98);
                    doc.setDrawColor(241, 245, 249);
                    doc.setLineWidth(0.2);
                    doc.roundedRect(lx, contentY, eachLargeW, contentH, 1, 1, 'S');
                }
            }
        } else if (imgs.length === 1) {
            // Single image shown significantly larger (full content height)
            const heroData = await loadImgData(imgs[0], 800, false, '#FFFFFF', 6);
            if (heroData) {
                drawContain(doc, heroData, M, contentY, leftW, contentH, 0.98);
                doc.setDrawColor(241, 245, 249);
                doc.setLineWidth(0.2);
                doc.roundedRect(M, contentY, leftW, contentH, 1, 1, 'S');
            }
        } else {
            // Fallback for 0 images: hero wireframe strictly aspect-contained
            try {
                const heroAxo = await getAdvancedAxoDataUrl(norm, item.data || item);
                if (heroAxo) {
                    drawAxoContain(doc, heroAxo, M, contentY, leftW, contentH, 0.88);
                }
            } catch (e) {}
        }

        // RIGHT SECTION: Axo & Vertical Imperial Sizes (body text now runs under the titles)
        const midY = contentY;
        const midH = contentH;

        let axoDataUrl: string | null = null;
        try {
            axoDataUrl = await getAdvancedAxoDataUrl(norm, itemDataObj);
        } catch (e) {}

        if (isTowerTwoImg && imgs.length === 3) {
            // Tower lamp with 3 images: 3rd image is 1st medium panel, Axo is 2nd medium panel
            const medGap = 3.5;
            const eachMedW = (rightW - medGap) / 2;
            const mData = await loadImgData(imgs[2], 800, false, '#FFFFFF', 5);
            if (mData) {
                drawContain(doc, mData, rightX, midY, eachMedW, midH, 0.98);
                doc.setDrawColor(241, 245, 249);
                doc.setLineWidth(0.2);
                doc.roundedRect(rightX, midY, eachMedW, midH, 1, 1, 'S');
            }

            const axoX = rightX + eachMedW + medGap;
            const axoCardH = Math.min(midH * 0.58, 48);
            if (axoDataUrl) {
                drawAxoContain(doc, axoDataUrl, axoX, midY, eachMedW, axoCardH, 0.94);
            }
            doc.setDrawColor(241, 245, 249);
            doc.setLineWidth(0.2);
            doc.roundedRect(axoX, midY, eachMedW, axoCardH, 1, 1, 'S');

            const sizesY = midY + axoCardH + 3.0;
            const sizesH = midH - axoCardH - 3.0;
            drawVerticalImperialSizesCard(doc, norm, axoX, sizesY, eachMedW, sizesH);
        } else {
            // Single image or Tower lamp with 2 images: Axo element falls to medium panel side-by-side with Imperial Sizes
            const gap = 4.0;
            const cardH = Math.min(midH, 68);
            const axoW = (rightW - gap) * 0.52;
            const sizesW = rightW - gap - axoW;

            if (axoDataUrl) {
                drawAxoContain(doc, axoDataUrl, rightX, midY, axoW, cardH, 0.94);
            }
            doc.setDrawColor(241, 245, 249);
            doc.setLineWidth(0.2);
            doc.roundedRect(rightX, midY, axoW, cardH, 1, 1, 'S');

            const sizesX = rightX + axoW + gap;
            drawVerticalImperialSizesCard(doc, norm, sizesX, midY, sizesW, cardH);
        }
    } else {
        // =========================================================================
        // CASE B: Multi-Image Items with 3-Tier Dynamic Grid (Bottom Carousel Active)
        // =========================================================================
        let largeImgs: string[] = [];
        let mediumImgs: string[] = [];
        let smallImgs: string[] = [];

        if (isTower && imgs.length >= 4) {
            largeImgs = [imgs[0], imgs[1]];
            if (imgs.length >= 5) {
                mediumImgs = [imgs[2], imgs[4]];
                smallImgs = imgs.filter((_, idx) => idx !== 0 && idx !== 1 && idx !== 2 && idx !== 4);
            } else {
                mediumImgs = [imgs[2], imgs[3]];
                smallImgs = [];
            }
        } else {
            largeImgs = imgs.length > 0 ? [imgs[0]] : [];
            if (imgs.length >= 3) {
                mediumImgs = [imgs[2]];
                smallImgs = imgs.filter((_, idx) => idx !== 0 && idx !== 2);
            } else if (imgs.length === 2) {
                mediumImgs = [imgs[1]];
                smallImgs = [];
            }
        }

        const secPanelH = 38;
        const secPanelY = contentY + contentH - secPanelH;
        const upperH = secPanelY - contentY - 3.5;

        const leftW = 158;
        const rightX = M + leftW + 8;
        const rightW = fullW - leftW - 8;

        // UPPER LEFT: Large Hero Images
        if (largeImgs.length === 2) {
            const largeGap = 4.0;
            const eachLargeW = (leftW - largeGap) / 2;
            for (let i = 0; i < 2; i++) {
                const lx = M + i * (eachLargeW + largeGap);
                const lData = await loadImgData(largeImgs[i], 800, false, '#FFFFFF', 6);
                if (lData) {
                    drawContain(doc, lData, lx, contentY, eachLargeW, upperH, 0.98);
                    doc.setDrawColor(241, 245, 249);
                    doc.setLineWidth(0.2);
                    doc.roundedRect(lx, contentY, eachLargeW, upperH, 1, 1, 'S');
                }
            }
        } else if (largeImgs.length === 1) {
            const heroData = await loadImgData(largeImgs[0], 800, false, '#FFFFFF', 6);
            if (heroData) {
                drawContain(doc, heroData, M, contentY, leftW, upperH, 0.98);
            }
        }

        // UPPER RIGHT: Larger Medium Images (body text now runs under the titles)
        const midY = contentY;
        const midH = upperH;

        if (mediumImgs.length === 2) {
            const medGap = 3.5;
            const eachMedW = (rightW - medGap) / 2;
            for (let i = 0; i < 2; i++) {
                const mx = rightX + i * (eachMedW + medGap);
                const mData = await loadImgData(mediumImgs[i], 800, false, '#FFFFFF', 5);
                if (mData) {
                    drawContain(doc, mData, mx, midY, eachMedW, midH, 0.98);
                    doc.setDrawColor(241, 245, 249);
                    doc.setLineWidth(0.2);
                    doc.roundedRect(mx, midY, eachMedW, midH, 1, 1, 'S');
                }
            }
        } else if (mediumImgs.length === 1) {
            const mData = await loadImgData(mediumImgs[0], 800, false, '#FFFFFF', 5);
            if (mData) {
                drawContain(doc, mData, rightX, midY, rightW, midH, 0.98);
                doc.setDrawColor(241, 245, 249);
                doc.setLineWidth(0.2);
                doc.roundedRect(rightX, midY, rightW, midH, 1, 1, 'S');
            }
        }

        // LOWER FULL-WIDTH CAROUSEL: Remaining Small Images + Axo + Vertical Stacked Imperial Sizes
        const displayThumbs = smallImgs.slice(0, 5);
        const numThumbs = displayThumbs.length;
        const gap = 3.5;
        const axoW = 38;
        const sizesW = 38;
        const fixedEndW = axoW + gap + sizesW;

        let axoDataUrl: string | null = null;
        try {
            axoDataUrl = await getAdvancedAxoDataUrl(norm, itemDataObj);
        } catch (e) {}

        if (numThumbs > 0) {
            const availThumbsW = fullW - fixedEndW - gap;
            const colW = (availThumbsW - (numThumbs - 1) * gap) / numThumbs;

            for (let idx = 0; idx < numThumbs; idx++) {
                const gx = M + idx * (colW + gap);
                const d = await loadImgData(displayThumbs[idx], 800, false, '#FFFFFF', 4);
                if (d) {
                    drawContain(doc, d, gx, secPanelY, colW, secPanelH, 0.96);
                }
                doc.setDrawColor(241, 245, 249);
                doc.setLineWidth(0.2);
                doc.roundedRect(gx, secPanelY, colW, secPanelH, 1, 1, 'S');
            }

            const axoX = M + numThumbs * (colW + gap);
            if (axoDataUrl) {
                drawAxoContain(doc, axoDataUrl, axoX, secPanelY, axoW, secPanelH, 0.94);
            }
            doc.setDrawColor(241, 245, 249);
            doc.setLineWidth(0.2);
            doc.roundedRect(axoX, secPanelY, axoW, secPanelH, 1, 1, 'S');

            const sizesX = axoX + axoW + gap;
            drawVerticalImperialSizesCard(doc, norm, sizesX, secPanelY, sizesW, secPanelH);
        } else {
            const axoX = PW - M - fixedEndW;
            if (axoDataUrl) {
                drawAxoContain(doc, axoDataUrl, axoX, secPanelY, axoW, secPanelH, 0.94);
            }
            doc.setDrawColor(241, 245, 249);
            doc.setLineWidth(0.2);
            doc.roundedRect(axoX, secPanelY, axoW, secPanelH, 1, 1, 'S');

            const sizesX = axoX + axoW + gap;
            drawVerticalImperialSizesCard(doc, norm, sizesX, secPanelY, sizesW, secPanelH);
        }
    }
}
/**
 * Decoded images, keyed by every argument that changes the result.
 */
const imgDataCache = new Map<string, Promise<ImgData | null>>();

let sessionDepth = 0;

export function beginImageSession() {
    if (sessionDepth === 0) imgDataCache.clear();
    sessionDepth++;
}

export function endImageSession() {
    sessionDepth = Math.max(0, sessionDepth - 1);
    if (sessionDepth === 0) imgDataCache.clear();
}

function catalogWantedImages(
    results: CatalogArtifact[],
    exportType: string,
    method: 'grid' | 'single' | 'compact' | 'compactGrid' | 'largeColor' | 'ribbonCanoe' | 'letterCanoe' | 'flatRibbon' | 'season',
): string[] {
    if (method === 'season') return results.flatMap(r => getItemImages(r));
    if (method === 'compact' || method === 'compactGrid' || method === 'largeColor' || method === 'ribbonCanoe' || method === 'letterCanoe' || method === 'flatRibbon') return [];
    return results.flatMap(r => {
        const list = getItemImages(r);
        if (exportType === 'catalog') {
            return (r.exportType === 'catalog-grid' && list.length > 1) ? list.slice(0, 3) : list;
        }
        return method === 'grid' ? list.slice(0, 3) : list;
    });
}

/**
 * Warm a document's images without drawing it. Only useful inside a session --
 * outside one the next export clears what this just fetched.
 */
export async function prewarmCatalogImages(
    results: CatalogArtifact[],
    config: { method: 'grid' | 'single'; exportType?: 'regular' | 'catalog' },
): Promise<void> {
    const wanted = catalogWantedImages(results, config.exportType || 'regular', config.method);
    try { await prefetchImgData(wanted); } catch { /* the export will retry and report */ }
}

export async function loadImgData(url: string, maxSize = 800, keepPng = true, bgColor = '#FFFFFF', padding = 4): Promise<ImgData | null> {
    if (!url) return null;
    const key = [url, maxSize, keepPng, bgColor, padding].join('|');
    const hit = imgDataCache.get(key);
    if (hit) return hit;
    // Cache the PROMISE, not the result, so concurrent callers for the same
    // image share one decode instead of racing.
    const p = loadImgDataUncached(url, maxSize, keepPng, bgColor, padding);
    imgDataCache.set(key, p);
    return p;
}

/**
 * Warm the cache for a whole catalogue before drawing it.
 *
 * Concurrency is capped rather than unbounded: firing every image at once
 * would decode hundreds of canvases simultaneously. The cap is set to exactly
 * fill fetchImageBatch's pipe -- MAX_IN_FLIGHT * MAX_BATCH, six executions of
 * four ids -- because that queue can only dispatch what has been enqueued, and
 * a worker sitting on an await is not enqueueing. Below 24 the proxy runs with
 * idle request slots; above it the surplus workers just queue behind the same
 * slots while holding a decode buffer each, so it buys throughput at the cost
 * of memory only.
 */
export async function prefetchImgData(
    urls: string[],
    onProgress?: (done: number, total: number, failed: number) => void,
): Promise<CatalogExportStats> {
    const unique = Array.from(new Set(urls.filter(Boolean)));
    if (unique.length === 0) return { imagesTotal: 0, imagesFailed: 0, payloadChars: 0 };

    let next = 0;
    let done = 0;
    const CONCURRENCY = 24; // = MAX_IN_FLIGHT * MAX_BATCH in utils.tsx

    // A failure here is not fatal -- loadImgDataUncached already swallows it and
    // returns null, and drawContain skips a null image -- but it used to be
    // completely silent, so a Drive proxy batch that timed out produced a
    // finished PDF with blank image areas and nothing anywhere saying how many.
    // On a 484-image catalogue that is easy to miss entirely. Count them so the
    // caller can say so.
    let failed = 0;
    let skipped = 0;
    let payloadChars = 0;
    const worker = async () => {
        while (next < unique.length) {
            const idx = next++;
            const url = unique[idx];
            let ok = false;
            try {
                const d = await loadImgData(url, 800, false, '#FFFFFF', 6);
                ok = !!d;
                if (d) payloadChars += d.dataUrl.length;
            } catch { ok = false; }
            if (!ok) {
                // Separate "this was never a still" from "this should have loaded
                // and did not", so a stray clip is not reported as a blank page.
                if (nonImageUrls.has(getCleanImageUrl(url) || url)) skipped++;
                else failed++;
            }
            done++;
            onProgress?.(done, unique.length, failed);
        }
    };

    await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, unique.length) }, worker)
    );

    return { imagesTotal: unique.length - skipped, imagesFailed: failed, payloadChars };
}

/**
 * Hand the main thread back to the browser long enough for it to paint.
 *
 * Every await in the draw loops below resolves out of the image cache that
 * prefetchImgData just warmed, and awaiting an already-settled promise only
 * queues a microtask -- the browser never gets a frame between pages. So the
 * export fired onProgress for every page, React batched the state updates,
 * and nothing reached the screen until the whole catalogue was assembled:
 * a long export was indistinguishable from a frozen one, which is exactly
 * what "generate catalog hangs" was.
 *
 * A macrotask is what actually allows a paint. MessageChannel rather than
 * setTimeout(0) because background tabs clamp timers to ~1s, which would
 * turn a 200-page export into a 200-second one the moment the user looked
 * at another tab.
 */
function paintYield(): Promise<void> {
    return new Promise<void>(resolve => {
        if (typeof MessageChannel === 'undefined') { setTimeout(resolve, 0); return; }
        const ch = new MessageChannel();
        ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
        ch.port2.postMessage(null);
    });
}

/** Yields at most ~16x/sec: smooth enough for a bar, cheap enough per page. */
let lastYieldAt = 0;
export async function yieldToUi(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - lastYieldAt < 60) return;
    lastYieldAt = now;
    await paintYield();
}


function normalizeSummaryShape(rawShape: string): string {
    const s = (rawShape || '').trim().toUpperCase();
    if (!s) return 'SCULPTURAL';
    if (s.includes('CYLINDER') || s.includes('CILIND')) return 'CYLINDER';
    if (s.includes('SQUARE') || s.includes('CUADRAD')) return 'SQUARED';
    if (s.includes('RECTANG')) return 'RECTANGULAR';
    if (s.includes('ROUND') || s.includes('REDOND') || s.includes('CIRC')) return 'ROUND';
    if (s.includes('OVAL')) return 'OVAL';
    if (s.includes('FREE') || s.includes('ORGANIC')) return 'FREE FORM';
    if (s.includes('BOULDER')) return 'BOULDER';
    if (s.includes('CUBE') || s.includes('CUBO')) return 'CUBE';
    if (s.includes('DIAMOND') || s.includes('DIAMANTE')) return 'DIAMOND';
    if (s.includes('LARGE') || s.includes('GRANDE')) return 'LARGE';
    if (s.includes('MEDIUM') || s.includes('MEDIAN')) return 'MEDIUM';
    if (s.includes('SMALL') || s.includes('CHIC') || s.includes('PEQUEN')) return 'SMALL';
    if (s.includes('MINI')) return 'MINI';
    return cleanSingleTypeName(s);
}

async function drawCatalogSummaryPages(
    doc: any,
    results: CatalogArtifact[],
    M: number,
    PW: number,
    PH: number,
    addPage: () => void,
    isLandscape: boolean,
    catalogTitle?: string,
    heading?: string,
    /** Shared between calls so several summaries flow down the same pages; null starts a new page. */
    cursor: { y: number | null } = { y: null },
    includeAxoGrid = false,
    /** Season Catalog: a small full-axo grid of every item under the table. */
    smallAxoGrid = false,
    /** Collects each small-grid cell's rectangle so the caller can link it to the item's page once that page exists. */
    axoLinks?: SummaryAxoLink[]
) {
    await yieldToUi(true);

    const totalItems = results.length;
    let grandTotalUnits = 0;
    let grandTotalWeightKg = 0;
    const fullW = PW - 2 * M;

    interface TypeGroupAccumulator {
        type: string;
        typeCanonId: string;
        shapeCounts: Map<string, number>;
        colorsSet: Set<string>;
        /** One item per distinct stone colour, for the colour bars. */
        stones: Map<string, { norm: any; d: any }>;
        sizesSet: Set<string>;
        itemCount: number;
        totalUnits: number;
        totalWeightKg: number;
    }

    const typeGroupsMap = new Map<string, TypeGroupAccumulator>();
    const shapeFrequencyMap = new Map<string, number>();
    const distinctTypesSet = new Set<string>();

    for (const it of results) {
        const d = it.data || it;
        const norm = normalizeInventoryData(d);
        const qty = parseInt(norm.quantity || '1', 10) || 1;
        const wt = parseFloat(norm.weightKg || '0') || 0;

        const rawShape = (norm.shape || d.shape || d.Shape || '').trim();
        const typed = catalogTypeOf(norm, d);
        const cleanType = typed.type;
        const cleanShape = normalizeSummaryShape(rawShape || typed.rest);

        distinctTypesSet.add(cleanType);
        shapeFrequencyMap.set(cleanShape, (shapeFrequencyMap.get(cleanShape) || 0) + qty);

        const colorName = (norm.color || d.color || d.Color || norm.generatedColor || '').trim();
        const matName = (norm.material || d.material || d.Material || 'Onyx').trim();
        let colorMatStr = 'NATURAL STONE';
        if (colorName && matName) {
            if (colorName.toUpperCase().includes(matName.toUpperCase())) {
                colorMatStr = colorName.toUpperCase();
            } else {
                colorMatStr = `${colorName.toUpperCase()} • ${matName.toUpperCase()}`;
            }
        } else if (colorName) {
            colorMatStr = colorName.toUpperCase();
        } else if (matName) {
            colorMatStr = matName.toUpperCase();
        }

        const dimsMetric = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).join('x') + (norm.lengthCm || norm.widthCm || norm.heightCm ? 'cm' : '');

        grandTotalUnits += qty;
        grandTotalWeightKg += (wt * qty);

        let grp = typeGroupsMap.get(cleanType);
        if (!grp) {
            const canon = canonicalType(cleanType, rawShape);
            grp = {
                type: cleanType,
                typeCanonId: canon.id || cleanType.toLowerCase().replace(/\s+/g, '-'),
                shapeCounts: new Map<string, number>(),
                colorsSet: new Set<string>(),
                stones: new Map(),
                sizesSet: new Set<string>(),
                itemCount: 0,
                totalUnits: 0,
                totalWeightKg: 0,
            };
            typeGroupsMap.set(cleanType, grp);
        }

        grp.itemCount += 1;
        grp.totalUnits += qty;
        grp.totalWeightKg += (wt * qty);
        grp.shapeCounts.set(cleanShape, (grp.shapeCounts.get(cleanShape) || 0) + qty);
        if (colorMatStr) grp.colorsSet.add(colorMatStr);
        const stoneKey = (colorName || matName).toLowerCase();
        if (stoneKey && !grp.stones.has(stoneKey)) grp.stones.set(stoneKey, { norm, d });
        if (dimsMetric) grp.sizesSet.add(dimsMetric);
    }

    // Determine top distinct shapes to display as columns (e.g. up to 6 in landscape, 4 in portrait)
    const sortedShapesByFreq = Array.from(shapeFrequencyMap.keys()).sort(
        (a, b) => (shapeFrequencyMap.get(b) || 0) - (shapeFrequencyMap.get(a) || 0)
    );
    const maxShapeCols = isLandscape ? 6 : 4;
    const activeShapes = sortedShapesByFreq.slice(0, maxShapeCols);
    const hasOtherShapes = sortedShapesByFreq.length > maxShapeCols;
    const shapeColumns = hasOtherShapes ? [...activeShapes, 'OTHER'] : activeShapes;

    // Sort Product Types by totalUnits descending
    const sortedTypeGroups = Array.from(typeGroupsMap.values()).sort((a, b) => b.totalUnits - a.totalUnits);

    const grandTotalWeightLbs = grandTotalWeightKg * 2.20462;
    const grandTotalTypes = sortedTypeGroups.length;

    // Clean display title (guarding against "Catalog Catalog")
    let displayTitle = (catalogTitle || 'ONYX COLLECTION').trim();
    if (/^catalog\s+catalog$/i.test(displayTitle) || displayTitle.toLowerCase() === 'catalog') {
        displayTitle = 'ONYX COLLECTION';
    }
    const title = heading || displayTitle;
    const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

    // A summary page carries the catalog title and date once, small; sections then follow each other down it.
    const startPage = (): number => {
        addPage();
        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text(displayTitle, M, 11);
        doc.setFont('helvetica', 'normal');
        doc.text(dateStr, PW - M, 11, { align: 'right' });
        return 16;
    };
    // One line per section: the name, then its counts (weight only when known).
    const sectionLine = (y: number, cont = false) => {
        doc.setFontSize(12);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        const name = cont ? `${title} (cont.)` : title;
        doc.text(name, M, y + 4.5);
        const nameW = doc.getTextWidth(name);
        if (cont) return;
        const facts = [`${totalItems} items`, `${grandTotalUnits} units`, `${grandTotalTypes} types`];
        if (grandTotalWeightKg > 0) facts.push(`${Math.round(grandTotalWeightKg).toLocaleString()} kg (${Math.round(grandTotalWeightLbs).toLocaleString()} lbs)`);
        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);
        doc.text(facts.join(' · '), M + nameW + 4, y + 4.5);
    };

    let sectionY = cursor.y;
    if (sectionY === null || sectionY + 40 > PH - 20) sectionY = startPage();
    sectionLine(sectionY);

    // For Ribbon Labels, Color Labels, and Large Color summaries: remove the old hairline table summary;
    // render ONLY the larger full Axo elements grid (with cm sizes, large count badge, and tag ID below).
    if (includeAxoGrid) {
        cursor.y = sectionY + 7.5;
        await drawSummaryAxoElementGrid(doc, results, M, PW, PH, startPage, isLandscape, cursor);
        await yieldToUi(true);
        return;
    }



    // Compute column widths with generous space for Colors & Sizes
    const colTypeW = isLandscape ? 50 : 42;
    const shapeColW = isLandscape ? 12.0 : 10.0;
    const totalShapesW = shapeColumns.length * shapeColW;
    const colItemsW = isLandscape ? 10.0 : 8.5;
    const colUnitsW = isLandscape ? 10.0 : 8.5;
    const colWeightW = isLandscape ? 28.0 : 21.0;
    const colStoneW = isLandscape ? 20.0 : 16.0;
    const remW = Math.max(30, fullW - (colTypeW + totalShapesW + colStoneW + colItemsW + colUnitsW + colWeightW));
    const colColorsW = Math.round(remW * 0.52);
    const colSizesW = remW - colColorsW;

    // Coordinate helpers
    const xType = M;
    const xShapes = xType + colTypeW;
    const xStone = xShapes + totalShapesW;
    const xColors = xStone + colStoneW;
    const xSizes = xColors + colColorsW;
    const xItems = xSizes + colSizesW;
    const xUnits = xItems + colItemsW;
    const xWeight = xUnits + colUnitsW;

    const headerH = 8.5;

    const drawTableHeader = (startY: number) => {
        doc.setFillColor(238, 241, 245);
        doc.rect(M, startY, fullW, headerH, 'F');

        doc.setFontSize(6.8);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('Type', xType + 3.5, startY + 5.8);

        // Shape Column Headers: text only, NO hairline icons per user requirement
        shapeColumns.forEach((sName, sIdx) => {
            const sx = xShapes + sIdx * shapeColW;
            doc.setFontSize(6.0);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(71, 85, 105);
            const maxChars = isLandscape ? 9 : 7;
            const sLabel = sName.length > maxChars ? sName.slice(0, maxChars - 1) + '…' : sName;
            doc.text(sLabel, sx + shapeColW / 2, startY + 5.8, { align: 'center' });
        });

        doc.setFontSize(6.8);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('Stone', xStone + 1.5, startY + 5.8);
        doc.text('Colors', xColors + 2.5, startY + 5.8);
        doc.text('Sizes', xSizes + 2.5, startY + 5.8);
        doc.text('Items', xItems + colItemsW - 2, startY + 5.8, { align: 'right' });
        doc.text('Units', xUnits + colUnitsW - 2, startY + 5.8, { align: 'right' });
        doc.text('Weight', xWeight + colWeightW - 3, startY + 5.8, { align: 'right' });
    };

    let tableY = sectionY + 7.5;
    drawTableHeader(tableY);
    let rowY = tableY + headerH;
    const baseMinRowH = 14.5; // Row height ensuring prominent 13mm hairline figures
    const lineH = 2.45;
    const lineHType = 2.80;
    const iconSize = isLandscape ? 22 : 18; // large hairline figure, Type name centred under it

    for (let i = 0; i < sortedTypeGroups.length; i++) {
        if (i % 3 === 0) {
            await yieldToUi();
        }

        const group = sortedTypeGroups[i];
        const wtKgFmt = `${Math.round(group.totalWeightKg).toLocaleString()} kg`;
        const wtLbsFmt = `${Math.round(group.totalWeightKg * 2.20462).toLocaleString()} lbs`;

        // 1. Pre-calculate wrapped lines for Product Type
        doc.setFontSize(7.2);
        doc.setFont('helvetica', 'bold');
        const typeTextAvailW = colTypeW - 4;
        const splitType = doc.splitTextToSize(group.type, typeTextAvailW);

        // 2. Pre-calculate wrapped lines for Colors & Material
        doc.setFontSize(6.3);
        doc.setFont('helvetica', 'normal');
        const colorsArr = Array.from(group.colorsSet).filter(Boolean);
        const colorsStr = colorsArr.length > 0 ? colorsArr.join(', ') : '—';
        const splitColors = doc.splitTextToSize(colorsStr, colColorsW - 4.5);

        // 3. Pre-calculate wrapped lines for Sizes
        const sizesArr = Array.from(group.sizesSet).filter(Boolean);
        const sizesStr = sizesArr.length > 0 ? sizesArr.join(', ') : '—';
        const splitSizes = doc.splitTextToSize(sizesStr, colSizesW - 4.5);

        // 4. Calculate dynamic row height to fit all wrapped lines without overlapping
        const colorsReqH = (splitColors.length - 1) * lineH + 5.5;
        const sizesReqH = (splitSizes.length - 1) * lineH + 5.5;
        const typeReqH = iconSize + 3 + splitType.length * lineHType + 3;
        const currRowH = Math.max(baseMinRowH, colorsReqH, sizesReqH, typeReqH);

        // Page break check with dynamic row height
        if (rowY + currRowH > PH - 20) {
            const y = startPage();
            sectionLine(y, true);
            tableY = y + 7.5;
            drawTableHeader(tableY);
            rowY = tableY + headerH;
        }

        // Alternating row background
        if (i % 2 === 1) {
            doc.setFillColor(247, 249, 251);
            doc.rect(M, rowY, fullW, currRowH, 'F');
        }

        // 1. PRODUCT TYPE & HAIRLINE ICON (11.0mm, vertically centered)
        const typeBlockH = iconSize + 3 + splitType.length * lineHType;
        const typeTop = rowY + (currRowH - typeBlockH) / 2;
        try {
            const tIcon = getHairlineIconDataUrl(group.typeCanonId || group.type, null, '#1E293B');
            if (tIcon) doc.addImage(tIcon, 'PNG', xType + (colTypeW - iconSize) / 2, typeTop, iconSize, iconSize);
        } catch (e) {}

        doc.setFontSize(7.2);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(splitType, xType + colTypeW / 2, typeTop + iconSize + 3 + 1.8, { align: 'center' });

        const midBaselineY = rowY + currRowH / 2 + 1.2;

        // 2. SHAPE COLUMNS (Quantities per shape)
        shapeColumns.forEach((sName, sIdx) => {
            const sx = xShapes + sIdx * shapeColW;
            let count = 0;
            if (sName === 'OTHER') {
                for (const [k, v] of group.shapeCounts.entries()) {
                    if (!activeShapes.includes(k)) count += v;
                }
            } else {
                count = group.shapeCounts.get(sName) || 0;
            }

            if (count > 0) {
                doc.setFontSize(7.5);
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(15, 23, 42);
                doc.text(String(count), sx + shapeColW / 2, midBaselineY, { align: 'center' });
            } else {
                doc.setFontSize(7.0);
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(203, 213, 225);
                doc.text('-', sx + shapeColW / 2, midBaselineY, { align: 'center' });
            }
        });

        // Stone colour bars, one per distinct colour in this type (as on the compact rows).
        Array.from(group.stones.values()).slice(0, Math.floor(colStoneW / 3.2)).forEach((st, k) => {
            drawStoneBand(doc, st.norm, st.d, xStone + 1.5 + k * 3.2, rowY + 2.5, 2.4, currRowH - 5.0, 'vertical');
        });

        // 3. COLORS & MATERIAL (Vertically centered, wrapping into new lines)
        doc.setFontSize(6.3);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        const colorsSpan = (splitColors.length - 1) * lineH + 2.0;
        const colorsBaselineY = rowY + (currRowH - colorsSpan) / 2 + 1.5;
        doc.text(splitColors, xColors + 2.5, colorsBaselineY);

        // 4. SIZES (Vertically centered, wrapping into new lines)
        const sizesSpan = (splitSizes.length - 1) * lineH + 2.0;
        const sizesBaselineY = rowY + (currRowH - sizesSpan) / 2 + 1.5;
        doc.text(splitSizes, xSizes + 2.5, sizesBaselineY);

        // 5. ITEMS
        doc.setFontSize(7.2);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 41, 59);
        doc.text(String(group.itemCount), xItems + colItemsW - 2, midBaselineY, { align: 'right' });

        // 6. UNITS
        doc.text(String(group.totalUnits), xUnits + colUnitsW - 2, midBaselineY, { align: 'right' });

        // 7. WEIGHT
        doc.setFontSize(6.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        const wtStr = isLandscape ? `${wtKgFmt} (${wtLbsFmt})` : wtKgFmt;
        doc.text(wtStr, xWeight + colWeightW - 3, midBaselineY, { align: 'right' });

        rowY += currRowH;
    }

    // Grand Totals Row (NO RETAIL)
    if (rowY + 9.0 > PH - 22) {
        rowY = startPage();
    }

    const totalRowH = 8.5;
    doc.setFillColor(238, 241, 245);
    doc.rect(M, rowY, fullW, totalRowH, 'F');

    doc.setFontSize(7.2);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('Total', xType + 3.5, rowY + 5.5);

    // Sum per shape column
    shapeColumns.forEach((sName, sIdx) => {
        const sx = xShapes + sIdx * shapeColW;
        let totalShapeQty = 0;
        if (sName === 'OTHER') {
            for (const grp of sortedTypeGroups) {
                for (const [k, v] of grp.shapeCounts.entries()) {
                    if (!activeShapes.includes(k)) totalShapeQty += v;
                }
            }
        } else {
            totalShapeQty = shapeFrequencyMap.get(sName) || 0;
        }

        if (totalShapeQty > 0) {
            doc.setFontSize(7.5);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(15, 23, 42);
            doc.text(String(totalShapeQty), sx + shapeColW / 2, rowY + 5.5, { align: 'center' });
        }
    });

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(String(totalItems), xItems + colItemsW - 2, rowY + 5.5, { align: 'right' });
    doc.text(String(grandTotalUnits), xUnits + colUnitsW - 2, rowY + 5.5, { align: 'right' });

    const totalWtStr = isLandscape 
        ? `${Math.round(grandTotalWeightKg).toLocaleString()} kg (${Math.round(grandTotalWeightLbs).toLocaleString()} lbs)`
        : `${Math.round(grandTotalWeightKg).toLocaleString()} kg`;
    doc.text(totalWtStr, xWeight + colWeightW - 3, rowY + 5.5, { align: 'right' });

    cursor.y = rowY + totalRowH + 6;
    if (smallAxoGrid) await drawSummaryAxoElementGrid(doc, results, M, PW, PH, startPage, isLandscape, cursor, { cols: isLandscape ? 14 : 10, small: true, links: axoLinks });
    await yieldToUi(true);
}

/**
 * Larger full-Axo element grid for the Summary of Ribbon Labels, Color Labels, and Large Color PDF exports:
 * - Old hairline table summary removed; only 3D Axo elements are shown.
 * - Full Axo element including bounding box, measurement ticks, and dimension labels in cm (unit: 'cm').
 * - Large bold text quantity count badge on the axo element.
 * - Tag ID text directly below the axo element (no frames, no containers).
 */
/** A summary grid cell waiting for its item's page number: page is the summary page it sits on. */
interface SummaryAxoLink { page: number; x: number; y: number; w: number; h: number; item: CatalogArtifact }

async function drawSummaryAxoElementGrid(
    doc: any,
    items: CatalogArtifact[],
    M: number,
    PW: number,
    PH: number,
    startPage: () => number,
    isLandscape: boolean,
    cursor: { y: number | null },
    /** small: the Season summary's compact grid (more columns, smaller badge and tag). */
    opts: { cols?: number; small?: boolean; links?: SummaryAxoLink[] } = {}
) {
    if (!items || items.length === 0) return;

    const fullW = PW - 2 * M;
    const small = !!opts.small;
    const cols = opts.cols ?? (isLandscape ? 5 : 4);
    const gapX = 0;
    const gapY = 0;
    const cellW = (fullW - (cols - 1) * gapX) / cols;
    const pad = 0.6;
    const axoSize = cellW - pad * 2;
    const labelH = small ? 4.5 : 8;
    const cellH = axoSize + pad * 2 + labelH;
    const bottomLimit = PH - 18;

    let curY = cursor.y ?? startPage();
    if (curY + cellH > bottomLimit) {
        curY = startPage();
    }

    const totalRows = Math.ceil(items.length / cols);
    for (let r = 0; r < totalRows; r++) {
        if (curY + cellH > bottomLimit) {
            curY = startPage();
        }
        const rowSlice = items.slice(r * cols, (r + 1) * cols);

        const renderedRow = await Promise.all(rowSlice.map(async (it) => {
            const d = it.data || it;
            const norm = normalizeInventoryData(d);
            const codes: any = it.codes || calculateCodesAndPrices(d, DEFAULT_EXCHANGE_RATE, d.workbook || '') || {};
            let tagId = String(codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || norm.itemId || '—').trim();
            const acq = (codes.bookAqCode && codes.bookAqCode !== '-') ? String(codes.bookAqCode).trim() : '';
            if (acq && tagId.endsWith('-' + acq)) tagId = tagId.slice(0, -(acq.length + 1)).trim();
            const qty = parseInt(String(norm.quantity || d.quantity || '1'), 10) || 1;

            const axoUrl = await getAdvancedAxoDataUrl(norm, d, {
                showBoundingBox: true,
                showDimensionLabels: true,
                showMeasurementTicks: true,
                hairlineColor: '#334155',
                unit: 'cm',
            });
            return { axoUrl, tagId, qty };
        }));

        for (let c = 0; c < renderedRow.length; c++) {
            const { axoUrl, tagId, qty } = renderedRow[c];
            const cellX = M + c * (cellW + gapX);
            opts.links?.push({ page: doc.getCurrentPageInfo().pageNumber, x: cellX, y: curY, w: cellW, h: cellH, item: rowSlice[c] });
            const axoX = cellX + pad;
            const axoY = curY + pad;
            // Large white container
            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(148, 163, 184);
            doc.setLineWidth(0.2);
            doc.rect(cellX, curY, cellW, cellH, 'FD');

            if (axoUrl) {
                const fmt = axoUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
                doc.addImage(axoUrl, fmt, axoX, axoY, axoSize, axoSize, undefined, 'FAST');
            }

            // Large text count badge on the axo element
            const qtyStr = String(qty);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(small ? 7 : 16);
            const textW = doc.getTextWidth(qtyStr);
            const badgeH = small ? 4.2 : 9.5;
            const badgeW = Math.max(badgeH, textW + 4.5);
            const badgeX = axoX + axoSize - badgeW - 1;
            const badgeY = axoY + 1;
            doc.setFillColor(15, 23, 42);
            doc.roundedRect(badgeX, badgeY, badgeW, badgeH, badgeH / 2, badgeH / 2, 'F');
            doc.setTextColor(255, 255, 255);
            doc.text(qtyStr, badgeX + badgeW / 2, badgeY + (small ? 3.0 : 6.7), { align: 'center' });

            // Tag ID text directly below the axo element (no frame, no container)
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(small ? 5.5 : 11.5);
            doc.setTextColor(15, 23, 42);
            let fitTag = tagId;
            while (fitTag.length > 4 && doc.getTextWidth(fitTag) > cellW - 2) {
                fitTag = fitTag.slice(0, -1);
            }
            doc.text(fitTag, cellX + cellW / 2, axoY + axoSize + (small ? 3.2 : 5.6), { align: 'center' });
        }

        curY += cellH + gapY;
        await yieldToUi();
    }

    cursor.y = curY + 6;
}

/**
 * Draws a Compact Multi-Item Catalog Page:
 * - 4 items per page on vertical A4 (portrait).
 * - Multi-cutout PNGs (lights ON) + Axo element strictly 1:1 (NO sizes bar below it).
 * - Title, clean specifications, dimensions, weight, badges, barcodes, QR, and retail price.
 * - NO gallery images, NO generated descriptions, NO shopify titles, NO classifications.
 */
interface TitleChunk {
    text: string;
    bold: boolean;
}

interface MeasuredWordToken {
    word: string;
    bold: boolean;
    w: number;
}

/** Breaks title runs into lines no wider than maxW; a chunk containing "\n" forces a line break. */
function measureStructuredTitle(
    doc: any,
    chunks: TitleChunk[],
    maxW: number,
    fontSize: number,
): MeasuredWordToken[][] {
    doc.setFontSize(fontSize);
    const tokens: MeasuredWordToken[] = [];
    for (const chunk of chunks) {
        for (const w of chunk.text.split(/(\s+)/)) {
            if (!w) continue;
            doc.setFont('helvetica', chunk.bold ? 'bold' : 'normal');
            tokens.push({ word: w, bold: chunk.bold, w: w.includes('\n') ? 0 : doc.getTextWidth(w) });
        }
    }
    const lines: MeasuredWordToken[][] = [];
    let line: MeasuredWordToken[] = [];
    let lineW = 0;
    const flush = () => {
        while (line.length && /^\s+$/.test(line[line.length - 1].word)) line.pop();
        if (line.length) lines.push(line);
        line = [];
        lineW = 0;
    };
    for (const t of tokens) {
        if (t.word.includes('\n')) { flush(); continue; }
        const isSpace = /^\s+$/.test(t.word);
        if (lineW + t.w > maxW && line.length) {
            flush();
            if (isSpace) continue;
        }
        if (isSpace && !line.length) continue;
        line.push(t);
        lineW += t.w;
    }
    flush();
    return lines;
}

/** Width of a measured line. */
function measuredLineWidth(line: MeasuredWordToken[]): number {
    return line.reduce((s, t) => s + t.w, 0);
}

/**
 * Draws measured lines. Consecutive tokens of the same weight are drawn as one
 * string and advanced by that string's own width, so word gaps come from the font
 * rather than from summing per-word widths (which spread the words unevenly).
 */
function drawMeasuredTitle(
    doc: any,
    lines: MeasuredWordToken[][],
    startX: number,
    startY: number,
    lineHeight: number,
    fontSize: number,
) {
    doc.setFontSize(fontSize);
    doc.setTextColor(15, 23, 42); // slate-900
    let curY = startY;
    for (const line of lines) {
        let curX = startX;
        let i = 0;
        while (i < line.length) {
            const bold = line[i].bold;
            let run = '';
            while (i < line.length && line[i].bold === bold) run += line[i++].word;
            doc.setFont('helvetica', bold ? 'bold' : 'normal');
            doc.text(run, curX, curY);
            curX += doc.getTextWidth(run);
        }
        curY += lineHeight;
    }
}

/** Colour orbs with bold Title Case labels on one text baseline; returns the width used. */
function drawCompactColorBubbles(
    doc: any,
    colors: ExtractedColorInfo[],
    startX: number,
    baselineY: number,
    maxW: number,
    fontSize: number,
): number {
    if (!colors || colors.length === 0) return 0;
    const capH = fontSize * 0.3528 * 0.72;
    const bubbleR = capH * 0.62;
    const centerY = baselineY - capH / 2;
    let curX = startX;
    doc.setFontSize(fontSize);
    doc.setFont('helvetica', 'bold');
    for (const c of colors) {
        const label = c.name.startsWith('#') ? c.name : toTitleCase(c.name);
        const itemW = bubbleR * 2 + 1.0 + doc.getTextWidth(label);
        if (curX + itemW - startX > maxW) break;
        doc.setFillColor(c.rgb[0], c.rgb[1], c.rgb[2]);
        doc.circle(curX + bubbleR, centerY, bubbleR, 'F');
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.2);
        doc.circle(curX + bubbleR, centerY, bubbleR, 'S');
        doc.setTextColor(30, 41, 59); // slate-800
        doc.text(label, curX + bubbleR * 2 + 1.0, baselineY);
        curX += itemW + 3.0;
    }
    return curX - 3.0 - startX;
}

/**
 * The compact title runs: qty + shape/type bold, colour/material regular; sizes start their own line,
 * cm bold, imperial regular. Shared by the compact list and the compact grid.
 */
function compactTitleChunks(norm: any, itemDataObj: any, unit?: { k: number; n: number }): TitleChunk[] {
    const qtyNum = unit ? `${unit.k} of ${unit.n}` : String(parseInt(String(norm.quantity), 10) || 1); // compact shows the number; grid keeps the word
    const rawShape = (norm.shape || (itemDataObj ? itemDataObj.Shape : '') || '').trim();
    const cleanType = resolveCleanProductType(norm, itemDataObj, rawShape);
    let shape = rawShape;
    if (!shape && norm.shortDescription && cleanType !== cleanSingleTypeName(norm.shortDescription)) {
        shape = norm.shortDescription.trim();
    }
    const shapeTypeParts = [shape, cleanType].filter(Boolean);
    const shapeTypeStr = toTitleCase(Array.from(new Set(shapeTypeParts)).join(' ').replace(/\s+/g, ' ').trim()) || 'Sculptural Form';

    const color = (norm.color || (itemDataObj ? itemDataObj.Color : '') || '').trim();
    const material = (norm.material || (itemDataObj ? itemDataObj.Material : '') || 'Mexican Onyx').trim();
    const colorMatParts = [color, material].filter(Boolean);
    const colorMatStr = toTitleCase(Array.from(new Set(colorMatParts)).join(' ').replace(/\s+/g, ' ').trim());

    const dimsMetric = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).join('x') + (norm.lengthCm || norm.widthCm || norm.heightCm ? 'cm' : '');
    const dImp = cmToImperial(norm.lengthCm || norm.length_cm) || (norm.lengthInches ? `${norm.lengthInches}"` : '');
    const wImp = cmToImperial(norm.widthCm || norm.width_cm) || (norm.widthInches ? `${norm.widthInches}"` : '');
    const hImp = cmToImperial(norm.heightCm || norm.height_cm) || (norm.heightInches ? `${norm.heightInches}"` : '');
    const dimsImperial = [dImp, wImp, hImp].filter(Boolean).map(s => s.toUpperCase()).join(' x ');

    const titleChunks: TitleChunk[] = [
        { text: qtyNum, bold: true },
        { text: ' ', bold: false },
        { text: shapeTypeStr, bold: true },
    ];
    if (colorMatStr) titleChunks.push({ text: ' ' + colorMatStr, bold: false });
    if (dimsMetric || dimsImperial) titleChunks.push({ text: '\n', bold: false });
    if (dimsMetric) titleChunks.push({ text: dimsMetric, bold: true });
    if (dimsImperial) titleChunks.push({ text: dimsMetric ? ` (${dimsImperial})` : dimsImperial, bold: false });
    return titleChunks;
}

/**
 * The item's stone shades as equal swatches: its own hex map when it has one, else the canonical palette
 * (unboosted). A hairline keeps white stones visible on white paper.
 */
export function getItemBandShades(norm: any, itemDataObj: any): string[] {
    const bandItem = {
        ...norm,
        ...itemDataObj,
        color: norm.color || itemDataObj.color,
        material: norm.material || itemDataObj.material,
        shape: norm.shape || itemDataObj.shape || itemDataObj.Shape,
        shortDescription: norm.shortDescription || itemDataObj.short_description || itemDataObj.description,
        type: norm.generatedType || itemDataObj.generated_type || itemDataObj.type,
    };
    // Canoes take the raw hex map: the bowl lift on read is what washed their bars out (2026-11-25).
    const hexOf = isCanoeItem(bandItem) ? extractRawItemHexString : extractItemHexString;
    return itemBandShades(parseHexMapString(hexOf(itemDataObj) || hexOf(norm)), bandItem);
}

export function drawStoneBand(doc: any, norm: any, itemDataObj: any, x: number, y: number, w: number, h: number, dir: 'horizontal' | 'vertical') {
    const shades = getItemBandShades(norm, itemDataObj);
    const step = (dir === 'horizontal' ? w : h) / shades.length;
    shades.forEach((hex, k) => {
        const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
        const n = m ? parseInt(m[1], 16) : 0xcccccc;
        doc.setFillColor((n >> 16) & 255, (n >> 8) & 255, n & 255);
        if (dir === 'horizontal') doc.rect(x + k * step, y, step + 0.05, h, 'F');
        else doc.rect(x, y + k * step, w, step + 0.05, 'F');
    });
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.rect(x, y, w, h, 'S');
}

/**
 * Label content area that prints whole on A4 AND on US Letter (drivers in Mexico default to
 * Letter, which drops the bottom 17.6 mm of an A4 page): the 210 x 279.4 mm both share, with a
 * 9 mm margin so a centred print (8.8 mm clipped each end) and printer edge limits are safe too.
 */
export function sharedPrintArea(PW: number, PH: number): { x0: number; y0: number; w: number; h: number } {
    const M = 9;
    const [short, long] = [210, 279.4];
    const w = Math.min(PW, PW < PH ? short : long);
    const h = Math.min(PH, PW < PH ? long : short);
    return { x0: M, y0: M, w: w - 2 * M, h: h - 2 * M };
}
// self-check: portrait A4 content ends 9 mm above Letter's bottom edge (279.4).
console.assert(sharedPrintArea(210, 297).y0 + sharedPrintArea(210, 297).h === 270.4 && sharedPrintArea(297, 210).w === 261.4, 'sharedPrintArea');

/**
 * Ribbon Labels (owner's mockup, 2026-11-03): label strips edge to edge inside a 6 mm printable safe area, 7 per
 * portrait A4 page, dotted cut guides around and between them.
 *   left   the cutout PNG(s) on a light grey panel
 *   middle the stone colour band along the top of the title block; the title (3 lines max) and the Shopify colours,
 *          then a dotted divider and the axo
 *   right  Rare Earth Gallery and Art of Decor logos upright with MADE IN MEXICO over the QR, the tag code, a
 *          vertical colour band, and the barcode flush to the ribbon's right edge, all reading bottom to top.
 */
async function drawRibbonPage(
    doc: any, items: CatalogArtifact[], startIndex: number, perPage: number, PW: number, PH: number,
    logos: { rareEarth: LogoData | null; artOfDecor: LogoData | null },
) {
    const S1 = 1.5, S2 = 3.0;
    const TITLE_PT = 12, DETAIL_PT = 9.5, MICRO_PT = 6.5;
    const PT = 0.3528, CAP = 0.72, DESC = 0.21;
    // Printable safe area shared by A4 and Letter (see sharedPrintArea).
    const { x0: X0, y0: Y0, w: W, h: H } = sharedPrintArea(PW, PH);
    const rowH = H / perPage;
    const PAD = 2.5;
    // Upright logos, turned once per page.
    const [aodV, reV] = await Promise.all([
        logos.artOfDecor ? rotateCcw(logos.artOfDecor.dataUrl) : Promise.resolve(null),
        logos.rareEarth ? rotateCcw(logos.rareEarth.dataUrl) : Promise.resolve(null),
    ]);

    const pageItems = items.slice(startIndex, startIndex + perPage);
    for (let i = 0; i < pageItems.length; i++) {
        const item = pageItems[i];
        const top = Y0 + i * rowH, bottom = top + rowH;
        const itemDataObj = item.data || item;
        const norm = normalizeInventoryData(itemDataObj);
        const codes: Partial<CatalogArtifact['codes']> = item.codes || calculateCodesAndPrices(itemDataObj, DEFAULT_EXCHANGE_RATE, itemDataObj.workbook || '') || {};
        const barcode = (codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || norm.itemId || '—').trim();

        // ── Right cluster, laid out from the right edge inward ──
        const R = X0 + W;
        const codeLen = rowH - 2 * PAD;
        // Barcode at the ribbon's right edge with 1 mm padding each side, the row's full height.
        const barThick = 10, BAR_PAD = 1;
        const barX = R - BAR_PAD - barThick;
        try {
            const canvas = document.createElement('canvas');
            JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 40, lineColor: '#141414' });
            const v = await rotateCcw(canvas);
            // Inset half of BAR_PAD at each end so stacked rows' barcodes keep a 1 mm gap and scan apart.
            if (v) doc.addImage(v.dataUrl, 'PNG', barX, top + BAR_PAD / 2, barThick, rowH - BAR_PAD);
        } catch (e) {}

        // Vertical colour band beside the barcode, the row's full height.
        const vBandW = 4;
        const vBandX = barX - BAR_PAD - vBandW;
        drawStoneBand(doc, norm, itemDataObj, vBandX, top, vBandW, rowH, 'vertical');

        // Tag code, large, reading upward.
        const TAG_PT = 12;
        const tagCap = TAG_PT * PT * CAP;
        const tagBase = vBandX - S1;
        drawFormattedTagCode(doc, codes, tagBase, bottom - PAD, TAG_PT, false, itemDataObj, codeLen, TAG_PT, 90);

        // Branding column: QR at the bottom, MADE IN MEXICO (bold) and the two upright logos above it.
        const colR = tagBase - tagCap - S2;
        const qrS = Math.min(10, rowH * 0.26);
        try {
            const qr = await tagQrDataUrl(barcode.replace(/\s+/g, ''), getVendorColor(barcode));
            if (qr) doc.addImage(qr, 'PNG', colR - qrS, bottom - PAD - qrS, qrS, qrS);
        } catch (e) {}
        const brandBottom = bottom - PAD - qrS - S1;
        const brandLen = brandBottom - (top + PAD);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(MICRO_PT);
        doc.setTextColor(30, 41, 59);
        doc.text('MADE IN MEXICO', colR, brandBottom, { angle: 90 });
        let lx = colR - MICRO_PT * PT * CAP - S1;
        ([[aodV, 4.8], [reV, 5.5]] as [{ dataUrl: string; w: number; h: number } | null, number][]).forEach(([lg, thick]) => {
            if (!lg) return;
            let lw = thick, lh = thick * lg.h / lg.w;
            if (lh > brandLen) { lh = brandLen; lw = lh * lg.w / lg.h; }
            lx -= lw;
            doc.addImage(lg.dataUrl, 'PNG', lx, brandBottom - lh, lw, lh);
            lx -= S1;
        });
        const clusterLeft = Math.min(lx, colR - qrS) - S2;

        // ── Axo, turned to read bottom to top like the logos, between a dotted divider and the branding ──
        const axoS = Math.min(codeLen, 30);
        const divX = clusterLeft - axoS - S2;
        try {
            const axo = await getAdvancedAxoDataUrl(norm, itemDataObj);
            const axoV = axo ? await rotateCcw(axo) : null;
            if (axoV) drawAxoContain(doc, axoV.dataUrl, divX + S2, top + (rowH - axoS) / 2, axoS, axoS, 0.98);
        } catch (e) {}
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([0.6, 1.2], 0);
        doc.line(divX, top, divX, bottom);
        doc.setLineDashPattern([], 0);

        // ── Left: cutout(s) on a light grey panel ──
        const photoW = Math.min(rowH, W * 0.2);
        doc.setFillColor(232, 232, 232);
        doc.rect(X0, top, photoW, rowH, 'F');
        const boxW = photoW - 2 * PAD, boxH = rowH - 2 * PAD;
        const cutouts: { dataUrl: string; w: number; h: number }[] = [];
        for (const u of labelCutouts(item)) {
            try {
                const c = await loadCutout(item, u, 600);
                if (c && c.dataUrl && c.w && c.h) cutouts.push({ dataUrl: c.dataUrl, w: c.w, h: c.h });
            } catch (e) {}
        }
        if (cutouts.length) {
            const slotW = (boxW - (cutouts.length - 1) * S1) / cutouts.length;
            cutouts.forEach((c, k) => {
                const aspect = c.w / c.h;
                let cw = slotW, ch = slotW / aspect;
                if (ch > boxH) { ch = boxH; cw = boxH * aspect; }
                doc.addImage(c.dataUrl, 'PNG', X0 + PAD + k * (slotW + S1) + (slotW - cw) / 2, top + PAD + (boxH - ch) / 2, cw, ch);
            });
        }

        // ── Middle: band to the divider, title, colours ──
        const textX = X0 + photoW + PAD + 1.5;
        const textW = divX - S2 - textX;
        drawStoneBand(doc, norm, itemDataObj, X0 + photoW, top, divX - X0 - photoW, S2, 'horizontal');
        const capH = TITLE_PT * PT * CAP, descH = TITLE_PT * PT * DESC;
        const lineH = capH + descH + S1;
        const titleLines = measureStructuredTitle(doc, compactTitleChunks(norm, itemDataObj, unitOf(item)), textW, TITLE_PT).slice(0, 3);
        const firstBaseline = top + S2 + S2 + capH;
        drawMeasuredTitle(doc, titleLines, textX, firstBaseline, lineH, TITLE_PT);
        const colors = getItemExtractedColors(norm, itemDataObj);
        if (colors.length) {
            const base = firstBaseline + (titleLines.length - 1) * lineH + descH + S2 + DETAIL_PT * PT * CAP * 1.25;
            drawCompactColorBubbles(doc, colors.slice(0, 4), textX, Math.min(base, bottom - PAD), textW, DETAIL_PT);
        }
    }

    // Dotted cut guides: the safe-area border and a line between ribbons, drawn over the colour bands.
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.setLineDashPattern([0.6, 1.2], 0);
    doc.rect(X0, Y0, W, pageItems.length * rowH, 'S');
    for (let r = 1; r < pageItems.length; r++) doc.line(X0, Y0 + r * rowH, X0 + W, Y0 + r * rowH);
    doc.setLineDashPattern([], 0);
}

/**
 * Flat Ribbon (owner's mockup, 2026-11-25): Ribbon Labels' strip size (7 per portrait A4), everything upright,
 * left to right: a brand column (QR, Rare Earth Gallery, Art of Decor, MADE IN MEXICO, the tag code, a horizontal
 * barcode); the axo; a vertical stone colour band; a grey panel with the vertical 3rd cutout beside the 1st and 2nd
 * stacked; then the title and colours. The horizontal colour band runs from the grey panel to the right edge.
 */
async function drawFlatRibbonPage(
    doc: any, items: CatalogArtifact[], startIndex: number, perPage: number, PW: number, PH: number,
    logos: { rareEarth: LogoData | null; artOfDecor: LogoData | null },
) {
    const S1 = 1.5, S2 = 3.0, G = 0.8;
    const TITLE_PT = 12, DETAIL_PT = 9.5, MIM_PT = 7.5, TAG_PT = 10;
    const PT = 0.3528, CAP = 0.72, DESC = 0.21;
    const { x0: X0, y0: Y0, w: W, h: H } = sharedPrintArea(PW, PH);
    const rowH = H / perPage;
    const PAD = 2.0;

    const pageItems = items.slice(startIndex, startIndex + perPage);
    for (let i = 0; i < pageItems.length; i++) {
        const item = pageItems[i];
        const top = Y0 + i * rowH, bottom = top + rowH;
        const itemDataObj = item.data || item;
        const norm = normalizeInventoryData(itemDataObj);
        const codes: Partial<CatalogArtifact['codes']> = item.codes || calculateCodesAndPrices(itemDataObj, DEFAULT_EXCHANGE_RATE, itemDataObj.workbook || '') || {};
        const barcode = (codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || norm.itemId || '—').trim();
        const R = X0 + W;

        // Brand column, top to bottom (owner's sizes, 2026-11-25): QR, the two logos at one width (~22 mm), the tag
        // code, then the barcode down to the bottom.
        const colX = X0 + PAD, colW = 36;
        let y = top + PAD;
        const qrS = 6.5;
        try {
            const qr = await tagQrDataUrl(barcode.replace(/\s+/g, ''), getVendorColor(barcode));
            if (qr) doc.addImage(qr, 'PNG', colX, y, qrS, qrS);
        } catch (e) {}
        y += qrS + G;
        // Art of Decor 20% narrower than Rare Earth Gallery (2026-11-25).
        for (const [lg, maxH, logoW] of [[logos.rareEarth, 4.4, 22], [logos.artOfDecor, 4.0, 22 * 0.8]] as [LogoData | null, number, number][]) {
            if (!lg) continue;
            let lw = maxH * lg.aspectRatio, lh = maxH;
            if (lw > logoW) { lw = logoW; lh = logoW / lg.aspectRatio; }
            doc.addImage(lg.dataUrl, 'PNG', colX, y, lw, lh);
            y += lh + G;
        }
        y += G + TAG_PT * PT * CAP;
        drawFormattedTagCode(doc, codes, colX, y, TAG_PT, false, itemDataObj, colW, TAG_PT);
        y += G;
        try {
            const canvas = document.createElement('canvas');
            JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 40, lineColor: '#141414' });
            doc.addImage(canvas.toDataURL('image/png'), 'PNG', colX, y, colW, Math.max(4, bottom - PAD - y));
        } catch (e) {}

        // Beside the column: MADE IN MEXICO (bold) on the bottom, the axo above it.
        const axoX = colX + colW + S1, zoneW = 24;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(MIM_PT);
        doc.setTextColor(30, 41, 59);
        doc.text('MADE IN MEXICO', axoX + zoneW, bottom - PAD, { align: 'right' });
        const axoBottom = bottom - PAD - MIM_PT * PT * CAP - S1;
        const axoS = Math.min(zoneW, axoBottom - top - PAD);
        try {
            const axo = await getAdvancedAxoDataUrl(norm, itemDataObj);
            if (axo) drawAxoContain(doc, axo, axoX + (zoneW - axoS) / 2, top + PAD + (axoBottom - top - PAD - axoS) / 2, axoS, axoS, 0.98);
        } catch (e) {}

        // Vertical colour band right of the axo, the row's full height; then the grey panel, with the horizontal
        // colour band from the panel to the right edge.
        const vBandW = 4, vBandX = axoX + zoneW + S1;
        drawStoneBand(doc, norm, itemDataObj, vBandX, top, vBandW, rowH, 'vertical');
        const panelX = vBandX + vBandW, panelW = W * 0.27;
        drawStoneBand(doc, norm, itemDataObj, panelX, top, R - panelX, S2, 'horizontal');
        const pTop = top + S2, pH = rowH - S2;
        doc.setFillColor(232, 232, 232);
        doc.rect(panelX, pTop, panelW, pH, 'F');

        // Cutouts: the vertical 3rd on the left, the 1st and 2nd stacked to its right.
        const cutouts = await loadCanoeCutouts(item, 600);
        const third = cutouts[2];
        const fit = (c: { dataUrl: string; w: number; h: number }, bx: number, by: number, bw: number, bh: number) => {
            let cw = bw, ch = bw * c.h / c.w;
            if (ch > bh) { ch = bh; cw = bh * c.w / c.h; }
            doc.addImage(c.dataUrl, 'PNG', bx + (bw - cw) / 2, by + (bh - ch) / 2, cw, ch);
        };
        let sx = panelX + S1;
        const ih = pH - 2 * S1;
        if (third) {
            const w3 = Math.min(ih * third.w / third.h, panelW * 0.35);
            fit(third, sx, pTop + S1, w3, ih);
            sx += w3 + S1;
        }
        const stack = cutouts.slice(0, 2);
        const sw = panelX + panelW - S1 - sx, sh = (ih - (stack.length - 1) * S1) / Math.max(1, stack.length);
        stack.forEach((c, k) => fit(c, sx, pTop + S1 + k * (sh + S1), sw, sh));

        // Title and colours to the right.
        const textX = panelX + panelW + S2, textW = R - PAD - textX;
        const capH = TITLE_PT * PT * CAP, descH = TITLE_PT * PT * DESC;
        const lineH = capH + descH + S1;
        const titleLines = measureStructuredTitle(doc, compactTitleChunks(norm, itemDataObj, unitOf(item)), textW, TITLE_PT).slice(0, 3);
        const firstBaseline = top + S2 + S2 + capH;
        drawMeasuredTitle(doc, titleLines, textX, firstBaseline, lineH, TITLE_PT);
        const colors = getItemExtractedColors(norm, itemDataObj);
        if (colors.length) {
            const base = firstBaseline + (titleLines.length - 1) * lineH + descH + S2 + DETAIL_PT * PT * CAP * 1.25;
            drawCompactColorBubbles(doc, colors.slice(0, 4), textX, Math.min(base, bottom - PAD), textW, DETAIL_PT);
        }
    }

    // Dotted cut guides: the safe-area border and a line between ribbons.
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.setLineDashPattern([0.6, 1.2], 0);
    doc.rect(X0, Y0, W, pageItems.length * rowH, 'S');
    for (let r = 1; r < pageItems.length; r++) doc.line(X0, Y0 + r * rowH, X0 + W, Y0 + r * rowH);
    doc.setLineDashPattern([], 0);
}

/**
 * Ribbon Canoe (Letter landscape, 2 labels a page; owner's mockup, 2026-11-25), everything upright:
 *   the stone colour band across the full label; title and colours top-left; Art of Decor, Rare Earth Gallery and
 *   the QR top-right; the vertical 3rd cutout down the left; the 1st and 2nd side by side beside it; bottom-right
 *   the axo, then MADE IN MEXICO, the tag code and the barcode on the label bottom.
 */
async function drawRibbonCanoePage(
    doc: any, items: CatalogArtifact[], startIndex: number, perPage: number, PW: number, PH: number,
    logos: { rareEarth: LogoData | null; artOfDecor: LogoData | null },
) {
    const S1 = 1.5, S2 = 3.0;
    const TITLE_PT = 14, DETAIL_PT = 11, MIM_PT = 9;
    const PT = 0.3528, CAP = 0.72, DESC = 0.21;
    const { x0: X0, y0: Y0, w: W, h: H } = sharedPrintArea(PW, PH);
    const rowH = H / perPage;
    const PAD = 2.5;
    const innerW = W - 2 * PAD;

    const pageItems = items.slice(startIndex, startIndex + perPage);
    for (let i = 0; i < pageItems.length; i++) {
        const item = pageItems[i];
        const top = Y0 + i * rowH, bottom = top + rowH - PAD;
        const itemDataObj = item.data || item;
        const norm = normalizeInventoryData(itemDataObj);
        const codes: Partial<CatalogArtifact['codes']> = item.codes || calculateCodesAndPrices(itemDataObj, DEFAULT_EXCHANGE_RATE, itemDataObj.workbook || '') || {};
        const barcode = (codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || norm.itemId || '—').trim();
        const ix = X0 + PAD, right = ix + innerW;

        drawStoneBand(doc, norm, itemDataObj, X0, top, W, S2, 'horizontal');

        // Header right, drawn right to left: QR, Rare Earth Gallery, Art of Decor.
        const qrS = 12, hy = top + S2 + S1;
        let hx = right - qrS;
        try {
            const qr = await tagQrDataUrl(barcode.replace(/\s+/g, ''), getVendorColor(barcode));
            if (qr) doc.addImage(qr, 'PNG', hx, hy, qrS, qrS);
        } catch (e) {}
        for (const lg of [logos.rareEarth, logos.artOfDecor]) {
            if (!lg) continue;
            let lw = 7 * lg.aspectRatio, lh = 7;
            if (lw > 36) { lw = 36; lh = 36 / lg.aspectRatio; }
            hx -= S2 + lw;
            doc.addImage(lg.dataUrl, 'PNG', hx, hy + (qrS - lh) / 2, lw, lh);
        }

        // Title and colours top-left, wrapping short of the header.
        const capH = TITLE_PT * PT * CAP, descH = TITLE_PT * PT * DESC;
        const lineH = capH + descH + S1;
        const titleW = hx - S2 - ix;
        const titleLines = measureStructuredTitle(doc, compactTitleChunks(norm, itemDataObj, unitOf(item)), titleW, TITLE_PT).slice(0, 2);
        const firstBaseline = top + S2 + S2 + capH;
        drawMeasuredTitle(doc, titleLines, ix, firstBaseline, lineH, TITLE_PT);
        let midTop = firstBaseline + (titleLines.length - 1) * lineH + descH + S1;
        const colors = getItemExtractedColors(norm, itemDataObj);
        if (colors.length) {
            const base = midTop + DETAIL_PT * PT * CAP * 1.25;
            drawCompactColorBubbles(doc, colors.slice(0, 4), ix, base, titleW, DETAIL_PT);
            midTop = base + S1;
        }
        midTop = Math.max(midTop, hy + qrS + S1);

        // Bottom-right: MADE IN MEXICO, the tag code, then the barcode on the label bottom; the axo to their left.
        const codeW = 62, cx0 = right - codeW;
        const barH = 12, barY = bottom - barH;
        const tagBase = barY - S1;
        drawFormattedTagCode(doc, codes, cx0, tagBase, DETAIL_PT, false, itemDataObj, codeW, TITLE_PT);
        const mimBase = tagBase - TITLE_PT * PT * CAP - S1;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(MIM_PT);
        doc.setTextColor(30, 41, 59);
        doc.text('MADE IN MEXICO', cx0, mimBase);
        try {
            const canvas = document.createElement('canvas');
            JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 40, lineColor: '#141414' });
            doc.addImage(canvas.toDataURL('image/png'), 'PNG', cx0, barY, codeW, barH);
        } catch (e) {}
        const blockTop = mimBase - MIM_PT * PT * CAP;
        const axoS = bottom - blockTop + 4;
        try {
            const axo = await getAdvancedAxoDataUrl(norm, itemDataObj);
            if (axo) drawAxoContain(doc, axo, cx0 - S2 - axoS, bottom - axoS, axoS, axoS, 0.98);
        } catch (e) {}

        // Cutouts: the vertical 3rd down the left edge, the 1st and 2nd side by side to its right above the bottom block.
        const cutouts = await loadCanoeCutouts(item, 900);
        const third = cutouts[2];
        let rowX = ix;
        if (third) {
            let h3 = bottom - midTop, w3 = h3 * third.w / third.h;
            if (w3 > innerW * 0.25) { w3 = innerW * 0.25; h3 = w3 * third.h / third.w; }
            doc.addImage(third.dataUrl, 'PNG', ix, midTop + (bottom - midTop - h3) / 2, w3, h3);
            rowX = ix + w3 + S2;
        }
        const row = cutouts.slice(0, 2);
        if (row.length) {
            const availH = blockTop - S2 - midTop, availW = right - rowX - (row.length - 1) * S2;
            const sumAspect = row.reduce((a, c) => a + c.w / c.h, 0);
            const ch = Math.min(availH, availW / sumAspect);
            let cx = rowX + (availW - ch * sumAspect) / 2;
            for (const c of row) {
                const cw = ch * c.w / c.h;
                doc.addImage(c.dataUrl, 'PNG', cx, midTop + (availH - ch) / 2, cw, ch);
                cx += cw + S2;
            }
        }
    }

    // Dotted cut guides: the safe-area border and a line between labels.
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.setLineDashPattern([0.6, 1.2], 0);
    doc.rect(X0, Y0, W, pageItems.length * rowH, 'S');
    for (let r = 1; r < pageItems.length; r++) doc.line(X0, Y0 + r * rowH, X0 + W, Y0 + r * rowH);
    doc.setLineDashPattern([], 0);
}

/** Short control tag: vendor + book, then item index + landed code; no retail or acq code. EM826104OHFM -> "EM826 104OHFM". */
export function shortControlTag(barcode: string): string {
    const m = barcode.toUpperCase().match(/^([A-Z]+)-?(\d{3})[\s-]*(\d+)([A-Z]*)/);
    return m ? `${m[1]}${m[2]} ${m[3]}${m[4]}` : barcode;
}

type ControlRowImages = { dataUrl: string; aspect: number; axo?: boolean }[];

// Unit copies of a qty-N item share one data object (expandUnits), so they share one axo render.
const controlAxoCache = new WeakMap<object, Promise<string | null>>();

/** Loads one control row's cutouts and axo, all in parallel. */
async function prepareControlRow(item: CatalogArtifact): Promise<ControlRowImages> {
    const itemDataObj = item.data || item;
    const norm = normalizeInventoryData(itemDataObj);
    let axoP = controlAxoCache.get(itemDataObj);
    if (!axoP) controlAxoCache.set(itemDataObj, axoP = getAdvancedAxoDataUrl(norm, itemDataObj).catch(() => null));
    const [cutouts, axo] = await Promise.all([
        Promise.all(labelCutouts(item).map(u => loadCutout(item, u, 400).catch(() => null))),
        axoP,
    ]);
    const imgs: ControlRowImages = [];
    for (const c of cutouts) if (c && c.dataUrl && c.w && c.h) imgs.push({ dataUrl: c.dataUrl, aspect: c.w / c.h });
    if (axo) imgs.push({ dataUrl: axo, aspect: 1.2, axo: true }); // wider slot so the enlarged axo fits
    return imgs;
}

/**
 * Control ribbon (Label Print Studio, 2026-11-05): unbranded strips.
 *   portrait A4, 12 strips a page, no cut guides or colour bubbles (2026-11-25)
 *   left   a payment status rim band, then one grey panel, width set by its content: the cutout PNG(s) when available, then the upright axo
 *   middle the stone colour band along the top, the title (3 lines max) and the colours
 *   right  a horizontal barcode with the short tag (EM826 104) under it, centred in its column
 */
async function drawControlRibbonPage(doc: any, items: CatalogArtifact[], startIndex: number, perPage: number, PW: number, PH: number, rowImages: ControlRowImages[]) {
    const S1 = 0.8, S2 = 1.8;
    // Smaller code column (owner, 2026-12-11): barcode about 28 x 9 mm, tag 8 pt
    const TITLE_PT = 10, TAG_PT = 8;
    const PT = 0.3528, CAP = 0.72, DESC = 0.21;
    const { x0: X0, y0: Y0, w: W, h: H } = sharedPrintArea(PW, PH);
    const rowH = H / perPage;
    const PAD = 1.0;
    const codeW = 32;
    const divX = X0 + W - codeW;
    const maxPanelW = W * 0.4;

    const pageItems = items.slice(startIndex, startIndex + perPage);
    for (let i = 0; i < pageItems.length; i++) {
        const item = pageItems[i];
        const top = Y0 + i * rowH;
        const itemDataObj = item.data || item;
        const norm = normalizeInventoryData(itemDataObj);
        const codes: Partial<CatalogArtifact['codes']> = item.codes || calculateCodesAndPrices(itemDataObj, DEFAULT_EXCHANGE_RATE, itemDataObj.workbook || '') || {};
        const barcode = (codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || norm.itemId || '—').trim();

        // Left: cutouts + axo side by side in one panel as wide as they need (capped), all at the panel's height.
        const imgs = rowImages[i] || [];
        let imgH = rowH - 2 * PAD;
        const gaps = Math.max(0, imgs.length - 1) * S1;
        const natural = imgs.reduce((sum, im) => sum + imgH * im.aspect, 0) + gaps;
        if (natural + 2 * PAD > maxPanelW) imgH *= (maxPanelW - 2 * PAD - gaps) / (natural - gaps);
        const contentW = imgs.reduce((sum, im) => sum + imgH * im.aspect, 0) + gaps;
        const panelW = Math.max(rowH * 0.4, contentW + 2 * PAD);
        doc.setFillColor(240, 240, 240);
        doc.rect(X0, top, panelW, rowH, 'F');
        // Payment status rim band on the strip's left edge (New blue, Requested yellow, Paid green)
        if (item.payColor) {
            doc.setFillColor(item.payColor);
            doc.rect(X0, top, 1.6, rowH, 'F');
        }
        let ix = X0 + (panelW - contentW) / 2;
        const iy = top + (rowH - imgH) / 2;
        for (const im of imgs) {
            const iw = imgH * im.aspect;
            if (im.axo) drawAxoContain(doc, im.dataUrl, ix, iy, iw, imgH, 1.12); // axo PNG carries its own margin
            else doc.addImage(im.dataUrl, 'PNG', ix, iy, iw, imgH);
            ix += iw + S1;
        }

        // Right: horizontal barcode + short tag, centred in the code column
        const tagCap = TAG_PT * PT * CAP;
        const barW = codeW - 2 * S2, barH = (rowH - 2 * PAD - S1 - tagCap) * 0.5;
        const blockH = barH + S1 + tagCap;
        const barY = top + (rowH - blockH) / 2;
        try {
            const canvas = document.createElement('canvas');
            JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 40, lineColor: '#141414' });
            doc.addImage(canvas.toDataURL('image/png'), 'PNG', divX + S2, barY, barW, barH);
        } catch (e) {}
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(TAG_PT);
        doc.setTextColor(20, 20, 20);
        doc.text(shortControlTag(barcode), divX + codeW / 2, barY + barH + S1 + tagCap, { align: 'center' });

        // Middle: band to the code column, title
        const textX = X0 + panelW + S2;
        const textW = divX - S1 - textX;
        drawStoneBand(doc, norm, itemDataObj, X0 + panelW, top, divX - X0 - panelW, S2, 'horizontal');
        const capH = TITLE_PT * PT * CAP, descH = TITLE_PT * PT * DESC;
        const lineH = capH + descH + S1;
        // Vendor Notes (owner, 2026-12-15): up to 2 small lines at the row bottom, only when the item has one
        const NOTE_PT = 7, noteLineH = NOTE_PT * PT * (CAP + DESC) + 0.6;
        // The app's "Vendor note" field (Entry, Batch Create) saves to `description`; `vendor_notes` is unused so far
        const note = String(itemDataObj.vendor_notes || itemDataObj.description || '').replace(/\s+/g, ' ').trim();
        let noteLines: string[] = [];
        if (note) {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(NOTE_PT);
            const all: string[] = doc.splitTextToSize(`Vendor Notes: ${note}`, textW);
            noteLines = all.slice(0, 2);
            if (all.length > 2) noteLines[1] = noteLines[1].replace(/\s*\S{0,3}$/, '') + '...';
        }
        const noteH = noteLines.length ? noteLines.length * noteLineH + S1 : 0;
        // As many lines as the space under the band holds, the block centred in it
        const availH = rowH - S2 - 2 * PAD - noteH;
        const maxLines = Math.max(1, Math.floor((availH + S1) / lineH));
        const titleLines = measureStructuredTitle(doc, compactTitleChunks(norm, itemDataObj, unitOf(item)), textW, TITLE_PT).slice(0, maxLines);
        const blockTitleH = titleLines.length * lineH - S1;
        const firstBaseline = top + S2 + PAD + (availH - blockTitleH) / 2 + capH;
        drawMeasuredTitle(doc, titleLines, textX, firstBaseline, lineH, TITLE_PT);
        if (noteLines.length) {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(NOTE_PT);
            doc.setTextColor(90, 90, 90);
            const lastBase = top + rowH - PAD - NOTE_PT * PT * DESC;
            noteLines.forEach((ln, k) => doc.text(ln, textX, lastBase - (noteLines.length - 1 - k) * noteLineH));
        }
    }
}

/**
 * CompactGrid: 3 x 2 packing-label panels per landscape A4 page. Each panel: top horizontal stone colour band
 * flush to panel edge, compact title, large axo beside up to 3 cutouts + colours + weight, codes block
 * (MADE IN MEXICO + barcode + QR, tag line sized to barcode width), and thin bottom branding bar.
 */
async function drawCatalogCompactGridPage(
    doc: any, items: CatalogArtifact[], startIndex: number, _M: number, PW: number, PH: number,
    logos: { rareEarth: LogoData | null; artOfDecor: LogoData | null; onyx: LogoData | null } = { rareEarth: null, artOfDecor: null, onyx: null },
    layout: { cols: number; rows: number; large: boolean; canoe?: boolean } = { cols: 3, rows: 2, large: false },
) {
    // Unified spacing scale (1.5 / 3.0 / 4.5 mm) and 3-tier typography (title 10.5pt, detail 8.5pt, micro 6.5pt)
    const S1 = 1.5, S2 = 3.0, S3 = 4.5;
    const TITLE_PT = layout.canoe ? 14 : 10.5, DETAIL_PT = layout.canoe ? 11 : 8.5, MICRO_PT = 6.5; // Letter Canoe: large text
    const PT = 0.3528, CAP = 0.72, DESC = 0.21;

    const COLS = layout.cols, ROWS = layout.rows;
    // Content area that prints whole on A4 and Letter (see sharedPrintArea).
    const area = sharedPrintArea(PW, PH);
    const gridX0 = area.x0;
    const gridY0 = area.y0;
    const cellW = area.w / COLS;
    const cellH = area.h / ROWS; // equal panel heights
    const PAD = S2; // 3.0 mm inner padding
    const innerW = cellW - 2 * PAD; // 89.0 mm
    const pageItems = items.slice(startIndex, startIndex + COLS * ROWS);

    // Dotted cut guides running edge-to-edge across the sheet
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.setLineDashPattern([0.6, 1.2], 0);
    for (let c = 0; c <= COLS; c++) doc.line(gridX0 + c * cellW, 0, gridX0 + c * cellW, PH);
    for (let r = 0; r <= ROWS; r++) doc.line(0, gridY0 + r * cellH, PW, gridY0 + r * cellH);
    doc.setLineDashPattern([], 0);

    for (let i = 0; i < pageItems.length; i++) {
        const item = pageItems[i];
        const x = gridX0 + (i % COLS) * cellW;
        const y = gridY0 + Math.floor(i / COLS) * cellH;
        const ix = x + PAD;
        const itemDataObj = item.data || item;
        const norm = normalizeInventoryData(itemDataObj);
        const codes: Partial<CatalogArtifact['codes']> = item.codes || calculateCodesAndPrices(itemDataObj, DEFAULT_EXCHANGE_RATE, itemDataObj.workbook || '') || {};
        const barcode = (codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || norm.itemId || '—').trim();

        // 1. Stone colour band: flush to panel top and left/right edges
        const bandH = S2; // 3.0 mm
        drawStoneBand(doc, norm, itemDataObj, x, y, cellW, bandH, 'horizontal');

        // 2. Title (compact runs), up to 3 lines, aligned to shared inner edges
        const capH = TITLE_PT * PT * CAP;
        const descH = TITLE_PT * PT * DESC;
        const lineH = capH + descH + S1;
        // Letter Canoe: the vertical 3rd image sits top-right beside the title, so the title wraps short of it.
        const canoeCuts = layout.canoe ? await loadCanoeCutouts(item, 900) : [];
        const third = canoeCuts[2];
        let h3 = cellH * 0.34, w3 = third ? h3 * third.w / third.h : 0;
        if (w3 > innerW * 0.25) { w3 = innerW * 0.25; h3 = w3 * third!.h / third!.w; }
        const titleW = third ? innerW - w3 - S3 : innerW;
        const titleLines = measureStructuredTitle(doc, compactTitleChunks(norm, itemDataObj, unitOf(item)), titleW, TITLE_PT).slice(0, 3);
        const firstBaseline = y + bandH + S2 + capH;
        drawMeasuredTitle(doc, titleLines, ix, firstBaseline, lineH, TITLE_PT);
        const titleBottom = firstBaseline + (titleLines.length - 1) * lineH + descH;

        // Large Color (owner's mockup, 2026-10-28): colours under the title; the cutouts as the label; a bottom-left
        // block of brand logos, MADE IN MEXICO + tag on one line, then the QR in the corner with a tall barcode to the
        // panel's bottom edge; the axo large in the bottom-right corner, standing on the panel bottom and allowed to
        // overlap the cutouts a little.
        // Letter Canoe (owner's mockup, 2026-11-25): 3rd image (vertical) top-right beside the title; the 1st and 2nd
        // side by side across the middle; the axo bottom-left; bottom-right the logos, MADE IN MEXICO + tag, then QR +
        // a short barcode on the panel bottom.
        if (layout.canoe) {
            const bottom = y + cellH - PAD;
            const sCap = DETAIL_PT * PT * CAP;
            const blockW = Math.min(75, innerW * 0.4), bx = ix + innerW - blockW;

            const qrS = 10.0, qrY = bottom - qrS;
            try {
                const qr = await tagQrDataUrl(barcode.replace(/\s+/g, ''), getVendorColor(barcode));
                if (qr) doc.addImage(qr, 'PNG', bx, qrY, qrS, qrS);
            } catch (e) {}
            const barX = bx + qrS + S1;
            try {
                const canvas = document.createElement('canvas');
                JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 40, lineColor: '#141414' });
                doc.addImage(canvas.toDataURL('image/png'), 'PNG', barX, qrY, ix + innerW - barX, qrS);
            } catch (e) {}

            const lineBase = qrY - S1;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(MICRO_PT);
            doc.setTextColor(30, 41, 59);
            doc.text('MADE IN MEXICO', bx, lineBase);
            const tagX = bx + doc.getTextWidth('MADE IN MEXICO') + S2;
            drawFormattedTagCode(doc, codes, tagX, lineBase, DETAIL_PT, false, itemDataObj, ix + innerW - tagX, DETAIL_PT);

            // Logos: Rare Earth Gallery at the block's left, Art of Decor right-aligned.
            const logoBottom = lineBase - sCap - S2;
            ([[logos.rareEarth, 7.5, blockW * 0.5, false], [logos.artOfDecor, 5.5, blockW * 0.45, true]] as [LogoData | null, number, number, boolean][]).forEach(([lg, maxH, maxW, right]) => {
                if (!lg) return;
                let lw = maxH * lg.aspectRatio, lh = maxH;
                if (lw > maxW) { lw = maxW; lh = maxW / lg.aspectRatio; }
                doc.addImage(lg.dataUrl, 'PNG', right ? ix + innerW - lw : bx, logoBottom - lh, lw, lh);
            });
            const blockTop = logoBottom - 7.5;

            let contentTop = titleBottom + S1;
            const colors = getItemExtractedColors(norm, itemDataObj);
            if (colors.length) {
                const base = contentTop + sCap * 1.25;
                drawCompactColorBubbles(doc, colors.slice(0, 4), ix, base, titleW, DETAIL_PT);
                contentTop = base + sCap * 0.6;
            }

            const top = y + bandH + S2;
            if (third) doc.addImage(third.dataUrl, 'PNG', ix + innerW - w3, top, w3, h3);

            const axoS = Math.min(innerW * 0.3, bottom - blockTop + 8);
            const row = canoeCuts.slice(0, 2);
            const boxTop = Math.max(contentTop, third ? top + h3 : 0) + S2;
            const boxH = Math.max(12, Math.min(blockTop, bottom - axoS) - S2 - boxTop);
            if (row.length) {
                // One common height, centred across the panel.
                const availW = innerW - (row.length - 1) * S3;
                const sumAspect = row.reduce((a, c) => a + c.w / c.h, 0);
                const ch = Math.min(boxH, availW / sumAspect);
                let cx = ix + (availW - ch * sumAspect) / 2;
                for (const c of row) {
                    const cw = ch * c.w / c.h;
                    doc.addImage(c.dataUrl, 'PNG', cx, boxTop + (boxH - ch) / 2, cw, ch);
                    cx += cw + S3;
                }
            }

            try {
                const axo = await getAdvancedAxoDataUrl(norm, itemDataObj);
                if (axo) drawAxoContain(doc, axo, ix, bottom - axoS, axoS, axoS, 0.98);
            } catch (e) {}
            continue;
        }

        if (layout.large) {
            const bottom = y + cellH - PAD;
            const sCap = DETAIL_PT * PT * CAP;
            const blockW = innerW * 0.6;

            // Colours under the title.
            let contentTop = titleBottom + S1;
            const colors = getItemExtractedColors(norm, itemDataObj);
            if (colors.length) {
                const base = contentTop + sCap * 1.25;
                drawCompactColorBubbles(doc, colors.slice(0, 4), ix, base, innerW, DETAIL_PT);
                contentTop = base + sCap * 0.6 + S1;
            }

            // Codes: QR bottom-left corner, barcode beside it to the bottom edge.
            const qrS = 12.0;
            const qrY = bottom - qrS;
            try {
                const qr = await tagQrDataUrl(barcode.replace(/\s+/g, ''), getVendorColor(barcode));
                if (qr) doc.addImage(qr, 'PNG', ix, qrY, qrS, qrS);
            } catch (e) {}
            const barX = ix + qrS + S1, barW = ix + blockW - barX;
            try {
                const canvas = document.createElement('canvas');
                JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 40, lineColor: '#141414' });
                doc.addImage(canvas.toDataURL('image/png'), 'PNG', barX, qrY, barW, qrS);
            } catch (e) {}

            // MADE IN MEXICO and the tag on one line, together as wide as the QR + barcode.
            const lineBase = qrY - S1;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(MICRO_PT);
            doc.setTextColor(30, 41, 59);
            doc.text('MADE IN MEXICO', ix, lineBase);
            const mimW = doc.getTextWidth('MADE IN MEXICO');
            const tagX = ix + mimW + S2;
            drawFormattedTagCode(doc, codes, tagX, lineBase, DETAIL_PT, false, itemDataObj, ix + blockW - tagX, DETAIL_PT);

            // Brand logos above that line: Rare Earth Gallery a little larger than Art of Decor.
            const logoBottom = lineBase - DETAIL_PT * PT * CAP - S2;
            let lx = ix;
            ([[logos.rareEarth, 7.0, blockW * 0.5], [logos.artOfDecor, 6.0, blockW * 0.46]] as [LogoData | null, number, number][]).forEach(([lg, maxH, maxW]) => {
                if (!lg) return;
                let lw = maxH * lg.aspectRatio, lh = maxH;
                if (lw > maxW) { lw = maxW; lh = maxW / lg.aspectRatio; }
                doc.addImage(lg.dataUrl, 'PNG', lx, logoBottom - lh, lw, lh);
                lx += lw + S3;
            });
            const blockTop = logoBottom - 7.0 - S2;

            // Cutouts: the label's main element, centred in the space between the colours and the bottom block.
            const boxTop = contentTop + S1;
            const boxH = Math.max(12, (blockTop - boxTop) * 0.94);
            const cutouts: { dataUrl: string; w: number; h: number }[] = [];
            for (const u of labelCutouts(item)) {
                try {
                    const c = await loadCutout(item, u, 900);
                    if (c && c.dataUrl && c.w && c.h) cutouts.push({ dataUrl: c.dataUrl, w: c.w, h: c.h });
                } catch (e) {}
            }
            if (cutouts.length) {
                const slotW = (innerW - (cutouts.length - 1) * S2) / cutouts.length;
                cutouts.forEach((c, k) => {
                    const aspect = c.w / c.h;
                    let cw = slotW, ch = slotW / aspect;
                    if (ch > boxH) { ch = boxH; cw = boxH * aspect; }
                    doc.addImage(c.dataUrl, 'PNG', ix + k * (slotW + S2) + (slotW - cw) / 2, boxTop + (boxH - ch) / 2, cw, ch);
                });
            }

            // Axo last, bottom-right, standing on the panel bottom.
            const axoS = Math.min(innerW * 0.36, bottom - blockTop + 10);
            try {
                const axo = await getAdvancedAxoDataUrl(norm, itemDataObj);
                if (axo) drawAxoContain(doc, axo, ix + innerW - axoS, bottom - axoS, axoS, axoS, 0.98);
            } catch (e) {}
            continue;
        }

        // 3. Thin branding bar along panel bottom: Rare Earth Gallery and Art of Decor in equal slots
        const brandH = S3; // 4.5 mm
        const brandY = y + cellH - PAD - brandH;
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(ix, brandY - S1, ix + innerW, brandY - S1);
        const slotW = innerW / 2;
        [logos.rareEarth, logos.artOfDecor].forEach((lg, k) => {
            if (!lg) return;
            const maxH = brandH, maxW = slotW - S2;
            let lw = maxH * lg.aspectRatio, lh = maxH;
            if (lw > maxW) { lw = maxW; lh = maxW / lg.aspectRatio; }
            doc.addImage(lg.dataUrl, 'PNG', ix + k * slotW + (slotW - lw) / 2, brandY + (brandH - lh) / 2, lw, lh);
        });

        // 4. Codes block, pinned above the branding bar
        const CODE_GAP = S2; // 3.0 mm
        // Large Color: a smaller codes block (the cutouts are the label), barcode capped at 52 mm.
        const qrSize = layout.large ? 11.0 : 15.0;
        const leftW = layout.large ? Math.min(52, innerW - qrSize - CODE_GAP) : innerW - qrSize - CODE_GAP; // 71.0 mm
        const mimCap = MICRO_PT * PT * CAP;
        const barTop = mimCap + S1;
        const barH = qrSize - barTop;
        const tagCap = DETAIL_PT * PT * CAP;
        const codesH = qrSize + S1 + tagCap;
        const codesY = brandY - S2 - codesH;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(MICRO_PT);
        doc.setTextColor(30, 41, 59);
        doc.text('MADE IN MEXICO', ix, codesY + mimCap);
        try {
            const canvas = document.createElement('canvas');
            JsBarcode(canvas, barcode.replace(/\s+/g, ''), { format: 'CODE128', displayValue: false, margin: 0, height: 32, lineColor: '#141414' });
            doc.addImage(canvas.toDataURL('image/png'), 'PNG', ix, codesY + barTop, leftW, barH);
        } catch (e) {}
        try {
            const qr = await tagQrDataUrl(barcode.replace(/\s+/g, ''), getVendorColor(barcode));
            if (qr) doc.addImage(qr, 'PNG', ix + leftW + (layout.large ? S1 : CODE_GAP), codesY, qrSize, qrSize);
        } catch (e) {}
        drawFormattedTagCode(doc, codes, ix, codesY + codesH, DETAIL_PT, false, itemDataObj, leftW, TITLE_PT);

        // 5. Middle. Color Labels: large axo on the left; up to 3 cutouts, colours and weight on the right.
        //    Large Color: the cutouts fill the whole middle as the label's main element; the colours and weight sit
        //    above MADE IN MEXICO, and the axo takes the space right of the barcode + QR (QR set close to the barcode).
        const sCap = DETAIL_PT * PT * CAP;
        const extractedColors = getItemExtractedColors(norm, itemDataObj);
        const wtKg = parseFloat(norm.weightKg || '0');
        const metaH = (extractedColors.length ? sCap * 1.25 + S1 : 0) + (wtKg > 0 ? sCap + S1 : 0);
        const midTop = titleBottom + S1;
        const midBottom = codesY - S2 - (layout.large ? metaH : 0);
        const midH = Math.max(12, midBottom - midTop);
        const codesRight = ix + leftW + S1 + qrSize;            // Large Color: end of the barcode + QR block
        const axoX = layout.large ? codesRight + S2 : ix;
        const axoW = ix + innerW - axoX;
        const zoneTop = codesY - metaH;                          // the colours line's top
        const zoneBottom = codesY + codesH;
        // Large Color: the axo is large and rises from the codes line into the cutouts' area (drawn after them, so
        // it may overlap them a little), right-aligned to the panel edge.
        const axoS = layout.large ? Math.min(innerW * 0.44, 46) : Math.min(midH, innerW * 0.48);
        const axoY = layout.large ? zoneBottom - axoS : midTop + (midH - axoS) / 2;
        const axoDrawX = layout.large ? ix + innerW - axoS : axoX;
        const drawAxo = async () => {
            try {
                const axo = await getAdvancedAxoDataUrl(norm, itemDataObj);
                if (axo) drawAxoContain(doc, axo, axoDrawX, axoY, axoS, axoS, 0.98);
            } catch (e) {}
        };
        if (!layout.large) await drawAxo();

        const rx = layout.large ? ix : ix + axoS + S2; // 3.0 mm clear gap from axo
        const rw = ix + innerW - rx;
        const metaX = rx;
        const metaW = layout.large ? codesRight - ix : ix + innerW - metaX;
        const cutBoxH = layout.large ? midH * 0.86 : midH - metaH - S1;   // Large Color: a little under the full middle

        let cutoutH = 0;
        const cutouts: { dataUrl: string; w: number; h: number }[] = [];
        for (const u of labelCutouts(item)) {
            try {
                const c = await loadCutout(item, u, layout.large ? 900 : 400);
                if (c && c.dataUrl && c.w && c.h) cutouts.push({ dataUrl: c.dataUrl, w: c.w, h: c.h });
            } catch (e) {}
        }
        if (cutouts.length) {
            const boxH = Math.max(10, cutBoxH);
            const slotW = (rw - (cutouts.length - 1) * S1) / cutouts.length;
            cutouts.forEach((c, k) => {
                const aspect = c.w / c.h;
                let cw = slotW, ch = slotW / aspect;
                if (ch > boxH) { ch = boxH; cw = boxH * aspect; }
                doc.addImage(c.dataUrl, 'PNG', rx + k * (slotW + S1) + (slotW - cw) / 2, midTop + (boxH - ch) / 2, cw, ch);
            });
            cutoutH = boxH + S1;
        }

        if (layout.large) await drawAxo();

        // Colours and weight sit under the cutout, or centred in the column without one (Large Color: above MADE IN MEXICO).
        let metaY = layout.large ? zoneTop - S1 : cutoutH ? midTop + cutoutH : midTop + (midH - metaH) / 2;
        if (extractedColors.length) {
            metaY += sCap * 1.25;
            drawCompactColorBubbles(doc, extractedColors.slice(0, 3), metaX, metaY, metaW, DETAIL_PT);
            metaY += S1;
        }
        if (wtKg > 0) {
            metaY += sCap;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(DETAIL_PT);
            doc.setTextColor(30, 41, 59);
            const kg = `${Math.round(wtKg)} kg`;
            doc.text(kg, metaX, metaY);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(71, 85, 105);
            doc.text(` • ${Math.round(wtKg * 2.20462)} lbs`, metaX + doc.getTextWidth(kg), metaY);
        }
    }
}

/** An item's catalog Type (sizes and shapes folded in, see foldCatalogType) from its resolved product type. */
function catalogTypeOf(norm: any, d: any): { type: string; sizeRank: number; rest: string } {
    return foldCatalogType(resolveCleanProductType(norm, d, norm.shape) || 'Stone Piece', norm.shape);
}

/** The vendor / type / shape / tag an item sorts and page-breaks by. */
function catalogSortKey(item: CatalogArtifact): { vendor: string; book: number; index: number; type: string; sizeRank: number; shape: string; tag: string } {
    const d = item.data || item;
    const norm = normalizeInventoryData(d);
    const codes: any = item.codes || {};
    const tag = (codes.bookBarcodeDisplay || codes.bookBarcode || codes.bookTagId || norm.itemId || norm.vendorId || '').trim().toUpperCase();
    // The vendor is the tag's leading letters ("EM" in "EM826 29OLE -3183MND", "RF" in "RF-038"). Cutting at the
    // first "-" made every displayed tag its own vendor, so each item got its own page and summary.
    const vendor = (norm.vendorId || tag.match(/^[A-Z]+/)?.[0] || '').toUpperCase();
    const t = catalogTypeOf(norm, d);
    const shape = (norm.shape || t.rest || '').toUpperCase();
    // Book and item index count from the tag: "EM826 29OLE" -> book 826, index 29. Untagged items sort last.
    const m = tag.match(/^[A-Z]+-?(\d{3})[\s-]*(\d+)/);
    const book = m ? +m[1] : Infinity, index = m ? +m[2] : Infinity;
    return { vendor, book, index, type: t.type.toUpperCase(), sizeRank: t.sizeRank, shape, tag };
}

/** Photos stored per unit: canoes 3, lamps 2 (on / off), else 1. Same kind text as getItemCutoutPngs. */
function itemPhotosPerUnit(item: CatalogArtifact): number {
    const it: any = item.data || item;
    const norm = normalizeInventoryData(it);
    const kind = `${norm.shape || it.Shape || ''} ${norm.shortDescription || ''} ${norm.generatedType || norm.canonicalType || norm.type || it.Type || ''}`.toLowerCase();
    const desc = (norm.description || norm.title || it.Title || '').toLowerCase();
    return photosPerUnit(kind, /lamp|lantern|pendant|light|sconce/.test(kind) || desc.includes('lamp'));
}

/** Season Catalog grouping: the item's catalog Type, its raw shape (for the hairline figure) and its color name. */
export function seasonKeyOf(item: CatalogArtifact): { type: string; shape: string; color: string } {
    const d = item.data || item;
    const norm = normalizeInventoryData(d);
    const color = String(norm.color || d.color || d.Color || norm.generatedColor || '').trim().toUpperCase();
    return { type: catalogTypeOf(norm, d).type, shape: (norm.shape || d.shape || d.Shape || '').trim(), color };
}

/**
 * Catalog order, shared by the PDF export and the live catalog publisher. Every format sorts by vendor, then the tag's
 * book and item index count (EM826 1, 2, 3...), then type / shape for items that share an index or have no tag.
 * The Season Catalog then groups by Type and color.
 */
export function sortCatalogItems<T extends CatalogArtifact>(items: T[], season: boolean): T[] {
    const sorted = [...items].sort((a, b) => {
        const kA = catalogSortKey(a);
        const kB = catalogSortKey(b);
        const num = (x: number, y: number) => (x === y ? 0 : x < y ? -1 : 1);
        return kA.vendor.localeCompare(kB.vendor) || num(kA.book, kB.book) || num(kA.index, kB.index) || kA.type.localeCompare(kB.type) || kA.sizeRank - kB.sizeRank || kA.shape.localeCompare(kB.shape) || kA.tag.localeCompare(kB.tag);
    });
    // Stable sort: Type, then color, keeping the tag order inside each color
    if (season) sorted.sort((a, b) => {
        const kA = seasonKeyOf(a), kB = seasonKeyOf(b);
        return kA.type.toUpperCase().localeCompare(kB.type.toUpperCase()) || kA.color.localeCompare(kB.color);
    });
    return sorted;
}

/** Season Catalog cover: title and subtitle with the brand logos to their right, a hairline figure + item count per Type,
 * and a full-width band over the bottom 20% made of every item's stone bar as a horizontal stripe (its shades left to right),
 * stacked top to bottom in catalog order. */
function drawSeasonCover(doc: any, results: CatalogArtifact[], PW: number, PH: number, title: string, subtitle: string, logos: (LogoData | null)[] = []) {
    const M = PW > PH ? 50 : 18;
    const bandY = PH * 0.8, bandH = PH - bandY;
    const seg = bandH / Math.max(1, results.length);
    results.forEach((it, k) => {
        const d = it.data || it;
        const shades = getItemBandShades(normalizeInventoryData(d), d);
        const list = shades.length ? shades : ['#CCCCCC'];
        const step = PW / list.length;
        list.forEach((hex, s) => {
            const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
            const n = m ? parseInt(m[1], 16) : 0xcccccc;
            doc.setFillColor((n >> 16) & 255, (n >> 8) & 255, n & 255);
            doc.rect(s * step, bandY + k * seg, step + 0.05, seg + 0.05, 'F');
        });
    });

    // Brand logos, right-aligned on the title line (Rare Earth Gallery, then Art of Decor)
    const logoH = 6.5, logoGap = 7, logoMidY = 28;
    let lx = PW - M;
    for (let li = logos.length - 1; li >= 0; li--) {
        const logo = logos[li];
        if (!logo) continue;
        const h = li === 0 ? logoH * 1.3 : logoH; // Rare Earth Gallery 30% larger (2026-12-03)
        const w = h * logo.aspectRatio;
        lx -= w;
        doc.addImage(logo.dataUrl, 'PNG', lx, logoMidY - h / 2, w, h);
        lx -= logoGap;
    }

    const x0 = M;
    const W = PW - 2 * M;
    const titleW = Math.max(60, lx - x0 - 4);
    let y = 33;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(32);
    doc.setTextColor(15, 23, 42);
    for (const line of doc.splitTextToSize(title || 'Season Catalog', titleW)) { doc.text(line, x0, y); y += 12; }
    if (subtitle) {
        y += 2;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(22);
        for (const line of doc.splitTextToSize(subtitle, titleW)) { doc.text(line, x0, y); y += 9; }
    }

    // One cell per Type, in catalog order: its hairline figure, then how many items it has
    const types = new Map<string, { shape: string; count: number }>();
    for (const it of results) {
        const k = seasonKeyOf(it);
        const t = types.get(k.type);
        if (t) t.count++; else types.set(k.type, { shape: k.shape, count: 1 });
    }
    const n = types.size;
    if (!n) return;
    const cols = PW > PH ? Math.min(n, 6) : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    const rows = Math.ceil(n / cols);
    const top = y + 10, areaH = bandY - 10 - top;
    const cellW = W / cols;
    const cellH = Math.min(cellW + 12, areaH / rows);
    const icon = Math.min(cellW * 0.78, cellH - 13);
    const gridTop = top + (areaH - cellH * rows) / 2;
    [...types].forEach(([type, { shape, count }], i) => {
        const cx = x0 + (i % cols) * cellW + cellW / 2;
        const cy = gridTop + Math.floor(i / cols) * cellH;
        const canonId = canonicalType(type, shape).id || type.toLowerCase().replace(/\s+/g, '-');
        const png = getHairlineIconDataUrl(canonId, null, '#1E293B');
        if (png) doc.addImage(png, 'PNG', cx - icon / 2, cy, icon, icon);
        // Type (shape) name under the figure, then its item count
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        doc.text(doc.splitTextToSize(type.toUpperCase(), cellW - 4)[0] || '', cx, cy + icon + 4, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(30, 41, 59);
        doc.text(String(count), cx, cy + icon + 10, { align: 'center' });
    });
}

export async function exportCatalogPdf(
    results: CatalogArtifact[], 
    config: { title: string; method: 'grid' | 'single' | 'compact' | 'compactGrid' | 'largeColor' | 'ribbonCanoe' | 'letterCanoe' | 'flatRibbon' | 'season'; subtitle?: string; logo?: string; exportType?: 'regular' | 'catalog'; includeSummary?: boolean; control?: boolean; /** false: no document_jobs record (the signed-out public tag page cannot save one). */ track?: boolean },
    onProgress?: (p: number, s: string) => void,
    output: 'download' | 'blob' = 'download',
    onStats?: (stats: CatalogExportStats) => void,
) {
    const job = async () => {
    onProgress?.(5, 'Preparing Catalog...');
    // Season Catalog: landscape catalog page per item, sorted Type > color, a cover and a summary per Type
    const isSeason = config.method === 'season';
    const exportType = isSeason ? 'catalog' : (config.exportType || 'regular');
    // Control pages (Label Print Studio) never carry a summary
    const includeSummary = config.includeSummary !== false && !config.control;

    results = sortCatalogItems(results, isSeason);

    // Warm every image before drawing. A grid page only ever draws the first
    // three of an item, so do not pay to decode the rest.
    //
    // Which items those are is decided per item by its own exportType, not by
    // config.method: in catalogue mode the loop below gives a grid item one
    // page and every other item one page PER IMAGE. Keying this on
    // config.method warmed three images for items whose pages then asked for
    // all of them, so images four onward still loaded one at a time at draw
    // time -- the exact serialisation this warm-up exists to remove.
    if (sessionDepth === 0) imgDataCache.clear();
    await preloadItemsHexMaps(results);
    const wanted = catalogWantedImages(results, exportType, config.method);
    const warmed = await prefetchImgData(wanted, (n, total, failed) => {
        const missing = failed > 0 ? ` (${failed} unavailable)` : '';
        onProgress?.(5 + Math.round((n / total) * 20), `Loading images ${n}/${total}${missing}...`);
    });
    onStats?.(warmed);

    // jsPDF assembles the finished PDF as ONE JavaScript string (Array.join in
    // buildDocument), so the whole document is bounded by V8's maximum string
    // length, around 512MB. Overshooting throws "Invalid string length" only at
    // the very end -- which is how a 483-item catalogue managed to fail after
    // thirteen minutes of work with nothing to show for it. Every image is
    // already decoded by this point, so the size is knowable now: check it here
    // and fail in seconds, with the number and a batch size that would fit,
    // rather than at the finish line with a stack trace.
    // From this run's own stats rather than the whole cache: inside a session the
    // cache also holds the next document's images, and counting those here would
    // trip the guard on a document that fits perfectly well.
    const payloadChars = warmed.payloadChars;
    const MAX_PAYLOAD_CHARS = 320_000_000;
    if (payloadChars > MAX_PAYLOAD_CHARS) {
        const mb = Math.round(payloadChars / 1_048_576);
        const fits = Math.max(1, Math.floor(results.length * (MAX_PAYLOAD_CHARS / payloadChars)));
        throw new Error(
            `Too large for one PDF: ${results.length} items carry about ${mb}MB of image data, ` +
            `and a single PDF tops out near 300MB. Try batches of about ${fits} items.`
        );
    }
    // Grid method triggers horizontal landscape layout with multiple images per page
    // Single method triggers vertical portrait layout with one single image per sheet
    // Compact method triggers vertical portrait layout with 9 compact items per page
    // CompactGrid: the compact catalog as 6 packing-label panels per landscape page
    // LargeColor: the same label as CompactGrid, 4 per portrait page, the cutouts as its main element
    const isLargeColor = config.method === 'largeColor';
    // Canoe formats (US Letter, 2 labels a page, all 3 canoe angles): Ribbon Canoe landscape, Letter Canoe portrait
    const isRibbonCanoe = config.method === 'ribbonCanoe';
    const isLetterCanoe = config.method === 'letterCanoe';
    const isLetter = isRibbonCanoe || isLetterCanoe;
    const isCompactGrid = config.method === 'compactGrid';
    const isFlatRibbon = config.method === 'flatRibbon'; // Ribbon Labels size (7 per portrait A4), canoe layout
    const isCompactMode = config.method === 'compact' || isCompactGrid || isLargeColor || isLetter || isFlatRibbon;
    const isLandscape = config.method === 'grid' || isCompactGrid || isRibbonCanoe || isSeason;
    const PW = isLetter ? (isLandscape ? 279.4 : 215.9) : isLandscape ? 297 : 210;
    const PH = isLetter ? (isLandscape ? 215.9 : 279.4) : isLandscape ? 210 : 297;
    const M = 12;
    const doc = new jsPDF({ orientation: isLandscape ? 'landscape' : 'portrait', unit: 'mm', format: isLetter ? 'letter' : 'a4' });

    // No Onyx-mx logo in exported PDFs (2026-12-03): the footer carries Rare Earth Gallery and Art of Decor only
    let [artOfDecorLogo, rareEarthLogo] = await Promise.all([
        loadLogoData(ART_OF_DECOR_LOGO),
        import('./rareEarthLogo').then(({ RARE_EARTH_LOGO }) => loadLogoData(RARE_EARTH_LOGO))
    ]);
    let logoData = artOfDecorLogo;
    
    let globalPageNum = 0;
    const footer = (doc: any) => { 
        globalPageNum++; 
        
        if (isCompactMode) {
            // Only first summary page gets full footer with logos and page count; all item pages have NO footer
            // Without a summary, page 1 is already an item page, so it gets no footer either.
            if (globalPageNum === 1 && includeSummary) {
                doc.setDrawColor(228, 228, 231);
                doc.setLineWidth(0.2);
                doc.line(M, PH - 16, PW - M, PH - 16);

                const mimTextX = M;
                doc.setFontSize(8);
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(30, 41, 59);
                const mimText = 'MADE IN MEXICO';
                doc.text(mimText, mimTextX, PH - 8.5);

                doc.setFontSize(7.5);
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(148, 163, 184);
                doc.text(`·   Page ${globalPageNum}`, mimTextX + doc.getTextWidth(mimText) + 3, PH - 8.5);

                const aodTargetH = 7.5;
                const aodW = artOfDecorLogo ? Math.min(28, aodTargetH * artOfDecorLogo.aspectRatio) : 24;
                const aodH = artOfDecorLogo ? aodW / artOfDecorLogo.aspectRatio : aodTargetH;

                const regTargetH = 9.0;
                const regW = rareEarthLogo ? Math.min(38, regTargetH * rareEarthLogo.aspectRatio) : 34;
                const regH = rareEarthLogo ? regW / rareEarthLogo.aspectRatio : regTargetH;

                let currX = PW - M;

                if (artOfDecorLogo) {
                    currX -= aodW;
                    const aodY = PH - 8.5 - aodH / 2;
                    doc.addImage(artOfDecorLogo.dataUrl, 'PNG', currX, aodY, aodW, aodH);
                    currX -= 6;
                }

                if (rareEarthLogo) {
                    currX -= regW;
                    const regY = PH - 8.5 - regH / 2;
                    doc.addImage(rareEarthLogo.dataUrl, 'PNG', currX, regY, regW, regH);
                }
            }
            return;
        }

        if (config.method === 'single' || exportType === 'catalog') {
            // Hairline divider across footer
            doc.setDrawColor(228, 228, 231);
            doc.setLineWidth(0.2);
            doc.line(M, PH - 16, PW - M, PH - 16);

            const mimTextX = M;
            doc.setFontSize(8);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(30, 41, 59);
            const mimText = 'MADE IN MEXICO';
            doc.text(mimText, mimTextX, PH - 8.5);

            doc.setFontSize(7.5);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(148, 163, 184);
            doc.text(`·   Page ${globalPageNum}`, mimTextX + doc.getTextWidth(mimText) + 3, PH - 8.5);

            // Right side: Rare Earth Gallery (bigger) and Art of Decor aligned to right edge
            const aodTargetH = 7.5;
            const aodW = artOfDecorLogo ? Math.min(28, aodTargetH * artOfDecorLogo.aspectRatio) : 24;
            const aodH = artOfDecorLogo ? aodW / artOfDecorLogo.aspectRatio : aodTargetH;

            const regTargetH = 9.0;
            const regW = rareEarthLogo ? Math.min(38, regTargetH * rareEarthLogo.aspectRatio) : 34;
            const regH = rareEarthLogo ? regW / rareEarthLogo.aspectRatio : regTargetH;

            let currX = PW - M;

            if (artOfDecorLogo) {
                currX -= aodW;
                const aodY = PH - 8.5 - aodH / 2;
                doc.addImage(artOfDecorLogo.dataUrl, 'PNG', currX, aodY, aodW, aodH);
                currX -= 6;
            }

            if (rareEarthLogo) {
                currX -= regW;
                const regY = PH - 8.5 - regH / 2;
                doc.addImage(rareEarthLogo.dataUrl, 'PNG', currX, regY, regW, regH);
            }
        }
    };

    let isFirstPage = true;
    const addPage = () => {
        if (isFirstPage) { isFirstPage = false; } else { doc.addPage(); }
        doc.setFillColor(255, 255, 255); doc.rect(0, 0, PW, PH, 'F'); 
        footer(doc);
    };

    const totalItems = results.length;
    let processedCount = 0;

    /** Compact pages: items fill every page in sorted order (no vendor or type breaks); per-vendor summaries come first. */
    const renderCompactRuns = async (vendorSummaries: boolean) => {
        const itemsPerPage = isLetter ? 2 : isLargeColor ? 4 : isCompactGrid ? 6 : config.control ? 12 : 7;
        if (vendorSummaries) {
            const byVendor = new Map<string, CatalogArtifact[]>();
            for (const it of results) {
                const v = catalogSortKey(it).vendor || 'Vendor';
                byVendor.set(v, [...(byVendor.get(v) || []), it]);
            }
            const cursor = { y: null as number | null };
            for (const [v, list] of byVendor) {
                onProgress?.(8, `Summary ${v}...`);
                await drawCatalogSummaryPages(doc, list, M, PW, PH, addPage, isLandscape, config.title, v, cursor, true);
            }
        }
        // One label per unit of a qty-N item; the summaries above and the totals use the originals.
        // Control pages list each item once with its total quantity (owner, 2026-12-11).
        const labels = config.control ? results : expandUnits(results);
        const totalPages = Math.ceil(labels.length / itemsPerPage);
        // Control pages: load the next page's images while this one draws
        const prepPage = (p: number) => Promise.all(labels.slice(p * itemsPerPage, (p + 1) * itemsPerPage).map(prepareControlRow));
        let nextPrep = config.control && totalPages > 0 ? prepPage(0) : null;
        for (let page = 0; page < totalPages; page++) {
            addPage();
            onProgress?.(Math.round(10 + ((page + 1) / totalPages) * 85), `Rendering compact page ${page + 1}/${totalPages}...`);
            await yieldToUi();
            if (isCompactGrid || isLargeColor || isLetterCanoe) await drawCatalogCompactGridPage(doc, labels, page * itemsPerPage, M, PW, PH, { rareEarth: rareEarthLogo, artOfDecor: artOfDecorLogo, onyx: null },
                isLetterCanoe ? { cols: 1, rows: 2, large: true, canoe: true } : isLargeColor ? { cols: 2, rows: 2, large: true } : undefined);
            else if (config.control && nextPrep) {
                const rows = await nextPrep;
                nextPrep = page + 1 < totalPages ? prepPage(page + 1) : null;
                await drawControlRibbonPage(doc, labels, page * itemsPerPage, itemsPerPage, PW, PH, rows);
            }
            else if (isFlatRibbon) await drawFlatRibbonPage(doc, labels, page * itemsPerPage, itemsPerPage, PW, PH, { rareEarth: rareEarthLogo, artOfDecor: artOfDecorLogo });
            else if (isRibbonCanoe) await drawRibbonCanoePage(doc, labels, page * itemsPerPage, itemsPerPage, PW, PH, { rareEarth: rareEarthLogo, artOfDecor: artOfDecorLogo });
            else await drawRibbonPage(doc, labels, page * itemsPerPage, itemsPerPage, PW, PH, { rareEarth: rareEarthLogo, artOfDecor: artOfDecorLogo });
        }
    };

    if (isSeason) {
        // Cover: no footer, nothing but the titles, the Type figures and the stone strip
        isFirstPage = false;
        globalPageNum++;
        drawSeasonCover(doc, results, PW, PH, config.title, config.subtitle || '', [rareEarthLogo, artOfDecorLogo]);
        const byType = new Map<string, CatalogArtifact[]>();
        for (const it of results) {
            const t = seasonKeyOf(it).type;
            byType.set(t, [...(byType.get(t) || []), it]);
        }
        const summaryTitle = [config.title, config.subtitle].filter(Boolean).join(' · ');
        // Summary axo cells link to their item's first page; item pages come later, so the links are added at the end
        const axoLinks: SummaryAxoLink[] = [];
        const itemPage = new Map<CatalogArtifact, number>();
        for (const [type, list] of byType) {
            if (includeSummary) {
                onProgress?.(Math.round(5 + (processedCount / totalItems) * 85), `Summary ${type}...`);
                await drawCatalogSummaryPages(doc, list, M, PW, PH, addPage, true, summaryTitle, type, { y: null }, false, true, axoLinks);
            }
            for (const item of list) {
                processedCount++;
                onProgress?.(Math.round(5 + (processedCount / totalItems) * 85), `Processing Item ${processedCount}/${totalItems}...`);
                await yieldToUi();
                for (let pg = 0; pg < itemCatalogPages(item); pg++) {
                    addPage();
                    if (pg === 0) itemPage.set(item, doc.getCurrentPageInfo().pageNumber);
                    await drawCatalogHubPageLandscapeGrid(doc, item, M, PW, PH, { current: processedCount, total: totalItems }, true, pg);
                }
            }
        }
        for (const l of axoLinks) {
            const target = itemPage.get(l.item);
            if (!target) continue;
            doc.setPage(l.page);
            doc.link(l.x, l.y, l.w, l.h, { pageNumber: target });
        }
        doc.setPage(doc.getNumberOfPages());
    } else if (exportType === 'catalog') {
        if (isCompactMode) {
            // Compact: a summary per vendor (no general one), then that vendor's pages.
            await renderCompactRuns(includeSummary);
        } else {
            if (includeSummary) {
                onProgress?.(5, 'Generating summary...');
                await yieldToUi(true);
                await drawCatalogSummaryPages(doc, results, M, PW, PH, addPage, isLandscape, config.title);
                await yieldToUi(true);
            }
            for (let i = 0; i < results.length; i++) {
                const item = results[i];
                processedCount++;
                onProgress?.(Math.round(5 + (processedCount / totalItems) * 85), `Processing Item ${processedCount}/${totalItems}...`);
                await yieldToUi();

                if (isLandscape) {
                    // HORIZONTAL PAGE: MULTIPLE CLEAN ROOM IMAGES PER PAGE
                    for (let pg = 0; pg < itemCatalogPages(item); pg++) {
                        addPage();
                        await drawCatalogHubPageLandscapeGrid(doc, item, M, PW, PH, { current: i + 1, total: totalItems }, false, pg);
                    }
                } else {
                    // VERTICAL PAGE: one page per item (multi-quantity canoes / lamps: one per 2 units) with its own photos
                    for (let pg = 0; pg < itemCatalogPages(item); pg++) {
                        addPage();
                        await drawCatalogHubPagePortrait(doc, item, M, PW, PH, { current: i + 1, total: totalItems }, 0, false, pg);
                    }
                }
            }
        }
    } else {
        // --- COMPACT OR ONE IMAGE PER PAGE ---
        if (isCompactMode) {
            await renderCompactRuns(false);
        } else for (let i = 0; i < results.length; i++) {
            const item = results[i];
            const imgs = getItemImages(item);
            processedCount++;
            onProgress?.(Math.round(5 + (processedCount / totalItems) * 85), `Processing Item ${processedCount}/${totalItems}...`);
            await yieldToUi();

            if (imgs.length === 0) {
                addPage();
                const specY = await drawHeader(doc, item, M, PW, M - 6, exportType);
                
                // Draw large axonometric icon in place of image
                const norm = normalizeInventoryData(item.data || item);
                const shapeStr = norm.shape || '';
                const descStr = norm.shortDescription || norm.description || '';
                let wCm = parseFloat(norm.widthCm) || 0;
                let hCm = parseFloat(norm.heightCm) || 0;
                let dCm = parseFloat(norm.lengthCm) || 0;
                
                if (wCm || hCm || dCm) {
                    try {
                        const axoDataUrl = await generateAxonometricDataUrl(wCm, hCm, dCm, shapeStr, descStr, resolveItemColor(item.data || item), true, (await resolveItemFullHexMap(item.data || item)) || undefined, { noSaturationBoost: true });
                        if (axoDataUrl) {
                            const cw = PW - M * 2 - 4;
                            const ch = PH - specY - 28;
                            const axoSize = Math.min(cw * 0.8, ch * 0.8, 160);
                            const axoX = M + 4 + (cw - axoSize) / 2;
                            const axoY = specY + 4 + (ch - axoSize) / 2;
                            doc.addImage(axoDataUrl, 'JPEG', axoX, axoY, axoSize, axoSize);
                        }
                    } catch (e) {
                        console.error("Failed to draw large axonometric box", e);
                    }
                }
            } else {
                for (let j = 0; j < imgs.length; j++) {
                    addPage();
                    const specY = await drawHeader(doc, item, M, PW, M - 6, exportType, { current: j + 1, total: imgs.length });
                    
                    const imgUrl = imgs[j];
                    const d = await loadImgData(imgUrl, 800, false, '#FFFFFF', 6);
                    const imgW = PW - M * 2 - 4;
                    const imgH = PH - specY - 24;
                    if (d) {
                        drawContain(doc, d, M + 4, specY + 4, imgW, imgH, 0.90);
                    }
                }
            }
        }
    }
    onProgress?.(95, 'Finalizing Catalogue...');
    await yieldToUi(true);
    
    if (output === 'blob') {
        const blob = doc.output('blob');
        onProgress?.(100, 'Catalogue Ready');
        return blob;
    }

    const safeTitle = (config.title || 'ArtOfDecor').replace(/[<>:"/\\|?*]/g, '').replace(/\s+/g, '_');
    doc.save(`${safeTitle}_${new Date().toISOString().slice(0, 10)}.pdf`);
    onProgress?.(100, 'Catalogue Downloaded');
    };
    if (config.track === false) return job();
    return trackDocumentJob({
        templateId: 'pdf-inventory-sheet',
        kind: 'pdf',
        season: '826',
        getSnapshot: () => results
    }, job);
}
