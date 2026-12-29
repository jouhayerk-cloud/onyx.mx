import React, { useMemo, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
    inventoryAtom,
    exchangeRateAtom,
    userAtom,
    selectedInventoryIdsAtom,
    isBatchWizardOpenAtom,
    batchWizardItemsAtom,
    isPackingPrintWizardOpenAtom,
    isPackingNFCWizardOpenAtom,
    packingLabelSizeAtom,
    isPackagingStudioOpenAtom,
    packagingStudioStagedItemsAtom,
    financeDataAtom,
} from '../../lib/atoms';
import { isPrintCenterOpenAtom, printCenterTabAtom } from '../print/printState';
import { DEFAULT_EXCHANGE_RATE } from '../../lib/consts';
import { normalizeInventoryData } from '../../lib/utils';
import type { CatalogArtifact } from '../../lib/pdfExport';
import { exportToXLSX } from '../../lib/xlsxUtils';
import { buildArchiveCsv, type ArchiveFinance, type ArchiveItem } from '../print/builders/archiveCsv';
import { ItemTag } from '../../components/ui/ItemTag';
import { PdfPreview, type PdfDocumentSource } from '../../components/PdfPreview';
import { tr } from '../../lib/i18n';
import toast from '../onyxIsland/notify/toast';
import {
    Printer,
    FileText,
    FileSpreadsheet,
    Scissors,
    Box,
    Nfc,
    Trash2,
    Download,
    Plus,
    Layers,
} from 'lucide-react';
import {
    homeInspectedIdsAtom,
    homePrintFormatAtom,
    homePrintStagedIdsAtom,
} from './homeState';

const PUBLIC_LIKE_ROLES = new Set(['ClientViewer', 'Client']);
const ADMIN_ROLES = new Set(['Developer', 'Admin']);
const FINANCE_ROLES = new Set(['Developer', 'Admin', 'ClientBoss', 'ClientAccounting']);

interface FormatOption {
    id: string;
    label: string;
    group: 'pdf' | 'thermal' | 'xlsx' | 'fab';
    desc: string;
    adminOnly?: boolean;
}

const FORMAT_OPTIONS: FormatOption[] = [
    { id: 'compact', label: 'Ribbon Labels PDF', group: 'pdf', desc: '7/page portrait · cutouts, axo, barcode & retail' },
    { id: 'grid', label: 'Catalog Grid PDF', group: 'pdf', desc: 'Landscape A4 multi-photo catalog sheet' },
    { id: 'single', label: 'Per-Image Sheet PDF', group: 'pdf', desc: 'Portrait A4 full-page showcase' },
    { id: 'compactGrid', label: 'Color Labels PDF', group: 'pdf', desc: '6/page landscape · stone color swatches' },
    { id: 'largeColor', label: 'Large Color Labels PDF', group: 'pdf', desc: '4/page portrait large cutouts' },
    { id: 'ribbonCanoe', label: 'Ribbon Canoe PDF', group: 'pdf', desc: 'Landscape Letter · 3 canoe angles' },
    { id: 'letterCanoe', label: 'Letter Canoe PDF', group: 'pdf', desc: 'Portrait Letter large canoe cutouts' },
    { id: 'flatRibbon', label: 'Flat Ribbon PDF', group: 'pdf', desc: 'Portrait A4 canoe ribbon strips' },
    { id: 'control', label: 'Control PDF', group: 'pdf', desc: '12/page unbranded internal control sheet', adminOnly: true },
    { id: 'phomemo50x30', label: 'Phomemo 50×30mm', group: 'thermal', desc: 'Thermal 1-bit barcode & retail label' },
    { id: 'phomemo50x50', label: 'Phomemo 50×50mm', group: 'thermal', desc: 'Square 1-bit thermal label' },
    { id: 'nfc', label: 'NFC Tag Encode', group: 'thermal', desc: 'Write NDEF URL & verify QR card' },
    { id: 'print_center', label: 'Print Center Queue', group: 'thermal', desc: 'Open Print Jobs, History & Verify' },
    { id: 'xlsx_selected', label: 'Selected Items XLSX', group: 'xlsx', desc: 'Spreadsheet export of staged items' },
    { id: 'xlsx_v3', label: 'Master Workbook V3 (826)', group: 'xlsx', desc: 'Full Book 826 styled workbook' },
    { id: 'xlsx_v2', label: 'Master Workbook V2 (326)', group: 'xlsx', desc: 'Full Book 326 styled workbook' },
    { id: 'xlsx_shopify', label: 'Shopify Matrixify XLSX', group: 'xlsx', desc: 'Send staged items to Catalog Hub Matrixify', adminOnly: true },
    { id: 'csv_archive', label: 'Archive 825 CSV', group: 'xlsx', desc: 'RFC-4180 guarded Archive CSV', adminOnly: true },
    { id: 'laser_stencil', label: 'Laser Cut Stencils', group: 'fab', desc: 'Boxes.py .svg & LightBurn .lbrn2', adminOnly: true },
    { id: 'packaging', label: 'Packaging Studio', group: 'fab', desc: 'Crate BOM PDF, XLSX & dieline SVG', adminOnly: true },
];

