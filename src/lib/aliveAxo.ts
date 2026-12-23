/**
 * The living axo icon: the app's own axonometric drawing, with every stone face showing the item's hex map on that
 * face's plane, drifting slowly. The geometry is not copied here: generateAxonometricDataUrl draws as always and this
 * file listens to its drawing calls, keeping three layers: which surface each pixel belongs to, the light the renderer
 * puts on it, and the edge lines. A frame then only looks texels up.
 */
import { generateAxonometricDataUrl, normalizeHexMapTexture, parseHexMapString } from './axonometric';
import type { AxoIconRequest } from './axoIconCache';
import { BAYER, pack } from './livingStone';

const DRAWING = 640;            // the renderer's own canvas size
const TEX = 64, TILE = TEX * 2; // the map, mirrored so it repeats without a seam
const MASK = TILE - 1;
const COS30 = Math.cos(Math.PI / 6);
const ISO = [Math.PI / 2, -Math.PI / 6, Math.PI / 6]; // screen angle of the vertical, x and z axes

/** cx, cy, rx are screen pixels and only matter for the curved kinds. */
interface Surface { kind: 'top' | 'front' | 'side' | 'wall' | 'sphere'; cx?: number; cy?: number; rx?: number }

export interface AliveAxoFrameData {
    size: number;
    image: ImageData;
    /** Stone pixels only: position in the image, texel coordinates, light 0..256. */
    at: Uint32Array; u: Float32Array; v: Float32Array; light: Uint16Array;
    tex: Uint32Array;
    lines: HTMLCanvasElement;
}

/** The map if it was sampled from a photo, else ''. Under 16 colours it is a list of colour names turned to hex. */
export const sampledHexMap = (map?: string | null) =>
    map && parseHexMapString(map.replace(/^\s*\d+x\d+:/, '')).length >= 16 ? map : '';

const makeCanvas = (n: number) => {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    return c.getContext('2d', { willReadFrequently: true })!;
};

/**
 * A surface id as a colour that survives a half-transparent edge pixel (the browser rounds those): each hex digit of
 * the id on its own channel, 17 apart, plus a check digit that a blend of two ids fails.
 */
const idColor = (id: number) => `rgb(${(id & 15) * 17},${(id >> 4) * 17},${((id * 7) & 15) * 17})`;
const readId = (d: Uint8ClampedArray, o: number) => {
    const id = Math.round(d[o] / 17) + Math.round(d[o + 1] / 17) * 16;
    return Math.abs(d[o + 2] - ((id * 7) & 15) * 17) <= 8 ? id : -1;
};

/** Which plane (or curved body) a filled outline lies on, from the outline as drawn on screen. */
function surfaceOf(subs: number[][][], curved: boolean, round: boolean): Surface {
    const len = [0, 0, 0];
    let total = 0, iso = 0;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const pts of subs) for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        const [nx, ny] = pts[(i + 1) % pts.length];
        const l = Math.hypot(nx - x, ny - y);
        if (l < 1e-6) continue;
        const angle = Math.atan2(ny - y, nx - x);
        // distance between two undirected line angles
        const off = ISO.map(a => { const d = Math.abs(((angle - a) % Math.PI + Math.PI) % Math.PI); return Math.min(d, Math.PI - d); });
        const k = off.indexOf(Math.min(...off));
        len[k] += l; total += l;
        if (off[k] < 0.06) iso += l;
    }
    const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, rx = w / 2;
    if (round) return { kind: 'sphere', cx, cy: (y0 + y1) / 2, rx };
    const points = subs.reduce((n, p) => n + p.length, 0);
    if (iso < total * 0.8 && (curved || points > 12)) {
        if (!curved && h / w > 0.45 && h / w < 0.72) return { kind: 'top' }; // a round face seen from above
        return { kind: 'wall', cx, rx };
    }
    const [vertical, alongX, alongZ] = len;
    if (vertical <= alongX && vertical <= alongZ) return { kind: 'top' };
    return { kind: alongX >= alongZ ? 'front' : 'side' };
}

