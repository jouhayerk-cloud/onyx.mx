import React, { useEffect, useRef } from 'react';

/**
 * The Color Aqua cube with stone bands flowing through it, by 8-bit colour cycling: the picture is drawn once as
 * palette numbers, and each frame only the palette moves. Same method as the living onyx behind OnyxChan's face.
 * Prototype and other stones/patterns: onyxchan-firmware/tools/onyx-bg/logo_template.html.
 */

// 32 colours read down the Color Aqua icon's own artwork
const STONE = 'af8d40a88234744317592c164023153b2114663d1da49953b4bc9eb8c5b0adba9fabb99eb8e8e5a6ddde90c8ce827667c08f2ed1b77fd1aa65d49842f7dd9af3d68ae9bf67dfad65c38144c2884fbb7e3d9a4d26894a28915d36936f4d967f68'.match(/../g)!.map(h => parseInt(h, 16));
// The cube of public/favicon.svg: each path is a face (top, left, right) with its letters cut out
const FACES = [
    'M49.7,67.2L127,28L204.8,67.3L127.2,112.4ZM49.7,67.2L127,28L204.8,67.3L204.5,67.5L204.4,67.1L127.1,28.1L126.7,28.2L139.9,43.6L189.6,60.1L177,66.7L146.9,56.3L162.9,74.1L162.9,74.5L161.5,75.3L151.5,80.5L166.1,89.5L157.5,94.7L117.6,70.5L152.3,97.5L141,104.4L95.2,82.3L135.9,107.2L127.3,112.3L113.4,104.4L123.5,110L67.9,76.3L67.9,75.9L82.8,68.3L131.9,91.9L93.8,62.3L108.4,54.3L148.7,78.9L125.1,51L98.8,42.4L94,45L104,50.8L105,51.8L96.4,56.5L95.6,56.5L85,49.6L79,52.5L89,60.3L82.4,64.1L81.2,64.7L79.8,64.5L67.9,58.5L67.1,58.5L61.9,61.1L62.1,61.7L73.5,68.5L67.1,72.3L64.7,73.5L52.7,66.1ZM114.6,34.4L111,36.4L119.6,39.4L115.2,34.4ZM191.8,62.3L192.4,62.3L193.8,63.7L199.4,70.4L188,77.1L180.6,69.3L180.4,68.5ZM167.3,75.5L182,80.5L170.6,87.1L155.9,82.3L155.5,82.1L155.7,81.7Z',
    'M49.7,67.2L127.2,112.4L127.4,199L53.1,159.4ZM53.1,159.4L49.7,67.2L51.5,114.8L52.5,98.1L53.5,92.1L55.5,85.7L57.7,81.7L60.5,79.1L63.7,78.1L67.9,78.9L71.5,80.9L75.8,84.7L78.6,88.5L81.8,94.7L84.2,101.6L86.2,110.2L87.4,118.8L88,128.2L87.6,146.4L86.6,154.1L84.8,160.9L83,164.7L80.4,167.9L78,169.3L74.1,169.5L69.7,167.7L65.9,164.9L62.5,161.1L59.3,155.9L57.1,150.7L54.3,140.8L52.1,125.8L53.3,159.5L91.8,179.9L91.8,108.6L93,109L101.4,113.8L101.8,114.4L114.2,166.7L114.4,121.4L124.5,127L124.5,197.4L127.4,198.9ZM91.8,91.9L101.8,97.6L101.6,107.6L91.8,102ZM67.7,99.1L66.1,99.7L65.1,100.9L63.7,104.4L63.1,107.4L62.5,114.6L62.9,131.2L64.1,138.4L66.5,144.6L69.3,147.8L71.1,148.6L72.5,148.6L74.8,146.8L76.6,140.6L77.2,132.8L76.8,116.4L75.6,109.4L73.3,103.6L70.5,100.1ZM127.2,112.4L124.5,110.8L124.5,120.6L115,115.4L114.4,115L111.8,103.6ZM52.1,122.8L51.9,122.8L51.9,125.6L52.1,125.6ZM101.8,151.9L101.6,185.2L111,190.1Z',
    'M127.2,112.4L204.8,67.3L201.4,159.2L127.4,199ZM204.8,67.3L201.4,159.2L127.4,199L140.7,191.7L140.7,183.5L127.3,143L139.1,136.2L145.9,159.7L152.7,128L164.5,121L151.1,176.9L151.1,186.1L170.3,175.9L167.1,165.7L178,159.1L179,159.1L181.8,169.7L187.5,166.6L190.6,151.7L201.8,145L202,138.2L192.4,144L191.2,144.2L184.6,122.2L178,152.5L166.9,159.3L166.1,159.5L166.1,158.7L177.8,110.2L177.8,108.8L170.9,87.7L170.5,87.2L181.9,80.6L184.6,90.5L185,90.7L187.4,77.4L199.4,70.4L198.6,70.9L198.2,72.1L191.6,102L202.2,133.8ZM166.5,89.5L157.3,94.8ZM152.4,97.7L151.1,98.7L151.1,122.2L140.5,128.2L140.3,104.8ZM127.2,112.4L136.3,107.2L128.9,111.8ZM201.2,159.3L201.6,147.8L198.6,160.7Z',
];
type Pt = [number, number];
const A: Pt = [49.7, 67.2], B: Pt = [127, 28], C: Pt = [204.8, 67.3], D: Pt = [127.2, 112.4], E: Pt = [53.1, 159.4], F: Pt = [127.4, 199], G: Pt = [201.4, 159.2];
const X0 = 48, Y0 = 26, UNITS_W = 158, UNITS_H = 175; // the part of the favicon's 256 box that holds the cube
const W = 262, H = 290; // "fine" pixels
const K = W / UNITS_W;
const STEPS = 40, TAU = Math.PI * 2;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (v: number, n: number) => ((v % n) + n) % n;
const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
};
const lattice = (x: number, y: number) => (hash(x, y) & 65535) / 32767.5 - 1;
const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = (x - i) ** 2 * (3 - 2 * (x - i)), v = (y - j) ** 2 * (3 - 2 * (y - j));
    return mix(mix(lattice(i, j), lattice(i + 1, j), u), mix(lattice(i, j + 1), lattice(i + 1, j + 1), u), v);
};
const fbm = (x: number, y: number) => noise(x, y) * 0.6 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.28 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.12;
// s runs around the front corner, q down the stone; both continue over every edge, so it reads as one cut block
const strata = (s: number, q: number) =>
    q * 0.72 + 0.26 * fbm(s * 1.3 + 2, q * 1.1 + 11) + 0.014 * Math.abs(noise(s * 13, q * 5 + 40)) + 0.005 * noise(s * 40, q * 40);

