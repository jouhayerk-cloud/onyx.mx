import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ban, CalendarCheck, Copy, Link2, Plus, RefreshCw, Share2, X } from 'lucide-react';
import QRCode from 'qrcode';
import { Dialog, Field, Input, Key } from '../../components/ui';
import {
    createCatalog,
    expiryToIso,
    isoToDate,
    listCatalogs,
    prepareCatalog,
    updateCatalog,
    type CatalogEntry,
    type CatalogRecord,
} from '../../lib/catalogPublish';
import { catalogUrl } from '../../lib/catalogContract';
import { tr, trf } from '../../lib/i18n';
import './catalogShare.css';

export interface CatalogShareModalProps {
    /** The selected inventoryAtom records. */
    records: CatalogRecord[];
    /** The rate and workbook prefix the PDF catalog export uses, so both sort the same. */
    rate: number;
    workbookPrefix: string;
    onClose: () => void;
}

type Pending = { action: 'update' | 'revoke'; entry: CatalogEntry };

const publishedNote = (count: number, leftOut: number) =>
    trf('{n} items published.', { n: count }) + (leftOut ? ` ${trf('{n} left out (no tag, hidden or production).', { n: leftOut })}` : '');

const isPast = (date: string) => !!date && date < isoToDate(Date.now());

/** Publish the selection as a public catalog link, and manage the published ones. Developer and Admin only. */
export const CatalogShareModal: React.FC<CatalogShareModalProps> = ({ records, rate, workbookPrefix, onClose }) => {
    const [title, setTitle] = useState('');
    const [subtitle, setSubtitle] = useState('');
    const [expiry, setExpiry] = useState('');
    const [published, setPublished] = useState<{ id: string; url: string; qr: string } | null>(null);
    const [catalogs, setCatalogs] = useState<CatalogEntry[] | null>(null);
    const [pending, setPending] = useState<Pending | null>(null);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const titleId = useId();
    const sheetRef = useRef<HTMLDivElement>(null);

    const run = async (key: string, task: () => Promise<void>) => {
        setBusy(key);
        setError('');
        setNotice('');
        try {
            await task();
        } catch (err: any) {
            setError(tr(err?.message || 'Something went wrong'));
        } finally {
            setBusy('');
        }
    };
    const reload = async () => setCatalogs(await listCatalogs());
    // Closing mid-write would create or change a public link that nobody was shown.
    const saving = !!busy && busy !== 'list';
    const close = () => { if (!saving) onClose(); };

    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        // The sheet is portalled to <body>, so an inert app root keeps focus and taps inside it.
        const root = document.getElementById('root');
        root?.setAttribute('inert', '');
        sheetRef.current?.focus();
        run('list', reload);
        return () => { root?.removeAttribute('inert'); opener?.focus?.(); };
    }, []);

    const copyLink = async (url: string) => {
        try {
            await navigator.clipboard.writeText(url);
            setError('');
            setNotice(tr('Link copied'));
        } catch {
            setError(`${tr('Could not copy. The link is:')} ${url}`);
        }
    };

    const publish = (e: React.FormEvent) => {
        e.preventDefault();
        if (busy || !title.trim() || !records.length) return;
        if (isPast(expiry)) { setError(tr('The expiry date is in the past.')); return; }
        run('publish', async () => {
            const built = await prepareCatalog(records, rate, workbookPrefix);
            const { id, code } = await createCatalog({
                title: title.trim(),
                subtitle: subtitle.trim() || null,
                expires_at: expiryToIso(expiry),
                items: built.items,
            });
            const url = catalogUrl(code, title);
            const qr = await QRCode.toDataURL(url, { width: 440, margin: 2 }).catch(() => '');
            setPublished({ id, url, qr });
            setNotice(publishedNote(built.items.length, built.leftOut));
            await reload();
        });
    };

    const confirmPending = () => {
        if (!pending) return;
        const { action, entry } = pending;
        setPending(null);
        run(`${action}:${entry.id}`, async () => {
            let message = tr('Catalog revoked.');
            if (action === 'update') {
                const built = await prepareCatalog(records, rate, workbookPrefix);
                await updateCatalog(entry.id, { items: built.items });
                message = publishedNote(built.items.length, built.leftOut);
            } else {
                await updateCatalog(entry.id, { revoked_at: new Date().toISOString() });
                if (published?.id === entry.id) setPublished(null);
            }
            setNotice(message);
            await reload();
        });
    };

    const saveExpiry = (entry: CatalogEntry, date: string) => {
        if (isPast(date)) { setError(tr('The expiry date is in the past.')); return; }
        run(`expiry:${entry.id}`, async () => {
            await updateCatalog(entry.id, { expires_at: expiryToIso(date) });
            setNotice(tr('Expiry saved.'));
            await reload();
        });
    };

    return createPortal(
        <div
            className="ui-root cs-overlay"
            onClick={(e) => { if (e.target === e.currentTarget) close(); }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}
        >
            <div ref={sheetRef} className="cs-sheet liquid-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
                <header className="cs-bar cs-bar--head">
                    <h2 id={titleId} className="cs-title">{tr('Share catalog')}</h2>
                    <Key variant="quiet" iconOnly label={tr('Close')} icon={<X size={16} aria-hidden="true" />} disabled={saving} onClick={close} />
                </header>

                <div className="cs-body">
                    {error && <p className="cs-msg cs-msg--error" role="alert">{error}</p>}
                    {notice && <p className="cs-msg" role="status">{notice}</p>}

                    {published ? (
                        <section className="cs-result">
                            <div className="cs-link">
                                <Input mono readOnly value={published.url} aria-label={tr('Catalog link')} onFocus={(e) => e.target.select()} />
                                <Key variant="go" icon={<Copy size={14} aria-hidden="true" />} onClick={() => copyLink(published.url)}>{tr('Copy link')}</Key>
                            </div>
                            {published.qr && <img className="cs-qr" src={published.qr} alt={tr('QR code of the catalog link')} />}
                            <Key variant="quiet" icon={<Plus size={14} aria-hidden="true" />} onClick={() => { setPublished(null); setNotice(''); }}>{tr('New catalog')}</Key>
                        </section>
                    ) : (
                        <form className="cs-form" onSubmit={publish}>
                            <Field label={tr('Title')}>
                                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
                            </Field>
                            <Field label={tr('Subtitle')} aside={tr('Optional')}>
                                <Input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} maxLength={160} />
                            </Field>
                            <Field label={tr('Expires on')} hint={tr('Leave empty to never expire.')}>
                                <Input type="date" value={expiry} min={isoToDate(Date.now())} onChange={(e) => setExpiry(e.target.value)} />
                            </Field>
                            <div className="cs-submit">
                                <span className="cs-meta ui-tnum">{trf('{n} items selected', { n: records.length })}</span>
                                <Key type="submit" variant="go" size="lg" busy={busy === 'publish'} disabled={!title.trim() || !records.length || (!!busy && busy !== 'publish')}
                                    icon={<Share2 size={14} aria-hidden="true" />}>
                                    {tr('Publish')}
                                </Key>
                            </div>
                        </form>
                    )}

                    <section className="cs-list" aria-label={tr('Published catalogs')}>
                        <h3 className="cs-heading">{tr('Published catalogs')}</h3>
                        {catalogs === null && busy === 'list' && <p className="cs-meta">{tr('Loading...')}</p>}
                        {catalogs?.length === 0 && <p className="cs-meta">{tr('No published catalogs.')}</p>}
                        {catalogs?.map(entry => (
                            <CatalogEntryRow
                                key={`${entry.id}:${entry.expires_at}`}
                                entry={entry}
                                busy={busy}
                                canUpdate={records.length > 0}
                                onCopy={() => copyLink(catalogUrl(entry.code, entry.title))}
                                onSaveExpiry={(date) => saveExpiry(entry, date)}
                                onAsk={(action) => setPending({ action, entry })}
                            />
                        ))}
                    </section>
                </div>

                {pending && (
                    <Dialog
                        title={pending.action === 'revoke' ? tr('Revoke this catalog?') : tr('Replace the items of this catalog?')}
                        onCancel={() => setPending(null)}
                        actions={<>
                            <Key data-autofocus onClick={() => setPending(null)}>{tr('Cancel')}</Key>
                            <Key variant={pending.action === 'revoke' ? 'danger' : 'go'} onClick={confirmPending}>
                                {pending.action === 'revoke' ? tr('Revoke') : tr('Update')}
                            </Key>
                        </>}
                    >
                        <p>{pending.entry.title}</p>
                        <p>{pending.action === 'revoke'
                            ? tr('Its link and QR code stop working. This cannot be undone here.')
                            : trf('The same link will show the current selection ({n} items).', { n: records.length })}</p>
                    </Dialog>
                )}
            </div>
        </div>,
        document.body,
    );
};

