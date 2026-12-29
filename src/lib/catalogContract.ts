// Live shareable catalog: the shapes shared by the publisher (staff app), the `artifact` edge function
// (?catalogid=) and the public viewer (catalog.html). No imports: the public entry loads this file.
// Design: docs/research/live-catalog-viewer.md.

/** The hairline figure of an item's Type, resolved at publish time so the viewer needs no classification code. */
export interface CatalogFigure {
    /** ShapeFigure `typeId`: canonicalType(type, shape).id, else the slug of the type name (as the PDF cover does). */
    typeId: string;
    /** motifFor('', typeId): the fallback drawing when the Type has no dedicated figure. */
    motif?: string | null;
    holes?: number;
}

/** One entry of `catalogs.items`, written at publish time. Array order is the PDF Season Catalog order. */
export interface CatalogRowItem {
    /** inventory.id as text. */
    id: string;
    /** getItemBandShades(): the item's colour bar, "#RRGGBB", left to right. */
    shades: string[];
    /** Catalog Type label as the PDF groups it (seasonKeyOf().type). */
    type: string;
    /** The colour the PDF sorts by inside a Type (seasonKeyOf().color, upper case, '' when none). */
    colorGroup: string;
    /** Vendor tag colour. Vendor names never leave the staff app. */
    vendorColor: string;
    fig: CatalogFigure;
}

/** One item in the public response. Built field by field on the server; no database row is spread into it. */
export interface CatalogCard {
    /** book_barcode; opens the tag viewer. */
    tag: string;
    /** Rounded USD retail followed by the AQ code, e.g. "2008MOD" ('' when neither exists). */
    codeSuffix: string;
    type: string;
    /** Section of the Type page: CatalogRowItem.colorGroup. Item order already follows it. */
    colorGroup: string;
    fig: CatalogFigure;
    shades: string[];
    vendorColor: string;
    /** AI title (detailed_description), else ''. */
    title: string;
    /** inventory.invoice_title, else ''. */
    invoiceTitle: string;
    /** The item's own Type (short_description): `type` is the plural section label. */
    kind: string;
    shape: string;
    color: string;
    material: string;
    quantity: number;
    sold: boolean;
    specs: { widthCm: number | null; heightCm: number | null; lengthCm: number | null; weightKg: number | null };
    /** First transparent cutout, else first clean-room photo. Never a raw upload. */
    thumb: string | null;
    /** 3D/AR availability summary (no Drive file IDs or URLs). */
    arReady?: boolean;
    variantCount?: number;
    hasLit?: boolean;
    sizeCm?: { x: number | null; height: number | null; z: number | null } | null;
    webGlbUrl?: string | null;
}

/** GET /functions/v1/artifact?catalogid=<Label>-<code>&format=json. Unknown, revoked or expired: 404 {found:false}. */
export type CatalogResponse =
    | { found: false }
    | { found: true; title: string; subtitle: string | null; updatedAt: string; items: CatalogCard[] };

/**
 * Public link of a catalog; index.html forwards it to catalog.html. The label is the title, only there to be read:
 * `code` (catalogs.code) alone selects the catalog. The open Type lives in the hash (#type=<name>); an open item has its own ?tagid=<tag> address.
 */
export const catalogUrl = (code: string, title = '') => {
    const label = title.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
    return `https://jouhayerk-cloud.github.io/onyx.mx/?catalog=${label ? `${label}-` : ''}${code}`;
};
