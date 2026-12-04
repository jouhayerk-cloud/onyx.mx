// Run: node src/features/public/catalogModel.check.ts
import assert from 'node:assert/strict';
import { bandGradient, cardInvoiceTitle, cardSpecTitle, groupBy, safeHex, tagParts, thumbSrc, totalLine } from './catalogModel.ts';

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
console.log('catalogModel: ok');
