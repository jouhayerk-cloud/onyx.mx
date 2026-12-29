import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { getProductCategoryAndType, normalizeInventoryData, onyxRound } from '../../lib/utils';
import { vendors } from '../../lib/consts';
import { fetchPublicArtifactRecord, getItem3DInfo, PublicArtifactRecord } from '../../lib/artifactUtils';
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
    RotateCw,
    Box,
    View,
    ArrowDown
} from 'lucide-react';
import { tr } from '../../lib/i18n';
import { decodeHexPngFromUrl, peekDecodedHexPng } from '../../lib/hexMapStorage';
import { arModelUrl } from '../../lib/arModel';
import { BorderBeam } from 'border-beam';
import { ThemeSwitcher, useTagTheme } from './ThemeSwitcher';
import { hasHtml3dFallback } from './html3dFallback';
import { LivingStoneBar } from './LivingStoneBar';
import '../logistics/TagView.css';
import './TagPublicView.css';

const SpecimenStage3D = React.lazy(() => import('./SpecimenStage3D'));
const HtmlStage3D = React.lazy(() => import('./HtmlStage3D'));
const EMPTY_RAW: Record<string, any> = {};

function extractDriveId(url: string): string | null {
    const m1 = url.match(/\/d\/([A-Za-z0-9_-]{15,})/);
    if (m1) return m1[1];
    const m2 = url.match(/[?&]id=([A-Za-z0-9_-]{15,})/);
    return m2 ? m2[1] : null;
}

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
    if (val == null || isNaN(parseFloat(val))) return '-';
    const num = parseFloat(val);
    if (type === 'in') return `${(num / 2.54).toFixed(1)}"`;
    if (type === 'lbs') return `${(num * 2.20462).toFixed(1)} lbs`;
    return '-';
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
    const [activeSlide, setActiveSlide] = useState<number | '3d'>(0);
    const [loadedSrcs, setLoadedSrcs] = useState<Record<string, true>>({});
    const [glbPreload, setGlbPreload] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
    const [mobileArBusy, setMobileArBusy] = useState(false);
    const [axoDataUrl, setAxoDataUrl] = useState<string | null>(null);
    const [lightboxOpen, setLightboxOpen] = useState(false);
    const [model3dOpen, setModel3dOpen] = useState(false);
    const [copiedShare, setCopiedShare] = useState(false);
    const [theme, changeTheme] = useTagTheme();
    const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
    const [headEl, setHeadEl] = useState<HTMLElement | null>(null);
    const [collapsed, setCollapsed] = useState(false);
    const [pdfProgress, setPdfProgress] = useState<number | null>(null);
    const [activeChapter, setActiveChapter] = useState<'overview' | 'material' | 'specs'>('overview');
    const storyRef = useRef<HTMLDivElement | null>(null);
    const overviewRef = useRef<HTMLElement | null>(null);
    const setHeroHeadRef = useCallback((el: HTMLElement | null) => {
        overviewRef.current = el;
        setHeadEl(el);
    }, []);
    const materialRef = useRef<HTMLElement | null>(null);
    const specsRef = useRef<HTMLElement | null>(null);
    const galleryRef = useRef<HTMLElement | null>(null);
    const stagePinRef = useRef<HTMLDivElement | null>(null);
    const heroImgRef = useRef<HTMLImageElement | null>(null);
    const swipeRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
    const progressBarRef = useRef<HTMLDivElement | null>(null);
    const scrollProgressRef = useRef(0);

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
            setActiveSlide(0);
            setLoadedSrcs({});
            setGlbPreload('idle');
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
    const rawItem = record?.rawItem || EMPTY_RAW;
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

    // ── Images: clean-room studio photos ONLY (PNG cutouts stay exclusively in title miniature) ──
    const galleryImages = useMemo(() => {
        if (!record) return [];
        const cutoutList = [
            ...(record.cutouts ?? []),
            ...(record.cutoutUrl ? [record.cutoutUrl] : []),
        ].filter(Boolean);
        const cutoutUrls = new Set(cutoutList);
        const cutoutIds = new Set(cutoutList.map(extractDriveId).filter((id): id is string => Boolean(id)));
        const filtered = (record.images ?? []).filter(u => {
            if (!u) return false;
            if (cutoutUrls.has(u)) return false;
            const id = extractDriveId(u);
            if (id && cutoutIds.has(id)) return false;
            return true;
        });
        return Array.from(new Set(filtered));
    }, [record]);
    const headerCutouts = useMemo(() => {
        if (!record) return [];
        const list = (record.cutouts ?? []).length ? record.cutouts! : (record.cutoutUrl ? [record.cutoutUrl] : []);
        return list.filter(Boolean).slice(0, 3);
    }, [record]);
    const heroSrc = galleryImages[activeIndex] || galleryImages[0] || '';
    const heroLoaded = Boolean(heroSrc && loadedSrcs[heroSrc]);

    const markSrcLoaded = useCallback((src: string) => {
        if (!src) return;
        setLoadedSrcs(prev => (prev[src] ? prev : { ...prev, [src]: true }));
    }, []);

    useEffect(() => {
        const img = heroImgRef.current;
        if (heroSrc && img && img.complete && img.naturalWidth > 0) {
            markSrcLoaded(heroSrc);
        }
    }, [heroSrc, activeSlide, markSrcLoaded]);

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

    const itemHexMap = useMemo(() => {
        if (!record) return null;
        const decoded = record.hexPngUrl ? peekDecodedHexPng(record.hexPngUrl) : undefined;
        if (decoded?.hexString) return `${decoded.dimensions}:${decoded.hexString}`;
        return record.hexMap || null;
    }, [record, hexDecodedTick]);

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
    const hasGlb3d = Boolean(model3dInfo?.hasModel || record?.arReady);
    const hasHtml3d = !hasGlb3d && Boolean(record && hasHtml3dFallback(tagText));
    const has3d = hasGlb3d || hasHtml3d;
    const posterSrc = headerCutouts[0] || heroSrc || record?.cutoutUrl || null;

    // Default to Photo 1 when clean-room photos exist; fall straight to 3D only if zero photos.
    useEffect(() => {
        if (!record) return;
        if (galleryImages.length > 0) {
            setActiveSlide(0);
            setActiveIndex(0);
        } else if (has3d) {
            setActiveSlide('3d');
        }
    }, [record?.tag, galleryImages.length, has3d]);

    // Preload the 3D stage chunks and GLB bytes immediately on page load in the background.
    useEffect(() => {
        if (!record || !hasGlb3d) {
            setGlbPreload('idle');
            return;
        }
        let alive = true;
        setGlbPreload('loading');
        void import('./SpecimenStage3D');
        void import('./specimenScene');
        arModelUrl(tagText, 'glb', model3dInfo?.webGlbUrl, null)
            .then(() => { if (alive) setGlbPreload('ready'); })
            .catch(() => { if (alive) setGlbPreload('error'); });
        return () => { alive = false; };
    }, [record, hasGlb3d, tagText, model3dInfo?.webGlbUrl]);
    const scannedSizeStr = useMemo(() => {
        const s = model3dInfo?.sizeCm;
        if (!s) return '';
        const parts = [s.x, s.height, s.z].filter((v): v is number => typeof v === 'number' && v > 0);
        return parts.length ? `${parts.map(n => n.toFixed(1)).join(' × ')} cm` : '';
    }, [model3dInfo?.sizeCm]);

    // Scrub 3D camera progress, chromatic bar progress, and chapter reveals via GSAP ScrollTrigger (zero React state updates).
    useEffect(() => {
        if (!has3d || !rootEl || !storyRef.current) return;
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        if (reduced) {
            scrollProgressRef.current = 0;
            if (progressBarRef.current) progressBarRef.current.style.transform = 'scaleX(1)';
            return;
        }
        let cancelled = false;
        let cleanup: (() => void) | undefined;

        Promise.all([import('gsap'), import('gsap/ScrollTrigger')]).then(([{ gsap }, { ScrollTrigger }]) => {
            if (cancelled || !rootEl || !storyRef.current) return;
            gsap.registerPlugin(ScrollTrigger);
            const ctx = gsap.context(() => {
                // Drive the 3D camera across the 3 narrative chapters
                ScrollTrigger.create({
                    trigger: storyRef.current,
                    scroller: rootEl,
                    start: 'top top',
                    end: 'bottom bottom',
                    scrub: true,
                    invalidateOnRefresh: true,
                    onUpdate: self => {
                        scrollProgressRef.current = self.progress;
                    },
                });
                // Drive the living stone chromatic bar across the full document scroll
                const pageEl = rootEl.querySelector<HTMLElement>('.tv-page');
                if (pageEl && progressBarRef.current) {
                    progressBarRef.current.style.transform = 'scaleX(0.08)';
                    ScrollTrigger.create({
                        trigger: pageEl,
                        scroller: rootEl,
                        start: 'top top',
                        end: 'bottom bottom',
                        scrub: true,
                        invalidateOnRefresh: true,
                        onUpdate: self => {
                            if (progressBarRef.current) {
                                const scale = Math.max(0.06, Math.min(1, self.progress));
                                progressBarRef.current.style.transform = `scaleX(${scale})`;
                            }
                        },
                    });
                }
                // Subtle chapter reveals (excluding above-the-fold hero)
                gsap.utils.toArray<HTMLElement>('.tv-reveal').forEach(el => {
                    gsap.fromTo(
                        el,
                        { opacity: 0.25, y: 18 },
                        {
                            opacity: 1,
                            y: 0,
                            duration: 0.65,
                            ease: 'power2.out',
                            scrollTrigger: {
                                trigger: el,
                                scroller: rootEl,
                                start: 'top 86%',
                                once: true,
                            },
                        },
                    );
                });
            }, rootEl);
            cleanup = () => ctx.revert();
        }).catch(() => { /* graceful static fallback */ });

        return () => {
            cancelled = true;
            cleanup?.();
        };
    }, [has3d, rootEl, tagText]);

    // Track active chapter for desktop top-bar navigation pills (zero scroll listeners).
    useEffect(() => {
        if (!has3d || !rootEl || typeof IntersectionObserver === 'undefined') return;
        const map: [typeof activeChapter, HTMLElement | null][] = [
            ['overview', overviewRef.current],
            ['material', materialRef.current],
            ['specs', specsRef.current],
        ];
        const els = map.filter((entry): entry is [typeof activeChapter, HTMLElement] => Boolean(entry[1]));
        if (!els.length) return;
        const io = new IntersectionObserver(
            entries => {
                const visible = entries.filter(e => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
                if (!visible.length) return;
                const found = els.find(([, el]) => el === visible[0].target);
                if (found) setActiveChapter(found[0]);
            },
            { root: rootEl, rootMargin: '-22% 0px -45% 0px', threshold: [0.1, 0.35, 0.6] },
        );
        els.forEach(([, el]) => io.observe(el));
        return () => io.disconnect();
    }, [has3d, rootEl, record?.body]);

    const scrollToSection = useCallback((el: HTMLElement | null) => {
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, []);

    const selectPhoto = useCallback((index: number) => {
        setActiveIndex(index);
        setActiveSlide(index);
    }, []);

    const toggleStageMode = useCallback((next: '3d' | 'photo') => {
        if (next === '3d') {
            setActiveSlide('3d');
        } else if (galleryImages.length > 0) {
            setActiveSlide(activeIndex);
        }
        if (window.innerWidth <= 959) {
            stagePinRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }, [galleryImages.length, activeIndex]);

    const handleStagePointerDown = useCallback((e: React.PointerEvent) => {
        if (activeSlide === '3d') return;
        swipeRef.current = { x: e.clientX, y: e.clientY, moved: false };
    }, [activeSlide]);

    const handleStagePointerUp = useCallback((e: React.PointerEvent) => {
        const s = swipeRef.current;
        if (!s || activeSlide === '3d') return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        const isSwipe = Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.25;
        if (isSwipe) {
            s.moved = true;
            if (dx < 0) {
                if (activeIndex < galleryImages.length - 1) selectPhoto(activeIndex + 1);
                else if (has3d) setActiveSlide('3d');
            } else if (activeIndex > 0) {
                selectPhoto(activeIndex - 1);
            }
        }
    }, [activeSlide, activeIndex, galleryImages.length, has3d, selectPhoto]);

    const handleHeroClick = useCallback(() => {
        if (swipeRef.current?.moved) {
            swipeRef.current = null;
            return;
        }
        setLightboxOpen(true);
    }, []);

    const handleMobileAr = useCallback(async () => {
        if (mobileArBusy || !record) return;
        if (!hasGlb3d || !(model3dInfo?.arReady || record.arReady || model3dInfo?.webUsdzUrl)) {
            toggleStageMode('3d');
            return;
        }
        setMobileArBusy(true);
        try {
            const { launchArForTag } = await import('./SpecimenStage3D');
            await launchArForTag({
                tag: tagText,
                title: mainTitleStr,
                webUsdzUrl: model3dInfo?.webUsdzUrl,
                webGlbUrl: model3dInfo?.webGlbUrl,
                shareUrl,
            });
        } finally {
            setMobileArBusy(false);
        }
    }, [mobileArBusy, record, hasGlb3d, model3dInfo, toggleStageMode, tagText, mainTitleStr, shareUrl]);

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

    const chapterItems = useMemo(() => {
        if (!has3d || !record) return [];
        const items: { id: 'overview' | 'material' | 'specs'; label: string; ref: React.RefObject<HTMLElement | null> }[] = [
            { id: 'overview', label: 'Overview', ref: overviewRef },
        ];
        if (record.body) items.push({ id: 'material', label: 'Material', ref: materialRef });
        items.push({ id: 'specs', label: 'Specs', ref: specsRef });
        return items;
    }, [has3d, record]);

    const pdfRingOffset = pdfProgress !== null ? 62.83 * (1 - Math.min(100, Math.max(0, pdfProgress)) / 100) : 62.83;

    const renderBar = (
        <header className={`tv-bar ${collapsed ? 'is-scrolled onyx-glass' : ''}`}>
            <div className="tv-bar-l">
                {onBack && (
                    <button type="button" className="tv-bar-icon-btn" onClick={onBack} aria-label={tr("Back")}>
                        <ChevronLeft size={18} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                )}
                {record && (
                    <span className={`tv-bar-title ${collapsed ? 'is-on' : ''}`} aria-hidden={!collapsed}>
                        {mainTitleStr}
                    </span>
                )}
            </div>

            {chapterItems.length > 1 && (
                <nav className="tv-chapter-nav" aria-label="Page sections">
                    {chapterItems.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            className={`tv-ch-pill ${activeChapter === item.id ? 'is-active' : ''}`}
                            aria-current={activeChapter === item.id ? 'true' : undefined}
                            onClick={() => scrollToSection(item.ref.current)}
                        >
                            {item.label}
                        </button>
                    ))}
                </nav>
            )}

            <div className="tv-bar-r">
                {record && (
                    <button
                        type="button"
                        className={`tv-bar-icon-btn tv-pdf-btn ${pdfProgress !== null ? 'is-busy' : ''}`}
                        onClick={handleDownloadPdf}
                        disabled={pdfProgress !== null}
                        title={tr('Download catalog PDF')}
                        aria-label={pdfProgress !== null ? `${tr('Creating PDF')} ${Math.round(pdfProgress)}%` : tr('Download catalog PDF')}
                    >
                        {pdfProgress !== null ? (
                            <svg className="tv-pdf-ring" viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="12" cy="12" r="10" className="tv-pdf-ring-bg" />
                                <circle cx="12" cy="12" r="10" className="tv-pdf-ring-fg" style={{ strokeDashoffset: pdfRingOffset }} />
                            </svg>
                        ) : (
                            <FileDown size={17} strokeWidth={2} aria-hidden="true" />
                        )}
                    </button>
                )}
                <span className="tv-sr" aria-live="polite">{pdfProgress !== null ? tr('Creating PDF') : ''}</span>
                <button
                    type="button"
                    className={`tv-tag-capsule ${copiedShare ? 'is-copied' : ''}`}
                    onClick={handleCopyShare}
                    title={tr("Copy link")}
                    aria-label={`${tr("Copy link")}: ${tagText}${tagSuffix ? '-' + tagSuffix : ''}`}
                >
                    <span className="tv-vendor-dot" style={{ backgroundColor: vendorColor }} aria-hidden="true" />
                    <span className="tv-tag-code">
                        <span className="tv-tag-prefix">{tagText.slice(0, 2)}</span>
                        <b>{tagNum[1]}</b>
                        <span className="tv-tag-r">{tagNum[2]}{tagSuffix && '-'}</span>
                        {tagRetail && <b>{tagRetail}</b>}
                        {tagAq && <span className="tv-tag-r">{tagAq}</span>}
                    </span>
                    <span className="tv-tag-ok" aria-hidden="true">
                        {copiedShare ? <Check size={13} strokeWidth={2.8} /> : <Copy size={12} strokeWidth={2.1} />}
                    </span>
                </button>
                <span className="tv-sr" aria-live="polite">{copiedShare ? tr("Link copied") : ''}</span>
                <ThemeSwitcher value={theme} onChange={changeTheme} legend={tr('Theme')} />
            </div>
            {/* Living stone pixel color-shift scroll progress bar along bottom edge */}
            {(bandShades.length > 0 || Boolean(itemHexMap)) && (
                <div className="tv-band-track" role="img" aria-label={tr('Stone color band')}>
                    <div ref={progressBarRef} className={`tv-band-fill ${has3d ? 'is-scroll' : ''}`}>
                        <LivingStoneBar shades={bandShades} hexMap={itemHexMap} width={180} height={6} variant="hairline" speed={6.5} />
                    </div>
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
        [tr('Width'), toImpStr(specs.widthCm, 'in'), specs.widthCm != null ? `${specs.widthCm} cm` : '-'],
        [tr('Height'), toImpStr(specs.heightCm, 'in'), specs.heightCm != null ? `${specs.heightCm} cm` : '-'],
        [tr('Depth'), toImpStr(specs.lengthCm, 'in'), specs.lengthCm != null ? `${specs.lengthCm} cm` : '-'],
        [tr('Weight'), toImpStr(specs.weightKg, 'lbs'), specs.weightKg != null ? `${specs.weightKg} kg` : '-'],
    ];

    const renderTitleContent = (
        <>
            {sold && <p className="tv-sold">{tr('Sold')}</p>}
            {(bandShades.length > 0 || Boolean(itemHexMap)) && (
                <div className="tv-palette-living">
                    <LivingStoneBar
                        shades={bandShades}
                        hexMap={itemHexMap}
                        width={180}
                        height={22}
                        variant="bar"
                        speed={7}
                        ariaLabel={tr('Stone color band')}
                    />
                </div>
            )}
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
        </>
    );

    const renderSpecTiles = (
        <div className="tv-dims">
            <dl>
                {dimRows.map(([label, imp, metric]) => (
                    <div key={label} className="tv-dim-tile">
                        <dt>{label}</dt>
                        <dd><strong>{imp}</strong><span>{metric}</span></dd>
                    </div>
                ))}
            </dl>
            {has3d && (scannedSizeStr || model3dInfo?.triangles || (model3dInfo?.variants?.length ?? 0) > 1) && (
                <div className="tv-scan-meta">
                    <span className="tv-scan-label">3D Scan</span>
                    <div className="tv-scan-values">
                        {scannedSizeStr && <span>{scannedSizeStr}</span>}
                        {model3dInfo?.triangles && <span>{model3dInfo.triangles.toLocaleString()} tris</span>}
                        {(model3dInfo?.variants?.length ?? 0) > 1 && <span>{model3dInfo!.variants.length} models</span>}
                    </div>
                </div>
            )}
            <p className="tv-provenance">
                <Lock size={13} strokeWidth={2} aria-hidden />
                <span className="tv-mono">{archiveCode}</span>
                <span>{tr('Verified provenance')}</span>
            </p>
        </div>
    );

    const renderGallerySection = (
        <section ref={galleryRef} className={`tv-gallery-section ${has3d ? 'is-secondary tv-reveal' : ''}`} aria-label={tr("Product Visuals")}>
            {has3d && galleryImages.length > 0 && (
                <h2 className="tv-section-heading">Studio Photography</h2>
            )}
            <div className="tv-gallery">
                {heroSrc ? (
                    <div className="tv-hero-wrap">
                        <button type="button" className={`tv-hero ${sold ? 'is-sold' : ''}`} onClick={() => setLightboxOpen(true)} aria-label={tr("Open in Fullscreen")}>
                            <img src={heroSrc} alt={mainTitleStr} />
                            {galleryImages.length > 1 && <span className="tv-hero-count">{activeIndex + 1} / {galleryImages.length}</span>}
                        </button>
                        {galleryImages.length > 1 && (
                            <>
                                <button
                                    type="button"
                                    className="tv-hero-nav is-prev onyx-glass"
                                    onClick={() => setActiveIndex(i => (i - 1 + galleryImages.length) % galleryImages.length)}
                                    aria-label={tr('Previous photo')}
                                >
                                    <ChevronLeft size={20} strokeWidth={2.2} aria-hidden="true" />
                                </button>
                                <button
                                    type="button"
                                    className="tv-hero-nav is-next onyx-glass"
                                    onClick={() => setActiveIndex(i => (i + 1) % galleryImages.length)}
                                    aria-label={tr('Next photo')}
                                >
                                    <ChevronRight size={20} strokeWidth={2.2} aria-hidden="true" />
                                </button>
                            </>
                        )}
                    </div>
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
            </div>
        </section>
    );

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

            <main className={`tv-page ${has3d ? 'has-3d' : ''}`}>
                {has3d ? (
                    /* ── Unified Photos-First Hero Stage + 3D Slide at End of Gallery Row ── */
                    <section className="tv-showcase">
                        <div ref={stagePinRef} className="tv-stage-pin">
                            <div
                                className={`tv-stage-main ${activeSlide === '3d' ? 'is-3d' : 'is-photo'}`}
                                onPointerDown={handleStagePointerDown}
                                onPointerUp={handleStagePointerUp}
                            >
                                {activeSlide === '3d' ? (
                                    <React.Suspense
                                        fallback={
                                            <div className="sp3d-fallback">
                                                {posterSrc && <img src={posterSrc} alt={mainTitleStr} />}
                                            </div>
                                        }
                                    >
                                        {hasGlb3d ? (
                                            <SpecimenStage3D
                                                tag={tagText}
                                                title={mainTitleStr}
                                                posterUrl={posterSrc}
                                                webGlbUrl={model3dInfo?.webGlbUrl}
                                                webUsdzUrl={model3dInfo?.webUsdzUrl}
                                                variants={model3dInfo?.variants ?? []}
                                                mode="scroll"
                                                scrollProgressRef={scrollProgressRef}
                                                theme={theme}
                                                arReady={Boolean(model3dInfo?.arReady || record.arReady)}
                                                hasHexMap={Boolean(record.hexMap)}
                                                shareUrl={shareUrl}
                                                sizeCm={model3dInfo?.sizeCm}
                                                triangles={model3dInfo?.triangles}
                                                shades={bandShades}
                                            />
                                        ) : (
                                            <HtmlStage3D
                                                tag={tagText}
                                                title={mainTitleStr}
                                                posterUrl={posterSrc}
                                                theme={theme}
                                                scrollProgressRef={scrollProgressRef}
                                            />
                                        )}
                                    </React.Suspense>
                                ) : heroSrc ? (
                                    <div className="tv-stage-photo-wrap">
                                        <button
                                            type="button"
                                            className={`tv-stage-photo-btn ${sold ? 'is-sold' : ''}`}
                                            onClick={handleHeroClick}
                                            aria-label={tr("Open in Fullscreen")}
                                        >
                                            <img
                                                ref={heroImgRef}
                                                key={heroSrc}
                                                src={heroSrc}
                                                alt={mainTitleStr}
                                                decoding="async"
                                                onLoad={() => markSrcLoaded(heroSrc)}
                                                onError={() => markSrcLoaded(heroSrc)}
                                                className={heroLoaded ? 'is-loaded' : ''}
                                            />
                                        </button>
                                        {!heroLoaded && <div className="sp3d-shimmer" aria-hidden="true" />}
                                        {galleryImages.length > 1 && (
                                            <>
                                                <span className="tv-hero-count">{activeIndex + 1} / {galleryImages.length}</span>
                                                <button
                                                    type="button"
                                                    className="tv-hero-nav is-prev onyx-glass"
                                                    onClick={() => selectPhoto((activeIndex - 1 + galleryImages.length) % galleryImages.length)}
                                                    aria-label={tr('Previous photo')}
                                                >
                                                    <ChevronLeft size={20} strokeWidth={2.2} aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    className="tv-hero-nav is-next onyx-glass"
                                                    onClick={() => selectPhoto((activeIndex + 1) % galleryImages.length)}
                                                    aria-label={tr('Next photo')}
                                                >
                                                    <ChevronRight size={20} strokeWidth={2.2} aria-hidden="true" />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                ) : (
                                    <div className="tv-hero tv-hero--empty"><Package size={48} strokeWidth={1.25} /></div>
                                )}
                            </div>

                            {(galleryImages.length > 0 || has3d) && (
                                <div className="tv-stage-rail" role="tablist" aria-label="Media gallery">
                                    {galleryImages.map((u, i) => (
                                        <button
                                            key={u}
                                            type="button"
                                            role="tab"
                                            aria-selected={activeSlide === i}
                                            className={`tv-thumb ${activeSlide === i ? 'is-active' : ''}`}
                                            onClick={() => selectPhoto(i)}
                                            onDoubleClick={() => { selectPhoto(i); setLightboxOpen(true); }}
                                            aria-label={`${tr('Photo')} ${i + 1}`}
                                        >
                                            <img src={u} alt="" loading="lazy" />
                                        </button>
                                    ))}
                                    <BorderBeam
                                        active={glbPreload === 'loading' || activeSlide === '3d'}
                                        theme={theme}
                                        size="sm"
                                        colorVariant="mono"
                                        borderRadius={14}
                                        strength={activeSlide === '3d' ? 0.92 : 0.72}
                                        className="tv-3d-beam"
                                    >
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={activeSlide === '3d'}
                                            className={`tv-thumb tv-thumb--3d ${activeSlide === '3d' ? 'is-active' : ''}`}
                                            onClick={() => setActiveSlide('3d')}
                                            aria-label="Inspect 3D model"
                                        >
                                            <Box size={18} strokeWidth={2.1} aria-hidden="true" />
                                            <span>3D</span>
                                            {hasGlb3d && glbPreload !== 'idle' && (
                                                <span
                                                    className={`tv-3d-dot is-${glbPreload}`}
                                                    aria-hidden="true"
                                                />
                                            )}
                                        </button>
                                    </BorderBeam>
                                </div>
                            )}
                        </div>

                        <div ref={storyRef} className="tv-story">
                            {/* Chapter 1: Overview */}
                            <article className="tv-chapter tv-chapter--hero" ref={setHeroHeadRef}>
                                <div className="tv-identity-strip">
                                    {headerCutouts.length > 0 && (
                                        <div className="tv-identity-thumb" aria-hidden="true">
                                            <img src={headerCutouts[0]} alt="" />
                                        </div>
                                    )}
                                    <div className="tv-identity-meta">
                                        {classificationStr && <span className="tv-identity-crumb">{classificationStr}</span>}
                                        {sold && <span className="tv-sold-pill">{tr('Sold')}</span>}
                                    </div>
                                </div>
                                <div className="tv-head-title">
                                    {(bandShades.length > 0 || Boolean(itemHexMap)) && (
                                        <div className="tv-palette-living">
                                            <LivingStoneBar
                                                shades={bandShades}
                                                hexMap={itemHexMap}
                                                width={180}
                                                height={22}
                                                variant="bar"
                                                speed={7}
                                                ariaLabel={tr('Stone color band')}
                                            />
                                        </div>
                                    )}
                                    <h1 className="tv-title">{mainTitleStr}</h1>
                                    {(subtitle || dimsStr) && (
                                        <p className="tv-subtitle">
                                            {subtitle}
                                            {dimsStr && <span className="tv-subtitle-dims">{subtitle && ' · '}{dimsStr}</span>}
                                        </p>
                                    )}
                                    {(weightStr || (record.quantity || 1) > 1) && (
                                        <p className="tv-class">
                                            {[weightStr, (record.quantity || 1) > 1 ? `${tr('Qty')} ${record.quantity}` : '']
                                                .filter(Boolean).join(' · ')}
                                        </p>
                                    )}
                                    {extractedColors.length > 0 && (
                                        <ul className="tv-bubbles" aria-label={tr('Colors')}>
                                            {extractedColors.map((c, i) => (
                                                <li key={i} className="tv-color-chip">
                                                    <span className="tv-bubble" style={{ backgroundColor: `rgb(${c.rgb.join(',')})` }} />
                                                    <span>{c.name}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                    <div className="tv-3d-actions">
                                        {activeSlide !== '3d' ? (
                                            <button
                                                type="button"
                                                className="tv-3d-btn tv-3d-btn--primary"
                                                onClick={() => toggleStageMode('3d')}
                                            >
                                                <Box size={15} strokeWidth={2.1} aria-hidden="true" />
                                                <span>{glbPreload === 'ready' ? 'Inspect 3D' : glbPreload === 'loading' ? 'Inspect 3D' : 'Open 3D'}</span>
                                            </button>
                                        ) : galleryImages.length > 0 ? (
                                            <button
                                                type="button"
                                                className="tv-3d-btn"
                                                onClick={() => toggleStageMode('photo')}
                                            >
                                                <ArrowDown size={15} strokeWidth={2.1} aria-hidden="true" />
                                                <span>Photos</span>
                                            </button>
                                        ) : null}
                                        {model3dInfo?.viewerUrl && (
                                            <button
                                                type="button"
                                                className="tv-3d-btn"
                                                onClick={() => setModel3dOpen(true)}
                                            >
                                                <View size={15} strokeWidth={2.1} aria-hidden="true" />
                                                <span>{tr('Room Viewer')}</span>
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </article>

                            {/* Chapter 2: Material & Story */}
                            {record.body && (
                                <article ref={materialRef} className="tv-chapter tv-reveal">
                                    <h2 className="tv-chapter-heading">Stone & Character</h2>
                                    <div className="tv-copy">
                                        <p>{record.body}</p>
                                    </div>
                                </article>
                            )}

                            {/* Chapter 3: Form & Specifications */}
                            <article ref={specsRef} className="tv-chapter tv-reveal">
                                <h2 className="tv-chapter-heading">Form & Specifications</h2>
                                <figure className="tv-axo-card">
                                    <div className="tv-axo">
                                        {axoDataUrl
                                            ? <img src={axoDataUrl} alt={tr("3D Axonometric Projection")} />
                                            : <div className="tv-skeleton" style={{ width: '100%', height: '100%' }} />}
                                    </div>
                                    <figcaption className="tv-axo-caption">Orthographic proportion</figcaption>
                                </figure>
                                {renderSpecTiles}
                            </article>
                        </div>
                    </section>
                ) : (
                    /* ── Standard Editorial Layout (non-3D items) ── */
                    <>
                        <section className="tv-head" ref={setHeadEl}>
                            {headerCutouts.length > 0 && (
                                <div className="tv-head-cutouts" aria-hidden="true">
                                    {headerCutouts.map(u => <img key={u} src={u} alt="" />)}
                                </div>
                            )}
                            <div className="tv-head-title">{renderTitleContent}</div>
                        </section>

                        {renderGallerySection}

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
                                {renderSpecTiles}
                            </aside>
                        </section>
                    </>
                )}

                {/* ── Footer ───────────────────────────────────────────────── */}
                <footer className="tv-foot">
                    <p className="tv-foot-mim">{tr('Made in Mexico')}</p>
                    <div className="tv-foot-logos">
                        <img className="tv-logo-reg" src={RARE_EARTH_LOGO} alt="Rare Earth Gallery" onError={e => { (e.target as HTMLElement).style.display = 'none'; }} />
                        <img src={ART_OF_DECOR_LOGO} alt="Art of Decor" onError={e => { (e.target as HTMLElement).style.display = 'none'; }} />
                    </div>
                </footer>
            </main>

            {has3d && (
                <div className="tv-mobile-dock onyx-glass" role="toolbar" aria-label="Quick actions">
                    <button
                        type="button"
                        className="tv-dock-btn"
                        onClick={() => toggleStageMode(activeSlide === '3d' ? 'photo' : '3d')}
                        disabled={activeSlide === '3d' && galleryImages.length === 0}
                    >
                        <Box size={16} strokeWidth={2.1} aria-hidden="true" />
                        <span>{activeSlide === '3d' ? 'Photos' : '3D'}</span>
                        {activeSlide !== '3d' && hasGlb3d && glbPreload !== 'idle' && (
                            <span className={`tv-3d-dot is-${glbPreload}`} aria-hidden="true" />
                        )}
                    </button>
                    <button
                        type="button"
                        className="tv-dock-btn tv-dock-btn--primary"
                        onClick={handleMobileAr}
                        disabled={mobileArBusy}
                    >
                        <View size={16} strokeWidth={2.2} aria-hidden="true" />
                        <span>{mobileArBusy ? 'Preparing AR' : (model3dInfo?.arReady || record.arReady || model3dInfo?.webUsdzUrl) ? 'View in AR' : 'Open 3D'}</span>
                    </button>
                </div>
            )}
        </div>
    );
};

export default TagPublicView;
