// node src/lib/pullGuard.check.ts
import assert from 'node:assert/strict';
import { canStartPull } from './pullGuard.ts';

const el = (scrollTop: number, parentElement: any = null, modal = false) => ({ scrollTop, parentElement, getAttribute: () => (modal ? 'true' : null) });

assert.equal(canStartPull(el(0, el(0))), true, 'everything at the top');
assert.equal(canStartPull(el(0, el(400, el(0)))), false, 'scrolled page (#tagview): scrolling back up must not reload');
assert.equal(canStartPull(el(0, el(0, el(0), true))), false, 'inside a dialog');
assert.equal(canStartPull(null), true);
console.log('pullGuard ok');
