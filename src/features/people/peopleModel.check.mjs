// node src/features/people/peopleModel.check.mjs  (Node 22.6+)
import assert from 'node:assert/strict';
import { RECENT_MS, buildPeople, canAdd, canEdit, canRemove, canSetAccess, changesOf, isActive, mergeTabs, roleOf, rolesFor } from './peopleModel.ts';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const iso = (ago) => new Date(NOW - ago).toISOString();
const user = (o) => ({ id: o.email, role: 'Vendor', display_name: null, notes: null, created_at: iso(0), is_active: true, last_submit_at: null, total_submits: 0, ...o });
const session = (o) => ({ session_id: 's1', user_id: null, user_email: null, user_name: null, device_name: 'Desktop', device_type: 'desktop',
  client_platform: 'Windows', browser: 'Chrome', ip_address: null, current_view: '', last_action: '', is_idle: false, last_seen_at: iso(0), created_at: iso(0), ...o });
const groups = (...users) => Object.fromEntries(buildPeople([], users, NOW).map((p) => [p.email, p.group]));

// Groups
assert.deepEqual(groups(
  user({ email: 'edge', last_submit_at: iso(RECENT_MS) }),
  user({ email: 'old', last_submit_at: iso(RECENT_MS + 1) }),
  user({ email: 'new' }),
  user({ email: 'counted', total_submits: 3 }),
  user({ email: 'countedOld', total_submits: 3, created_at: iso(RECENT_MS + 1) }),
), { edge: 'recent', old: 'inactive', new: 'never', counted: 'recent', countedOld: 'inactive' });
assert.equal(buildPeople([], [user({ email: 'counted', total_submits: 3 })], NOW)[0].seenAt, null, 'creation is not shown as last seen');

// Joining: session + account are one person, whatever the letter case
const [joined, ...rest] = buildPeople(
  [session({ user_email: 'Ana@x.mx', user_name: 'ana' })],
  [user({ email: 'ana@x.mx', display_name: 'Ana Ruiz', last_submit_at: iso(RECENT_MS * 2) })], NOW);
assert.equal(rest.length, 0);
assert.deepEqual([joined.name, joined.group, joined.sessions.length], ['Ana Ruiz', 'online', 1]);
assert.equal(buildPeople([session({}), session({ session_id: 's2' })], [], NOW).length, 2, 'unidentified sessions stay apart');

// Tabs
const me = { id: 'u', email: 'me@x.mx', name: 'Me' };
const tabs = mergeTabs([
  session({ session_id: 'mine', last_seen_at: iso(5000) }),
  session({ session_id: 'other', user_email: 'me@x.mx', current_view: 'inventory' }),
  session({ session_id: 'phone', user_email: 'me@x.mx', device_name: 'Phone', last_seen_at: iso(9000) }),
], 'mine', me);
assert.deepEqual(tabs.map((s) => [s.session_id, s.current_view]), [['mine', 'inventory'], ['phone', '']], 'newest tab wins, this device stays marked');

// Roles and permissions
const one = (o) => buildPeople([], [user({ email: 'p@x.mx', ...o })], NOW)[0];
const dev = { role: 'Developer', email: 'dev@x.mx', control: true };
const admin = { role: 'Admin', email: 'admin@x.mx', control: false };
const vendor = one({ display_name: 'Admin Root', email: 'root-admin@x.mx' });
assert.equal(roleOf(vendor), 'Vendor', 'the name never makes a role');
assert.equal(roleOf(buildPeople([session({ user_email: 'root-admin@x.mx' })], [], NOW)[0]), '');
assert.equal(isActive(one({ is_active: null })), true);
assert.equal(isActive(one({ is_active: false })), false);

const self = one({ email: 'DEV@x.mx', role: 'Developer' });
assert.deepEqual([canEdit(dev, self), canSetAccess(dev, self), canRemove(dev, self)], [true, false, false]);
const boss = one({ role: 'Developer' });
assert.deepEqual([canEdit(admin, boss), canSetAccess(admin, boss), canSetAccess(dev, boss)], [true, false, true]);
assert.deepEqual([canAdd(dev), canAdd(admin), canRemove(dev, vendor), canRemove(admin, vendor), canSetAccess(admin, vendor)], [true, false, true, false, true]);
assert.equal(canEdit({ role: 'ClientBoss', email: 'c@x.mx', control: false }, vendor), false);
assert.equal(canEdit(dev, buildPeople([session({ user_email: 'x@x.mx' })], [], NOW)[0]), false, 'no account, nothing to edit');
assert.equal(rolesFor(admin).includes('Developer'), false);
assert.equal(rolesFor(dev).includes('Developer'), true);

// Only what changed, only what is allowed
const form = (p, o) => ({ name: p.row.display_name ?? '', role: roleOf(p), active: isActive(p), ...o });
assert.deepEqual(changesOf(dev, vendor, form(vendor, {})), {});
assert.deepEqual(changesOf(dev, vendor, form(vendor, { name: ' ' })), { display_name: null });
assert.deepEqual(changesOf(admin, vendor, form(vendor, { role: 'Admin', active: false })), { role: 'Admin', is_active: false });
assert.deepEqual(changesOf(admin, vendor, form(vendor, { role: 'Developer' })), {});
assert.deepEqual(changesOf(admin, boss, form(boss, { name: 'B', role: 'Vendor', active: false })), { display_name: 'B' });
const typo = one({ role: 'vendor' });
assert.deepEqual(changesOf(dev, typo, form(typo, { name: 'V' })), { display_name: 'V' }, 'a wrong stored role is not rewritten by a name edit');
assert.deepEqual(changesOf(dev, typo, form(typo, { role: 'Vendor' })), { role: 'Vendor' });

console.log('peopleModel: ok');
