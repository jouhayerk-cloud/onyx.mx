import React, { useState, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Key } from '../../components/ui';
import { tr, trf } from '../../lib/i18n';
import { el } from '../../lib/i18nEnums';

interface StoreUser {
    id: string;
    email: string;
    role: string;
    display_name: string | null;
    is_active: boolean;
    store_enabled?: boolean;
    store_logo?: string;
}

/** Admin panel that lists app users and toggles each user's store access. */
export function StoreSettingsPanel() {
    const [users, setUsers] = useState<StoreUser[]>([]);
    const [loading, setLoading] = useState(true);

    async function fetchUsers() {
        setLoading(true);
        const { data, error } = await supabase
            .from('app_users')
            .select('*')
            .order('created_at', { ascending: false });
        if (!error && data) {
            setUsers(data as StoreUser[]);
        }
        setLoading(false);
    }

    useEffect(() => {
        fetchUsers();
    }, []);

    const toggleStoreAccess = async (user: StoreUser) => {
        const newVal = !user.store_enabled;
        await supabase.from('app_users').update({ store_enabled: newVal }).eq('id', user.id);
        fetchUsers();
    };

    const updateStoreLogo = async (user: StoreUser) => {
        const url = prompt(trf('Logo URL for {name}', { name: user.display_name || user.email }), user.store_logo || '');
        if (url !== null) {
            await supabase.from('app_users').update({ store_logo: url }).eq('id', user.id);
            fetchUsers();
        }
    };

    return (
        <section className="gb-card">
            <div className="gb-head">
                <h2>{tr('Store access')}</h2>
                <Key variant="quiet" iconOnly icon={<RefreshCw size={16} />} label={tr('Refresh')} busy={loading} onClick={fetchUsers} />
            </div>
            <p className="gb-dim">{tr('Turn on the store catalog for a person and add their logo.')}</p>
            {loading && users.length === 0 ? (
                <p className="gb-note">{tr('Loading users...')}</p>
            ) : (
                <ul className="gb-list">
                    {users.map(u => (
                        <li key={u.id} className="gb-row">
                            <span className="ctl-logo">
                                {u.store_logo && <img src={u.store_logo} alt={tr('Logo')} />}
                            </span>
                            <span className="gb-row__main">
                                <b>{u.display_name || u.email}</b>
                                <span className="gb-dim">
                                    {el(u.role)} · {u.store_enabled ? tr('Store on') : tr('Store off')}
                                </span>
                            </span>
                            <span className="ctl-acts">
                                <Key variant="quiet" onClick={() => updateStoreLogo(u)}>{tr('Logo')}</Key>
                                <Key onClick={() => toggleStoreAccess(u)}>
                                    {u.store_enabled ? tr('Turn off') : tr('Turn on')}
                                </Key>
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
