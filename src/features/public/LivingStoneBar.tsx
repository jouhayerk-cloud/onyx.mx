// Living pixel-dithered onyx vein bar using the exact 8-bit indexed palette cycling
// engine from OnyxChan's face (src/lib/livingStone.ts + ChanFace.tsx).
// When an item hex map is supplied, extracts the richest real stone cross-section
// into 32 crisp nearest-picked bands and modulates the vein field by the piece's
// actual photographed luminance rhythm. Zero WebGL; one shared 30 fps RAF loop.
import React, { useEffect, useMemo, useRef } from 'react';
import { BAYER, onStoneTick, pack, wrap } from '../../lib/livingStone';
import { isHexMapBackground } from '../../lib/canonicalColors';
import { parseHexMapString } from '../../lib/axonometric';
import { safeHex } from './catalogModel';

const STEPS = 64;
const HALF = 32;
const TAU = Math.PI * 2;
const FALLBACK_SHADES = ['#c89b52', '#e8d6b3', '#7a5230', '#4f6d5c'];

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

const lum = (rgb: number) =>
    0.299 * ((rgb >> 16) & 255) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255);

const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

interface ParsedGrid {
    cols: number;
    rows: number;
    rgb: Int32Array; // -1 for background/invalid, else 0xRRGGBB
    seed: number;
    minC: number;
    maxC: number;
    minR: number;
    maxR: number;
    stoneCount: number;
}

function parseHexGrid(hexMap: string): ParsedGrid | null {
    const raw = (hexMap || '').trim();
    if (!raw) return null;
    const m = /^(\d+)x(\d+):([\s\S]+)$/.exec(raw);
    const body = m ? m[3] : raw;
    const cells = parseHexMapString(body);
    if (cells.length < 4) return null;

    let cols = m ? parseInt(m[1], 10) : Math.round(Math.sqrt(cells.length));
    let rows = m ? parseInt(m[2], 10) : Math.ceil(cells.length / Math.max(1, cols));
    if (cols < 1 || rows < 1) return null;
    const total = Math.min(cells.length, cols * rows);
    if (total < 4) return null;

    const rgb = new Int32Array(cols * rows);
    rgb.fill(-1);
    let minC = cols, maxC = -1, minR = rows, maxR = -1;
    let stoneCount = 0;
    let h = 2166136261 >>> 0;

    for (let idx = 0; idx < total; idx++) {
        const hex = safeHex(cells[idx]);
        if (!hex) continue;
        const val = parseInt(hex.slice(1), 16);
        const r = (val >> 16) & 255;
        const g = (val >> 8) & 255;
        const b = val & 255;
        if (isHexMapBackground(r, g, b)) continue;
        rgb[idx] = val;
        const c = idx % cols;
        const rw = (idx - c) / cols;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
        if (rw < minR) minR = rw;
        if (rw > maxR) maxR = rw;
        stoneCount++;
        if ((idx & 7) === 0) {
            h ^= val;
            h = Math.imul(h, 16777619) >>> 0;
        }
    }
    if (stoneCount < 4) return null;
    return { cols, rows, rgb, seed: h >>> 0, minC, maxC, minR, maxR, stoneCount };
}

function sliceStdScore(pixels: number[], spanLen: number): number {
    if (pixels.length < 6) return 0;
    let sum = 0;
    for (let i = 0; i < pixels.length; i++) sum += lum(pixels[i]);
    const mean = sum / pixels.length;
    let varSum = 0;
    for (let i = 0; i < pixels.length; i++) {
        const d = lum(pixels[i]) - mean;
        varSum += d * d;
    }
    const std = Math.sqrt(varSum / pixels.length);
    const coverage = pixels.length / Math.max(1, spanLen);
    return std * (0.4 + 0.6 * coverage);
}

