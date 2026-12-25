
import { onyxQueries } from './onyxQueries';
import { supabase } from '../../lib/supabase';
import { INVENTORY_SYNC_COLUMNS } from '../../lib/database';

export const onyxToolDefinitions = [
    {
        name: "search_inventory",
        description: "Search items in the warehouse (all books incl. 825, 326, 826). Returns tag id, book, type, size/shape, colour, dimensions, price, packed or not. total_records is how many there are. Use book=826 for the 826 catalog.",
        parameters: {
            type: "object",
            properties: {
                query: { type: "string", description: "Tag ID, barcode, or words for type, shape and colour in English or Spanish" },
                packing_status: { type: "string", enum: ["packed", "not_packed", "all"], description: "Only packed pieces, or only those still to pack. Leave out for both" },
                book: { type: "string", description: "Workbook / catalog book: 825, 326 or 826" },
                vendor: { type: "string", description: "Vendor ID (e.g. EM, GE, JM)" },
                status: { type: "string", description: "Specific status to filter by" },
                shape: { type: "string", description: "Filter by shape (e.g. Squared, Heart)" },
                color: { type: "string", description: "Filter by color (e.g. Tehuacan, Black, Blanco)" },
                material: { type: "string", description: "Filter by material (e.g. Onyx, Marble, Amethyst)" },
                has_photo: { type: "boolean", description: "Filter by whether the item has a photo (false = missing photo / no photo, true = has photo)" },
                min_length: { type: "number", description: "Minimum length in cm" },
                max_length: { type: "number", description: "Maximum length in cm" },
                min_width: { type: "number", description: "Minimum width in cm" },
                max_width: { type: "number", description: "Maximum width in cm" },
                min_height: { type: "number", description: "Minimum height in cm" },
                max_height: { type: "number", description: "Maximum height in cm" },
                min_weight: { type: "number", description: "Minimum weight in kg" },
                max_weight: { type: "number", description: "Maximum weight in kg" }
            }
        }
    },
    {
        name: "get_item_details",
        description: "Get comprehensive details for a specific item using its Tag ID (Barcode) or UUID.",
        parameters: {
            type: "object",
            properties: {
                id: { type: "string", description: "The Tag ID (e.g. EM-1234) or Barcode" }
            },
            required: ["id"]
        }
    },
    {
        name: "get_database_context",
        description: "Retrieves the current 'Knowledge State' of the database including valid Vendor IDs, Shapes, Materials, and Statuses. Use this to orient yourself before searching.",
        parameters: {
            type: "object",
            properties: {}
        }
    },
    {
        name: "get_item_samples",
        description: "Fetches a small sample of raw inventory records. Use this to verify data formats, column names, and prefix patterns if your searches are failing.",
        parameters: {
            type: "object",
            properties: {
                limit: { type: "number", default: 5 }
            }
        }
    },
    {
        name: "get_inventory_summary",
        description: "Totals of items grouped by a field: quantity and value in MXN per group (e.g. 'how many per vendor', 'total MXN in Acquisition' -> group_by status). Use this for inventory money totals, not search_finance.",
        parameters: {
            type: "object",
            properties: {
                group_by: { type: "string", enum: ["vendor_id", "shape", "status", "packing_status", "material", "color"] },
                packing_status: { type: "string", enum: ["packed", "not_packed", "all"], description: "Optional: only packed, or only not packed pieces" },
                query: { type: "string", description: "Optional filter keyword" },
                vendor: { type: "string", description: "Optional Vendor ID filter" }
            },
            required: ["group_by"]
        }
    },
    {
        name: "get_app_context",
        description: "Retrieves the core business rules, column meanings, and operational policies for the warehouse app. Use this if you are unsure how to interpret specific data points.",
        parameters: {
            type: "object",
            properties: {}
        }
    },
    {
        name: "deploy_inventory_artifact",
        description: "Deploys a UI 'Artifact' to display specific items in a rich grid/gallery view.",
        parameters: {
            type: "object",
            properties: {
                item_ids: { type: "array", items: { type: "string" } },
                title: { type: "string" },
                viewMode: { type: "string", enum: ["modal", "sidebar", "embedded"] }
            },
            required: ["item_ids"]
        }
    },
    {
        name: "search_logistics",
        description: "Search for crates, pallets, manifests, and truck loads. Returns dimensions, statuses, and manifest summaries. Use this to find where items are packed or to track shipments.",
        parameters: {
            type: "object",
            properties: {
                query: { type: "string", description: "Crate ID, Manifest ID, or keyword (e.g. 'In Transit', 'Packed')" },
                limit: { type: "number", default: 20 }
            }
        }
    },
    {
        name: "search_finance",
        description: "Search for payments, expenses, and vendor commissions. Returns amounts, statuses, and destinations. Use this for financial audits or payment status checks.",
        parameters: {
            type: "object",
            properties: {
                query: { type: "string", description: "Expense description, destination, status, or category" },
                limit: { type: "number", default: 20 }
            }
        }
    }
];

