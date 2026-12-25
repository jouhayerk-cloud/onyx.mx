import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft,
    BookOpen,
    CalendarRange,
    Check,
    ChevronRight,
    Columns2,
    Columns3,
    Download,
    FileText,
    Grid2x2,
    Layers,
    LayoutDashboard,
    LayoutGrid,
    Loader2,
    Package,
    Printer,
    ShieldCheck,
    Sparkles,
    View,
    X
} from 'lucide-react';
import { tr } from '../lib/i18n';
import './exportWizard.css';

export interface ExportConfig {
    title: string;
    method: 'grid' | 'single' | 'list' | 'compact' | 'compactGrid' | 'largeColor' | 'ribbonCanoe' | 'letterCanoe' | 'flatRibbon' | 'crateCatalog' | 'boxSetLabels' | 'cylinderLabelsSmall' | 'season' | 'arCards';
    /** Season Catalog cover subtitle, e.g. "Catalog 1" (title is e.g. "Winter 2026"). */
    subtitle?: string;
    includeImages: boolean;
    includeSummary: boolean;
    notes: string;
    bruteWeight?: string;
    branding?: 'MultiBrand' | 'ArtOfDecor' | 'RareEarth';
    /** Box Set Labels: one "TAG: 9,9,7" line per set, pieces in each box. */
    boxCounts?: string;
}

export interface ExportWizardProps {
    isOpen: boolean;
    onClose: () => void;
    onStart: (config: ExportConfig) => void;
    progress: number;
    status: string;
    moduleName: string;
    showBruteWeight?: boolean;
    initialBruteWeight?: string;
    initialNotes?: string;
    defaultMethod?: ExportConfig['method'];
    pdfBlobUrl?: string | null;
    /** Default per-box counts for the Box Set Labels format, one "TAG: 9,9,7" line per selected set. */
    initialBoxCounts?: string;
    /** Offers the AR Cards format. Only for a caller that builds it. */
    arCards?: boolean;
}

type FormatCategory = 'all' | 'catalog' | 'labels' | 'canoe' | 'crate';
type GridDensity = 'auto' | '2' | '3' | '4';

interface ExportFormatSpec {
    id: ExportConfig['method'];
    category: Exclude<FormatCategory, 'all'>;
    name: string;
    subtitle: string;
    paper: string;
    orientation: string;
    density: string;
    visuals: string;
    financials: string;
    icon: React.ComponentType<any>;
}

const EXPORT_FORMATS: ExportFormatSpec[] = [
    {
        id: 'grid',
        category: 'catalog',
        name: 'Catalog Grid',
        subtitle: 'Clean-room photography grid with specs and pricing per sheet.',
        paper: 'Landscape A4',
        orientation: 'Horizontal',
        density: '4 / Page',
        visuals: 'Clean Room Photos',
        financials: 'Retail + Codes',
        icon: LayoutGrid
    },
    {
        id: 'single',
        category: 'catalog',
        name: 'Per Image',
        subtitle: 'Full-sheet architectural focus with 3D axo corner and specs.',
        paper: 'Portrait A4',
        orientation: 'Vertical',
        density: '1 / Page',
        visuals: 'Hero Photo + Axo',
        financials: 'Retail + Codes',
        icon: FileText
    },
    {
        id: 'season',
        category: 'catalog',
        name: 'Season Catalog',
        subtitle: 'Cover with Type figures and stone strip, every clean room photo, sorted by Type and color.',
        paper: 'Landscape A4',
        orientation: 'Horizontal',
        density: '1 / Page',
        visuals: 'All Clean Room Photos',
        financials: 'Retail + Codes',
        icon: CalendarRange
    },
    {
        id: 'arCards',
        category: 'catalog',
        name: 'AR Cards',
        subtitle: 'Cards to cut out: the QR code opens the piece in 3D and AR. AR ready pieces only.',
        paper: 'Landscape A4',
        orientation: 'Horizontal',
        density: '6 / Page',
        visuals: 'Stone Frame + QR + Axo',
        financials: 'Retail + Codes',
        icon: View
    },
    {
        id: 'compact',
        category: 'labels',
        name: 'Ribbon Labels',
        subtitle: '7 horizontal packing ribbons with cutouts, axo, QR and barcode.',
        paper: 'Portrait A4',
        orientation: 'Vertical',
        density: '7 / Page',
        visuals: 'Cutouts + Axo',
        financials: 'Codes + Retail',
        icon: Layers
    },
    {
        id: 'compactGrid',
        category: 'labels',
        name: 'Color Labels',
        subtitle: '6-panel landscape packing cards with stone color swatches.',
        paper: 'Landscape A4',
        orientation: 'Horizontal',
        density: '6 / Page',
        visuals: 'Cutout + Stone Band',
        financials: 'Codes + Retail',
        icon: LayoutDashboard
    },
    {
        id: 'largeColor',
        category: 'labels',
        name: 'Large Color',
        subtitle: 'Portrait 4-card label layout with oversized PNG cutouts.',
        paper: 'Portrait A4',
        orientation: 'Vertical',
        density: '4 / Page',
        visuals: 'Large PNG + Axo',
        financials: 'Codes + Retail',
        icon: LayoutDashboard
    },
    {
        id: 'ribbonCanoe',
        category: 'canoe',
        name: 'Ribbon Canoe',
        subtitle: '3 canoe viewing angles stretched across wide Letter bands.',
        paper: 'Landscape Letter',
        orientation: 'Horizontal',
        density: '2 / Page',
        visuals: '3-Angle Cutouts + Axo',
        financials: 'Barcode + Codes',
        icon: Layers
    },
    {
        id: 'letterCanoe',
        category: 'canoe',
        name: 'Letter Canoe',
        subtitle: 'High-legibility portrait sheet with hero canoe & side angles.',
        paper: 'Portrait Letter',
        orientation: 'Vertical',
        density: '2 / Page',
        visuals: '3-Angle PNG + Axo',
        financials: 'Large Type + Codes',
        icon: LayoutDashboard
    },
    {
        id: 'flatRibbon',
        category: 'canoe',
        name: 'Flat Ribbon',
        subtitle: '7 dense flat canoe strips combining 3 angles, stone band & scan.',
        paper: 'Portrait A4',
        orientation: 'Vertical',
        density: '7 / Page',
        visuals: '3 Angles + Axo',
        financials: 'Codes + Retail',
        icon: Layers
    },
    {
        id: 'crateCatalog',
        category: 'crate',
        name: 'Crate Catalog',
        subtitle: 'Hairline axo summary + PNG cutouts manifest. Zero financial data.',
        paper: 'Portrait A4/Letter',
        orientation: 'Vertical',
        density: 'Axo Grid + 5 / Page',
        visuals: 'PNG Cutout + 3D Axo',
        financials: 'No Financial Data',
        icon: BookOpen
    },
    {
        id: 'boxSetLabels',
        category: 'labels',
        name: 'Box Set Labels',
        subtitle: 'One full-page label per box: box PNG cutout, pieces in the box, set total, barcode + QR.',
        paper: 'Landscape A4',
        orientation: 'Horizontal',
        density: '1 Box / Page',
        visuals: 'PNG Cutout per Box',
        financials: 'No Financial Data',
        icon: Package
    },
    {
        id: 'cylinderLabelsSmall',
        category: 'labels',
        name: 'Cylinder Labels Small',
        subtitle: 'Box set labels at half a page: two labels per A4 sheet, cut on the dashed line.',
        paper: 'Portrait A4',
        orientation: 'Vertical',
        density: '2 Boxes / Page',
        visuals: 'PNG Cutout per Box',
        financials: 'No Financial Data',
        icon: Package
    }
];

