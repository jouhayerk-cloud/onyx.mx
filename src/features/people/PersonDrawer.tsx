import React, { useId, useState } from 'react';
import { Dialog, Drawer, Field, Input, Key, Segmented, Select, Textarea } from '../../components/ui';
import { tr, trf } from '../../lib/i18n';
import { ROLE_LABEL, canRemove, canSetAccess, isActive, isSelf, roleOf, rolesFor, type Person } from './peopleModel';
import type { usePeople } from './usePeople';

/** Adds a person (`person` null) or edits one: name, role, access, removal. */
export const PersonDrawer: React.FC<{ data: ReturnType<typeof usePeople>; person: Person | null; onClose: () => void }> = ({ data, person, onClose }) => {
    const { me, add, save, remove } = data;
    const formId = useId();
    const stored = person ? roleOf(person) : '';
    const [email, setEmail] = useState('');
    const [name, setName] = useState(person?.row?.display_name ?? '');
    const [role, setRole] = useState(person ? stored : 'Vendor');
    const [active, setActive] = useState(person ? isActive(person) : true);
    const [notes, setNotes] = useState('');
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);

    const locked = !!person && !canSetAccess(me, person);
    const roles = rolesFor(me).map(r => ({ value: r, label: tr(ROLE_LABEL[r]) }));
    // A stored role this person cannot give, or that is not valid, stays visible so it can be read and repaired.
    if (stored && !roles.some(r => r.value === stored)) {
        roles.unshift({ value: stored, label: ROLE_LABEL[stored] ? tr(ROLE_LABEL[stored]) : `${stored} (${tr('not a valid role')})` });
    }

    const close = () => { if (!busy) onClose(); };
    const run = async (work: () => Promise<boolean>) => {
        if (busy) return;
        setBusy(true);
        const ok = await work();
        setBusy(false);
        if (ok) onClose();
    };
    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        void run(() => (person ? save(person, { name, role, active }) : add({ email, role, name, notes })));
    };

    return (
        <Drawer
            variant="overlay"
            className="pp-drawer"
            title={person ? person.name || person.email : tr('Add person')}
            onClose={close}
            footer={<>
                <Key onClick={close}>{tr('Cancel')}</Key>
                <Key variant="go" type="submit" form={formId} busy={busy && !asking}>{person ? tr('Save changes') : tr('Add person')}</Key>
            </>}
        >
            <form id={formId} className="pp-form" onSubmit={submit}>
                {person
                    ? <p className="pp-mail">{person.email}</p>
                    : (
                        <Field label={tr('Email')}>
                            <Input type="email" required autoComplete="off" autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} />
                        </Field>
                    )}
                <Field label={tr('Name')}>
                    <Input autoComplete="off" value={name} onChange={e => setName(e.target.value)} />
                </Field>
                <Field label={tr('Role')}>
                    <Select value={role} disabled={locked} onChange={e => setRole(e.target.value)} options={roles} placeholder={person && !stored ? '—' : undefined} />
                </Field>
                {person ? (
                    <Field label={tr('Access')} group>
                        <Segmented
                            label={tr('Access')}
                            value={active ? 'on' : 'off'}
                            disabled={locked}
                            onChange={v => setActive(v === 'on')}
                            options={[{ value: 'on', label: tr('Active') }, { value: 'off', label: tr('Suspended') }]}
                        />
                    </Field>
                ) : (
                    <Field label={tr('Notes')}>
                        <Textarea value={notes} onChange={e => setNotes(e.target.value)} />
                    </Field>
                )}
                {person && locked && (
                    <p className="pp-mail">
                        {isSelf(me, person) ? tr('You cannot change your own role or status.') : tr("Only a Developer can change this person's role or access.")}
                    </p>
                )}
            </form>

            {person && canRemove(me, person) && (
                <div className="pp-remove"><Key variant="stop" onClick={() => setAsking(true)}>{tr('Remove person')}</Key></div>
            )}

            {asking && person && (
                <Dialog
                    title={trf('Remove {name}?', { name: person.name || person.email })}
                    onCancel={() => { if (!busy) setAsking(false); }}
                    actions={<>
                        <Key data-autofocus disabled={busy} onClick={() => setAsking(false)}>{tr('Cancel')}</Key>
                        <Key variant="danger" busy={busy} onClick={() => void run(() => remove(person))}>{tr('Remove')}</Key>
                    </>}
                >
                    <p>{trf('{email} will lose access to the app. This cannot be undone.', { email: person.email })}</p>
                </Dialog>
            )}
        </Drawer>
    );
};