/** The picture: one palette number per pixel, 0 = transparent. */
function drawMap(): Uint8Array {
    const mask = (fn: (g: CanvasRenderingContext2D) => void) => {
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d')!;
        g.setTransform(K, 0, 0, K, -X0 * K, -Y0 * K);
        fn(g);
        const d = g.getImageData(0, 0, W, H).data;
        return (i: number) => d[i * 4 + 3];
    };
    const poly = (g: CanvasRenderingContext2D, pts: Pt[]) => { g.beginPath(); pts.forEach(p => g.lineTo(p[0], p[1])); g.closePath(); };
    const stone = FACES.map(d => mask(g => g.fill(new Path2D(d), 'evenodd')));
    const body = [[A, B, C, D], [A, D, F, E], [D, C, G, F]].map(p => mask(g => { poly(g, p); g.fill(); g.lineWidth = 0.8; g.stroke(); }));
    const rim = mask(g => {
        g.lineWidth = 1.15 / K; g.lineJoin = 'round';
        poly(g, [A, B, C, G, F, E]); g.stroke();
        for (const p of [A, C, F]) { g.beginPath(); g.moveTo(D[0], D[1]); g.lineTo(p[0], p[1]); g.stroke(); }
    });
    const det = (A[0] - D[0]) * (C[1] - D[1]) - (A[1] - D[1]) * (C[0] - D[0]);
    const map = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const n = j * W + i, f = body.findIndex(b => b(n) > 127);
        if (f < 0) continue;
        const x = (i + 0.5) / K + X0, y = (j + 0.5) / K + Y0;
        let s: number, q: number, low = false;
        if (f === 0) {
            const px = x - D[0], py = y - D[1];
            const a = clamp((px * (C[1] - D[1]) - py * (C[0] - D[0])) / det), b = clamp(((A[0] - D[0]) * py - (A[1] - D[1]) * px) / det);
            s = a - b; q = -1.15 * a * b;
        } else {
            const [top, foot] = f === 1 ? [A, E] : [C, G];
            const t = clamp((x - D[0]) / (mix(top[0], foot[0], 0.5) - D[0])), up = mix(D[1], top[1], t);
            q = (y - up) / (mix(F[1], foot[1], t) - up); s = f === 1 ? t : -t; low = q > 0.95; // low = the clear glass foot
        }
        const dither = (BAYER[(j & 3) * 4 + (i & 3)] + 0.5) / 16 - 0.5;
        const step = wrap(Math.floor((strata(s, q) + 8) * STEPS + dither), STEPS);
        const letter = stone[f](n) < 128;
        map[n] = 1 + (f * 2 + (letter || low ? 1 : 0)) * STEPS + step;
        if (letter && !low && [1, -1, W, -W].some(o => stone[f](n + o) > 127 && body[f](n + o) > 127)) map[n] = 252 + f; // letter outline
        if (rim(n) > 110) map[n] = 250 + (f === 0 ? 1 : 0);
    }
    return map;
}

