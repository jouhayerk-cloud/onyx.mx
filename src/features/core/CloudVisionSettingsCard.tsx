import React, { useCallback, useEffect, useState } from 'react';
import { useAtomValue } from 'jotai';
import { Cloud, Play, RefreshCw, RotateCcw } from 'lucide-react';
import { userAtom } from '../../lib/atoms';
import { tr } from '../../lib/i18n';
import {
    CLOUD_ROUTING_EVENT,
    getCloudRouting,
    getCloudSegUrl,
    resetCloudSegUrl,
    segServiceHealth,
    SEG_LOCAL_EVENT,
    setCloudRouting,
    setCloudSegUrl,
    type CloudRoutingMode,
    type SegHealth,
} from '../../lib/ai/providers/segService';
import {
    getCloudIopaintUrl,
    IOPAINT_CONFIG_EVENT,
    iopaintHealth,
    resetCloudIopaintUrl,
    setCloudIopaintUrl,
    type IopaintHealth,
} from '../../lib/ai/providers/iopaintService';
import {
    CLOUD_BATCH_EVENT,
    cloudBatchHealth,
    getCloudBatchUrl,
    resetCloudBatchUrl,
    setCloudBatchUrl,
    triggerCloudJob,
    type CloudBatchHealth,
    type CloudGpuJobName,
} from '../../lib/ai/providers/cloudBatchService';

const ROUTING_OPTIONS: readonly { id: CloudRoutingMode; label: string }[] = [
    { id: 'cloud-first', label: 'Cloud L4' },
    { id: 'local-first', label: 'Local first' },
    { id: 'cloud-only', label: 'Cloud only' },
    { id: 'local-only', label: 'Local only' },
];

