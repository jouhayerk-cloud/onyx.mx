import { tr } from '../../lib/i18n';
import type { DocumentKind, LaserFileKind, TemplateKind } from './types';

/**
 * Kind stored with a laser export in document_jobs. That column only accepts xlsx | pdf | label | csv today
 * (check constraint), so a laser job still has to be filed as 'label' until swarm/tasks/FX/FX3_proposed.sql is
 * applied and DocumentKind in src/lib/documentJobs.ts is widened. Callers also store the real format in
 * params.fileFormat so history can be told apart; flip this one function to return the format afterwards.
 */
export function laserJobKind(_format: LaserFileKind): DocumentKind {
    return 'label';
}

export interface TemplateEntry {
    id: string;
    kind: TemplateKind;
    label: string;
    module: "inventory" | "logistics" | "packing" | "trucking" | "archive" | "store" | "catalog" | "finance" | "viewer";
    source: string;
    description: string;
    status: "legacy" | "tracked" | "hub";
}

export const TEMPLATE_CATALOGUE: TemplateEntry[] = [
    {
        id: "lbl-item-template-v4",
        kind: "label",
        label: tr("Master Item Template (V4)"),
        module: "logistics",
        source: "LabelWizard.tsx (ONYX_MASTER_TEMPLATE_V4)",
        description: tr("Legacy V4 master item label template"),
        status: "legacy"
    },
    {
        id: "fmt-inventory-selected-xlsx",
        kind: "xlsx",
        label: tr("Selected Inventory (XLSX)"),
        module: "inventory",
        source: "MainHeader.tsx (handleExportSelectedXLSX)",
        description: tr("XLSX export for selected inventory"),
        status: "legacy"
    },
    {
        id: "fmt-master-book-326-xlsx",
        kind: "xlsx",
        label: tr("Master Book 326 (XLSX)"),
        module: "inventory",
        source: "MainHeader.tsx (handleMasterExportXLSX)",
        description: tr("Legacy season 326 master workbook"),
        status: "legacy"
    },
    {
        id: "fmt-workbook-v2-xlsx",
        kind: "xlsx",
        label: tr("Master Workbook V2 (XLSX)"),
        module: "inventory",
        source: "MainHeader.tsx (handleMasterExportXLSX_V2)",
        description: tr("Current season master workbook"),
        status: "legacy"
    },
    {
        id: "fmt-workbook-v3-xlsx",
        kind: "xlsx",
        label: tr("Master Workbook V3 (XLSX)"),
        module: "inventory",
        source: "MainHeader.tsx (handleMasterExportXLSX_V3)",
        description: tr("Season 826 master workbook (ledger from September 2026)"),
        status: "legacy"
    },
    {
        id: "fmt-shopify-matrixify-main-xlsx",
        kind: "xlsx",
        label: tr("Shopify Matrixify Main (XLSX)"),
        module: "inventory",
        source: "MainHeader.tsx (handleShopifyExportXLSX)",
        description: tr("Main Shopify import spreadsheet"),
        status: "legacy"
    },
    {
        id: "fmt-shopify-batch-wizard-xlsx",
        kind: "xlsx",
        label: tr("Shopify Batch Wizard (XLSX)"),
        module: "inventory",
        source: "BatchProcessingWizard.tsx (buildXlsx)",
        description: tr("Batch Shopify import spreadsheet"),
        status: "legacy"
    },
    {
        id: "fmt-trucking-manifesto-xlsx",
        kind: "xlsx",
        label: tr("Trucking Manifesto (XLSX)"),
        module: "trucking",
        source: "TruckingModule.tsx (generateManifesto)",
        description: tr("Consolidated trucking manifesto"),
        status: "legacy"
    },
    {
        id: "fmt-trucking-crates-spreadsheets-xlsx",
        kind: "xlsx",
        label: tr("Trucking Crates Spreadsheets (XLSX)"),
        module: "trucking",
        source: "TruckingModule.tsx (generatePacked)",
        description: tr("Spreadsheets for trucking crates"),
        status: "legacy"
    },
    {
        id: "fmt-trucking-trailer-packing-list-xlsx",
        kind: "xlsx",
        label: tr("Trailer Packing List (XLSX)"),
        module: "trucking",
        source: "TruckingModule.tsx (generatePackingListXlsx)",
        description: tr("Trailer packing list spreadsheet"),
        status: "legacy"
    },
    {
        id: "fmt-crates-wizard-packing-list-xlsx",
        kind: "xlsx",
        label: tr("Crates Wizard Packing List (XLSX)"),
        module: "trucking",
        source: "ExportCratesWizard.tsx (generatePackingListXlsx)",
        description: tr("Packing list for exported crates"),
        status: "legacy"
    },
    {
        id: "fmt-packing-printables-wizard-xlsx",
        kind: "xlsx",
        label: tr("Packing Printables Wizard (XLSX)"),
        module: "packing",
        source: "PackingModule.tsx (handleGenerateXLSX)",
        description: tr("Packing wizard printables"),
        status: "legacy"
    },
    {
        id: "fmt-label-wizard-xlsx",
        kind: "xlsx",
        label: tr("Label Wizard Sheet (XLSX)"),
        module: "logistics",
        source: "LabelWizard.tsx (handleGenerateXLSX)",
        description: tr("Spreadsheet generated next to the label print"),
        status: "tracked"
    },
    {
        id: "fmt-packing-raw-xml-xlsx",
        kind: "xlsx",
        label: tr("Packing Raw XML (XLSX)"),
        module: "packing",
        source: "PackingModule.tsx (handleExportXLSX)",
        description: tr("Legacy raw XML based export"),
        status: "legacy"
    },
    {
        id: "pdf-inventory-sheet",
        kind: "pdf",
        label: tr("Inventory Sheet (PDF)"),
        module: "catalog",
        source: "pdfExport.ts (drawCatalogHubPage)",
        description: tr("Catalog hub page PDF"),
        status: "legacy"
    },
    {
        id: "pdf-crate-manifesto",
        kind: "pdf",
        label: tr("Crate Manifesto (PDF)"),
        module: "trucking",
        source: "crateManifesto.ts (exportCrateManifesto)",
        description: tr("Manifesto PDF for a specific crate"),
        status: "legacy"
    },
    {
        id: "html-trailer-manifest",
        kind: "pdf",
        label: tr("Trailer Manifest (HTML/PDF)"),
        module: "trucking",
        source: "generatePackingListHtml.ts (generatePackingListHtml)",
        description: tr("Trailer manifest printed via HTML"),
        status: "legacy"
    },
    {
        id: "html-crates-manifest",
        kind: "pdf",
        label: tr("Crates Manifest (HTML/PDF)"),
        module: "trucking",
        source: "generateCratesListHtml.ts (generateCratesListHtml)",
        description: tr("Crates manifest printed via HTML"),
        status: "legacy"
    },
    {
        id: "pdf-viewer-export",
        kind: "pdf",
        label: tr("Viewer Export (PDF)"),
        module: "viewer",
        source: "ViewerView.tsx (ViewerView)",
        description: tr("Export generated from the 3D Viewer"),
        status: "legacy"
    },
    {
        id: "lbl-packing-batch",
        kind: "label",
        label: tr("Packing Batch Label"),
        module: "packing",
        source: "PackingModule.tsx (buildBatchJSON)",
        description: tr("Label for a packing batch"),
        status: "legacy"
    },
    {
        id: "lbl-preview-m110",
        kind: "label",
        label: tr("Preview Label M110"),
        module: "logistics",
        source: "PreviewLabels.tsx",
        description: tr("Preview labels for Phomemo M110"),
        status: "legacy"
    },
    {
        id: "lbl-nfc-card",
        kind: "label",
        label: tr("NFC Card Label"),
        module: "logistics",
        source: "LabelVisuals.tsx (NFCTagCard)",
        description: tr("Visual NFC tag label"),
        status: "legacy"
    },
    {
        id: "fmt-archive-season-825-csv",
        kind: "csv",
        label: tr("Archive Season 825 (CSV)"),
        module: "archive",
        source: "ArchivePanel.tsx (handleExportCSV)",
        description: tr("Archived season 825 data export"),
        status: "legacy"
    },
    {
        id: "fmt-vendor-batch-create-import-xlsx",
        kind: "xlsx",
        label: tr("Vendor Batch Import (XLSX)"),
        module: "inventory",
        source: "batchSheet.ts (parseSheet)",
        description: tr("Vendor batch import template"),
        status: "legacy"
    },
    {
        id: "fmt-crate-lasercut-svg",
        kind: "svg",
        label: tr("Crate Laser Cutfile (SVG)"),
        module: "logistics",
        source: "boxesBridge.ts",
        description: tr("Approximate laser cut crate drawing with finger joints, including divider slats when items are packed (Onyx preview, not Boxes.py output)"),
        status: "tracked"
    },
    {
        id: "fmt-crate-stencil-lbrn2",
        kind: "lbrn2",
        label: tr("Crate LightBurn Project (.lbrn2)"),
        module: "logistics",
        source: "boxesCliBridge.ts",
        description: tr("LightBurn project with the cut paths of the approximate crate drawing (outer cut and slot layers)"),
        status: "tracked"
    },
    {
        id: "pdf-crate-catalog",
        kind: "pdf",
        label: tr("Crate Catalog (Axo + Cutouts)"),
        module: "logistics",
        source: "crateCatalogPdf.ts (exportCrateCatalogPdf)",
        description: tr("Printable crate inventory with hairline axo summary, PNG cutouts, savable brute weight and notes, zero financial data"),
        status: "tracked"
    },
    {
        id: "pdf-box-set-labels",
        kind: "pdf",
        label: tr("Box Set Labels Catalog"),
        module: "inventory",
        source: "boxSetLabelsPdf.ts (generateBoxSetLabelsPdf)",
        description: tr("One full-page A4 label per box of a pendant set: box PNG cutout, pieces in the box, set total, barcode and QR, zero financial data"),
        status: "tracked"
    },
    {
        id: "pdf-cylinder-labels-small",
        kind: "pdf",
        label: tr("Cylinder Labels Small Catalog"),
        module: "inventory",
        source: "boxSetLabelsPdf.ts (generateBoxSetLabelsPdf, layout half)",
        description: tr("Box set labels at half a A4 page, two per sheet: box PNG cutout, pieces in the box, set total, barcode and QR, zero financial data"),
        status: "tracked"
    },
    {
        id: "pdf-ar-cards",
        kind: "pdf",
        label: tr("AR Cards"),
        module: "inventory",
        source: "arCardsPdf.ts (generateArCardsPdf)",
        description: tr("Cards to cut out: the QR code opens the piece in 3D and AR. AR ready pieces only."),
        status: "tracked"
    }
];

/** Looks up a template catalogue entry by its id, or undefined when there is none. */
export function getTemplate(id: string): TemplateEntry | undefined {
    return TEMPLATE_CATALOGUE.find(t => t.id === id);
}

export function listTemplatesByModule(): Record<string, TemplateEntry[]> {
    const res: Record<string, TemplateEntry[]> = {};
    for (const t of TEMPLATE_CATALOGUE) {
        if (!res[t.module]) {
            res[t.module] = [];
        }
        res[t.module].push(t);
    }
    return res;
}
