// Living pixel-dithered onyx color-shift bar using the exact 8-bit indexed palette
// cycling engine from OnyxChan's face (src/lib/livingStone.ts + ChanFace.tsx).
// Zero WebGL overhead; all onscreen bars share one 30 fps RAF loop via onStoneTick.
import React, { useEffect, useMemo, useRef } from 'react';
import { BAYER, onStoneTick, pack, wrap } from '../../lib/livingStone';
import { safeHex } from './catalogModel';

const STEPS = 64;
const HALF = 32;
const TAU = Math.PI * 2;
const FALLBACK_SHADES = ['#c89b52', '#e8d6b3', '#7a5230', '#4f6d5c'];

// Deterministic lattice/fbm noise for organic stone banding (same family as ChanFace.tsx)
const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
};
const lattice = (x: number, y: number) => (hash(x, y) & 65535) / 32767.5 - 1;
const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = (x - i) ** 2 * (3 - 2 * (x - i));
    const v = (y - j) ** 2 * (3 - 2 * (y - j));
    const a = lattice(i, j), b = lattice(i + 1, j), c = lattice(i, j + 1), d = lattice(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x: number, y: number) =>
    noise(x, y) * 0.6 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.28 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.12;

const mapCache = new Map<string, Uint8Array>();

function buildBandMap(w: number, h: number, variant: 'ribbon' | 'bar' | 'hairline'): Uint8Array {
    const key = `${w}x${h}:${variant}`;
    const cached = mapCache.get(key);
    if (cached) return cached;

    const map = new Uint8Array(w * h);
    const freqX = variant === 'hairline' ? 2.4 : variant === 'ribbon' ? 1.8 : 2.1;
    const freqY = variant === 'hairline' ? 0.5 : 1.4;
    const warp = variant === 'hairline' ? 0.04 : 0.11;

    for (let j = 0; j < h; j++) {
        const ny = (j + 0.5) / h;
        for (let i = 0; i < w; i++) {
            const nx = (i + 0.5) / w;
            const lace =
                variant === 'hairline'
                    ? 0.01 * noise(nx * 24, ny * 6)
                    : 0.018 * Math.abs(noise(nx * 14, ny * 5 + 31)) + 0.006 * noise(nx * 36, ny * 24);
            // Horizontal strata flowing along X with organic stone turbulence
            const p = nx * 1.15 + warp * fbm(nx * freqX * 2.2, ny * freqY + 7) + lace;
            const dither = (BAYER[(j & 3) * 4 + (i & 3)] + 0.5) / 16 - 0.5;
            map[j * w + i] = Math.floor((p + 8) * STEPS + dither) & (STEPS - 1);
        }
    }
    mapCache.set(key, map);
    return map;
}

function expandPalette(shades: readonly string[]): number[] {
    const valid = shades.map(safeHex).filter((c): c is string => Boolean(c));
    const src = valid.length >= 2 ? valid : valid.length === 1 ? [valid[0], FALLBACK_SHADES[1], valid[0]] : FALLBACK_SHADES;
    const rgbInts = src.map(h => parseInt(h.slice(1), 16));
    const out = new Array<number>(HALF);
    const last = rgbInts.length - 1;
    for (let i = 0; i < HALF; i++) {
        const u = (i / (HALF - 1)) * last;
        const a = Math.min(last, Math.floor(u));
        const b = Math.min(last, a + 1);
        const f = u - a;
        const pa = rgbInts[a];
        const pb = rgbInts[b];
        const r = Math.round(((pa >> 16) & 255) + (((pb >> 16) & 255) - ((pa >> 16) & 255)) * f);
        const g = Math.round(((pa >> 8) & 255) + (((pb >> 8) & 255) - ((pa >> 8) & 255)) * f);
        const bl = Math.round((pa & 255) + ((pb & 255) - (pa & 255)) * f);
        out[i] = (r << 16) | (g << 8) | bl;
    }
    return out;
}

export interface LivingStoneBarProps {
    shades: readonly string[];
    width?: number;
    height?: number;
    speed?: number;
    variant?: 'ribbon' | 'bar' | 'hairline';
    className?: string;
    ariaLabel?: string;
}

export const LivingStoneBar: React.FC<LivingStoneBarProps> = ({
    shades,
    width = 240,
    height = 24,
    speed = 5.5,
    variant = 'bar',
    className = '',
    ariaLabel,
}) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const phaseRef = useRef({ shift: 0, light: 0 });
    const shadeKey = shades.join('|');
    const palette32 = useMemo(() => expandPalette(shades), [shadeKey]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const cx = canvas?.getContext('2d');
        if (!canvas || !cx) return;

        const map = buildBandMap(width, height, variant);
        const img = cx.createImageData(width, height);
        const buf = new Uint32Array(img.data.buffer);
        const pal = new Uint32Array(STEPS);

        const paint = (dt: number) => {
            const at = phaseRef.current;
            at.shift = wrap(at.shift + speed * dt, STEPS);
            at.light = wrap(at.light + speed * 1.65 * dt, STEPS);
            for (let k = 0; k < STEPS; k++) {
                const pos = (k + at.shift) % STEPS;
                const i = Math.floor(pos);
                const f = pos - i;
                const j = (i + 1) % STEPS;
                // Ping-pong 0..31..0 for seamless cyclic flow with zero seam
                const p = palette32[i < HALF ? i : STEPS - 1 - i];
                const q = palette32[j < HALF ? j : STEPS - 1 - j];
                const crest = 0.5 + 0.5 * Math.cos(((k + at.light) * TAU) / STEPS);
                const gain = Math.min(1.0, 0.8 + 0.24 * crest ** 3);
                const r = (p >> 16) & 255;
                const g = (p >> 8) & 255;
                const b = p & 255;
                pal[k] = pack(
                    (r + (((q >> 16) & 255) - r) * f) * gain,
                    (g + (((q >> 8) & 255) - g) * f) * gain,
                    (b + ((q & 255) - b) * f) * gain,
                );
            }
            for (let n = 0; n < map.length; n++) buf[n] = pal[map[n]];
            cx.putImageData(img, 0, 0);
        };

        paint(0);
        if (typeof IntersectionObserver === 'undefined') {
            return onStoneTick(paint);
        }
        let stop: (() => void) | undefined;
        const io = new IntersectionObserver(([entry]) => {
            stop?.();
            stop = entry.isIntersecting ? onStoneTick(paint) : undefined;
        });
        io.observe(canvas);
        return () => {
            io.disconnect();
            stop?.();
        };
    }, [palette32, width, height, speed, variant]);

    return (
        <canvas
            ref={canvasRef}
            width={width}
            height={height}
            className={`living-stone-bar living-stone-bar--${variant} ${className}`.trim()}
            role={ariaLabel ? 'img' : undefined}
            aria-label={ariaLabel}
            aria-hidden={ariaLabel ? undefined : true}
            style={{ imageRendering: 'pixelated' }}
        />
    );
};

export default LivingStoneBar;