function boostLowContrast(palette: number[]): number[] {
    let minL = 255, maxL = 0, sumL = 0;
    for (const p of palette) {
        const l = lum(p);
        if (l < minL) minL = l;
        if (l > maxL) maxL = l;
        sumL += l;
    }
    if (maxL - minL >= 28) return palette;
    const meanL = sumL / palette.length;
    const k = 1.28;
    return palette.map(p => {
        const l = lum(p);
        const target = Math.max(0, Math.min(255, meanL + (l - meanL) * k));
        const delta = target - l;
        const r = clampByte(((p >> 16) & 255) + delta);
        const g = clampByte(((p >> 8) & 255) + delta);
        const b = clampByte((p & 255) + delta);
        return (r << 16) | (g << 8) | b;
    });
}

function buildSteppedFallbackPalette(shades: readonly string[]): number[] {
    const valid = shades.map(safeHex).filter((c): c is string => Boolean(c));
    const src = valid.length >= 2 ? valid : valid.length === 1 ? [valid[0], FALLBACK_SHADES[1], valid[0]] : FALLBACK_SHADES;
    const rgbInts = src.map(h => parseInt(h.slice(1), 16));
    const out = new Array<number>(HALF);
    const count = rgbInts.length;

    // Distinct stepped mineral strata (nearest-band jumps + subtle seam inflections)
    for (let i = 0; i < HALF; i++) {
        const band = Math.min(count - 1, Math.floor((i / HALF) * count));
        const base = rgbInts[band];
        const posInBand = ((i / HALF) * count) - band;
        let mult = 1.0;
        // Subtle dark/light calcite seam at band transitions so bands stay distinct
        if (posInBand < 0.14) mult = 0.84;
        else if (posInBand > 0.86) mult = 1.09;
        else if ((i % 7) === 3) mult = 0.93;
        const r = clampByte(((base >> 16) & 255) * mult);
        const g = clampByte(((base >> 8) & 255) * mult);
        const b = clampByte((base & 255) * mult);
        out[i] = (r << 16) | (g << 8) | b;
    }
    return boostLowContrast(out);
}

function buildHexVeinPalette(grid: ParsedGrid | null, shades: readonly string[]): number[] {
    if (!grid) return buildSteppedFallbackPalette(shades);

    const { cols, rows, rgb, minC, maxC, minR, maxR } = grid;
    const bw = maxC - minC + 1;
    const bh = maxR - minR + 1;
    let bestScore = -1;
    let bestSlice: number[] = [];

    const trySlice = (pixels: number[], spanLen: number) => {
        const s = sliceStdScore(pixels, spanLen);
        if (s > bestScore) {
            bestScore = s;
            bestSlice = pixels;
        }
    };

    // Scan horizontal slices across middle 20%-80% of stone box
    const rowSteps = Math.min(9, bh);
    for (let s = 0; s < rowSteps; s++) {
        const frac = rowSteps === 1 ? 0.5 : 0.2 + (0.6 * s) / (rowSteps - 1);
        const r = Math.min(maxR, Math.max(minR, Math.round(minR + frac * (bh - 1))));
        const line: number[] = [];
        for (let c = minC; c <= maxC; c++) {
            const v = rgb[r * cols + c];
            if (v >= 0) line.push(v);
        }
        trySlice(line, bw);
    }

    // Scan vertical slices across middle 20%-80% of stone box
    const colSteps = Math.min(9, bw);
    for (let s = 0; s < colSteps; s++) {
        const frac = colSteps === 1 ? 0.5 : 0.2 + (0.6 * s) / (colSteps - 1);
        const c = Math.min(maxC, Math.max(minC, Math.round(minC + frac * (bw - 1))));
        const line: number[] = [];
        for (let r = minR; r <= maxR; r++) {
            const v = rgb[r * cols + c];
            if (v >= 0) line.push(v);
        }
        trySlice(line, bh);
    }

    // Scan both main diagonals across stone box
    const diagLen = Math.max(bw, bh);
    const d1: number[] = [];
    const d2: number[] = [];
    for (let k = 0; k < diagLen; k++) {
        const u = diagLen === 1 ? 0 : k / (diagLen - 1);
        const r = Math.round(minR + u * (bh - 1));
        const c1 = Math.round(minC + u * (bw - 1));
        const c2 = Math.round(maxC - u * (bw - 1));
        const v1 = rgb[r * cols + c1];
        const v2 = rgb[r * cols + c2];
        if (v1 >= 0) d1.push(v1);
        if (v2 >= 0) d2.push(v2);
    }
    trySlice(d1, diagLen);
    trySlice(d2, diagLen);

    // Fallback: collect stone pixels in spatial scan order if slices were sparse
    if (bestSlice.length < 6) {
        bestSlice = [];
        for (let r = minR; r <= maxR; r++) {
            for (let c = minC; c <= maxC; c++) {
                const v = rgb[r * cols + c];
                if (v >= 0) bestSlice.push(v);
            }
        }
    }
    if (!bestSlice.length) return buildSteppedFallbackPalette(shades);

    // Crisp nearest-neighbor pick into 32 slots (no linear smear between veins!)
    const last = bestSlice.length - 1;
    const out = new Array<number>(HALF);
    for (let i = 0; i < HALF; i++) {
        const idx = last === 0 ? 0 : Math.round((i / (HALF - 1)) * last);
        out[i] = bestSlice[idx];
    }
    return boostLowContrast(out);
}

