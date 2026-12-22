import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAtomValue } from 'jotai/react';
import { Check, Cloud, Play, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import toast from '../onyxIsland/notify/toast';
import { inventoryAtom } from '../../lib/atoms';
import { tr, trf } from '../../lib/i18n';
import { aiErrorMessage } from '../../lib/ai/errors';
import {
    buildAiPatch,
    saveAiPatch,
    type AiItemResult,
    type AiPhotoResult,
    type InventoryRow,
    type ProcessId,
} from '../../lib/ai/persist';
import { buildContentPrompt } from '../../lib/ai/prompts';
import { finalizeContent, type RawContent } from '../../lib/ai/finalize';
import { isCylinderBoxSet, toPipelineItem } from '../../lib/ai/item';
import { resolve826TypeId } from '../../lib/taxonomy/onyx826';
import { getCleanImageUrl } from '../../lib/utils';
import { rowOf, type RunItem } from '../../lib/ai/run';
import { Key, StatusPill, type ItemState } from '../../components/ui';
import {
    CLOUD_BATCH_JOBS_EVENT,
    cloudBatchHealth,
    getGeminiBatchStatus,
    listStoredCloudBatches,
    removeStoredCloudBatch,
    saveStoredCloudBatch,
    submitGeminiBatch,
    updateStoredCloudBatch,
    type CloudBatchHealth,
    type GeminiBatchItemInput,
    type GeminiBatchStatusResponse,
    type StoredCloudBatch,
    type StoredCloudBatchItemRef,
} from '../../lib/ai/providers/cloudBatchService';
import '../core/settingsKit.css';
import './CloudBatchPanel.css';

export interface CloudBatchPanelProps {
    items: readonly RunItem[];
    tickedIds: readonly string[];
    user: unknown;
    onItemSaved?: (itemId: string, savedRow: InventoryRow) => void;
    onSavedBatch?: () => void;
    onBackToLive?: () => void;
}

type BatchMode = StoredCloudBatch['mode'];
type BatchRoom = NonNullable<StoredCloudBatch['room']>;
type BatchQuality = NonNullable<StoredCloudBatch['quality']>;
type TargetScope = 'ticked' | 'all';

const COPY_PROCESSES: readonly ProcessId[] = [
    'title_desc',
    'marketing_desc',
    'dominant_colors',
    'product_type',
];

function splitDataUrl(url: string): { mimeType: string; data: string } | null {
    const m = /^data:([^;]+);base64,(.+)$/i.exec(url);
    return m ? { mimeType: m[1], data: m[2] } : null;
}

function parseBatchJson(text: string): RawContent {
    const clean = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    return JSON.parse(clean) as RawContent;
}

function batchPillState(batch: StoredCloudBatch): { state: ItemState; label: string } {
    switch (batch.state) {
        case 'JOB_STATE_SUCCEEDED':
            return batch.collectedAt
                ? { state: 'saved', label: tr('Applied') }
                : { state: 'done', label: tr('Ready to apply') };
        case 'JOB_STATE_RUNNING':
            return { state: 'running', label: tr('Running') };
        case 'JOB_STATE_PENDING':
            return { state: 'queued', label: tr('Pending') };
        case 'JOB_STATE_FAILED':
            return { state: 'failed', label: tr('Failed') };
        case 'JOB_STATE_EXPIRED':
            return { state: 'failed', label: tr('Expired') };
        case 'JOB_STATE_CANCELLED':
            return { state: 'skipped', label: tr('Cancelled') };
        default:
            return { state: 'queued', label: batch.state || tr('Pending') };
    }
}

function formatTimestamp(tsSeconds: number): string {
    if (!tsSeconds) return '';
    try {
        return new Date(tsSeconds * 1000).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '';
    }
}

function shortBatchName(name: string): string {
    const tail = name.split('/').pop() || name;
    return tail.length > 22 ? `${tail.slice(0, 10)}…${tail.slice(-8)}` : tail;
}

export const CloudBatchPanel: React.FC<CloudBatchPanelProps> = ({
    items,
    tickedIds,
    user,
    onItemSaved,
    onSavedBatch,
    onBackToLive,
}) => {
    const fullInventory = useAtomValue(inventoryAtom);

    const [health, setHealth] = useState<CloudBatchHealth | null>(null);
    const [checkingHealth, setCheckingHealth] = useState(false);

    const [mode, setMode] = useState<BatchMode>('bgReplace');
    const [room, setRoom] = useState<BatchRoom>('dark');
    const [quality, setQuality] = useState<BatchQuality>('2K');
    const [scope, setScope] = useState<TargetScope>(() => (tickedIds.length > 0 ? 'ticked' : 'all'));
    const [submitting, setSubmitting] = useState(false);

    const [jobs, setJobs] = useState<StoredCloudBatch[]>(listStoredCloudBatches);
    const [refreshingName, setRefreshingName] = useState<string | null>(null);
    const [applyingName, setApplyingName] = useState<string | null>(null);
    const [jobErrors, setJobErrors] = useState<Record<string, string>>({});

    useEffect(() => {
        if (tickedIds.length === 0 && scope === 'ticked') setScope('all');
    }, [tickedIds.length, scope]);

    const probeHealth = useCallback(async (force = false) => {
        setCheckingHealth(true);
        try {
            setHealth(await cloudBatchHealth(force));
        } finally {
            setCheckingHealth(false);
        }
    }, []);

    useEffect(() => {
        void probeHealth(false);
        const syncJobs = () => setJobs(listStoredCloudBatches());
        window.addEventListener(CLOUD_BATCH_JOBS_EVENT, syncJobs);
        return () => window.removeEventListener(CLOUD_BATCH_JOBS_EVENT, syncJobs);
    }, [probeHealth]);

    const itemById = useMemo(() => {
        const m = new Map<string, RunItem>();
        for (const it of items) {
            m.set(it.id, it);
            if (it.rowId) m.set(it.rowId, it);
        }
        return m;
    }, [items]);

    const inventoryById = useMemo(() => {
        const m = new Map<string, any>();
        for (const row of fullInventory || []) {
            const raw = rowOf(row);
            const id = String(raw?.id ?? row?.id ?? '');
            if (id) m.set(id, row);
        }
        return m;
    }, [fullInventory]);

    const targetItems = useMemo(() => {
        if (scope === 'ticked' && tickedIds.length > 0) {
            const set = new Set(tickedIds);
            return items.filter(it => set.has(it.id));
        }
        return items;
    }, [items, scope, tickedIds]);

    const prepared = useMemo(() => {
        const inputs: GeminiBatchItemInput[] = [];
        const itemMap: Record<string, StoredCloudBatchItemRef> = {};
        let skipped = 0;

        for (const it of targetItems) {
            const stills = it.photos.filter(p => !p.isVideo);
            if (stills.length === 0) {
                skipped++;
                continue;
            }
            if (mode === 'bgReplace') {
                const isMirror = resolve826TypeId(it.item.type, it.item.shape) === 'mirror'
                    || /mirror|espejo/i.test(`${it.item.type || ''} ${it.item.shape || ''}`);
                for (const photo of stills) {
                    const cleanUrl = getCleanImageUrl(photo.sourceUrl) || photo.sourceUrl;
                    if (!cleanUrl) continue;
                    const key = `${it.id}__a${photo.index}`;
                    const dataParts = cleanUrl.startsWith('data:') ? splitDataUrl(cleanUrl) : null;
                    itemMap[key] = { itemId: it.id, tag: it.label, sourceUrl: photo.sourceUrl };
                    inputs.push({
                        id: key,
                        itemId: it.rowId || it.id,
                        ...(dataParts
                            ? { imageBase64: dataParts.data, mimeType: dataParts.mimeType }
                            : { imageUrl: cleanUrl }),
                        shape: it.item.shape || undefined,
                        material: it.item.material || undefined,
                        description: it.item.type || it.item.vendorText || undefined,
                        isMirror,
                    });
                }
            } else {
                const hero = stills[0];
                const cleanUrl = getCleanImageUrl(hero.sourceUrl) || hero.sourceUrl;
                if (!cleanUrl) {
                    skipped++;
                    continue;
                }
                const boxSet = isCylinderBoxSet(it.item) ? { collectionTotal: it.item.quantity } : undefined;
                const built = buildContentPrompt(it.item, {
                    variant: 'photo',
                    boxSet,
                    fields: ['title', 'body', 'colors', 'type'],
                });
                const key = it.id;
                const dataParts = cleanUrl.startsWith('data:') ? splitDataUrl(cleanUrl) : null;
                itemMap[key] = { itemId: it.id, tag: it.label, sourceUrl: hero.sourceUrl };
                inputs.push({
                    id: key,
                    itemId: it.rowId || it.id,
                    ...(dataParts
                        ? { imageBase64: dataParts.data, mimeType: dataParts.mimeType }
                        : { imageUrl: cleanUrl }),
                    prompt: built.prompt,
                    system: built.system,
                    schema: built.schema as Record<string, unknown>,
                });
            }
        }
        return { inputs, itemMap, skipped };
    }, [targetItems, mode]);

    const handleSubmit = async () => {
        if (!prepared.inputs.length) {
            toast.error(tr('No photos in the selected items to submit.'));
            return;
        }
        setSubmitting(true);
        try {
            const res = await submitGeminiBatch({
                mode,
                ...(mode === 'bgReplace' ? { room, quality } : {}),
                items: prepared.inputs,
            });
            saveStoredCloudBatch({
                batchName: res.batchName,
                mode,
                ...(mode === 'bgReplace' ? { room, quality } : {}),
                itemCount: res.itemCount || prepared.inputs.length,
                itemMap: prepared.itemMap,
                state: res.state || 'JOB_STATE_PENDING',
                submittedAt: res.submittedAt || Math.floor(Date.now() / 1000),
            });
            setJobs(listStoredCloudBatches());
            toast.success(trf('Submitted Cloud Batch ({n} requests) at 50% off', { n: res.itemCount || prepared.inputs.length }));
        } catch (err) {
            toast.error(aiErrorMessage(err));
        } finally {
            setSubmitting(false);
        }
    };

    const handleRefresh = async (batch: StoredCloudBatch) => {
        setRefreshingName(batch.batchName);
        setJobErrors(prev => {
            const next = { ...prev };
            delete next[batch.batchName];
            return next;
        });
        try {
            const status = await getGeminiBatchStatus(batch.batchName);
            updateStoredCloudBatch(batch.batchName, { state: status.state });
            setJobs(listStoredCloudBatches());
            if (status.error) {
                setJobErrors(prev => ({ ...prev, [batch.batchName]: status.error! }));
            }
        } catch (err) {
            const msg = aiErrorMessage(err);
            setJobErrors(prev => ({ ...prev, [batch.batchName]: msg }));
            toast.error(msg);
        } finally {
            setRefreshingName(null);
        }
    };

    const handleApply = async (batch: StoredCloudBatch) => {
        setApplyingName(batch.batchName);
        setJobErrors(prev => {
            const next = { ...prev };
            delete next[batch.batchName];
            return next;
        });
        try {
            const status: GeminiBatchStatusResponse = await getGeminiBatchStatus(batch.batchName, {
                collect: true,
                uploadToDrive: batch.mode === 'bgReplace',
            });
            updateStoredCloudBatch(batch.batchName, { state: status.state });

            if (status.state !== 'JOB_STATE_SUCCEEDED') {
                setJobs(listStoredCloudBatches());
                toast(trf('Job is currently {state}', { state: status.state }));
                return;
            }

            const results = status.results || [];
            if (!results.length) {
                toast(tr('Batch finished with no results to apply.'));
                return;
            }

            type GroupedEntry = {
                key: string;
                ref: StoredCloudBatchItemRef;
                result: NonNullable<GeminiBatchStatusResponse['results']>[number];
            };
            const byItem = new Map<string, GroupedEntry[]>();
            let failed = 0;
            const errors: string[] = [];

            for (const r of results) {
                const ref = batch.itemMap?.[r.key];
                if (!ref) {
                    failed++;
                    errors.push(`${r.key}: ${tr('item mapping missing')}`);
                    continue;
                }
                if (!r.ok) {
                    failed++;
                    errors.push(`${ref.tag}: ${r.error || tr('request failed')}`);
                    continue;
                }
                const list = byItem.get(ref.itemId) || [];
                list.push({ key: r.key, ref, result: r });
                byItem.set(ref.itemId, list);
            }

            let applied = 0;
            for (const [itemId, entries] of byItem.entries()) {
                const runItem = itemById.get(itemId);
                const fallbackRow = runItem ? undefined : inventoryById.get(itemId);
                const rawRow = runItem ? rowOf(runItem.row) : fallbackRow ? rowOf(fallbackRow) : null;
                const rowId = runItem?.rowId || (rawRow?.id ? String(rawRow.id) : '');
                if (!rawRow || !rowId) {
                    failed++;
                    errors.push(`${entries[0]?.ref.tag || itemId}: ${tr('no database id')}`);
                    continue;
                }

                try {
                    let aiResult: AiItemResult;
                    let procs: ReadonlySet<ProcessId>;

                    if (batch.mode === 'bgReplace') {
                        const photos: AiPhotoResult[] = [];
                        for (const entry of entries) {
                            const cleanedUrl = entry.result.driveUrl || entry.result.dataUrl;
                            const sourceUrl = entry.ref.sourceUrl;
                            if (!cleanedUrl || !sourceUrl) continue;
                            const matchedAngle = runItem?.photos.find(p => p.sourceUrl === sourceUrl)?.index;
                            const keyAngle = /__a(\d+)$/.exec(entry.key)?.[1];
                            const index = matchedAngle ?? (keyAngle ? parseInt(keyAngle, 10) : 0);
                            photos.push({ sourceUrl, index, cleanedUrl });
                        }
                        if (!photos.length) {
                            failed++;
                            errors.push(`${entries[0].ref.tag}: ${tr('no image returned')}`);
                            continue;
                        }
                        aiResult = {
                            photos,
                            succeeded: new Set<ProcessId>(['img_clean']),
                        };
                        procs = new Set<ProcessId>(['img_clean']);
                    } else {
                        const txt = entries.find(e => e.result.text)?.result.text;
                        if (!txt) {
                            failed++;
                            errors.push(`${entries[0].ref.tag}: ${tr('no copy returned')}`);
                            continue;
                        }
                        const raw = parseBatchJson(txt);
                        const pipelineItem = runItem ? runItem.item : toPipelineItem(rawRow);
                        const fin = finalizeContent(raw, pipelineItem, {
                            boxSet: isCylinderBoxSet(pipelineItem),
                        });
                        aiResult = {
                            title: fin.title || undefined,
                            html: fin.html || undefined,
                            colors: fin.colors.length ? fin.colors : undefined,
                            genType: fin.genType || undefined,
                            photos: [],
                            succeeded: new Set<ProcessId>(COPY_PROCESSES),
                        };
                        procs = new Set<ProcessId>(COPY_PROCESSES);
                    }

                    const patch = await buildAiPatch(aiResult, rawRow, procs, { user });
                    if (patch.failedUploads.length > 0) {
                        failed++;
                        errors.push(`${entries[0].ref.tag}: ${patch.failedUploads[0]}`);
                        continue;
                    }
                    const saved = await saveAiPatch(rowId, patch, { user });
                    if (saved && runItem) {
                        onItemSaved?.(runItem.id, saved);
                    }
                    applied++;
                } catch (err) {
                    failed++;
                    errors.push(`${entries[0]?.ref.tag || itemId}: ${aiErrorMessage(err)}`);
                }
            }

            if (applied > 0) {
                onSavedBatch?.();
                if (failed === 0) {
                    updateStoredCloudBatch(batch.batchName, {
                        state: status.state,
                        collectedAt: Math.floor(Date.now() / 1000),
                    });
                }
            }
            setJobs(listStoredCloudBatches());

            if (errors.length) {
                setJobErrors(prev => ({ ...prev, [batch.batchName]: errors.slice(0, 3).join(' · ') }));
            }

            if (failed > 0) {
                toast.error(trf('Applied {applied}, failed {failed}', { applied, failed }), { duration: 8000 });
            } else {
                toast.success(trf('Applied Cloud Batch results to {n} items', { n: applied }));
            }
        } catch (err) {
            const msg = aiErrorMessage(err);
            setJobErrors(prev => ({ ...prev, [batch.batchName]: msg }));
            toast.error(msg);
        } finally {
            setApplyingName(null);
        }
    };

    const handleRemove = (batchName: string) => {
        removeStoredCloudBatch(batchName);
        setJobs(listStoredCloudBatches());
    };

    const healthDot = !health ? 'error' : health.ok ? 'ok' : 'error';

    return (
        <div className="cb-panel">
            <div className="cb-grid">
                {/* ── Left column: Submit a new 50%-off Gemini Batch job ── */}
                <section className="sk-section" aria-label={tr('Submit Cloud Batch')}>
                    <div className="sk-section-head">
                        <span className="sk-eyebrow">{tr('Gemini Batch API · 50% off')}</span>
                        <button
                            type="button"
                            className="sk-btn"
                            onClick={() => void probeHealth(true)}
                            disabled={checkingHealth}
                        >
                            <RefreshCw size={12} className={checkingHealth ? 'animate-spin' : ''} />
                            <span>{tr('Ping')}</span>
                        </button>
                    </div>

                    <div className="sk-group">
                        <div className="sk-row">
                            <span className="sk-dot" data-state={healthDot} />
                            <div className="sk-row-label">
                                <span className="sk-row-title">{tr('onyx-batch-cpu')}</span>
                                <span className="sk-row-sub">
                                    {health?.ok
                                        ? `${health.service}${health.latencyMs !== undefined ? ` · ${health.latencyMs} ms` : ''}`
                                        : tr('Offline or unreachable')}
                                </span>
                            </div>
                            <span className="sk-badge" data-tone={health?.ok ? 'ok' : 'danger'}>
                                {health?.ok ? 'FREE' : 'OFF'}
                            </span>
                        </div>

                        <div className="sk-row">
                            <div className="sk-row-label">
                                <span className="sk-row-title">{tr('Job type')}</span>
                                <span className="sk-row-sub">
                                    {mode === 'bgReplace'
                                        ? tr('Studio room background replacement')
                                        : tr('Title, HTML description, colours & type')}
                                </span>
                            </div>
                            <div className="sk-row-value">
                                <div className="sk-seg" role="radiogroup" aria-label={tr('Job type')}>
                                    <button
                                        type="button"
                                        role="radio"
                                        aria-checked={mode === 'bgReplace'}
                                        className="sk-seg-btn"
                                        onClick={() => setMode('bgReplace')}
                                    >
                                        <span className="sk-seg-label">{tr('Clean PNG')}</span>
                                    </button>
                                    <button
                                        type="button"
                                        role="radio"
                                        aria-checked={mode === 'copy'}
                                        className="sk-seg-btn"
                                        onClick={() => setMode('copy')}
                                    >
                                        <span className="sk-seg-label">{tr('Catalog Copy')}</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        {mode === 'bgReplace' && (
                            <>
                                <div className="sk-row">
                                    <div className="sk-row-label">
                                        <span className="sk-row-title">{tr('Studio room')}</span>
                                    </div>
                                    <div className="sk-row-value">
                                        <div className="sk-seg" role="radiogroup" aria-label={tr('Studio room')}>
                                            {(['dark', 'light'] as const).map((r) => (
                                                <button
                                                    key={r}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={room === r}
                                                    className="sk-seg-btn"
                                                    onClick={() => setRoom(r)}
                                                >
                                                    <span className="sk-seg-label">
                                                        {r === 'dark' ? tr('Dark') : tr('Light')}
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                <div className="sk-row">
                                    <div className="sk-row-label">
                                        <span className="sk-row-title">{tr('Resolution')}</span>
                                    </div>
                                    <div className="sk-row-value">
                                        <div className="sk-seg" role="radiogroup" aria-label={tr('Resolution')}>
                                            {(['2K', '1K'] as const).map((q) => (
                                                <button
                                                    key={q}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={quality === q}
                                                    className="sk-seg-btn"
                                                    onClick={() => setQuality(q)}
                                                >
                                                    <span className="sk-seg-label">{q}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </>
                        )}

                        {tickedIds.length > 0 && (
                            <div className="sk-row">
                                <div className="sk-row-label">
                                    <span className="sk-row-title">{tr('Selection')}</span>
                                </div>
                                <div className="sk-row-value">
                                    <div className="sk-seg" role="radiogroup" aria-label={tr('Target items')}>
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={scope === 'ticked'}
                                            className="sk-seg-btn"
                                            onClick={() => setScope('ticked')}
                                        >
                                            <span className="sk-seg-label">
                                                {trf('Ticked ({n})', { n: tickedIds.length })}
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={scope === 'all'}
                                            className="sk-seg-btn"
                                            onClick={() => setScope('all')}
                                        >
                                            <span className="sk-seg-label">
                                                {trf('All ({n})', { n: items.length })}
                                            </span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="sk-row cb-submit-row">
                            <div className="sk-row-label">
                                <span className="sk-row-title">
                                    {mode === 'bgReplace'
                                        ? trf('{n} photos queued', { n: prepared.inputs.length })
                                        : trf('{n} items queued', { n: prepared.inputs.length })}
                                </span>
                                <span className="sk-row-sub">
                                    {prepared.skipped > 0
                                        ? trf('{n} without photos skipped', { n: prepared.skipped })
                                        : tr('Async Gemini Batch API (usually < 24h)')}
                                </span>
                            </div>
                            <Key
                                size="sm"
                                variant="go"
                                icon={<Play size={12} />}
                                busy={submitting}
                                disabled={!prepared.inputs.length || !health?.ok}
                                onClick={() => void handleSubmit()}
                            >
                                {tr('Submit Batch')}
                            </Key>
                        </div>
                    </div>

                    <p className="sk-footnote">
                        {tr('Jobs run asynchronously on Gemini Batch API at 50% cost. You can close the hub and apply results later from this list.')}
                    </p>
                </section>

                {/* ── Right column: Persisted Cloud Batch jobs ── */}
                <section className="sk-section" aria-label={tr('Cloud Batch Jobs')}>
                    <div className="sk-section-head">
                        <span className="sk-eyebrow">
                            {trf('Submitted jobs ({n})', { n: jobs.length })}
                        </span>
                        {onBackToLive && (
                            <button type="button" className="sk-btn" data-variant="plain" onClick={onBackToLive}>
                                <Sparkles size={12} />
                                <span>{tr('Back to live hub')}</span>
                            </button>
                        )}
                    </div>

                    <div className="sk-group">
                        {jobs.length === 0 ? (
                            <div className="cb-empty">
                                <Cloud size={18} style={{ opacity: 0.55, marginBottom: 6 }} />
                                <div>{tr('No Cloud Batch jobs stored on this device yet.')}</div>
                            </div>
                        ) : (
                            jobs.map((batch) => {
                                const pill = batchPillState(batch);
                                const isRefreshing = refreshingName === batch.batchName;
                                const isApplying = applyingName === batch.batchName;
                                const canApply = batch.state === 'JOB_STATE_SUCCEEDED';
                                const err = jobErrors[batch.batchName];

                                return (
                                    <React.Fragment key={batch.batchName}>
                                        <div className="sk-row">
                                            <div className="sk-row-label">
                                                <div className="cb-job-meta">
                                                    <span className="sk-row-title sk-mono" title={batch.batchName}>
                                                        {shortBatchName(batch.batchName)}
                                                    </span>
                                                    <span className="sk-badge" data-tone="accent">
                                                        {batch.mode === 'bgReplace'
                                                            ? `${tr('Clean PNG')} · ${batch.room === 'light' ? tr('Light') : tr('Dark')} ${batch.quality || '2K'}`
                                                            : tr('Catalog Copy')}
                                                    </span>
                                                    <StatusPill state={pill.state} label={pill.label} />
                                                </div>
                                                <span className="sk-row-sub">
                                                    {trf('{n} requests', { n: batch.itemCount })}
                                                    {batch.submittedAt ? ` · ${formatTimestamp(batch.submittedAt)}` : ''}
                                                    {batch.collectedAt ? ` · ${tr('Applied')} ${formatTimestamp(batch.collectedAt)}` : ''}
                                                </span>
                                            </div>
                                            <div className="cb-job-actions">
                                                <Key
                                                    size="sm"
                                                    variant="quiet"
                                                    icon={<RefreshCw size={12} />}
                                                    busy={isRefreshing}
                                                    disabled={isApplying}
                                                    onClick={() => void handleRefresh(batch)}
                                                >
                                                    {tr('Refresh')}
                                                </Key>
                                                <Key
                                                    size="sm"
                                                    variant={canApply && !batch.collectedAt ? 'go' : 'default'}
                                                    icon={<Check size={12} />}
                                                    busy={isApplying}
                                                    disabled={!canApply || isRefreshing}
                                                    onClick={() => void handleApply(batch)}
                                                >
                                                    {tr('Apply Results')}
                                                </Key>
                                                <Key
                                                    size="sm"
                                                    variant="quiet"
                                                    iconOnly
                                                    icon={<Trash2 size={12} />}
                                                    label={tr('Remove')}
                                                    disabled={isRefreshing || isApplying}
                                                    onClick={() => handleRemove(batch.batchName)}
                                                />
                                            </div>
                                        </div>
                                        {err && <div className="cb-error-note">{err}</div>}
                                    </React.Fragment>
                                );
                            })
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
};
