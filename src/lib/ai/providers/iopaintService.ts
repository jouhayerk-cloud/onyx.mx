import { supabase } from '../../supabase';
import { getCloudRouting, orderCandidateBases } from './segService';

/**
 * IOPaint server (LaMa inpainting) used by the ImageCanvas cleanup brush.
 *
 * Routing priority follows `getCloudRouting()` (default: `cloud-first`):
 * 1. Cloud Run L4 GPU (`onyx-iopaint-gpu`)
 * 2. Local PC (`http://127.0.0.1:8080`)
 * 3. Tailscale (`https://g7.tail2a809e.ts.net/iopaint`)
 */
export const DEFAULT_CLOUD_IOPAINT_URL = 'https://onyx-iopaint-gpu-138743774122.us-central1.run.app';
export const IOPAINT_URL = 'http://127.0.0.1:8080';
/** The same server through Tailscale Serve (tailnet only), for the iPad and other devices signed into the tailnet. */
export const IOPAINT_TAILSCALE_URL = 'https://g7.tail2a809e.ts.net/iopaint';
const CLOUD_URL_STORAGE_KEY = 'ONYX_CLOUD_IOPAINT_URL';

/** The address the last health check reached; inpaint calls go there. */
let activeBase = DEFAULT_CLOUD_IOPAINT_URL;
export const IOPAINT_START_CMD = 'C:\\Jouhayerk\\swarm\\tools\\iopaint-venv\\Scripts\\iopaint.exe start --model lama --device cuda --port 8080';
export const IOPAINT_CONFIG_EVENT = 'onyx-iopaint-config';

const normalizeUrl = (raw: string | undefined | null): string =>
    String(raw || '').trim().replace(/\/+$/, '');

export function getCloudIopaintUrl(): string {
    try {
        const stored = typeof window !== 'undefined' ? window.localStorage.getItem(CLOUD_URL_STORAGE_KEY) : '';
        if (stored && stored.trim()) return normalizeUrl(stored);
    } catch { /* storage blocked */ }
    const envVal = normalizeUrl((import.meta as any)?.env?.VITE_CLOUD_IOPAINT_URL);
    return envVal || DEFAULT_CLOUD_IOPAINT_URL;
}

export function setCloudIopaintUrl(url: string): void {
    const clean = normalizeUrl(url);
    try {
        if (clean) window.localStorage.setItem(CLOUD_URL_STORAGE_KEY, clean);
        else window.localStorage.removeItem(CLOUD_URL_STORAGE_KEY);
    } catch { /* storage blocked */ }
    healthCache = null;
    try { window.dispatchEvent(new Event(IOPAINT_CONFIG_EVENT)); } catch { /* no window */ }
}

export function resetCloudIopaintUrl(): void {
    setCloudIopaintUrl('');
}

const isLocalBase = (base: string): boolean =>
    base === IOPAINT_URL || base === IOPAINT_TAILSCALE_URL;

function candidateBases(): string[] {
    return orderCandidateBases(getCloudIopaintUrl(), IOPAINT_URL, IOPAINT_TAILSCALE_URL, getCloudRouting());
}

export function getActiveIopaintBase(): string {
    return activeBase;
}

export function isCloudIopaintActive(): boolean {
    const cloud = getCloudIopaintUrl();
    return Boolean(cloud && activeBase === cloud && !isLocalBase(activeBase));
}

export interface IopaintHealth { ok: boolean; model: string; isCloud?: boolean; latencyMs?: number }

let healthCache: { at: number; value: IopaintHealth | null } | null = null;
const HEALTH_TTL = 30_000;

