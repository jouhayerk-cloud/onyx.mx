// node features/pico/live/robotModel.check.mjs  (Node 22.6+)
import assert from 'node:assert/strict';
import { applyMessage, dropLink, engaged, initialRobotState, offerKg, pairedRead, savableKg, scaleOn, settingsOf, stickOf, stirred } from './robotModel.ts';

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

// Chan and the stick, each with its own link
const values = { volume: 60, brightness: 100, stone: 1, pattern: 3, voice: 'Leda' };
const stickMsg = (over = {}) => ({ type: 'stick', from: 'stick', bat: 80, charging: false, scale: true, face: 'happy', look: [1, 2], ...values, ...over });
const here = (robot, stick) => ({ type: 'here', robot, stick });
const chanMsgs = scale => [{ type: 'user', linked: true }, { type: 'devices', robot: { bat: 90, charging: false }, stick: { online: true, bat: 79 }, scale: { online: scale } },
  { type: 'settings', robot: values, stick: { ...values, volume: 10 } }];
const start = { ...initialRobotState, status: 'connecting' };

assert.equal(run(start, here(false, false)).status, 'offline');
assert.equal(run(start, here(false, true)).status, 'connecting');
assert.equal(run(start, here(false, false), here(true, false)).status, 'offline', 'until it answers');
const alone = run(start, here(false, true), stickMsg());
assert.equal(alone.status, 'linked');
assert.equal(alone.chan, false);
assert.deepEqual(stickOf(alone).look, { face: 'happy', at: [1, 2] });
assert.equal(scaleOn(alone), true);
assert.equal(settingsOf(alone, 'stick').volume, 60);
assert.equal(settingsOf(alone, 'robot'), null);
assert.equal(run(alone, stickMsg()), alone, 'said again');
assert.equal(run(alone, stickMsg({ bat: 79 })).stick.settings, alone.stick.settings, 'an open slider is left alone');
assert.equal(run(alone, stickMsg({ volume: 'x' })), alone);
const weighed = run(alone, { type: 'scan', from: 'stick', source: 'stick', tagId: 'A1' }, { ...weight(5), from: 'stick' });
assert.equal(offerKg(weighed), 5);
assert.equal(run(weighed, { ...weight(5), from: 'stick' }), weighed, 'weight said again');
assert.equal(run(weighed, here(false, false)).weight, null);
assert.equal(run(weighed, here(false, false)).status, 'offline');

const both = run(alone, here(true, true), ...chanMsgs(true), weight(3));
assert.equal(settingsOf(both, 'stick').volume, 60, 'its own word before what Chan hears');
assert.equal(run(both, { ...weight(4), from: 'stick' }), both, 'one scale, one reading');
const echoed = run(both, { type: 'scan', from: 'stick', source: 'stick', tagId: 'B2' }, { type: 'scan', source: 'stick', tagId: 'B2' });
assert.equal(echoed.reads.length, 1, 'the same read through Chan');
const chanLeft = run(both, here(false, true));
assert.deepEqual([chanLeft.status, chanLeft.chan, chanLeft.weight, chanLeft.devices], ['linked', false, null, null]);
assert.equal(stickOf(chanLeft).online, true);
assert.equal(offerKg(run(chanLeft, { ...weight(4), from: 'stick' })), 4, 'the stick takes over');
const stickLeft = run(both, here(true, false));
assert.deepEqual([stickLeft.status, stickLeft.chan, stickLeft.weight?.value], ['linked', true, 3]);
assert.deepEqual([stickOf(stickLeft).bat, settingsOf(stickLeft, 'stick').volume], [79, 10], 'Chan still hears it by radio');
assert.equal(run(run(both, here(false, true)), here(false, false)).status, 'offline');

// what opens the faces again
const asleep = run(alone, stickMsg({ face: 'sleepy' }));
assert.equal(stirred(start, alone), true, 'came online');
assert.equal(stirred(alone, run(alone, here(false, false))), false, 'went off');
assert.equal(stirred(both, chanLeft), false, 'one of the two went off');
assert.equal(stirred(chanLeft, run(chanLeft, here(true, true), ...chanMsgs(true))), true, 'Chan joins the stick');
for (const face of ['neutral', 'smile', 'curious', 'winking', 'yawn', 'drowsy', 'bliss']) {
  assert.equal(stirred(asleep, run(asleep, stickMsg({ face }))), false, `${face}: idle life`);
}
const talking = run(asleep, stickMsg({ face: 'listening' }));
assert.deepEqual([stirred(asleep, talking), engaged(talking), engaged(asleep)], [true, true, false]);
assert.equal(stirred(talking, run(talking, stickMsg({ face: 'listening', bat: 70 }))), false, 'battery ticks');
assert.equal(stirred(alone, weighed), true);
assert.equal(stirred(weighed, dropLink(weighed)), false, 'link lost');

console.log('robotModel: ok');
