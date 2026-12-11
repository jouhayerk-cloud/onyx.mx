import { jsPDF } from 'jspdf';
import JsBarcode from 'jsbarcode';
import {
    drawAxoContain,
    drawContain,
    drawStoneBand,
    getAdvancedAxoDataUrl,
    getHairlineIconDataUrl,
    getItemCutoutPngs,
    loadCutout,
    loadImgData,
    loadLogoData,
    prefetchImgData,
    sharedPrintArea,
    tagQrDataUrl,
    yieldToUi
} from './pdfExport';
import {
    cmToImperial,
    collectExportImages,
    getItemPaddedVolume,
    getProductCategoryAndType,
    normalizeInventoryData,
    calculateCodesAndPrices,
    onyxRound
} from './utils';
import {
    getDynamicCrateIdComponents,
    getSafeCrateFilename,
    parseCrateBruteWeight,
    type DynamicCrateIdComponents
} from './crateNaming';
import { resolveItemTag } from '../components/ui/ItemTag';
import { findInventoryByRow } from './inventoryIndex';
import { vendors, DEFAULT_EXCHANGE_RATE } from './consts';
import { trackDocumentJob } from '../features/print/jobTracking';

export interface CrateCatalogOverride {
    bruteWeight?: number | null;
    notes?: string;
}

export interface CrateCatalogOptions {
    title?: string;
    shipmentNotes?: string;
    branding?: 'MultiBrand' | 'ArtOfDecor' | 'RareEarth';
    includeAxoSummary?: boolean;
    includeManifest?: boolean;
    mode?: 'blob' | 'download';
    overrides?: Record<string, CrateCatalogOverride>;
    onProgress?: (pct: number, status?: string) => void;
}

/** Live site the QR codes open: crate.html?crateid= is the standalone online crate manifest, ?tagid= the public item page. */
export const LIVE_APP_URL = 'https://jouhayerk-cloud.github.io/onyx.mx/';
export const crateManifestUrl = (crateId: string) => `${LIVE_APP_URL}crate.html?crateid=${encodeURIComponent(crateId)}`;

export interface CatalogPreparedItem {
    rowId: string;
    qty: number;
    cleanHead: string;
    cleanNumber: string;
    cleanTagDisplay: string;
    cleanBarcodeValue: string;
    /** Landed-cost cypher that completes the tagid. */
    landedCode: string;
    /** Retail USD, 0 when the item has no cost. */
    retailUsd: number;
    acqCode: string;
    /** Full printed tag: TAGID-retailAcq, e.g. EM826 29OLE-3183MND. */
    fullTagLine: string;
    vendorColor: string;
    vendorInk: string;
    title: string;
    shape: string;
    canonType: string;
    material: string;
    color: string;
    widthCm: number;
    heightCm: number;
    lengthCm: number;
    unitWeightKg: number;
    totalWeightKg: number;
    packetIn: string;
    cutoutUrl: string;
    /** One PNG per packed unit (length = qty); units without their own photo repeat the last one. */
    cutoutUrls: string[];
    fallbackPhotoUrl: string;
    norm: any;
    rawData: any;
}

export interface CatalogPreparedCrate {
    id: string;
    dynamicId: string;
    idParts: DynamicCrateIdComponents;
    kind: 'crate' | 'pallet' | 'box';
    kindLabel: string;
    packedDateLabel: string;
    widthCm: number;
    lengthCm: number;
    heightCm: number;
    volumeM3: number;
    fillPct: number;
    netWeightKg: number;
    bruteWeightKg?: number;
    notes: string;
    nestedCount: number;
    skuCount: number;
    totalUnits: number;
    primaryVendorColor: string;
    items: CatalogPreparedItem[];
}

export interface CrateCatalogExportResult {
    blob: Blob;
    blobUrl: string;
    filename: string;
    crateCount: number;
    skuCount: number;
    totalUnits: number;
}

/**
 * Full printed tag, TAGID-retailAcq (e.g. "EM826 29OLE-3183MND"): the tag display plus the retail USD and the
 * acquisition code. A public page has no cost, so it falls back to the stored retail / AQ code.
 */
export function buildFullTagLine(rawData: any, workbook: string, tagDisplay?: string): { retailUsd: number; acqCode: string; fullTagLine: string } {
    const norm = normalizeInventoryData(rawData);
    let display = tagDisplay;
    if (!display) {
        const tag = resolveItemTag(rawData, { workbook });
        display = `${(tag.head || String(norm.vendor_id || 'ONYX')).toUpperCase()} ${String(tag.number || norm.itemNumber || '').trim()}${tag.code || ''}`.trim();
    }
    const codes = calculateCodesAndPrices(rawData, DEFAULT_EXCHANGE_RATE, workbook);
    const retailUsd = parseFloat(String(codes.bookRetail !== '-' ? codes.bookRetail : rawData.book_retail ?? '').replace(/[^0-9.]/g, '')) || 0;
    const storedAq = String(codes.bookAqCode !== '-' ? codes.bookAqCode : norm.book_aq_code ?? '').trim();
    const acqCode = storedAq && storedAq !== '-' ? storedAq : '';
    const priceSuffix = `${retailUsd > 0 ? onyxRound(retailUsd) : ''}${acqCode}`;
    return { retailUsd, acqCode, fullTagLine: priceSuffix ? `${display}-${priceSuffix}` : display };
}

function hexToRgb(hex: string): [number, number, number] {
    const clean = (hex || '#334155').replace('#', '').trim();
    if (!/^[0-9a-f]{6}$/i.test(clean)) return [51, 65, 85];
    return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16)
    ];
}

function contrastTextRgb(hex: string): [number, number, number] {
    const [r, g, b] = hexToRgb(hex);
    const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luma > 0.58 ? [15, 23, 42] : [255, 255, 255];
}

function fitText(doc: any, text: string, maxW: number): string {
    const s = String(text || '');
    if (doc.getTextWidth(s) <= maxW) return s;
    let out = s;
    while (out.length > 1 && doc.getTextWidth(out + '…') > maxW) {
        out = out.slice(0, -1);
    }
    return out + (out.length < s.length ? '…' : '');
}

function classifyCrateKind(crate: any): { kind: 'crate' | 'pallet' | 'box'; label: string } {
    const isBox =
        crate?.type === 'cardboard' ||
        (Number(crate?.width_cm) === 38 && Number(crate?.length_cm) === 41 && Number(crate?.height_cm) === 38);
    if (isBox) return { kind: 'box', label: 'CARDBOARD BOX' };
    const isPallet =
        crate?.type === 'pallet' ||
        ((Number(crate?.height_cm) || 0) <= 40 && crate?.type !== 'cardboard');
    if (isPallet) return { kind: 'pallet', label: 'FREIGHT PALLET' };
    return { kind: 'crate', label: 'WOODEN CRATE' };
}

