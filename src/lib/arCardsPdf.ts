import { jsPDF } from 'jspdf';
import { trackDocumentJob } from '../features/print/jobTracking';
import { drawArCard } from './arCard';
import { AR_CARD_STYLE, loadArCard } from './arCardData';
import { AR_CARD_H, AR_CARD_W } from './arCardFrame';
import { getItem3DInfo } from './artifactUtils';
import { DEFAULT_EXCHANGE_RATE } from './consts';
import { tr } from './i18n';
import { sharedPrintArea, sortCatalogItems, yieldToUi } from './pdfExport';
import { calculateCodesAndPrices } from './utils';

// AR Cards catalog: the printed AR cards (arCard.ts) of the selected pieces, six on a landscape sheet, to cut out.

const [PW, PH] = [297, 210];
const COLS = 3;
const ROWS = 2;
/** White between two cards, so a cut that is a little off does not show the neighbour's stone. */
const GAP = 2;

/** Card size and the corner of every card, in mm. The sheet prints whole on A4 and on Letter. */
export function arCardSheet() {
    const area = sharedPrintArea(PW, PH);
    const h = (area.h - GAP * (ROWS - 1)) / ROWS;
    const w = (h * AR_CARD_W) / AR_CARD_H;
    const left = area.x0 + (area.w - COLS * w - GAP * (COLS - 1)) / 2;
    return {
        w,
        h,
        xs: Array.from({ length: COLS }, (_, i) => left + i * (w + GAP)),
        ys: Array.from({ length: ROWS }, (_, i) => area.y0 + i * (h + GAP)),
    };
}

// self-check: six cards of 76 x 95 mm.
console.assert(arCardSheet().w === 76 && arCardSheet().h === 95, 'arCardSheet');

export interface ArCardsPdfResult {
    blobUrl: string;
    cardCount: number;
    /** Tags left out: the piece has no finished 3D model, so its code would open nothing. */
    notReady: string[];
    /** Tags left out: no colour map, or its data did not load. */
    failed: string[];
}

export async function generateArCardsPdf(items: any[], options: { title: string; onProgress?: (pct: number, status?: string) => void }): Promise<ArCardsPdfResult> {
    const pieces = items.map(item => {
        const data = item.data || item;
        const info = getItem3DInfo(data);
        // Not info.tag: right after an edit book_barcode can be missing, and this rebuilds the tag.
        const tag = calculateCodesAndPrices(data, DEFAULT_EXCHANGE_RATE, data.workbook).bookBarcode;
        return { data, tag, codes: { bookBarcode: tag }, images: [], ready: !!info?.arReady && !!(info.webGlbUrl || info.driveGlb) };
    });
    const notReady = pieces.filter(p => !p.ready).map(p => p.tag);
    const ready = sortCatalogItems(pieces.filter(p => p.ready), false);
    if (!ready.length) throw new Error(tr('None of the selected items is AR ready.'));

    const run = async (): Promise<ArCardsPdfResult> => {
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
        doc.setProperties({ title: options.title });
        const { w, h, xs, ys } = arCardSheet();
        const perPage = COLS * ROWS;
        const canvas = document.createElement('canvas');
        const failed: string[] = [];
        let cardCount = 0;
        for (let i = 0; i < ready.length; i += perPage) {
            options.onProgress?.(Math.round((i / ready.length) * 95), `${tr('AR Cards')} ${i + 1} / ${ready.length}`);
            const batch = ready.slice(i, i + perPage);
            const cards = await Promise.all(batch.map(p => loadArCard(p.tag, p.data).catch(err => { console.error('[ar] card', p.tag, err); return null; })));
            for (const [k, card] of cards.entries()) {
                const { tag } = batch[k];
                await yieldToUi();
                if (!card || !drawArCard(canvas, card.hexMap, { ...card, ...AR_CARD_STYLE, tag })) { failed.push(tag); continue; }
                const slot = cardCount % perPage;
                if (!slot) {
                    if (cardCount) doc.addPage();
                    // Cut marks in the margins, in line with the edges of the cards.
                    doc.setDrawColor(120).setLineWidth(0.15);
                    const [top, bottom, leftEdge, rightEdge] = [ys[0], ys[ROWS - 1] + h, xs[0], xs[COLS - 1] + w];
                    for (const x of xs.flatMap(c => [c, c + w])) { doc.line(x, top - 4, x, top - 1); doc.line(x, bottom + 1, x, bottom + 4); }
                    for (const y of ys.flatMap(c => [c, c + h])) { doc.line(leftEdge - 4, y, leftEdge - 1, y); doc.line(rightEdge + 1, y, rightEdge + 4, y); }
                }
                doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', xs[slot % COLS], ys[Math.floor(slot / COLS)], w, h, tag);
                cardCount++;
            }
        }
        if (!cardCount) throw new Error(tr('The cards could not be drawn. Check the connection.'));
        const blobUrl = URL.createObjectURL(doc.output('blob'));
        options.onProgress?.(100, tr('AR Cards'));
        return { blobUrl, cardCount, notReady, failed };
    };

    return trackDocumentJob(
        { templateId: 'pdf-ar-cards', kind: 'pdf', season: ready.some(p => /826/.test(p.tag)) ? '826' : 'legacy', itemCount: ready.length, params: { notReady: notReady.length } },
        run,
    );
}
