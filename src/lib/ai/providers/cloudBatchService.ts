import { supabase } from '../../supabase';
import type { VeinResult } from './segService';

/**
 * Client for `onyx-batch-cpu` (Always-Free CPU Cloud Run orchestrator):
 * - CPU-only LAB k-means vein extraction (`POST /v1/veins`)
 * - 50%-off Gemini Batch API submission & collection (`POST /v1/gemini-batch/submit`, `GET /v1/gemini-batch/{name}`)
 * - Cloud Run GPU batch job triggers (`POST /v1/jobs/{jobName}/run`)
 */
export const DEFAULT_CLOUD_BATCH_URL = 'https://onyx-batch-cpu-138743774122.us-central1.run.app';
const CLOUD_BATCH_STORAGE_KEY = 'ONYX_CLOUD_BATCH_URL';
const STORED_BATCHES_KEY = 'ONYX_CLOUD_BATCHES';
const MAX_STORED_BATCHES = 20;
export const CLOUD_BATCH_EVENT = 'onyx-cloud-batch-config';
export const CLOUD_BATCH_JOBS_EVENT = 'onyx-cloud-batch-jobs';

const normalizeUrl = (raw: string | undefined | null): string =>
    String(raw || '').trim().replace(/\/+$/, '');

export function getCloudBatchUrl(): string {
    try {
        const stored = typeof window !== 'undefined' ? window.localStorage.getItem(CLOUD_BATCH_STORAGE_KEY) : '';
        if (stored && stored.trim()) return normalizeUrl(stored);
    } catch { /* storage blocked */ }
    const envVal = normalizeUrl((import.meta as any)?.env?.VITE_CLOUD_BATCH_URL);
    return envVal || DEFAULT_CLOUD_BATCH_URL;
}

export function setCloudBatchUrl(url: string): void {
    const clean = normalizeUrl(url);
    try {
        if (clean) window.localStorage.setItem(CLOUD_BATCH_STORAGE_KEY, clean);
        else window.localStorage.removeItem(CLOUD_BATCH_STORAGE_KEY);
    } catch { /* storage blocked */ }
    healthCache = null;
    try { window.dispatchEvent(new Event(CLOUD_BATCH_EVENT)); } catch { /* no window */ }
}

export function resetCloudBatchUrl(): void {
    setCloudBatchUrl('');
}

export interface CloudBatchHealth {
    ok: boolean;
    service: string;
    version?: string;
    hasGeminiKey?: boolean;
    project?: string;
    region?: string;
    latencyMs?: number;
}

let healthCache: { at: number; value: CloudBatchHealth | null } | null = null;
const HEALTH_TTL = 30_000;

export async function cloudBatchHealth(force = false): Promise<CloudBatchHealth | null> {
    const base = getCloudBatchUrl();
    if (!base) return null;
    if (!force && healthCache && Date.now() - healthCache.at < HEALTH_TTL) return healthCache.value;
    let value: CloudBatchHealth | null = null;
    const t0 = performance.now();
    try {
        const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
            const j = await res.json();
            if (j && j.ok) value = { ...(j as CloudBatchHealth), latencyMs: Math.round(performance.now() - t0) };
        }
    } catch { /* unreachable */ }
    healthCache = { at: Date.now(), value };
    return value;
}

async function authHeaders(): Promise<Record<string, string>> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Sign in required for Cloud Batch service');
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
    };
}

function requireBase(): string {
    const base = getCloudBatchUrl();
    if (!base) throw new Error('Cloud Batch URL is not configured');
    return base;
}

export async function extractVeinsCloud(
    imageDataUrl: string,
    maskDataUrl: string,
    opts: { maxSide?: number; kClusters?: number; signal?: AbortSignal } = {},
): Promise<VeinResult> {
    const base = requireBase();
    const res = await fetch(`${base}/v1/veins`, {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
            image: imageDataUrl,
            mask: maskDataUrl,
            max_side: opts.maxSide ?? 1024,
            ...(opts.kClusters ? { k_clusters: opts.kClusters } : {}),
        }),
        signal: opts.signal,
    });
    if (!res.ok) throw new Error(`Cloud vein extraction failed (${res.status})`);
    const j = await res.json();
    return {
        svg: String(j?.svg || ''),
        baseMaskPng: String(j?.base_mask_png || ''),
        veins: Array.isArray(j?.veins) ? j.veins : [],
        stats: j?.stats && typeof j.stats === 'object' ? j.stats : {},
    };
}

