/** People on the Dashboard: who is online, who has an account, and what the signed-in person may change. Pure, no imports at run time. */
import type { UserActiveSession } from '../../lib/presence/presenceService';

/** A row of app_users, as far as this feature reads it. */
export interface AppUser {
    id: string;
    email: string;
    role: string;
    display_name: string | null;
    notes: string | null;
    created_at: string | null;
    is_active: boolean | null;
    last_submit_at: string | null;
    total_submits: number | null;
}

export type PersonGroup = 'online' | 'recent' | 'inactive' | 'never';

export interface Person {
    key: string;
    /** The app_users row; null for a live session that matches no account. */
    row: AppUser | null;
    email: string;
    /** '' when nothing identifies the session. */
    name: string;
    group: PersonGroup;
    /** Last live signal, else the last sign-in; null when neither is known. */
    seenAt: string | null;
    sessions: UserActiveSession[];
}

/** The signed-in person. `control` may add and remove people: Developer only. */
export interface Me {
    role?: string | null;
    email?: string | null;
    control: boolean;
}

export interface PersonForm {
    name: string;
    role: string;
    active: boolean;
}

export type PersonPatch = Partial<Pick<AppUser, 'display_name' | 'role' | 'is_active'>>;

export const RECENT_MS = 60 * 24 * 60 * 60 * 1000;

/** The exact strings navAccess.ts and the RLS policies compare against: any other spelling leaves the person without access. */
export const ROLE_LABEL: Readonly<Record<string, string>> = {
    Developer: 'Developer',
    Admin: 'Admin',
    ClientBoss: 'Client boss',
    ClientAccounting: 'Client accounting',
    ClientViewer: 'Client viewer',
    Vendor: 'Vendor',
};

const norm = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const ms = (iso: string | null | undefined): number => Date.parse(iso ?? '') || 0;

/** One session per device: tabs of the same person on the same device collapse into the newest, and this device stays marked. */
export function mergeTabs(
    sessions: readonly UserActiveSession[],
    mySessionId: string,
    me: { id: string; email: string; name: string } | null,
): UserActiveSession[] {
    const byDevice = new Map<string, UserActiveSession>();
    for (const raw of sessions) {
        const mine = raw.session_id === mySessionId;
        // The Realtime channel carries no identity, so this device's own session is labelled from the login.
        const s = mine && !raw.user_email && me
            ? { ...raw, user_id: raw.user_id || me.id, user_email: me.email, user_name: raw.user_name || me.name }
            : raw;
        const who = s.user_email || s.user_id;
        const key = who ? `${who}::${s.device_name}::${s.client_platform}`.toLowerCase() : `session::${s.session_id}`;
        const prev = byDevice.get(key);
        const newest = !prev || ms(s.last_seen_at) >= ms(prev.last_seen_at) ? s : prev;
        byDevice.set(key, mine || prev?.session_id === mySessionId ? { ...newest, session_id: mySessionId } : newest);
    }
    return [...byDevice.values()].sort((a, b) => ms(b.last_seen_at) - ms(a.last_seen_at));
}

/** When a person was last around; an account that never recorded a sign-in time counts from its creation. */
const lastAt = (p: Person): number => ms(p.seenAt ?? p.row?.created_at);

function groupOf(p: Person, now: number): PersonGroup {
    if (p.sessions.length) return 'online';
    if (!p.row?.last_submit_at && !(Number(p.row?.total_submits) > 0)) return 'never';
    const at = lastAt(p);
    return at > 0 && now - at <= RECENT_MS ? 'recent' : 'inactive';
}

/** Live sessions and accounts joined into one entry per person, newest first ('never' by name). */
export function buildPeople(
    sessions: readonly UserActiveSession[],
    users: readonly AppUser[],
    now: number,
): Person[] {
    const byKey = new Map<string, Person>();
    const entry = (key: string, email: string): Person => {
        let p = byKey.get(key);
        if (!p) {
            p = { key, row: null, email, name: email.split('@')[0], group: 'online', seenAt: null, sessions: [] };
            byKey.set(key, p);
        }
        return p;
    };

    for (const s of sessions) {
        // A session without identity stays on its own instead of piling into one unknown person.
        const p = entry(norm(s.user_email || s.user_id || s.user_name || `session:${s.session_id}`), s.user_email ?? '');
        if (s.user_name) p.name = s.user_name;
        p.sessions.push(s);
        if (ms(s.last_seen_at) > ms(p.seenAt)) p.seenAt = s.last_seen_at;
    }
    for (const row of users) {
        const p = entry(norm(row.email || row.id), row.email ?? '');
        p.row = row;
        p.name = row.display_name?.trim() || p.name;
        p.seenAt ??= row.last_submit_at;
    }

    const people = [...byKey.values()];
    for (const p of people) p.group = groupOf(p, now);
    return people.sort((a, b) =>
        a.group === 'never' && b.group === 'never' ? a.name.localeCompare(b.name) : lastAt(b) - lastAt(a));
}

/** The stored role and nothing else: it is never guessed from a name or an address. '' without an account. */
export const roleOf = (p: Person): string => (p.row?.role ?? '').trim();
/** Only an explicit false suspends. */
export const isActive = (p: Person): boolean => p.row?.is_active !== false;
export const isSelf = (me: Me, p: Person): boolean => !!norm(me.email) && norm(me.email) === norm(p.email);

const manages = (me: Me): boolean => me.role === 'Developer' || me.role === 'Admin';

export const canEdit = (me: Me, p: Person): boolean => manages(me) && !!p.row;
/** Role, access and removal: never on yourself, and an Admin never on a Developer. */
export const canSetAccess = (me: Me, p: Person): boolean =>
    canEdit(me, p) && !!norm(me.email) && !isSelf(me, p) && !(me.role === 'Admin' && norm(roleOf(p)) === 'developer');
export const canAdd = (me: Me): boolean => manages(me) && me.control;
export const canRemove = (me: Me, p: Person): boolean => canSetAccess(me, p) && me.control;
/** The roles this person may give: only a Developer makes another Developer. */
export const rolesFor = (me: Me): string[] => Object.keys(ROLE_LABEL).filter(r => r !== 'Developer' || me.role === 'Developer');

/** Only the fields that changed and that `me` may change, so a name edit never rewrites the role. */
export function changesOf(me: Me, p: Person, form: PersonForm): PersonPatch {
    const patch: PersonPatch = {};
    if (!canEdit(me, p)) return patch;
    const name = form.name.trim() || null;
    if (name !== (p.row?.display_name?.trim() || null)) patch.display_name = name;
    if (canSetAccess(me, p)) {
        if (form.role !== roleOf(p) && rolesFor(me).includes(form.role)) patch.role = form.role;
        if (form.active !== isActive(p)) patch.is_active = form.active;
    }
    return patch;
}
