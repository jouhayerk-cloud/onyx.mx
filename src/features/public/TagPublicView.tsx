import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { getProductCategoryAndType, normalizeInventoryData, onyxRound } from '../../lib/utils';
import { vendors } from '../../lib/consts';
import { fetchPublicArtifactRecord, getItem3DInfo, PublicArtifactRecord } from '../../lib/artifactUtils';
import { arPreview, isNativeArAvailable } from '../../lib/companionHardware';
import { Model3DModal } from '../../components/Model3DModal';
import {
    getAdvancedAxoDataUrl,
    getItemExtractedColors,
    getItemBandShades,
    exportCatalogPdf,
    ExtractedColorInfo
} from '../../lib/pdfExport';
import { ART_OF_DECOR_LOGO } from '../../lib/artOfDecorLogo';
import { RARE_EARTH_LOGO } from '../../lib/rareEarthLogo';
import {
    ChevronLeft,
    ChevronRight,
    Copy,
    Check,
    Package,
    X,
    Lock,
    ZoomIn,
    ZoomOut,
    FileDown,
    Loader2,
    RotateCw,
    Box,
    View
} from 'lucide-react';
import { tr } from '../../lib/i18n';
import { decodeHexPngFromUrl } from '../../lib/hexMapStorage';
import { ThemeSwitcher, useTagTheme } from './ThemeSwitcher';
import '../logistics/TagView.css';
import './TagPublicView.css';

export interface TagPublicViewProps {
    tagId: string;
    onBack?: () => void;
    /** Set by the live catalog for a sold or shipped piece. */
    sold?: boolean;
}

// ── Archival acquisition cipher (proves provenance, zero cost leakage) ────────
export function generateArchiveCode(tagId: string): string {
    const salt = 'ONYX_ARCHIVAL_ACQUISITION_CIPHER_V2';
    const normalized = `${salt}::${(tagId || '').trim().toUpperCase()}`;
    let h1 = 0x811c9dc5;
    let h2 = 0x27d4eb2f;
    for (let i = 0; i < normalized.length; i++) {
        const code = normalized.charCodeAt(i);
        h1 ^= code;
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= code;
        h2 = Math.imul(h2, 0x5bd1e995);
    }
    const hex1 = (h1 >>> 0).toString(16).padStart(8, '0').toUpperCase();
    const hex2 = (h2 >>> 0).toString(16).padStart(8, '0').toUpperCase();
    return `ARC·${hex1.slice(0, 4)}-${hex1.slice(4)}-${hex2.slice(0, 4)}-${hex2.slice(4)}`;
}

// ── Color Swatches & Validation ──────────────────────────────────────────────
export function validateTagColor(color: unknown, fallback = '#9CA3AF'): string {
    if (typeof color !== 'string') return fallback;
    const c = color.trim().toLowerCase();
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return c;
    if (/^rgba?\(\s*[\d.%\s,/-]+\s*\)$/i.test(c)) return c;
    if (/^hsla?\(\s*[\d.%\s,/-]+\s*\)$/i.test(c)) return c;
    return fallback;
}

const toImpStr = (val: any, type: 'in' | 'lbs' = 'in'): string => {
    if (val == null || isNaN(parseFloat(val))) return '—';
    const num = parseFloat(val);
    if (type === 'in') return `${(num / 2.54).toFixed(1)}"`;
    if (type === 'lbs') return `${(num * 2.20462).toFixed(1)} lbs`;
    return '—';
};

// ── Fullscreen zoomable gallery ──────────────────────────────────────────────
const MAX_ZOOM = 6;
const clampZoom = (s: number) => Math.min(MAX_ZOOM, Math.max(1, s));