/**
 * Miniature architectural wireframe skeleton showing each export layout structure.
 */
const FormatSkeleton: React.FC<{ method: ExportConfig['method']; large?: boolean }> = ({ method, large = false }) => {
    const stroke = 'var(--ew-paper-stroke)';
    const paper = 'var(--ew-paper-bg)';
    const ink = 'var(--ew-paper-ink)';
    const soft = 'var(--ew-paper-soft)';
    const accent = 'var(--ew-accent)';

    const sheetClass = large ? 'h-[120px] w-auto max-w-full' : 'h-[86px] w-auto max-w-full';

    if (method === 'grid') {
        return (
            <svg viewBox="0 0 140 98" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="134" height="92" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                <rect x="10" y="9" width="52" height="5" rx="1.5" fill={ink} opacity="0.72" />
                <rect x="106" y="9" width="24" height="5" rx="1.5" fill={accent} opacity="0.55" />
                {[0, 1].map(row =>
                    [0, 1].map(col => {
                        const x = 10 + col * 62;
                        const y = 20 + row * 36;
                        return (
                            <g key={`${row}-${col}`}>
                                <rect x={x} y={y} width="58" height="31" rx="2.5" fill={soft} stroke={stroke} strokeWidth="0.8" />
                                <circle cx={x + 15} cy={y + 13} r="6.5" fill={accent} opacity="0.35" />
                                <rect x={x + 26} y={y + 7} width="26" height="3.2" rx="1" fill={ink} opacity="0.6" />
                                <rect x={x + 26} y={y + 13} width="20" height="2.4" rx="1" fill={ink} opacity="0.32" />
                                <rect x={x + 6} y={y + 23} width="46" height="3" rx="1" fill={ink} opacity="0.22" />
                            </g>
                        );
                    })
                )}
            </svg>
        );
    }

    if (method === 'single') {
        return (
            <svg viewBox="0 0 98 134" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="92" height="128" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                <rect x="10" y="10" width="46" height="5" rx="1.5" fill={ink} opacity="0.75" />
                <rect x="66" y="10" width="22" height="18" rx="2" fill={soft} stroke={accent} strokeWidth="0.9" />
                <rect x="10" y="34" width="78" height="58" rx="3" fill={soft} stroke={stroke} strokeWidth="0.9" />
                <polygon points="49,47 64,56 64,74 49,83 34,74 34,56" fill={accent} opacity="0.28" stroke={accent} strokeWidth="1" />
                <rect x="10" y="99" width="52" height="4" rx="1.5" fill={ink} opacity="0.68" />
                <rect x="10" y="107" width="78" height="3" rx="1" fill={ink} opacity="0.28" />
                <rect x="10" y="114" width="38" height="5" rx="1.5" fill={accent} opacity="0.55" />
                <rect x="62" y="112" width="26" height="9" rx="1.5" fill={ink} opacity="0.45" />
            </svg>
        );
    }

    if (method === 'season') {
        const strip = ['#E8DCC4', '#C9A36B', '#8B6B4A', '#F2EEE6', '#B7C4B0', '#6E5A4B', '#D9C7A7', '#A68A64', '#EFE6D4'];
        return (
            <svg viewBox="0 0 140 98" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="134" height="92" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {strip.map((c, i) => (
                    <rect key={i} x={3 + i * (134 / strip.length)} y="76" width={134 / strip.length + 0.1} height="19" fill={c} />
                ))}
                <rect x="10" y="10" width="52" height="7" rx="1.5" fill={ink} opacity="0.78" />
                <rect x="10" y="21" width="30" height="4" rx="1.2" fill={ink} opacity="0.34" />
                {[0, 1, 2, 3, 4].map(col => {
                    const x = 14 + col * 24;
                    const y = 38;
                    return (
                        <g key={col}>
                            <polygon points={`${x + 9},${y} ${x + 17},${y + 4} ${x + 17},${y + 12} ${x + 9},${y + 16} ${x + 1},${y + 12} ${x + 1},${y + 4}`} fill="none" stroke={accent} strokeWidth="0.9" />
                            <rect x={x + 6} y={y + 20} width="6" height="2.6" rx="1" fill={ink} opacity="0.55" />
                        </g>
                    );
                })}
            </svg>
        );
    }

    if (method === 'arCards') {
        return (
            <svg viewBox="0 0 140 98" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="134" height="92" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {[0, 1, 2, 3, 4, 5].map(i => {
                    const x = 17 + (i % 3) * 36;
                    const y = 7.5 + Math.floor(i / 3) * 42;
                    return (
                        <g key={i}>
                            <rect x={x + 1.5} y={y + 1.5} width="31" height="38" fill={paper} stroke={accent} strokeWidth="3" opacity="0.55" />
                            <rect x={x + 9} y={y + 6} width="16" height="2.4" rx="1" fill={ink} opacity="0.62" />
                            <rect x={x + 9} y={y + 11} width="16" height="16" rx="1.5" fill={ink} opacity="0.5" />
                            <circle cx={x + 17} cy={y + 19} r="3" fill={paper} />
                            <rect x={x + 9} y={y + 30} width="16" height="3" fill={ink} opacity="0.62" />
                        </g>
                    );
                })}
            </svg>
        );
    }

    if (method === 'compact') {
        return (
            <svg viewBox="0 0 98 134" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="92" height="128" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {Array.from({ length: 7 }).map((_, i) => {
                    const y = 9 + i * 16.8;
                    return (
                        <g key={i}>
                            <rect x="9" y={y} width="80" height="14" rx="2" fill={soft} stroke={stroke} strokeWidth="0.7" />
                            <rect x="9" y={y} width="2.4" height="14" rx="1" fill={accent} />
                            <rect x="14" y={y + 2.2} width="10" height="9.6" rx="1.2" fill={paper} stroke={stroke} strokeWidth="0.6" />
                            <rect x="27" y={y + 2.5} width="32" height="2.4" rx="1" fill={accent} opacity="0.65" />
                            <rect x="27" y={y + 6.5} width="30" height="2.2" rx="1" fill={ink} opacity="0.55" />
                            <rect x="27" y={y + 10} width="20" height="2" rx="1" fill={ink} opacity="0.28" />
                            <rect x="65" y={y + 2.5} width="21" height="9" rx="1" fill={ink} opacity="0.45" />
                        </g>
                    );
                })}
            </svg>
        );
    }

    if (method === 'compactGrid') {
        return (
            <svg viewBox="0 0 140 98" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="134" height="92" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {[0, 1].map(row =>
                    [0, 1, 2].map(col => {
                        const x = 9 + col * 42;
                        const y = 10 + row * 40;
                        return (
                            <g key={`${row}-${col}`}>
                                <rect x={x} y={y} width="38" height="36" rx="2.5" fill={soft} stroke={stroke} strokeWidth="0.8" />
                                <rect x={x + 2.5} y={y + 2.5} width="33" height="3.2" rx="1" fill={accent} opacity="0.75" />
                                <rect x={x + 2.5} y={y + 8} width="15" height="15" rx="1.5" fill={paper} stroke={stroke} strokeWidth="0.6" />
                                <rect x={x + 20} y={y + 8} width="15" height="15" rx="1.5" fill={paper} stroke={accent} strokeWidth="0.7" />
                                <rect x={x + 2.5} y={y + 26} width="21" height="3" rx="1" fill={ink} opacity="0.58" />
                                <rect x={x + 2.5} y={y + 30.5} width="33" height="2.6" rx="1" fill={ink} opacity="0.28" />
                            </g>
                        );
                    })
                )}
            </svg>
        );
    }

    if (method === 'largeColor') {
        return (
            <svg viewBox="0 0 98 134" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="92" height="128" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {[0, 1].map(row =>
                    [0, 1].map(col => {
                        const x = 9 + col * 41;
                        const y = 10 + row * 59;
                        return (
                            <g key={`${row}-${col}`}>
                                <rect x={x} y={y} width="39" height="55" rx="2.5" fill={soft} stroke={stroke} strokeWidth="0.8" />
                                <rect x={x + 2.5} y={y + 2.5} width="34" height="4" rx="1" fill={accent} opacity="0.82" />
                                <rect x={x + 2.5} y={y + 9} width="34" height="26" rx="2" fill={paper} stroke={stroke} strokeWidth="0.6" />
                                <rect x={x + 2.5} y={y + 38} width="11" height="11" rx="1.5" fill={paper} stroke={accent} strokeWidth="0.7" />
                                <rect x={x + 16} y={y + 38.5} width="20" height="3" rx="1" fill={ink} opacity="0.62" />
                                <rect x={x + 16} y={y + 44} width="16" height="2.6" rx="1" fill={ink} opacity="0.32" />
                            </g>
                        );
                    })
                )}
            </svg>
        );
    }

    if (method === 'ribbonCanoe') {
        return (
            <svg viewBox="0 0 140 106" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="134" height="100" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {[0, 1].map(row => {
                    const y = 10 + row * 45;
                    return (
                        <g key={row}>
                            <rect x="9" y={y} width="122" height="40" rx="2.5" fill={soft} stroke={stroke} strokeWidth="0.8" />
                            <rect x="9" y={y} width="3" height="40" rx="1" fill={accent} />
                            {[0, 1, 2].map(a => (
                                <rect key={a} x={15 + a * 26} y={y + 5} width="23" height="14" rx="2" fill={paper} stroke={stroke} strokeWidth="0.6" />
                            ))}
                            <rect x="95" y={y + 5} width="15" height="15" rx="1.5" fill={paper} stroke={accent} strokeWidth="0.8" />
                            <rect x="113" y={y + 5} width="14" height="15" rx="1.5" fill={ink} opacity="0.45" />
                            <rect x="15" y={y + 24} width="76" height="4" rx="1" fill={ink} opacity="0.62" />
                            <rect x="15" y={y + 31} width="54" height="3" rx="1" fill={ink} opacity="0.3" />
                        </g>
                    );
                })}
            </svg>
        );
    }

    if (method === 'letterCanoe') {
        return (
            <svg viewBox="0 0 98 128" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="92" height="122" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {[0, 1].map(row => {
                    const y = 10 + row * 56;
                    return (
                        <g key={row}>
                            <rect x="9" y={y} width="80" height="51" rx="2.5" fill={soft} stroke={stroke} strokeWidth="0.8" />
                            <rect x="13" y={y + 4} width="72" height="18" rx="2" fill={paper} stroke={stroke} strokeWidth="0.6" />
                            <rect x="13" y={y + 25} width="28" height="11" rx="1.5" fill={paper} stroke={stroke} strokeWidth="0.6" />
                            <rect x="44" y={y + 25} width="24" height="11" rx="1.5" fill={paper} stroke={stroke} strokeWidth="0.6" />
                            <rect x="71" y={y + 25} width="14" height="11" rx="1.5" fill={paper} stroke={accent} strokeWidth="0.7" />
                            <rect x="13" y={y + 40} width="48" height="4" rx="1" fill={ink} opacity="0.68" />
                            <rect x="65" y={y + 39.5} width="20" height="6" rx="1" fill={ink} opacity="0.45" />
                        </g>
                    );
                })}
            </svg>
        );
    }

    if (method === 'flatRibbon') {
        return (
            <svg viewBox="0 0 98 134" className={sheetClass} aria-hidden="true">
                <rect x="3" y="3" width="92" height="128" rx="4" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {Array.from({ length: 7 }).map((_, i) => {
                    const y = 9 + i * 16.8;
                    return (
                        <g key={i}>
                            <rect x="9" y={y} width="80" height="14" rx="2" fill={soft} stroke={stroke} strokeWidth="0.7" />
                            <rect x="11" y={y + 2.5} width="11" height="9" rx="1" fill={paper} stroke={stroke} strokeWidth="0.5" />
                            <rect x="23.5" y={y + 2.5} width="11" height="9" rx="1" fill={paper} stroke={stroke} strokeWidth="0.5" />
                            <rect x="36" y={y + 2.5} width="11" height="9" rx="1" fill={paper} stroke={stroke} strokeWidth="0.5" />
                            <rect x="49.5" y={y + 2.5} width="9" height="9" rx="1" fill={paper} stroke={accent} strokeWidth="0.7" />
                            <rect x="61" y={y + 3} width="25" height="3" rx="1" fill={ink} opacity="0.58" />
                            <rect x="61" y={y + 8} width="18" height="2.6" rx="1" fill={accent} opacity="0.65" />
                        </g>
                    );
                })}
            </svg>
        );
    }

    if (method === 'cylinderLabelsSmall') {
        return (
            <svg viewBox="0 0 140 98" className={sheetClass} aria-hidden="true">
                <rect x="38" y="3" width="64" height="92" rx="3" fill={paper} stroke={stroke} strokeWidth="1.2" />
                <line x1="38" y1="49" x2="102" y2="49" stroke={stroke} strokeWidth="0.8" strokeDasharray="2 2" />
                {[8, 54].map(y => (
                    <g key={y}>
                        <rect x="43" y={y} width="24" height="3" rx="1" fill={accent} opacity="0.8" />
                        {[0, 1, 2].map(i => <rect key={i} x={43 + i * 8} y={y + 6} width="6.5" height="28" rx="1.5" fill={accent} opacity="0.5" />)}
                        <rect x="72" y={y} width="17" height="6" fill={ink} opacity="0.8" />
                        <rect x="91" y={y} width="7" height="7" rx="1" fill={ink} opacity="0.8" />
                        <text x="72" y={y + 18} fontSize="9" fontWeight="700" fill={ink}>1</text>
                        <rect x="72" y={y + 22} width="26" height="2.5" rx="1" fill={ink} opacity="0.72" />
                        <rect x="72" y={y + 28} width="20" height="5" rx="1" fill={soft} />
                    </g>
                ))}
            </svg>
        );
    }

    if (method === 'boxSetLabels') {
        return (
            <svg viewBox="0 0 140 98" className={sheetClass} aria-hidden="true">
                <rect x="3" y="10" width="134" height="78" rx="3.5" fill={paper} stroke={stroke} strokeWidth="1.2" />
                {[0, 1, 2].map(i => <rect key={i} x={12 + i * 13} y="20" width="10" height="28" rx="2" fill={accent} opacity="0.5" />)}
                {[0, 1, 2].map(i => <rect key={`b${i}`} x={12 + i * 13} y="51" width="10" height="28" rx="2" fill={accent} opacity="0.5" />)}
                <line x1="58" y1="16" x2="58" y2="82" stroke={stroke} strokeWidth="0.8" />
                <text x="64" y="36" fontSize="18" fontWeight="700" fill={ink}>3</text>
                <text x="75" y="36" fontSize="8" fill={ink} opacity="0.5">/ 7</text>
                <text x="98" y="28" fontSize="10" fontWeight="700" fill={ink}>9</text>
                <rect x="106" y="22" width="22" height="3" rx="1" fill={ink} opacity="0.55" />
                <rect x="64" y="44" width="64" height="3.5" rx="1" fill={ink} opacity="0.72" />
                <rect x="64" y="52" width="64" height="8" rx="1" fill={soft} />
                <rect x="64" y="70" width="40" height="9" fill={ink} opacity="0.8" />
                <rect x="118" y="69" width="10" height="10" rx="1" fill={ink} opacity="0.8" />
            </svg>
        );
    }

    // crateCatalog: Dual spread — Hairline Axo Summary Sheet + Axo/Cutouts Manifest Sheet
    return (
        <svg viewBox="0 0 148 104" className={sheetClass} aria-hidden="true">
            <rect x="3" y="4" width="68" height="96" rx="3.5" fill={paper} stroke={stroke} strokeWidth="1.1" />
            <rect x="8" y="9" width="34" height="10" rx="1.5" fill={soft} stroke={stroke} strokeWidth="0.6" />
            <polygon points="56,9 64,13 64,21 56,25 48,21 48,13" fill="none" stroke={accent} strokeWidth="1.1" />
            <rect x="8" y="23" width="58" height="7" rx="1.2" fill={soft} />
            {[0, 1].map(r =>
                [0, 1].map(c => (
                    <g key={`axo-${r}-${c}`}>
                        <rect
                            x={8 + c * 30}
                            y={34 + r * 30}
                            width="28"
                            height="28"
                            rx="1.5"
                            fill={paper}
                            stroke={stroke}
                            strokeWidth="0.7"
                        />
                        <polygon
                            points={`${22 + c * 30},${39 + r * 30} ${29 + c * 30},${43 + r * 30} ${29 + c * 30},${51 + r * 30} ${22 + c * 30},${55 + r * 30} ${15 + c * 30},${51 + r * 30} ${15 + c * 30},${43 + r * 30}`}
                            fill={accent}
                            opacity="0.22"
                            stroke={accent}
                            strokeWidth="0.9"
                        />
                        <rect x={12 + c * 30} y={57 + r * 30} width="20" height="2.4" rx="1" fill={ink} opacity="0.55" />
                    </g>
                ))
            )}

            <rect x="77" y="4" width="68" height="96" rx="3.5" fill={paper} stroke={stroke} strokeWidth="1.1" />
            <rect x="82" y="9" width="58" height="7" rx="1.2" fill={soft} stroke={stroke} strokeWidth="0.6" />
            {[0, 1, 2].map(i => {
                const y = 20 + i * 25;
                return (
                    <g key={`man-${i}`}>
                        <rect x="82" y={y} width="58" height="21.5" rx="1.8" fill={soft} stroke={stroke} strokeWidth="0.7" />
                        <rect x="82" y={y} width="2" height="21.5" rx="0.8" fill={accent} />
                        <rect x="86" y={y + 3} width="14" height="15.5" rx="1.2" fill={paper} stroke={stroke} strokeWidth="0.6" />
                        <rect x="102" y={y + 3} width="14" height="15.5" rx="1.2" fill={paper} stroke={accent} strokeWidth="0.7" />
                        <rect x="119" y={y + 3.5} width="14" height="3" rx="1" fill={ink} opacity="0.62" />
                        <rect x="119" y={y + 8.5} width="18" height="2.4" rx="1" fill={accent} opacity="0.65" />
                        <rect x="119" y={y + 13} width="12" height="5" rx="1" fill={ink} opacity="0.4" />
                    </g>
                );
            })}
        </svg>
    );
};

