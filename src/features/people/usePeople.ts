import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAtomValue } from 'jotai';
import { userAtom } from '../../lib/atoms';
import { tr, trf } from '../../lib/i18n';
import { useUserPresence } from '../../lib/presence/useUserPresence';
import { supabase } from '../../lib/supabase';
import toast from '../onyxIsland/notify/toast';
import { useNow } from '../pico/surfaces/useDeviceFleet';
import {
    buildPeople, canAdd, canRemove, changesOf, mergeTabs, rolesFor,
    type AppUser, type Me, type Person, type PersonForm,
} from './peopleModel';

const textOf = (e: unknown): string => (e as { message?: string } | null)?.message || String(e);

/** Runs one write and says how it went. RLS refuses an update or delete without an error, so no row back is a failure too. */
async function write(
    run: PromiseLike<{ data: { id: string }[] | null; error: { message: string } | null }>,
    done: string,
): Promise<boolean> {
    try {
        const { data, error } = await run;
        if (error) throw error;
        if (!data?.length) throw new Error(tr('the database did not accept the change'));
        toast.success(done);
        return true;
    } catch (e) {
        toast.error(trf('Could not save: {e}', { e: textOf(e) }));
        return false;
    }
}

/** Live sessions and accounts as one list of people, with the writes the signed-in person may make. */
export function usePeople() {
    const user = useAtomValue(userAtom);
    const { sessions: live, refetch, mySessionId } = useUserPresence({ pollIntervalMs: 15_000 });
    const now = useNow();
    const [users, setUsers] = useState<AppUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const { data, error: e } = await supabase.from('app_users').select('*').order('created_at', { ascending: false });
            if (e) throw e;
            setUsers((data ?? []) as AppUser[]);
            setError(null);
        } catch (e) {
            setError(textOf(e)); // the last list stays on screen
        } finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => { void load(); }, [load]);

    const refresh = useCallback(async () => { await Promise.all([refetch(), load()]); }, [refetch, load]);

    const me = useMemo<Me>(() => ({ role: user?.role, email: user?.email, control: user?.role === 'Developer' }), [user]);
    const sessions = useMemo(() => mergeTabs(live, mySessionId, user), [live, mySessionId, user]);
    const people = useMemo(() => buildPeople(sessions, users, now), [sessions, users, now]);

    const add = async (form: { email: string; role: string; name: string; notes: string }): Promise<boolean> => {
        if (!canAdd(me) || !rolesFor(me).includes(form.role)) return false;
        const ok = await write(supabase.from('app_users').insert({
            email: form.email.trim().toLowerCase(),
            role: form.role,
            display_name: form.name.trim() || null,
            notes: form.notes.trim() || null,
        }).select('id'), tr('Person added'));
        if (ok) void load();
        return ok;
    };

    const save = async (p: Person, form: PersonForm): Promise<boolean> => {
        const patch = changesOf(me, p, form);
        const id = p.row?.id;
        if (!id || !Object.keys(patch).length) return true;
        const ok = await write(supabase.from('app_users').update(patch).eq('id', id).select('id'), tr('Changes saved'));
        if (ok) setUsers(list => list.map(u => (u.id === id ? { ...u, ...patch } : u)));
        return ok;
    };

    const remove = async (p: Person): Promise<boolean> => {
        const id = p.row?.id;
        if (!id || !canRemove(me, p)) return false;
        const ok = await write(supabase.from('app_users').delete().eq('id', id).select('id'), tr('Person removed'));
        if (ok) setUsers(list => list.filter(u => u.id !== id));
        return ok;
    };

    return {
        people, sessions, loading, error, refresh, me, mySessionId, now, add, save, remove,
        onlineCount: people.filter(p => p.group === 'online').length,
    };
}
