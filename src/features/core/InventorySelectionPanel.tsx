import React, { lazy, Suspense, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai/react';
import {
    SquareCheckBig,
    X,
    Tag,
    Package,
    DollarSign,
    Copy,
    FileSpreadsheet,
    BookOpen,
    Sparkles,
    Pipette,
    Images,
    Radio,
    ClipboardPaste,
    Ellipsis,
    Check,
} from 'lucide-react';
import { ExportWizard } from '../../components/ExportWizard';
import {
    activeViewAtom,
    isInventorySelectionModeAtom,
    selectedInventoryIdsAtom,
    filteredInventoryIdsAtom,
    inventoryAtom,
    exchangeRateAtom,
    workbookVersionAtom,
    inventoryExportSelectedXLSXTriggerAtom,
    isBatchWizardOpenAtom,
    batchWizardItemsAtom,
    isPackingCrateWizardOpenAtom,
    isPaymentWizardOpenAtom,
    isPackingPrintWizardOpenAtom,
    imageCanvasTargetAtom,
    imageCanvasItemIdsAtom,
    galleryItemIdsAtom,
    userAtom,
} from '../../lib/atoms';
import { normalizeInventoryData, calculateCodesAndPrices, collectExportImages, getCleanImageUrl } from '../../lib/utils';
import { DEFAULT_EXCHANGE_RATE } from '../../lib/consts';
import toast from '../onyxIsland/notify/toast';
import { tr, trf } from '../../lib/i18n';
import { selectByTags } from '../../lib/tagSelection';

// Lazy: it pulls in pdfExport (the catalog order and colour bars).
const CatalogShareModal = lazy(() => import('./CatalogShareModal').then(m => ({ default: m.CatalogShareModal })));

/** Shared Inventory batch-selection Ribbon bar + catalog PDF export wizard. */
export const InventorySelectionPanel: React.FC<{ className?: string }> = ({ className = '' }) => {
    const setView = useSetAtom(activeViewAtom);
    const setSelectionMode = useSetAtom(isInventorySelectionModeAtom);
    const [moreOpen, setMoreOpen] = useState(false);   // phone tray: the export and studio actions
    const filteredIds = useAtomValue(filteredInventoryIdsAtom);
    const [selectedIds, setSelectedIds] = useAtom(selectedInventoryIdsAtom);
    const allInventory = useAtomValue(inventoryAtom);
    // The book rate (17 unless changed), not the live market rate: the stored codes and tags are priced at it.
    const fixedEx = useAtomValue(exchangeRateAtom) || DEFAULT_EXCHANGE_RATE;
    const workbookPrefix = useAtomValue(workbookVersionAtom);
    const user = useAtomValue(userAtom);

    const setPrintWizardOpen = useSetAtom(isPackingPrintWizardOpenAtom);
    const setPackOpen = useSetAtom(isPackingCrateWizardOpenAtom);
    const setPayOpen = useSetAtom(isPaymentWizardOpenAtom);
    const setImageCanvasTarget = useSetAtom(imageCanvasTargetAtom);
    const setImageCanvasItemIds = useSetAtom(imageCanvasItemIdsAtom);
    const setGalleryItemIds = useSetAtom(galleryItemIdsAtom);
    const setExportSelectedXLSX = useSetAtom(inventoryExportSelectedXLSXTriggerAtom);
    const setIsBatchWizardOpen = useSetAtom(isBatchWizardOpenAtom);
    const setBatchWizardItems = useSetAtom(batchWizardItemsAtom);

    const [isCatalogExportOpen, setIsCatalogExportOpen] = useState(false);
    const [catalogExportProgress, setCatalogExportProgress] = useState(0);
    const [catalogExportStatus, setCatalogExportStatus] = useState('');
    const [catalogPdfBlobUrl, setCatalogPdfBlobUrl] = useState<string | null>(null);
    const [isShareOpen, setIsShareOpen] = useState(false);

    const hasSelection = selectedIds.length > 0;
    const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    const isAdminOrDev = user?.role === 'Developer' || user?.role === 'Admin';

    const getSelectedItems = () => allInventory.filter(item => selectedIds.includes(item.row));

    const handleSelectAll = () => {
        if (allSelected) {
            setSelectedIds([]);
            toast.success(tr('Selection Cleared'));
            return;
        }
        setSelectedIds(filteredIds);
        toast.success(`Selected ${filteredIds.length} items`);
    };

    const handlePasteTags = async () => {
        // Safari or a denied permission: fall back to typing/pasting into a prompt.
        const text = await navigator.clipboard.readText().catch(() => window.prompt(tr('Paste tags')) ?? '');
        const { ids, missing } = selectByTags(allInventory, text);
        if (!ids.length) { toast.error(tr('No tag in that text matches an item')); return; }
        setSelectedIds(ids);
        toast.success(trf('{n} items selected', { n: ids.length }));
        if (missing.length) toast.error(`${trf('{n} not found', { n: missing.length })}: ${missing.slice(0, 8).join(' ')}`);
    };

    const handleCopyTags = () => {
        const items = getSelectedItems();
        const tags = items.map(item => {
            const codes = calculateCodesAndPrices(item.data, fixedEx, workbookPrefix);
            return codes.bookBarcode;
        }).filter(Boolean).join(' ');
        if (tags) {
            navigator.clipboard.writeText(tags);
            toast.success(`Copied ${items.length} tags to clipboard`);
        }
    };

    const handleOpenImageCanvas = () => {
        const ids = getSelectedItems().map(item => String(item.data.id || item.row));
        if (!ids.length) return;
        setImageCanvasItemIds(ids);
        setImageCanvasTarget({ itemId: ids[0], angleIndex: 0 });
        setView('image-canvas');
    };

    const handleOpenGallery = () => {
        const ids = getSelectedItems().map(item => String(item.data.id || item.row));
        if (!ids.length) return;
        setGalleryItemIds(ids);
        setView('gallery');
    };

    const handleOpenAIWizard = () => {
        setBatchWizardItems(getSelectedItems());
        setIsBatchWizardOpen(true);
    };

    const [boxCountsDefault, setBoxCountsDefault] = useState('');
    const handleExportCatalogPdf = async () => {
        const items = getSelectedItems();
        if (items.length === 0) {
            toast.error(tr('Please select items to export'));
            return;
        }
        // Box Set Labels: pre-fill pieces per box for the selected sets (lazy, keeps jsPDF out of this chunk).
        const { boxCountsTemplate } = await import('../../lib/boxSetLabelsPdf');
        const tpl = boxCountsTemplate(items);
        const tags = (t: string) => t.split('\n').map(l => l.split(':')[0].trim()).sort().join();
        setBoxCountsDefault(prev => (prev && tags(prev) === tags(tpl) ? prev : tpl));
        setIsCatalogExportOpen(true);
    };

    const handleStartCatalogExport = async (cfg: any) => {
        // Without this the wizard shows the PDF of the last run as the finished one.
        setCatalogExportProgress(0);
        if (catalogPdfBlobUrl) URL.revokeObjectURL(catalogPdfBlobUrl);
        setCatalogPdfBlobUrl(null);
        try {
            const selectedItems = getSelectedItems();
            if (cfg.method === 'boxSetLabels' || cfg.method === 'cylinderLabelsSmall') {
                const small = cfg.method === 'cylinderLabelsSmall';
                const { generateBoxSetLabelsPdf } = await import('../../lib/boxSetLabelsPdf');
                const result = await generateBoxSetLabelsPdf(selectedItems, {
                    title: cfg.title || (small ? 'Cylinder Labels Small Catalog' : 'Box Set Labels Catalog'),
                    layout: small ? 'half' : 'full',
                    boxCounts: cfg.boxCounts,
                    mode: 'blob',
                    onProgress: (p: number, s?: string) => {
                        setCatalogExportProgress(p);
                        if (s) setCatalogExportStatus(s);
                    }
                });
                setCatalogPdfBlobUrl(result.blobUrl);
                toast.success(`${tr(small ? 'Cylinder Labels Small ready' : 'Box Set Labels ready')}: ${result.boxCount} ${tr('boxes')}`);
                return;
            }
            if (cfg.method === 'arCards') {
                const { generateArCardsPdf } = await import('../../lib/arCardsPdf');
                const { blobUrl, cardCount, notReady, failed } = await generateArCardsPdf(selectedItems, {
                    title: cfg.title || 'AR Cards',
                    onProgress: (p: number, s?: string) => {
                        setCatalogExportProgress(p);
                        if (s) setCatalogExportStatus(s);
                    }
                });
                setCatalogPdfBlobUrl(blobUrl);
                toast.success(trf('{n} AR cards ready. Print at 100 %, matte paper.', { n: cardCount }));
                const list = (tags: string[]) => `${tags.slice(0, 8).join(' ')}${tags.length > 8 ? '…' : ''}`;
                if (notReady.length) toast.error(`${trf('{n} left out, not AR ready', { n: notReady.length })}: ${list(notReady)}`);
                if (failed.length) toast.error(`${trf('{n} left out, no color map or no connection', { n: failed.length })}: ${list(failed)}`);
                return;
            }
            if (cfg.method === 'crateCatalog') {
                const { exportCrateCatalogPdf } = await import('../../lib/crateCatalogPdf');
                const virtualCrate = {
                    id: 'SEL-CATALOG',
                    type: 'crate',
                    status: 'Packed',
                    width_cm: 120,
                    length_cm: 120,
                    height_cm: 120,
                    inventory_ids: selectedItems.map(item => `${item.row}:1`).join(','),
                    description: cfg.notes || '',
                    updated_at: new Date().toISOString()
                };
                const rawBw = cfg.bruteWeight ? parseFloat(String(cfg.bruteWeight).trim()) : NaN;
                const result = await exportCrateCatalogPdf([virtualCrate], [virtualCrate], allInventory, {
                    title: cfg.title || 'Crate Catalog · Selection',
                    shipmentNotes: cfg.notes,
                    branding: cfg.branding,
                    includeAxoSummary: cfg.includeSummary !== false,
                    includeManifest: true,
                    mode: 'blob',
                    overrides: Number.isFinite(rawBw) && rawBw > 0
                        ? { 'SEL-CATALOG': { bruteWeight: rawBw, notes: cfg.notes || '' } }
                        : undefined,
                    onProgress: (p: number, s?: string) => {
                        setCatalogExportProgress(p);
                        if (s) setCatalogExportStatus(s);
                    }
                });
                setCatalogPdfBlobUrl(result.blobUrl);
                toast.success(tr('Crate Catalog ready'));
                return;
            }
            const itemsToExport = selectedItems.map(item => {
                const norm = normalizeInventoryData(item.data || item);
                const rawCleanPng = norm.generatedPngUrl || norm.generated_png_url || norm.maskUrl;
                const cleanPng = rawCleanPng ? getCleanImageUrl(rawCleanPng) : null;
                const exportImgs = collectExportImages(norm);
                // User requirement: Gallery must show ONLY clean room photos, no PNG or SVG cutouts
                const imgs = Array.from(new Set(exportImgs.length > 0 ? exportImgs : (cleanPng ? [cleanPng] : [])));
                const codes = calculateCodesAndPrices(item.data || item, fixedEx, workbookPrefix || '1');

                return {
                    data: {
                        ...norm,
                        generatedPngUrl: norm.generatedPngUrl || rawCleanPng
                    },
                    codes: {
                        bookBarcode: codes.bookBarcode || norm.itemId || '',
                        bookAqCode: codes.bookAqCode,
                        bookLandCode: codes.bookLandCode,
                        bookRetail: codes.bookRetail,
                        primaryPriceLabel: 'USD RETAIL',
                        primaryPriceValue: `$${codes.bookRetail} USD`
                    },
                    images: imgs,
                    exportType: 'catalog'
                };
            });

            const { exportCatalogPdf } = await import('../../lib/pdfExport');
            const blob = await exportCatalogPdf(itemsToExport as any, {
                title: cfg.title || 'ONYX COLLECTION',
                method: cfg.method || 'grid',
                subtitle: cfg.subtitle,
                includeSummary: cfg.includeSummary,
                exportType: 'catalog'
            }, (p: number, s: string) => {
                setCatalogExportProgress(p);
                setCatalogExportStatus(s);
            }, 'blob');

            if (blob instanceof Blob) {
                const url = URL.createObjectURL(blob);
                setCatalogPdfBlobUrl(url);
            }
            toast.success(tr('Catalog PDF generated successfully!'));
        } catch (err: any) {
            console.error('PDF Export error:', err);
            toast.error(tr('Failed to export PDF catalog: ') + (err?.message || ''));
            // Keep the owner's per-box counts for the next try instead of the defaults.
            if (cfg?.method === 'boxSetLabels' || cfg?.method === 'cylinderLabelsSmall') setBoxCountsDefault(cfg.boxCounts || '');
            setCatalogExportProgress(0);
            setIsCatalogExportOpen(false);
        }
    };

    return (
        <>
            <div className={`utb-batch-ribbon ${className}`} data-has-selection={hasSelection ? 'true' : 'false'} data-more={moreOpen ? 'true' : 'false'}>
                {/* Group 1: Live Selection Scope */}
                <div className="utb-batch-scope" role="group" aria-label={tr('Selected')}>
                    <div className="utb-batch-counter" aria-live="polite">
                        <div className="utb-batch-counter-top">
                            <span className="utb-batch-counter-num">{selectedIds.length}</span>
                            <span className="utb-batch-counter-total">/{filteredIds.length}</span>
                        </div>
                        <span className="utb-batch-counter-label">{tr('Selected')}</span>
                    </div>

                    <button
                        type="button"
                        onClick={handleSelectAll}
                        aria-pressed={allSelected}
                        className="utb-batch-tile"
                        title={tr('Select All')}
                        aria-label={tr('Select All')}
                    >
                        <SquareCheckBig size={16} strokeWidth={2} aria-hidden="true" />
                        <span>{tr('All')}</span>
                    </button>

                    {/* Staff only: pasting searches all items, past the list's Vendor role filter. */}
                    {isAdminOrDev && (
                        <button
                            type="button"
                            onClick={handlePasteTags}
                            className="utb-batch-tile"
                            aria-label={tr('Paste tags')}
                            title={tr('Paste tags')}
                        >
                            <ClipboardPaste size={16} strokeWidth={2} aria-hidden="true" />
                            <span>{tr('Paste')}</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => { setSelectedIds([]); toast.success(tr('Selection Cleared')); }}
                        disabled={!hasSelection}
                        className="utb-batch-tile"
                        aria-label={tr('Clear')}
                        title={tr('Clear')}
                    >
                        <X size={16} strokeWidth={2} aria-hidden="true" />
                        <span>{tr('Clear')}</span>
                    </button>

                    {/* phone tray: leaves selection like the island's Select tool does */}
                    <button
                        type="button"
                        onClick={() => { setSelectedIds([]); setSelectionMode(false); }}
                        className="utb-batch-tile utb-tray-only"
                    >
                        <Check size={16} strokeWidth={2} aria-hidden="true" />
                        <span>{tr('Done')}</span>
                    </button>
                </div>

                {!hasSelection && <p className="utb-tray-only utb-batch-hint">{tr('Tap items to select them')}</p>}

                <span className="utb-batch-sep" aria-hidden="true" />

                {/* Command Groups */}
                <div className="utb-batch-actions">
                    {/* Live Catalog from the selection; the sheet also lists and revokes published ones. */}
                    {isAdminOrDev && (
                        <>
                            <div className="utb-batch-group utb-batch-group--live">
                                <button
                                    type="button"
                                    onClick={() => setIsShareOpen(true)}
                                    className="utb-batch-tile utb-batch-tile--primary"
                                    title={tr('Live Catalog')}
                                    aria-label={tr('Live Catalog')}
                                >
                                    <Radio size={16} strokeWidth={2.1} aria-hidden="true" />
                                    <span>{tr('Live')}</span>
                                </button>
                            </div>
                            <span className="utb-batch-sep" aria-hidden="true" />
                        </>
                    )}

                    {/* Group 2: Operations */}
                    <div className="utb-batch-group" role="group" aria-label={tr('Operations')}>
                        <button
                            type="button"
                            onClick={() => setPackOpen(true)}
                            className="utb-batch-tile utb-batch-tile--primary"
                            title={tr('Pack Items')}
                            aria-label={tr('Pack Items')}
                        >
                            <Package size={16} strokeWidth={2.1} aria-hidden="true" />
                            <span>{tr('Pack')}</span>
                            {hasSelection && (
                                <span className="utb-batch-count tabular-nums">{selectedIds.length}</span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => setPrintWizardOpen(true)}
                            className="utb-batch-tile"
                            title={tr('Labels')}
                            aria-label={tr('Labels')}
                        >
                            <Tag size={16} strokeWidth={2} aria-hidden="true" />
                            <span>{tr('Labels')}</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setPayOpen(true)}
                            className="utb-batch-tile"
                            title={tr('Payment Workflow')}
                            aria-label={tr('Payment Workflow')}
                        >
                            <DollarSign size={16} strokeWidth={2} aria-hidden="true" />
                            <span>{tr('Pay')}</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => setMoreOpen(!moreOpen)}
                        aria-expanded={moreOpen}
                        className="utb-batch-tile utb-tray-only utb-batch-more"
                    >
                        <Ellipsis size={16} strokeWidth={2} aria-hidden="true" />
                        <span>{moreOpen ? tr('Less') : tr('More')}</span>
                    </button>

                    <span className="utb-batch-sep" aria-hidden="true" />

                    {/* Group 3: Export & Share */}
                    <div className="utb-batch-group utb-batch-group--export" role="group" aria-label={tr('Export')}>
                        <button
                            type="button"
                            onClick={handleCopyTags}
                            className="utb-batch-tile"
                            title={tr('Copy Tag IDs')}
                            aria-label={tr('Copy Tag IDs')}
                        >
                            <Copy size={16} strokeWidth={2} aria-hidden="true" />
                            <span>{tr('Copy')}</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setExportSelectedXLSX(Date.now())}
                            className="utb-batch-tile"
                            title={tr('Export XLSX')}
                            aria-label={tr('Export XLSX')}
                        >
                            <FileSpreadsheet size={16} strokeWidth={2} aria-hidden="true" />
                            <span>XLSX</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleExportCatalogPdf}
                            className="utb-batch-tile"
                            title={tr('Export Catalog PDF')}
                            aria-label={tr('Export Catalog PDF')}
                        >
                            <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
                            <span>{tr('Catalog')}</span>
                        </button>

                    </div>

                    {/* Group 4: Studio / AI */}
                    <div className="utb-batch-group utb-batch-group--studio" role="group" aria-label={tr('Studio')}>
                        <button
                            type="button"
                            onClick={handleOpenAIWizard}
                            className="utb-batch-tile"
                            title={tr('AI Batch Process')}
                            aria-label={tr('AI Batch Process')}
                        >
                            <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
                            <span>{tr('AI Gen')}</span>
                        </button>

                        {isAdminOrDev && (
                            <button
                                type="button"
                                onClick={handleOpenImageCanvas}
                                className="utb-batch-tile"
                                title={tr('Image Canvas · Cloud L4 IOPaint & SAM 3')}
                                aria-label={tr('Image Canvas')}
                            >
                                <Pipette size={16} strokeWidth={2} aria-hidden="true" />
                                <span>{tr('Canvas')}</span>
                            </button>
                        )}

                        {isAdminOrDev && (
                            <button
                                type="button"
                                onClick={handleOpenGallery}
                                className="utb-batch-tile"
                                title={tr('Gallery · rendered JPG frames')}
                                aria-label={tr('Gallery')}
                            >
                                <Images size={16} strokeWidth={2} aria-hidden="true" />
                                <span>{tr('Gallery')}</span>
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {isCatalogExportOpen && (
                <ExportWizard
                    isOpen={isCatalogExportOpen}
                    onClose={() => {
                        setIsCatalogExportOpen(false);
                        setCatalogExportProgress(0);
                        if (catalogPdfBlobUrl) {
                            URL.revokeObjectURL(catalogPdfBlobUrl);
                            setCatalogPdfBlobUrl(null);
                        }
                    }}
                    onStart={handleStartCatalogExport}
                    progress={catalogExportProgress}
                    status={catalogExportStatus}
                    moduleName="Onyx Collection"
                    pdfBlobUrl={catalogPdfBlobUrl}
                    initialBoxCounts={boxCountsDefault}
                    arCards
                />
            )}

            {isShareOpen && isAdminOrDev && (
                <Suspense fallback={null}>
                    <CatalogShareModal
                        records={getSelectedItems() as any}
                        rate={fixedEx}
                        workbookPrefix={workbookPrefix || '1'}
                        onClose={() => setIsShareOpen(false)}
                    />
                </Suspense>
            )}
        </>
    );
};
