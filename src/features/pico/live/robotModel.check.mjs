// node features/pico/live/robotModel.check.mjs  (Node 22.6+)
import assert from 'node:assert/strict';
import { applyMessage, dropLink, initialRobotState, offerKg, pairedRead, savableKg } from './robotModel.ts';

const weight = (value, stable = true, unit = 'kg') => ({ type: 'weight', text: value ? `${value} ${unit}` : '', value, unit, stable });
const run = (s, ...msgs) => msgs.reduce((a, m) => applyMessage(a, m, 1000), s);

const paired = run(initialRobotState, { type: 'scan', tagId: ' ab12 ', source: 'stick' }, weight(12.34));
assert.equal(pairedRead(paired, 1000).tag, 'AB12');
assert.equal(savableKg(paired.weight), 12.34);
assert.equal(pairedRead(paired, 1000 + 119_999).tag, 'AB12');
assert.equal(pairedRead(paired, 1000 + 120_000), null);

const cleared = run(paired, weight(0));
assert.equal(cleared.read, null);
assert.equal(cleared.weight, null);
assert.ok(run(initialRobotState, { type: 'scan', tagId: 'A' }, weight(1, false), weight(0)).read, 'unstable weight keeps the read');

assert.equal(run(paired, weight(6, false), weight(0)).read, null, 'lifted through an unstable reading');
const next = run({ ...paired, read: null, used: 12.34 }, { type: 'scan', tagId: 'B' }, weight(12.35));
assert.equal(offerKg(next), null, 'saved piece still on the scale');
assert.equal(offerKg(run(next, weight(8.5))), 8.5);
assert.equal(run(next, weight(6, false), weight(0)).read.tag, 'B', 'the new read survives lifting the saved piece');

const saved = { ...paired, saved: { tag: 'AB12', rowId: '1', kg: 12.34, oldKg: null } };
assert.ok(run(saved, weight(12.45)).saved, '1 % wobble');
assert.equal(run(saved, weight(12.72)).saved, null, '3 % change');
assert.equal(run(saved, { type: 'scan', tagId: 'C' }).saved, null);

assert.deepEqual(dropLink({ ...saved, status: 'lost', message: { text: 'x', at: 1 } }), { ...initialRobotState, status: 'lost', reads: paired.reads });

for (const bad of [null, 'x', {}, { type: 'scan', tagId: 5 }, { type: 'weight', text: 1, value: 2 }, { type: 'weight', text: '1 kg', value: '1' },
  { type: 'user', linked: 'yes' }, { type: 'devices', robot: {} }, { type: 'settings', error: 'not_linked' }, { type: 'set', id: 1, ok: true }]) {
  assert.equal(applyMessage(paired, bad, 2000), paired, JSON.stringify(bad));
}

const pending = { ...paired, pending: { id: 7, device: 'stick', key: 'volume' } };
assert.equal(run(pending, { type: 'set', id: 8, ok: true }), pending);
assert.deepEqual(run(pending, { type: 'set', id: 7, ok: false, error: 'offline' }).setError, { key: 'volume', code: 'offline' });

const w = (value, unit, stable = true) => savableKg({ text: 'x', value, unit, stable });
assert.equal(w(2, 'kg'), 2);
assert.equal(w(10, 'lb'), 4.536);
assert.equal(w(3, 'pcs'), null);
assert.equal(w(2, 'kg', false), null);
assert.equal(w(-1, 'kg'), null);

const seen = (face, look) => run(initialRobotState, { type: 'devices', robot: { bat: 90, charging: false, face, look }, stick: { online: false }, scale: { online: true } }).devices;
assert.deepEqual(seen('yawn', [-10, 4]).robot.look, { face: 'yawn', at: [-10, 4] });
assert.equal(seen(undefined, undefined).robot.look, undefined, 'older firmware');
assert.deepEqual(seen('yawn', [1]).robot, { bat: 90, charging: false });

let reads = initialRobotState;
for (let i = 0; i < 8; i++) reads = run(reads, { type: 'scan', tagId: `T${i}` });
assert.equal(reads.reads.length, 5);
assert.equal(reads.reads[0].tag, 'T7');

console.log('robotModel: ok');