export interface HomePrintablesStudioProps {
    searchMatchedIds: string[];
    onOpenLaserStencil: () => void;
}

export const HomePrintablesStudio: React.FC<HomePrintablesStudioProps> = ({
    searchMatchedIds,
    onOpenLaserStencil,
}) => {
    const user = useAtomValue(userAtom);
    const allInventory = useAtomValue(inventoryAtom);
    const financeDocs = useAtomValue(financeDataAtom);
    const exchangeRate = useAtomValue(exchangeRateAtom) || DEFAULT_EXCHANGE_RATE;
    const selectedInventoryIds = useAtomValue(selectedInventoryIdsAtom);
    const inspectedIds = useAtomValue(homeInspectedIdsAtom);

    const [stagedIds, setStagedIds] = useAtom(homePrintStagedIdsAtom);
    const [selectedFormat, setSelectedFormat] = useAtom(homePrintFormatAtom);

    const setSelectedInventoryIds = useSetAtom(selectedInventoryIdsAtom);
    const setPackingLabelSize = useSetAtom(packingLabelSizeAtom);
    const setPackingPrintOpen = useSetAtom(isPackingPrintWizardOpenAtom);
    const setPackingNfcOpen = useSetAtom(isPackingNFCWizardOpenAtom);
    const setPrintCenterOpen = useSetAtom(isPrintCenterOpenAtom);
    const setPrintCenterTab = useSetAtom(printCenterTabAtom);
    const setBatchWizardItems = useSetAtom(batchWizardItemsAtom);
    const setBatchWizardOpen = useSetAtom(isBatchWizardOpenAtom);
    const setPackagingItems = useSetAtom(packagingStudioStagedItemsAtom);
    const setPackagingOpen = useSetAtom(isPackagingStudioOpenAtom);

    const [includeSummary, setIncludeSummary] = useState(true);
    const [exportTitle, setExportTitle] = useState('Onyx Studio Catalog');
    const [isGenerating, setIsGenerating] = useState(false);
    const [progressPct, setProgressPct] = useState(0);
    const [previewDocs, setPreviewDocs] = useState<PdfDocumentSource[]>([]);
    const [previewOpen, setPreviewOpen] = useState(false);

    const role = user?.role || 'Client';
    const isAdmin = ADMIN_ROLES.has(role);
    const isPublicLike = PUBLIC_LIKE_ROLES.has(role);
    const isFinance = FINANCE_ROLES.has(role);

    const stagedRows = useMemo(() => {
        const wanted = new Set(stagedIds.map((id) => String(id).toUpperCase()));
        return allInventory.filter((row: any) => {
            const d = row?.data || row;
            return (
                wanted.has(String(row?.row).toUpperCase()) ||
                wanted.has(String(d?.id).toUpperCase()) ||
                wanted.has(String(d?.item_id || '').toUpperCase()) ||
                wanted.has(String(d?.book_barcode || '').toUpperCase())
            );
        });
    }, [allInventory, stagedIds]);

    const visibleFormats = useMemo(
        () => FORMAT_OPTIONS.filter((f) => !f.adminOnly || isAdmin),
        [isAdmin]
    );

    const mergeIntoStaged = (ids: (string | number)[]) => {
        const clean = ids.map(String).filter(Boolean);
        if (clean.length === 0) return;
        setStagedIds((prev) => Array.from(new Set([...prev, ...clean])));
    };

    const handleRunFormat = async (fmtOverride?: string) => {
        const fmt = fmtOverride || selectedFormat;

        if (fmt === 'xlsx_v3') {
            document.dispatchEvent(new CustomEvent('triggerMasterExportV3'));
            toast.success(tr('Triggered Master Workbook V3 (826)'));
            return;
        }
        if (fmt === 'xlsx_v2') {
            document.dispatchEvent(new CustomEvent('triggerMasterExport'));
            toast.success(tr('Triggered Master Workbook V2 (326)'));
            return;
        }
        if (fmt === 'laser_stencil') {
            onOpenLaserStencil();
            return;
        }
        if (fmt === 'print_center') {
            setPrintCenterTab('queue');
            setPrintCenterOpen(true);
            return;
        }
        if (fmt === 'packaging') {
            setPackagingItems(stagedRows);
            setPackagingOpen(true);
            return;
        }

        if (stagedRows.length === 0) {
            toast.error(tr('Stage at least one item first'));
            return;
        }

        const rowIds = stagedRows.map((r: any) => String(r.row || r.data?.id));

        if (fmt === 'phomemo50x30' || fmt === 'phomemo50x50') {
            setSelectedInventoryIds(rowIds);
            setPackingLabelSize(fmt === 'phomemo50x50' ? '50x50' : '50x30');
            setPackingPrintOpen(true);
            return;
        }

        if (fmt === 'nfc') {
            setSelectedInventoryIds(rowIds);
            setPackingNfcOpen(true);
            return;
        }

        if (fmt === 'xlsx_shopify') {
            setBatchWizardItems(stagedRows);
            setBatchWizardOpen(true);
            return;
        }

        if (fmt === 'xlsx_selected') {
            const headers = isPublicLike
                ? ['TAG ID', 'Shape', 'Description', 'Color', 'Material', 'Qty', 'W cm', 'L cm', 'H cm', 'Weight kg']
                : ['TAG ID', 'Vendor', 'Shape', 'Description', 'Color', 'Material', 'Qty', 'Price MXN', 'W cm', 'L cm', 'H cm', 'Weight kg'];
            const rows = stagedRows.map((r: any) => {
                const raw = r.data || r;
                const n = normalizeInventoryData(raw);
                const tag = raw.book_barcode || n.itemId || String(r.row);
                return isPublicLike
                    ? [tag, n.shape || '', n.shortDescription || '', n.color || '', n.material || '', n.quantity || 1, n.width_cm || '', n.length_cm || '', n.height_cm || '', n.weight_kg || '']
                    : [tag, n.vendor || '', n.shape || '', n.shortDescription || '', n.color || '', n.material || '', n.quantity || 1, n.price || 0, n.width_cm || '', n.length_cm || '', n.height_cm || '', n.weight_kg || ''];
            });
            await exportToXLSX(`onyx_staged_${Date.now()}.xlsx`, [{ name: 'Selected', data: [headers, ...rows] }]);
            toast.success(`${tr('Exported XLSX')} (${rows.length})`);
            return;
        }

        if (fmt === 'csv_archive') {
            const archiveItems: ArchiveItem[] = stagedRows.map((r: any) => {
                const raw = r.data || r;
                const n = normalizeInventoryData(raw);
                return {
                    id: r.row || raw.id,
                    vendor: String(n.vendor || ''),
                    tag_id: raw.book_barcode || n.itemId,
                    item_number: String(n.itemNumber || ''),
                    item_date: raw.created_at || null,
                    description: n.shortDescription || n.shape || '',
                    quantity: Number(n.quantity || 1),
                    weight_kg: Number(n.weight_kg || 0),
                    height_cm: Number(n.height_cm || 0),
                    width_cm: Number(n.width_cm || 0),
                    length_cm: Number(n.length_cm || 0),
                };
            });
            const finMap: Record<string, ArchiveFinance> = {};
            if (isFinance) {
                for (const r of stagedRows) {
                    const raw = r.data || r;
                    const idKey = String(r.row || raw.id);
                    const matching = financeDocs.filter((f) => String(f.related_ids || '').includes(idKey));
                    finMap[idKey] = {
                        price_mxn: Number(raw.price_mxn || 0),
                        total_pesos: matching.reduce((acc, m) => acc + Number(m.amount || 0), 0),
                    };
                }
            }
            const csv = buildArchiveCsv(archiveItems, finMap, isFinance, { season: '825' }, 'home', 1);
            const blob = new Blob([csv.text], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = csv.fileName;
            a.click();
            URL.revokeObjectURL(url);
            toast.success(`${tr('Exported CSV')} (${csv.rowCount})`);
            return;
        }

        // PDF Formats via exportCatalogPdf
        setIsGenerating(true);
        setProgressPct(5);
        try {
            const artifacts: CatalogArtifact[] = stagedRows.map((r: any) => {
                const raw = r.data || r;
                const norm = normalizeInventoryData(raw);
                const imgs = [norm.generatedPngUrl, norm.image_url, ...(norm.mediaUrls ? String(norm.mediaUrls).split(',') : [])]
                    .map((s) => String(s || '').trim())
                    .filter(Boolean);
                return {
                    data: raw,
                    codes: undefined,
                    images: imgs,
                } as unknown as CatalogArtifact;
            });

            const isControl = fmt === 'control';
            const method = (isControl ? 'compact' : fmt) as any;
            const { exportCatalogPdf } = await import('../../lib/pdfExport');
            const blob = (await exportCatalogPdf(
                artifacts,
                {
                    title: exportTitle || 'Onyx Studio Catalog',
                    method,
                    exportType: 'catalog',
                    includeSummary: !isControl && includeSummary,
                    control: isControl,
                },
                (pct) => setProgressPct(Math.round(pct)),
                'blob'
            )) as unknown as Blob;

            if (blob instanceof Blob) {
                setPreviewDocs([
                    {
                        key: `${fmt}-${Date.now()}`,
                        label: FORMAT_OPTIONS.find((o) => o.id === fmt)?.label || fmt,
                        filename: `onyx_${fmt}_${Date.now()}.pdf`,
                        blob,
                        meta: `${artifacts.length} ${tr('items')}`,
                    },
                ]);
                setPreviewOpen(true);
            }
        } catch (err: any) {
            toast.error(err?.message || tr('Failed to generate PDF'));
        } finally {
            setIsGenerating(false);
            setProgressPct(0);
        }
    };

    const grouped = {
        pdf: visibleFormats.filter((f) => f.group === 'pdf'),
        thermal: visibleFormats.filter((f) => f.group === 'thermal'),
        xlsx: visibleFormats.filter((f) => f.group === 'xlsx'),
        fab: visibleFormats.filter((f) => f.group === 'fab'),
    };

    return (
        <div className="flex flex-col gap-3 h-full min-h-0 overflow-y-auto pr-0.5">
            <PdfPreview
                isOpen={previewOpen}
                onClose={() => setPreviewOpen(false)}
                docs={previewDocs}
                title={exportTitle || tr('PDF Preview')}
            />

            {/* Staged Items Tray */}
            <div className="p-3 rounded-xl flex flex-col gap-2.5" style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                        <Layers size={14} style={{ color: 'var(--ui-accent-text)' }} />
                        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--ui-ink)' }}>
                            {tr('Staged Print Tray')} ({stagedRows.length})
                        </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                        {searchMatchedIds.length > 0 && (
                            <button
                                type="button"
                                onClick={() => mergeIntoStaged(searchMatchedIds)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-surface)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                            >
                                <Plus size={11} />
                                <span>{tr('Search Results')} ({searchMatchedIds.length})</span>
                            </button>
                        )}
                        {selectedInventoryIds.length > 0 && (
                            <button
                                type="button"
                                onClick={() => mergeIntoStaged(selectedInventoryIds)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-surface)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                            >
                                <Plus size={11} />
                                <span>{tr('Selected Inventory')} ({selectedInventoryIds.length})</span>
                            </button>
                        )}
                        {inspectedIds.length > 0 && (
                            <button
                                type="button"
                                onClick={() => mergeIntoStaged(inspectedIds)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                style={{ background: 'var(--ui-surface)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                            >
                                <Plus size={11} />
                                <span>{tr('Inspected')}</span>
                            </button>
                        )}
                        {stagedIds.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setStagedIds([])}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                style={{ color: 'var(--ui-dim)' }}
                            >
                                <Trash2 size={11} />
                                <span>{tr('Clear')}</span>
                            </button>
                        )}
                    </div>
                </div>

                {stagedRows.length === 0 ? (
                    <div className="text-xs py-2" style={{ color: 'var(--ui-dim)' }}>
                        {tr('No items staged yet. Click "+ Print" on any item, or use Master Workbook / Laser Stencils below.')}
                    </div>
                ) : (
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {stagedRows.map((row: any) => {
                            const raw = row.data || row;
                            const id = String(row.row || raw.id);
                            return (
                                <div
                                    key={id}
                                    className="inline-flex items-center gap-1 pr-1.5 rounded-full"
                                    style={{ background: 'var(--ui-surface)', border: '1px solid var(--ui-edge)' }}
                                >
                                    <ItemTag item={raw} exchangeRate={exchangeRate} workbook={String(raw.workbook || '826')} hideCode={isPublicLike} />
                                    <button
                                        type="button"
                                        onClick={() => setStagedIds((prev) => prev.filter((x) => x !== id && x.toUpperCase() !== String(raw.book_barcode || '').toUpperCase()))}
                                        className="text-xs opacity-60 hover:opacity-100 cursor-pointer px-1"
                                        style={{ color: 'var(--ui-ink)' }}
                                        aria-label={tr('Remove')}
                                    >
                                        ×
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Title & Run Bar */}
                <div className="flex items-center gap-2 flex-wrap pt-1">
                    <input
                        type="text"
                        value={exportTitle}
                        onChange={(e) => setExportTitle(e.target.value)}
                        placeholder={tr('Document title...')}
                        className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg text-xs outline-none"
                        style={{ background: 'var(--ui-surface)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                    />
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" style={{ color: 'var(--ui-dim)' }}>
                        <input
                            type="checkbox"
                            checked={includeSummary}
                            onChange={(e) => setIncludeSummary(e.target.checked)}
                        />
                        <span>{tr('Summary page')}</span>
                    </label>
                    <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => handleRunFormat()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
                        style={{ background: 'var(--ui-accent)', color: 'var(--ui-accent-ink)' }}
                    >
                        <Download size={13} />
                        <span>{isGenerating ? `${progressPct}%` : tr('Generate Selected')}</span>
                    </button>
                </div>
            </div>

            {/* Format Categories */}
            {(
                [
                    { key: 'pdf', title: tr('PDF Catalogs & Labels'), icon: FileText, items: grouped.pdf },
                    { key: 'thermal', title: tr('Thermal Labels, NFC & Queue'), icon: Nfc, items: grouped.thermal },
                    { key: 'xlsx', title: tr('Spreadsheets & CSV'), icon: FileSpreadsheet, items: grouped.xlsx },
                    { key: 'fab', title: tr('Fabrication & Packaging'), icon: Scissors, items: grouped.fab },
                ] as const
            ).map((section) => {
                if (section.items.length === 0) return null;
                const IconComp = section.icon;
                return (
                    <div key={section.key} className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--ui-dim)' }}>
                            <IconComp size={12} />
                            <span>{section.title}</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {section.items.map((opt) => {
                                const isSel = selectedFormat === opt.id;
                                return (
                                    <div
                                        key={opt.id}
                                        onClick={() => setSelectedFormat(opt.id)}
                                        className="p-2.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition-colors"
                                        style={{
                                            background: isSel ? 'var(--ui-on)' : 'var(--ui-well)',
                                            border: `1px solid ${isSel ? 'var(--ui-accent)' : 'var(--ui-edge)'}`,
                                        }}
                                    >
                                        <div className="min-w-0">
                                            <div className="text-xs font-bold truncate" style={{ color: 'var(--ui-ink)' }}>{opt.label}</div>
                                            <div className="text-[10px] truncate" style={{ color: 'var(--ui-dim)' }}>{opt.desc}</div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedFormat(opt.id);
                                                handleRunFormat(opt.id);
                                            }}
                                            className="px-2 py-1 rounded-md text-[11px] font-semibold shrink-0 cursor-pointer"
                                            style={{ background: 'var(--ui-surface)', color: 'var(--ui-ink)', border: '1px solid var(--ui-edge)' }}
                                        >
                                            <Printer size={11} />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};