/** A context that forwards to `real` and reports every filled area and edge, keeping the painter's order. */
function record(real: CanvasRenderingContext2D, n: number, stoneColors: Set<string>) {
    const k = n / DRAWING;
    const ids = makeCanvas(n), lines = makeCanvas(n);
    const surfaces: Surface[] = [];
    const known = new Map<string, number>();
    real.canvas.width = real.canvas.height = n;
    real.setTransform(k, 0, 0, k, 0, 0);

    let path = new Path2D();
    let subs: number[][][] = [];
    let curved = false, round = false, stone = false, sampled = false;
    let clips: Array<{ path: Path2D; matrix: DOMMatrix; subs: number[][][] }> = [];
    const stack: Array<{ stone: boolean; sampled: boolean; clips: typeof clips }> = [];

    const point = (x: number, y: number, fresh = false) => {
        const m = real.getTransform();
        const p = [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
        if (fresh || !subs.length) subs.push([p]); else subs[subs.length - 1].push(p);
    };
    const layer = (g: CanvasRenderingContext2D, matrix: DOMMatrix, draw: () => void) => {
        g.save();
        for (const c of clips) { g.setTransform(c.matrix); g.clip(c.path); }
        g.setTransform(matrix);
        draw();
        g.restore();
    };
    const surfaceId = (s: Surface) => {
        const key = Object.values(s).map(v => (typeof v === 'number' ? Math.round(v) : v)).join();
        let id = known.get(key);
        if (id === undefined) { id = Math.min(255, surfaces.push(s)); known.set(key, id); }
        return id;
    };
    /** `id` 0 = not stone: the pixel shows what the renderer painted. */
    const cover = (p: Path2D, matrix: DOMMatrix, id: number) => {
        layer(ids, matrix, () => {
            ids.fillStyle = ids.strokeStyle = idColor(id);
            ids.fill(p);
            ids.lineWidth = 1 / k;
            ids.stroke(p); // half a pixel over the edge, so neighbours leave no seam
        });
        layer(lines, matrix, () => { lines.globalCompositeOperation = 'destination-out'; lines.fill(p); });
    };

    const hooks: Record<string, (...a: any[]) => void> = {
        beginPath: () => { real.beginPath(); path = new Path2D(); subs = []; curved = round = false; },
        moveTo: (x, y) => { real.moveTo(x, y); path.moveTo(x, y); point(x, y, true); },
        lineTo: (x, y) => { real.lineTo(x, y); path.lineTo(x, y); point(x, y); },
        closePath: () => { real.closePath(); path.closePath(); },
        rect: (x, y, w, h) => { real.rect(x, y, w, h); path.rect(x, y, w, h); point(x, y, true); point(x + w, y); point(x + w, y + h); point(x, y + h); },
        quadraticCurveTo: (a, b, x, y) => { real.quadraticCurveTo(a, b, x, y); path.quadraticCurveTo(a, b, x, y); curved = true; point(a, b); point(x, y); },
        bezierCurveTo: (a, b, c, d, x, y) => { real.bezierCurveTo(a, b, c, d, x, y); path.bezierCurveTo(a, b, c, d, x, y); curved = true; point(a, b); point(c, d); point(x, y); },
        arc: (x, y, r, s, e, ccw) => {
            real.arc(x, y, r, s, e, ccw); path.arc(x, y, r, s, e, ccw);
            curved = true; round = Math.abs(e - s) > 6;
            for (let i = 0; i <= 16; i++) point(x + r * Math.cos(s + (e - s) * i / 16), y + r * Math.sin(s + (e - s) * i / 16));
        },
        ellipse: (x, y, rx, ry, rot, s, e, ccw) => {
            real.ellipse(x, y, rx, ry, rot, s, e, ccw); path.ellipse(x, y, rx, ry, rot, s, e, ccw);
            curved = true;
            for (let i = 0; i <= 16; i++) {
                const t = s + (e - s) * i / 16, a = rx * Math.cos(t), b = ry * Math.sin(t);
                point(x + a * Math.cos(rot) - b * Math.sin(rot), y + a * Math.sin(rot) + b * Math.cos(rot));
            }
        },
        save: () => { real.save(); stack.push({ stone, sampled, clips: [...clips] }); },
        restore: () => { real.restore(); const s = stack.pop(); if (s) ({ stone, sampled, clips } = s); },
        clip: () => { real.clip(); clips.push({ path: new Path2D(path), matrix: real.getTransform(), subs: subs.map(s => [...s]) }); },
        fill: () => {
            const matrix = real.getTransform();
            const style = real.fillStyle;
            real.fill();
            // sampled quads: close the hairline seams between neighbours
            if (sampled) { real.save(); real.strokeStyle = style; real.lineWidth = 1 / k; real.stroke(); real.restore(); }
            if (stone) cover(path, matrix, surfaceId(sampled ? { kind: 'front' } : surfaceOf(subs, curved, round))); // sampled quads: mirror rings
            // a flat opaque colour hides the stone under it; gradients and see-through colours are the renderer's light
            else if (typeof style === 'string' && style.startsWith('#') && real.globalAlpha === 1) cover(path, matrix, 0);
        },
        // the sconce discs paint a ready-made picture of the stone inside a clip
        drawImage: () => {
            const c = clips[clips.length - 1];
            if (!c) return;
            const p = c.path;
            real.save(); real.setTransform(c.matrix); real.fillStyle = '#fff'; real.fill(p); real.restore();
            cover(p, c.matrix, surfaceId(surfaceOf(c.subs, false, false)));
        },
        stroke: () => {
            if (clips.length) return; // grain drawn inside a face: no lines over the stone
            layer(lines, real.getTransform(), () => {
                lines.strokeStyle = real.strokeStyle;
                lines.lineWidth = Math.max(1, n / 120) / k;
                lines.lineJoin = lines.lineCap = 'round';
                lines.stroke(path);
            });
        },
    };

    const ctx = new Proxy(real, {
        get: (t, key: string) => {
            if (hooks[key]) return hooks[key];
            const value = (t as any)[key];
            return typeof value === 'function' ? value.bind(t) : value;
        },
        set: (t, key: string, value) => {
            if (key === 'fillStyle') {
                (t as any).fillStyle = value;
                const now = t.fillStyle;
                stone = value instanceof CanvasPattern
                    || (typeof value === 'string' && value.startsWith('rgb('))
                    || (typeof now === 'string' && stoneColors.has(now.toLowerCase()));
                sampled = stone && !(value instanceof CanvasPattern);
                if (stone) t.fillStyle = '#ffffff'; // white = full light, so the top keeps the map's raw colour
                return true;
            }
            (t as any)[key] = value;
            return true;
        },
    });
    return { ctx, ids, lines, surfaces };
}

/** The map cropped to its stone, doubled by mirroring. Colours stay exactly as sampled. */
function tile(hexMap: string): Uint32Array | null {
    const dims = /^\s*(\d+)x(\d+):/.exec(hexMap);
    const list = parseHexMapString(hexMap);
    if (!list.length) return null;
    const cols = dims ? +dims[1] : Math.max(1, Math.round(Math.sqrt(list.length)));
    const rows = dims ? +dims[2] : Math.ceil(list.length / cols);
    const cells = normalizeHexMapTexture(list, cols, rows, TEX, TEX);
    const out = new Uint32Array(TILE * TILE);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
        const c = parseInt(cells[Math.min(y, MASK - y) * TEX + Math.min(x, MASK - x)].slice(1, 7), 16);
        out[y * TILE + x] = pack(c >> 16, (c >> 8) & 255, c & 255);
    }
    return out;
}