/** Code128 as used on the catalog labels: slate bars on white, no human-readable text. */
export function buildCleanBarcodeDataUrl(codeValue: string): string | null {
    const safe = String(codeValue || '').replace(/[^A-Za-z0-9-]/g, '');
    if (!safe) return null;
    try {
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, safe, {
            format: 'CODE128',
            displayValue: false,
            margin: 2,
            height: 38,
            width: 2, // whole pixels: a fractional width anti-aliases bars to grey and hurts scanning
            background: '#ffffff',
            lineColor: '#0f172a'
        });
        return canvas.toDataURL('image/png');
    } catch {
        return null;
    }
}

/**
 * Draws a crisp 30-degree isometric crate / pallet / box wireframe in jsPDF vectors.
 */
function drawIsoCrateWireframe(
    doc: any,
    x: number,
    y: number,
    w: number,
    h: number,
    dims: { wCm: number; lCm: number; hCm: number; kind: 'crate' | 'pallet' | 'box'; accentHex: string }
) {
    const wCm = Math.max(10, dims.wCm || 80);
    const lCm = Math.max(10, dims.lCm || 80);
    const rawHCm = Math.max(10, dims.hCm || 80);
    const hCm = dims.kind === 'pallet' ? Math.min(rawHCm, 20) : rawHCm;

    const c30 = Math.cos(Math.PI / 6);
    const s30 = Math.sin(Math.PI / 6);

    const projRaw = (px: number, py: number, pz: number) => ({
        u: (px - py) * c30,
        v: (px + py) * s30 - pz
    });

    const corners = [
        projRaw(0, 0, 0),
        projRaw(wCm, 0, 0),
        projRaw(0, lCm, 0),
        projRaw(wCm, lCm, 0),
        projRaw(0, 0, hCm),
        projRaw(wCm, 0, hCm),
        projRaw(0, lCm, hCm),
        projRaw(wCm, lCm, hCm)
    ];

    const minU = Math.min(...corners.map(c => c.u));
    const maxU = Math.max(...corners.map(c => c.u));
    const minV = Math.min(...corners.map(c => c.v));
    const maxV = Math.max(...corners.map(c => c.v));

    const spanU = Math.max(1, maxU - minU);
    const spanV = Math.max(1, maxV - minV);
    const pad = 1.6;
    const scale = Math.min((w - 2 * pad) / spanU, (h - 2 * pad) / spanV);

    const ox = x + (w - spanU * scale) / 2 - minU * scale;
    const oy = y + (h - spanV * scale) / 2 - minV * scale;

    const p = (px: number, py: number, pz: number): [number, number] => {
        const raw = projRaw(px, py, pz);
        return [ox + raw.u * scale, oy + raw.v * scale];
    };

    const [b00, b10, b01, b11] = [p(0, 0, 0), p(wCm, 0, 0), p(0, lCm, 0), p(wCm, lCm, 0)];
    const [t00, t10, t01, t11] = [p(0, 0, hCm), p(wCm, 0, hCm), p(0, lCm, hCm), p(wCm, lCm, hCm)];

    const [ar, ag, ab] = hexToRgb(dims.accentHex);

    // Subtle faces (architectural architectural light fill)
    doc.setFillColor(248, 250, 252);
    doc.triangle(t00[0], t00[1], t10[0], t10[1], t11[0], t11[1], 'F');
    doc.triangle(t00[0], t00[1], t11[0], t11[1], t01[0], t01[1], 'F');

    doc.setFillColor(241, 245, 249);
    doc.triangle(t01[0], t01[1], t11[0], t11[1], b11[0], b11[1], 'F');
    doc.triangle(t01[0], t01[1], b11[0], b11[1], b01[0], b01[1], 'F');

    doc.setFillColor(226, 232, 240);
    doc.triangle(t10[0], t10[1], t11[0], t11[1], b11[0], b11[1], 'F');
    doc.triangle(t10[0], t10[1], b11[0], b11[1], b10[0], b10[1], 'F');

    // Dashed hidden back edges
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.18);
    if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([0.9, 0.9], 0);
    }
    doc.line(b00[0], b00[1], b10[0], b10[1]);
    doc.line(b00[0], b00[1], b01[0], b01[1]);
    doc.line(b00[0], b00[1], t00[0], t00[1]);
    if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
    }

    // Crisp slate-800 hairline visible wireframe
    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.32);
    doc.line(t00[0], t00[1], t10[0], t10[1]);
    doc.line(t10[0], t10[1], t11[0], t11[1]);
    doc.line(t11[0], t11[1], t01[0], t01[1]);
    doc.line(t01[0], t01[1], t00[0], t00[1]);
    doc.line(t01[0], t01[1], b01[0], b01[1]);
    doc.line(t11[0], t11[1], b11[0], b11[1]);
    doc.line(t10[0], t10[1], b10[0], b10[1]);
    doc.line(b01[0], b01[1], b11[0], b11[1]);
    doc.line(b11[0], b11[1], b10[0], b10[1]);

    // Vendor accent brace on front face for crates or runner bar for pallets
    doc.setDrawColor(ar, ag, ab);
    doc.setLineWidth(0.38);
    if (dims.kind === 'crate') {
        doc.line(t01[0], t01[1], b11[0], b11[1]);
    } else if (dims.kind === 'pallet') {
        const mid0: [number, number] = [(t01[0] + b01[0]) / 2, (t01[1] + b01[1]) / 2];
        const mid1: [number, number] = [(t11[0] + b11[0]) / 2, (t11[1] + b11[1]) / 2];
        doc.line(mid0[0], mid0[1], mid1[0], mid1[1]);
    }
}

/**
 * Prepares sanitized, crate data (full tagids, retail USD, acquisition code) for Crate Catalog PDF generation.
 */