/** The server's active model, or null when it is off, unreachable or slow. Cached 30 s; never throws. */
export async function iopaintHealth(force = false): Promise<IopaintHealth | null> {
    if (!force && healthCache && Date.now() - healthCache.at < HEALTH_TTL) return healthCache.value;
    let value: IopaintHealth | null = null;
    const cloud = getCloudIopaintUrl();
    for (const base of candidateBases()) {
        const timeoutMs = base === cloud ? 8000 : base === IOPAINT_URL ? 2000 : 4000;
        const t0 = performance.now();
        try {
            const res = await fetch(`${base}/api/v1/model`, { signal: AbortSignal.timeout(timeoutMs) });
            if (res.ok) {
                const j = await res.json();
                if (j && typeof j.name === 'string') {
                    value = {
                        ok: true,
                        model: j.name,
                        isCloud: !isLocalBase(base),
                        latencyMs: Math.round(performance.now() - t0),
                    };
                    activeBase = base;
                    break;
                }
            }
        } catch { /* not reachable at this address */ }
    }
    healthCache = { at: Date.now(), value };
    return value;
}

export type IopaintErrorCode = 'busy' | 'timeout' | 'aborted' | 'offline' | 'http' | 'bad-response';

export class IopaintServiceError extends Error {
    code: IopaintErrorCode;
    constructor(code: IopaintErrorCode, message: string) {
        super(message);
        this.name = 'IopaintServiceError';
        this.code = code;
    }
}

export interface IopaintOptions {
    hdStrategy?: 'Original' | 'Resize' | 'Crop';
    cropMargin?: number;
    cropTriggerSize?: number;
    resizeLimit?: number;
    signal?: AbortSignal;
    timeoutMs?: number;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

/**
 * Erase the white part of `maskDataUrl` from `imageDataUrl` (both data: URLs at the same pixel size).
 * Resolves to the PNG as a data: URL. Throws IopaintServiceError; the caller decides what to show.
 */
export async function iopaintInpaint(imageDataUrl: string, maskDataUrl: string, opts: IopaintOptions = {}): Promise<string> {
    if (!imageDataUrl.startsWith('data:') || !maskDataUrl.startsWith('data:')) throw new IopaintServiceError('http', 'IOPaint accepts data: URLs only');
    if (opts.signal?.aborted) throw new IopaintServiceError('aborted', 'Cancelled');
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 120_000);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (!isLocalBase(activeBase)) {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new IopaintServiceError('offline', 'Sign in required for Cloud Run IOPaint');
        headers.Authorization = `Bearer ${token}`;
    }
    let res: Response;
    try {
        res = await fetch(`${activeBase}/api/v1/inpaint`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                image: imageDataUrl,
                mask: maskDataUrl,
                hd_strategy: opts.hdStrategy ?? 'Crop',
                hd_strategy_crop_margin: opts.cropMargin ?? 128,
                hd_strategy_crop_trigger_size: opts.cropTriggerSize ?? 800,
                hd_strategy_resize_limit: opts.resizeLimit ?? 2048,
                ldm_steps: 20,
                ldm_sampler: 'plms',
                cv2_flag: 'INPAINT_NS',
                cv2_radius: 4,
            }),
            signal,
        });
    } catch (e) {
        healthCache = null; // the next health check must ask the server again, not trust the cached "online"
        if (opts.signal?.aborted) throw new IopaintServiceError('aborted', 'Cancelled');
        if (timeout.aborted) throw new IopaintServiceError('timeout', 'IOPaint timed out');
        throw new IopaintServiceError('offline', (e as Error)?.message || 'IOPaint is unreachable');
    }
    if (res.status === 503) throw new IopaintServiceError('busy', 'IOPaint is busy');
    if (!res.ok) throw new IopaintServiceError('http', `IOPaint answered ${res.status}`);
    // The answer is the PNG bytes themselves, not JSON.
    let blob: Blob;
    try {
        blob = await res.blob();
    } catch (e) {
        if (opts.signal?.aborted) throw new IopaintServiceError('aborted', 'Cancelled');
        if (timeout.aborted) throw new IopaintServiceError('timeout', 'IOPaint timed out');
        throw new IopaintServiceError('bad-response', (e as Error)?.message || 'IOPaint returned no image');
    }
    if (!blob.size) throw new IopaintServiceError('bad-response', 'IOPaint returned no image');
    const dataUrl = await blobToDataUrl(blob);
    if (!dataUrl.startsWith('data:image/')) throw new IopaintServiceError('bad-response', 'IOPaint returned no image');
    return dataUrl;
}