/** Draws the icon once and keeps what a frame needs. `size` = canvas pixels. Null when the map is unreadable. */
export async function buildAliveAxo(req: AxoIconRequest, hexMap: string, size: number): Promise<AliveAxoFrameData | null> {
    const tex = tile(hexMap);
    if (!tex) return null;
    const colors = new Set(parseHexMapString(hexMap.replace(/^\s*\d+x\d+:/, '')).map(c => c.slice(0, 7).toLowerCase()));
    let rec: ReturnType<typeof record> | undefined;
    let painted: CanvasRenderingContext2D | undefined;
    await generateAxonometricDataUrl(req.w, req.h, req.d, req.shape, req.desc, req.color, false, hexMap, {
        showBoundingBox: false,
        noSaturationBoost: true,
        wrapContext: real => { painted = real; rec = record(real, size, colors); return rec.ctx; },
    });
    if (!rec || !painted) return null;

    const image = painted.getImageData(0, 0, size, size);
    const ids = rec.ids.getImageData(0, 0, size, size).data;
    const at: number[] = [], u: number[] = [], v: number[] = [], light: number[] = [];
    const scale = Math.min(0.8, TEX / (size * 0.75)); // under a texel a pixel, or small icons turn to noise
    let previous = 0;
    for (let i = 0; i < size * size; i++) {
        if (!image.data[i * 4 + 3]) { previous = 0; continue; }
        let id = ids[i * 4 + 3] < 40 ? -1 : readId(ids, i * 4);
        // a pixel where two surfaces blend carries no readable id: it joins its neighbour
        // (a faint but clean one still counts: thin sampled quads never reach half a pixel)
        if (id < 0) id = previous;
        previous = id;
        if (!id) continue;
        const s = rec.surfaces[id - 1];
        if (!s) continue;
        const x = (i % size) + 0.5, y = Math.floor(i / size) + 0.5;
        let a: number, b: number;
        if (s.kind === 'top') { a = (x / COS30 - 2 * y) / 2; b = (-2 * y - x / COS30) / 2; }
        else if (s.kind === 'front') { a = x / COS30; b = y + a / 2; }
        else if (s.kind === 'side') { a = x / COS30; b = y - a / 2; }
        else if (s.kind === 'wall') {
            const r = s.rx || 1, nx = Math.max(-1, Math.min(1, (x - s.cx!) / r));
            a = Math.asin(nx) * r;
            b = y - Math.sqrt(1 - nx * nx) * r * 0.577; // follow the ellipse of the rim
        } else {
            const r = s.rx || 1, ny = Math.max(-0.999, Math.min(0.999, (y - s.cy!) / r));
            const nx = Math.max(-1, Math.min(1, (x - s.cx!) / (r * Math.sqrt(1 - ny * ny))));
            a = Math.asin(nx) * r;
            b = Math.asin(ny) * r;
        }
        const offset = s.kind === 'front' ? 43 : s.kind === 'side' ? 89 : 0; // each plane shows another part of the slab
        const dither = BAYER[(Math.floor(y) & 3) * 4 + (Math.floor(x) & 3)] / 16; // lets a slow drift glide
        at.push(i);
        u.push(a * scale + offset + dither + TILE * 8);
        v.push(b * scale + offset + dither + TILE * 8);
        const px = i * 4;
        light.push(Math.round((image.data[px] * 0.299 + image.data[px + 1] * 0.587 + image.data[px + 2] * 0.114) * 256 / 255));
    }
    return {
        size, image, tex, lines: rec.lines.canvas,
        at: Uint32Array.from(at), u: Float32Array.from(u), v: Float32Array.from(v), light: Uint16Array.from(light),
    };
}