export function buildCrateCatalogData(
    crates: any[],
    allCrates: any[],
    allInventory: any[],
    overrides?: Record<string, CrateCatalogOverride>
): CatalogPreparedCrate[] {
    return crates.map(crate => {
        const idParts = getDynamicCrateIdComponents(crate, allCrates, allInventory);
        const { kind, label: kindLabel } = classifyCrateKind(crate);
        const rawDate = crate.updated_at || crate.date;
        const parsedDate = rawDate ? new Date(rawDate) : null;
        const packedDateLabel =
            parsedDate && !isNaN(parsedDate.getTime())
                ? parsedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                : '';

        const collectedItems: CatalogPreparedItem[] = [];
        let usedVolCm3 = 0;
        let netWeightKg = 0;
        let nestedCount = 0;

        const walkCrate = (node: any, isRoot: boolean, packetInLabel: string, visited: Set<string>) => {
            if (!node || visited.has(node.id)) return;
            visited.add(node.id);

            if (node.inventory_ids) {
                String(node.inventory_ids)
                    .split(',')
                    .filter(Boolean)
                    .forEach(entry => {
                        const [id, qtyStr] = entry.split(':');
                        const qty = parseInt(qtyStr || '1', 10) || 1;
                        const inv = findInventoryByRow(allInventory, id.trim());
                        if (!inv) return;

                        const rawData = inv.data || inv;
                        const norm = normalizeInventoryData(rawData);
                        const itemWb = String(norm.workbook || (idParts.is826 ? '826' : '326')).replace(/^v/i, '');

                        // Complete tagid (head + number + landed code), plus retail USD and acquisition code
                        const tag = resolveItemTag(rawData, { workbook: itemWb });
                        const cleanHead = (tag.head || String(norm.vendor_id || 'ONYX')).toUpperCase();
                        const cleanNumber = String(tag.number || norm.itemNumber || inv.row || '').trim();
                        const landedCode = tag.code || '';
                        const cleanTagDisplay = `${cleanHead} ${cleanNumber}${landedCode}`.trim();
                        const cleanBarcodeValue = (tag.barcode || `${cleanHead}${cleanNumber}${landedCode}`).replace(/[^A-Za-z0-9-]/g, '');
                        const { retailUsd, acqCode, fullTagLine } = buildFullTagLine(rawData, itemWb, cleanTagDisplay);

                        const unitW = parseFloat(String(norm.weightKg || rawData.weight_kg || '0')) || 0;
                        const widthCm = parseFloat(String(norm.widthCm || rawData.width_cm || '0')) || 0;
                        const heightCm = parseFloat(String(norm.heightCm || rawData.height_cm || '0')) || 0;
                        const lengthCm = parseFloat(String(norm.lengthCm || rawData.length_cm || '0')) || 0;

                        if (isRoot) {
                            usedVolCm3 += getItemPaddedVolume(rawData, qty);
                        }
                        netWeightKg += unitW * qty;

                        const cutoutUrls = getItemCutoutPngs(inv);
                        // Each packed unit gets its own cutout (unit k of the item's stock qty), falling back to the primary one.
                        const stockQty = parseInt(norm.quantity || rawData.quantity || '', 10) || qty;
                        const unitCutouts: string[] = [];
                        for (let k = 1; k <= qty; k++) {
                            const u = getItemCutoutPngs(inv, { k, n: Math.max(stockQty, qty) })[0] || cutoutUrls[k - 1] || unitCutouts[k - 2] || cutoutUrls[0] || '';
                            unitCutouts.push(u);
                        }
                        const exportPhotos = collectExportImages(norm);
                        const shape = String(norm.shape || rawData.shape || '').trim();
                        const shortDesc = String(norm.shortDescription || norm.description || '').trim();
                        const title =
                            shape && shortDesc && shape.toLowerCase() !== shortDesc.toLowerCase()
                                ? `${shape} - ${shortDesc}`
                                : shape || shortDesc || 'Onyx Piece';

                        const cat = getProductCategoryAndType({ ...rawData, ...norm });

                        collectedItems.push({
                            rowId: String(inv.row || id),
                            qty,
                            cleanHead,
                            cleanNumber,
                            cleanTagDisplay,
                            cleanBarcodeValue,
                            landedCode,
                            retailUsd,
                            acqCode,
                            fullTagLine,
                            vendorColor: tag.color || '#334155',
                            vendorInk: tag.ink || '#ffffff',
                            title,
                            shape: shape || cat.type || 'Piece',
                            canonType: String(norm.generatedType || rawData.type || cat.type.split('>').pop()?.trim() || shape || 'Object'),
                            material: String(norm.material || rawData.material || '').trim(),
                            color: String(norm.color || rawData.color || '').trim(),
                            widthCm,
                            heightCm,
                            lengthCm,
                            unitWeightKg: unitW,
                            totalWeightKg: unitW * qty,
                            packetIn: packetInLabel,
                            cutoutUrl: cutoutUrls[0] || '',
                            cutoutUrls: unitCutouts,
                            fallbackPhotoUrl: exportPhotos[0] || '',
                            norm,
                            rawData
                        });
                    });
            }

            const children = allCrates.filter(c => c.parent_id === node.id);
            children.forEach(child => {
                nestedCount += 1;
                if (isRoot) {
                    usedVolCm3 += (Number(child.width_cm) || 0) * (Number(child.length_cm) || 0) * (Number(child.height_cm) || 0);
                }
                const childId = getDynamicCrateIdComponents(child, allCrates, allInventory).formatted;
                walkCrate(child, false, childId, visited);
            });
        };

        walkCrate(crate, true, '', new Set<string>());

        const widthCm = Number(crate.width_cm) || 0;
        const lengthCm = Number(crate.length_cm) || 0;
        const heightCm = Number(crate.height_cm) || 0;
        const internalVol = Math.max(1, widthCm * lengthCm * heightCm);
        const fillPct = Math.min(100, (usedVolCm3 / internalVol) * 100);

        const ov = overrides?.[crate.id];
        const savedBrute =
            ov?.bruteWeight !== undefined
                ? (ov.bruteWeight && ov.bruteWeight > 0 ? ov.bruteWeight : undefined)
                : parseCrateBruteWeight(crate);
        const notes =
            ov?.notes !== undefined
                ? ov.notes.trim()
                : String(crate.description || '').trim();

        const firstVendor = idParts.vendors[0];
        const primaryVendorColor =
            (firstVendor && (vendors as any)[firstVendor]?.color) || '#0f172a';

        return {
            id: String(crate.id),
            dynamicId: idParts.formatted,
            idParts,
            kind,
            kindLabel,
            packedDateLabel,
            widthCm,
            lengthCm,
            heightCm,
            volumeM3: (widthCm * lengthCm * heightCm) / 1_000_000,
            fillPct,
            netWeightKg,
            bruteWeightKg: savedBrute,
            notes,
            nestedCount,
            skuCount: collectedItems.length,
            totalUnits: collectedItems.reduce((s, it) => s + it.qty, 0),
            primaryVendorColor,
            // Grouped by type, then by tag id within a type (numeric-aware: EM826 9 before EM826 10).
            items: collectedItems.sort((a, b) =>
                a.canonType.localeCompare(b.canonType, 'en', { sensitivity: 'base' }) ||
                a.cleanTagDisplay.localeCompare(b.cleanTagDisplay, 'en', { numeric: true })
            )
        };
    });
}

