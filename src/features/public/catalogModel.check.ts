// Run: node src/features/public/catalogModel.check.ts
import assert from 'node:assert/strict';
import { bandGradient, groupBy, safeHex, tagParts, thumbSrc } from './catalogModel.ts';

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
assert.equal(thumbSrc('https://lh3.googleusercontent.com/d/abc_-1'), 'https://lh3.googleusercontent.com/d/abc_-1=w400-rw');
assert.equal(thumbSrc('https://lh3.googleusercontent.com/d/abc=w1600'), 'https://lh3.googleusercontent.com/d/abc=w400-rw');
assert.equal(thumbSrc('data:image/svg+xml,x'), 'data:image/svg+xml,x');
console.log('catalogModel: ok');
