/** Shared parts of the living stone (LivingLogo, AliveAxo): dithering, pixel packing and one animation clock. */

export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** One opaque canvas pixel for a Uint32Array view of ImageData (little endian). */
export const pack = (r: number, g: number, b: number) =>
    (0xff000000 | (Math.min(255, b) << 16) | (Math.min(255, g) << 8) | Math.min(255, r)) >>> 0;

const subscribers = new Set<(dt: number) => void>();
let raf = 0, last = 0;

const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    if (t - last < 31) return; // 30 frames a second is plenty
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    subscribers.forEach(fn => fn(dt));
};

/**
 * Calls `fn` with the seconds since the last tick. One requestAnimationFrame loop serves every stone on screen; the
 * browser pauses it in a hidden tab. Never ticks when the user asks for reduced motion. Returns the unsubscribe.
 */
export function onStoneTick(fn: (dt: number) => void): () => void {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return () => {};
    subscribers.add(fn);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    return () => {
        subscribers.delete(fn);
        if (!subscribers.size) { cancelAnimationFrame(raf); raf = 0; }
    };
}