export interface GeminiBatchItemInput {
    id?: string;
    itemId?: string;
    imageUrl?: string;
    imageBase64?: string;
    mimeType?: string;
    shape?: string;
    material?: string;
    description?: string;
    isMirror?: boolean;
    prompt?: string;
    system?: string;
    schema?: Record<string, unknown>;
}

export interface GeminiBatchSubmitRequest {
    mode: 'bgReplace' | 'copy';
    room?: 'dark' | 'light';
    quality?: '1K' | '2K';
    model?: string;
    items: GeminiBatchItemInput[];
}

export interface GeminiBatchSubmitResponse {
    ok: boolean;
    batchName: string;
    model: string;
    state: string;
    itemCount: number;
    submittedAt: number;
}

export async function submitGeminiBatch(payload: GeminiBatchSubmitRequest): Promise<GeminiBatchSubmitResponse> {
    const base = requireBase();
    const res = await fetch(`${base}/v1/gemini-batch/submit`, {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Gemini batch submit failed (${res.status}): ${await res.text()}`);
    return res.json();
}

export interface GeminiBatchStatusResponse {
    batchName: string;
    state: string;
    done: boolean;
    error?: string | null;
    results?: Array<{
        key: string;
        ok: boolean;
        driveUrl?: string;
        fileId?: string;
        dataUrl?: string;
        text?: string;
        error?: string;
    }>;
}

export async function getGeminiBatchStatus(
    batchName: string,
    opts: { collect?: boolean; uploadToDrive?: boolean } = {},
): Promise<GeminiBatchStatusResponse> {
    const base = requireBase();
    const qs = new URLSearchParams();
    if (opts.collect) qs.set('collect', '1');
    if (opts.uploadToDrive) qs.set('uploadToDrive', '1');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await fetch(`${base}/v1/gemini-batch/${encodeURIComponent(batchName)}${suffix}`, {
        method: 'GET',
        headers: await authHeaders(),
    });
    if (!res.ok) throw new Error(`Gemini batch status failed (${res.status})`);
    return res.json();
}

export interface StoredCloudBatchItemRef {
    itemId: string;
    tag: string;
    sourceUrl?: string;
}

export interface StoredCloudBatch {
    batchName: string;
    mode: 'bgReplace' | 'copy';
    room?: 'dark' | 'light';
    quality?: '1K' | '2K';
    itemCount: number;
    itemMap: Record<string, StoredCloudBatchItemRef>;
    state: string;
    submittedAt: number;
    collectedAt?: number;
}

function writeStoredBatches(list: StoredCloudBatch[]): void {
    try {
        window.localStorage.setItem(STORED_BATCHES_KEY, JSON.stringify(list.slice(0, MAX_STORED_BATCHES)));
    } catch { /* storage blocked */ }
    try { window.dispatchEvent(new Event(CLOUD_BATCH_JOBS_EVENT)); } catch { /* no window */ }
}

export function listStoredCloudBatches(): StoredCloudBatch[] {
    try {
        const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORED_BATCHES_KEY) : null;
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function saveStoredCloudBatch(batch: StoredCloudBatch): void {
    const next = [batch, ...listStoredCloudBatches().filter(b => b.batchName !== batch.batchName)];
    writeStoredBatches(next);
}

export function updateStoredCloudBatch(batchName: string, patch: Partial<StoredCloudBatch>): void {
    const next = listStoredCloudBatches().map(b => (b.batchName === batchName ? { ...b, ...patch } : b));
    writeStoredBatches(next);
}

export function removeStoredCloudBatch(batchName: string): void {
    writeStoredBatches(listStoredCloudBatches().filter(b => b.batchName !== batchName));
}

export type CloudGpuJobName = 'onyx-resegment-job' | 'onyx-hunyuan3d-job';

export async function triggerCloudJob(
    jobName: CloudGpuJobName,
    opts: { workbook?: string; itemIds?: string[]; dryRun?: boolean; tasks?: number } = {},
): Promise<Record<string, unknown>> {
    const base = requireBase();
    const res = await fetch(`${base}/v1/jobs/${jobName}/run`, {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
            WORKBOOK: opts.workbook ?? 'v826',
            ...(opts.itemIds?.length ? { ITEM_IDS: opts.itemIds.join(',') } : {}),
            DRY_RUN: opts.dryRun === false ? '0' : '1',
            ...(opts.tasks ? { tasks: opts.tasks } : {}),
        }),
    });
    if (!res.ok) throw new Error(`Cloud job trigger failed (${res.status}): ${await res.text()}`);
    return res.json();
}
