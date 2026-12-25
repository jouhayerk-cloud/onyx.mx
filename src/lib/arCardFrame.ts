// Frame of the printed AR card: the piece's own stone, from its full colour map, laid in small axonometric blocks.
// The band runs from the inside of the piece (at the code) to its real edge (at the edge of the paper), so a bowl's rim or
// a mirror's border goes round the card. The phone draws the card again to recognise it (compileCard in arScene.ts),
// so any change here, or to the place of the code in arCard.ts, stops "Show it on the card" for the cards printed before it.

type Rgb = [number, number, number];

/** 8 x 10 cm at 381 dpi. */
export const AR_CARD_W = 1200;
export const AR_CARD_H = 1500;

/** Edge of the smallest block, in pixels. */
const EDGE = 15;
/** Where the band starts, as a share of the way from the middle of the card to its edge. */
const INNER = 0.81;
/** Light on the three faces of a block. */
const LIGHT = { top: 1.05, right: 0.92, left: 0.74 };

/** Always the same number from 0 to 1 for the same block, on every device. */
const chance = (a: number, b: number, c: number) => {
    let h = Math.imul(a + 101, 374761393) ^ Math.imul(b + 57, 668265263) ^ Math.imul(c + 13, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * Reads "120x90:#RRGGBB,..." (white cells are the backdrop). Returns the stone colour for a place on the card: (u, v)
 * from -1 to 1 across it gives the direction, `depth` from 0 (inside of the piece) to 1 (its edge) how far to go.
 */
export function stoneSampler(hexMap: string): ((u: number, v: number, depth: number) => Rgb) | null {
    const [, w, h] = (/^\s*(\d+)x(\d+):/.exec(hexMap) || []).map(Number);
    const cells = hexMap.match(/#[0-9a-f]{6}/gi) || [];
    if (!w || !h || cells.length < w * h) return null;
    const rgb = cells.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as Rgb);
    const stone = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && rgb[y * w + x].some(c => c < 248);
    let [x0, x1, y0, y1] = [w, -1, h, -1];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (stone(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) return null;

    const STEPS = 160;
    return (u, v, depth) => {
        const far = Math.max(Math.abs(u), Math.abs(v)) || 1;
        const at = (s: number): [number, number] => [
            Math.round((x0 + x1) / 2 + ((u / far) * (x1 - x0) * s) / STEPS / 2),
            Math.round((y0 + y1) / 2 + ((v / far) * (y1 - y0) * s) / STEPS / 2),
        ];
        let [first, last] = [-1, 0];
        for (let s = 0; s <= STEPS; s++) if (stone(...at(s))) { if (first < 0) first = s; last = s; }
        // A solid piece starts a little off its middle, where all directions meet. The cells at the very edge are half backdrop.
        if (first <= 0) first = last * 0.2;
        last = Math.max(first, last * 0.95);
        const want = Math.round(first + (last - first) * depth);
        for (let d = 0; d <= STEPS; d++) for (const s of [want - d, want + d]) if (s >= 0 && s <= STEPS && stone(...at(s))) { const [x, y] = at(s); return rgb[y * w + x]; }
        return rgb[y0 * w + x0];
    };
}

/** Makes the canvas a white card with its frame. False when the piece has no usable colour map. */
export function drawStoneFrame(canvas: HTMLCanvasElement, hexMap: string): boolean {
    const sample = stoneSampler(hexMap);
    if (!sample) return false;
    const [w, h] = [canvas.width, canvas.height] = [AR_CARD_W, AR_CARD_H];
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    const colour = (x: number, y: number, light: number) => {
        const [u, v] = [(x / w) * 2 - 1, (y / h) * 2 - 1].map(c => Math.max(-1, Math.min(1, c)));
        const depth = (Math.max(Math.abs(u), Math.abs(v)) - INNER) / (1 - INNER);
        return `rgb(${sample(u, v, Math.max(0, Math.min(1, depth))).map(c => Math.min(255, Math.round(c * light))).join(',')})`;
    };
    const COS = Math.cos(Math.PI / 6);
    /** A block of `n` small edges, its nearest corner at (cx, cy); every face is cut into small cells of the map. */
    const block = (cx: number, cy: number, n: number) => {
        const e = EDGE;
        const face = (ax: number, ay: number, bx: number, by: number, light: number) => {
            for (let i = 0; i < n; i++) {
                for (let j = 0; j < n; j++) {
                    const [x, y] = [cx + (ax * i + bx * j) * e, cy + (ay * i + by * j) * e];
                    ctx.fillStyle = ctx.strokeStyle = colour(x + ((ax + bx) * e) / 2, y + ((ay + by) * e) / 2, light);
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.lineTo(x + ax * e, y + ay * e);
                    ctx.lineTo(x + (ax + bx) * e, y + (ay + by) * e);
                    ctx.lineTo(x + bx * e, y + by * e);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke(); // closes the hairline between neighbours
                }
            }
        };
        face(COS, -0.5, -COS, -0.5, LIGHT.top);
        face(COS, -0.5, 0, 1, LIGHT.right);
        face(-COS, -0.5, 0, 1, LIGHT.left);
    };
    ctx.save();
    ctx.lineWidth = 0.7;
    ctx.lineJoin = 'round';
    // Small blocks everywhere, then larger ones standing out here and there: no two places look the same to the camera.
    for (const [n, share] of [[1, 1], [2, 0.09], [3, 0.03]]) {
        for (let row = -2; row * EDGE * 1.5 < h + 4 * EDGE; row++) {
            for (let col = -2; col * EDGE * 2 * COS < w + 4 * EDGE; col++) {
                const x = (col + (row & 1) / 2) * EDGE * 2 * COS;
                const y = row * EDGE * 1.5;
                const out = Math.max(Math.abs((x / w) * 2 - 1), Math.abs((y / h) * 2 - 1));
                // The inner edge breaks up into single blocks.
                if (out + (chance(col, row, 0) - 0.5) * 0.07 - (n - 1) * 0.02 < INNER) continue;
                if (chance(col, row, n) < share) block(x, y, n);
            }
        }
    }
    ctx.restore();
    return true;
}