const WOBBLE = Float32Array.from({ length: TILE }, (_, i) => Math.sin((i / TILE) * Math.PI * 4) * 2.5);

/** Paints the stone as it is `t` seconds in. */
export function paintAliveAxo(cx: CanvasRenderingContext2D, d: AliveAxoFrameData, t: number): void {
    const { at, u, v, light, tex, image } = d;
    const out = new Uint32Array(image.data.buffer);
    const du = t * 2.2, dv = t * 1.3, phase = t * 5; // texels a second
    for (let k = 0; k < at.length; k++) {
        const b = v[k] + dv, a = u[k] + du + WOBBLE[(b + phase) & MASK];
        const c = tex[((b + WOBBLE[(a - phase) & MASK]) & MASK) * TILE + (a & MASK)];
        const l = light[k], i = at[k];
        out[i] = (out[i] & 0xff000000) | ((((c >>> 16) & 255) * l >> 8) << 16) | ((((c >>> 8) & 255) * l >> 8) << 8) | ((c & 255) * l >> 8);
    }
    cx.putImageData(image, 0, 0);
    cx.drawImage(d.lines, 0, 0);
}

{
    // 30-degree edges: a rhombus lies on top, a parallelogram with upright sides on a side face
    const top = [[[0, 0], [87, -50], [174, 0], [87, 50]]], front = [[[0, 0], [87, -50], [87, 50], [0, 100]]], side = [[[0, 0], [87, 50], [87, 150], [0, 100]]];
    console.assert(surfaceOf(top, false, false).kind === 'top' && surfaceOf(front, false, false).kind === 'front' && surfaceOf(side, false, false).kind === 'side', 'aliveAxo surfaceOf');
    const half = (id: number) => new Uint8ClampedArray((idColor(id).match(/\d+/g)!).map(Number));
    console.assert([0, 1, 17, 254].every(id => readId(half(id), 0) === id), 'aliveAxo surface ids');
}
