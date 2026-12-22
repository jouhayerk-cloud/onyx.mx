// Publishes the live shareable catalog from the staff app (design: docs/research/live-catalog-viewer.md).
// The public.catalogs table and its RLS (Developer and Admin only) come from the server migration.
import { supabase } from './supabase';
import { calculateCodesAndPrices, normalizeInventoryData } from './utils';
import { getItemBandShades, seasonKeyOf, sortCatalogItems, type CatalogArtifact } from './pdfExport';
import { preloadItemsHexMaps } from './hexMapStorage';
import { canonicalType } from './canonicalType';
import { motifFor } from './shapeTypeLibrary';
import { vendors } from './consts';
import type { CatalogFigure, CatalogRowItem } from './catalogContract';

/** An inventoryAtom record: the raw row, with its normalized copy under `data`. */
export interface CatalogRecord {
    row: string | number;
    source?: string;
    book_barcode?: string | null;
    is_hidden?: boolean | null;
    data: any;
}

export interface BuiltCatalog {
    items: CatalogRowItem[];
    /** Records not published: no stored tag, hidden, or a production row. */
    leftOut: number;
}

/**
 * catalogs.items for a selection, in PDF Season Catalog order. `rate` and `workbookPrefix` are the ones the PDF export
 * uses (they only feed its sort key; no barcode is written). `pins` are pinned colour bars by inventory id.
 */
export function buildCatalogRows(records: CatalogRecord[], rate: number, workbookPrefix: string, pins: Map<string, string[]> = new Map()): BuiltCatalog {
    // The stored column, not data.book_barcode: normalizeInventoryData falls back to item_id there.
    const eligible = records.filter(r => r.source !== 'production' && !r.is_hidden && !r.data.is_hidden && String(r.book_barcode ?? '').trim().length > 1);
    // The same data / codes the PDF export builds, so both sort identically.
    const sorted = sortCatalogItems(eligible.map(rec => {
        const data = normalizeInventoryData(rec.data);
        const barcode = calculateCodesAndPrices(rec.data, rate, workbookPrefix).bookBarcode || data.itemId || '';
        return { rec, data, codes: { bookBarcode: barcode }, images: [] } as CatalogArtifact & { rec: CatalogRecord };
    }), true);

    // One figure per Type, from the first item's shape, as the PDF cover draws it.
    const figures = new Map<string, CatalogFigure>();
    const items = sorted.map(it => {
        const { type, shape, color: colorGroup } = seasonKeyOf(it);
        let fig = figures.get(type);
        if (!fig) {
            const typeId = canonicalType(type, shape).id || type.toLowerCase().replace(/\s+/g, '-');
            const { motif, holes } = motifFor('', typeId);
            fig = { typeId, motif, ...(holes ? { holes } : {}) };
            figures.set(type, fig);
        }
        const id = String(it.rec.data.id ?? it.rec.row);
        const pin = pins.get(id);
        const data = pin ? { ...it.data, customBandShades: pin } : it.data;
        const code = String(data.vendorId || '').split('-')[0].toUpperCase();
        const tagCode = String(it.rec.book_barcode).toUpperCase().match(/^[A-Z]+/)?.[0] || '';
        const palette = vendors as Record<string, { color: string }>;
        return {
            id,
            shades: getItemBandShades(normalizeInventoryData(data), data),
            type,
            colorGroup,
            vendorColor: (palette[code] || palette[tagCode])?.color || '#555555',
            fig,
        };
    });
    return { items, leftOut: records.length - eligible.length };
}

// Synced rows carry no spatial_points, so pins stored only there are read as a jsonb path: no hex map is downloaded.
// The editor writes its pixel_map entry (with band_shades) first.
async function fetchPinnedShades(ids: string[]): Promise<Map<string, string[]>> {
    const pins = new Map<string, string[]>();
    for (let i = 0; i < ids.length; i += 25) {
        const { data, error } = await (supabase.from('inventory') as any)
            .select('id, pins:spatial_points->0->band_shades')
            .in('id', ids.slice(i, i + 25));
        if (error) throw new Error(error.message);
        for (const r of data || []) if (Array.isArray(r.pins) && r.pins.length >= 2) pins.set(String(r.id), r.pins);
    }
    return pins;
}

export async function prepareCatalog(records: CatalogRecord[], rate: number, workbookPrefix: string): Promise<BuiltCatalog> {
    await preloadItemsHexMaps(records);
    const pins = await fetchPinnedShades(records.filter(r => r.source !== 'production').map(r => String(r.data.id ?? r.row)));
    const built = buildCatalogRows(records, rate, workbookPrefix, pins);
    if (!built.items.length) throw new Error('No selected item can be published: each needs a tag and must not be hidden.');
    return built;
}

// ── public.catalogs (not in database.types yet) ──────────────────────────────

export interface CatalogEntry {
    id: string;
    code: string;
    title: string;
    subtitle: string | null;
    created_at: string;
    updated_at: string;
    expires_at: string | null;
}

const table = () => (supabase as any).from('catalogs');

function fail(error: { code?: string; message: string }): never {
    if (error.code === 'PGRST205' || error.code === '42P01') throw new Error('The catalogs table does not exist yet. Apply the live catalog migration first.');
    throw new Error(error.message);
}

export async function listCatalogs(): Promise<CatalogEntry[]> {
    const { data, error } = await table()
        .select('id, code, title, subtitle, created_at, updated_at, expires_at')
        .is('revoked_at', null)
        .order('created_at', { ascending: false });
    if (error) fail(error);
    return data || [];
}

export async function createCatalog(row: { title: string; subtitle: string | null; expires_at: string | null; items: CatalogRowItem[] }): Promise<{ id: string; code: string }> {
    const { data, error } = await table().insert(row).select('id, code').single();
    if (error) fail(error);
    return data;
}

export async function updateCatalog(id: string, patch: { items?: CatalogRowItem[]; expires_at?: string | null; revoked_at?: string }): Promise<void> {
    const { data, error } = await table().update(patch).eq('id', id).select('id'); // a trigger sets updated_at
    if (error) fail(error);
    // RLS refuses by matching no row, without an error.
    if (!data?.length) throw new Error('Nothing was changed: the catalog is gone or your role cannot edit it.');
}

/** "YYYY-MM-DD" from a date input to the end of that local day; '' means never. */
export const expiryToIso = (date: string): string | null => (date ? new Date(`${date}T23:59:59`).toISOString() : null);
/** The local "YYYY-MM-DD" of a timestamp, for a date input. */
export const isoToDate = (iso: string | number): string => new Date(iso).toLocaleDateString('en-CA');
