// Run: npx tsx src/lib/arCard.check.ts
import assert from 'node:assert/strict';
import { arCardUrl, inkContrast, wrapText } from './arCard';
import { stoneSampler } from './arCardFrame';
import { qrModules } from './styledQr';

const len = (s: string) => s.length;
assert.deepEqual(wrapText('White Onyx Canoe', 11, 2, len), ['White Onyx', 'Canoe']);
assert.deepEqual(wrapText('White Onyx Canoe Bowl Large', 11, 2, len), ['White Onyx', 'Canoe Bowl…']);
assert.deepEqual(wrapText('Extraordinarily', 8, 2, len), ['Extraor…']);
assert.deepEqual(wrapText('  ', 8, 2, len), []);
assert.deepEqual(wrapText('LARGE · BOWL · ORANGE ZEBRA · ONYX', 30, 2, len, ' · '), ['LARGE · BOWL · ORANGE ZEBRA', 'ONYX']);
assert.ok(inkContrast('#0f172a') > 15);
assert.ok(inkContrast('#ffcc00') < 4.5);
assert.ok(qrModules(arCardUrl('GE82611HNN-XEF')) <= 53);
// A 9 x 9 ring: red border 3 cells wide, white hole and corners. The band goes from the hole to the edge, never white.
const ring = Array.from({ length: 81 }, (_, i) => { const d = Math.max(Math.abs((i % 9) - 4), Math.abs(Math.floor(i / 9) - 4)); return d < 2 ? '#FFFFFF' : d === 2 ? '#0000AA' : '#AA0000'; });
const sample = stoneSampler(`9x9:${ring.join(',')}`)!;
assert.deepEqual(sample(1, 0, 0), [0, 0, 170]);
assert.deepEqual(sample(-1, 0.3, 1), [170, 0, 0]);
assert.equal(stoneSampler('30 colours without a size'), null);
assert.equal(stoneSampler(`2x2:${Array(4).fill('#FFFFFF').join(',')}`), null);
console.log('arCard ok', qrModules(arCardUrl('JM82629HXA')), 'modules');