export const LivingLogo: React.FC<{ className?: string }> = ({ className }) => {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const cx = ref.current?.getContext('2d');
        if (!cx) return;
        const map = drawMap(), img = cx.createImageData(W, H), buf = new Uint32Array(img.data.buffer), pal = new Uint32Array(256);
        const pack = (r: number, g: number, b: number) => (0xff000000 | (Math.min(255, b) << 16) | (Math.min(255, g) << 8) | Math.min(255, r)) >>> 0;
        const SHADE = [1, 0.94, 0.8], FROST = [240, 234, 228];
        SHADE.forEach((g, f) => { pal[252 + f] = pack(246 * g, 238 * g, 226 * g); });
        pal[250] = pack(214, 232, 232); pal[251] = pack(245, 252, 252);
        let shift = 0, light = 0;
        const paint = (dt: number) => {
            shift = (shift + dt * 4.8) % STEPS; light = (light + dt * 9.3) % STEPS;
            for (let k = 0; k < STEPS; k++) {
                let u = (wrap(k - shift, STEPS) / STEPS) * 2; // there and back through the stone, so the loop has no seam
                u = (u > 1 ? 2 - u : u) * 31;
                const i = Math.min(30, Math.floor(u));
                const c = [0, 1, 2].map(n => mix(STONE[i * 3 + n], STONE[i * 3 + 3 + n], u - i));
                const gain = 0.76 + 0.22 * (0.5 + 0.5 * Math.cos(((k - light) * TAU) / STEPS)) ** 3; // a lamp moving behind the slab
                SHADE.forEach((sh, f) => {
                    const g = gain * sh, z = c.map(v => (v * 0.5 + FROST[f] * 0.5) * (g + 0.1));
                    pal[1 + f * 2 * STEPS + k] = pack(c[0] * g, c[1] * g, c[2] * g);
                    pal[1 + (f * 2 + 1) * STEPS + k] = pack(z[0], z[1], z[2]);
                });
            }
            for (let n = 0; n < map.length; n++) buf[n] = pal[map[n]];
            cx.putImageData(img, 0, 0);
        };
        paint(0);
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        let last = performance.now(), raf = 0;
        const loop = (t: number) => {
            raf = requestAnimationFrame(loop);
            if (t - last < 31) return; // 30 frames a second is plenty
            paint(Math.min(0.1, (t - last) / 1000));
            last = t;
        };
        raf = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf);
    }, []);
    return <canvas ref={ref} width={W} height={H} role="img" aria-label="Onyx-mx" className={className} />;
};
