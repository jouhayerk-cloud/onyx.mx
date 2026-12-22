
import { vendors } from '../../lib/consts';

/**
 * Onyx Business Rules & Schema Context
 * This module defines the "Business Intelligence" layer that grounds AI models 
 * in the specific context of the Jouhayerk Warehouse.
 */

export const ONYX_CONTEXT = {
    tables: {
        inventory: {
            description: "Physical items stored in the warehouse.",
            primary_identifiers: ["book_barcode (Tag ID)", "item_id"],
            virtual_columns: {
                vendor_id: "Derived from the first two characters of 'item_id' (e.g. 'EM' from 'EM-1234')."
            },
            key_columns: {
                status: "Current state: 'Warehouse' (In Stock), 'Inventory' (Historical Stock), 'Available' (Listed for sale), 'Sold' (Not in stock).",
                shape: "The physical form (e.g. Squared, Heart, Moon).",
                material: "The composition (e.g. Onyx, Amethyst, Marble).",
                color: "The specific hue (e.g. Tehuacan, Blanco, Cafe).",
                vendor_id: "The 2-letter source code (e.g. EM, GE, JM)."
            },
            rules: [
                "Always prioritize book_barcode when referring to an item's unique identity.",
                "Warehouse and Inventory statuses are the primary sources of truth for physical stock.",
                "Available status usually means the item is listed elsewhere and may not be in the physical warehouse.",
                "To search for a vendor, use a prefix match on 'item_id' (e.g. item_id ilike EM%)."
            ]
        },
        finance: {
            description: "Financial records of payments to vendors, shippers, and general expenses.",
            key_columns: {
                status: "'Paid' (Green), 'Requested' (Yellow), 'Partial' (Red).",
                category: "e.g. 'Vendor Payment', 'Logistics', 'Packing'.",
                destination: "Payment platform used (e.g. 'BBVA', 'HSBC', 'CASH').",
                related_ids: "A comma-separated list of inventory item IDs related to this payment."
            },
            rules: [
                "To see what an expense paid for, check 'related_ids'.",
                "A 'Requested' status means the payment has been generated but not yet confirmed as paid.",
                "Vendor payments are often grouped by the 2-letter vendor ID in the description."
            ]
        },
        logistics: {
            description: "Records of crates, pallets, and boxes used for packing.",
            key_columns: {
                status: "'Empty', 'Partial', 'Packed', 'In Transit'.",
                type: "'crate', 'pallet', 'cardboard'.",
                inventory_ids: "A comma-separated list of 'item_id:quantity' pairs inside this container.",
                parent_id: "If set, this container is nested inside another container (the parent ID)."
            },
            rules: [
                "Use 'inventory_ids' to see exactly which products are inside a crate.",
                "If a crate is 'In Transit', it means it has been dispatched on a truck."
            ]
        },
        shipments: {
            description: "Finalized manifests and truck load records.",
            key_columns: {
                manifest_id: "Unique identifier for the truck load.",
                status: "'Dispatched', 'Draft', 'Delivered'.",
                metadata: "JSON object containing 'sealNumber', 'tractorNumber', 'trailerNumber', and 'truckPlates'."
            },
            rules: [
                "Manifests link multiple crates together into a single truck dispatch.",
                "Use 'manifest_id' to retrieve the full digital twin of a truck load."
            ]
        }
    },
    vendor_mapping: {
        JM: { get name() { return vendors.JM.name; }, color: "#6BCEBB", bio: "Specialist in high-polish marble" },
        EM: { get name() { return vendors.EM.name; }, color: "#00AEEF", bio: "Specializes in lighting and large onyx pieces" },
        CA: { get name() { return vendors.CA.name; }, color: "#85C1E9", bio: "Logistics specialist" },
        AN: { get name() { return vendors.AN.name; }, color: "#FFED00", bio: "Artisan carver" },
        SU: { get name() { return vendors.SU.name; }, color: "#B19CD9", bio: "Quality control" },
        TE: { get name() { return vendors.TE.name; }, color: "#D11C7E", bio: "Production workshop" },
        DH: { get name() { return vendors.DH.name; }, color: "#8DC63F", bio: "Slab specialist" },
        ML: { get name() { return vendors.ML.name; }, color: "#F9A17A", bio: "Finishing expert" },
        GE: { get name() { return vendors.GE.name; }, color: "#F7941D", bio: "Primary source for carved figures" },
        FR: { get name() { return vendors.FR.name; }, color: "#F36F21", bio: "Raw material supplier" },
        ET: { get name() { return vendors.ET.name; }, color: "#636466", bio: "Design lead" },
        AM: { get name() { return vendors.AM.name; }, color: "#800020", bio: "Stone selection" },
        BT: { get name() { return vendors.BT.name; }, color: "#603913", bio: "Logistics support" },
        RF: { get name() { return vendors.RF.name; }, color: "#00A591", bio: "Export specialist" },
        GS: { get name() { return vendors.GS.name; }, color: "#FFCB05", bio: "Retail channel" },
        CP: { get name() { return vendors.CP.name; }, color: "#A01E5D", bio: "Quarry source" },
        IH: { get name() { return vendors.IH.name; }, color: "#E8A020", bio: "New vendor" }
    }
};

/** Builds Onyx's grounding text: warehouse rules and the vendor name list from ONYX_CONTEXT. */
export const getOnyxSystemGrounding = () => {
    const vendorList = Object.entries(ONYX_CONTEXT.vendor_mapping)
        .map(([id, info]) => `${info.name} = ID: ${id}`)
        .join(', ');

    return `
    WAREHOUSE CONTEXT:
    - Tag IDs: Always use 'book_barcode'.
    - Physical Stock: Statuses 'Warehouse' and 'Inventory'.
    - Logistics: 'logistics' table for crates (packed items) and 'shipments' for truck manifests.
    - Financials: 'finance' table tracks all payments (Status: Requested/Paid). 
    - Relations: 'logistics.inventory_ids' links items to crates. 'finance.related_ids' links items to payments.
    - UI Colors: RED=Partial, YELLOW=Requested, GREEN=Paid, BLUE=New.
    - VENDOR NAMES: ${vendorList}. If a user mentions a first name from this list, they mean that vendor ID.
    - IMPORTANT: 'Tehuacan', 'Nacar', 'Pearlecent', 'White', 'Blanco', 'Cafe' are COLORS. 'Onyx', 'Marble', 'Amethyst' are MATERIALS.
    - If a user asks for 'Tehuacan items', search for color='Tehuacan'.
    `;
};
