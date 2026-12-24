import React, { useId, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { Key } from '../../components/ui';
import { getI18nLang, tr, trf } from '../../lib/i18n';
import { MESH_NODES } from '../../lib/network/localMeshMap';
import type { UserActiveSession } from '../../lib/presence/useUserPresence';
import { PersonDrawer } from './PersonDrawer';
import { ROLE_LABEL, canAdd, canEdit, isActive, roleOf, type Person, type PersonGroup } from './peopleModel';
import type { usePeople } from './usePeople';
import './people.css';

type People = ReturnType<typeof usePeople>;

const GROUPS: [PersonGroup, string][] = [
    ['online', 'Online now'],
    ['recent', 'Last 60 days'],
    ['inactive', 'Inactive'],
    ['never', 'Never signed in'],
];

const APP_URL = 'https://jouhayerk-cloud.github.io/onyx.mx/';

function invite(p: Person) {
    const role = roleOf(p);
    const subject = 'Your access to Onyx.mx';
    const body = `Hello ${p.name},\n\nYou have been given access to Onyx.mx.\n\nRole: ${ROLE_LABEL[role] ?? role}\nEmail: ${p.email}\n\nOpen the app: ${APP_URL}`;
    window.open(`mailto:${p.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, '_blank');
}

function dateOf(iso: string | null | undefined): string {
    const at = Date.parse(iso ?? '');
    return Number.isNaN(at) ? '—' : new Date(at).toLocaleDateString(getI18nLang() === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
}

function ago(iso: string | null | undefined, now: number): string {
    const min = Math.floor((now - Date.parse(iso ?? '')) / 60_000);
    if (Number.isNaN(min)) return '—';
    if (min < 1) return tr('Just now');
    if (min < 60) return trf('{n} min ago', { n: min });
    if (min < 1440) return trf('{n} h ago', { n: Math.floor(min / 60) });
    if (min < 43_200) return trf('{n} d ago', { n: Math.floor(min / 1440) });
    return dateOf(iso);
}

const initialsOf = (p: Person): string => {
    const words = (p.name || p.email).trim().split(/\s+/);
    return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
};

const DEVICE_TYPE: Record<UserActiveSession['device_type'], string> = {
    desktop: 'Computer', mobile: 'Phone', tablet: 'Tablet', edge_relay: 'Relay node',
};
/** View ids whose sidebar name is another word. */
const VIEW_NAME: Record<string, string> = { welcome: 'Home', upload: 'Add Entry', workbook: 'Archived', 'image-canvas': 'Image canvas' };

/** What the session reported. The presence service fills gaps with placeholders ('Onyx Node', 'App', 'Unknown'): those are left out. */
function describe(s: UserActiveSession) {
    const known = (v: string | null, ...placeholders: string[]) => (v && !placeholders.includes(v) ? v : '');
    const view = s.current_view;
    const node = s.ip_address ? MESH_NODES.find(n => n.ip === s.ip_address) : undefined;
    return {
        name: known(s.device_name, 'Onyx Node', 'Unknown Device') || tr(DEVICE_TYPE[s.device_type] ?? 'Computer'),
        facts: [
            known(s.client_platform, 'Unknown'),
            known(s.browser, 'App', 'Browser'),
            view && tr(VIEW_NAME[view] ?? view[0].toUpperCase() + view.slice(1).replace(/-/g, ' ')),
            s.ip_address,
            node && tr(node.name),
            s.is_idle && tr('Idle'),
        ].filter(Boolean).join(' · '),
    };
}

const PersonRow: React.FC<{ p: Person; data: People; open: boolean; onToggle: () => void; onEdit: () => void }> = ({ p, data, open, onToggle, onEdit }) => {
    const { me, mySessionId, now } = data;
    const moreId = useId();
    const online = p.sessions.length > 0;
    const idle = online && p.sessions.every(s => s.is_idle);
    const role = roleOf(p);
    const editable = canEdit(me, p);

    return (
        <li>
            <button type="button" className="gb-row pp-row" aria-expanded={open} aria-controls={moreId} onClick={onToggle}>
                <span className="pp-face" aria-hidden="true">
                    {initialsOf(p)}
                    {online && <i className="gb-dot" data-on={idle ? 'wait' : 'yes'} />}
                </span>
                <span className="gb-row__main">
                    <b>{p.name || tr('Unidentified session')}</b>
                    <span className="gb-dim">
                        {!isActive(p) && <span className="pp-off">{tr('Suspended')}{p.email && ' · '}</span>}
                        {p.email}
                    </span>
                </span>
                <span className="gb-row__end">
                    {role && <span className="pp-role">{tr(ROLE_LABEL[role] ?? role)}</span>}
                    {p.group !== 'never' && <span>{idle ? tr('Idle') : online ? tr('Online') : ago(p.seenAt, now)}</span>}
                </span>
                <ChevronDown className="pp-chev" size={16} aria-hidden="true" />
            </button>

            <div id={moreId} className="pp-more" hidden={!open}>
                {open && (
                    <>
                        {online && (
                            <ul className="pp-devices">
                                {p.sessions.map(s => {
                                    const { name, facts } = describe(s);
                                    return (
                                        <li key={s.session_id}>
                                            <b>{name}</b>
                                            <span className="gb-dim gb-num">{ago(s.last_seen_at, now)}</span>
                                            <span className="gb-dim">
                                                {s.session_id === mySessionId && <span className="pp-this">{tr('This device')}{facts && ' · '}</span>}
                                                {facts}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        {p.row && (
                            <dl className="pp-facts">
                                <div><dt>{tr('Times signed in')}</dt><dd className="gb-num">{p.row.total_submits ?? '—'}</dd></div>
                                <div><dt>{tr('Last sign-in')}</dt><dd className="gb-num">{dateOf(p.row.last_submit_at)}</dd></div>
                                {editable && p.row.notes && <div className="pp-notes"><dt>{tr('Notes')}</dt><dd>{p.row.notes}</dd></div>}
                            </dl>
                        )}
                        {editable && (
                            <div className="pp-acts">
                                <Key onClick={onEdit}>{tr('Edit')}</Key>
                                <Key onClick={() => invite(p)}>{tr('Invite')}</Key>
                            </div>
                        )}
                    </>
                )}
            </div>
        </li>
    );
};

/** Everyone with an account or a live session, in one list. The state comes from usePeople, shared with the page header. */
export const PeoplePanel: React.FC<{ data: People }> = ({ data }) => {
    const { people, loading, error, me, refresh } = data;
    const [openGroups, setOpenGroups] = useState<PersonGroup[]>(['online']);
    const [openKey, setOpenKey] = useState<string | null>(null);
    const [editing, setEditing] = useState<Person | 'new' | null>(null);
    const titleId = useId();

    return (
        <section className="gb-card pp" aria-labelledby={titleId}>
            <div className="gb-head">
                <h2 id={titleId}>{tr('People')}{people.length > 0 && <span className="pp-count gb-num"> {people.length}</span>}</h2>
                {canAdd(me) && <Key icon={<Plus size={16} />} onClick={() => setEditing('new')}>{tr('Add person')}</Key>}
            </div>

            {error && (
                <div className="pp-error" role="alert">
                    <p>{trf('Could not load the list: {e}', { e: error })}</p>
                    <Key busy={loading} onClick={() => void refresh()}>{tr('Try again')}</Key>
                </div>
            )}
            {!people.length && !error && <p className="gb-note" role="status">{loading ? tr('Loading…') : tr('No people yet')}</p>}

            {GROUPS.map(([group, label]) => {
                const list = people.filter(p => p.group === group);
                const open = openGroups.includes(group);
                return list.length > 0 && (
                    <React.Fragment key={group}>
                        <h3 className="gb-sub pp-group">
                            <button type="button" aria-expanded={open} aria-controls={`${titleId}-${group}`}
                                onClick={() => setOpenGroups(g => (open ? g.filter(x => x !== group) : [...g, group]))}>
                                {tr(label)} <span className="pp-count gb-num">{list.length}</span>
                                <ChevronDown className="pp-chev" size={16} aria-hidden="true" />
                            </button>
                        </h3>
                        <ul id={`${titleId}-${group}`} className="gb-list" hidden={!open}>
                            {open && list.map(p => (
                                <PersonRow key={p.key} p={p} data={data} open={openKey === p.key}
                                    onToggle={() => setOpenKey(k => (k === p.key ? null : p.key))}
                                    onEdit={() => setEditing(p)} />
                            ))}
                        </ul>
                    </React.Fragment>
                );
            })}

            {editing && <PersonDrawer data={data} person={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
        </section>
    );
};
