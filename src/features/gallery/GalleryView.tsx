/**
 * Gallery: preview the rendered portrait / landscape JPG of each clean room image of the items sent from the
 * Inventory selection dock, download them to check, and Publish the ready ones to Drive (galleryPublish.ts).
 * The preview IS the exported JPG (same canvas), so what is on screen is what gets saved.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai/react';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, ExternalLink, UploadCloud } from 'lucide-react';
import { activeViewAtom, galleryItemIdsAtom, inventoryAtom } from '../../lib/atoms';
import { Key, Segmented, StatusPill } from '../../components/ui';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { tr, trf } from '../../lib/i18n';
import { setWorkHeld } from '../../lib/workGuard';
import toast from '../onyxIsland/notify/toast';
import {
    canvasToJpeg, galleryFileName, galleryReadiness, galleryRow, GalleryLayout, renderGalleryFrame, toGalleryItem,
} from './galleryFrame';
import { GalleryLogEntry, publishGalleryItem, readGalleryLog, saveGalleryLogToDb } from './galleryPublish';

function downloadBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Module level: a publish keeps running after the view is left (sidebar), so a remount must not start a second one.
let publishingNow = false;
const PUBLISH_WORK = Symbol('gallery-publish');

export function GalleryView() {
    const inventory = useAtomValue(inventoryAtom);
    const ids = useAtomValue(galleryItemIdsAtom);
    const setActiveView = useSetAtom(activeViewAtom);

    const queue = useMemo(() => {
        const byId = new Map(inventory.map(i => [String(i.data.id || i.row), i]));
        return ids.map(id => byId.get(id)).filter(Boolean).map(i => {
            const row = galleryRow(i);
            const g = toGalleryItem(row);
            return { id: String(i.data.id || i.row), row, g, readiness: galleryReadiness(g) };
        });
    }, [inventory, ids]);

    const [current, setCurrent] = useState(0);
    const [imageIndex, setImageIndex] = useState(0);
    const [layout, setLayout] = useState<GalleryLayout>('portrait');
    const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [log, setLog] = useState<Record<string, GalleryLogEntry>>(readGalleryLog);
    const [publishing, setPublishing] = useState<string | null>(null);
    const [failures, setFailures] = useState<string[]>([]);

    const readyCount = queue.filter(q => q.readiness.ready).length;

    // Ready items one after another; not-ready ones are skipped (Ramses: skip and flag). One failure does not stop the rest.
    const publishAll = async () => {
        if (publishingNow) { toast(tr('A publish is already running.')); return; }
        publishingNow = true;
        setWorkHeld(PUBLISH_WORK, true); // held here, not by a hook, so it outlives the view
        setFailures([]);
        const failed: string[] = [];
        const ready = queue.filter(q => q.readiness.ready);
        for (let n = 0; n < ready.length; n++) {
            const q = ready[n];
            try {
                await publishGalleryItem(q.id, q.g, q.row, (msg, done, total) =>
                    setPublishing(`${n + 1}/${ready.length} ${q.g.tagid}: ${msg} (${done}/${total})`));
            } catch (e: any) {
                failed.push(`${q.g.tagid}: ${String(e?.message || e)}`);
            }
            setLog(readGalleryLog());
        }
        const failedItems = failed.length;
        setPublishing(`${tr('Saving to the database')}...`);
        const db = await saveGalleryLogToDb().catch((e: any) => ({ saved: 0, pending: -1, error: String(e?.message || e) }));
        setLog(readGalleryLog());
        if (db.error) failed.push(`${tr('Database')}: ${db.error}. ${tr('Drive files are saved; the record is kept on this device and retried on the next publish.')}`);
        setPublishing(null);
        setFailures(failed);
        publishingNow = false;
        setWorkHeld(PUBLISH_WORK, false);
        (failed.length ? toast.error : toast.success)(
            trf('Gallery publish finished: {published} published, {failed} failed.', { published: ready.length - failedItems, failed: failedItems })
            + (db.error ? ` ${tr('Database')}: ${db.error}` : ''));
    };

    const entry = queue[Math.min(current, queue.length - 1)];
    const imageCount = entry?.g.images.length ?? 0;

    useEffect(() => { setImageIndex(0); }, [current]);

    useEffect(() => {
        if (!entry || !entry.readiness.ready) { setPreview(null); setError(null); setBusy(false); return; }
        let alive = true;
        let url = '';
        setBusy(true); setError(null);
        renderGalleryFrame(entry.g, entry.row, Math.min(imageIndex, imageCount - 1), layout)
            .then(canvasToJpeg)
            .then(blob => {
                if (!alive) return;
                url = URL.createObjectURL(blob);
                setPreview({ url, blob });
            })
            .catch(e => { if (alive) { setPreview(null); setError(String(e?.message || e)); } })
            .finally(() => { if (alive) setBusy(false); });
        return () => { alive = false; if (url) URL.revokeObjectURL(url); };
    }, [entry, imageIndex, imageCount, layout]);

    // Every image of the current item in both layouts, one download each (Phase 2 uploads these to Drive instead).
    const downloadAll = async () => {
        if (!entry?.readiness.ready) return;
        setBusy(true); setError(null);
        try {
            for (let i = 0; i < imageCount; i++) {
                for (const l of ['portrait', 'landscape'] as const) {
                    const blob = await canvasToJpeg(await renderGalleryFrame(entry.g, entry.row, i, l));
                    downloadBlob(blob, galleryFileName(entry.g, i, l));
                }
            }
        } catch (e: any) {
            setError(String(e?.message || e));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="ui-root flex h-full min-h-0 flex-col gap-3 p-3">
            <div className="liquid-surface flex flex-wrap items-center gap-2 rounded-md p-2">
                <Key size="sm" variant="quiet" icon={<ArrowLeft size={14} />} disabled={!!publishing} onClick={() => setActiveView('inventory')}>{tr('Back')}</Key>
                {queue.length > 1 && queue.map((q, i) => (
                    <Key key={q.id} size="sm" variant={i === current ? 'go' : 'quiet'} onClick={() => setCurrent(i)}>
                        {q.g.tagid || q.id}
                    </Key>
                ))}
                <span className="flex-1" />
                <Segmented
                    size="sm"
                    label={tr('Layout')}
                    value={layout}
                    onChange={v => setLayout(v)}
                    options={[{ value: 'portrait', label: tr('Portrait') }, { value: 'landscape', label: tr('Landscape') }]} />
                <Key size="sm" variant="quiet" iconOnly label={tr('Previous image')} icon={<ChevronLeft size={14} />}
                    disabled={imageIndex <= 0} onClick={() => setImageIndex(i => i - 1)} />
                <span className="text-sm tabular-nums">{imageCount ? `${imageIndex + 1} / ${imageCount}` : '0 / 0'}</span>
                <Key size="sm" variant="quiet" iconOnly label={tr('Next image')} icon={<ChevronRight size={14} />}
                    disabled={imageIndex >= imageCount - 1} onClick={() => setImageIndex(i => i + 1)} />
                <Key size="sm" icon={<Download size={14} />} disabled={!preview || busy}
                    onClick={() => preview && entry && downloadBlob(preview.blob, galleryFileName(entry.g, imageIndex, layout))}>
                    {tr('JPG')}
                </Key>
                <Key size="sm" icon={<Download size={14} />} disabled={!entry?.readiness.ready || busy || !!publishing} onClick={downloadAll}>
                    {tr('All images, both layouts')}
                </Key>
                <Key variant="go" size="sm" icon={<UploadCloud size={14} />} disabled={!readyCount || !!publishing || busy} busy={!!publishing} onClick={publishAll}>
                    {`${tr('Publish to Gallery')} (${readyCount}/${queue.length})`}
                </Key>
            </div>

            {entry && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <StatusPill state={entry.readiness.ready ? 'done' : 'failed'} label={entry.readiness.ready ? tr('Ready') : tr('Not ready')} />
                    {entry.readiness.missing.length > 0 && <span>{tr('Missing')}: {entry.readiness.missing.map(m => tr(m)).join(', ')}</span>}
                    <span className="opacity-70">826 / {entry.g.type} / {entry.g.shape} / {entry.g.tagid}</span>
                    {log[entry.g.tagid] && (
                        <a className="inline-flex items-center gap-1 underline" href={log[entry.g.tagid].folder_url} target="_blank" rel="noreferrer">
                            <ExternalLink size={13} aria-hidden="true" />
                            {tr('Published')} {new Date(log[entry.g.tagid].published_at).toLocaleString()}
                        </a>
                    )}
                </div>
            )}
            {publishing && <p className="text-sm tabular-nums" aria-live="polite">{publishing}</p>}
            {failures.length > 0 && (
                <div role="alert" className="text-sm">
                    <p>{tr('Not published')}:</p>
                    <ul className="list-disc pl-5">{failures.map(f => <li key={f}>{f}</li>)}</ul>
                </div>
            )}
            {error && <p role="alert" className="text-sm">{error}</p>}

            <div className="flex min-h-0 flex-1 items-center justify-center">
                {!queue.length ? (
                    <p className="text-sm">{tr('Select items in Inventory, then choose Gallery in the selection actions.')}</p>
                ) : !entry.readiness.ready ? (
                    <p className="text-sm">{tr('This item has no clean room images yet. It will be skipped when publishing.')}</p>
                ) : preview ? (
                    <img src={preview.url} alt={galleryFileName(entry.g, imageIndex, layout)}
                        className="max-h-full max-w-full object-contain" style={{ opacity: busy ? 0.6 : 1 }} />
                ) : error ? null : (
                    <LoadingIndicator />
                )}
            </div>
        </div>
    );
}
