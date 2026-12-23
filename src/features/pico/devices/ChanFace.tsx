import React, { useEffect, useRef } from 'react';
import { BAYER, onStoneTick, pack, wrap } from '../../../lib/livingStone';
import { DeviceFace, type Look, type SCREEN } from './DeviceFace';
import { STONE_RGB } from './stones';
import './deviceBubble.css';

const W = 160, H = 120; // the device draws its 320x240 stone at half size
const STEPS = 64, TAU = Math.PI * 2;
// how fast the bands run with each expression, as mood_params in the firmware's onyx_stone.c; the rest run at 1
const SPEED: Record<string, number> = {
    smile: 1.6, happy: 1.6, laugh: 1.6, bliss: 1.6, sparkle: 1.6, starry: 1.6, giggle: 1.6, winking: 1.6, love: 1.3,
    listening: 2.2, curious: 2.2, thinking: -1.6, doubt: -1.6, speaking: 1.2,
    surprised: 3, gasp: 3, wow: 3, alert: 3, eureka: 3, scared: 3, angry: 2.6, error: 2.6,
    sleepy: 0.3, drowsy: 0.6, yawn: 0.6, sad: 0.6,
};

// The "Bandas" picture of the firmware's onyx_bg.c.
const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
};
const lattice = (x: number, y: number) => (hash(x, y) & 65535) / 32767.5 - 1;
const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = (x - i) ** 2 * (3 - 2 * (x - i)), v = (y - j) ** 2 * (3 - 2 * (y - j));
    const a = lattice(i, j), b = lattice(i + 1, j), c = lattice(i, j + 1), d = lattice(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x: number, y: number) => noise(x, y) * 0.6 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.28 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.12;

let bands: Uint8Array | undefined; // one palette step per pixel; the same for every stone, so drawn once
function bandMap(): Uint8Array {
    if (bands) return bands;
    bands = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const x = (i + 0.5 - W * 0.5) / H, y = (j + 0.5 - H * 0.525) / H;
        const lace = 0.018 * Math.abs(noise(x * 13, y * 5 + 40)) + 0.006 * noise(x * 40, y * 40);
        const p = y * 1.35 + 0.1 * fbm(x * 1.1, y * 2.2 + 11) + lace;
        const dither = (BAYER[(j & 3) * 4 + (i & 3)] + 0.5) / 16 - 0.5;
        bands[j * W + i] = Math.floor((p + 8) * STEPS + dither) & (STEPS - 1);
    }
    return bands;
}

const Stone: React.FC<{ stone: number; dim: boolean; still?: boolean; mood: string }> = ({ stone, dim, still, mood }) => {
    const ref = useRef<HTMLCanvasElement>(null);
    const phase = useRef({ shift: 0, light: 0 }); // kept, so waking or changing stone does not jump
    const speed = useRef(1);
    speed.current = SPEED[mood] ?? 1;
    useEffect(() => {
        const cx = ref.current?.getContext('2d');
        if (!cx) return;
        const rgb = STONE_RGB[stone - 1]?.map(h => parseInt(h.slice(1), 16));
        if (!rgb) { cx.clearRect(0, 0, W, H); return; }
        const map = bandMap(), img = cx.createImageData(W, H), buf = new Uint32Array(img.data.buffer), pal = new Uint32Array(STEPS);
        const paint = (dt: number) => {
            const at = phase.current, v = speed.current;
            at.shift = wrap(at.shift + v * dt * 9, STEPS);
            at.light = wrap(at.light + (0.6 + 0.4 * v) * dt * 18, STEPS);
            for (let k = 0; k < STEPS; k++) {
                const pos = (k + at.shift) % STEPS, i = Math.floor(pos), f = pos - i, j = (i + 1) % STEPS;
                const p = rgb[i < 32 ? i : 63 - i], q = rgb[j < 32 ? j : 63 - j]; // there and back, so no seam
                const crest = 0.5 + 0.5 * Math.cos(((k + at.light) * TAU) / STEPS);
                const gain = Math.min(1, 0.76 + 0.3 * crest ** 3); // a lamp behind the slab: only shades
                const r = p >> 16, g = (p >> 8) & 255, b = p & 255;
                pal[k] = pack((r + ((q >> 16) - r) * f) * gain, (g + (((q >> 8) & 255) - g) * f) * gain, (b + ((q & 255) - b) * f) * gain);
            }
            for (let n = 0; n < map.length; n++) buf[n] = pal[map[n]];
            cx.putImageData(img, 0, 0);
        };
        paint(0);
        if (dim || still) return;
        let stop: (() => void) | undefined; // ticks only while the canvas is on screen
        const seen = new IntersectionObserver(([e]) => {
            stop?.();
            stop = e.isIntersecting ? onStoneTick(paint) : undefined;
        });
        seen.observe(cx.canvas);
        return () => { seen.disconnect(); stop?.(); };
    }, [stone, dim, still]);
    return <canvas ref={ref} className="dchan-stone" width={W} height={H} aria-hidden="true" />;
};

export const ChanFace: React.FC<{
    look: Look;
    /** Whose screen: Chan's (4:3) or the stick's (16:9). */
    device?: keyof typeof SCREEN;
    /** 0 off, 1..8 */
    stone: number;
    dim: boolean;
    /** Painted once, not animated: thumbnails, and behind the settings panel. */
    still?: boolean;
    /** The state in words. */
    label: string;
    children?: React.ReactNode;
}> = ({ look, device = 'chan', stone, dim, still, label, children }) => (
    <div className={`dchan dchan--${device}${dim ? ' dchan--dim' : ''}`} role="img" aria-label={label}>
        <Stone stone={stone} dim={dim} still={still} mood={look.face} />
        {/* white on black, or on a dimmed stone: shut black eyes would vanish there */}
        <DeviceFace look={look} device={device} gloss={!dim && !!STONE_RGB[stone - 1]} raised={!!children} still={still} />
        {children}
    </div>
);
