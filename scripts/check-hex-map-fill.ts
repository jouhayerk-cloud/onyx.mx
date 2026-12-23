/**
 * check-hex-map-fill.ts
 * normalizeHexMapTexture fills the background of a hex map with the nearest stone cell. Compares it with the plain
 * search over every stone cell (first in reading order on a tie) on random maps.
 * Run via: npx tsx scripts/check-hex-map-fill.ts
 */
import assert from 'node:assert';
import { normalizeHexMapTexture, parseHexMapString } from '../src/lib/axonometric';

let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0').toUpperCase();

for (let run = 0; run < 300; run++) {
    const cols = 4 + Math.floor(rnd() * 24), rows = 4 + Math.floor(rnd() * 24), share = 0.03 + rnd() * 0.9;
    // 16 cells or more (fewer are read as a palette); distinct dark stone colours on white, so a wrong neighbour always shows
    const cells = Array.from({ length: cols * rows }, (_, i) => (rnd() < share ? hex(0x204000 + i) : '#FFFFFF'));
    const stone = cells.flatMap((h, i) => (h === '#FFFFFF' ? [] : [{ h, r: Math.floor(i / cols), c: i % cols }]));
    if (!stone.length) continue;
    const y0 = Math.min(...stone.map(s => s.r)), y1 = Math.max(...stone.map(s => s.r));
    const x0 = Math.min(...stone.map(s => s.c)), x1 = Math.max(...stone.map(s => s.c));
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const expected = Array.from({ length: w * h }, (_, i) => {
        // the resampling step's own rounding: (15 / 22) * 22 is 14.99
        const r = y0 + Math.floor((Math.floor(i / w) / h) * h), c = x0 + Math.floor(((i % w) / w) * w);
        let best = stone[0], distance = Infinity;
        for (const s of stone) { const d = (s.r - r) ** 2 + (s.c - c) ** 2; if (d < distance) { distance = d; best = s; } }
        return best.h;
    });
    assert.deepStrictEqual(normalizeHexMapTexture(cells, cols, rows, w, h).map(v => v.toUpperCase()), expected, `map ${run}, ${cols}x${rows}`);
}
assert.deepStrictEqual(parseHexMapString('2x1:#a1B2c3,#FFFFFF'), ['#a1B2c3', '#FFFFFF']);
console.log('hex map fill: ok');
