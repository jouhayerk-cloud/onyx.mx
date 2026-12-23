import React, { useState, useMemo, useEffect, memo } from 'react';
import { createPortal } from 'react-dom';
import type { Database } from '../../lib/database.types';
import { useAtom, useAtomValue, useSetAtom } from 'jotai/react';
import { Box, Plus, Search, Package, ArrowLeft, ArrowRight, X, CheckCircle2, Loader2, FileText, ChevronDown, ChevronUp, LayoutGrid, ImageOff, Download, Trash2, RotateCcw, Truck, Pencil, Save, Hash, Ruler, Shield, Check, FolderUp, Printer, Cuboid, Layers, Scissors, Archive, BookOpen } from 'lucide-react';
import toast from '../onyxIsland/notify/toast';
import { supabase } from '../../lib/supabase';
import { unpackItems } from './packItems';
import { useDatabase, useNotify } from '../../lib/hooks';
import { cratesVersionAtom, logisticsSubTabAtom, isDummyModeAtom, inventoryAtom, exchangeRateAtom, TOP_BAR_SEARCH_ATOM, isCrateCreationModalOpenAtom, financeDataAtom, isWarehouseSelectionModeAtom, warehouseSelectedIdsAtom, showWarehouseExportWizardAtom, isCratePackingManagerOpenAtom, packingManagerTargetCrateIdAtom, CrateStatus} from '../../lib/atoms';
import { useViewItemIds } from '../../lib/viewItems';
import { computeCutTelemetry, generateProceduralCrateSvg, type PackedItemSpec } from '../../lib/logistics/boxesBridge';
import { downloadLaserCutfileSvg, downloadLightBurnProject, generateLightBurnProjectXml } from '../../lib/logistics/boxesCliBridge';
import { getCrateInternalVolume, getItemPaddedVolume, getCleanImageUrl, normalizeInventoryData, calculateCodesAndPrices, getCrateDisplayName } from '../../lib/utils';
import {
    getDynamicCrateIdComponents,
    generateDynamicCrateId,
    getSafeCrateFilename,
    isCrate826,
    extractCrateVendors,
    parseCrateSummaryMeta,
    serializeCrateSummaryMeta,
    parseCrateIndex,
    parseCrateBruteWeight,
    type CrateEraFilter
} from '../../lib/crateNaming';
import { persistCrateMetadata } from '../../lib/cratePersistence';
import { ItemTag } from '../../components/ui/ItemTag';
import { exportCrateManifesto, type ManifestoItem, type ManifestoMeta } from '../../lib/crateManifesto';
import { exportCrateCatalogPdf } from '../../lib/crateCatalogPdf';
import { CrateCatalogModal } from './CrateCatalogModal';
import { ExportWizard } from '../../components/ExportWizard';
import { ExportCratesWizard } from './ExportCratesWizard';
import { vendors, DEFAULT_EXCHANGE_RATE } from '../../lib/consts';
import { findInventoryByRow } from '../../lib/inventoryIndex';
import { tr } from '../../lib/i18n';
import { el } from '../../lib/i18nEnums';
import './warehousePacked.css';

function contrastInk(hex: string): string {
    const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
    if (!m) return '#ffffff';
    const [r, g, b] = [0, 2, 4]
        .map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.22 ? '#0b0908' : '#ffffff';
}

// ─── Container Kind Classifier ────────────────────────────────────────────────
export function getCrateKind(crate: { type?: string; width_cm?: number; length_cm?: number; height_cm?: number }): 'crate' | 'pallet' | 'box' {
    const isPallet = crate.type === 'pallet' || ((crate.height_cm || 0) <= 40 && crate.type !== 'cardboard' && !(crate.width_cm === 38 && crate.length_cm === 41 && crate.height_cm === 38));
    if (isPallet) return 'pallet';
    const isBox = crate.type === 'cardboard' || (crate.width_cm === 38 && crate.length_cm === 41 && crate.height_cm === 38);
    if (isBox) return 'box';
    return 'crate';
}

// ─── Wireframe Crate SVG ─────────────────────────────────────────────────────
export const WireframeCrate: React.FC<{ w?: number; l?: number; h?: number; status?: string; type?: string; count?: number; fillPct?: number }> = ({
    w = 60, l = 60, h = 60, status = 'Empty', type = 'crate', count = 1, fillPct = 0
}) => {
    const kind = getCrateKind({ type, width_cm: w, length_cm: l, height_cm: h });
    const isPallet = kind === 'pallet';
    const isBox = kind === 'box';
    const visH = isPallet ? 14 : h;
    const maxDim = Math.max(w, l, visH, 1);
    const scale = 56 / maxDim;
    const dw = Math.round(w * scale);
    const dl = Math.round(l * scale);
    const dh = Math.round(visH * scale);
    const depth = Math.round(dl * 0.38);

    // Dynamic accent color: Pallet = Sky-Blue, Box/Laser = Cyan, Crate = Amber/Gold
    const accentColor = isPallet
        ? '#38bdf8'
        : isBox
        ? '#06b6d4'
        : status === 'Packed'
        ? '#10b981'
        : status === 'Partial'
        ? '#f59e0b'
        : '#fbbf24';

    const maxCount = Math.min(count, 5);
    const svgW = dw + depth + 6;
    const svgH = dh + depth + 6 + (maxCount - 1) * 8;

    const dx = depth, dy = -depth;

    return (
        <svg
            width={svgW} height={svgH}
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="overflow-visible drop-shadow-lg"
            style={{ filter: `drop-shadow(0 0 6px ${accentColor}33)` }}
        >
            {Array.from({ length: maxCount }).map((_, i) => {
                // Stack downwards to simulate empty crates stacked on each other
                const stackYSpacing = 8;
                const offsetY = i * stackYSpacing;
                const x0 = 3, y0 = depth + 3 + offsetY;
                const x1 = x0 + dw, y1 = y0;
                const x2 = x1, y2 = y0 + dh;
                const x3 = x0, y3 = y0 + dh;

                return (
                    <g key={i}>
                        {/* Back dashed edges */}
                        <line x1={x0 + dx} y1={y0 + dy} x2={x0 + dx} y2={y3 + dy} stroke={accentColor} strokeWidth="0.7" strokeDasharray="2.5,2.5" opacity="0.35" />
                        <line x1={x0 + dx} y1={y0 + dy} x2={x1 + dx} y2={y1 + dy} stroke={accentColor} strokeWidth="0.7" strokeDasharray="2.5,2.5" opacity="0.35" />
                        <line x1={x0 + dx} y1={y3 + dy} x2={x1 + dx} y2={y2 + dy} stroke={accentColor} strokeWidth="0.7" strokeDasharray="2.5,2.5" opacity="0.35" />

                        {/* Top face */}
                        <polygon
                            points={`${x0},${y0} ${x0+dx},${y0+dy} ${x1+dx},${y1+dy} ${x1},${y1}`}
                            fill={`${accentColor}12`}
                            stroke={accentColor} strokeWidth="1"
                        />
                        {/* Right face */}
                        <polygon
                            points={`${x1},${y1} ${x1+dx},${y1+dy} ${x1+dx},${y2+dy} ${x1},${y2}`}
                            fill={`${accentColor}08`}
                            stroke={accentColor} strokeWidth="1"
                        />
                        {/* Front face */}
                        <rect x={x0} y={y0} width={dw} height={dh}
                            fill={`${accentColor}0e`}
                            stroke={accentColor} strokeWidth="1.2"
                            rx={isBox ? 1 : 0}
                        />
                        
                        {/* Fill Visualization (Front face overlay) */}
                        {fillPct > 0 && (
                            <rect 
                                x={x0 + 1.5} 
                                y={y0 + dh - (dh * (fillPct / 100)) + 1.5} 
                                width={dw - 3} 
                                height={Math.max(0, (dh * (fillPct / 100)) - 3)}
                                fill={accentColor}
                                fillOpacity="0.28"
                                rx="1"
                            />
                        )}

                        {/* Freight Pallet Structure: Runners and Fork entry slots */}
                        {isPallet && (
                            <>
                                <line x1={x0} y1={y0 + dh * 0.42} x2={x1} y2={y0 + dh * 0.42} stroke={accentColor} strokeWidth="0.8" opacity="0.6" />
                                <rect x={x0 + dw * 0.12} y={y0 + dh * 0.42} width={dw * 0.3} height={dh * 0.55} fill={`${accentColor}15`} stroke={accentColor} strokeWidth="0.7" opacity="0.8" rx="0.5" />
                                <rect x={x0 + dw * 0.58} y={y0 + dh * 0.42} width={dw * 0.3} height={dh * 0.55} fill={`${accentColor}15`} stroke={accentColor} strokeWidth="0.7" opacity="0.8" rx="0.5" />
                            </>
                        )}

                        {/* Finger-Joint CNC Box Structure: Notched joints */}
                        {isBox && (
                            <>
                                <line x1={x0} y1={y0} x2={x1} y2={y0} stroke={accentColor} strokeWidth="1.2" strokeDasharray="3,3" />
                                <line x1={x0} y1={y0 + dh} x2={x1} y2={y0 + dh} stroke={accentColor} strokeWidth="1.2" strokeDasharray="3,3" />
                                <line x1={x0} y1={y0} x2={x0} y2={y0 + dh} stroke={accentColor} strokeWidth="1.2" strokeDasharray="3,3" />
                                <line x1={x1} y1={y0} x2={x1} y2={y0 + dh} stroke={accentColor} strokeWidth="1.2" strokeDasharray="3,3" />
                            </>
                        )}

                        {/* Wooden Crate Cross braces */}
                        {!isPallet && !isBox && (
                            <>
                                <line x1={x0} y1={y0} x2={x1} y2={y2} stroke={accentColor} strokeWidth="0.6" opacity="0.35" />
                                <line x1={x1} y1={y0} x2={x0} y2={y2} stroke={accentColor} strokeWidth="0.6" opacity="0.35" />
                            </>
                        )}
                        
                        {/* Fill % Text overlay */}
                        {fillPct > 0 && (
                            <text 
                                x={x0 + dw/2} 
                                y={y0 + dh/2 + 2} 
                                textAnchor="middle" 
                                fill="var(--ui-ink, #ffffff)"
                                className="font-black pointer-events-none"
                                style={{
                                    fontSize: '7.5px',
                                    paintOrder: 'stroke',
                                    stroke: 'var(--ui-well, #0b0e12)',
                                    strokeWidth: '2.5px',
                                    strokeLinejoin: 'round'
                                }}
                            >
                                {Math.round(fillPct)}%
                            </text>
                        )}
                    </g>
                );
            }).reverse() /* Draw bottom-up for correct z-indexing perspective */}
        </svg>
    );
};

// --- Local Crate Type ---
type LogisticsRow = Database['public']['Tables']['logistics']['Row'];

/**
 * A crate as the app handles it: the logistics row, plus fields that live only
 * in RxDB or in this editor's form state and are stripped before any Supabase
 * write (see the destructure in handleSaveCrate).
 *
 * Derived from the generated row rather than restated, so a column rename in
 * Postgres surfaces here instead of silently reading undefined.
 */
export interface CrateRecord extends Partial<Omit<LogisticsRow, 'id' | 'status'>> {
    id: string;
    status: CrateStatus;
    /** Local only -- not a Supabase column. */
    brute_weight_kg?: number;
    /** Local only -- grouping is computed in the view, not stored. */
    groupedCount?: number;
    groupedIds?: string[];
    /** Form-state only -- no logistics column backs these. */
    sent_date?: string;
    truck_plates?: string;
    senders?: string;
}

