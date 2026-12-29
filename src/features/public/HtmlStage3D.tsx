// Embeds one of the 28 procedural Three.js HTML viewers (public/models/3d/<TAG>.html?embed=1)
// inside the same Apple Store Studio stage frame used by SpecimenStage3D.
// Communicates theme, scroll progress, backlight, and user-orbit state via postMessage.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lightbulb, RotateCcw } from 'lucide-react';
import { html3dEmbedUrl } from './html3dFallback';
import type { TagTheme } from './ThemeSwitcher';
import './SpecimenStage3D.css';

export interface HtmlStage3DProps {
    tag: string;
    title: string;
    posterUrl?: string | null;
    theme: TagTheme;
    scrollProgressRef?: React.MutableRefObject<number>;
}

export const HtmlStage3D: React.FC<HtmlStage3DProps> = ({
    tag,
    title,
    posterUrl,
    theme,
    scrollProgressRef,
}) => {
    const frameRef = useRef<HTMLIFrameElement | null>(null);
    const initialThemeRef = useRef<TagTheme>(theme);
    const lastScrollRef = useRef<number>(-1);
    const [ready, setReady] = useState(false);
    const [userControlled, setUserControlled] = useState(false);
    const [backlightOn, setBacklightOn] = useState(true);

    const src = html3dEmbedUrl(tag, initialThemeRef.current);

    useEffect(() => {
        setReady(false);
        setUserControlled(false);
        setBacklightOn(true);
        lastScrollRef.current = -1;
    }, [tag]);

    // Sync Light/Dark backdrop live into the embedded iframe
    useEffect(() => {
        if (!ready) return;
        frameRef.current?.contentWindow?.postMessage({ type: 'onyx:theme', theme }, '*');
    }, [ready, theme]);

    // Stream scroll progress updates without React re-renders
    useEffect(() => {
        if (!ready || !scrollProgressRef) return;
        let raf = 0;
        const loop = () => {
            const next = scrollProgressRef.current;
            if (Math.abs(next - lastScrollRef.current) > 0.001) {
                lastScrollRef.current = next;
                frameRef.current?.contentWindow?.postMessage({ type: 'onyx:scroll', progress: next }, '*');
            }
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf);
    }, [ready, scrollProgressRef]);

    // Listen for user orbit notifications from the iframe
    useEffect(() => {
        const onMsg = (e: MessageEvent) => {
            if (e.source !== frameRef.current?.contentWindow) return;
            const d = e.data;
            if (d && typeof d === 'object' && d.type === 'onyx:userOrbit') {
                setUserControlled(Boolean(d.active));
            }
        };
        window.addEventListener('message', onMsg);
        return () => window.removeEventListener('message', onMsg);
    }, []);

    const handleLoad = useCallback(() => {
        setReady(true);
        frameRef.current?.contentWindow?.postMessage({ type: 'onyx:theme', theme }, '*');
        if (scrollProgressRef) {
            frameRef.current?.contentWindow?.postMessage({ type: 'onyx:scroll', progress: scrollProgressRef.current }, '*');
        }
    }, [theme, scrollProgressRef]);

    const handleReset = useCallback(() => {
        frameRef.current?.contentWindow?.postMessage({ type: 'onyx:reset' }, '*');
        setUserControlled(false);
    }, []);

    const handleToggleBacklight = useCallback(() => {
        setBacklightOn(prev => {
            const next = !prev;
            frameRef.current?.contentWindow?.postMessage({ type: 'onyx:backlight', on: next }, '*');
            return next;
        });
    }, []);

    return (
        <div
            className={`sp3d ${ready ? 'is-ready' : ''}`}
            data-mode="scroll"
            role="region"
            aria-label={`${title} 3D preview`}
        >
            {posterUrl && (
                <img className="sp3d-poster" src={posterUrl} alt={title} decoding="async" />
            )}

            <div className="sp3d-canvas-host">
                <iframe
                    ref={frameRef}
                    src={src}
                    title={`${title} interactive 3D preview`}
                    onLoad={handleLoad}
                    loading="eager"
                    sandbox="allow-scripts allow-same-origin"
                    style={{ width: '100%', height: '100%', border: 0, display: 'block', background: 'transparent' }}
                />
            </div>

            {!ready && (
                <div className="sp3d-status onyx-glass" role="status" aria-live="polite">
                    <span className="sp3d-status-bar" aria-hidden="true" />
                    <span>Loading 3D preview</span>
                </div>
            )}

            {userControlled && ready && (
                <button
                    type="button"
                    className="sp3d-reset onyx-glass"
                    onClick={handleReset}
                    aria-label="Reset camera angle"
                >
                    <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
                    <span>Reset angle</span>
                </button>
            )}

            {ready && (
                <>
                    {!userControlled && (
                        <p className="sp3d-hint" aria-hidden="true">Drag to orbit</p>
                    )}
                    <div className="sp3d-hud">
                        <div className="sp3d-variants onyx-glass">
                            <button
                                type="button"
                                className={`sp3d-pill ${backlightOn ? 'is-active' : ''}`}
                                aria-pressed={backlightOn}
                                onClick={handleToggleBacklight}
                            >
                                <Lightbulb size={14} strokeWidth={2} aria-hidden="true" />
                                <span>{backlightOn ? 'Backlight on' : 'Backlight off'}</span>
                            </button>
                        </div>
                        <span className="sp3d-card-link onyx-glass" aria-hidden="true">
                            Interactive 3D
                        </span>
                    </div>
                </>
            )}
        </div>
    );
};

export default HtmlStage3D;
