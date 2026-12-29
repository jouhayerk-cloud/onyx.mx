// Lazy WebGL mineral shimmer veil powered by img-fx (ImageGeneration).
// Always loaded via React.lazy() and unmounted as soon as the photo/GLB finishes loading
// so dist/catalog.html stays lean and zero extra WebGL contexts persist after load.
import React, { useMemo } from 'react';
import { ImageGeneration } from 'img-fx';
import { safeHex } from './catalogModel';
import type { TagTheme } from './ThemeSwitcher';

const DEFAULT_LIGHT = ['#c89b52', '#e8d6b3', '#b8894c', '#d7cfc2', '#8f7254', '#f0ebe2', '#6a5b4a'];
const DEFAULT_DARK = ['#9e7738', '#4f463a', '#7a5a2c', '#2c3038', '#b89456', '#3a4a44', '#1d2026'];
const FULL_STYLE = { width: '100%', height: '100%' } as const;

export interface StoneFxVeilProps {
    colors?: readonly string[];
    theme: TagTheme;
    borderRadius?: number;
    className?: string;
}

export const StoneFxVeil: React.FC<StoneFxVeilProps> = ({
    colors,
    theme,
    borderRadius = 20,
    className = '',
}) => {
    const reduced =
        typeof window !== 'undefined' &&
        (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

    const palette = useMemo(() => {
        const clean = (colors ?? []).map(safeHex).filter((c): c is string => Boolean(c));
        const base = theme === 'dark' ? DEFAULT_DARK : DEFAULT_LIGHT;
        if (!clean.length) return base;
        return Array.from({ length: 7 }, (_, i) => clean[i % clean.length] ?? base[i]);
    }, [colors, theme]);

    if (reduced) return null;

    return (
        <div
            className={`stone-fx-veil ${className}`.trim()}
            aria-hidden="true"
            style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                zIndex: 2,
                borderRadius,
                overflow: 'hidden',
            }}
        >
            <ImageGeneration
                preset="sweep-gradient"
                theme={theme}
                colors={palette}
                cardBg={theme === 'dark' ? '#141416' : '#f4f4f6'}
                pixelScale={2}
                strength={0.9}
                borderRadius={borderRadius}
                style={FULL_STYLE}
            >
                <div style={FULL_STYLE} />
            </ImageGeneration>
        </div>
    );
};

export default StoneFxVeil;