const mapCache = new Map<string, Uint8Array>();

function buildSpatialLumSampler(grid: ParsedGrid | null): ((u: number, v: number) => number) | null {
    if (!grid || grid.cols < 8 || grid.rows < 8) return null;
    const { cols, rows, rgb, minC, maxC, minR, maxR } = grid;
    const bw = maxC - minC + 1;
    const bh = maxR - minR + 1;
    if (bw < 6 || bh < 6) return null;

    let minL = 255, maxL = 0, sumL = 0, n = 0;
    for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
            const v = rgb[r * cols + c];
            if (v < 0) continue;
            const l = lum(v);
            if (l < minL) minL = l;
            if (l > maxL) maxL = l;
            sumL += l;
            n++;
        }
    }
    if (n < 12) return null;
    const meanL = sumL / n;
    const span = Math.max(18, maxL - minL);

    return (u: number, v: number) => {
        const cu = Math.min(1, Math.max(0, u));
        const cv = Math.min(1, Math.max(0, v));
        const c = Math.min(maxC, Math.max(minC, Math.round(minC + cu * (bw - 1))));
        const r = Math.min(maxR, Math.max(minR, Math.round(minR + cv * (bh - 1))));
        const px = rgb[r * cols + c];
        if (px < 0) return 0;
        return Math.max(-0.5, Math.min(0.5, (lum(px) - meanL) / span));
    };
}

function buildVeinMap(
    w: number,
    h: number,
    variant: 'ribbon' | 'bar' | 'hairline',
    hexSeed: number,
    grid: ParsedGrid | null,
): Uint8Array {
    const cacheKey = grid ? '' : `${w}x${h}:${variant}:${hexSeed % 97}`;
    if (cacheKey) {
        const cached = mapCache.get(cacheKey);
        if (cached) return cached;
    }

    const map = new Uint8Array(w * h);
    const s = (hexSeed % 97) * 0.37;
    const lumSample = buildSpatialLumSampler(grid);

    for (let j = 0; j < h; j++) {
        const nv = (j + 0.5) / h;
        const y = (j + 0.5 - h * 0.5) / h;
        for (let i = 0; i < w; i++) {
            const nu = (i + 0.5) / w;
            // Aspect-true coordinates divided by h so veins never stretch horizontally
            const x = (i + 0.5 - w * 0.5) / h;
            const wx = fbm(x * 0.55 + 3.1 + s, y * 1.25 + 7.4);
            const wy = fbm(x * 0.78 + 11.3, y * 1.55 + 2.7 + s);
            const lace =
                variant === 'hairline'
                    ? 0.04 * Math.abs(noise(x * 6.0, y * 4.0 + s))
                    : 0.11 * Math.abs(noise(x * 3.8 + wx * 1.5, y * 5.2 + wy * 1.4 + 40))
                      + 0.04 * noise(x * 11.0 + s, y * 11.0);
            let strata =
                variant === 'hairline'
                    ? y * 1.2 + x * 0.38 + 0.25 * fbm(x * 1.1 + s, y * 1.6) + lace
                    : y * 1.38 + x * 0.26 + 0.42 * fbm(x * 0.7 + wx * 0.85, y * 1.65 + wy * 0.75 + 11 + s) + lace;
            if (lumSample) {
                strata += 0.18 * lumSample(nu, nv);
            }
            const dither = (BAYER[(j & 3) * 4 + (i & 3)] + 0.5) / 16 - 0.5;
            map[j * w + i] = wrap(Math.floor((strata + 8) * STEPS + dither), STEPS);
        }
    }

    if (cacheKey) {
        if (mapCache.size > 24) mapCache.clear();
        mapCache.set(cacheKey, map);
    }
    return map;
}

