/**
 * The hero hex map in processed_media_urls._pixel_map_hex rides in INVENTORY_SYNC_COLUMNS, so every
 * device downloads it. 120x120 maps (~115 KB each) used up the free plan's egress (Dec 2026), so that
 * key keeps a preview of at most HEX_PREVIEW_MAX per side. The full maps stay in spatial_points,
 * which is never synced and is read by id where full resolution matters.
 *
 * shortcut: copy of src/lib/hexMapPreview.ts (edge functions cannot import src/); keep both in step.
 */
export const HEX_PREVIEW_MAX = 30;

/** Nearest-samples a "#RRGGBB,..." map of `dimensions` ("COLSxROWS") down to at most `max` per side.
 *  Nearest keeps the map's exact band colours. Returns the input when it is already small or malformed. */
export function hexMapPreview(hex: string, dimensions: string | undefined | null, max = HEX_PREVIEW_MAX): { hex: string; dimensions: string | undefined } {
    const m = /^(\d+)x(\d+)$/.exec(dimensions ?? '');
    if (!m) return { hex, dimensions: dimensions ?? undefined };
    const cols = Number(m[1]), rows = Number(m[2]);
    const cells = hex.split(',');
    if (cells.length !== cols * rows || Math.max(cols, rows) <= max) return { hex, dimensions: dimensions ?? undefined };
    const scale = Math.max(cols, rows) / max;
    const nc = Math.max(1, Math.round(cols / scale)), nr = Math.max(1, Math.round(rows / scale));
    const out: string[] = [];
    for (let y = 0; y < nr; y++) {
        const sy = Math.floor(((y + 0.5) * rows) / nr);
        for (let x = 0; x < nc; x++) out.push(cells[sy * cols + Math.floor(((x + 0.5) * cols) / nc)]);
    }
    return { hex: out.join(','), dimensions: `${nc}x${nr}` };
}

{
    const g = Array.from({ length: 16 }, (_, i) => `#${String(i).padStart(6, '0')}`).join(',');
    const p = hexMapPreview(g, '4x4', 2);
    console.assert(p.dimensions === '2x2' && p.hex === '#000005,#000007,#000013,#000015', 'hexMapPreview 4x4->2x2', p);
    console.assert(hexMapPreview(g, '4x4', 30).hex === g, 'hexMapPreview keeps small maps');
    console.assert(hexMapPreview('#000000', '4x4', 2).dimensions === '4x4', 'hexMapPreview keeps malformed maps');
}

/** The full-resolution map in spatial_points whose preview is `preview`, else null. */
export function fullHexMapFor(spatialPoints: unknown, preview: string): string | null {
    let sp = spatialPoints;
    if (typeof sp === 'string') { try { sp = JSON.parse(sp); } catch { return null; } }
    if (!Array.isArray(sp)) return null;
    for (const e of sp as Record<string, unknown>[]) {
        const hex = e?.hex_string;
        if (typeof hex !== 'string' || !e.cols || !e.rows || hex === preview) continue;
        if (hexMapPreview(hex, `${e.cols}x${e.rows}`).hex === preview) return hex;
    }
    return null;
}