export const ExportWizard: React.FC<ExportWizardProps> = ({
    isOpen,
    onClose,
    onStart,
    progress,
    status,
    moduleName,
    showBruteWeight = false,
    initialBruteWeight = '',
    initialNotes = '',
    defaultMethod,
    pdfBlobUrl = null,
    initialBoxCounts = '',
    arCards = false
}) => {
    const [step, setStep] = useState<'config' | 'progress' | 'complete'>('config');
    const [categoryFilter, setCategoryFilter] = useState<FormatCategory>('all');
    const [gridDensity, setGridDensity] = useState<GridDensity>('auto');
    const iframeRef = useRef<HTMLIFrameElement | null>(null);

    const [config, setConfig] = useState<ExportConfig>({
        title: moduleName.toLowerCase().includes('catalog')
            ? (moduleName.toLowerCase() === 'catalog' ? 'Onyx Collection' : moduleName)
            : `${moduleName} Catalog`,
        method: defaultMethod || 'grid',
        includeImages: true,
        includeSummary: true,
        notes: initialNotes,
        bruteWeight: initialBruteWeight,
        branding: 'MultiBrand',
        boxCounts: initialBoxCounts
    });

    useEffect(() => {
        if (isOpen) {
            setStep('config');
            setCategoryFilter('all');
            setConfig(prev => ({
                ...prev,
                title: moduleName.toLowerCase().includes('catalog')
                    ? (moduleName.toLowerCase() === 'catalog' ? 'Onyx Collection' : moduleName)
                    : `${moduleName} Catalog`,
                method: defaultMethod || prev.method,
                notes: initialNotes,
                bruteWeight: initialBruteWeight,
                boxCounts: initialBoxCounts
            }));
        }
    }, [isOpen, moduleName, initialBruteWeight, initialNotes, defaultMethod, initialBoxCounts]);

    useEffect(() => {
        if (progress === 100 || pdfBlobUrl) {
            const t = setTimeout(() => setStep('complete'), 350);
            return () => clearTimeout(t);
        }
    }, [progress, pdfBlobUrl]);

    const visibleFormats = useMemo(() => {
        const formats = arCards ? EXPORT_FORMATS : EXPORT_FORMATS.filter(f => f.id !== 'arCards');
        if (categoryFilter === 'all') return formats;
        return formats.filter(f => f.category === categoryFilter);
    }, [categoryFilter, arCards]);

    const activeFormat = useMemo(
        () => EXPORT_FORMATS.find(f => f.id === config.method) || EXPORT_FORMATS[0],
        [config.method]
    );

    if (!isOpen) return null;

    const handleStart = () => {
        setStep('progress');
        onStart(config);
    };

    const handleDownload = () => {
        if (!pdfBlobUrl) return;
        const a = document.createElement('a');
        a.href = pdfBlobUrl;
        const safeName = (config.title || 'Onyx_Catalog').replace(/[^a-zA-Z0-9_-]/g, '_');
        a.download = `${safeName}_${new Date().toISOString().slice(0, 10)}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    };

    const handlePrint = () => {
        if (!pdfBlobUrl) return;
        try {
            const win = iframeRef.current?.contentWindow;
            if (win) {
                win.focus();
                win.print();
                return;
            }
        } catch {
            // Fallback to opening PDF tab when embedded print is blocked
        }
        window.open(pdfBlobUrl, '_blank', 'noopener,noreferrer');
    };

    const showBruteInput = showBruteWeight || config.method === 'crateCatalog';
    const baseUrl = (import.meta as any).env?.BASE_URL || '/';

    return createPortal(
        <div className="ui-root ew-root ew-overlay animate-in fade-in duration-200" onClick={() => step !== 'progress' && onClose()}>
            <div className="ew-shell" onClick={e => e.stopPropagation()}>
                {/* Top Studio Command Bar */}
                <header className="ew-header">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="ew-brand-group" role="group" aria-label={tr("Document Branding")}>
                            {([
                                ['MultiBrand', 'REG_Logo.png', 'All Brands'],
                                ['ArtOfDecor', 'ArtOfDecorLogo.png', 'Art of Decor'],
                                ['RareEarth', 'OnyxLogo.png', 'Onyx-mx']
                            ] as const).map(([brandId, logoFile, label]) => (
                                <button
                                    key={brandId}
                                    type="button"
                                    onClick={() => setConfig({ ...config, branding: brandId })}
                                    className={`ew-brand-pill ${config.branding === brandId ? 'is-active' : ''}`}
                                    title={label}
                                >
                                    <img
                                        src={`${baseUrl}${logoFile}`}
                                        alt={label}
                                        className="h-4 max-w-[54px] object-contain"
                                    />
                                    <span className="hidden sm:inline">{label}</span>
                                </button>
                            ))}
                        </div>

                        <span className="ew-pill ew-pill--accent uppercase">
                            {moduleName}
                        </span>
                    </div>

                    {step === 'config' && (
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="ew-cat-group" role="tablist" aria-label={tr("Layout Format")}>
                                {([
                                    ['all', 'All'],
                                    ['catalog', 'Catalog'],
                                    ['labels', 'Labels'],
                                    ['canoe', 'Canoes'],
                                    ['crate', 'Crates']
                                ] as const).map(([cat, label]) => (
                                    <button
                                        key={cat}
                                        type="button"
                                        role="tab"
                                        aria-selected={categoryFilter === cat}
                                        onClick={() => setCategoryFilter(cat)}
                                        className={`ew-seg-btn ${categoryFilter === cat ? 'is-active' : ''}`}
                                    >
                                        <span>{tr(label)}</span>
                                    </button>
                                ))}
                            </div>

                            <div className="ew-density-group hidden sm:inline-flex" role="group" aria-label={tr("Grid Density")}>
                                {([
                                    ['auto', LayoutGrid, 'Auto'],
                                    ['2', Columns2, '2 Col'],
                                    ['3', Columns3, '3 Col'],
                                    ['4', Grid2x2, '4 Col']
                                ] as const).map(([density, Icon, label]) => (
                                    <button
                                        key={density}
                                        type="button"
                                        onClick={() => setGridDensity(density)}
                                        className={`ew-seg-btn ${density === '4' ? 'hidden xl:inline-flex' : ''} ${gridDensity === density ? 'is-active' : ''}`}
                                        title={label}
                                        aria-label={label}
                                    >
                                        <Icon size={13} />
                                        <span className="hidden md:inline">{label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="flex items-center gap-2">
                        {step === 'complete' && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setStep('config')}
                                    className="ew-secondary-btn"
                                >
                                    <ArrowLeft size={14} />
                                    <span>{tr("Reconfigure")}</span>
                                </button>
                                {pdfBlobUrl && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={handlePrint}
                                            className="ew-secondary-btn"
                                        >
                                            <Printer size={14} />
                                            <span>{tr("Print")}</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleDownload}
                                            className="ew-cta-btn"
                                            style={{ minHeight: '36px', padding: '0 16px', fontSize: '11px' }}
                                        >
                                            <Download size={14} />
                                            <span>{tr("Download PDF")}</span>
                                        </button>
                                    </>
                                )}
                            </>
                        )}

                        {step !== 'progress' && (
                            <button
                                type="button"
                                onClick={onClose}
                                className="ew-close-btn"
                                aria-label={tr("Close")}
                                title={tr("Close")}
                            >
                                <X size={17} />
                            </button>
                        )}
                    </div>
                </header>

                {/* Main Content Body */}
                {step === 'config' && (
                    <>
                        <div className="ew-body">
                            {/* Left: Dynamic Responsive Skeleton Format Matrix */}
                            <div className="ew-grid-pane custom-scrollbar">
                                <div className="flex items-center justify-between gap-2 mb-3">
                                    <span className="text-[10.5px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ew-muted)' }}>
                                        {tr("Layout Format")} · {visibleFormats.length} {tr("Formats")}
                                    </span>
                                    <span className="text-[11px] font-semibold" style={{ color: 'var(--ew-dim)' }}>
                                        {activeFormat.name} · {activeFormat.paper}
                                    </span>
                                </div>

                                <div className="ew-format-grid" data-density={gridDensity}>
                                    {visibleFormats.map(fmt => {
                                        const Icon = fmt.icon;
                                        const isSelected = config.method === fmt.id;
                                        return (
                                            <button
                                                key={fmt.id}
                                                type="button"
                                                onClick={() => setConfig({ ...config, method: fmt.id })}
                                                className={`ew-format-card ${isSelected ? 'is-selected' : ''}`}
                                            >
                                                <div className="ew-skel-stage">
                                                    <FormatSkeleton method={fmt.id} />
                                                    {isSelected && (
                                                        <span
                                                            className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center"
                                                            style={{
                                                                background: 'var(--ew-cta-bg)',
                                                                color: 'var(--ew-cta-ink)'
                                                            }}
                                                        >
                                                            <Check size={12} strokeWidth={3} />
                                                        </span>
                                                    )}
                                                    {(fmt.id === 'crateCatalog' || fmt.id === 'boxSetLabels' || fmt.id === 'cylinderLabelsSmall') && (
                                                        <span
                                                            className="absolute bottom-1.5 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold"
                                                            style={{
                                                                background: 'color-mix(in srgb, var(--ew-accent) 18%, transparent)',
                                                                border: '1px solid var(--ew-accent-border)',
                                                                color: 'var(--ew-ink)'
                                                            }}
                                                        >
                                                            <ShieldCheck size={10} />
                                                            {tr("No Prices")}
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <Icon size={14} />
                                                        <span className="text-[12.5px] font-extrabold tracking-tight truncate">
                                                            {tr(fmt.name)}
                                                        </span>
                                                    </div>
                                                    <span className="ew-pill ew-pill--accent shrink-0">
                                                        {fmt.density}
                                                    </span>
                                                </div>

                                                <p
                                                    className="text-[11px] leading-snug line-clamp-2"
                                                    style={{ color: 'var(--ew-dim)' }}
                                                >
                                                    {tr(fmt.subtitle)}
                                                </p>

                                                <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
                                                    <span className="ew-pill">{fmt.paper}</span>
                                                    <span className="ew-pill">{fmt.visuals}</span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Right: Data-Dense Specification Inspector & Document Fields */}
                            <aside className="ew-inspector custom-scrollbar">
                                <div className="ew-inspector-preview">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ew-muted)' }}>
                                            {tr("Selected Blueprint")}
                                        </span>
                                        <span className="ew-pill ew-pill--accent">
                                            {activeFormat.orientation}
                                        </span>
                                    </div>

                                    <div className="flex items-center justify-center py-2 px-3 rounded-xl" style={{ background: 'var(--ew-well)', border: '1px solid var(--ew-border)' }}>
                                        <FormatSkeleton method={activeFormat.id} large />
                                    </div>

                                    <div className="ew-spec-grid">
                                        <div className="ew-spec-tile">
                                            <span className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--ew-muted)' }}>{tr("Sheet")}</span>
                                            <span className="text-[11.5px] font-bold">{activeFormat.paper}</span>
                                        </div>
                                        <div className="ew-spec-tile">
                                            <span className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--ew-muted)' }}>{tr("Density")}</span>
                                            <span className="text-[11.5px] font-bold tabular-nums">{activeFormat.density}</span>
                                        </div>
                                        <div className="ew-spec-tile">
                                            <span className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--ew-muted)' }}>{tr("Visuals")}</span>
                                            <span className="text-[11.5px] font-bold truncate">{activeFormat.visuals}</span>
                                        </div>
                                        <div className="ew-spec-tile">
                                            <span className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--ew-muted)' }}>{tr("Pricing")}</span>
                                            <span className="text-[11.5px] font-bold truncate">{activeFormat.financials}</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ew-muted)' }}>
                                        {config.method === 'season' ? tr("Season Title") : tr("Export Title")}
                                    </label>
                                    <input
                                        autoFocus
                                        type="text"
                                        value={config.title}
                                        onChange={e => setConfig({ ...config, title: e.target.value })}
                                        className="ew-input"
                                        placeholder={config.method === 'season' ? 'Winter 2026' : tr("Enter catalog title...")}
                                    />
                                </div>

                                {config.method === 'season' && (
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ew-muted)' }}>
                                            {tr("Subtitle")}
                                        </label>
                                        <input
                                            type="text"
                                            value={config.subtitle || ''}
                                            onChange={e => setConfig({ ...config, subtitle: e.target.value })}
                                            className="ew-input"
                                            placeholder="Catalog 1"
                                        />
                                    </div>
                                )}

                                {showBruteInput && (
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ew-muted)' }}>
                                            {tr("Brute Weight (KG)")}
                                        </label>
                                        <input
                                            type="number"
                                            step="0.1"
                                            value={config.bruteWeight}
                                            onChange={e => setConfig({ ...config, bruteWeight: e.target.value })}
                                            placeholder={tr("Cargo mass...")}
                                            className="ew-input font-mono tabular-nums"
                                        />
                                    </div>
                                )}

                                {(config.method === 'boxSetLabels' || config.method === 'cylinderLabelsSmall') && (
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ew-muted)' }}>
                                            {tr("Pieces per Box")}
                                        </label>
                                        <textarea
                                            value={config.boxCounts || ''}
                                            onChange={e => setConfig({ ...config, boxCounts: e.target.value })}
                                            className="ew-textarea font-mono tabular-nums"
                                            rows={Math.min(8, Math.max(3, (config.boxCounts || '').split('\n').length))}
                                            placeholder="EM82670LO: 9,9,7"
                                            spellCheck={false}
                                        />
                                        <p className="text-[10px]" style={{ color: 'var(--ew-muted)' }}>
                                            {tr("One line per set, one number per box. Each line must add up to the set quantity.")}
                                        </p>
                                    </div>
                                )}

                                {/* The AR cards have no place for notes, photos or a summary. */}
                                {config.method !== 'arCards' && <><div className="space-y-1.5">
                                    <label className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--ew-muted)' }}>
                                        {tr("Manifest Notes")}
                                    </label>
                                    <textarea
                                        value={config.notes}
                                        onChange={e => setConfig({ ...config, notes: e.target.value })}
                                        className="ew-textarea"
                                        placeholder={tr("Optional catalogue notes...")}
                                    />
                                </div>

                                <div className="space-y-2">
                                    <label className="ew-toggle-row">
                                        <input
                                            type="checkbox"
                                            checked={config.includeImages}
                                            onChange={e => setConfig({ ...config, includeImages: e.target.checked })}
                                            className="w-4 h-4 cursor-pointer"
                                            style={{ accentColor: 'var(--ew-accent)' }}
                                        />
                                        <span>{tr("Export Clean Room Images Only")}</span>
                                    </label>

                                    <label className="ew-toggle-row">
                                        <input
                                            type="checkbox"
                                            checked={config.includeSummary}
                                            onChange={e => setConfig({ ...config, includeSummary: e.target.checked })}
                                            className="w-4 h-4 cursor-pointer"
                                            style={{ accentColor: 'var(--ew-accent)' }}
                                        />
                                        <span>{tr("Include Summary")}</span>
                                    </label>
                                </div></>}
                            </aside>
                        </div>

                        {/* Sticky Readable Bottom Footer */}
                        <footer className="ew-footer">
                            <div className="flex flex-wrap items-center gap-2 text-[11.5px]" style={{ color: 'var(--ew-dim)' }}>
                                <span className="font-extrabold" style={{ color: 'var(--ew-ink)' }}>
                                    {tr(activeFormat.name)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{activeFormat.paper}</span>
                                <span aria-hidden="true">·</span>
                                <span>{config.method === 'arCards' ? activeFormat.density : config.includeSummary ? tr("Summary On") : tr("Summary Off")}</span>
                            </div>

                            <button
                                type="button"
                                onClick={handleStart}
                                className="ew-cta-btn w-full sm:w-auto"
                            >
                                <Sparkles size={15} />
                                <span>{tr("Generate PDF Catalog")}</span>
                                <ChevronRight size={16} />
                            </button>
                        </footer>
                    </>
                )}

                {step === 'progress' && (
                    <div className="flex-1 flex flex-col justify-center items-center p-8 gap-6">
                        <div className="relative flex items-center justify-center">
                            <div
                                className="w-28 h-28 rounded-full flex items-center justify-center"
                                style={{
                                    background: 'var(--ew-card-bg-active)',
                                    border: '1px solid var(--ew-accent-border)'
                                }}
                            >
                                <Loader2 size={44} className="animate-spin" style={{ color: 'var(--ew-accent)' }} />
                            </div>
                        </div>

                        <div className="w-full max-w-md space-y-3 text-center">
                            <div className="flex justify-between items-baseline px-1">
                                <span className="text-xs font-extrabold uppercase tracking-[0.2em]" style={{ color: 'var(--ew-accent)' }}>
                                    {tr("Generating Catalog")}
                                </span>
                                <span className="text-3xl font-black font-mono tabular-nums">
                                    {Math.round(progress)}%
                                </span>
                            </div>
                            <div className="h-2.5 w-full rounded-full p-0.5 overflow-hidden" style={{ background: 'var(--ew-well)', border: '1px solid var(--ew-border)' }}>
                                <div
                                    className="h-full rounded-full transition-all duration-300"
                                    style={{ width: `${progress}%`, background: 'var(--ew-cta-bg)' }}
                                />
                            </div>
                            <p className="text-xs font-medium" style={{ color: 'var(--ew-dim)' }}>
                                {status || tr("Warming clean room images and building vector layout...")}
                            </p>
                        </div>
                    </div>
                )}

                {step === 'complete' && (
                    <div className="flex-1 min-h-0 flex flex-col p-3 sm:p-5 gap-3">
                        {pdfBlobUrl ? (
                            <div className="flex-1 min-h-0 rounded-2xl overflow-hidden shadow-2xl" style={{ border: '1px solid var(--ew-border)', background: '#ffffff' }}>
                                <iframe
                                    ref={iframeRef}
                                    src={`${pdfBlobUrl}#toolbar=1&navpanes=0`}
                                    className="w-full h-full border-0"
                                    title={config.title || "Catalog PDF"}
                                />
                            </div>
                        ) : (
                            <div className="flex-1 flex flex-col items-center justify-center py-10 gap-5 text-center">
                                <div
                                    className="w-18 h-18 rounded-full flex items-center justify-center"
                                    style={{
                                        background: 'rgba(16, 185, 129, 0.14)',
                                        border: '1px solid rgba(16, 185, 129, 0.35)'
                                    }}
                                >
                                    <Check size={36} className="text-emerald-400" />
                                </div>
                                <div className="space-y-1">
                                    <h3 className="text-lg font-extrabold tracking-tight">{tr("Catalog Ready")}</h3>
                                    <p className="text-xs" style={{ color: 'var(--ew-dim)' }}>
                                        {tr("The document was compiled and downloaded successfully.")}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="ew-secondary-btn"
                                >
                                    {tr("Dismiss")}
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
};