function drawPageFooter(
    doc: any,
    x0: number,
    yEnd: number,
    w: number,
    leftLabel: string,
    pageNum: number,
    totalPages: number
) {
    const footerY = yEnd - 3;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(x0, footerY - 3.6, x0 + w, footerY - 3.6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(fitText(doc, leftLabel, w - 26), x0, footerY);
    doc.setFont('helvetica', 'bold');
    doc.text(`${pageNum} / ${totalPages}`, x0 + w, footerY, { align: 'right' });
}

function drawCrateIdBadge(
    doc: any,
    x: number,
    y: number,
    crateData: CatalogPreparedCrate
): number {
    let curX = x;
    const h = 6.2;

    if (crateData.idParts.date) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        const dw = doc.getTextWidth(crateData.idParts.date) + 4;
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.2);
        doc.rect(curX, y, dw, h, 'FD');
        doc.setTextColor(15, 23, 42);
        doc.text(crateData.idParts.date, curX + dw / 2, y + 4.3, { align: 'center' });
        curX += dw;
    }

    for (const v of crateData.idParts.vendors) {
        const bgHex = (vendors as any)[v]?.color || '#334155';
        const [r, g, b] = hexToRgb(bgHex);
        const [trc, tgc, tbc] = contrastTextRgb(bgHex);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        const vw = doc.getTextWidth(v) + 4.4;
        doc.setFillColor(r, g, b);
        doc.rect(curX, y, vw, h, 'F');
        doc.setTextColor(trc, tgc, tbc);
        doc.text(v, curX + vw / 2, y + 4.3, { align: 'center' });
        curX += vw;
    }

    if (crateData.idParts.seqNumber > 0) {
        const seqStr = crateData.idParts.is826
            ? `${crateData.idParts.seqNumber}-826`
            : String(crateData.idParts.seqNumber);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        const sw = doc.getTextWidth(seqStr) + 4.8;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.2);
        doc.rect(curX, y, sw, h, 'FD');
        doc.setTextColor(15, 23, 42);
        doc.text(seqStr, curX + sw / 2, y + 4.3, { align: 'center' });
        curX += sw;
    }

    return curX - x;
}

/**
 * Exports a printable Crate Catalog PDF containing:
 * - Multi-crate overview (when >1 crate)
 * - Hairline Axonometric Summary Page per crate (dimensions, net & saved brute weight, editable notes, 4-col axo grid)
 * - Detailed Crate Manifest per crate (side-by-side PNG Cutouts + 3D Axo silhouette, stone color swatch, cypher-free tag & scan codes)
 */