// --- Extract item number from workbook barcode ---
// Barcode format: VendorCode + ('826'|'326') + ItemCount + LdCode  (e.g. EM82612HMF)
// Strip vendor prefix, then strip book version, then grab leading digits.
function extractItemNumFromBarcode(barcode: string, vendorPrefix: string): number {
    if (!barcode) return 0;
    let s = barcode.startsWith(vendorPrefix) ? barcode.slice(vendorPrefix.length) : barcode;
    if (s.startsWith('826') || s.startsWith('326')) s = s.slice(3);  // strip book version
    const m = s.match(/^(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
}

// --- Status Badge ---
export const StatusBadge = ({ status, itemCount = 0 }: { status: CrateRecord['status']; itemCount?: number }) => {
    if (status === 'Empty') {
        return (
            <span className="wh-badge wh-badge--muted">
                <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" />
                <span>{tr("Empty")}</span>
            </span>
        );
    }
    if (status === 'Partial') {
        return (
            <span className="wh-badge wh-badge--warn">
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                <span>{tr("Partial")}{itemCount > 0 ? ` · ${itemCount}` : ''}</span>
            </span>
        );
    }
    if (status === 'In Transit' || status === 'Deployed') {
        return (
            <span className="wh-badge wh-badge--info">
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                <span>{tr("In Transit")}</span>
            </span>
        );
    }
    // Packed
    return (
        <span className="wh-badge wh-badge--ok">
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            <span>{tr("Packed")}{itemCount > 0 ? ` · ${itemCount} ${tr("units")}` : ''}</span>
        </span>
    );
};

// --- Container Type Badge ---
export const ContainerTypeBadge = ({ crate }: { crate: CrateRecord }) => {
    const kind = getCrateKind(crate);
    if (kind === 'pallet') {
        return (
            <span className="wh-badge wh-badge--info">
                <Layers size={10} />
                <span>{tr("Freight Pallet")}</span>
            </span>
        );
    }
    if (kind === 'box') {
        return (
            <span className="wh-badge wh-badge--cyan">
                <Scissors size={10} />
                <span>{tr("Box / Laser")}</span>
            </span>
        );
    }
    return (
        <span className="wh-badge wh-badge--warn">
            <Box size={10} />
            <span>{tr("Wooden Crate")}</span>
        </span>
    );
};

// --- Crate Card ---
const CrateCard = ({ crate, allCrates, allInventory, onPack, onDelete, onNest, onEdit, onRefresh, isDeployedView = false, isPackedView = false, selectionMode = false, isSelected = false, onSelect }: { 
    crate: CrateRecord; 
    allCrates: CrateRecord[]; 
    allInventory: any[]; 
    onPack: (c: CrateRecord) => void; 
    onDelete: (c: CrateRecord) => void; 
    onNest: (c: CrateRecord) => void;
    onEdit: (c: CrateRecord) => void;
    onRefresh?: () => void;
    isDeployedView?: boolean; 
    isPackedView?: boolean;
    selectionMode?: boolean;
    isSelected?: boolean;
    onSelect?: () => void;
}) => {
    const financeDocs = useAtomValue(financeDataAtom);
    const [isExpanded, setIsExpanded] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [showExportMenu, setShowExportMenu] = useState(false);
    const [exportMethod, setExportMethod] = useState<'images' | 'no-images'>('images');
    const [exportNotes, setExportNotes] = useState('');
    const [exportBruteWeight, setExportBruteWeight] = useState('');
    const [exportProgress, setExportProgress] = useState(0);
    const [exportStatus, setExportStatus] = useState('');
    const [isExportProgressOpen, setIsExportProgressOpen] = useState(false);
    const [exportPdfUrl, setExportPdfUrl] = useState<string | null>(null);
    const [isCatalogModalOpen, setIsCatalogModalOpen] = useState(false);
    const [isEditingIndex, setIsEditingIndex] = useState(false);
    const [indexDraft, setIndexDraft] = useState('');
    useEffect(() => {
        return () => {
            if (exportPdfUrl) URL.revokeObjectURL(exportPdfUrl);
        };
    }, [exportPdfUrl]);
    // The book rate (17 unless changed), the one the stored codes use; not the live market rate.
    const exRate = useAtomValue(exchangeRateAtom) || DEFAULT_EXCHANGE_RATE;
    const setIsPackingManagerOpen = useSetAtom(isCratePackingManagerOpenAtom);
    const setTargetCrateId = useSetAtom(packingManagerTargetCrateIdAtom);

    const idParts = useMemo(() => getDynamicCrateIdComponents(crate, allCrates, allInventory), [crate, allCrates, allInventory]);
    const dynamicId = idParts.formatted;
    const summaryMeta = useMemo(
        () => parseCrateSummaryMeta(crate.contents_summary, crate.brute_weight_kg),
        [crate.contents_summary, crate.brute_weight_kg]
    );
    const [bruteInput, setBruteInput] = useState(() =>
        summaryMeta.bruteWeight !== undefined ? String(summaryMeta.bruteWeight) : ''
    );
    const [notesInput, setNotesInput] = useState(() => crate.description || '');
    useEffect(() => {
        setBruteInput(summaryMeta.bruteWeight !== undefined ? String(summaryMeta.bruteWeight) : '');
    }, [crate.id, summaryMeta.bruteWeight]);
    useEffect(() => {
        setNotesInput(crate.description || '');
    }, [crate.id, crate.description]);
    const kind = useMemo(() => getCrateKind(crate), [crate.type, crate.width_cm, crate.length_cm, crate.height_cm]);
    const packedDateLabel = useMemo(() => {
        const raw = crate.updated_at || crate.date;
        if (!raw) return '';
        const d = new Date(raw);
        if (isNaN(d.getTime())) return '';
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }, [crate.updated_at, crate.date]);
    
    const payStatus = useMemo(() => {
        const v = (crate.vendors || '').toUpperCase();
        const related = financeDocs.filter(d => {
            const relIds = Array.isArray(d.related_ids) ? d.related_ids : (typeof d.related_inventory_ids === 'string' ? d.related_inventory_ids.split(',') : []);
            const isRel = relIds.some((id: any) => String(id) === crate.id);
            if (isRel) return true;
            
            // Fallback to vendor check if no specific IDs linked
            const dVendor = (d.vendor_id || '').toUpperCase();
            const cVendor = (crate.vendors || '').toUpperCase();
            const isPackingMatch = ['JUAN', 'SIMONA', 'PACK', 'CRATES'].includes(cVendor) && ['PACK', 'CRATES', 'JUAN', 'SIMONA'].includes(dVendor);
            return (dVendor === cVendor || isPackingMatch) && d.description?.includes(crate.id.slice(0, 8));
        });
        if (related.some(d => d.status === 'Paid' || d.status === 'Dispersed' || d.status === 'Sent')) return 'Paid';
        if (related.some(d => d.status === 'Requested')) return 'Requested';
        const normV = (crate.vendors || '').toLowerCase();
        if ((normV.includes('juan') || normV.includes('simona')) && (crate.cost_mxn || 0) > 0) return 'Pending';
        return null;
    }, [crate, financeDocs]);

    const nestedCount = useMemo(() => allCrates.filter(nu => nu.parent_id === crate.id).length, [allCrates, crate.id]);
    const itemCount = crate.inventory_ids ? crate.inventory_ids.split(',').filter(Boolean).length : 0;
    const vol = ((crate.width_cm ?? 0) * (crate.length_cm ?? 0) * (crate.height_cm ?? 0) / 1_000_000).toFixed(3);

    const { getItemsRecursive, getUsedVolRecursive, getNetWeightRecursive } = useMemo(() => {
        const getItems = (c: any, parentLabel?: string, visited = new Set<string>()): any[] => {
            if (!c || visited.has(c.id)) return [];
            visited.add(c.id);
            
            let res: any[] = [];
            if (c.inventory_ids) {
                c.inventory_ids.split(',').filter(Boolean).forEach((entry: string) => {
                    const [id, qtyStr] = entry.split(':');
                    const qty = parseInt(qtyStr || '1', 10) || 1;
                    const inv = findInventoryByRow(allInventory, id);
                    if (inv) {
                        const norm = normalizeInventoryData(inv.data);
                        const urls = norm.mediaUrls ? String(norm.mediaUrls).split(',').map(u => u.trim()).filter(Boolean) : [];
                        const itemWb = String(norm.workbook || (isCrate826(c) ? '826' : '326')).replace(/^v/i, '');
                        const barcode = calculateCodesAndPrices(norm, exRate, itemWb).bookBarcode || norm.book_barcode || norm.itemId || 'UNK';
                        const weight = (parseFloat(norm.weightKg || norm.weight_kg) || 0);
                        res.push({
                            id, qty, norm, raw: inv.data, workbook: itemWb, packetIn: parentLabel,
                            mainImage: getCleanImageUrl(norm.generatedPngUrl || (urls.length > 0 ? urls[0] : null)),
                            barcode,
                            weight,
                            source: inv.source || inv.data.source || 'inventory'
                        });
                    }
                });
            }
            const nested = allCrates.filter(nu => nu.parent_id === c.id);
            nested.forEach(n => {
                const { label } = getCrateDisplayName(n, allCrates, allInventory);
                res = [...res, ...getItems(n, label, visited)];
            });
            return res;
        };

        const getVol = (c: any, visited = new Set<string>()): number => {
            if (!c || visited.has(c.id)) return 0;
            visited.add(c.id);

            let v = 0;
            if (c.inventory_ids) {
                c.inventory_ids.split(',').filter(Boolean).forEach((entry: string) => {
                    const [id, qtyStr] = entry.split(':');
                    const qty = parseInt(qtyStr || '1', 10) || 1;
                    const inv = findInventoryByRow(allInventory, id);
                    if (inv) v += getItemPaddedVolume(inv.data, qty);
                });
            }
            const nested = allCrates.filter(nu => nu.parent_id === c.id);
            nested.forEach(n => {
                v += (n.width_cm || 0) * (n.length_cm || 0) * (n.height_cm || 0);
                v += getVol(n, visited); // Also count items inside nested units? 
                // Actually, getItemPaddedVolume for the unit itself handles the unit's space.
                // If we nest BOX B in CRATE A, the volume taken in A is B's external dims.
            });
            return v;
        };

        const getWeight = (c: any, visited = new Set<string>()): number => {
            if (!c || visited.has(c.id)) return 0;
            visited.add(c.id);

            let w = 0;
            if (c.inventory_ids) {
                c.inventory_ids.split(',').filter(Boolean).forEach((entry: string) => {
                    const [id, qtyStr] = entry.split(':');
                    const qty = parseInt(qtyStr || '1', 10) || 1;
                    const inv = findInventoryByRow(allInventory, id);
                    if (inv) {
                        const norm = normalizeInventoryData(inv.data);
                        w += (parseFloat(norm.weightKg || norm.weight_kg) || 0) * qty;
                    }
                });
            }
            const nested = allCrates.filter(nu => nu.parent_id === c.id);
            nested.forEach(n => {
                w += getWeight(n, visited);
            });
            return w;
        };

        return { getItemsRecursive: getItems, getUsedVolRecursive: getVol, getNetWeightRecursive: getWeight };
    }, [allCrates, allInventory, exRate]);

    const netWeight = useMemo(() => getNetWeightRecursive(crate), [crate, getNetWeightRecursive]);

    const fillPct = useMemo(() => {
        const internalVol = (crate.width_cm || 1) * (crate.length_cm || 1) * (crate.height_cm || 1);
        if (internalVol <= 0) return 0;
        return Math.min(100, (getUsedVolRecursive(crate) / internalVol) * 100);
    }, [crate, getUsedVolRecursive]);

    const packedItems = useMemo(() => getItemsRecursive(crate), [crate, getItemsRecursive]);

    const packedSpecs: PackedItemSpec[] = useMemo(() => {
        return packedItems.map((pi, idx) => {
            const w = Number(pi.norm?.widthCm || 15);
            const l = Number(pi.norm?.lengthCm || 15);
            const h = Number(pi.norm?.heightCm || 15);
            return {
                id: pi.id || String(idx),
                name: pi.norm?.shape || `Item ${idx + 1}`,
                xCm: 0,
                yCm: 0,
                zCm: 0,
                widthCm: w,
                lengthCm: l,
                heightCm: h
            };
        });
    }, [packedItems]);

    const telemetry = useMemo(() => {
        const w = crate.width_cm || 60;
        const l = crate.length_cm || 60;
        const h = crate.height_cm || 60;
        return computeCutTelemetry(
            { widthCm: w, lengthCm: l, heightCm: h, thicknessMm: 6, burnMm: 0.1 },
            packedSpecs
        );
    }, [crate.width_cm, crate.length_cm, crate.height_cm, packedSpecs]);

    const handleStartExport = async (cfg: any) => {
        if (packedItems.length === 0) return toast.error(tr("Crate is empty"));
        const tid = toast.loading(cfg.method === 'crateCatalog' ? tr("Generating Crate Catalog PDF...") : tr("Generating Manifesto PDF..."));
        setIsExporting(true);
        let openedViewer = false;
        try {
            // Save edited brute weight & notes without mutating crate date/era
            const rawBw = cfg.bruteWeight !== undefined ? String(cfg.bruteWeight).trim() : undefined;
            const parsedBw = rawBw === undefined ? undefined : (rawBw === '' ? null : parseFloat(rawBw));
            const validBw = parsedBw === undefined || parsedBw === null || (Number.isFinite(parsedBw) && parsedBw >= 0) ? parsedBw : undefined;
            const nextNotes = cfg.notes !== undefined ? String(cfg.notes).trim() : undefined;
            const bwChanged = validBw !== undefined && validBw !== (summaryMeta.bruteWeight ?? null);
            const notesChanged = nextNotes !== undefined && nextNotes !== (crate.description || '').trim();
            if (bwChanged || notesChanged) {
                const db = (window as any).onyxDb;
                await persistCrateMetadata({
                    crate,
                    bruteWeight: bwChanged ? validBw : undefined,
                    description: notesChanged ? nextNotes : undefined,
                    db,
                    supabase
                }).catch(() => {});
                onRefresh?.();
            }

            if (cfg.method === 'crateCatalog') {
                const result = await exportCrateCatalogPdf([crate], allCrates, allInventory, {
                    title: cfg.title,
                    shipmentNotes: nextNotes,
                    branding: cfg.branding,
                    includeAxoSummary: cfg.includeSummary !== false,
                    includeManifest: true,
                    mode: 'blob',
                    overrides: {
                        [crate.id]: {
                            bruteWeight: validBw !== undefined ? validBw : summaryMeta.bruteWeight,
                            notes: nextNotes ?? crate.description ?? ''
                        }
                    },
                    onProgress: (pct, msg) => {
                        setExportProgress(pct);
                        setExportStatus(msg || `Assembling Crate Catalog: ${pct}%`);
                    }
                });
                setExportPdfUrl(prev => {
                    if (prev) URL.revokeObjectURL(prev);
                    return result.blobUrl;
                });
                openedViewer = true;
                toast.success(tr("Crate Catalog ready"), { id: tid });
                return;
            }

            const manifestoItems: ManifestoItem[] = packedItems.map((item, idx) => {
                const d = normalizeInventoryData(item.norm);
                const c = calculateCodesAndPrices(d, exRate, item.workbook || (idParts.is826 ? '826' : '326'));
                const vendorPrefix = String(d.vendor_id || d.itemId || '').split('-')[0] || 'UNK';
                const rawUrls = d.mediaUrls ? String(d.mediaUrls).split(',').map((u: string) => u.trim()).filter(Boolean) : [d.generatedPngUrl];
                const imageUrls = rawUrls.map(u => getCleanImageUrl(u));
                
                return {
                    index: idx + 1,
                    vendorPrefix,
                    qty: item.qty,
                    itemId: c.bookBarcode || d.itemId || 'N/A',
                    rowId: item.id,
                    name: `${d.shape || ''} ${d.shortDescription || d.description || ''}`.trim() || 'ONYX PIECE',
                    material: d.material || 'ONYX',
                    color: d.color || '',
                    dims: `${d.widthCm || 0}×${d.heightCm || 0}×${d.lengthCm || 0} cm`,
                    weightKg: Number(d.weightKg || 0),
                    costMxn: Number(d.price || 0),
                    costUsd: Number(c.bookAcquisition || 0),
                    imageUrls,
                    tagColor: (vendors as any)[vendorPrefix]?.color || '#555',
                    dbItemCount: Number(d.quantity || 0),
                    packetIn: item.packetIn
                };
            });

            await exportCrateManifesto(manifestoItems, {
                dynamicId,
                crateId: crate.id,
                crateDims: `${crate.width_cm}×${crate.length_cm}×${crate.height_cm} cm`,
                crateType: (crate.type === 'cardboard' || (crate.width_cm == 38 && crate.length_cm == 41 && crate.height_cm == 38)) ? 'box' : crate.type,
                fillPct,
                exportedAt: new Date().toLocaleDateString('es-MX', { year: 'numeric', month: 'short', day: '2-digit' }),
                exportNotes: cfg.notes?.trim() || '',
                exportBruteWeight: cfg.bruteWeight?.trim() || undefined,
                branding: cfg.branding,
                excludeImages: !cfg.includeImages,
                crateColor: (vendors as any)[idParts.vendors[0] || dynamicId.split('-')[0]]?.color,
                customTitle: cfg.title
            }, (pct) => {
                setExportProgress(pct);
                setExportStatus(`Assembling page vectors: ${pct}%`);
            });
            
            toast.success(tr("Manifesto PDF Downloaded"), { id: tid });
        } catch (e: any) {
            console.error('Manifesto Export Error:', e);
            toast.error(e?.message || tr("Failed to generate PDF"), { id: tid });
        } finally {
            setIsExporting(false);
            if (!openedViewer) {
                setIsExportProgressOpen(false);
                setExportProgress(0);
            }
        }
    };

    const commitCrateIndex = async (rawValue: string) => {
        setIsEditingIndex(false);
        const trimmed = rawValue.trim();
        const parsed = trimmed === '' ? null : parseInt(trimmed, 10);
        if (parsed !== null && (!Number.isInteger(parsed) || parsed < 1 || parsed > 999)) {
            toast.error(tr("Crate index must be a positive number"));
            return;
        }
        const currentExplicit = parseCrateIndex(crate) ?? null;
        if (parsed === null && currentExplicit === null) return;
        if (parsed !== null && parsed === idParts.seqNumber && currentExplicit === parsed) return;

        const tid = toast.loading(tr("Updating crate index..."));
        try {
            const db = (window as any).onyxDb;
            await persistCrateMetadata({
                crate,
                crateIndex: parsed,
                allCrates,
                allInventory,
                db,
                supabase
            });
            onRefresh?.();
            toast.success(parsed === null ? tr("Crate index reset to auto") : tr("Crate index updated"), { id: tid });
        } catch (err) {
            toast.error(tr("Failed to update crate index"), { id: tid });
        }
    };

    return (
        <div
            data-kind={kind}
            data-era={idParts.is826 ? '826' : 'legacy'}
            onClick={() => {
                if (selectionMode && onSelect) {
                    onSelect();
                }
            }}
            className={`wh-crate-card ui-root group w-full flex flex-col p-4 sm:p-5 mb-3 ${selectionMode ? 'cursor-pointer' : ''} ${isSelected ? 'is-selected z-10' : ''}`}
        >
            {/* Selection Checkbox Overlay */}
            {selectionMode && (
                <div
                    className="absolute top-3 right-3 z-20 w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all"
                    style={{
                        background: isSelected ? 'var(--wh-ok-fg)' : 'var(--ui-well)',
                        borderColor: isSelected ? 'var(--wh-ok-fg)' : 'var(--ui-edge-hi)',
                        color: isSelected ? '#0b0908' : 'transparent'
                    }}
                >
                    {isSelected && <Check size={15} strokeWidth={3.5} />}
                </div>
            )}

            {/* Main Row */}
            <div className="flex flex-col xl:flex-row items-stretch xl:items-center gap-4 xl:gap-5 relative">
                {/* Left: Wireframe preview well */}
                <div
                    className="wh-wire-well relative w-full xl:w-44 h-36 xl:h-32 shrink-0 flex items-center justify-center overflow-hidden cursor-pointer select-none"
                    onClick={(e) => { e.stopPropagation(); setIsExpanded(!isExpanded); }}
                    title={crate.status !== 'Empty' ? tr("Click to toggle packed contents") : undefined}
                >
                    <div className="scale-105">
                        <WireframeCrate
                            w={crate.width_cm}
                            l={crate.length_cm}
                            h={crate.height_cm}
                            status={crate.status}
                            type={crate.type}
                            count={crate.groupedCount || 1}
                            fillPct={fillPct}
                        />
                    </div>
                    <div className="absolute top-2 left-2 flex flex-col gap-1 items-start">
                        <StatusBadge status={crate.status} itemCount={itemCount} />
                        <ContainerTypeBadge crate={crate} />
                        {payStatus && (
                            <span
                                className={`wh-badge ${
                                    payStatus === 'Paid' ? 'wh-badge--ok' :
                                    payStatus === 'Requested' ? 'wh-badge--warn' :
                                    'wh-badge--bad'
                                }`}
                            >
                                {tr("Pay:")} {payStatus}
                            </span>
                        )}
                    </div>
                    {crate.status !== 'Empty' && packedItems.length > 0 && (
                        <div
                            className="absolute bottom-1.5 right-2 flex items-center gap-1 text-[10px] font-semibold"
                            style={{ color: 'var(--ui-dim)' }}
                        >
                            <span>{isExpanded ? tr("Hide") : `${packedItems.length} ${tr("SKUs")}`}</span>
                            {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </div>
                    )}
                </div>

                {/* Center: Identity, Dimensions, Notes & Telemetry */}
                <div className="flex-1 min-w-0 flex flex-col gap-3">
                    {/* Top identity & dimensions row */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                            {crate.status !== 'Empty' ? (
                                <div className="wh-id-strip shrink-0">
                                    {idParts.date && (
                                        <span className="wh-id-date">{idParts.date}</span>
                                    )}
                                    {idParts.vendors.map((v) => {
                                        const bg = vendors[v as keyof typeof vendors]?.color || '#555555';
                                        return (
                                            <span
                                                key={v}
                                                className="wh-id-vendor"
                                                style={{ backgroundColor: bg, color: contrastInk(bg) }}
                                            >
                                                {v}
                                            </span>
                                        );
                                    })}
                                    {idParts.seqNumber > 0 && (
                                        isEditingIndex ? (
                                            <input
                                                type="number"
                                                min={1}
                                                max={999}
                                                autoFocus
                                                value={indexDraft}
                                                onClick={(e) => e.stopPropagation()}
                                                onChange={(e) => setIndexDraft(e.target.value)}
                                                onFocus={(e) => e.target.select()}
                                                onBlur={() => commitCrateIndex(indexDraft)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        e.currentTarget.blur();
                                                    } else if (e.key === 'Escape') {
                                                        e.preventDefault();
                                                        setIsEditingIndex(false);
                                                    }
                                                }}
                                                className="wh-id-seq-input"
                                                aria-label={tr("Crate Index")}
                                            />
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setIndexDraft(String(idParts.seqNumber));
                                                    setIsEditingIndex(true);
                                                }}
                                                className={`wh-id-seq-btn ${idParts.isCustomIndex ? 'is-custom' : ''}`}
                                                title={idParts.isCustomIndex
                                                    ? tr("Custom index active — click to edit or clear for auto")
                                                    : tr("Click to reassign crate index")}
                                            >
                                                <span>{idParts.seqNumber}</span>
                                                <Pencil size={10} className="opacity-50" />
                                            </button>
                                        )
                                    )}
                                    {idParts.is826 ? (
                                        <span className="wh-id-era--826">-826</span>
                                    ) : (
                                        <span className="wh-id-era--legacy">Pre-826</span>
                                    )}
                                </div>
                            ) : (
                                <span
                                    className="px-2.5 py-1 rounded-lg text-[12px] font-bold uppercase tracking-wider"
                                    style={{
                                        fontFamily: 'var(--ui-font-mono)',
                                        background: 'var(--ui-well)',
                                        border: '1px solid var(--ui-edge)',
                                        color: 'var(--ui-dim)'
                                    }}
                                >
                                    {crate.id?.slice(0, 8).toUpperCase()}
                                </span>
                            )}

                            <h3
                                className="text-[18px] font-extrabold tracking-tight leading-none tabular-nums"
                                style={{ color: 'var(--ui-ink)' }}
                            >
                                {crate.width_cm}<span className="mx-0.5" style={{ color: 'var(--ui-faint)' }}>×</span>{crate.length_cm}<span className="mx-0.5" style={{ color: 'var(--ui-faint)' }}>×</span>{crate.height_cm}
                                <span className="text-[11px] font-semibold ml-1" style={{ color: 'var(--ui-dim)' }}>cm</span>
                            </h3>

                            {packedDateLabel && (
                                <span className="text-[11px] font-medium" style={{ color: 'var(--ui-dim)' }}>
                                    · {packedDateLabel}
                                </span>
                            )}

                            {crate.groupedCount && crate.groupedCount > 1 && (
                                <span className="wh-badge wh-badge--info">
                                    {crate.groupedCount} {tr("units available")}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            {crate.parent_id && (
                                <span className="wh-badge wh-badge--info">
                                    <Package size={11} />
                                    <span>
                                        {tr("Inside:")} {(() => {
                                            const p = allCrates.find(pc => pc.id === crate.parent_id);
                                            if (!p) return tr("Parent");
                                            return generateDynamicCrateId(p, allCrates, allInventory);
                                        })()}
                                    </span>
                                </span>
                            )}

                            <button
                                type="button"
                                onClick={async (e) => {
                                    e.stopPropagation();
                                    if (isPackedView) {
                                        const tid = toast.loading(tr("Marking as Partial..."));
                                        try {
                                            const db = (window as any).onyxDb;
                                            if (db) {
                                                const lDoc = await db.logistics.findOne({ selector: { id: crate.id } }).exec();
                                                if (lDoc) await lDoc.patch({ status: 'Partial', updated_at: new Date().toISOString() });
                                            }
                                            await supabase.from('logistics').update({ status: 'Partial', updated_at: new Date().toISOString() }).eq('id', crate.id);
                                            toast.success(tr("Marked as Partial"), { id: tid });
                                        } catch (err) {
                                            toast.error(tr("Failed to update status"), { id: tid });
                                        }
                                    } else {
                                        onPack(crate);
                                    }
                                }}
                                className="wh-icon-key"
                                title={isDeployedView ? tr('Return to Packing') : isPackedView ? tr('Mark as Partial') : tr('Pack Items')}
                                aria-label={isDeployedView ? tr('Return to Packing') : isPackedView ? tr('Mark as Partial') : tr('Pack Items')}
                            >
                                {isDeployedView || isPackedView ? (
                                    <RotateCcw size={15} />
                                ) : (
                                    <ArrowRight size={15} />
                                )}
                            </button>
                        </div>
                    </div>

                    {/* Telemetry Tiles + CNC Strip */}
                    <div className="wh-metrics-strip">
                        <div className="wh-metric-tile">
                            <span className="wh-metric-label">{tr("Volume")}</span>
                            <span className="wh-metric-value">
                                {vol}<span className="wh-metric-unit">m³</span>
                            </span>
                        </div>
                        <div className="wh-metric-tile">
                            <span className="wh-metric-label">{tr("Net Weight")}</span>
                            <span className="wh-metric-value" style={{ color: netWeight > 0 ? 'var(--ui-accent-text)' : 'var(--ui-ink)' }}>
                                {netWeight > 0 ? netWeight.toFixed(1) : '—'}<span className="wh-metric-unit">kg</span>
                            </span>
                        </div>
                        <div className="wh-metric-tile">
                            <span className="wh-metric-label">{tr("Utilization")}</span>
                            <span
                                className="wh-metric-value"
                                style={{ color: fillPct > 90 ? 'var(--wh-bad-fg)' : fillPct > 70 ? 'var(--wh-warn-fg)' : 'var(--wh-ok-fg)' }}
                            >
                                {fillPct.toFixed(1)}<span className="wh-metric-unit">%</span>
                            </span>
                            <div className="wh-util-track">
                                <div
                                    className="h-full"
                                    style={{
                                        width: `${Math.min(100, Math.round(fillPct))}%`,
                                        background: fillPct > 90 ? 'var(--wh-bad-fg)' : fillPct > 70 ? 'var(--wh-warn-fg)' : 'var(--wh-ok-fg)'
                                    }}
                                />
                            </div>
                        </div>
                        <div className="wh-metric-tile">
                            <span className="wh-metric-label">{nestedCount > 0 ? tr("Inventory / Nested") : tr("Inventory")}</span>
                            <span className="wh-metric-value">
                                {itemCount}<span className="wh-metric-unit">{tr("items")}</span>
                                {nestedCount > 0 && (
                                    <span className="wh-metric-unit">· {nestedCount} {tr("boxes")}</span>
                                )}
                            </span>
                        </div>
                    </div>

                    {/* Inline Brute Weight + Notes + Laser Telemetry */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                            <label className="flex items-center gap-1.5 text-[11px] font-semibold shrink-0" style={{ color: 'var(--ui-dim)' }} onClick={(e) => e.stopPropagation()}>
                                <span>{tr("Brute kg")}</span>
                                <input
                                    type="number"
                                    step="0.1"
                                    placeholder="—"
                                    value={bruteInput}
                                    onChange={(e) => setBruteInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            e.currentTarget.blur();
                                        }
                                    }}
                                    onBlur={async () => {
                                        const raw = bruteInput.trim();
                                        const val = raw === '' ? null : parseFloat(raw);
                                        if (val !== null && (isNaN(val) || val < 0)) {
                                            setBruteInput(summaryMeta.bruteWeight !== undefined ? String(summaryMeta.bruteWeight) : '');
                                            return;
                                        }
                                        const prev = summaryMeta.bruteWeight ?? null;
                                        if (val === prev) return;
                                        const tid = toast.loading(tr("Saving weight..."));
                                        try {
                                            const db = (window as any).onyxDb;
                                            await persistCrateMetadata({
                                                crate,
                                                bruteWeight: val,
                                                db,
                                                supabase
                                            });
                                            onRefresh?.();
                                            toast.success(tr("Weight recorded"), { id: tid });
                                        } catch (err) {
                                            toast.error(tr("Failed to save"), { id: tid });
                                        }
                                    }}
                                    className="wh-brute-input"
                                />
                            </label>
                            <input
                                type="text"
                                placeholder={tr("Add crate notes...")}
                                value={notesInput}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setNotesInput(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        e.currentTarget.blur();
                                    }
                                }}
                                onBlur={async () => {
                                    const nextDesc = notesInput.trim();
                                    const prevDesc = (crate.description || '').trim();
                                    if (nextDesc === prevDesc) return;
                                    const tid = toast.loading(tr("Saving notes..."));
                                    try {
                                        const db = (window as any).onyxDb;
                                        await persistCrateMetadata({
                                            crate,
                                            description: nextDesc,
                                            db,
                                            supabase
                                        });
                                        onRefresh?.();
                                        toast.success(tr("Notes saved"), { id: tid });
                                    } catch (err) {
                                        toast.error(tr("Failed to save notes"), { id: tid });
                                    }
                                }}
                                className="wh-notes-input"
                                aria-label={tr("Crate notes")}
                            />
                            {summaryMeta.cleanSummary && (
                                <span className="text-[11px] truncate max-w-[240px]" style={{ color: 'var(--ui-dim)' }} title={summaryMeta.cleanSummary}>
                                    {summaryMeta.cleanSummary}
                                </span>
                            )}
                        </div>

                        <div className="wh-cnc-strip">
                            <span className="font-semibold" style={{ color: 'var(--ui-ink)' }}>Baltic Birch 6mm</span>
                            <span aria-hidden="true">·</span>
                            <span>{Math.round(telemetry.nestingEfficiencyPct)}% {tr("Nesting")}</span>
                            <span aria-hidden="true">·</span>
                            <span>0.10mm {tr("Kerf")}</span>
                            <span aria-hidden="true">·</span>
                            <span>{(telemetry.totalPerimeterMm / 1000).toFixed(1)}m {tr("Cut")}</span>
                            <span aria-hidden="true">·</span>
                            <span>{Math.floor(telemetry.estCutTimeSec / 60)}m {telemetry.estCutTimeSec % 60}s</span>
                        </div>
                    </div>
                </div>

                {/* Right: Utility Icon Keys */}
                <div className="flex flex-row xl:flex-col gap-1.5 shrink-0 items-center justify-end xl:justify-center">
                    {crate.status !== 'Empty' && (
                        <>
                            <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); setIsExportProgressOpen(true); }}
                                className={`wh-icon-key ${isExporting ? 'opacity-50 pointer-events-none' : ''}`}
                                title={tr("Export Manifesto")}
                                aria-label={tr("Export Manifesto")}
                            >
                                <Download size={15} />
                            </button>

                            <ExportWizard
                                isOpen={isExportProgressOpen}
                                onClose={() => {
                                    setExportPdfUrl(prev => {
                                        if (prev) URL.revokeObjectURL(prev);
                                        return null;
                                    });
                                    setIsExportProgressOpen(false);
                                    setExportProgress(0);
                                }}
                                onStart={handleStartExport}
                                progress={exportProgress}
                                status={exportStatus}
                                moduleName={crate.type === 'pallet' ? 'Pallet' : (crate.type === 'cardboard' || (crate.width_cm == 38 && crate.length_cm == 41 && crate.height_cm == 38)) ? 'Box' : 'Crate'}
                                showBruteWeight={true}
                                initialBruteWeight={summaryMeta.bruteWeight !== undefined ? String(summaryMeta.bruteWeight) : ''}
                                initialNotes={crate.description || ''}
                                defaultMethod="crateCatalog"
                                pdfBlobUrl={exportPdfUrl}
                            />

                            <CrateCatalogModal
                                isOpen={isCatalogModalOpen}
                                crates={[crate]}
                                allCrates={allCrates}
                                allInventory={allInventory}
                                onClose={() => setIsCatalogModalOpen(false)}
                                onSaved={onRefresh}
                            />
                        </>
                    )}

                    {isPackedView && (crate.type === 'cardboard' || (crate.width_cm == 38 && crate.length_cm == 41 && crate.height_cm == 38)) && !crate.parent_id && (
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onNest(crate); }}
                            className="wh-icon-key"
                            title={tr("Nest this Box")}
                            aria-label={tr("Nest this Box")}
                        >
                            <Plus size={15} />
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onEdit(crate); }}
                        className="wh-icon-key"
                        title={tr("Edit Crate Details")}
                        aria-label={tr("Edit Crate Details")}
                    >
                        <Pencil size={15} />
                    </button>

                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onDelete(crate); }}
                        className="wh-icon-key wh-icon-key--danger"
                        title={tr("Delete Crate")}
                        aria-label={tr("Delete Crate")}
                    >
                        <Trash2 size={15} />
                    </button>
                </div>
            </div>

            {/* Bottom Action Bar (1 Primary + Calm Monochrome Secondary Pills) */}
            <div className="wh-action-bar">
                <div className="flex flex-wrap items-center gap-2">
                    {/* Primary action */}
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setTargetCrateId(crate.id);
                            setIsPackingManagerOpen(true);
                        }}
                        className="wh-btn-primary"
                        title={tr("Open in 3D Isometric / 2D Laser Stencil Studio")}
                    >
                        <Cuboid size={14} />
                        <span>{tr("3D/2D Studio")}</span>
                    </button>

                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            const w = crate.width_cm || 60;
                            const l = crate.length_cm || 60;
                            const h = crate.height_cm || 60;
                            const svg = generateProceduralCrateSvg(
                                { widthCm: w, lengthCm: l, heightCm: h, thicknessMm: 6, burnMm: 0.1 },
                                packedSpecs
                            );
                            const safeName = getSafeCrateFilename(crate, allCrates, allInventory);
                            downloadLaserCutfileSvg(`crate_${safeName}_laser_stencil.svg`, svg);
                            toast.success(tr("Laser Stencil SVG downloaded"));
                        }}
                        className="wh-btn-secondary"
                        title={tr("Download 2D Laser Cutfile Stencil (.svg)")}
                    >
                        <Scissors size={13} />
                        <span>{tr("SVG Stencil")}</span>
                    </button>

                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            const w = crate.width_cm || 60;
                            const l = crate.length_cm || 60;
                            const h = crate.height_cm || 60;
                            const svg = generateProceduralCrateSvg(
                                { widthCm: w, lengthCm: l, heightCm: h, thicknessMm: 6, burnMm: 0.1 },
                                packedSpecs
                            );
                            const lbrn = generateLightBurnProjectXml(svg, {
                                cutSpeed: 20,
                                cutPower: 85,
                                materialThickness: 6
                            });
                            const safeName = getSafeCrateFilename(crate, allCrates, allInventory);
                            downloadLightBurnProject(`crate_${safeName}_lightburn.lbrn2`, lbrn);
                            toast.success(tr("LightBurn project downloaded"));
                        }}
                        className="wh-btn-secondary"
                        title={tr("Download LightBurn Fabrication Project (.lbrn2)")}
                    >
                        <Download size={13} />
                        <span>{tr("LightBurn .lbrn2")}</span>
                    </button>

                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onPack(crate);
                        }}
                        className="wh-btn-secondary"
                        title={crate.status === 'Packed' ? tr("Re-open Container to Pack More Items") : tr("Pack Items Into This Container")}
                    >
                        <Package size={13} />
                        <span>{crate.status === 'Packed' ? tr("Re-open to Pack") : tr("Pack Items")}</span>
                    </button>

                    {crate.status !== 'Empty' && (
                        <>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsCatalogModalOpen(true);
                                }}
                                className="wh-btn-secondary"
                                title={tr("Printable Crate Catalog with Axo Summary, PNG Cutouts & Saved Weight/Notes (No Financial Data)")}
                            >
                                <BookOpen size={13} />
                                <span>{tr("Crate Catalog")}</span>
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsExportProgressOpen(true);
                                }}
                                className="wh-btn-secondary"
                                title={tr("Print Labels & Manifesto")}
                            >
                                <Printer size={13} />
                                <span>{tr("Print Labels")}</span>
                            </button>
                        </>
                    )}
                </div>

                {crate.status !== 'Empty' && packedItems.length > 0 && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setIsExpanded(!isExpanded);
                        }}
                        className="wh-btn-secondary"
                    >
                        <span>{isExpanded ? tr("Hide Contents") : `${tr("Contents")} (${packedItems.length})`}</span>
                        {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                )}
            </div>

            {/* Expandable Packed Contents List */}
            {isExpanded && crate.status !== 'Empty' && packedItems.length > 0 && (
                <div className="wh-contents-drawer max-h-[460px] overflow-y-auto custom-scrollbar">
                    <div className="flex items-center justify-between gap-2 mb-3">
                        <p className="text-[12px] font-bold" style={{ color: 'var(--ui-ink)' }}>
                            {dynamicId} {tr("— Packing List")}
                        </p>
                        <span className="text-[11px] font-semibold tabular-nums" style={{ color: 'var(--ui-dim)' }}>
                            {packedItems.length} {tr("items")}
                        </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {packedItems.map((item, idx) => {
                            const dims = [item.norm.lengthCm, item.norm.widthCm, item.norm.heightCm].filter(v => v && v > 0);
                            const dimsStr = dims.length === 3 ? `${dims[0]}×${dims[1]}×${dims[2]} cm` : '';

                            return (
                                <div key={`${item.id}-${idx}`} className="wh-content-item group/item relative">
                                    <div
                                        className="w-14 h-14 rounded-lg overflow-hidden shrink-0 flex items-center justify-center"
                                        style={{ background: 'var(--ui-well)', border: '1px solid var(--ui-edge)' }}
                                    >
                                        {item.mainImage ? (
                                            <img src={item.mainImage} alt={item.norm.shape || ''} className="w-full h-full object-cover" />
                                        ) : (
                                            <Box size={18} style={{ color: 'var(--ui-faint)' }} />
                                        )}
                                    </div>
                                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                                        <p className="text-[13px] font-bold truncate" style={{ color: 'var(--ui-ink)' }}>
                                            {item.norm.shape || ''} {item.norm.shortDescription || item.norm.description || ''}
                                        </p>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <ItemTag item={item.raw || item.norm} workbook={item.workbook} size="md" />
                                            {[item.norm.color, item.norm.material].filter(Boolean).length > 0 && (
                                                <span className="text-[11px] truncate" style={{ color: 'var(--ui-dim)' }}>
                                                    {[item.norm.color, item.norm.material].filter(Boolean).join(' · ')}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2 text-[11px] tabular-nums" style={{ color: 'var(--ui-dim)' }}>
                                            {dimsStr && <span>{dimsStr}</span>}
                                            {item.weight > 0 && <span>· {item.weight.toFixed(1)} kg</span>}
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                                        <span
                                            className="px-2 py-0.5 rounded-md text-[12px] font-bold tabular-nums"
                                            style={{
                                                background: 'var(--ui-well)',
                                                border: '1px solid var(--ui-edge)',
                                                color: 'var(--ui-ink)'
                                            }}
                                        >
                                            ×{item.qty}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={async (e) => {
                                                e.stopPropagation();
                                                if (!window.confirm(tr("Remove item from this unit?"))) return;
                                                const tid = toast.loading(tr("Removing item..."));
                                                try {
                                                    const db = (window as any).onyxDb;
                                                    const invTbl = item.source === 'production' ? 'production' : 'inventory';

                                                    await unpackItems([item.id], invTbl);

                                                    let newIds = '';
                                                    if (crate.inventory_ids) {
                                                        const entries = crate.inventory_ids.split(',').filter(Boolean);
                                                        const updatedEntries = entries.filter(entry => !entry.startsWith(`${item.id}:`));
                                                        newIds = updatedEntries.join(',');
                                                    }

                                                    if (db) {
                                                        const lDoc = await db.logistics.findOne({ selector: { id: crate.id } }).exec();
                                                        if (lDoc) await lDoc.patch({ inventory_ids: newIds, updated_at: new Date().toISOString() });
                                                    }
                                                    await supabase.from('logistics').update({ inventory_ids: newIds, updated_at: new Date().toISOString() }).eq('id', crate.id);

                                                    toast.success(tr("Removed"), { id: tid });
                                                } catch (err) {
                                                    toast.error(tr("Failed to remove"), { id: tid });
                                                }
                                            }}
                                            className="p-1.5 rounded-lg opacity-0 group-hover/item:opacity-100 transition-opacity cursor-pointer"
                                            style={{
                                                background: 'var(--wh-bad-bg)',
                                                color: 'var(--wh-bad-fg)',
                                                border: '1px solid var(--wh-bad-bd)'
                                            }}
                                            title={tr("Remove from unit")}
                                            aria-label={tr("Remove from unit")}
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

// --- Crate Creation Modal ---
const CrateCreationModal = ({ isOpen, onClose, onRefresh }: { isOpen: boolean; onClose: () => void; onRefresh: () => void }) => {
    const db = useDatabase();
    const isDummyMode = useAtomValue(isDummyModeAtom);
    const notify = useNotify();
    const [loading, setLoading] = useState(false);
    const [form, setForm] = useState({ 
        type: 'crate', 
        width: '', 
        length: '', 
        height: '', 
        quantity: '1', 
        price: '', 
        description: '',
        vendors: 'M'
    });
    const [sourceType, setSourceType] = useState('VENDOR');
    const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

    if (!isOpen) return null;

    const totalCost = (parseFloat(form.quantity) || 0) * (parseFloat(form.price) || 0);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const qty = parseInt(form.quantity) || 1;
        const price = parseFloat(form.price) || 0;
        const w = parseFloat(form.width) || 0;
        const l = parseFloat(form.length) || 0;
        const h = parseFloat(form.height) || 0;
        if (!w || !l || !h) return notify.error(tr("Enter all three dimensions."));

        setLoading(true);
        const tid = notify.loading(`Initializing ${qty} ${form.type}(s)…`);
        try {
            if (isDummyMode) {
                await new Promise(r => setTimeout(r, 1000));
                notify.success(`${qty} ${form.type}(s) initialized. (Demo Mode)`, { id: tid });
                onRefresh();
                onClose();
                return;
            }
            const now = new Date().toISOString();
            const crateRows = Array.from({ length: qty }, (_, i) => ({
                type: form.type,
                status: 'Empty',
                width_cm: w, length_cm: l, height_cm: h,
                cost_mxn: price,
                vendors: sourceType === 'VENDOR' ? form.vendors : sourceType,
                description: form.description || `${form.type.charAt(0).toUpperCase() + form.type.slice(1)} ${i + 1}/${qty}: ${w}×${l}×${h} cm`,
                contents_summary: '',
                quantity: 1,
                date: now,
                updated_at: now,
                inventory_ids: '',
            }));

            const { data: logData, error: logErr } = await supabase.from('logistics').insert(crateRows).select();
            if (logErr) throw logErr;

            if (db && logData) {
                for (const row of logData) {
                    try { await db.logistics.insert({ ...row, id: String(row.id) }); } catch (_) {}
                }
            }

            notify.success(`${qty} ${form.type}(s) initialized.`, { id: tid });
            onRefresh();
            onClose();
            setForm({ 
                type: 'crate', 
                width: '', 
                length: '', 
                height: '', 
                quantity: '1', 
                price: '', 
                description: '',
                vendors: 'JM'
            });
            setSourceType('VENDOR');
        } catch (err: any) {
            notify.error(err.message || 'Failed to create crates.', { id: tid });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div 
            className="fixed inset-0 md:left-[var(--sidebar-width)] z-[400] flex justify-center items-start pt-[80px] md:pt-[128px] animate-in fade-in duration-500 overflow-hidden"
            onClick={onClose}
        >
            <div className="absolute inset-0 bg-black/40 backdrop-blur-3xl" onClick={onClose} />
            
            <div 
                className="relative w-full h-full flex flex-col overflow-hidden animate-in zoom-in-95 duration-300 bg-black/10 border-none rounded-none md:rounded-[40px] shadow-2xl backdrop-blur-3xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex-1 overflow-y-auto no-scrollbar px-6 md:px-12 pb-48 pt-6 md:pt-10">
                    <div className="max-w-[1200px] mx-auto space-y-8 md:space-y-12">
                        
                        {/* Header */}
                        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 pb-10 border-b border-white/5">
                            <div className="flex flex-col gap-6">
                                <div className="flex items-center gap-4">
                                    <div className="w-2 h-2 rounded-full bg-(--main-color) animate-pulse" />
                                    <h1 className="text-[20px] font-black uppercase tracking-[0.6em] text-white/40 leading-none">
                                        {tr("Initialize Storage")}
                                    </h1>
                                </div>
                                <div className="flex items-center gap-3 whitespace-nowrap opacity-50">
                                    <span className="text-[8px] font-black uppercase tracking-[0.8em] text-white/40">{tr("Acquisition Protocol")}</span>
                                </div>
                            </div>

                            <div className="flex items-center gap-6 self-end lg:self-auto">
                                <button onClick={onClose} className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center text-white/20 hover:text-white hover:bg-white/10 transition-all border border-white/5">
                                    <X size={32} strokeWidth={2} />
                                </button>
                            </div>
                        </div>

                        {/* Core Configuration */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
                            {/* Unit Type */}
                            <div className="lg:col-span-4 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Unit Type")}</label>
                                <div className="flex gap-2 bg-white/[0.03] border border-white/10 rounded-3xl p-1">
                                    {[
                                        { id: 'crate', label: 'Crate' },
                                        { id: 'pallet', label: tr("Pallet") },
                                        { id: 'cardboard', label: tr("Box") }
                                    ].map(t => (
                                        <button 
                                            key={t.id} 
                                            type="button"
                                            onClick={() => set('type', t.id)}
                                            className={`flex-1 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${form.type === t.id ? 'bg-white text-black shadow-xl' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                                        >
                                            {t.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Quantity */}
                            <div className="lg:col-span-3 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Batch Quantity")}</label>
                                <div className="h-20 flex items-center bg-white/[0.03] border border-white/10 rounded-3xl px-6 hover:border-(--main-color) transition-all">
                                    <SmartInput label={tr("Quantity")} field="quantity" value={form.quantity} icon={Hash} type="number" className="border-b-0 py-0 w-full" onSet={set} />
                                </div>
                            </div>

                            {/* Price */}
                            <div className="lg:col-span-5 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Acquisition Cost (MXN)")}</label>
                                <div className="h-20 flex items-center bg-white/[0.03] border border-white/10 rounded-3xl px-6 hover:border-(--main-color) transition-all">
                                    <SmartInput label={tr("Unit Price")} field="price" value={form.price} icon={FileText} type="number" className="border-b-0 py-0 w-full" onSet={set} />
                                </div>
                            </div>
                        </div>

                        {/* Provider and Source Configuration */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                            {/* Source Provider */}
                            <div className="lg:col-span-6 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Source Provider")}</label>
                                <div className="flex gap-2 bg-white/[0.03] border border-white/10 rounded-[2rem] p-1.5">
                                    {['SIMONA', 'JUAN', 'VENDOR'].map(s => (
                                        <button 
                                            key={s} 
                                            type="button"
                                            onClick={() => setSourceType(s)}
                                            className={`flex-1 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${sourceType === s ? 'bg-white text-black shadow-xl' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Vendor Selector (Conditional) */}
                            <div className="lg:col-span-6 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">
                                    {sourceType === 'VENDOR' ? tr("Primary Vendor") : tr("Protocol Source")}
                                </label>
                                <div className="h-20 flex flex-col justify-center bg-white/[0.03] border border-white/10 rounded-[2rem] px-6">
                                    {sourceType === 'VENDOR' ? (
                                        <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">
                                            {Object.keys(vendors).filter(k => !['R', 'M', 'W', 'C'].includes(k)).map(id => {
                                                const v = vendors[id as keyof typeof vendors];
                                                const isSelected = form.vendors === id;
                                                return (
                                                    <button
                                                        type="button" key={id}
                                                        onClick={() => set('vendors', id)}
                                                        className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center text-[10px] font-black transition-all ${isSelected ? 'ring-2 ring-white scale-110 shadow-xl z-10' : 'opacity-40 hover:opacity-100 grayscale hover:grayscale-0'}`}
                                                        style={{ backgroundColor: v.color, color: 'white' }}
                                                    >
                                                        {id}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center">
                                                <Shield size={18} className="text-(--main-color)" />
                                            </div>
                                            <span className="text-[11px] font-black text-white uppercase tracking-widest">
                                                {tr("Internal")} {sourceType} {tr("Matrix")}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Dimensions */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                            <SmartInput label={tr("Width (CM)")} field="width" value={form.width} icon={Ruler} type="number" onSet={set} />
                            <SmartInput label={tr("Length (CM)")} field="length" value={form.length} icon={Ruler} type="number" onSet={set} />
                            <SmartInput label={tr("Height (CM)")} field="height" value={form.height} icon={Ruler} type="number" onSet={set} />
                        </div>

                        {/* Notes */}
                        <div className="space-y-3">
                            <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Internal References")}</label>
                            <SmartInput label={tr("Notes / Reference Code")} field="description" value={form.description} icon={FileText} onSet={set} />
                        </div>

                        {/* Total Summary */}
                        {totalCost > 0 && (
                            <div className="p-8 rounded-[2rem] bg-(--main-color)/5 border border-(--main-color)/10 flex items-center justify-between">
                                <div className="flex flex-col gap-1">
                                    <span className="text-[10px] font-black text-(--main-color) uppercase tracking-[0.4em]">{tr("Total Resource Allocation")}</span>
                                    <span className="text-sm font-black text-white/40 uppercase tracking-widest">
                                        {form.quantity} × {form.type} @ ${Number(form.price).toLocaleString()}
                                    </span>
                                </div>
                                <span className="text-4xl font-black text-white tabular-nums tracking-tighter italic">
                                    ${totalCost.toLocaleString()} <span className="text-xs not-italic text-white/40 ml-1">MXN</span>
                                </span>
                            </div>
                        )}

                        {/* Actions */}
                        <div className="flex flex-col items-center gap-6 pt-12 border-t border-white/5">
                            <button 
                                onClick={handleSubmit}
                                disabled={loading}
                                className={`w-full md:w-auto px-20 py-6 rounded-[2rem] font-black text-sm uppercase tracking-[0.3em] transition-all flex items-center justify-center gap-4 group ${loading ? 'bg-white/5 text-white/20' : 'bg-(--main-color) text-black hover:scale-105 active:scale-95 shadow-2xl shadow-(--main-color)/20'}`}
                            >
                                {loading ? <Loader2 size={20} className="animate-spin" /> : <Plus size={20} className="group-hover:rotate-90 transition-transform" />}
                                {loading ? tr("Initializing Matrix...") : tr("Deploy Storage Protocol")}
                            </button>
                            <p className="text-[9px] font-black text-white/20 uppercase tracking-[0.5em]">{tr("Protocol version 3.2.6 · Jouhayerk Matrix")}</p>
                        </div>

                    </div>
                </div>
            </div>
        </div>
    );
};

// ─── Crate Edit Panel ──────────────────────────────────────────────────────────


// ─── Local Smart Input ───────────────────────────────────────────────────────
export const SmartInput = memo(({ label, field, value, icon: Icon, type = 'text', className = '', onSet, placeholder = '' }: any) => {
    const [isFocused, setIsFocused] = useState(false);
    
    const isCollapsed = !isFocused && value && value !== '0' && value !== '';
    const sizeClasses = className.includes('compact') ? 'text-2xl md:text-3xl' : 'text-4xl md:text-5xl';
    const containerHeight = className.includes('compact') ? 'h-10 md:h-12' : 'h-14 md:h-16';

    if (isCollapsed) {
        return (
            <div 
                onClick={() => setIsFocused(true)}
                className={`group flex items-center gap-2 px-3 py-1 rounded-md bg-white/[0.03] hover:bg-white/[0.08] transition-all cursor-pointer animate-in fade-in zoom-in-95 duration-300 ${className}`}
            >
                {Icon && <Icon size={10} className="text-(--main-color) opacity-50" strokeWidth={3} />}
                <span className="text-[8px] font-black uppercase tracking-[0.2em] text-white/20">{label}</span>
                <span className="text-sm font-black uppercase tracking-tight text-white/80 group-hover:text-white transition-colors">{value}</span>
            </div>
        );
    }

    return (
        <div className={`group relative flex flex-col py-2 border-b transition-all duration-300 ease-out border-white/10 hover:border-white/40 ${className}`}>
            <div className="flex justify-between items-start mb-1 select-none">
                <div className="flex items-center gap-3">
                    {Icon && <Icon size={12} className={value || isFocused ? 'text-(--main-color)' : 'text-white/40'} strokeWidth={3} />}
                    <span className={`text-[9px] font-black uppercase tracking-[0.4em] transition-colors duration-200 ${value || isFocused ? 'text-(--main-color)' : 'text-white/40'}`}>{label}</span>
                </div>
            </div>
            
            <div className={`relative overflow-hidden ${containerHeight} flex items-center`}>
                <input 
                    autoFocus={isFocused}
                    type={type}
                    value={value}
                    onFocus={() => setIsFocused(true)}
                    onBlur={() => setTimeout(() => setIsFocused(false), 200)}
                    onChange={(e) => onSet(field, e.target.value)}
                    className={`
                        bg-transparent border-none outline-none w-full ${sizeClasses} font-black uppercase tracking-tighter transition-all duration-200 relative z-10 text-white
                    `}
                />
            </div>
        </div>
    );
});

// ─── Crate Edit Panel ──────────────────────────────────────────────────────────

export const CrateEditPanel: React.FC<{
    crate: CrateRecord;
    allCrates: CrateRecord[];
    allInventory: any[];
    onClose: () => void;
    onSave: (id: string, updates: any) => void;
    onDeleteGroup?: (ids: string[]) => void;
}> = ({ crate, allCrates, allInventory, onClose, onSave, onDeleteGroup }) => {
    const initialBrute = parseCrateBruteWeight(crate);
    const initialIdx = parseCrateIndex(crate);
    const [formData, setFormData] = useState({
        description: crate.description || '',
        width_cm: String(crate.width_cm || ''),
        length_cm: String(crate.length_cm || ''),
        height_cm: String(crate.height_cm || ''),
        weight_kg: String(crate.weight_kg || ''),
        brute_weight_kg: initialBrute !== undefined ? String(initialBrute) : '',
        crate_index: initialIdx !== undefined ? String(initialIdx) : '',
        cost_mxn: String(crate.cost_mxn || ''),
        status: crate.status || 'Packed',
        vendors: (crate as any).vendors || '',
        quantity: String(crate.groupedCount || 1),
        type: crate.type || 'crate',
        sent_date: crate.sent_date || '',
        truck_plates: crate.truck_plates || '',
        senders: crate.senders || ''
    });

    const [sourceType, setSourceType] = useState(() => {
        const v = (crate as any).vendors;
        if (v === 'SIMONA') return 'SIMONA';
        if (v === 'JUAN') return 'JUAN';
        return 'VENDOR';
    });

    const [isStatusExpanded, setIsStatusExpanded] = useState(false);

    const handleSave = () => {
        const idxTrim = formData.crate_index.trim();
        const parsedIdx = idxTrim === '' ? null : parseInt(idxTrim, 10);
        const updates: any = {
            ...formData,
            width_cm: parseFloat(formData.width_cm) || 0,
            length_cm: parseFloat(formData.length_cm) || 0,
            height_cm: parseFloat(formData.height_cm) || 0,
            weight_kg: parseFloat(formData.weight_kg) || 0,
            brute_weight_kg: parseFloat(formData.brute_weight_kg) || 0,
            crate_index: parsedIdx && Number.isInteger(parsedIdx) && parsedIdx >= 1 ? parsedIdx : null,
            cost_mxn: parseFloat(formData.cost_mxn) || 0,
            quantity: parseInt(formData.quantity) || 1,
            sent_date: formData.sent_date,
            truck_plates: formData.truck_plates,
            senders: formData.senders
        };
        if (sourceType === 'SIMONA') updates.vendors = 'SIMONA';
        else if (sourceType === 'JUAN') updates.vendors = 'JUAN';
        onSave(crate.id, updates);
    };

    const set = (k: string, v: any) => setFormData(f => ({ ...f, [k]: v }));

    return (
        <div 
            className="fixed inset-0 md:left-[var(--sidebar-width)] z-[400] flex justify-center items-start pt-[80px] md:pt-[128px] animate-in fade-in duration-500 overflow-hidden"
            onClick={onClose}
        >
            <div className="absolute inset-0 bg-black/40 backdrop-blur-3xl" onClick={onClose} />
            
            <div 
                className="relative w-full h-full flex flex-col overflow-hidden animate-in zoom-in-95 duration-300 bg-black/10 border-none rounded-none md:rounded-[40px] shadow-2xl backdrop-blur-3xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex-1 overflow-y-auto no-scrollbar px-6 md:px-12 pb-48 pt-6 md:pt-10">
                    <div className="max-w-[1200px] mx-auto space-y-8 md:space-y-12">
                        
                        {/* Header */}
                        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 pb-10 border-b border-white/5">
                            <div className="flex flex-col gap-6">
                                <div className="flex items-center gap-4">
                                    <div className="w-2 h-2 rounded-full bg-(--main-color) animate-pulse" />
                                    <h1 className="text-[20px] font-black uppercase tracking-[0.6em] text-white/40 leading-none">
                                        {tr("Edit Storage Unit")}
                                    </h1>
                                </div>
                                <div className="flex items-center gap-3 whitespace-nowrap opacity-50">
                                    <span className="text-[8px] font-black uppercase tracking-[0.8em] text-white/40">{tr("Configuration Matrix")}</span>
                                </div>
                            </div>

                            <div className="flex items-center gap-6 self-end lg:self-auto">
                                <div className="flex items-center gap-6 px-6 py-3 bg-white/[0.03] rounded-3xl border border-white/10 backdrop-blur-xl">
                                    <div className="flex flex-col items-end">
                                        <span className="text-[9px] font-black text-white/20 uppercase tracking-[0.4em]">{tr("Unit Protocol")}</span>
                                        <span className="text-2xl font-black tracking-tighter uppercase text-white tabular-nums">
                                            {crate.id.slice(0, 8).toUpperCase()}
                                        </span>
                                    </div>
                                    <div className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center text-white/20">
                                        <Box size={24} />
                                    </div>
                                </div>
                                <button onClick={onClose} className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center text-white/20 hover:text-white hover:bg-white/10 transition-all border border-white/5">
                                    <X size={32} strokeWidth={2} />
                                </button>
                            </div>
                        </div>

                        {/* Core Fields */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
                            {/* Unit Type */}
                            <div className="lg:col-span-3 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Unit Type")}</label>
                                <div className="flex gap-2 bg-white/[0.03] border border-white/10 rounded-3xl p-1">
                                    {[
                                        { id: 'crate', label: 'Crate' },
                                        { id: 'pallet', label: tr("Pallet") },
                                        { id: 'cardboard', label: tr("Box") }
                                    ].map(t => (
                                        <button 
                                            key={t.id} 
                                            onClick={() => set('type', t.id)}
                                            className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${formData.type === t.id ? 'bg-white text-black shadow-xl' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                                        >
                                            {t.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Status */}
                            <div className="lg:col-span-3 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Protocol Status")}</label>
                                {!isStatusExpanded ? (
                                    <button 
                                        onClick={() => setIsStatusExpanded(true)}
                                        className="w-full flex items-center justify-between h-14 px-5 rounded-3xl bg-white/[0.03] border border-white/10 hover:bg-white/[0.08] hover:border-(--main-color) transition-all group"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 rounded-xl bg-white/5 flex items-center justify-center text-(--main-color)">
                                                {formData.status === 'Packed' ? <CheckCircle2 size={16} /> : formData.status === 'Partial' ? <RotateCcw size={16} /> : <Box size={16} />}
                                            </div>
                                            <span className="text-sm font-black uppercase tracking-tight text-white">{el(formData.status)}</span>
                                        </div>
                                        <ChevronDown size={16} className="text-white/20 group-hover:text-white transition-colors" />
                                    </button>
                                ) : (
                                    <div className="flex gap-1 animate-in slide-in-from-top-2 duration-300">
                                        {['Empty', 'Partial', 'Packed'].map(s => (
                                            <button key={s} onClick={() => { set('status', s); setIsStatusExpanded(false); }}
                                                className={`flex-1 py-3 rounded-2xl transition-all duration-200 ${formData.status === s ? 'bg-(--main-color) text-black shadow-lg' : 'bg-black/20 border border-white/5 text-white/40 hover:bg-white/5 hover:text-white'}`}>
                                                <span className="text-[9px] font-black uppercase tracking-widest">{s}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Provider */}
                            <div className="lg:col-span-4 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Source Provider")}</label>
                                <div className="flex gap-1 bg-white/[0.03] border border-white/10 rounded-3xl p-1">
                                    {['SIMONA', 'JUAN', 'VENDOR'].map(s => (
                                        <button key={s} onClick={() => setSourceType(s)}
                                            className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${sourceType === s ? 'bg-white text-black shadow-xl' : 'text-white/40 hover:text-white hover:bg-white/5'}`}>
                                            {s}
                                        </button>
                                    ))}
                                </div>
                                {sourceType === 'VENDOR' ? (
                                    <div className="flex gap-2 overflow-x-auto no-scrollbar py-1 animate-in fade-in duration-500 mt-2">
                                        {Object.keys(vendors).filter(k => !['R', 'M', 'W', 'C'].includes(k)).map(id => {
                                            const v = vendors[id as keyof typeof vendors];
                                            const isSelected = formData.vendors === id;
                                            return (
                                                <button
                                                    type="button" key={id}
                                                    onClick={() => set('vendors', id)}
                                                    className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center text-[10px] font-black transition-all ${isSelected ? 'ring-2 ring-white scale-110 shadow-xl z-10' : 'opacity-40 hover:opacity-100 grayscale hover:grayscale-0'}`}
                                                    style={{ backgroundColor: v.color, color: 'white' }}
                                                >
                                                    {id}
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-3 mt-2 animate-in fade-in duration-500">
                                        <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center">
                                            <Shield size={18} className="text-(--main-color)" />
                                        </div>
                                        <span className="text-[11px] font-black text-white uppercase tracking-widest">
                                            {tr("Internal")} {sourceType} {tr("Matrix")}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Quantity */}
                            <div className="lg:col-span-2 space-y-3">
                                <label className="text-[9px] font-black text-white/40 uppercase tracking-[0.4em]">{tr("Units")}</label>
                                <div className="h-14 flex items-center bg-white/[0.03] border border-white/10 rounded-3xl px-4 hover:border-(--main-color) transition-all">
                                    <SmartInput label={tr("Qty")} field="quantity" value={formData.quantity} icon={Hash} type="number" className="border-b-0 py-0 w-full compact" onSet={set} />
                                </div>
                            </div>
                        </div>

                        {/* Dimensions & Stats */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                            <SmartInput label={tr("Width (CM)")} field="width_cm" value={formData.width_cm} icon={Ruler} type="number" onSet={set} />
                            <SmartInput label={tr("Length (CM)")} field="length_cm" value={formData.length_cm} icon={Ruler} type="number" onSet={set} />
                            <SmartInput label={tr("Height (CM)")} field="height_cm" value={formData.height_cm} icon={Ruler} type="number" onSet={set} />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
                            <SmartInput label={tr("Crate Index")} field="crate_index" value={formData.crate_index} icon={Hash} type="number" onSet={set} />
                            <SmartInput label={tr("Brute Weight (KG)")} field="brute_weight_kg" value={formData.brute_weight_kg} icon={Package} type="number" onSet={set} />
                            <SmartInput label={tr("Acquisition Price (MXN)")} field="cost_mxn" value={formData.cost_mxn} icon={Hash} type="number" onSet={set} />
                            <SmartInput label={tr("Label / Notes")} field="description" value={formData.description} icon={FileText} onSet={set} />
                        </div>

                        {/* Deployment Data (if applicable) */}
                        {(formData.status === 'Deployed' || formData.status === 'In Transit' || formData.sent_date) && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-4 border-t border-white/5 mt-4">
                                <SmartInput label={tr("Deployment Date")} field="sent_date" value={formData.sent_date} icon={FileText} type="text" onSet={set} />
                                <SmartInput label={tr("Truck Plates")} field="truck_plates" value={formData.truck_plates} icon={FileText} type="text" onSet={set} />
                                <SmartInput label={tr("Senders")} field="senders" value={formData.senders} icon={FileText} type="text" onSet={set} />
                            </div>
                        )}

                        {/* Save Action */}
                        <div className="flex flex-col items-center gap-6 pt-12 border-t border-white/5">
                            <div className="flex flex-col md:flex-row items-center gap-4 w-full justify-center">
                                <button 
                                    onClick={handleSave}
                                    className="w-full md:w-auto px-16 py-6 bg-(--main-color) text-black rounded-[2rem] font-black text-sm uppercase tracking-[0.3em] hover:scale-105 active:scale-95 transition-all shadow-2xl shadow-(--main-color)/20 flex items-center justify-center gap-4 group"
                                >
                                    <Save size={20} className="group-hover:rotate-12 transition-transform" />
                                    {tr("Sync Unit Changes")}
                                </button>

                                {(formData.status === 'Deployed' || formData.status === 'In Transit' || crate.status === 'Deployed' || crate.status === 'In Transit') && (
                                    <button 
                                        onClick={(e) => {
                                            e.preventDefault();
                                            if (window.confirm(tr("WARNING: Are you sure you want to SEND THIS UNIT BACK TO THE WAREHOUSE? This will reset its deployment status to PACKED and clear its truck and dispatch data."))) {
                                                const updates = {
                                                    ...formData,
                                                    width_cm: parseFloat(formData.width_cm) || 0,
                                                    length_cm: parseFloat(formData.length_cm) || 0,
                                                    height_cm: parseFloat(formData.height_cm) || 0,
                                                    weight_kg: parseFloat(formData.weight_kg) || 0,
                                                    brute_weight_kg: parseFloat(formData.brute_weight_kg) || 0,
                                                    cost_mxn: parseFloat(formData.cost_mxn) || 0,
                                                    quantity: parseInt(formData.quantity) || 1,
                                                    status: 'Packed',
                                                    sent_date: null,
                                                    truck_plates: null,
                                                    senders: null,
                                                    truck_id: null,
                                                    truck_position: null
                                                };
                                                if (sourceType === 'SIMONA') updates.vendors = 'SIMONA';
                                                else if (sourceType === 'JUAN') updates.vendors = 'JUAN';
                                                onSave(crate.id, updates);
                                            }
                                        }}
                                        className="w-full md:w-auto px-8 py-6 bg-amber-500/10 text-amber-500 border border-amber-500/20 rounded-[2rem] font-black text-sm uppercase tracking-[0.3em] hover:bg-amber-500 hover:text-black transition-all flex items-center justify-center gap-4 group"
                                    >
                                        <ArrowLeft size={20} className="group-hover:-translate-x-1 transition-transform" />
                                        {tr("Send to Warehouse")}
                                    </button>
                                )}

                                {onDeleteGroup && crate.groupedIds && crate.groupedIds.length > 0 && (
                                    <button 
                                        onClick={() => {
                                            if (window.confirm(`Are you sure you want to PERMANENTLY REMOVE all ${crate.groupedIds?.length} units in this protocol group?`)) {
                                                onDeleteGroup(crate.groupedIds || []);
                                            }
                                        }}
                                        className="w-full md:w-auto px-16 py-6 bg-red-500/10 text-red-500 border border-red-500/20 rounded-[2rem] font-black text-sm uppercase tracking-[0.3em] hover:bg-red-500 hover:text-white transition-all flex items-center justify-center gap-4 group"
                                    >
                                        <Trash2 size={20} className="group-hover:scale-110 transition-transform" />
                                        {tr("Delete All Units")}
                                    </button>
                                )}
                            </div>
                            <p className="text-[9px] font-black text-white/20 uppercase tracking-[0.5em]">{tr("Protocol version 3.2.6 · Jouhayerk Matrix")}</p>
                        </div>

                    </div>
                </div>
            </div>
        </div>
    );
};

export const CratesInventoryView: React.FC<{
    forcedTab?: 'empty' | 'packed' | 'boxes' | 'crates' | 'deployed';
    hideSummaryBar?: boolean;
    containerTypeFilter?: 'all' | 'crate' | 'pallet' | 'box' | 'empty';
    eraFilter?: CrateEraFilter;
    vendorFilter?: string | null;
    onEraFilterChange?: (era: CrateEraFilter) => void;
    legacyCount?: number;
}> = ({
    forcedTab,
    hideSummaryBar = false,
    containerTypeFilter = 'all',
    eraFilter = '826',
    vendorFilter = null,
    onEraFilterChange,
    legacyCount = 0
}) => {
    const db = useDatabase();
    const notify = useNotify();
    const [, setCratesVersion] = useAtom(cratesVersionAtom);
    const [subTab, setSubTab] = useAtom(logisticsSubTabAtom);
    const [searchQuery] = useAtom(TOP_BAR_SEARCH_ATOM);
    const [isModalOpen, setIsModalOpen] = useAtom(isCrateCreationModalOpenAtom);
    const [editingCrate, setEditingCrate] = useState<CrateRecord | null>(null);
    const [crates, setCrates] = useState<CrateRecord[]>([]);
    const [nestingUnit, setNestingUnit] = useState<CrateRecord | null>(null);
    const [isSavingNest, setIsSavingNest] = useState(false);
    const allInventory = useAtomValue(inventoryAtom);
    const isDummyMode = useAtomValue(isDummyModeAtom);
    
    const isWarehouseSelectionMode = useAtomValue(isWarehouseSelectionModeAtom);
    const [warehouseSelectedIds, setWarehouseSelectedIds] = useAtom(warehouseSelectedIdsAtom);
    const [showWarehouseExportWizard, setShowWarehouseExportWizard] = useAtom(showWarehouseExportWizardAtom);

    const handleToggleSelection = (crateId: string) => {
        setWarehouseSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(crateId)) next.delete(crateId);
            else next.add(crateId);
            return next;
        });
    };

    const effectiveSubTab = forcedTab || subTab;
    const activeTab = useMemo(() => (effectiveSubTab === 'packed' || effectiveSubTab === 'deployed' || effectiveSubTab === 'crates') ? effectiveSubTab : 'empty', [effectiveSubTab]);
    const isLibraryOrDeployed = activeTab === 'deployed';

    useEffect(() => {
        if (!db) return;
        let timer: any;
        const sub = db.logistics.find({ selector: { type: { $in: ['crate', 'pallet', 'cardboard'] } } }).$.subscribe((data: any[]) => {
            clearTimeout(timer);
            timer = setTimeout(() => setCrates(data.map(c => c.toJSON())), 150);
        });
        return () => { sub.unsubscribe(); clearTimeout(timer); };
    }, [db]);

    const handleRefresh = () => setCratesVersion(v => v + 1);

    const handleDeleteCrate = async (crate: CrateRecord) => {
        if (!window.confirm(`Are you sure you want to PERMANENTLY DELETE this ${crate.type}? This action cannot be undone.`)) return;

        const tid = notify.loading(`Deleting ${crate.type}...`);

        try {
            if (isDummyMode) {
                await new Promise(r => setTimeout(r, 1000));
                notify.success(tr("Crate deleted (Demo Mode)"), { id: tid });
                handleRefresh();
                return;
            }

            // 1. If it has items, release them first (update inventory crate_id to null)
            if (crate.inventory_ids) {
                const itemIds = crate.inventory_ids.split(',').filter(Boolean).map(entry => entry.split(':')[0]);
                if (itemIds.length > 0) {
                    await unpackItems(itemIds);
                }
            }

            // 2. Delete from Supabase
            const { error: delErr } = await supabase.from('logistics').delete().eq('id', crate.id);
            if (delErr) throw delErr;

            // 3. Delete from RxDB
            if (db) {
                const localCrate = await db.logistics.findOne({ selector: { id: crate.id } }).exec();
                if (localCrate) await localCrate.remove();
            }

            notify.success(tr("Crate permanently deleted"), { id: tid });
            handleRefresh();
        } catch (err: any) {
            notify.error(err.message || 'Delete failed.', { id: tid });
        }
    };

    const handleReturnToPacking = async (crate: CrateRecord) => {
        const tid = notify.loading(tr("Returning crate to packing state..."));
        try {
            if (isDummyMode) {
                await new Promise(r => setTimeout(r, 800));
                notify.success(tr("Crate returned to Packed (Demo Mode)"), { id: tid });
                handleRefresh();
                return;
            }
            // Reset status to Packed so it re-appears in Packed Crates and can be re-loaded
            const { error } = await supabase
                .from('logistics')
                .update({ status: 'Packed', description: null })
                .eq('id', crate.id);
            if (error) throw error;
            if (db) {
                const lDoc = await db.logistics.findOne({ selector: { id: crate.id } }).exec();
                if (lDoc) await lDoc.patch({ status: 'Packed', description: null });
            }
            notify.success(tr("Crate returned to Packed Crates"), { id: tid });
            handleRefresh();
        } catch (err: any) {
            notify.error(err.message || 'Failed to reset crate', { id: tid });
        }
    };

    const handleNestUnit = async (sourceId: string, parentId: string) => {
        setIsSavingNest(true);
        const tid = notify.loading(tr("Nesting unit..."));
        try {
            if (isDummyMode) {
                await new Promise(r => setTimeout(r, 1000));
                notify.success(tr("Unit nested (Demo Mode)"), { id: tid });
                setNestingUnit(null);
                handleRefresh();
                return;
            }
            const updatePayload = { parent_id: parentId, updated_at: new Date().toISOString() };
            const { error: nestErr } = await supabase.from('logistics').update(updatePayload).eq('id', sourceId);
            if (nestErr) throw nestErr;
            if (db) {
                const localUnit = await db.logistics.findOne({ selector: { id: sourceId } }).exec();
                if (localUnit) await localUnit.patch(updatePayload);
            }
            notify.success(tr("Unit successfully nested"), { id: tid });
            setNestingUnit(null);
            handleRefresh();
        } catch (err: any) {
            notify.error(err.message || 'Nesting failed.', { id: tid });
        } finally {
            setIsSavingNest(false);
        }
    };

    const filteredCrates = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const qCompact = q.replace(/\s+/g, '');

        return crates.filter(c => {
            // Nested units (with parent_id) should NOT show up in the top-level list
            if (c.parent_id) return false;

            const isShowingEmptyFilter = containerTypeFilter === 'empty';
            const matchesTab = isShowingEmptyFilter
                ? c.status === 'Empty'
                : activeTab === 'empty'    ? c.status === 'Empty'
                : activeTab === 'packed'   ? (c.status === 'Packed' || c.status === 'Partial')
                : activeTab === 'crates'   ? (c.status === 'In Transit' || c.status === 'Deployed')
                : /* deployed */             (c.status === 'In Transit' || c.status === 'Deployed');
            if (!matchesTab) return false;

            // Era filter on Packed view (skip when viewing Empty containers)
            if (!isShowingEmptyFilter && activeTab === 'packed') {
                const postOct = isCrate826(c);
                if (eraFilter === '826' && !postOct) return false;
                if (eraFilter === 'pre826' && postOct) return false;
            }

            // Filter by container type
            if (containerTypeFilter && containerTypeFilter !== 'all' && !isShowingEmptyFilter) {
                const kind = getCrateKind(c);
                if (containerTypeFilter === 'crate' && kind !== 'crate') return false;
                if (containerTypeFilter === 'pallet' && kind !== 'pallet') return false;
                if (containerTypeFilter === 'box' && kind !== 'box') return false;
            }

            // Filter by vendor code
            const cVendors = extractCrateVendors(c, allInventory);
            if (!isShowingEmptyFilter && vendorFilter) {
                if (!cVendors.includes(vendorFilter.toUpperCase())) return false;
            }

            if (!q) return true;
            const dynId = generateDynamicCrateId(c, crates, allInventory).toLowerCase();
            const dynCompact = dynId.replace(/\s+/g, '');
            return (
                c.id?.toLowerCase().includes(q)
                || c.contents_summary?.toLowerCase().includes(q)
                || c.description?.toLowerCase().includes(q)
                || dynId.includes(q)
                || dynCompact.includes(qCompact)
                || cVendors.some(v => v.toLowerCase().includes(q))
            );
        });
    }, [crates, activeTab, searchQuery, containerTypeFilter, eraFilter, vendorFilter, allInventory]);

    const displayCrates = useMemo(() => {
        if (containerTypeFilter !== 'empty' && (activeTab === 'packed' || activeTab === 'crates' || activeTab === 'deployed')) {
            const getVendors = (c: CrateRecord) => {
                if (!c.inventory_ids) return 'ZZZZ';
                const vList = extractCrateVendors(c, allInventory);
                return vList.length > 0 ? vList.join(',') : 'ZZZZ';
            };

            return [...filteredCrates].sort((a, b) => {
                const vA = getVendors(a);
                const vB = getVendors(b);
                if (vA !== vB) return vA.localeCompare(vB);
                
                const tA = (a.updated_at || a.date) ? new Date(a.updated_at || a.date!).getTime() : 0;
                const tB = (b.updated_at || b.date) ? new Date(b.updated_at || b.date!).getTime() : 0;
                return tB - tA;
            });
        }

        const groups: Record<string, CrateRecord> = {};
        for (const c of filteredCrates) {
            const vendor = (c as any).vendors || '';
            const key = `${c.width_cm}x${c.length_cm}x${c.height_cm}x${c.type}x${c.cost_mxn}x${vendor}`;
            if (!groups[key]) {
                groups[key] = { ...c, groupedCount: 0, groupedIds: [], weight_kg: 0 };
            }
            groups[key].groupedCount = (groups[key].groupedCount || 0) + 1;
            groups[key].groupedIds!.push(c.id);
            groups[key].weight_kg = (groups[key].weight_kg || 0) + (c.weight_kg || 0);
        }
        return Object.values(groups);
    }, [filteredCrates, activeTab, containerTypeFilter, allInventory]);
    useViewItemIds(useMemo(
        () => filteredCrates.flatMap(c => (c.inventory_ids || '').split(',').filter(Boolean).map(entry => entry.split(':')[0])),
        [filteredCrates],
    ));

    const summary = useMemo(() => ({
        empty: crates.filter(c => c.status === 'Empty').length,
        packed: crates.filter(c => (c.status === 'Packed' || c.status === 'Partial') && c.type !== 'cardboard').length,
        boxes: crates.filter(c => (c.status === 'Packed' || c.status === 'Partial') && c.type === 'cardboard').length,
        deployed: crates.filter(c => c.status === 'In Transit' || c.status === 'Deployed').length,
    }), [crates]);

    // For empty/partial crates — just switch tab
    const handlePack = (crate: CrateRecord) => {
        notify.success(`Selected ${crate.type} ${crate.id.slice(0, 8).toUpperCase()} — switching to packing…`);
        setSubTab('packing');
    };

    const handleSaveCrate = async (id: string, updates: any) => {
        const tid = notify.loading(tr("Syncing with logistics matrix..."));
        try {
            if (isDummyMode) {
                await new Promise(r => setTimeout(r, 600));
                notify.success(tr("Record updated (Demo Mode)"), { id: tid });
                setEditingCrate(null);
                handleRefresh();
                return;
            }

            const { brute_weight_kg, crate_index, quantity, sent_date, truck_plates, senders, ...supabaseUpdates } = updates;

            if (editingCrate) {
                const existingMeta = parseCrateSummaryMeta(editingCrate.contents_summary, editingCrate.brute_weight_kg);
                supabaseUpdates.contents_summary = serializeCrateSummaryMeta({
                    cleanSummary: existingMeta.cleanSummary,
                    bruteWeight: brute_weight_kg > 0 ? brute_weight_kg : null,
                    crateIndex: crate_index !== undefined ? crate_index : (existingMeta.crateIndex ?? null)
                });
            }

            // 1. Handle Bulk Updates if it's a group
            const targetIds = (editingCrate?.groupedIds && editingCrate.groupedIds.length > 0) 
                ? editingCrate.groupedIds 
                : [id];

            // 2. Handle Quantity changes for Empty crates
            if (editingCrate?.status === 'Empty' && quantity !== undefined) {
                const currentQty = editingCrate.groupedCount || 1;
                const diff = quantity - currentQty;

                if (diff > 0) {
                    // Create more empty crates of the same type/dims
                    const now = new Date().toISOString();
                    const newCrates = Array.from({ length: diff }, () => ({
                        type: editingCrate.type,
                        status: 'Empty',
                        width_cm: updates.width_cm,
                        length_cm: updates.length_cm,
                        height_cm: updates.height_cm,
                        cost_mxn: updates.cost_mxn,
                        description: updates.description,
                        date: now,
                        updated_at: now
                    }));
                    const { data: inserted, error: insErr } = await supabase.from('logistics').insert(newCrates).select();
                    if (insErr) throw insErr;
                    if (db && inserted) {
                        for (const row of inserted) {
                            try { await db.logistics.insert({ ...row, id: String(row.id) }); } catch (_) {}
                        }
                    }
                } else if (diff < 0) {
                    // Delete some empty crates from this group
                    const idsToDelete = targetIds.slice(0, Math.abs(diff));
                    const { error: delErr } = await supabase.from('logistics').delete().in('id', idsToDelete);
                    if (delErr) throw delErr;
                    if (db) {
                        for (const delId of idsToDelete) {
                            const local = await db.logistics.findOne({ selector: { id: delId } }).exec();
                            if (local) await local.remove();
                        }
                    }
                }
            }

            // 3. Preserve packed crate date/era when status did not change
            const statusChanged = editingCrate?.status !== supabaseUpdates.status;
            const updatePayload = {
                ...supabaseUpdates,
                ...(statusChanged ? { updated_at: new Date().toISOString() } : {})
            };

            const { error } = await supabase
                .from('logistics')
                .update(updatePayload)
                .in('id', targetIds);

            if (error) throw error;

            if (db) {
                for (const tId of targetIds) {
                    const lDoc = await db.logistics.findOne({ selector: { id: tId } }).exec();
                    if (lDoc) await lDoc.patch(updatePayload);
                }
            }

            notify.success(tr("Logistics protocol updated"), { id: tid });
            setEditingCrate(null);
            handleRefresh();
        } catch (err: any) {
            notify.error(err.message || 'Update failed', { id: tid });
        }
    };

    const handleDeleteCratesGroup = async (ids: string[]) => {
        const tid = notify.loading(`Purging ${ids.length} units from protocol...`);
        try {
            if (isDummyMode) {
                await new Promise(r => setTimeout(r, 600));
                toast.success(tr("Group purged (Demo Mode)"), { id: tid });
                setEditingCrate(null);
                handleRefresh();
                return;
            }

            const { error } = await supabase.from('logistics').delete().in('id', ids);
            if (error) throw error;

            if (db) {
                for (const id of ids) {
                    const local = await db.logistics.findOne({ selector: { id } }).exec();
                    if (local) await local.remove();
                }
            }

            toast.success(`Successfully purged ${ids.length} units`, { id: tid });
            setEditingCrate(null);
            handleRefresh();
        } catch (err: any) {
            toast.error(err.message || 'Purge failed', { id: tid });
        }
    };

    // For Packed crates — reset to Partial so the packing module can load them, then navigate
    const handleReopenForPacking = async (crate: CrateRecord) => {
        const tid = toast.loading(tr("Re-opening crate for packing..."));
        try {
            if (isDummyMode) {
                await new Promise(r => setTimeout(r, 600));
                toast.success(tr("Crate re-opened (Demo Mode)"), { id: tid });
                setSubTab('packing');
                return;
            }
            const { error } = await supabase
                .from('logistics')
                .update({ status: 'Partial' })
                .eq('id', crate.id);
            if (error) throw error;
            if (db) {
                const lDoc = await db.logistics.findOne({ selector: { id: crate.id } }).exec();
                if (lDoc) await lDoc.patch({ status: 'Partial' });
            }
            toast.success(tr("Crate re-opened — add more items in packing view"), { id: tid });
            handleRefresh();
            // Short delay so RxDB reactive subscription propagates before tab switch
            setTimeout(() => setSubTab('packing'), 300);
        } catch (err: any) {
            toast.error(err.message || 'Failed to re-open crate', { id: tid });
        }
    };

    return (
        <div className="ui-root flex flex-col relative">
            {!hideSummaryBar && (
                <div className="flex items-center justify-between px-4 lg:px-8 py-3 lg:py-6 border-b border-white/10 bg-black/40 backdrop-blur-3xl sticky top-24 sm:top-28 z-[60] w-full gap-4 lg:gap-8">
                    <div className="flex items-center gap-4 sm:gap-8 shrink-0">
                        <div className="shrink-0">
                            <div className="flex items-center gap-5 mt-1">
                                {[
                                    { label: 'Empty', value: summary.empty, dot: 'bg-emerald-400', color: 'text-emerald-400' },
                                    { label: 'Packed', value: summary.packed, dot: 'bg-rose-400', color: 'text-rose-400' },
                                    { label: tr("Boxes"), value: summary.boxes, dot: 'bg-amber-400', color: 'text-amber-400' },
                                    { label: 'Deployed', value: summary.deployed, dot: 'bg-blue-400', color: 'text-blue-400' },
                                ].map(s => (
                                    <div key={s.label} className="flex items-center gap-1.5">
                                        <div className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
                                        <span className="text-[8px] font-black uppercase tracking-widest text-(--text-color)/30">{s.label}</span>
                                        <span className={`text-[11px] font-mono font-black ${s.color}`}>{s.value}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <div className="relative">
                <div className="max-w-[1440px] mx-auto px-4 lg:px-8 py-4 lg:py-6">
                    {displayCrates.length > 0 ? (
                        activeTab === 'packed' ? (
                            <div className="flex flex-col gap-3">
                                {displayCrates.map(crate => (
                                    <CrateCard
                                        key={crate.id}
                                        crate={crate}
                                        allCrates={crates}
                                        allInventory={allInventory}
                                        onPack={handleReopenForPacking}
                                        onDelete={handleDeleteCrate}
                                        onNest={(c) => setNestingUnit(c)}
                                        onEdit={(c) => setEditingCrate(c)}
                                        onRefresh={handleRefresh}
                                        isPackedView={true}
                                        selectionMode={isWarehouseSelectionMode}
                                        isSelected={warehouseSelectedIds.has(crate.id)}
                                        onSelect={() => handleToggleSelection(crate.id)}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className="flex flex-col gap-3 content-start">
                                {displayCrates.map(crate => (
                                    <CrateCard
                                        key={crate.id}
                                        crate={crate}
                                        allCrates={crates}
                                        allInventory={allInventory}
                                        onPack={
                                            activeTab === 'deployed' ? handleReturnToPacking
                                            : handlePack
                                        }
                                        onDelete={handleDeleteCrate}
                                        onNest={(c) => setNestingUnit(c)}
                                        onEdit={(c) => setEditingCrate(c)}
                                        onRefresh={handleRefresh}
                                        isDeployedView={isLibraryOrDeployed}
                                    />
                                ))}
                            </div>
                        )
                    ) : (
                        <div className="flex flex-col items-center justify-center h-[52vh] text-center gap-5">
                            <div
                                className="w-20 h-20 rounded-2xl flex items-center justify-center"
                                style={{
                                    background: 'var(--ui-well)',
                                    border: '1px dashed var(--ui-edge-hi)',
                                    color: 'var(--ui-faint)'
                                }}
                            >
                                <Box size={34} strokeWidth={1.25} />
                            </div>
                            <div className="flex flex-col items-center gap-1.5">
                                <h3 className="text-xl font-bold tracking-tight" style={{ color: 'var(--ui-ink)' }}>
                                    {eraFilter === '826' && activeTab === 'packed' && containerTypeFilter !== 'empty'
                                        ? tr("No 826 packed units yet")
                                        : `${tr("No")} ${activeTab} ${tr("units")}`}
                                </h3>
                                <p className="text-xs max-w-sm" style={{ color: 'var(--ui-dim)' }}>
                                    {(subTab === 'empty' || containerTypeFilter === 'empty')
                                        ? tr("No empty units available. Create new storage to begin packing.")
                                        : (subTab === 'deployed' || subTab === 'crates')
                                        ? tr("No deployed units found in the shipping registry.")
                                        : eraFilter === '826' && legacyCount > 0
                                        ? tr("Crates and pallets packed before October 2026 are filtered out in 826 view.")
                                        : tr("No units found matching this criteria.")}
                                </p>
                            </div>
                            {eraFilter === '826' && legacyCount > 0 && onEraFilterChange && activeTab === 'packed' && containerTypeFilter !== 'empty' && (
                                <button
                                    type="button"
                                    onClick={() => onEraFilterChange('all')}
                                    className="wh-btn-primary"
                                >
                                    <Archive size={14} />
                                    <span>{tr("Show Pre-10/26 Crates")} ({legacyCount})</span>
                                </button>
                            )}
                            {(subTab === 'empty' || subTab === 'crates') && (
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(true)}
                                    className="wh-btn-secondary"
                                >
                                    <span>{tr("Initialize Storage Protocol")}</span>
                                    <ArrowRight size={13} />
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* NESTING WIZARD MODAL */}
            {nestingUnit && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-black/60 backdrop-blur-2xl animate-in fade-in duration-500">
                    <div className="bg-white/[0.03] backdrop-blur-3xl border border-white/10 w-full max-w-2xl overflow-hidden shadow-[0_0_150px_rgba(0,0,0,0.5)] flex flex-col rounded-[2rem] relative">
                        {/* Glassmorphic Shine Effect */}
                        <div className="absolute top-0 left-1/4 w-1/2 h-px bg-gradient-to-r from-transparent via-(--main-color)/30 to-transparent pointer-events-none" />
                        
                        <div className="p-10 border-b border-white/5 flex items-center justify-between bg-white/[0.02]">
                            <div className="flex flex-col gap-3">
                                <h3 className="text-2xl font-black uppercase tracking-[0.5em] text-(--main-color) italic">{tr("Nesting Protocol")}</h3>
                                <p className="text-[10px] font-black text-white/30 uppercase tracking-[0.3em] font-mono">{tr("Assign")} {nestingUnit.id.slice(0, 8).toUpperCase()} to logical container</p>
                            </div>
                            <button onClick={() => setNestingUnit(null)} className="p-3 text-white/20 hover:text-white transition-all hover:scale-125 cursor-pointer">
                                <X size={28} strokeWidth={1} />
                            </button>
                        </div>
                        
                        <div className="flex-1 overflow-y-auto no-scrollbar p-10 max-h-[60vh]">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                                {crates.filter(c => (c.status !== 'Packed' || (c.type !== 'cardboard')) && (c.type === 'crate' || c.type === 'pallet') && c.id !== nestingUnit.id && !c.parent_id).map(dest => (
                                    <button
                                        key={dest.id}
                                        onClick={() => handleNestUnit(nestingUnit.id, dest.id)}
                                        disabled={isSavingNest}
                                        className="flex flex-col items-start gap-6 p-8 bg-white/[0.02] border border-white/5 hover:border-(--main-color)/50 hover:bg-white/[0.05] transition-all text-left group cursor-pointer relative overflow-hidden rounded-3xl"
                                    >
                                        <div className="absolute inset-0 bg-gradient-to-br from-(--main-color)/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                                        
                                        <div className="flex items-center justify-between w-full relative z-10">
                                            <div className="flex items-center gap-1">
                                                {(() => {
                                                    const { date, vendors: vList, seqNumber, is826, sequence } = getDynamicCrateIdComponents(dest, crates, allInventory);
                                                    if (!date && !sequence) return (
                                                        <span className="text-[10px] font-mono font-black text-white/40 uppercase tracking-widest">{dest.id.slice(0, 8).toUpperCase()}</span>
                                                    );
                                                    return (
                                                        <div className="wh-id-strip">
                                                            {date && <span className="wh-id-date">{date}</span>}
                                                            {vList.map((v) => {
                                                                const bg = vendors[v as keyof typeof vendors]?.color || '#555555';
                                                                return (
                                                                    <span
                                                                        key={v}
                                                                        className="wh-id-vendor"
                                                                        style={{ backgroundColor: bg, color: contrastInk(bg) }}
                                                                    >
                                                                        {v}
                                                                    </span>
                                                                );
                                                            })}
                                                            {seqNumber > 0 && <span className="wh-id-seq">{seqNumber}</span>}
                                                            {is826 && <span className="wh-id-era--826">-826</span>}
                                                        </div>
                                                    );
                                                })()}
                                            </div>
                                            <div className={`w-2 h-2 ${dest.status === 'Partial' ? 'bg-amber-400' : dest.status === 'Packed' ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <span className="text-lg font-black text-white tracking-tighter uppercase">{dest.width_cm}×{dest.length_cm}×{dest.height_cm}</span>
                                            <span className="text-[9px] font-black text-white/20 uppercase tracking-[0.3em]">{dest.type} · {el(dest.status)}</span>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="p-8 border-t border-white/5 bg-white/[0.02] flex items-center justify-center">
                            <p className="text-[10px] font-black text-white/10 uppercase tracking-widest">{tr("Nesting packed boxes maintains their inventory and status within the parent unit")}</p>
                        </div>
                    </div>
                </div>
            )}

            {isModalOpen && (
                <CrateCreationModal
                    isOpen={isModalOpen}
                    onClose={() => setIsModalOpen(false)}
                    onRefresh={handleRefresh}
                />
            )}
            
            {editingCrate && (
                <CrateEditPanel 
                    crate={editingCrate}
                    allCrates={crates}
                    allInventory={allInventory}
                    onClose={() => setEditingCrate(null)}
                    onSave={handleSaveCrate}
                    onDeleteGroup={handleDeleteCratesGroup}
                />
            )}

            {showWarehouseExportWizard && (
                <ExportCratesWizard 
                    selectedCrates={crates.filter(c => warehouseSelectedIds.has(c.id))}
                    allCrates={crates}
                    allInventory={allInventory}
                    onClose={() => setShowWarehouseExportWizard(false)}
                />
            )}

            <style>{`
                .custom-scrollbar::-webkit-scrollbar { width: 4px; }
                .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
                .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.05); }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: var(--main-color, #F97316); }
            `}</style>
        </div>
    );
};
