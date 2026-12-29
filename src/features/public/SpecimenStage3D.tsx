// Reusable lazy-loaded 3D specimen stage for ?tagid= (scroll-choreographed) and ?catalog= (featured turntable).
// Shows crisp cutout/photo poster immediately while GLB downloads via arModelUrl; crossfades to WebGL on ready.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lightbulb, RotateCcw, RotateCw, Sun, View, ScanLine } from 'lucide-react';
import { arModelUrl } from '../../lib/arModel';
import { arPreview, isNativeArAvailable } from '../../lib/companionHardware';
import type { Item3DVariant } from '../../lib/artifactUtils';
import type { SpecimenMode, SpecimenScene } from './specimenScene';
import type { TagTheme } from './ThemeSwitcher';
import './SpecimenStage3D.css';

const UA = typeof navigator !== 'undefined' ? navigator.userAgent : '';
const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
const IS_ANDROID = /Android/.test(UA);

function openQuickLook(url: string) {
    const a = document.createElement('a');
    a.rel = 'ar';
    a.href = `${url}#allowsContentScaling=0`;
    if (url.startsWith('blob:')) a.download = 'model.usdz';
    a.appendChild(document.createElement('img'));
    a.click();
}

function sceneViewerUrl(glb: string) {
    return `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(new URL(glb, location.href).href)}&mode=ar_preferred&resizable=false#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;end;`;
}

export interface LaunchArParams {
    tag: string;
    title: string;
    webUsdzUrl?: string | null;
    webGlbUrl?: string | null;
    variantName?: string | null;
    shareUrl?: string;
}

/** Shared one-tap AR launcher used by SpecimenStage3D and TagPublicView mobile dock. */
export async function launchArForTag({
    tag,
    title,
    webUsdzUrl = null,
    webGlbUrl = null,
    variantName = null,
    shareUrl,
}: LaunchArParams): Promise<void> {
    if (IS_IOS) {
        try {
            const url = await arModelUrl(tag, 'usdz', webUsdzUrl, variantName);
            if (isNativeArAvailable() && webUsdzUrl) {
                void arPreview(url, title, shareUrl || location.href);
            } else {
                openQuickLook(url);
            }
        } catch {
            location.href = `./ar.html?tagid=${encodeURIComponent(tag)}`;
        }
        return;
    }
    if (IS_ANDROID && webGlbUrl) {
        location.href = sceneViewerUrl(webGlbUrl);
        return;
    }
    location.href = `./ar.html?tagid=${encodeURIComponent(tag)}`;
}

export interface SpecimenStage3DProps {
    tag: string;
    title: string;
    posterUrl?: string | null;
    webGlbUrl?: string | null;
    webUsdzUrl?: string | null;
    variants?: Item3DVariant[];
    mode: SpecimenMode;
    scrollProgressRef?: React.MutableRefObject<number>;
    theme: TagTheme;
    arReady?: boolean;
    hasHexMap?: boolean;
    shareUrl?: string;
    sizeCm?: { x?: number | null; height?: number | null; z?: number | null } | null;
    triangles?: number | null;
    /** Optional stone palette shades for the lazy mineral loading veil. */
    shades?: readonly string[];
    /** Reports stage load lifecycle so parent chrome (e.g. BorderBeam) can react. */
    onStatusChange?: (status: 'loading' | 'ready' | 'error') => void;
    /** Hide AR button when embedded as a compact preview (e.g. catalog cover hero). */
    compact?: boolean;
    /** Pause animation loop when covered or offscreen (saves GPU/CPU). */
    paused?: boolean;
    /** Optional callback when user wants to open full item page from compact showcase. */
    onOpenItem?: () => void;
}

