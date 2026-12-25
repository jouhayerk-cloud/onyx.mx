import type { ArCardContent } from './arCard';
import { fetchPublicArtifactRecord } from './artifactUtils';
import { describeAxoIcon } from './axoIconCache';
import { generateAxonometricDataUrl } from './axonometric';
import { tr } from './i18n';
import { normalizeInventoryData } from './utils';

export type ArCardData = Pick<ArCardContent, 'tagLine' | 'title' | 'character' | 'size' | 'icon'> & { hexMap: string };

/** Look of a card that nobody has restyled. */
export const AR_CARD_STYLE: Pick<ArCardContent, 'ink' | 'dots'> = { ink: '#1a1614', dots: 'round' };

/** Everything the card prints. The colour map is the public one: the customer's phone draws the frame again from it. */
export async function loadArCard(tag: string, row: any): Promise<ArCardData> {
    const [record, { buildDeterministicTitle }, { buildFullTagLine }] = await Promise.all([
        fetchPublicArtifactRecord(tag),
        import('./pdfExport'),
        import('./crateCatalogPdf'),
        document.fonts?.ready,
    ]);
    if (!record?.hexMap) throw new Error(tr('This piece has no stone color map yet, and the frame is made from it.'));
    const norm = normalizeInventoryData(row);
    const q = describeAxoIcon(norm);
    const icon = new Image();
    icon.src = await generateAxonometricDataUrl(q.w, q.h, q.d, q.shape, q.desc, q.color, false, record.hexMap, { showBoundingBox: false, noSaturationBoost: true });
    await icon.decode();
    const size = [norm.lengthCm, norm.widthCm, norm.heightCm].filter(Boolean).join(' x ');
    return {
        hexMap: record.hexMap,
        icon,
        // "ONE • LARGE · CANOE · PEARLESCENT · ONYX • 130x24x11cm": the size has its own line, and a card is for one piece.
        title: buildDeterministicTitle(norm, row).split(' • ')[1],
        character: String(row.character_ai || ''),
        size: size && `${size} cm`,
        tagLine: buildFullTagLine(row, norm.workbook, tag).fullTagLine,
    };
}