const GalleryLightbox: React.FC<{
    title: string;
    images: string[];
    index: number;
    onIndex: (i: number) => void;
    onClose: () => void;
}> = ({ title, images, index, onIndex, onClose }) => {
    const [view, setView] = useState({ s: 1, x: 0, y: 0 });
    const stageRef = useRef<HTMLDivElement | null>(null);
    const closeRef = useRef<HTMLButtonElement | null>(null);
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const gesture = useRef<{ startX: number; startY: number; dist: number; view: typeof view; lastTap: number }>({
        startX: 0, startY: 0, dist: 0, view: { s: 1, x: 0, y: 0 }, lastTap: 0
    });
    const n = images.length;
    const go = useCallback((d: number) => onIndex((index + d + n) % n), [index, n, onIndex]);

    useEffect(() => { setView({ s: 1, x: 0, y: 0 }); }, [index]);
    useEffect(() => { closeRef.current?.focus(); }, []);

    // Zoom about a point given in stage coordinates relative to its centre.
    const zoomAt = useCallback((nextS: number, px: number, py: number) => {
        setView(v => {
            const s = clampZoom(nextS);
            if (s === 1) return { s: 1, x: 0, y: 0 };
            const k = s / v.s;
            return { s, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
        });
    }, []);

    const toStage = (clientX: number, clientY: number) => {
        const r = stageRef.current!.getBoundingClientRect();
        return { px: clientX - r.left - r.width / 2, py: clientY - r.top - r.height / 2 };
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowRight') go(1);
            else if (e.key === 'ArrowLeft') go(-1);
            else if (e.key === '+' || e.key === '=') zoomAt(view.s * 1.5, 0, 0);
            else if (e.key === '-') zoomAt(view.s / 1.5, 0, 0);
            else if (e.key === '0') setView({ s: 1, x: 0, y: 0 });
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, go, zoomAt, view.s]);

    // Non-passive wheel listener so the page behind never scrolls.
    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const { px, py } = toStage(e.clientX, e.clientY);
            setView(v => {
                const s = clampZoom(v.s * Math.exp(-e.deltaY * 0.0015));
                if (s === 1) return { s: 1, x: 0, y: 0 };
                const k = s / v.s;
                return { s, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
            });
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, []);

    const onPointerDown = (e: React.PointerEvent) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const g = gesture.current;
        g.view = view;
        if (pointers.current.size === 1) {
            g.startX = e.clientX;
            g.startY = e.clientY;
            const now = Date.now();
            if (now - g.lastTap < 300) {
                const { px, py } = toStage(e.clientX, e.clientY);
                zoomAt(view.s > 1 ? 1 : 2.5, px, py);
                g.lastTap = 0;
            } else g.lastTap = now;
        } else if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            g.dist = Math.hypot(a.x - b.x, a.y - b.y);
        }
    };

    const onPointerMove = (e: React.PointerEvent) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const g = gesture.current;
        if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (!g.dist) return;
            const { px, py } = toStage((a.x + b.x) / 2, (a.y + b.y) / 2);
            const s = clampZoom(g.view.s * (dist / g.dist));
            const k = s / g.view.s;
            setView(s === 1 ? { s: 1, x: 0, y: 0 } : { s, x: px - (px - g.view.x) * k, y: py - (py - g.view.y) * k });
        } else if (view.s > 1) {
            setView({ s: g.view.s, x: g.view.x + (e.clientX - g.startX), y: g.view.y + (e.clientY - g.startY) });
        }
    };

    const onPointerUp = (e: React.PointerEvent) => {
        const g = gesture.current;
        const wasSingle = pointers.current.size === 1;
        pointers.current.delete(e.pointerId);
        if (pointers.current.size === 1) {
            // Second finger lifted: continue as a pan from here.
            const [p] = [...pointers.current.values()];
            g.startX = p.x; g.startY = p.y; g.view = view;
            return;
        }
        if (wasSingle && view.s === 1 && n > 1) {
            const dx = e.clientX - g.startX;
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - g.startY)) go(dx < 0 ? 1 : -1);
        }
    };

    return (
        <div className="tv-lightbox" role="dialog" aria-modal="true" aria-label={title}>
            <div className="tv-lightbox-top">
                <span className="tv-lightbox-count">{index + 1} / {n}</span>
                <div className="tv-lightbox-actions">
                    <button type="button" className="tv-glass-btn" onClick={() => zoomAt(view.s / 1.5, 0, 0)} disabled={view.s <= 1} aria-label={tr('Zoom out')}>
                        <ZoomOut size={18} strokeWidth={2} />
                    </button>
                    <button type="button" className="tv-glass-btn" onClick={() => zoomAt(view.s * 1.5, 0, 0)} disabled={view.s >= MAX_ZOOM} aria-label={tr('Zoom in')}>
                        <ZoomIn size={18} strokeWidth={2} />
                    </button>
                    <button ref={closeRef} type="button" className="tv-glass-btn" onClick={onClose} aria-label={tr('Close')}>
                        <X size={20} strokeWidth={2} />
                    </button>
                </div>
            </div>

            <div
                ref={stageRef}
                className={`tv-lightbox-stage ${view.s > 1 ? 'is-zoomed' : ''}`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
            >
                <img
                    key={images[index]}
                    src={images[index]}
                    alt={`${title}, ${tr('photo')} ${index + 1}`}
                    draggable={false}
                    style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.s})` }}
                />
            </div>

            {n > 1 && (
                <>
                    <button type="button" className="tv-glass-btn tv-lightbox-nav is-prev" onClick={() => go(-1)} aria-label={tr('Previous photo')}>
                        <ChevronLeft size={22} strokeWidth={2} />
                    </button>
                    <button type="button" className="tv-glass-btn tv-lightbox-nav is-next" onClick={() => go(1)} aria-label={tr('Next photo')}>
                        <ChevronRight size={22} strokeWidth={2} />
                    </button>
                    <div className="tv-lightbox-strip">
                        {images.map((u, i) => (
                            <button
                                key={u}
                                type="button"
                                className={`tv-thumb ${i === index ? 'is-active' : ''}`}
                                onClick={() => onIndex(i)}
                                aria-label={`${tr('Photo')} ${i + 1}`}
                                aria-current={i === index}
                            >
                                <img src={u} alt="" loading="lazy" />
                            </button>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
};

// ── Main Public View ─────────────────────────────────────────────────────────
export const TagPublicView: React.FC<TagPublicViewProps> = ({ tagId, onBack, sold }) => {
    const [record, setRecord] = useState<PublicArtifactRecord | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [activeIndex, setActiveIndex] = useState(0);
    const [axoDataUrl, setAxoDataUrl] = useState<string | null>(null);
    const [lightboxOpen, setLightboxOpen] = useState(false);
    const [model3dOpen, setModel3dOpen] = useState(false);
    const [copiedShare, setCopiedShare] = useState(false);
    const [theme, changeTheme] = useTagTheme();
    const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
    const [headEl, setHeadEl] = useState<HTMLElement | null>(null);
    const [collapsed, setCollapsed] = useState(false);
    const [pdfProgress, setPdfProgress] = useState<number | null>(null);

    // The title block collapses into the bar once it scrolls under it (#tagview is the scroller).
    useEffect(() => {
        if (!rootEl || !headEl || typeof IntersectionObserver === 'undefined') return;
        const io = new IntersectionObserver(
            ([e]) => setCollapsed(!e.isIntersecting),
            { root: rootEl, rootMargin: '-64px 0px 0px 0px', threshold: 0 }
        );
        io.observe(headEl);
        return () => io.disconnect();
    }, [rootEl, headEl]);

    // Lock page shell scroll
    useEffect(() => {
        const root = document.getElementById('root');
        const prev = {
            body: document.body.style.overflow,
            html: document.documentElement.style.overflow,
            root: root?.style.overflow,
        };
        document.body.style.overflow = 'hidden';
        document.documentElement.style.overflow = 'hidden';
        if (root) root.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prev.body;
            document.documentElement.style.overflow = prev.html;
            if (root && prev.root !== undefined) root.style.overflow = prev.root;
        };
    }, []);

    // Fetch Public Record
    useEffect(() => {
        let alive = true;
        setLoading(true);
        setFailed(false);
        fetchPublicArtifactRecord(tagId).then(r => {
            if (!alive) return;
            setRecord(r);
            setActiveIndex(0);
            setLoading(false);
        }).catch(() => {
            if (!alive) return;
            setRecord(null);
            setFailed(true);
            setLoading(false);
        });
        return () => { alive = false; };
    }, [tagId, attempt]);

    const tagText = (record?.tag || tagId).toUpperCase();
    const vendorCode = (record?.vendor || tagText.slice(0, 2)).toUpperCase();
    const vendorConfig = (vendors as any)[vendorCode] || { name: 'ONYX ARTISANS', color: '#9CA3AF' };
    const vendorColor = validateTagColor(vendorConfig.color, '#9CA3AF');

    const archiveCode = useMemo(() => generateArchiveCode(tagText), [tagText]);

    // Catalog tag line, as drawFormattedTagCode prints it: TAGID-<retail><acq code>, e.g. GE82611HNN-5989XEF.
    const { tagRetail, tagAq } = useMemo(() => {
        const aq = (record?.codes.aq || '').trim();
        // book_retail is stored to the cent (DB trigger, book rate 17.0); catalogs print onyxRound of it, no decimals.
        const r = record?.retailUsd;
        return { tagRetail: r && r > 0 ? String(onyxRound(r)) : '', tagAq: aq && aq !== '-' ? aq : '' };
    }, [record]);
    const tagSuffix = `${tagRetail}${tagAq}`;
    // EM 826111MLF-2008MOD: vendor coloured, book+item number bold, land code regular, retail bold, acq code regular.
    const tagNum = tagText.slice(2).match(/^(\d*)(.*)$/) || ['', '', tagText.slice(2)];

    // Always the canonical public URL (the one printed QR codes use), whatever host this page was opened on.
    const shareUrl = useMemo(
        () => `https://jouhayerk-cloud.github.io/onyx.mx/?tagid=${encodeURIComponent(tagText)}`,
        [tagText],
    );

    const handleCopyShare = useCallback(() => {
        navigator.clipboard.writeText(shareUrl).then(() => {
            setCopiedShare(true);
            setTimeout(() => setCopiedShare(false), 2000);
        });
    }, [shareUrl]);

    // ── Title & Classification ───────────────────────────────────────────────
    const rawItem = record?.rawItem || {};
    const shape = (rawItem.shape || record?.name || '').trim();
    const shortDesc = (rawItem.short_description && rawItem.short_description !== shape ? rawItem.short_description : '').trim();
    const color = (rawItem.color || '').trim();
    const material = (rawItem.material || '').trim();

    // The AI title (Shopify/invoice title, else detailed_description) is the title; the deterministic SHAPE · TYPE · COLOR · MATERIAL line is the subtitle.
    const specStr = useMemo(() => {
        const parts = shape || color || material
            ? [shape, shortDesc, color, material]
            : [record?.name, record?.stone];
        const tokens = parts.filter(Boolean).join(' · ').split(/\s*·\s*/).filter(Boolean);
        return Array.from(new Set(tokens)).join(' · ').replace(/\s+/g, ' ').trim().toUpperCase() || tagText;
    }, [shape, shortDesc, color, material, record, tagText]);

    const classificationStr = useMemo(() => {
        if (!record) return '';
        const catAndType = getProductCategoryAndType({
            shortDescription: rawItem.short_description || record.name,
            short_description: rawItem.short_description || record.name,
            shape: rawItem.shape || record.name,
            type: record.type,
            description: record.title || record.body
        });
        const categoryStr = catAndType.category || record.type[0] || 'Home Decor';
        const typeStr = catAndType.type || record.type[1] || record.type[0] || 'Accents';
        // Some categories already carry the full path down to the type: don't repeat it.
        return categoryStr.toLowerCase().includes(String(typeStr).toLowerCase()) ? categoryStr : `${categoryStr} › ${typeStr}`;
    }, [record, rawItem]);

    const aiTitle = useMemo(() => {
        if (!record) return '';
        const raw = rawItem.shopify_title || rawItem.shopifyTitle || rawItem.invoice_title || rawItem.invoiceTitle ||
            rawItem.detailed_description || rawItem.title || record.title || '';
        return String(raw).replace(/\s+/g, ' ').trim();
    }, [record, rawItem]);
    const mainTitleStr = aiTitle || specStr;
    const subtitle = aiTitle ? specStr : '';

    // ── Images: every clean room photo the public record carries ────────────
    // record.images is the server's processed-only list; the raw upload (cleanPhotoUrl) is never shown.
    const galleryImages = useMemo(() => {
        if (!record) return [];
        const list = record.images.length ? record.images : (record.cutouts ?? []);
        return Array.from(new Set(list.filter(Boolean)));
    }, [record]);
    const headerCutouts = useMemo(() => (record?.cutouts ?? []).slice(0, 3), [record]);
    const heroSrc = galleryImages[activeIndex] || galleryImages[0] || '';

    // ── Colors: extracted bubbles + the PDF's stone band ────────────────────
    const extractedColors: ExtractedColorInfo[] = useMemo(() => {
        if (!record) return [];
        const norm = { dominantColors: record.colors, generatedColor: record.colors, color: record.stone, shape: record.name };
        return getItemExtractedColors(norm, rawItem || norm);
    }, [record, rawItem]);

    const [hexDecodedTick, setHexDecodedTick] = useState(0);

    useEffect(() => {
        const url = record?.hexPngUrl;
        if (!url) return;
        let alive = true;
        void decodeHexPngFromUrl(url).then(decoded => {
            if (alive && decoded) setHexDecodedTick(t => t + 1);
        });
        return () => { alive = false; };
    }, [record?.hexPngUrl]);

    const buildPublicHexPmu = useCallback((rec: PublicArtifactRecord): Record<string, string> | undefined => {
        const out: Record<string, string> = {};
        if (rec.hexMap) out._pixel_map_hex = rec.hexMap;
        if (rec.hexPngUrl) out._hex_png_url = rec.hexPngUrl;
        if (rec.hexPngDims) out._hex_png_dims = rec.hexPngDims;
        if (rec.bandShades) out._band_shades = rec.bandShades;
        return Object.keys(out).length ? out : undefined;
    }, []);

    const bandShades = useMemo(() => {
        if (!record) return [];
        const pmu = buildPublicHexPmu(record);
        const itemData = { ...rawItem, processed_media_urls: pmu };
        try {
            return getItemBandShades(normalizeInventoryData(itemData), itemData);
        } catch (e) {
            return [];
        }
    }, [record, rawItem, buildPublicHexPmu, hexDecodedTick]);

    // ── 3D Axonometric ──────────────────────────────────────────────────────
    useEffect(() => {
        if (!record) return;
        let alive = true;
        const norm = {
            widthCm: record.specs.widthCm || 20,
            heightCm: record.specs.heightCm || 20,
            lengthCm: record.specs.lengthCm || 20,
            shape: rawItem.shape || record.name || 'Object',
            shortDescription: rawItem.short_description || record.name || '',
            color: rawItem.color || record.colors[0] || record.stone || ''
        };
        const pmu = buildPublicHexPmu(record);
        const itemData = {
            ...(record.hexPngUrl ? {} : { hexString: record.hexMap, hex_string: record.hexMap }),
            processed_media_urls: pmu,
            ...rawItem
        };
        getAdvancedAxoDataUrl(norm, itemData, { hairlineColor: theme === 'light' ? '#64748b' : '#a3a3a3' })
            .then(url => { if (alive) setAxoDataUrl(url); })
            .catch(() => { if (alive) setAxoDataUrl(record.icon); });
        return () => { alive = false; };
    }, [record, rawItem, theme, buildPublicHexPmu]);

    const dimsStr = useMemo(() => {
        const dims = record ? [record.specs.lengthCm, record.specs.widthCm, record.specs.heightCm].filter(Boolean) : [];
        return dims.length ? dims.join(' × ') + ' cm' : '';
    }, [record]);
    const weightStr = record?.specs.weightKg ? `${record.specs.weightKg} kg` : '';
    const model3dInfo = useMemo(() => (record ? getItem3DInfo(record) : null), [record]);

    const handleArClick = useCallback((e: React.MouseEvent<HTMLAnchorElement>) => {
        const url = model3dInfo?.webUsdzUrl;
        if (!url || !isNativeArAvailable()) return;
        e.preventDefault();
        void arPreview(url, mainTitleStr, shareUrl);
    }, [model3dInfo?.webUsdzUrl, mainTitleStr, shareUrl]);

    // The item's catalog page as a PDF (landscape catalog layout, no summary), built in the browser from the public record.
    const handleDownloadPdf = useCallback(async () => {
        if (!record || pdfProgress !== null) return;
        setPdfProgress(0);
        try {
            const cutouts = record.cutouts ?? [];
            const itemData = {
                ...rawItem,
                // The PDF reads clean room photos from processed_media_urls values (record.images is processed-only).
                processed_media_urls: {
                    ...(buildPublicHexPmu(record) || {}),
                    ...Object.fromEntries(record.images.map(u => [u, u])),
                },
                // The cutouts arrive as a list; the PDF reads them from spatial_masks angle entries.
                spatial_masks: cutouts.length ? Object.fromEntries(cutouts.map((u, i) => [`angle_${i}`, [{ cutoutUrl: u }]])) : undefined,
                generated_png_url: cutouts[0] || null,
            };
            await exportCatalogPdf([{
                data: { ...itemData, ...normalizeInventoryData(itemData) },
                codes: {
                    bookBarcode: tagText,
                    bookAqCode: tagAq || undefined,
                    bookLandCode: record.codes.ld || undefined,
                    bookRetail: tagRetail || undefined,
                    primaryPriceLabel: 'USD RETAIL',
                    primaryPriceValue: tagRetail ? `$${tagRetail} USD` : undefined,
                },
                images: galleryImages,
                exportType: 'catalog',
            }], { title: tagText, method: 'grid', exportType: 'catalog', includeSummary: false, track: false }, p => setPdfProgress(p), 'download');
        } catch (e) {
            console.error('[TagView] Catalog PDF failed:', e);
            alert(tr('Could not create the PDF. Please try again.'));
        } finally {
            setPdfProgress(null);
        }
    }, [record, rawItem, pdfProgress, tagText, tagAq, tagRetail, galleryImages]);

    const renderBar = (
        <header className={`tv-bar ${collapsed ? 'is-expanded' : ''}`}>
            <div className="tv-bar-l">
                {onBack && (
                    <button type="button" className="tv-btn tv-btn--icon" onClick={onBack} aria-label={tr("Back")}>
                        <ChevronLeft size={18} strokeWidth={2.5} />
                    </button>
                )}
            </div>

            <div className="tv-bar-c">
                {record && (
                    <div className={`tv-bar-mini ${collapsed ? 'is-on' : ''}`} aria-hidden={!collapsed}>
                        <span className="tv-bar-mini-row">
                            <span className="tv-bar-mini-title">{mainTitleStr}</span>
                            {extractedColors.length > 0 && (
                                <span className="tv-bar-mini-dots">
                                    {extractedColors.map((c, i) => (
                                        <span key={i} className="tv-bubble" title={c.name} style={{ backgroundColor: `rgb(${c.rgb.join(',')})` }} />
                                    ))}
                                </span>
                            )}
                        </span>
                        {subtitle && <span className="tv-bar-mini-sub">{subtitle}</span>}
                    </div>
                )}
            </div>

            <div className="tv-bar-r">
                {record && (
                    <button
                        type="button"
                        className="tv-btn tv-btn--icon tv-pdf"
                        onClick={handleDownloadPdf}
                        disabled={pdfProgress !== null}
                        title={tr('Download catalog PDF')}
                        aria-label={tr('Download catalog PDF')}
                    >
                        {pdfProgress !== null
                            ? <><Loader2 size={20} strokeWidth={2.25} className="tv-spin" /><span className="tv-pdf-pct">{Math.round(pdfProgress)}%</span></>
                            : <FileDown size={23} strokeWidth={2} />}
                    </button>
                )}
                <span className="tv-sr" aria-live="polite">{pdfProgress !== null ? tr('Creating PDF') : ''}</span>
                <button
                    type="button"
                    className={`tv-tag tv-tag--sm tv-tag-copy ${copiedShare ? 'is-copied' : ''}`}
                    onClick={handleCopyShare}
                    title={tr("Copy link")}
                    aria-label={`${tr("Copy link")}: ${tagText}${tagSuffix ? '-' + tagSuffix : ''}`}
                >
                    <span className="tv-tag-v" style={{ backgroundColor: vendorColor }}>{tagText.slice(0, 2)}</span>
                    <span className="tv-tag-c">
                        <b>{tagNum[1]}</b><span className="tv-tag-r">{tagNum[2]}{tagSuffix && '-'}</span>
                        {tagRetail && <b>{tagRetail}</b>}
                        {tagAq && <span className="tv-tag-r">{tagAq}</span>}
                        <span className="tv-tag-ok" aria-hidden>{copiedShare ? <Check size={14} strokeWidth={3} /> : <Copy size={13} strokeWidth={2.25} />}</span>
                    </span>
                </button>
                <span className="tv-sr" aria-live="polite">{copiedShare ? tr("Link copied") : ''}</span>
                <ThemeSwitcher value={theme} onChange={changeTheme} legend={tr('Theme')} />
            </div>
            {/* Stone color bar, along the bottom edge of the top bar */}
            {bandShades.length > 0 && (
                <div className="tv-band" role="img" aria-label={tr('Stone color band')}>
                    {bandShades.map((hex, i) => <span key={i} style={{ backgroundColor: hex }} />)}
                </div>
            )}
        </header>
    );

    if (loading) {
        return (
            <div id="tagview" className="ui-root" data-theme={theme} aria-busy="true">
                {renderBar}
                <main className="tv-page">
                    <div className="tv-skeleton" style={{ height: 56, width: '60%' }} />
                    <div className="tv-skeleton" style={{ height: 10, marginTop: 24 }} />
                    <div className="tv-skeleton" style={{ aspectRatio: '4 / 3', marginTop: 32 }} />
                </main>
            </div>
        );
    }

    if (!record) {
        return (
            <div id="tagview" className="ui-root" data-theme={theme}>
                {renderBar}
                <main className="tv-empty">
                    <div className="tv-empty-mark"><Package size={42} strokeWidth={1.25} /></div>
                    {failed ? (
                        <>
                            <p className="tv-empty-p" role="alert">{tr("Could not load this piece. Check your connection.")}</p>
                            <button type="button" className="tv-btn tv-retry" onClick={() => setAttempt(a => a + 1)}>
                                <RotateCw size={16} aria-hidden="true" />{tr("Retry")}
                            </button>
                        </>
                    ) : (
                        <>
                            <h1 className="tv-empty-h">{tr("Tag not found")}</h1>
                            <p className="tv-empty-p">
                                {tr("No piece is registered under")} <span className="tv-mono">{tagText}</span>.{' '}
                                {tr("Check the code on the label and scan again.")}
                            </p>
                        </>
                    )}
                </main>
            </div>
        );
    }

    const { specs } = record;
    const dimRows: [string, string, string][] = [
        [tr('Width'), toImpStr(specs.widthCm, 'in'), specs.widthCm != null ? `${specs.widthCm} cm` : '—'],
        [tr('Height'), toImpStr(specs.heightCm, 'in'), specs.heightCm != null ? `${specs.heightCm} cm` : '—'],
        [tr('Depth'), toImpStr(specs.lengthCm, 'in'), specs.lengthCm != null ? `${specs.lengthCm} cm` : '—'],
        [tr('Weight'), toImpStr(specs.weightKg, 'lbs'), specs.weightKg != null ? `${specs.weightKg} kg` : '—'],
    ];

    return (
        <div id="tagview" ref={setRootEl} className="ui-root" data-theme={theme}>
            {lightboxOpen && galleryImages.length > 0 && (
                <GalleryLightbox
                    title={mainTitleStr}
                    images={galleryImages}
                    index={Math.min(activeIndex, galleryImages.length - 1)}
                    onIndex={setActiveIndex}
                    onClose={() => setLightboxOpen(false)}
                />
            )}
            {model3dInfo?.viewerUrl && (
                <Model3DModal
                    isOpen={model3dOpen}
                    onClose={() => setModel3dOpen(false)}
                    viewerUrl={model3dInfo.viewerUrl}
                    title={mainTitleStr}
                    usdzUrl={model3dInfo.webUsdzUrl}
                    arReady={model3dInfo.arReady}
                />
            )}

            {renderBar}

            <main className="tv-page">
                {/* ── Header, as on the PDF catalog page: cutout · title block · codes ── */}
                <section className="tv-head" ref={setHeadEl}>
                    {headerCutouts.length > 0 && (
                        <div className="tv-head-cutouts" aria-hidden>
                            {headerCutouts.map(u => <img key={u} src={u} alt="" />)}
                        </div>
                    )}

                    <div className="tv-head-title">
                        {sold && <p className="tv-sold">{tr('Sold')}</p>}
                        <h1 className="tv-title">{mainTitleStr}</h1>
                        {(subtitle || dimsStr) && (
                            <p className="tv-subtitle">
                                {subtitle}
                                {dimsStr && <span className="tv-subtitle-dims">{subtitle && ' · '}{dimsStr}</span>}
                            </p>
                        )}
                        <p className="tv-class">
                            {[classificationStr, weightStr, (record.quantity || 1) > 1 ? `${tr('Qty')} ${record.quantity}` : '']
                                .filter(Boolean).join(' · ')}
                        </p>
                        {extractedColors.length > 0 && (
                            <ul className="tv-bubbles" aria-label={tr('Colors')}>
                                {extractedColors.map((c, i) => (
                                    <li key={i}>
                                        <span className="tv-bubble" style={{ backgroundColor: `rgb(${c.rgb.join(',')})` }} />
                                        {c.name}
                                    </li>
                                ))}
                            </ul>
                        )}
                        {(model3dInfo?.viewerUrl || model3dInfo?.webUsdzUrl) && (
                            <div className="tv-3d-actions">
                                {model3dInfo.viewerUrl && (
                                    <button
                                        type="button"
                                        className="tv-3d-btn"
                                        onClick={() => setModel3dOpen(true)}
                                    >
                                        <Box size={15} strokeWidth={2.2} aria-hidden="true" />
                                        <span>{tr('View in 3D')}</span>
                                    </button>
                                )}
                                {model3dInfo.webUsdzUrl && (
                                    <a
                                        rel="ar"
                                        href={model3dInfo.webUsdzUrl}
                                        className="tv-3d-btn tv-3d-btn--ar"
                                        onClick={handleArClick}
                                    >
                                        <View size={15} strokeWidth={2.2} aria-hidden="true" />
                                        <span>{model3dInfo.arReady ? tr('AR Ready') : tr('AR')}</span>
                                    </a>
                                )}
                            </div>
                        )}
                    </div>
                </section>


                {/* ── Clean room gallery ───────────────────────────────────── */}
                <section className="tv-gallery" aria-label={tr("Product Visuals")}>
                    {heroSrc ? (
                        <button type="button" className={`tv-hero ${sold ? 'is-sold' : ''}`} onClick={() => setLightboxOpen(true)} aria-label={tr("Open in Fullscreen")}>
                            <img src={heroSrc} alt={mainTitleStr} />
                            {galleryImages.length > 1 && <span className="tv-hero-count">{activeIndex + 1} / {galleryImages.length}</span>}
                        </button>
                    ) : (
                        <div className="tv-hero tv-hero--empty"><Package size={48} strokeWidth={1.25} /></div>
                    )}

                    {galleryImages.length > 1 && (
                        <div className="tv-thumbs">
                            {galleryImages.map((u, i) => (
                                <button
                                    key={u}
                                    type="button"
                                    className={`tv-thumb ${i === activeIndex ? 'is-active' : ''}`}
                                    onClick={() => setActiveIndex(i)}
                                    onDoubleClick={() => { setActiveIndex(i); setLightboxOpen(true); }}
                                    aria-label={`${tr('Photo')} ${i + 1}`}
                                    aria-current={i === activeIndex}
                                >
                                    <img src={u} alt="" loading="lazy" />
                                </button>
                            ))}
                        </div>
                    )}
                </section>

                {/* ── Description beside a compact stack: axonometric over dimensions ── */}
                <section className={`tv-detail ${record.body ? '' : 'is-solo'}`}>
                    {record.body && (
                        <div className="tv-copy">
                            <p>{record.body}</p>
                        </div>
                    )}

                    <aside className="tv-specs" aria-label={tr("Technical Specifications")}>
                        <div className="tv-axo">
                            {axoDataUrl
                                ? <img src={axoDataUrl} alt={tr("3D Axonometric Projection")} />
                                : <div className="tv-skeleton" style={{ width: '100%', height: '100%' }} />}
                        </div>

                        <div className="tv-dims">
                            <dl>
                                {dimRows.map(([label, imp, metric]) => (
                                    <div key={label}>
                                        <dt>{label}</dt>
                                        <dd><strong>{imp}</strong><span>{metric}</span></dd>
                                    </div>
                                ))}
                            </dl>
                            <p className="tv-provenance">
                                <Lock size={13} strokeWidth={2} aria-hidden />
                                <span className="tv-mono">{archiveCode}</span>
                                <span>{tr('Verified provenance')}</span>
                            </p>
                        </div>
                    </aside>
                </section>

                {/* ── Footer ───────────────────────────────────────────────── */}
                <footer className="tv-foot">
                    <p className="tv-foot-mim">{tr('Made in Mexico')}</p>
                    <div className="tv-foot-logos">
                        <img className="tv-logo-reg" src={RARE_EARTH_LOGO} alt="Rare Earth Gallery" onError={e => { (e.target as HTMLElement).style.display = 'none'; }} />
                        <img src={ART_OF_DECOR_LOGO} alt="Art of Decor" onError={e => { (e.target as HTMLElement).style.display = 'none'; }} />
                    </div>
                </footer>
            </main>
        </div>
    );
};

export default TagPublicView;
