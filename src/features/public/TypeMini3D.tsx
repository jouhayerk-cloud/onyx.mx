// Lightweight 3D miniature tile for the Catalog Cover's Type directory.
// Shows the hairline icon immediately, then crossfades in the real rotating 3D model
// rendered through typeMiniRenderer's single shared offscreen WebGL context.
import React, { useEffect, useRef, useState } from 'react';
import type { CatalogFigure } from '../../lib/catalogContract';
import { classifyGeometry } from '../../lib/geometry';
import { ShapeFigure } from '../entry/hairline/ShapeFigure';
import type { Motif } from '../entry/hairline/types';
import type { MiniTheme, TileHandle } from './typeMiniRenderer';

export interface TypeMini3DProps {
    glbUrl: string | null;
    fig: CatalogFigure;
    theme: MiniTheme;
    paused?: boolean;
    hovered?: boolean;
}

export const TypeMini3D: React.FC<TypeMini3DProps> = ({ glbUrl, fig, theme, paused = false, hovered = false }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const handleRef = useRef<TileHandle | null>(null);
    const modRef = useRef<typeof import('./typeMiniRenderer') | null>(null);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        setReady(false);
        if (!glbUrl || !canvasRef.current) return;
        let disposed = false;
        let io: IntersectionObserver | undefined;
        const canvas = canvasRef.current;

        import('./typeMiniRenderer').then(mod => {
            if (disposed || !canvasRef.current) return;
            modRef.current = mod;
            mod.setTheme(theme);
            mod.setPaused(paused);
            const handle = mod.registerTile(
                canvas,
                glbUrl,
                () => { if (!disposed) setReady(true); },
                () => { if (!disposed) setReady(false); },
            );
            handleRef.current = handle;
            handle.setHovered(hovered);

            if (typeof IntersectionObserver !== 'undefined') {
                io = new IntersectionObserver(
                    ([entry]) => handle.setVisible(entry.isIntersecting),
                    { rootMargin: '80px 0px' },
                );
                io.observe(canvas);
            }
        }).catch(() => {
            if (!disposed) setReady(false);
        });

        return () => {
            disposed = true;
            io?.disconnect();
            handleRef.current?.dispose();
            handleRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [glbUrl]);

    useEffect(() => {
        modRef.current?.setTheme(theme);
    }, [theme]);

    useEffect(() => {
        modRef.current?.setPaused(paused);
    }, [paused]);

    useEffect(() => {
        handleRef.current?.setHovered(hovered);
    }, [hovered]);

    const g = classifyGeometry('', fig.typeId);

    return (
        <span className="cat-type-visual">
            <span className={`cat-type-fallback ${ready ? 'is-hidden' : ''}`} aria-hidden="true">
                <ShapeFigure
                    typeId={fig.typeId}
                    family={g.geom}
                    isMirror={g.isMirror}
                    motif={fig.motif as Motif | null | undefined}
                    holes={fig.holes}
                />
            </span>
            {glbUrl && (
                <canvas
                    ref={canvasRef}
                    width={220}
                    height={165}
                    className={`cat-type-3d-canvas ${ready ? 'is-ready' : ''}`}
                    aria-hidden="true"
                />
            )}
        </span>
    );
};

export default TypeMini3D;