const CatalogEntryRow: React.FC<{
    entry: CatalogEntry;
    busy: string;
    canUpdate: boolean;
    onCopy: () => void;
    onSaveExpiry: (date: string) => void;
    onAsk: (action: Pending['action']) => void;
}> = ({ entry, busy, canUpdate, onCopy, onSaveExpiry, onAsk }) => {
    const stored = entry.expires_at ? isoToDate(entry.expires_at) : '';
    const [date, setDate] = useState(stored);
    const expired = !!entry.expires_at && new Date(entry.expires_at).getTime() < Date.now();

    return (
        <article className="cs-row">
            <div className="cs-row__head">
                <strong className="cs-row__title">{entry.title}</strong>
                <span className="cs-meta ui-tnum">
                    {trf('Updated {date}', { date: isoToDate(entry.updated_at) })}
                    {expired && ` · ${tr('Expired')}`}
                </span>
            </div>
            <div className="cs-row__acts">
                <Input type="date" value={date} min={isoToDate(Date.now())} onChange={(e) => setDate(e.target.value)}
                    aria-label={`${tr('Expires on')}: ${entry.title}`} title={tr('Leave empty to never expire.')} />
                {date !== stored && (
                    <Key variant="go" busy={busy === `expiry:${entry.id}`} disabled={!!busy && busy !== `expiry:${entry.id}`}
                        icon={<CalendarCheck size={14} aria-hidden="true" />} onClick={() => onSaveExpiry(date)}>{tr('Save')}</Key>
                )}
                {!stored && date === stored && <span className="cs-meta">{tr('Never expires')}</span>}
                <span className="ui-grow" />
                <Key icon={<Link2 size={14} aria-hidden="true" />} onClick={onCopy}>{tr('Copy link')}</Key>
                <Key busy={busy === `update:${entry.id}`} disabled={!canUpdate || (!!busy && busy !== `update:${entry.id}`)}
                    icon={<RefreshCw size={14} aria-hidden="true" />} onClick={() => onAsk('update')}
                    title={tr('Update with current selection')}>{tr('Update')}</Key>
                <Key variant="stop" busy={busy === `revoke:${entry.id}`} disabled={!!busy && busy !== `revoke:${entry.id}`}
                    icon={<Ban size={14} aria-hidden="true" />} onClick={() => onAsk('revoke')}>{tr('Revoke')}</Key>
            </div>
        </article>
    );
};
