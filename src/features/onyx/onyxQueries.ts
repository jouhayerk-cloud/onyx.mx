
import { supabase } from '../../lib/supabase';
import { INVENTORY_SYNC_COLUMNS } from '../../lib/database';
import type { Database } from '../../lib/database.types';
import { vendors } from '../../lib/consts';
import { FILLER, parseSearch, takePacking } from '../../../supabase/functions/_shared/searchTerms.ts';

/** Columns of the production table; it has no shape, colour, material, item_id or book_barcode. */
const PRODUCTION_COLUMNS = new Set(['description', 'tag_id', 'vendor_id', 'status', 'quantity']);

/** Text search on production: description and tag id only. */
const prodTextFilter = (word: string, stem: string) => [
    `description.ilike.%${word}%`,
    `tag_id.ilike.%${word}%`,
    ...(stem !== word ? [`description.ilike.%${stem}%`] : []),
].join(',');

type InventoryRow = Database['public']['Tables']['inventory']['Row'];
type ProductionRow = Database['public']['Tables']['production']['Row'];

/**
 * A row from the combined inventory + production search.
 *
 * The two tables share only id, description, quantity, rating, status,
 * updated_at, vendor_id, is_hidden and hidden_reason. Everything else --
 * shape, material, colour, the dimensions, item_id, book_barcode -- exists on
 * inventory alone, so on a production row it is simply absent.
 *
 * Every field is therefore optional. Consumers were already reading
 * inventory-only fields off every element and getting undefined for production
 * items; this type stops pretending otherwise, so the optionality is visible at
 * the point of use instead of showing up as a blank column in Onyx's answers.
 */
export type OnyxSearchRow = Partial<InventoryRow> & Partial<ProductionRow> & {
    source: 'inventory' | 'production';
    vendor_id?: string | null;
};

/**
 * Onyx Query Engine
 * Provides structured access to the warehouse database with built-in context awareness.
 * Integrates both 'inventory' and 'production' asset streams.
 */

const VENDOR_KEYS = Object.keys(vendors).sort((a, b) => b.length - a.length);

const resolveVendorId = (nameOrId: string) => {
    if (!nameOrId) return nameOrId;
    const lower = nameOrId.toLowerCase().trim();
    // 1. Direct ID match
    const idMatch = Object.keys(vendors).find(id => id.toLowerCase() === lower);
    if (idMatch) return idMatch;
    // 2. Name match (first or full name -> code)
    const nameMatch = Object.entries(vendors).find(([id, v]) => v.name.toLowerCase().includes(lower));
    if (nameMatch) return nameMatch[0];
    return nameOrId;
};

const hasHttpUrl = (v: unknown): boolean => /https?:\/\//i.test(String(v ?? ''));
const rowHasPhoto = (row: Partial<InventoryRow>): boolean =>
    hasHttpUrl(row.media_urls) || hasHttpUrl(row.generated_image_urls);

