// Run: node src/features/public/catalogModel.check.ts
import assert from 'node:assert/strict';
import { bandGradient, cardInvoiceTitle, cardSpecTitle, filterCatalogCards, groupBy, pickFeatured3D, safeHex, tagParts, thumbSrc, totalLine } from './catalogModel.ts';

assert.deepEqual(tagParts('EM826111MLF', '2008MOD'), ['EM826', '111MLF', '-2008MOD']);
assert.deepEqual(tagParts('GE82611HNN-XEF', '5989XEF'), ['GE826', '11HNN', '-5989XEF']);
assert.deepEqual(tagParts('EM826111MLF', ''), ['EM826', '111MLF', '']);
assert.deepEqual(tagParts('SU12', '40'), ['SU', '12', '-40']);
assert.deepEqual(groupBy(['b1', 'a1', 'b2'], s => s[0]), [['b', ['b1', 'b2']], ['a', ['a1']]]);
assert.equal(safeHex('FF00AEEF'), '#00AEEF');
assert.equal(safeHex('#00aeef'), '#00aeef');
assert.equal(safeHex('url(x)'), null);
assert.equal(bandGradient(['#000000', 'red);', '#FFFFFF']), 'linear-gradient(to right, #000000 0% 50%, #FFFFFF 50% 100%)');
assert.equal(bandGradient([]), 'linear-gradient(to right, #CCCCCC 0% 100%)');
assert.equal(thumbSrc('https://lh3.googleusercontent.com/d/abc_-1'), 'https://lh3.googleusercontent.com/d/abc_-1=w800-rw');
assert.equal(thumbSrc('https://lh3.googleusercontent.com/d/abc=w1600'), 'https://lh3.googleusercontent.com/d/abc=w800-rw');
assert.equal(thumbSrc('data:image/svg+xml,x'), 'data:image/svg+xml,x');
const c = { shape: 'Tower', kind: 'Tower Lamp', type: 'Tower Lamps', color: 'Pearlescent', material: 'Onyx', title: 'AI', invoiceTitle: '', specs: { widthCm: 30, heightCm: 100, lengthCm: 28, weightKg: 4 } } as any;
assert.equal(cardSpecTitle(c), 'Tower Lamp Pearlescent Onyx 30 × 100 × 28 cm');
assert.equal(cardInvoiceTitle(c), 'AI');
assert.equal(cardInvoiceTitle({ ...c, invoiceTitle: 'Inv' }), 'Inv');
assert.equal(totalLine([{ quantity: 3 }, { quantity: 1 }] as any), '4 Items in 2 Types');
assert.equal(totalLine([{ quantity: 1 }] as any), '1 Item in 1 Type');
const sample = [
    { tag: 'A1', type: 'Bowl', kind: 'Bowl', color: 'Green', material: 'Onyx', arReady: true, sold: false, thumb: 't1', codeSuffix: '100AAA', title: 'Green Bowl', invoiceTitle: '', shape: '', colorGroup: 'GREEN' },
    { tag: 'B1', type: 'Lamp', kind: 'Tower Lamp', color: 'White', material: 'Onyx', arReady: true, sold: true, thumb: 't2', codeSuffix: '200BBB', title: 'White Lamp', invoiceTitle: '', shape: '', colorGroup: 'WHITE' },
    { tag: 'C1', type: 'Canoe', kind: 'Canoe', color: 'Honey', material: 'Onyx', arReady: false, sold: false, thumb: 't3', codeSuffix: '300CCC', title: 'Honey Canoe', invoiceTitle: '', shape: '', colorGroup: 'HONEY' },
] as any;
assert.deepEqual(filterCatalogCards(sample, '', '3d').map(x => x.tag), ['A1', 'B1']);
assert.deepEqual(filterCatalogCards(sample, '', 'available').map(x => x.tag), ['A1', 'C1']);
assert.deepEqual(filterCatalogCards(sample, 'honey', 'all').map(x => x.tag), ['C1']);
assert.deepEqual(pickFeatured3D(sample, 2).map(x => x.tag), ['A1', 'B1']);
const curated = [
    { tag: 'EM1', type: 'Mirrors', color: 'Amber', colorGroup: 'AMBER', arReady: true, sold: false, thumb: 't', specs: { widthCm: 80, heightCm: 180, lengthCm: 10 } },
    { tag: 'EM82653XMMN', type: 'Mirrors', color: 'Blue Argentina', colorGroup: 'BLUE ARGENTINA', arReady: true, sold: false, thumb: 't', specs: { widthCm: 80, heightCm: 150, lengthCm: 10 } },
    { tag: 'RF1', type: 'Wall Panels', color: 'Aqua Serpentine', colorGroup: 'AQUA', arReady: true, sold: false, thumb: 't', specs: { widthCm: 60, heightCm: 160, lengthCm: 10 } },
    { tag: 'TE8261OADO', type: 'Wall Panels', color: 'Aqua Serpentine', colorGroup: 'AQUA SERPENTINE', arReady: true, sold: false, thumb: 't', specs: { widthCm: 60, heightCm: 150, lengthCm: 10 } },
    { tag: 'TE8266MEMF', type: 'Floor Lamps', color: 'Argentinian Blue', colorGroup: 'BLUE', arReady: true, sold: false, thumb: 't', specs: { widthCm: 25, heightCm: 80, lengthCm: 25 } },
    { tag: 'TE82610MONL', type: 'Floor Lamps', color: 'Argentinian Blue', colorGroup: 'BLUE', arReady: true, sold: false, thumb: 't', specs: { widthCm: 20, heightCm: 90, lengthCm: 20 } },
    { tag: 'EM82695OHO', type: 'Bowls', color: 'Aqua Serpentine', colorGroup: 'AQUA', arReady: true, sold: false, thumb: 't', specs: { widthCm: 48, heightCm: 17, lengthCm: 36 } },
    { tag: 'EM8262B', type: 'Bowls', color: 'Honey', colorGroup: 'HONEY', arReady: true, sold: false, thumb: 't', specs: { widthCm: 60, heightCm: 20, lengthCm: 40 } },
    { tag: 'JM8265OAA', type: 'Canoes', color: 'Aqua', colorGroup: 'AQUA', arReady: true, sold: false, thumb: 't', specs: { widthCm: 90, heightCm: 11, lengthCm: 23 } },
    { tag: 'JM8261HAH', type: 'Canoes', color: 'Pearlescent', colorGroup: 'PEARLESCENT', arReady: true, sold: false, thumb: 't', specs: { widthCm: 140, heightCm: 12, lengthCm: 24 } },
] as any;
assert.deepEqual(
    pickFeatured3D(curated, 5).map(x => x.tag),
    ['EM82653XMMN', 'TE8261OADO', 'TE82610MONL', 'EM82695OHO', 'JM8261HAH'],
);
console.log('catalogModel: ok');