export const CloudVisionSettingsCard: React.FC = () => {
    const user = useAtomValue(userAtom);
    const isDevOrAdmin = user?.role === 'Developer' || user?.role === 'Admin';

    const [routing, setRouting] = useState<CloudRoutingMode>(getCloudRouting);
    const [segUrl, setSegUrl] = useState(getCloudSegUrl);
    const [iopaintUrl, setIopaintUrl] = useState(getCloudIopaintUrl);
    const [batchUrl, setBatchUrl] = useState(getCloudBatchUrl);

    const [segStatus, setSegStatus] = useState<SegHealth | null>(null);
    const [iopaintStatus, setIopaintStatus] = useState<IopaintHealth | null>(null);
    const [batchStatus, setBatchStatus] = useState<CloudBatchHealth | null>(null);
    const [checking, setChecking] = useState(false);
    const [runningJob, setRunningJob] = useState<CloudGpuJobName | null>(null);
    const [jobMessage, setJobMessage] = useState<string | null>(null);

    const refreshAll = useCallback(async (force = false) => {
        setChecking(true);
        try {
            const [s, i, b] = await Promise.all([
                segServiceHealth(force),
                iopaintHealth(force),
                cloudBatchHealth(force),
            ]);
            setSegStatus(s);
            setIopaintStatus(i);
            setBatchStatus(b);
        } finally {
            setChecking(false);
        }
    }, []);

    useEffect(() => {
        if (!isDevOrAdmin) return;
        void refreshAll(false);
        const sync = () => {
            setRouting(getCloudRouting());
            setSegUrl(getCloudSegUrl());
            setIopaintUrl(getCloudIopaintUrl());
            setBatchUrl(getCloudBatchUrl());
        };
        window.addEventListener(SEG_LOCAL_EVENT, sync);
        window.addEventListener(IOPAINT_CONFIG_EVENT, sync);
        window.addEventListener(CLOUD_BATCH_EVENT, sync);
        window.addEventListener(CLOUD_ROUTING_EVENT, sync);
        return () => {
            window.removeEventListener(SEG_LOCAL_EVENT, sync);
            window.removeEventListener(IOPAINT_CONFIG_EVENT, sync);
            window.removeEventListener(CLOUD_BATCH_EVENT, sync);
            window.removeEventListener(CLOUD_ROUTING_EVENT, sync);
        };
    }, [isDevOrAdmin, refreshAll]);

    if (!isDevOrAdmin) return null;

    const saveUrls = () => {
        setCloudSegUrl(segUrl);
        setCloudIopaintUrl(iopaintUrl);
        setCloudBatchUrl(batchUrl);
        void refreshAll(true);
    };

    const handleResetDefaults = () => {
        resetCloudSegUrl();
        resetCloudIopaintUrl();
        resetCloudBatchUrl();
        setCloudRouting('cloud-first');
        setSegUrl(getCloudSegUrl());
        setIopaintUrl(getCloudIopaintUrl());
        setBatchUrl(getCloudBatchUrl());
        setRouting('cloud-first');
        void refreshAll(true);
    };

    const handleRoutingChange = (mode: CloudRoutingMode) => {
        setRouting(mode);
        setCloudRouting(mode);
        void refreshAll(true);
    };

    const handleTriggerDryRun = async (jobName: CloudGpuJobName) => {
        setRunningJob(jobName);
        setJobMessage(null);
        try {
            const res = await triggerCloudJob(jobName, { workbook: 'v826', dryRun: true });
            const opName = typeof res?.name === 'string' ? res.name.split('/').pop() : 'started';
            setJobMessage(`${jobName} dry-run: ${opName}`);
        } catch (err: any) {
            setJobMessage(err?.message || `${jobName} failed`);
        } finally {
            setRunningJob(null);
        }
    };

    const segDot = !segStatus ? (segUrl ? 'error' : 'warn') : 'ok';
    const ioDot = !iopaintStatus ? (iopaintUrl ? 'error' : 'warn') : 'ok';
    const batchDot = !batchUrl ? 'warn' : batchStatus?.ok ? 'ok' : 'error';

    return (
        <div className="sk-section" style={{ marginTop: 10 }}>
            <div className="sk-section-head">
                <span className="sk-eyebrow">{tr('Cloud Run Vision (L4)')}</span>
                <div style={{ display: 'flex', gap: 6 }}>
                    <button
                        type="button"
                        onClick={handleResetDefaults}
                        disabled={checking}
                        className="sk-btn"
                        title={tr('Reset defaults')}
                    >
                        <RotateCcw size={12} />
                        <span>{tr('Reset')}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => void refreshAll(true)}
                        disabled={checking}
                        className="sk-btn"
                        aria-label={tr('Ping cloud services')}
                    >
                        <RefreshCw size={12} className={checking ? 'animate-spin' : ''} />
                        <span>{tr('Ping')}</span>
                    </button>
                </div>
            </div>

            <div className="sk-group">
                <div className="sk-row">
                    <div className="sk-row-label">
                        <span className="sk-row-title">{tr('Routing')}</span>
                        <span className="sk-row-sub">{tr('Preferred order for segmentation & cleanup')}</span>
                    </div>
                    <div className="sk-row-value">
                        <div className="sk-seg" role="radiogroup" aria-label={tr('Cloud routing')}>
                            {ROUTING_OPTIONS.map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={routing === opt.id}
                                    onClick={() => handleRoutingChange(opt.id)}
                                    className="sk-seg-btn"
                                >
                                    <span className="sk-seg-label">{tr(opt.label)}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="sk-row">
                    <span className="sk-dot" data-state={segDot} />
                    <div className="sk-row-label">
                        <span className="sk-row-title">{tr('Cloud Seg L4')}</span>
                        <span className="sk-row-sub">
                            {segStatus
                                ? `${segStatus.samBackend || (segStatus.isCloud ? 'sam3' : 'sam2')}${segStatus.gpuName ? ` · ${segStatus.gpuName}` : ''}${segStatus.latencyMs !== undefined ? ` · ${segStatus.latencyMs} ms` : ''}`
                                : tr('Offline / fallback active')}
                        </span>
                    </div>
                    <span className="sk-badge" data-tone={segDot === 'ok' ? 'ok' : 'danger'}>
                        {segStatus?.isCloud ? 'L4' : segStatus ? 'LOCAL' : 'OFF'}
                    </span>
                </div>
                <div className="sk-row-editor">
                    <div className="sk-field">
                        <Cloud size={12} />
                        <input
                            type="url"
                            value={segUrl}
                            onChange={(e) => setSegUrl(e.target.value)}
                            onBlur={saveUrls}
                            placeholder="https://onyx-seg-gpu-....a.run.app"
                            aria-label={tr('Cloud Seg L4 URL')}
                        />
                    </div>
                </div>

                <div className="sk-row">
                    <span className="sk-dot" data-state={ioDot} />
                    <div className="sk-row-label">
                        <span className="sk-row-title">{tr('Cloud IOPaint L4')}</span>
                        <span className="sk-row-sub">
                            {iopaintStatus
                                ? `LaMa (${iopaintStatus.model})${iopaintStatus.latencyMs !== undefined ? ` · ${iopaintStatus.latencyMs} ms` : ''}`
                                : tr('Offline')}
                        </span>
                    </div>
                    <span className="sk-badge" data-tone={ioDot === 'ok' ? 'ok' : 'danger'}>
                        {iopaintStatus?.isCloud ? 'L4' : iopaintStatus ? 'LOCAL' : 'OFF'}
                    </span>
                </div>
                <div className="sk-row-editor">
                    <div className="sk-field">
                        <Cloud size={12} />
                        <input
                            type="url"
                            value={iopaintUrl}
                            onChange={(e) => setIopaintUrl(e.target.value)}
                            onBlur={saveUrls}
                            placeholder="https://onyx-iopaint-gpu-....a.run.app"
                            aria-label={tr('Cloud IOPaint L4 URL')}
                        />
                    </div>
                </div>

                <div className="sk-row">
                    <span className="sk-dot" data-state={batchDot} />
                    <div className="sk-row-label">
                        <span className="sk-row-title">{tr('Cloud Batch CPU')}</span>
                        <span className="sk-row-sub">
                            {batchStatus?.ok
                                ? `${tr('Veins + 50% Gemini Batch + Jobs')}${batchStatus.latencyMs !== undefined ? ` · ${batchStatus.latencyMs} ms` : ''}`
                                : tr('Offline')}
                        </span>
                    </div>
                    <span className="sk-badge" data-tone={batchDot === 'ok' ? 'ok' : 'danger'}>
                        {batchStatus?.ok ? 'FREE' : 'OFF'}
                    </span>
                </div>
                <div className="sk-row-editor">
                    <div className="sk-field">
                        <Cloud size={12} />
                        <input
                            type="url"
                            value={batchUrl}
                            onChange={(e) => setBatchUrl(e.target.value)}
                            onBlur={saveUrls}
                            placeholder="https://onyx-batch-cpu-....a.run.app"
                            aria-label={tr('Cloud Batch CPU URL')}
                        />
                    </div>
                    <button type="button" onClick={saveUrls} className="sk-btn" data-variant="primary">
                        {tr('Save')}
                    </button>
                </div>

                <div className="sk-row">
                    <div className="sk-row-label">
                        <span className="sk-row-title">{tr('Batch GPU Jobs (v826 Dry Run)')}</span>
                        {jobMessage && <span className="sk-row-sub sk-mono">{jobMessage}</span>}
                    </div>
                    <div className="sk-row-value">
                        <button
                            type="button"
                            className="sk-btn"
                            disabled={!batchStatus?.ok || runningJob !== null}
                            onClick={() => void handleTriggerDryRun('onyx-resegment-job')}
                        >
                            <Play size={11} />
                            <span>{runningJob === 'onyx-resegment-job' ? '...' : 'SAM3'}</span>
                        </button>
                        <button
                            type="button"
                            className="sk-btn"
                            disabled={!batchStatus?.ok || runningJob !== null}
                            onClick={() => void handleTriggerDryRun('onyx-hunyuan3d-job')}
                        >
                            <Play size={11} />
                            <span>{runningJob === 'onyx-hunyuan3d-job' ? '...' : '3D'}</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