export const SpecimenStage3D: React.FC<SpecimenStage3DProps> = ({
    tag,
    title,
    posterUrl,
    webGlbUrl,
    webUsdzUrl,
    variants = [],
    mode,
    scrollProgressRef,
    theme,
    arReady = false,
    hasHexMap = false,
    shareUrl,
    shades,
    onStatusChange,
    compact = false,
    paused = false,
}) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const sceneRef = useRef<SpecimenScene | null>(null);
    const [selectedName, setSelectedName] = useState<string>('');
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [retryTick, setRetryTick] = useState(0);
    const [userControlled, setUserControlled] = useState(false);
    const [arLoading, setArLoading] = useState(false);

    const activeVariant = useMemo(() => {
        if (!variants.length) return null;
        return variants.find(v => v.name === selectedName) ?? variants[0];
    }, [variants, selectedName]);

    const pieceNumbers = useMemo(
        () => Array.from(new Set(variants.map(v => v.piece))).sort((a, b) => a - b),
        [variants],
    );
    const hasMixedLit = useMemo(
        () => variants.some(v => v.lit) && variants.some(v => !v.lit),
        [variants],
    );
    const maxPiece = useMemo(
        () => variants.reduce((m, v) => Math.max(m, v.piece), 1),
        [variants],
    );

    // Reset variant selection when tag changes
    useEffect(() => {
        setSelectedName('');
        setUserControlled(false);
    }, [tag]);

    // Mount Three.js scene once per stage mode
    useEffect(() => {
        const el = hostRef.current;
        if (!el) return;
        let disposed = false;

        import('./specimenScene').then(({ SpecimenScene: SceneClass }) => {
            if (disposed || !hostRef.current) return;
            const inst = new SceneClass(hostRef.current, {
                mode,
                theme,
                paused,
                onInteractionChange: setUserControlled,
            });
            sceneRef.current = inst;
        }).catch(() => {
            if (!disposed) setStatus('error');
        });

        return () => {
            disposed = true;
            sceneRef.current?.dispose();
            sceneRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode]);

    // Keep lighting & contact shadow synced with Light/Dark theme switch
    useEffect(() => {
        sceneRef.current?.setTheme(theme);
    }, [theme]);

    // Pause WebGL render loop when covered by an overlay or modal
    useEffect(() => {
        sceneRef.current?.setPaused(Boolean(paused));
    }, [paused]);

    // Sample scrollProgressRef on animation frames without touching React state
    useEffect(() => {
        if (mode !== 'scroll' || !scrollProgressRef || paused) return;
        let raf = 0;
        const loop = () => {
            sceneRef.current?.setScrollProgress(scrollProgressRef.current);
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf);
    }, [mode, scrollProgressRef]);

    // Load active GLB into scene
    useEffect(() => {
        let alive = true;
        const isMain = !activeVariant || activeVariant.isMain;
        const glbOverride = isMain ? webGlbUrl : null;
        const variantName = isMain ? null : activeVariant.name;

        setStatus('loading');
        setUserControlled(false);

        const waitForScene = async () => {
            for (let i = 0; i < 60 && !sceneRef.current && alive; i++) {
                await new Promise(r => setTimeout(r, 40));
            }
            return sceneRef.current;
        };

        (async () => {
            const [glbUrl, scene] = await Promise.all([
                arModelUrl(tag, 'glb', glbOverride, variantName),
                waitForScene(),
            ]);
            if (!alive || !scene) return;
            scene.setTheme(theme);
            await scene.load(glbUrl);
            if (!alive) return;
            setStatus('ready');
        })().catch(() => {
            if (alive) setStatus('error');
        });

        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tag, activeVariant?.name, webGlbUrl, retryTick]);

    const handleResetView = useCallback(() => {
        sceneRef.current?.resetToAuto();
    }, []);

    const handleSelectPiece = useCallback((piece: number) => {
        const wantLit = activeVariant?.lit ?? false;
        const next = variants.find(v => v.piece === piece && v.lit === wantLit)
            ?? variants.find(v => v.piece === piece);
        if (next) setSelectedName(next.name);
    }, [variants, activeVariant?.lit]);

    const handleSelectLit = useCallback((lit: boolean) => {
        const piece = activeVariant?.piece ?? 1;
        const next = variants.find(v => v.piece === piece && v.lit === lit);
        if (next) setSelectedName(next.name);
    }, [variants, activeVariant?.piece]);

    const handleArTap = useCallback(async () => {
        if (arLoading) return;
        const isMain = !activeVariant || activeVariant.isMain;
        const variantName = isMain ? null : activeVariant.name;
        const usdzOverride = isMain ? webUsdzUrl : null;
        const glbOverride = isMain ? webGlbUrl : null;

        setArLoading(true);
        try {
            await launchArForTag({
                tag,
                title,
                webUsdzUrl: usdzOverride,
                webGlbUrl: glbOverride,
                variantName,
                shareUrl,
            });
        } finally {
            setArLoading(false);
        }
    }, [arLoading, activeVariant, tag, webUsdzUrl, webGlbUrl, title, shareUrl]);

    useEffect(() => {
        onStatusChange?.(status);
    }, [status, onStatusChange]);

    const showVariants = !compact && variants.length > 1;
    const currentPiece = activeVariant?.piece ?? 1;
    const canUnlit = variants.some(v => v.piece === currentPiece && !v.lit);
    const canLit = variants.some(v => v.piece === currentPiece && v.lit);
    const arPageHref = `./ar.html?tagid=${encodeURIComponent(tag)}`;

    return (
        <div
            className={`sp3d ${compact ? 'sp3d--compact' : ''} ${status === 'ready' ? 'is-ready' : ''}`}
            data-mode={mode}
            role="region"
            aria-label={`${title} 3D model`}
        >
            {posterUrl && (
                <img
                    className="sp3d-poster"
                    src={posterUrl}
                    alt={title}
                    decoding="async"
                />
            )}

            <div ref={hostRef} className="sp3d-canvas-host" />

            {status === 'loading' && (
                <div className="sp3d-shimmer" aria-hidden="true" />
            )}

            {status === 'loading' && (
                <div className="sp3d-status onyx-glass" role="status" aria-live="polite">
                    <span className="sp3d-status-bar" aria-hidden="true" />
                    <span>Loading 3D</span>
                </div>
            )}

            {status === 'error' && (
                <div className="sp3d-error onyx-glass" role="status">
                    <span>3D preview unavailable</span>
                    <button type="button" className="sp3d-chip" onClick={() => setRetryTick(t => t + 1)}>
                        <RotateCw size={14} strokeWidth={2} aria-hidden="true" />
                        Retry
                    </button>
                </div>
            )}

            {userControlled && status === 'ready' && (
                <button
                    type="button"
                    className="sp3d-reset onyx-glass"
                    onClick={handleResetView}
                    aria-label="Reset camera angle"
                >
                    <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
                    <span>Reset angle</span>
                </button>
            )}

            {!compact && (
                <div className="sp3d-hud">
                    {showVariants && (
                        <div className="sp3d-variants onyx-glass" role="group" aria-label="Model options">
                            {maxPiece > 1 && (
                                <div className="sp3d-pieces">
                                    {pieceNumbers.map(piece => (
                                        <button
                                            key={piece}
                                            type="button"
                                            className={`sp3d-pill ${currentPiece === piece ? 'is-active' : ''}`}
                                            aria-pressed={currentPiece === piece}
                                            onClick={() => handleSelectPiece(piece)}
                                        >
                                            #{piece}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {hasMixedLit && (
                                <div className="sp3d-lit">
                                    <button
                                        type="button"
                                        className={`sp3d-pill ${!activeVariant?.lit ? 'is-active' : ''}`}
                                        disabled={!canUnlit}
                                        aria-pressed={!activeVariant?.lit}
                                        onClick={() => handleSelectLit(false)}
                                    >
                                        <Sun size={14} strokeWidth={2} aria-hidden="true" />
                                        <span>Daylight</span>
                                    </button>
                                    <button
                                        type="button"
                                        className={`sp3d-pill ${activeVariant?.lit ? 'is-active' : ''}`}
                                        disabled={!canLit}
                                        aria-pressed={Boolean(activeVariant?.lit)}
                                        onClick={() => handleSelectLit(true)}
                                    >
                                        <Lightbulb size={14} strokeWidth={2} aria-hidden="true" />
                                        <span>Lit</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {(arReady || webUsdzUrl) && (
                        <div className="sp3d-actions">
                            <button
                                type="button"
                                className="sp3d-ar-cta"
                                onClick={handleArTap}
                                disabled={arLoading}
                            >
                                <View size={16} strokeWidth={2.2} aria-hidden="true" />
                                <span>{arLoading ? 'Preparing AR' : 'View in AR'}</span>
                            </button>
                            {hasHexMap && !IS_IOS && (
                                <a href={arPageHref} className="sp3d-card-link onyx-glass">
                                    <ScanLine size={15} strokeWidth={2} aria-hidden="true" />
                                    <span>AR Card</span>
                                </a>
                            )}
                        </div>
                    )}
                </div>
            )}

            {status === 'ready' && !userControlled && (
                <p className="sp3d-hint" aria-hidden="true">
                    {mode === 'scroll' ? 'Drag to orbit' : 'Drag to inspect'}
                </p>
            )}
        </div>
    );
};

export default SpecimenStage3D;