export const onyxQueries = {
    /**
     * Search inventory & production with flexible status and identifier logic.
     */
    searchInventory: async (params: { 
        query?: string,
        book?: string, 
        vendor?: string, 
        status?: string, 
        packing_status?: string,
        shape?: string,
        color?: string,
        material?: string,
        has_photo?: boolean,
        min_length?: number,
        max_length?: number,
        min_width?: number,
        max_width?: number,
        min_height?: number,
        max_height?: number,
        min_weight?: number,
        max_weight?: number,
        limit?: number 
    }) => {
        const invCols = '*, item_id, book_barcode, quantity, status, height_cm, width_cm, length_cm, weight_kg, color';
        const prodCols = '*, tag_id, quantity, status';

        // "packed" can come in the question, as packing_status or as the status
        const said = takePacking(params.query);
        const status = takePacking(params.status).packing ? undefined : params.status;
        const resolvedVendor = resolveVendorId(params.vendor || '');
        // Vendor names said in the question become their code
        let queryVendorId = '';
        const searchWords = said.rest.split(' ').filter(word => {
            const resolved = word.length > 3 && !FILLER.has(word) ? resolveVendorId(word) : ''; // "onyx" is part of a vendor name
            if (resolved && resolved.length <= 3 && resolved.toLowerCase() !== word) {
                queryVendorId = resolved;
                return false;
            }
            return true;
        });
        const packing = takePacking(String(params.packing_status || '').replace(/_/g, ' ')).packing ?? takePacking(params.status).packing ?? said.packing;
        const { filters, words } = parseSearch({ query: searchWords.join(' '), shape: params.shape, color: params.color, packing_status: packing });
        const vendorId = resolvedVendor || queryVendorId;

        // book: "826", "v826" -> workbook v826 (production rows have no workbook and are left out when a book is asked for)
        const book = params.book ? `v${String(params.book).replace(/\D/g, '')}` : '';
        // production rows have neither a workbook nor a packing status
        const withProduction = book.length <= 1 && !packing;

        // The same filters for the rows and for the total quantity
        const filterInventory = (q: any) => {
            q = q.not('is_hidden', 'is', true);
            if (book.length > 1) q = q.eq('workbook', book);
            if (status) q = Array.isArray(status) ? q.in('status', status) : q.eq('status', status);
            if (params.material) q = q.ilike('material', `%${params.material}%`);
            if (params.has_photo === false) q = q.or('media_urls.is.null,media_urls.eq.');
            if (params.has_photo === true) q = q.not('media_urls', 'is', null).neq('media_urls', '');
            if (params.min_length) q = q.gte('length_cm', params.min_length);
            if (params.max_length) q = q.lte('length_cm', params.max_length);
            if (params.min_width) q = q.gte('width_cm', params.min_width);
            if (params.max_width) q = q.lte('width_cm', params.max_width);
            if (params.min_height) q = q.gte('height_cm', params.min_height);
            if (params.max_height) q = q.lte('height_cm', params.max_height);
            if (params.min_weight) q = q.gte('weight_kg', params.min_weight);
            if (params.max_weight) q = q.lte('weight_kg', params.max_weight);
            for (const f of filters) q = q.or(f);
            for (const w of words) {
                const stem = w.endsWith('s') && w.length > 3 ? w.slice(0, -1) : w;
                q = q.or(['description', 'short_description', 'material', 'shape', 'color', 'book_barcode', 'item_id'].map(col => `${col}.ilike.%${stem}%`).join(','));
            }
            if (vendorId && vendorId.length <= 3) q = q.or(`item_id.ilike.${vendorId}%,book_barcode.ilike.${vendorId}%`);
            // a long value (like "Tehuacan") is a general keyword
            else if (vendorId) q = q.or(`description.ilike.%${vendorId}%,color.ilike.%${vendorId}%,material.ilike.%${vendorId}%`);
            return q;
        };
        const filterProduction = (q: any) => {
            if (status) q = q.eq('status', status);
            for (const w of searchWords.filter(w => w.length >= 2)) q = q.or(prodTextFilter(w, w.endsWith('s') && w.length > 3 ? w.slice(0, -1) : w));
            if (vendorId) q = vendorId.length <= 3 ? q.ilike('tag_id', `${vendorId}%`) : q.ilike('description', `%${vendorId}%`);
            return q;
        };

        const [invRes, prodRes] = await Promise.all([
            filterInventory(supabase.from('inventory').select(invCols, { count: 'exact' })).limit(params.limit || 50),
            withProduction ? filterProduction(supabase.from('production').select(prodCols, { count: 'exact' })).limit(params.limit || 50) : { data: [], count: 0 }
        ]);
        // a refused search is an error, not "nothing found"
        if (invRes.error) throw invRes.error;

        const rawCombined: OnyxSearchRow[] = [
            ...(invRes.data || []).map((i: any) => ({ ...i, source: 'inventory' as const, vendor_id: i.item_id?.substring(0, 2) })),
            ...(prodRes.data || []).map((i: any) => ({ ...i, source: 'production' as const, vendor_id: i.vendor_id || i.tag_id?.substring(0, 2) }))
        ];
        const combinedData = params.has_photo === undefined
            ? rawCombined
            : rawCombined.filter(r => (params.has_photo ? rowHasPhoto(r) : !rowHasPhoto(r)));

        if (params.has_photo !== undefined) {
            return {
                items: combinedData,
                total_records: combinedData.length,
                total_quantity: combinedData.reduce((acc, curr) => acc + (curr.quantity || 0), 0)
            };
        }

        const [invSum, prodSum] = await Promise.all([
            filterInventory(supabase.from('inventory').select('quantity')),
            withProduction ? filterProduction(supabase.from('production').select('quantity')) : { data: [] }
        ]);
        const sum = (rows: any[] | null) => (rows || []).reduce((acc, curr) => acc + (curr.quantity || 0), 0);
        const totalQty = sum(invSum.data) + sum(prodSum.data);

        return {
            items: combinedData,
            total_records: (invRes.count || 0) + (prodRes.count || 0),
            total_quantity: totalQty
        };
    },

    getAggregatedSummary: async (group_by: string, vendor?: string, query?: string, packing_status?: string) => {
        try {
            const dbField = group_by === 'vendor_id' ? 'item_id' : group_by;
            const columns = `quantity, ${dbField}, status, price_mxn`;
            
            let invQ = supabase.from('inventory').select(columns).not('is_hidden', 'is', true);
            // production has only description, tag_id, vendor_id, status and quantity
            const prodField = group_by === 'vendor_id' ? 'tag_id' : group_by;
            const prodHasField = PRODUCTION_COLUMNS.has(prodField);
            let prodQ = supabase.from('production').select(prodHasField ? `quantity, ${prodField}, status, total` : 'quantity, status, total');

            const said = takePacking(query);
            const packing = takePacking(String(packing_status || '').replace(/_/g, ' ')).packing ?? said.packing;
            if (packing) invQ = packing === 'Packed' ? invQ.eq('packing_status', 'Packed') : invQ.or('packing_status.is.null,packing_status.neq.Packed');
            const resolvedVendor = resolveVendorId(vendor || '');
            if (resolvedVendor) {
                const prefix = `${resolvedVendor}%`;
                invQ = invQ.or(`item_id.ilike.${prefix},book_barcode.ilike.${prefix}`);
                prodQ = prodQ.ilike('tag_id', prefix);
            }
            
            if (said.rest) {
                const clean = said.packing ? said.rest : query!.trim();
                const words = clean.split(/[\s,]+/)
                    .map(w => w.replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, "").trim())
                    .filter(w => w.length >= 2);
                words.forEach(word => {
                    const stem = (word.toLowerCase().endsWith('s') && word.length > 3) ? word.slice(0, -1) : word;
                    const f = [
                        `description.ilike.%${word}%`,
                        `short_description.ilike.%${word}%`,
                        `material.ilike.%${word}%`,
                        `shape.ilike.%${word}%`,
                        `color.ilike.%${word}%`,
                        `book_barcode.ilike.%${word}%`,
                        `item_id.ilike.%${word}%`,
                        ...(stem !== word ? [`description.ilike.%${stem}%`, `short_description.ilike.%${stem}%`, `shape.ilike.%${stem}%`] : [])
                    ].join(',');
                    invQ = invQ.or(f);
                    prodQ = prodQ.or(prodTextFilter(word, stem));
                });
            }

            const [invRes, prodRes] = await Promise.all([invQ, prodHasField && !packing ? prodQ : Promise.resolve({ data: [] as any[] })]);
            const data = [...(invRes.data || []), ...(prodRes.data || [])];

            const summary: Record<string, number> = {};
            const summaryMxn: Record<string, number> = {};
            data.forEach((item: any) => {
                let key = 'Unknown';
                if (group_by === 'vendor_id') {
                    const idString = (item.item_id || item.book_barcode || item.tag_id || '').toString().toUpperCase().trim();
                    const match = VENDOR_KEYS.find(k => idString.startsWith(k.toUpperCase()));
                    key = match || idString.substring(0, 2) || 'Unknown';
                } else {
                    key = group_by === 'packing_status' ? (item.packing_status === 'Packed' ? 'Packed' : 'Not Packed') : item[group_by] || 'Unknown';
                }
                const normalizedKey = key.toString().toUpperCase().trim();
                summary[normalizedKey] = (summary[normalizedKey] || 0) + (item.quantity || 0);
                // Value in MXN: inventory price_mxn x quantity, production rows carry their own total
                const mxn = item.total != null ? Number(item.total) || 0 : (Number(item.price_mxn) || 0) * (Number(item.quantity) || 1);
                summaryMxn[normalizedKey] = Math.round((summaryMxn[normalizedKey] || 0) + mxn);
            });

            return {
                group_by,
                summary,
                total_quantity: Object.values(summary).reduce((a, b) => a + b, 0),
                summary_mxn: summaryMxn,
                total_mxn: Object.values(summaryMxn).reduce((a, b) => a + b, 0),
                total_records: data.length
            };
        } catch (err: any) {
            throw err;
        }
    },

    getDatabaseContext: async () => {
        const [invRes, prodRes] = await Promise.all([
            supabase.from('inventory').select('shape, material, item_id, book_barcode, status, color').not('is_hidden', 'is', true),
            supabase.from('production').select('tag_id, vendor_id, status')
        ]);

        const inv = invRes.data || [];
        const prod = prodRes.data || [];

        const vendorFrom = (raw: string) => {
            const idString = (raw || '').toString().toUpperCase().trim();
            const match = VENDOR_KEYS.find(k => idString.startsWith(k.toUpperCase()));
            return match || idString.substring(0, 2);
        };

        return {
            vendors: Array.from(new Set([
                ...inv.map(i => vendorFrom(i.item_id || i.book_barcode || '')),
                ...prod.map(p => vendorFrom(p.vendor_id || p.tag_id || ''))
            ].filter(Boolean))),
            // production carries no shape, material or colour, so these describe
            // inventory only -- as they always did in practice, because the
            // production request was being rejected outright.
            shapes: Array.from(new Set(inv.map(i => i.shape?.trim()).filter(Boolean))),
            materials: Array.from(new Set(inv.map(i => i.material?.trim()).filter(Boolean))),
            colors: Array.from(new Set(inv.map(i => i.color?.trim()).filter(Boolean))),
            statuses: Array.from(new Set([
                ...inv.map(i => i.status?.trim()),
                ...prod.map(p => p.status?.trim())
            ].filter(Boolean))),
            total_items: inv.length + prod.length
        };
    },

    getItemByAnyId: async (id: string): Promise<OnyxSearchRow | null> => {
        const [invRes, prodRes] = await Promise.all([
            supabase.from('inventory').select(INVENTORY_SYNC_COLUMNS).or(`id.eq.${id},item_id.eq.${id},book_barcode.eq.${id}`).maybeSingle(),
            // production has neither item_id nor book_barcode -- filtering on
            // them made PostgREST reject the request outright, so a production
            // item could never be found by this lookup at all. It carries id and
            // tag_id.
            supabase.from('production').select('*').or(`id.eq.${id},tag_id.eq.${id}`).maybeSingle()
        ]);
        
        if (invRes.data) {
            return {
                ...invRes.data,
                source: 'inventory',
                vendor_id: invRes.data.item_id?.substring(0, 2)
            };
        }
        if (prodRes.data) {
            return {
                ...prodRes.data,
                source: 'production',
                vendor_id: prodRes.data.vendor_id || prodRes.data.tag_id?.substring(0, 2)
            };
        }
        return null;
    },

    /**
     * Search logistics (crates, pallets, boxes, shipments, manifests)
     */
    searchLogistics: async (params: { query?: string, limit?: number }) => {
        const crateColumns = 'id, type, status, length_cm, width_cm, height_cm, weight_kg, inventory_ids, contents_summary, description, parent_id, updated_at';
        const shipmentColumns = 'manifest_id, timestamp, status, metadata, payload';
        
        let crateQ = supabase.from('logistics').select(crateColumns);
        if (params.query) {
            crateQ = crateQ.or(`id.ilike.%${params.query}%,description.ilike.%${params.query}%,contents_summary.ilike.%${params.query}%,type.ilike.%${params.query}%,status.ilike.%${params.query}%`);
        }

        let shipQ = supabase.from('shipments').select(shipmentColumns);
        if (params.query) {
            shipQ = shipQ.or(`manifest_id.ilike.%${params.query}%,status.ilike.%${params.query}%`);
        }

        const [crateRes, shipRes] = await Promise.all([
            crateQ.limit(params.limit || 20),
            shipQ.limit(params.limit || 20)
        ]);

        return {
            crates: crateRes.data || [],
            shipments: shipRes.data || []
        };
    },

    /**
     * Search finance (expenses, payments, vendor commissions)
     */
    searchFinance: async (params: { query?: string, limit?: number }) => {
        const financeColumns = 'id, amount, commission, destination, status, date, type, category, description, related_ids, pay_date';
        
        let finQ = supabase.from('finance').select(financeColumns);
        if (params.query) {
            finQ = finQ.or(`description.ilike.%${params.query}%,destination.ilike.%${params.query}%,category.ilike.%${params.query}%,status.ilike.%${params.query}%,type.ilike.%${params.query}%`);
        }

        const { data, error } = await finQ.limit(params.limit || 50);
        return {
            expenses: data || [],
            error: error?.message
        };
    }
};