export const onyxToolHandlers = {
    search_inventory: async (args: any) => {
        try {
            if (args.status?.toUpperCase() === 'PAID') {
                delete args.status;
                args.book = '825'; // Primary indicator of paid items
            } else if (args.status?.toUpperCase() === 'UNPAID') {
                args.status = 'Requested'; // Common status for items awaiting payment
            }
            const result = await onyxQueries.searchInventory(args);
            
            // Barcodes are computed by the database (public.onyx_cypher) and stored on
            // the row. This used to re-derive them from a hardcoded cypher key, which
            // put a working key in the client bundle and let any printed label be
            // reversed to acquisition cost.

            return {
                items: result.items.map(item => {
                    const barcode = item.book_barcode || item.item_id || "No TAG ID";

                    return { 
                        id: item.id,
                        tag_id: barcode, 
                        book: item.workbook,
                        type: item.short_description,
                        shape: item.shape, 
                        material: item.material,
                        dimensions: {
                            h: item.height_cm,
                            w: item.width_cm,
                            l: item.length_cm,
                            weight: item.weight_kg
                        },
                        color: item.color,
                        // first 120 characters, tags stripped: full HTML bodies crowded the results out of a small model's context
                        description: String(item.detailed_description || item.generated_description || item.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || undefined,
                        price_mxn: item.price_mxn,
                        quantity: item.quantity,
                        status: item.status,
                        packing_status: item.source === 'production' ? undefined : item.packing_status === 'Packed' ? 'Packed' : 'Not Packed',
                        has_photo: Boolean(/https?:\/\//i.test(String(item.media_urls || '')) || /https?:\/\//i.test(String(item.generated_image_urls || '')))
                    };
                }),
                total_records: result.total_records,
                total_quantity: result.total_quantity
            };
        } catch (err: any) {
            return { error: err.message };
        }
    },
    get_item_details: async ({ id }: any) => {
        try {
            const item = await onyxQueries.getItemByAnyId(id);
            if (!item) return { error: "Item not found" };
            
            // Barcodes are computed by the database (public.onyx_cypher) and stored on
            // the row. This used to re-derive them from a hardcoded cypher key, which
            // put a working key in the client bundle and let any printed label be
            // reversed to acquisition cost.

            // The client cannot rebuild a barcode any more: numberToCypher returns a
            // placeholder without the key, so recomputing here emitted tags like
            // FR8261— that disagree with the label physically on the stone. Fall
            // back to the item id, which is at least unambiguously not a barcode.
            const barcode = item.book_barcode || item.item_id || "No TAG ID";

            return {
                tag_id: barcode,
                display_title: item.generated_description || item.short_description || item.description,
                specs: {
                    shape: item.shape,
                    material: item.material,
                    dimensions: `${item.length_cm || '?'}x${item.width_cm || '?'}x${item.height_cm || '?'} cm`,
                    weight: item.weight_kg ? `${item.weight_kg} kg` : "Not recorded"
                },
                financials: {
                    price_mxn: item.price_mxn,
                    status: item.status
                },
                visuals: {
                    image_urls: item.generated_image_urls || item.media_urls,
                    ai_description: item.generated_description
                }
            };
        } catch (err: any) {
            return { error: err.message };
        }
    },
    get_database_context: async () => {
        try {
            return await onyxQueries.getDatabaseContext();
        } catch (err: any) {
            return { error: err.message };
        }
    },
    get_inventory_summary: async ({ group_by, query, vendor, packing_status }: any) => {
        try {
            const result = await onyxQueries.getAggregatedSummary(group_by, vendor, query, packing_status);
            return result;
        } catch (err: any) {
            return { error: err.message };
        }
    },
    get_app_context: async () => {
        try {
            const { ONYX_CONTEXT } = await import('./onyxBusinessRules');
            return ONYX_CONTEXT;
        } catch (err: any) {
            return { error: err.message };
        }
    },
    get_item_samples: async ({ limit }: any) => {
        try {
            const { data, error } = await supabase.from('inventory').select(INVENTORY_SYNC_COLUMNS).limit(limit || 5);
            if (error) return { error: error.message };
            return data;
        } catch (err: any) {
            return { error: err.message };
        }
    },
    deploy_inventory_artifact: async ({ item_ids, title, viewMode }: any) => {
        return { action: "DEPLOY_INVENTORY", ids: item_ids, title, viewMode };
    },
    search_logistics: async (args: any) => {
        try {
            return await onyxQueries.searchLogistics(args);
        } catch (err: any) {
            return { error: err.message };
        }
    },
    search_finance: async (args: any) => {
        try {
            return await onyxQueries.searchFinance(args);
        } catch (err: any) {
            return { error: err.message };
        }
    }
};