export interface LivingStoneBarProps {
    shades: readonly string[];
    hexMap?: string | null;
    width?: number;
    height?: number;
    speed?: number;
    variant?: 'ribbon' | 'bar' | 'hairline';
    className?: string;
    ariaLabel?: string;
}

export const LivingStoneBar: React.FC<LivingStoneBarProps> = ({
    shades,
    hexMap = null,
    width,
    height,
    speed = 7,
    variant = 'bar',
    className = '',
    ariaLabel,
}) => {
    const w = width ?? (variant === 'ribbon' ? 220 : 180);
    const h = height ?? (variant === 'ribbon' ? 28 : variant === 'hairline' ? 6 : 22);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const phaseRef = useRef({ shift: 0, light: 0 });
    const shadeKey = shades.join('|');

    const parsedGrid = useMemo(() => (hexMap ? parseHexGrid(hexMap) : null), [hexMap]);
    const hexSeed = useMemo(() => {
        if (parsedGrid) return parsedGrid.seed;
        let hv = 2166136261 >>> 0;
        for (let i = 0; i < shadeKey.length; i++) {
            hv ^= shadeKey.charCodeAt(i);
            hv = Math.imul(hv, 16777619) >>> 0;
        }
        return hv >>> 0;
    }, [parsedGrid, shadeKey]);

    const palette32 = useMemo(() => buildHexVeinPalette(parsedGrid, shades), [parsedGrid, shadeKey]);
    const veinMap = useMemo(
        () => buildVeinMap(w, h, variant, hexSeed, parsedGrid),
        [w, h, variant, hexSeed, parsedGrid],
    );

    useEffect(() => {
        const canvas = canvasRef.current;
        const cx = canvas?.getContext('2d');
        if (!canvas || !cx) return;

        const img = cx.createImageData(w, h);
        const buf = new Uint32Array(img.data.buffer);
        const pal = new Uint32Array(STEPS);

        const paint = (dt: number) => {
            const at = phaseRef.current;
            at.shift = wrap(at.shift + speed * dt, STEPS);
            at.light = wrap(at.light + speed * 1.85 * dt, STEPS);
            for (let k = 0; k < STEPS; k++) {
                const pos = (k + at.shift) % STEPS;
                const i = Math.floor(pos);
                const f = pos - i;
                const j = (i + 1) % STEPS;
                // Ping-pong 0..31..0 for seamless cyclic flow with zero seam
                const p = palette32[i < HALF ? i : STEPS - 1 - i];
                const q = palette32[j < HALF ? j : STEPS - 1 - j];
                const crest = 0.5 + 0.5 * Math.cos(((k + at.light) * TAU) / STEPS);
                const gain = Math.min(1.04, 0.72 + 0.34 * crest ** 3);
                const r = (p >> 16) & 255;
                const g = (p >> 8) & 255;
                const b = p & 255;
                pal[k] = pack(
                    (r + (((q >> 16) & 255) - r) * f) * gain,
                    (g + (((q >> 8) & 255) - g) * f) * gain,
                    (b + ((q & 255) - b) * f) * gain,
                );
            }
            for (let n = 0; n < veinMap.length; n++) buf[n] = pal[veinMap[n]];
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
    }, [palette32, veinMap, w, h, speed]);

    return (
        <canvas
            ref={canvasRef}
            width={w}
            height={h}
            className={`living-stone-bar living-stone-bar--${variant} ${className}`.trim()}
            role={ariaLabel ? 'img' : undefined}
            aria-label={ariaLabel}
            aria-hidden={ariaLabel ? undefined : true}
            style={{ imageRendering: 'pixelated' }}
        />
    );
};

export default LivingStoneBar;
