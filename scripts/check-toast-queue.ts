// Assert checks for the island toast queue (notify/store.ts), on a fake clock.
// Run: npx tsx scripts/check-toast-queue.ts
import assert from 'node:assert/strict';
import { mock } from 'node:test';

mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
Object.assign(globalThis, { window: {}, localStorage: { getItem: () => null, setItem: () => { } } });

const store = await import('../src/features/onyxIsland/notify/store');
const { pushNotification: push, dismissNotification: dismiss, isNotificationLive: live } = store;
const snap = store.getNotificationSnapshot;
const on = () => snap().current?.id;
const tick = (ms: number) => mock.timers.tick(ms);

let failed = 0;
const test = (name: string, fn: () => void) => {
    store.resumeToastTimer();
    dismiss();
    store.clearHistory();
    try {
        fn();
        console.log('ok   ' + name);
    } catch (e: any) {
        failed++;
        console.log('FAIL ' + name + ': ' + (e?.message || e));
    }
};

test('a waiting error survives a later success', () => {
    push({ id: 'a', kind: 'success', message: 'a' });
    push({ id: 'err', kind: 'error', message: 'err' });   // within 600 ms: waits
    push({ id: 'b', kind: 'success', message: 'b' });
    assert.equal(snap().queued, 2);
    tick(3600);
    assert.equal(on(), 'err');
    tick(6000);
    assert.equal(on(), 'b');
});

test('errors go ahead of non-errors, behind earlier errors', () => {
    push({ id: 'a', message: 'a' });
    push({ id: 'b', message: 'b' });
    push({ id: 'e1', kind: 'error', message: 'e1' });
    push({ id: 'e2', kind: 'error', message: 'e2' });
    const order = [on()];
    for (let i = 0; i < 3; i++) { dismiss(on()); order.push(on()); }
    assert.deepEqual(order, ['a', 'e1', 'e2', 'b']);
});

test('a persistent toast gives way and returns', () => {
    push({ id: 'new-version', message: 'v', duration: null });
    push({ id: 'a', message: 'a' });
    push({ id: 'b', message: 'b' });
    assert.equal(on(), 'a');
    assert.ok(live('new-version'));
    tick(3600);
    assert.equal(on(), 'b');
    tick(3600);
    assert.equal(on(), 'new-version');
    assert.equal(snap().queued, 0);
});

test('a loading toast resolved while waiting is shown', () => {
    push({ id: 'load', kind: 'loading', message: 'working' });
    push({ id: 'a', message: 'a' });
    push({ id: 'load', kind: 'loading', message: '50%' });
    assert.equal(on(), 'a');
    assert.equal(snap().queued, 1);
    push({ id: 'load', kind: 'success', message: 'done' });
    tick(3600);
    assert.equal(on(), 'load');
    assert.equal(snap().current?.message, 'done');
    assert.equal(snap().queued, 0);
});

test('a waiting loading toast resolved behind a persistent one takes the screen', () => {
    push({ id: 'load', kind: 'loading', message: 'working' });
    push({ id: 'keep', message: 'k', duration: null });   // load goes to the end
    push({ id: 'load', kind: 'success', message: 'done' });
    assert.equal(on(), 'load');
    tick(3600);
    assert.equal(on(), 'keep');
});

test('at most 4 wait: the oldest timed non-error is dropped', () => {
    push({ id: 'on', message: 'on' });
    push({ id: 'load', kind: 'loading', message: 'l' });
    push({ id: 'keep', message: 'k', duration: null });
    push({ id: 'e', kind: 'error', message: 'e' });
    push({ id: 'old', message: 'old' });
    push({ id: 'new', message: 'new' });
    assert.equal(snap().queued, 4);
    assert.deepEqual(['load', 'keep', 'e', 'old', 'new'].filter(live), ['load', 'keep', 'e', 'new']);
    for (let i = 0; i < 6; i++) push({ id: 'x' + i, kind: 'error', message: 'x' + i });
    assert.equal(snap().queued, 9);   // errors, loading and persistent are never dropped
    assert.ok(!live('new'));
});

test('Infinity becomes persistent', () => {
    push({ id: 'v', message: 'v', duration: Infinity });
    assert.equal(snap().current?.duration, null);
    tick(60_000);
    assert.equal(on(), 'v');
});

test('an in-place readout update keeps the order', () => {
    push({ id: 'keep', message: 'k', duration: null });
    push({ id: 'live', ephemeral: true, source: 'device', message: '1', duration: null });
    push({ id: 'load', kind: 'loading', message: 'l' });
    assert.equal(on(), 'load');   // waiting: keep, then live
    for (let i = 0; i < 20; i++) push({ id: 'live', ephemeral: true, source: 'device', message: String(i), duration: null });
    assert.equal(on(), 'load');
    assert.equal(snap().queued, 2);
    dismiss('load');
    assert.equal(on(), 'keep');
    dismiss('keep');
    assert.equal(snap().current?.message, '19');
    assert.equal(snap().history.some((n) => n.id === 'live'), false);
});

test('a readout turned persistent behind a running timer is not lost', () => {
    push({ id: 'live', ephemeral: true, message: '1', duration: 8000 });
    push({ id: 'a', message: 'a' });
    push({ id: 'live', ephemeral: true, message: '2', duration: null });
    tick(8000);
    assert.equal(on(), 'a');
    tick(3600);
    assert.equal(on(), 'live');
});

test('a readout renews its time while only a persistent toast waits', () => {
    push({ id: 'keep', message: 'k', duration: Infinity });
    push({ id: 'live', ephemeral: true, message: '1', duration: 8000 });
    tick(7000);
    push({ id: 'live', ephemeral: true, message: '2', duration: 20000 });
    tick(19000);
    assert.equal(on(), 'live');
    tick(1000);
    assert.equal(on(), 'keep');
});

test('dismiss and pause work for waiting toasts', () => {
    push({ id: 'a', message: 'a' });
    push({ id: 'b', message: 'b' });
    push({ id: 'load', kind: 'loading', message: 'l' });
    dismiss('load');
    assert.equal(snap().queued, 1);
    assert.equal(snap().history.some((n) => n.id === 'load'), false);
    store.pauseToastTimer();
    dismiss('a');
    tick(60_000);
    assert.equal(on(), 'b');   // held: no timer
    store.resumeToastTimer();
    tick(3600);
    assert.equal(on(), undefined);
    push({ id: 'c', message: 'c' });
    push({ id: 'd', message: 'd' });
    dismiss();
    assert.equal(on(), undefined);
    assert.equal(snap().queued, 0);
});

test('custom cards are born read', () => {
    push({ id: 'card', message: '', render: () => null });
    assert.equal(snap().unread, 0);
});

mock.timers.reset();
if (failed) process.exit(1);