export async function exportCrateCatalogPdf(
    crates: any[],
    allCrates: any[],
    allInventory: any[],
    options: CrateCatalogOptions = {}
): Promise<CrateCatalogExportResult> {
    const prepared = buildCrateCatalogData(crates, allCrates, allInventory, options.overrides);
    if (prepared.length === 0) {
        throw new Error('No crates selected for Crate Catalog export.');
    }
    const totalSkuCount = prepared.reduce((s, c) => s + c.skuCount, 0);
    const totalUnitsAll = prepared.reduce((s, c) => s + c.totalUnits, 0);
    const firstCrate = prepared[0];
    const primaryLogisticsId = prepared.length === 1 && firstCrate ? firstCrate.id : undefined;

    const reportProgress = (pct: number, status?: string) => {
        options.onProgress?.(Math.min(100, Math.max(0, Math.round(pct))), status);
    };

    const runExport = async (): Promise<CrateCatalogExportResult> => {
        reportProgress(4, 'Preparing Crate Catalog items...');
        await yieldToUi(true);

        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
        const PW = 210;
        const PH = 297;
        const area = sharedPrintArea(PW, PH);
        const { x0, y0, w: W, h: H } = area;
        const yEnd = y0 + H;

        // Brand logo (respect optional branding choice, default the all-brands REG logo; no Onyx-mx logo in PDFs, 2026-12-03)
        const base = (import.meta as any).env?.BASE_URL || '/';
        const logoFile =
            options.branding === 'ArtOfDecor'
                ? 'ArtOfDecorLogo.png'
                : options.branding === 'RareEarth'
                ? 'REG_Logo.png'
                : 'REG_Logo.png';
        const logoData = await loadLogoData(`${base}${logoFile}`).catch(() => null);

        // Prefetch primary cutout (or fallback clean photo) for all items concurrently
        reportProgress(12, 'Loading PNG cutouts...');
        const uniqueUrls: string[] = [];
        for (const c of prepared) {
            for (const it of c.items) {
                for (const url of [...it.cutoutUrls, it.cutoutUrl || it.fallbackPhotoUrl]) {
                    if (url && !uniqueUrls.includes(url)) uniqueUrls.push(url);
                }
            }
        }
        if (uniqueUrls.length > 0) {
            await prefetchImgData(uniqueUrls, (done, total) => {
                const pct = 12 + (done / Math.max(1, total)) * 24;
                reportProgress(pct, `Loading PNG cutouts (${done}/${total})...`);
            });
        }

        const includeAxoSummary = options.includeAxoSummary !== false;
        const includeManifest = options.includeManifest !== false;
        const docTitle =
            options.title?.trim() ||
            (prepared.length === 1 && firstCrate ? `Crate Catalog · ${firstCrate.dynamicId}` : 'Crate Catalog · Shipment Inventory');

        let hasAnyPage = false;
        const pageFooters: Array<{ page: number; leftLabel: string }> = [];

        const ensureNewPage = (leftFooterLabel: string): number => {
            if (hasAnyPage) {
                doc.addPage('a4', 'portrait');
            }
            hasAnyPage = true;
            const currentPage = doc.getNumberOfPages();
            pageFooters.push({ page: currentPage, leftLabel: leftFooterLabel });
            return y0;
        };

        // ── Optional Shipment Overview Page when exporting multiple crates ────
        if (prepared.length > 1) {
            let curY = ensureNewPage(`ONYX.MX · ${docTitle}`);

            // Header bar
            doc.setFillColor(248, 250, 252);
            doc.setDrawColor(203, 213, 225);
            doc.setLineWidth(0.25);
            doc.roundedRect(x0, curY, W, 24, 2, 2, 'FD');

            if (logoData?.dataUrl) {
                const lw = Math.min(26, 7 * logoData.aspectRatio);
                const logoFmt = logoData.dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
                doc.addImage(logoData.dataUrl, logoFmt, x0 + 4, curY + 3.5, lw, 7, undefined, 'FAST');
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text('CRATE CATALOG · SHIPMENT OVERVIEW', x0 + (logoData ? 34 : 4), curY + 7);

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(13);
            doc.setTextColor(15, 23, 42);
            doc.text(fitText(doc, docTitle, W - 54), x0 + 4, curY + 15.5);

            const totalNet = prepared.reduce((s, c) => s + c.netWeightKg, 0);
            const totalBrute = prepared.reduce((s, c) => s + (c.bruteWeightKg || 0), 0);
            const bruteEntered = prepared.filter(c => c.bruteWeightKg && c.bruteWeightKg > 0).length;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.2);
            doc.setTextColor(71, 85, 105);
            const statsLine = `${prepared.length} Crates  ·  ${totalSkuCount} SKUs  ·  ${totalUnitsAll} Units  ·  Net ${totalNet.toFixed(1)} kg  ·  Brute ${
                bruteEntered > 0 ? `${totalBrute.toFixed(1)} kg (${bruteEntered}/${prepared.length})` : '—'
            }`;
            doc.text(statsLine, x0 + 4, curY + 21);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), x0 + W - 4, curY + 7, { align: 'right' });

            curY += 27;

            if (options.shipmentNotes?.trim()) {
                const splitNotes = doc.splitTextToSize(`Notes: ${options.shipmentNotes.trim()}`, W - 8);
                const nh = Math.max(9, splitNotes.length * 3.8 + 4);
                doc.setFillColor(248, 250, 252);
                doc.setDrawColor(203, 213, 225);
                doc.setLineWidth(0.2);
                doc.roundedRect(x0, curY, W, nh, 1.5, 1.5, 'FD');
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(8);
                doc.setTextColor(51, 65, 85);
                doc.text(splitNotes, x0 + 4, curY + 5);
                curY += nh + 4;
            }

            // 3-column hairline crate overview cards
            const cols = 3;
            const gap = 3;
            const cardW = (W - (cols - 1) * gap) / cols;
            const cardH = 38;

            for (let i = 0; i < prepared.length; i++) {
                const c = prepared[i];
                const col = i % cols;
                if (col === 0 && i > 0) curY += cardH + gap;
                if (curY + cardH > yEnd - 8) {
                    curY = ensureNewPage(`ONYX.MX · ${docTitle}`);
                }
                const cx = x0 + col * (cardW + gap);
                doc.setFillColor(255, 255, 255);
                doc.setDrawColor(203, 213, 225);
                doc.setLineWidth(0.2);
                doc.roundedRect(cx, curY, cardW, cardH, 1.5, 1.5, 'FD');

                drawIsoCrateWireframe(doc, cx + 3.5, curY + 3, 18, 16, {
                    wCm: c.widthCm,
                    lCm: c.lengthCm,
                    hCm: c.heightCm,
                    kind: c.kind,
                    accentHex: '#334155'
                });

                doc.setFont('helvetica', 'bold');
                doc.setFontSize(9);
                doc.setTextColor(15, 23, 42);
                doc.text(fitText(doc, c.dynamicId, cardW - 25), cx + 23, curY + 7);

                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7);
                doc.setTextColor(100, 116, 139);
                doc.text(`${c.widthCm}×${c.lengthCm}×${c.heightCm} cm`, cx + 23, curY + 11.5);
                doc.text(`${c.skuCount} SKUs · ${c.totalUnits} units`, cx + 23, curY + 15.5);

                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7.5);
                doc.setTextColor(15, 23, 42);
                const wLine = `Net: ${c.netWeightKg.toFixed(1)} kg  ·  Brute: ${c.bruteWeightKg ? `${c.bruteWeightKg.toFixed(1)} kg` : '—'}`;
                doc.text(fitText(doc, wLine, cardW - 7), cx + 3.8, curY + 24.5);

                if (c.notes) {
                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(7);
                    doc.setTextColor(71, 85, 105);
                    const nLines = doc.splitTextToSize(c.notes, cardW - 7).slice(0, 2);
                    doc.text(nLines, cx + 3.8, curY + 29.5);
                }
            }
        }

        // ── Render Each Crate: Section 1 (Axo Summary) + Section 2 (Manifest) ──
        const totalCrates = Math.max(1, prepared.length);

        for (let cIdx = 0; cIdx < prepared.length; cIdx++) {
            const c = prepared[cIdx];
            const footerLabel = `ONYX.MX · CRATE CATALOG · ${c.dynamicId} · Net ${c.netWeightKg.toFixed(1)} kg · Brute ${
                c.bruteWeightKg ? `${c.bruteWeightKg.toFixed(1)} kg` : '—'
            }`;

            const crateQrUrl = await tagQrDataUrl(crateManifestUrl(c.id)).catch(() => null);

            const drawSummaryCompactHeader = (startY: number, continued: boolean): number => {
                doc.setFillColor(248, 250, 252);
                doc.setDrawColor(203, 213, 225);
                doc.setLineWidth(0.2);
                doc.roundedRect(x0, startY, W, 12, 1.5, 1.5, 'FD');

                drawCrateIdBadge(doc, x0 + 3, startY + 2.9, c);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(8.5);
                doc.setTextColor(71, 85, 105);
                doc.text(
                    continued ? `${c.kindLabel} · AXONOMETRIC SUMMARY (CONT.)` : `${c.kindLabel} · AXONOMETRIC SUMMARY`,
                    x0 + W - 3,
                    startY + 7.2,
                    { align: 'right' }
                );
                return startY + 15;
            };

            // ── SECTION 1: Hairline Axonometric Summary Page ───────────────────
            if (includeAxoSummary) {
                let curY = ensureNewPage(footerLabel);

                // Top Architectural Crate Header (35mm tall)
                const hdrH = 35;
                doc.setFillColor(255, 255, 255);
                doc.setDrawColor(148, 163, 184);
                doc.setLineWidth(0.25);
                doc.roundedRect(x0, curY, W, hdrH, 2, 2, 'FD');

                if (logoData?.dataUrl) {
                    const lw = Math.min(22, 5.5 * logoData.aspectRatio);
                    const logoFmt = logoData.dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
                    doc.addImage(logoData.dataUrl, logoFmt, x0 + 4.5, curY + 2.8, lw, 5.5, undefined, 'FAST');
                }
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7.2);
                doc.setTextColor(100, 116, 139);
                doc.text(`CRATE CATALOG · ${c.kindLabel}${c.packedDateLabel ? ` · ${c.packedDateLabel}` : ''}`, x0 + (logoData ? 29 : 4.5), curY + 6.4);

                drawCrateIdBadge(doc, x0 + 4.5, curY + 10.5, c);

                // 4 Metric Boxes along lower row of header
                const metricY = curY + 19.5;
                const metricH = 12.5;
                const metricsAreaW = W - 56;
                const mColW = (metricsAreaW - 6) / 4;
                const metricItems = [
                    { label: 'DIMENSIONS', value: `${c.widthCm}×${c.lengthCm}×${c.heightCm} cm` },
                    { label: 'NET WEIGHT', value: `${c.netWeightKg > 0 ? c.netWeightKg.toFixed(1) : '—'} kg` },
                    { label: 'BRUTE WEIGHT', value: `${c.bruteWeightKg ? `${c.bruteWeightKg.toFixed(1)} kg` : 'Not Set'}` },
                    { label: 'LOAD · FILL', value: `${c.skuCount} SKUs · ${c.totalUnits} u (${c.fillPct.toFixed(0)}%)` }
                ];

                metricItems.forEach((m, idx) => {
                    const mx = x0 + 4.5 + idx * (mColW + 2);
                    doc.setFillColor(idx === 2 ? 241 : 248, idx === 2 ? 245 : 250, idx === 2 ? 249 : 252);
                    doc.setDrawColor(203, 213, 225);
                    doc.setLineWidth(0.18);
                    doc.roundedRect(mx, metricY, mColW, metricH, 1.2, 1.2, 'FD');

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(6.2);
                    doc.setTextColor(100, 116, 139);
                    doc.text(m.label, mx + 2.2, metricY + 4.3);

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(8.2);
                    doc.setTextColor(15, 23, 42);
                    doc.text(fitText(doc, m.value, mColW - 4.4), mx + 2.2, metricY + 9.8);
                });

                // Right column of Header: Iso Crate Wireframe + Crate QR
                drawIsoCrateWireframe(doc, x0 + W - 49, curY + 2.5, 23, hdrH - 5, {
                    wCm: c.widthCm,
                    lCm: c.lengthCm,
                    hCm: c.heightCm,
                    kind: c.kind,
                    accentHex: '#334155'
                });
                if (crateQrUrl) {
                    doc.addImage(crateQrUrl, 'PNG', x0 + W - 24, curY + 5, 20.5, 20.5, undefined, 'FAST');
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(5.8);
                    doc.setTextColor(100, 116, 139);
                    doc.text('CRATE SCAN', x0 + W - 13.75, curY + 29, { align: 'center' });
                }

                curY += hdrH + 3;

                // Editable Notes Box
                const combinedNotes = [c.notes, prepared.length === 1 ? options.shipmentNotes?.trim() : '']
                    .filter(Boolean)
                    .join(' · ');
                if (combinedNotes) {
                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(8);
                    const lines = doc.splitTextToSize(combinedNotes, W - 22).slice(0, 4);
                    const notesH = Math.max(8.5, lines.length * 3.8 + 3.5);
                    doc.setFillColor(248, 250, 252);
                    doc.setDrawColor(203, 213, 225);
                    doc.setLineWidth(0.2);
                    doc.roundedRect(x0, curY, W, notesH, 1.2, 1.2, 'FD');

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(6.8);
                    doc.setTextColor(100, 116, 139);
                    doc.text('NOTES:', x0 + 3, curY + 5.2);

                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(8);
                    doc.setTextColor(15, 23, 42);
                    doc.text(lines, x0 + 16, curY + 5.2);

                    curY += notesH + 3;
                }

                // Compact Hairline Type Breakdown Strip (up to 6 grouped types cleanly on Page 1)
                interface TypeBucket {
                    type: string;
                    canonId: string;
                    shape: string;
                    skus: number;
                    units: number;
                    weightKg: number;
                    sampleItem: CatalogPreparedItem;
                }
                const bucketMap = new Map<string, TypeBucket>();
                for (const it of c.items) {
                    const key = it.shape || it.canonType;
                    const existing = bucketMap.get(key);
                    if (existing) {
                        existing.skus += 1;
                        existing.units += it.qty;
                        existing.weightKg += it.totalWeightKg;
                    } else {
                        bucketMap.set(key, {
                            type: key,
                            canonId: it.canonType,
                            shape: it.shape,
                            skus: 1,
                            units: it.qty,
                            weightKg: it.totalWeightKg,
                            sampleItem: it
                        });
                    }
                }
                const buckets = Array.from(bucketMap.values()).sort((a, b) => b.units - a.units);

                if (buckets.length > 0 && buckets.length <= 10) {
                    const thH = 5.5;
                    const rowH = 7.4;
                    doc.setFillColor(238, 241, 245);
                    doc.setDrawColor(203, 213, 225);
                    doc.setLineWidth(0.2);
                    doc.rect(x0, curY, W, thH, 'FD');

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(6.6);
                    doc.setTextColor(71, 85, 105);
                    doc.text('ITEM TYPE (HAIRLINE)', x0 + 3, curY + 3.8);
                    doc.text('STONE', x0 + W * 0.56, curY + 3.8);
                    doc.text('SKUS', x0 + W * 0.74, curY + 3.8, { align: 'right' });
                    doc.text('UNITS', x0 + W * 0.86, curY + 3.8, { align: 'right' });
                    doc.text('WEIGHT', x0 + W - 3, curY + 3.8, { align: 'right' });
                    curY += thH;

                    const shownBuckets = buckets.slice(0, 6);
                    for (let bi = 0; bi < shownBuckets.length; bi++) {
                        const b = shownBuckets[bi];
                        if (bi % 2 === 1) {
                            doc.setFillColor(248, 250, 252);
                            doc.rect(x0, curY, W, rowH, 'F');
                        }
                        doc.setDrawColor(226, 232, 240);
                        doc.setLineWidth(0.15);
                        doc.line(x0, curY + rowH, x0 + W, curY + rowH);

                        let hIcon: string | null = null;
                        try {
                            hIcon = getHairlineIconDataUrl(b.canonId, b.shape, '#1E293B', 'transparent');
                        } catch {}
                        if (hIcon) {
                            doc.addImage(hIcon, 'PNG', x0 + 2.5, curY + 0.7, 6, 6, undefined, 'FAST');
                        }
                        doc.setFont('helvetica', 'bold');
                        doc.setFontSize(7.6);
                        doc.setTextColor(15, 23, 42);
                        doc.text(fitText(doc, b.type, W * 0.44), x0 + 10.5, curY + 4.8);

                        try {
                            drawStoneBand(doc, b.sampleItem.norm, b.sampleItem.rawData, x0 + W * 0.56, curY + 1.5, 14, 4.4, 'horizontal');
                        } catch {}

                        doc.setFont('helvetica', 'normal');
                        doc.setFontSize(7.6);
                        doc.setTextColor(51, 65, 85);
                        doc.text(String(b.skus), x0 + W * 0.74, curY + 4.8, { align: 'right' });
                        doc.setFont('helvetica', 'bold');
                        doc.text(String(b.units), x0 + W * 0.86, curY + 4.8, { align: 'right' });
                        doc.setFont('helvetica', 'normal');
                        doc.text(`${b.weightKg.toFixed(1)} kg`, x0 + W - 3, curY + 4.8, { align: 'right' });
                        curY += rowH;
                    }
                    curY += 4;
                }

                // 4-Column Hairline Axonometric Summary Element Grid
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7.2);
                doc.setTextColor(71, 85, 105);
                doc.text(`AXONOMETRIC SUMMARY · ${c.items.length} PACKED ELEMENT(S)`, x0, curY);
                curY += 2.5;

                // Borderless 6-col grid: no cell containers, minimal padding, more elements per page
                const cols = 6;
                const cellW = W / cols;
                const cellPad = 0.6;
                const axoSize = cellW - cellPad * 2;
                const labelH = 6.2;
                const cellH = axoSize + labelH;
                const bottomLimit = yEnd - 7;

                const totalGridRows = Math.ceil(c.items.length / cols);
                for (let r = 0; r < totalGridRows; r++) {
                    if (curY + cellH > bottomLimit) {
                        curY = ensureNewPage(footerLabel);
                        curY = drawSummaryCompactHeader(curY, true);
                    }

                    const slice = c.items.slice(r * cols, (r + 1) * cols);
                    const axos = await Promise.all(
                        slice.map(it =>
                            getAdvancedAxoDataUrl(it.norm, it.rawData, {
                                showBoundingBox: true,
                                showDimensionLabels: true,
                                showMeasurementTicks: true,
                                hairlineColor: '#334155',
                                unit: 'cm',
                                noSaturationBoost: true
                            }).catch(() => null)
                        )
                    );

                    for (let col = 0; col < slice.length; col++) {
                        const it = slice[col];
                        const axoUrl = axos[col];
                        const cx = x0 + col * cellW;

                        if (axoUrl) {
                            drawAxoContain(doc, axoUrl, cx + cellPad, curY, axoSize, axoSize, 1.04);
                        } else {
                            const fb = getHairlineIconDataUrl(it.canonType, it.shape, '#334155', 'transparent');
                            if (fb) drawAxoContain(doc, fb, cx + cellPad, curY, axoSize, axoSize, 0.8);
                        }

                        // Qty as plain text, no pills
                        doc.setFont('helvetica', 'bold');
                        doc.setFontSize(6.6);
                        doc.setTextColor(15, 23, 42);
                        doc.text(`×${it.qty}`, cx + cellW - cellPad, curY + 2.8, { align: 'right' });

                        const labelTop = curY + axoSize;
                        doc.setFontSize(6.4);
                        doc.text(fitText(doc, it.cleanTagDisplay, cellW - 1.5), cx + cellW / 2, labelTop + 2.4, { align: 'center' });

                        doc.setFont('helvetica', 'normal');
                        doc.setFontSize(5.2);
                        doc.setTextColor(100, 116, 139);
                        const dimsLabel = it.widthCm && it.lengthCm && it.heightCm
                            ? `${it.widthCm}×${it.lengthCm}×${it.heightCm}cm · ${it.totalWeightKg.toFixed(1)}kg`
                            : `${it.totalWeightKg.toFixed(1)} kg`;
                        doc.text(fitText(doc, dimsLabel, cellW - 1.5), cx + cellW / 2, labelTop + 5.0, { align: 'center' });
                    }

                    curY += cellH;
                    await yieldToUi();
                }
            }

            // ── SECTION 2: Detailed Crate Manifest (Axo + PNG Cutouts) ──
            if (includeManifest && c.items.length > 0) {
                const drawManifestHeader = (startY: number): number => {
                    drawCrateIdBadge(doc, x0, startY, c);

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(7.4);
                    doc.setTextColor(15, 23, 42);
                    doc.text('DETAILED CRATE MANIFEST · PNG CUTOUTS + AXO', x0 + W, startY + 3.6, { align: 'right' });

                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(6.6);
                    doc.setTextColor(71, 85, 105);
                    const subMetrics = `${c.widthCm}×${c.lengthCm}×${c.heightCm} cm  ·  Net: ${c.netWeightKg.toFixed(1)} kg  ·  Brute: ${
                        c.bruteWeightKg ? `${c.bruteWeightKg.toFixed(1)} kg` : '—'
                    }  ·  ${c.skuCount} SKUs / ${c.totalUnits} Units`;
                    doc.text(fitText(doc, subMetrics, W), x0, startY + 9.6);
                    doc.setDrawColor(148, 163, 184);
                    doc.setLineWidth(0.2);
                    doc.line(x0, startY + 11.2, x0 + W, startY + 11.2);

                    return startY + 12.6;
                };

                let curY = ensureNewPage(footerLabel);
                curY = drawManifestHeader(curY);

                // Borderless rows separated by a hairline: [unit cutouts ...] [axo] [specs] [qty/QR/barcode]
                const rowH = 30;
                const rowGap = 1.6;
                const bottomLimit = yEnd - 7;
                const MAX_CUTOUTS = 8;

                for (let idx = 0; idx < c.items.length; idx++) {
                    if (curY + rowH > bottomLimit) {
                        curY = ensureNewPage(footerLabel);
                        curY = drawManifestHeader(curY);
                    }

                    const it = c.items[idx];

                    // One cutout per unit (capped), plus axo + QR, loaded concurrently
                    const unitUrls = (it.cutoutUrls.length ? it.cutoutUrls : [it.cutoutUrl || it.fallbackPhotoUrl]).slice(0, MAX_CUTOUTS);
                    const loadOne = async (url: string) => {
                        if (!url) return null;
                        const img = await loadCutout(it.rawData, url, 360).catch(() => null);
                        if (img?.dataUrl) return img;
                        return it.fallbackPhotoUrl ? loadImgData(it.fallbackPhotoUrl, 360, false).catch(() => null) : null;
                    };
                    const [cutoutImgs, axoUrl, qrUrl] = await Promise.all([
                        Promise.all(unitUrls.map(loadOne)),
                        getAdvancedAxoDataUrl(it.norm, it.rawData, {
                            showBoundingBox: true,
                            showDimensionLabels: true,
                            showMeasurementTicks: true,
                            hairlineColor: '#334155',
                            unit: 'cm',
                            noSaturationBoost: true
                        }).catch(() => null),
                        tagQrDataUrl(`${LIVE_APP_URL}?tagid=${encodeURIComponent(it.cleanBarcodeValue)}`).catch(() => null)
                    ]);
                    const barcodeUrl = buildCleanBarcodeDataUrl(it.cleanBarcodeValue);

                    // Bottom hairline only
                    doc.setDrawColor(226, 232, 240);
                    doc.setLineWidth(0.18);
                    doc.line(x0, curY + rowH + rowGap / 2, x0 + W, curY + rowH + rowGap / 2);

                    // Unit cutouts strip
                    const mediaH = rowH - 1;
                    const cutAreaX = x0 + 2;
                    const cutAreaW = 70;
                    const slotW = Math.min(mediaH, cutAreaW / Math.max(1, cutoutImgs.length));
                    if (cutoutImgs.some(img => img?.dataUrl)) {
                        cutoutImgs.forEach((img, k) => {
                            if (img?.dataUrl) drawContain(doc, img, cutAreaX + k * slotW, curY + 0.5, slotW - 0.6, mediaH, 0.98);
                        });
                    } else {
                        doc.setFont('helvetica', 'bold');
                        doc.setFontSize(5.8);
                        doc.setTextColor(148, 163, 184);
                        doc.text('NO PNG CUTOUT', cutAreaX + cutAreaW / 2, curY + rowH / 2, { align: 'center' });
                    }
                    if (it.qty > MAX_CUTOUTS) {
                        doc.setFont('helvetica', 'bold');
                        doc.setFontSize(6);
                        doc.setTextColor(71, 85, 105);
                        doc.text(`+${it.qty - MAX_CUTOUTS}`, cutAreaX + cutAreaW, curY + rowH - 1, { align: 'right' });
                    }

                    // Smaller axo
                    const axoSize = 22;
                    const axoX = cutAreaX + cutAreaW + 2;
                    const axoY = curY + (rowH - axoSize) / 2;
                    if (axoUrl) {
                        drawAxoContain(doc, axoUrl, axoX, axoY, axoSize, axoSize, 1.06);
                    } else {
                        const hIcon = getHairlineIconDataUrl(it.canonType, it.shape, '#334155', 'transparent');
                        if (hIcon) drawAxoContain(doc, hIcon, axoX, axoY, axoSize, axoSize, 0.82);
                    }

                    // Spec column
                    const specX = axoX + axoSize + 3;
                    const rightColW = 24;
                    const specW = W - (specX - x0) - rightColW - 2.5;

                    // Tag id as plain text: HEAD NUMBER+LANDED CODE (no vendor colour)
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(7);
                    doc.setTextColor(15, 23, 42);
                    doc.text(it.cleanTagDisplay, specX, curY + 4.6);
                    const tagW = doc.getTextWidth(it.cleanTagDisplay);

                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(6.2);
                    doc.setTextColor(148, 163, 184);
                    doc.text(`#${idx + 1}`, specX + tagW + 2.5, curY + 4.6);

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(8);
                    doc.setTextColor(15, 23, 42);
                    doc.text(fitText(doc, it.title, specW), specX, curY + 10);

                    const stoneBandY = curY + 12;
                    const bandW = Math.min(22, specW * 0.4);
                    try {
                        drawStoneBand(doc, it.norm, it.rawData, specX, stoneBandY, bandW, 2.6, 'horizontal');
                    } catch {}
                    const stoneText = [it.color, it.material].filter(Boolean).join(' · ') || 'Natural Onyx';
                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(6.4);
                    doc.setTextColor(71, 85, 105);
                    doc.text(fitText(doc, stoneText, specW - bandW - 2), specX + bandW + 2, stoneBandY + 2.2);

                    const metricDims =
                        it.widthCm && it.lengthCm && it.heightCm
                            ? `${it.widthCm} × ${it.heightCm} × ${it.lengthCm} cm`
                            : 'Dims: —';
                    const impDims =
                        it.widthCm && it.lengthCm && it.heightCm
                            ? `(${cmToImperial(it.widthCm)} × ${cmToImperial(it.heightCm)} × ${cmToImperial(it.lengthCm)})`
                            : '';
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(6.6);
                    doc.setTextColor(15, 23, 42);
                    doc.text(fitText(doc, `${metricDims} ${impDims}`.trim(), specW), specX, stoneBandY + 6.4);

                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(6.4);
                    doc.setTextColor(71, 85, 105);
                    const wtLine = `Unit: ${it.unitWeightKg > 0 ? it.unitWeightKg.toFixed(1) : '—'} kg  ·  Total: ${
                        it.totalWeightKg > 0 ? it.totalWeightKg.toFixed(1) : '—'
                    } kg`;
                    doc.text(fitText(doc, wtLine, specW), specX, stoneBandY + 9.8);

                    if (it.packetIn) {
                        doc.setFont('helvetica', 'bold');
                        doc.setFontSize(6);
                        doc.setTextColor(2, 132, 199);
                        doc.text(fitText(doc, `Packed inside: ${it.packetIn}`, specW), specX, stoneBandY + 13.2);
                    }

                    // Right scan column: qty text, QR, barcode (no badge container)
                    const rx = x0 + W - rightColW;
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(8.6);
                    doc.setTextColor(15, 23, 42);
                    doc.text(`QTY ×${it.qty}`, rx + rightColW / 2, curY + 4.2, { align: 'center' });
                    if (qrUrl) {
                        doc.addImage(qrUrl, 'PNG', rx + (rightColW - 8) / 2, curY + 5.6, 8, 8, undefined, 'FAST');
                    }
                    if (barcodeUrl) {
                        doc.addImage(barcodeUrl, 'PNG', rx, curY + 15, rightColW, 5.6, undefined, 'FAST');
                    }
                    doc.setFontSize(5.6);
                    doc.setTextColor(71, 85, 105);
                    doc.text(fitText(doc, it.fullTagLine, rightColW), rx + rightColW / 2, curY + 23.4, { align: 'center' });

                    curY += rowH + rowGap;

                    const frac = ((cIdx + (idx + 1) / Math.max(1, c.items.length)) / totalCrates) * 58;
                    reportProgress(38 + frac, `Rendering ${c.dynamicId} (${idx + 1}/${c.items.length})...`);
                    await yieldToUi();
                }
            }
        }

        // Stamp page numbers on every page
        const totalPages = doc.getNumberOfPages();
        for (const pf of pageFooters) {
            doc.setPage(pf.page);
            drawPageFooter(doc, x0, yEnd, W, pf.leftLabel, pf.page, totalPages);
        }

        reportProgress(98, 'Finalizing PDF...');
        const blob = doc.output('blob') as Blob;
        const blobUrl = URL.createObjectURL(blob);

        const safeSlug =
            prepared.length === 1
                ? getSafeCrateFilename(crates[0], allCrates, allInventory)
                : (options.title || 'Shipment').replace(/[^A-Za-z0-9_-]+/g, '_');
        const filename = `Crate_Catalog_${safeSlug}_${new Date().toISOString().slice(0, 10)}.pdf`;

        if (options.mode === 'download') {
            doc.save(filename);
        }

        reportProgress(100, 'Crate Catalog ready');
        return {
            blob,
            blobUrl,
            filename,
            crateCount: prepared.length,
            skuCount: totalSkuCount,
            totalUnits: totalUnitsAll
        };
    };

    return await trackDocumentJob(
        {
            templateId: 'pdf-crate-catalog',
            kind: 'pdf',
            season: firstCrate?.idParts.is826 ? '826' : 'legacy',
            crateLogisticsId: primaryLogisticsId,
            itemCount: totalUnitsAll,
            params: {
                crateCount: prepared.length,
                skuCount: totalSkuCount,
                includeAxoSummary: options.includeAxoSummary !== false,
                includeManifest: options.includeManifest !== false,
                inventoryOnly: true
            }
        },
        runExport
    );
}
