import { supabase } from '../../supabase';

/**
 * Segmentation service client (BiRefNet + SAM 3 / SAM 2).
 *
 * Routing priority is controlled by `getCloudRouting()` (default: `cloud-first`):
 * 1. Cloud Run L4 GPU (`onyx-seg-gpu`) — fast SAM 3 CUDA
 * 2. Local PC (`http://127.0.0.1:8002`)
 * 3. Tailscale (`https://g7.tail2a809e.ts.net/seg`)
 * Every caller falls back cleanly to browser `@imgly` or Gemini `bgReplace` on error.
 */
export const DEFAULT_CLOUD_SEG_URL = 'https://onyx-seg-gpu-138743774122.us-central1.run.app';
export const SEG_SERVICE_URL = 'http://127.0.0.1:8002';
/** The same service through Tailscale Serve (tailnet only), for phones and other devices signed into the tailnet. */
export const SEG_SERVICE_TAILSCALE_URL = 'https://g7.tail2a809e.ts.net/seg';
const CLOUD_URL_STORAGE_KEY = 'ONYX_CLOUD_SEG_URL';
const ROUTING_STORAGE_KEY = 'ONYX_CLOUD_ROUTING';

/** The address the last health check reached; segmentImage uses it. */
let activeBase = DEFAULT_CLOUD_SEG_URL;
export const SEG_SOURCE = 'sam2-local';
export const SEG_CLOUD_SOURCE = 'sam3-cloud';
export const SEG_LOCAL_EVENT = 'onyx-seg-local';
export const CLOUD_ROUTING_EVENT = 'onyx-cloud-routing';

const SWITCH_KEY = 'ONYX_SEG_LOCAL';
export type SegLocalSwitch = 'auto' | 'off';
export type CloudRoutingMode = 'cloud-first' | 'local-first' | 'cloud-only' | 'local-only';

const VALID_ROUTING: readonly CloudRoutingMode[] = ['cloud-first', 'local-first', 'cloud-only', 'local-only'];

const normalizeUrl = (raw: string | undefined | null): string =>
    String(raw || '').trim().replace(/\/+$/, '');

export function getCloudRouting(): CloudRoutingMode {
    try {
        const v = typeof window !== 'undefined' ? window.localStorage.getItem(ROUTING_STORAGE_KEY) : null;
        if (v && (VALID_ROUTING as readonly string[]).includes(v)) return v as CloudRoutingMode;
    } catch { /* storage blocked */ }
    return 'cloud-first';
}

export function setCloudRouting(mode: CloudRoutingMode): void {
    try {
        window.localStorage.setItem(ROUTING_STORAGE_KEY, mode);
    } catch { /* storage blocked */ }
    healthCache = null;
    try { window.dispatchEvent(new Event(CLOUD_ROUTING_EVENT)); } catch { /* no window */ }
}

export function getCloudSegUrl(): string {
    try {
        const stored = typeof window !== 'undefined' ? window.localStorage.getItem(CLOUD_URL_STORAGE_KEY) : '';
        if (stored && stored.trim()) return normalizeUrl(stored);
    } catch { /* storage blocked */ }
    const envVal = normalizeUrl((import.meta as any)?.env?.VITE_CLOUD_SEG_URL);
    return envVal || DEFAULT_CLOUD_SEG_URL;
}

export function setCloudSegUrl(url: string): void {
    const clean = normalizeUrl(url);
    try {
        if (clean) window.localStorage.setItem(CLOUD_URL_STORAGE_KEY, clean);
        else window.localStorage.removeItem(CLOUD_URL_STORAGE_KEY);
    } catch { /* storage blocked */ }
    healthCache = null;
    try { window.dispatchEvent(new Event(SEG_LOCAL_EVENT)); } catch { /* no window */ }
}

export function resetCloudSegUrl(): void {
    setCloudSegUrl('');
}

const isLocalBase = (base: string): boolean =>
    base === SEG_SERVICE_URL || base === SEG_SERVICE_TAILSCALE_URL;

export function orderCandidateBases(cloud: string, local: string, tailscale: string, mode: CloudRoutingMode = getCloudRouting()): string[] {
    if (mode === 'local-only') return [local, tailscale];
    if (mode === 'cloud-only') return cloud ? [cloud] : [];
    if (mode === 'local-first') return cloud ? [local, tailscale, cloud] : [local, tailscale];
    return cloud ? [cloud, local, tailscale] : [local, tailscale];
}

function candidateBases(): string[] {
    return orderCandidateBases(getCloudSegUrl(), SEG_SERVICE_URL, SEG_SERVICE_TAILSCALE_URL);
}

export function getActiveSegBase(): string {
    return activeBase;
}

export function isCloudSegActive(): boolean {
    const cloud = getCloudSegUrl();
    return Boolean(cloud && activeBase === cloud && !isLocalBase(activeBase));
}

export function getSegLocal(): SegLocalSwitch {
    try { return typeof window !== 'undefined' && window.localStorage.getItem(SWITCH_KEY) === 'off' ? 'off' : 'auto'; } catch { return 'auto'; }
}

export function setSegLocal(value: SegLocalSwitch): void {
    try { window.localStorage.setItem(SWITCH_KEY, value); } catch { /* storage blocked */ }
    try { window.dispatchEvent(new Event(SEG_LOCAL_EVENT)); } catch { /* no window */ }
    healthCache = null;
}

export interface SegHealth {
    ok: boolean;
    models: { birefnet: boolean; sam2: boolean; sam?: boolean };
    busy: boolean;
    samBackend?: string;
    gpu?: boolean;
    gpuName?: string;
    isCloud?: boolean;
    latencyMs?: number;
}

let healthCache: { at: number; value: SegHealth | null } | null = null;
const HEALTH_TTL = 30_000;

/** The service's /health answer, or null when it is off, unreachable or slow. Cached 30 s; never throws. */
export async function segServiceHealth(force = false): Promise<SegHealth | null> {
    if (!force && healthCache && Date.now() - healthCache.at < HEALTH_TTL) return healthCache.value;
    let value: SegHealth | null = null;
    const cloud = getCloudSegUrl();
    for (const base of candidateBases()) {
        const timeoutMs = base === cloud ? 8000 : base === SEG_SERVICE_URL ? 2000 : 4000;
        const t0 = performance.now();
        try {
            const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(timeoutMs) });
            if (res.ok) {
                const j = await res.json();
                if (j && j.ok) {
                    const hasSam = Boolean(j.models?.sam ?? j.models?.sam2);
                    value = {
                        ok: true,
                        models: { birefnet: !!j.models?.birefnet, sam2: hasSam, sam: hasSam },
                        busy: !!j.busy,
                        samBackend: typeof j.models?.sam_backend === 'string' ? j.models.sam_backend : undefined,
                        gpu: typeof j.gpu === 'boolean' ? j.gpu : undefined,
                        gpuName: typeof j.gpu_name === 'string' ? j.gpu_name : undefined,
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

export function getCachedSegHealth(): SegHealth | null {
    return healthCache?.value ?? null;
}

export async function segServiceHealthy(): Promise<boolean> {
    return !!(await segServiceHealth());
}

/** True when the switch is 'auto' and the service answers. */
export async function segServiceUsable(): Promise<boolean> {
    return getSegLocal() === 'auto' && segServiceHealthy();
}

export type SegMode = 'object' | 'mirror';
export type SegOutput = 'mask' | 'cutout' | 'white' | 'svg';

export interface SegResult {
    maskPng: string;
    cutoutPng: string;
    whitePng: string;
    svg: string;
    stats: Record<string, unknown>;
}

export type SegErrorCode = 'busy' | 'timeout' | 'aborted' | 'offline' | 'http' | 'bad-response';

export class SegServiceError extends Error {
    code: SegErrorCode;
    constructor(code: SegErrorCode, message: string) {
        super(message);
        this.name = 'SegServiceError';
        this.code = code;
    }
}

export interface SegOptions {
    maxSide?: number;
    outputs?: SegOutput[];
    signal?: AbortSignal;
    timeoutMs?: number;
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (!isLocalBase(activeBase)) {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new SegServiceError('offline', 'Sign in required for Cloud Run segmentation');
        headers.Authorization = `Bearer ${token}`;
    }
    return headers;
}

/** One image through the active segmentation service (Cloud Run L4 or local PC). */
export async function segmentImage(dataUrl: string, mode: SegMode, opts: SegOptions = {}): Promise<SegResult> {
    if (!dataUrl.startsWith('data:')) throw new SegServiceError('http', 'The service accepts data: URLs only');
    if (opts.signal?.aborted) throw new SegServiceError('aborted', 'Cancelled');
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 180_000);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    const headers = await buildAuthHeaders();
    let res: Response;
    try {
        res = await fetch(`${activeBase}/v1/segment`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                image: dataUrl, mode, max_side: opts.maxSide ?? 1024, outputs: opts.outputs ?? ['mask', 'cutout', 'white', 'svg'],
            }),
            signal,
        });
    } catch (e) {
        if (opts.signal?.aborted) throw new SegServiceError('aborted', 'Cancelled');
        if (timeout.aborted) throw new SegServiceError('timeout', 'The segmentation service timed out');
        throw new SegServiceError('offline', (e as Error)?.message || 'The segmentation service is unreachable');
    }
    if (res.status === 503) throw new SegServiceError('busy', 'The segmentation service is busy');
    if (!res.ok) throw new SegServiceError('http', `The segmentation service answered ${res.status}`);
    let j: any;
    try { j = await res.json(); } catch { throw new SegServiceError('bad-response', 'Unreadable answer from the segmentation service'); }
    const out: SegResult = {
        maskPng: String(j?.mask_png || ''),
        cutoutPng: String(j?.cutout_png || ''),
        whitePng: String(j?.white_png || ''),
        svg: String(j?.svg || ''),
        stats: j?.stats && typeof j.stats === 'object' ? j.stats : {},
    };
    if (!out.cutoutPng && !out.whitePng && !out.maskPng) throw new SegServiceError('bad-response', 'The segmentation service returned no image');
    return out;
}

export interface VeinResult {
    svg: string;
    baseMaskPng: string;
    veins: Array<{ id: string; color: string; d: string; area_px: number }>;
    stats: Record<string, unknown>;
}

/** Extract LAB k-means mineral veins via the active segmentation service. */
export async function segmentVeins(
    imageDataUrl: string,
    opts: { maskDataUrl?: string; maxSide?: number; kClusters?: number; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<VeinResult> {
    if (!imageDataUrl.startsWith('data:')) throw new SegServiceError('http', 'The service accepts data: URLs only');
    if (opts.signal?.aborted) throw new SegServiceError('aborted', 'Cancelled');
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 120_000);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    const headers = await buildAuthHeaders();
    const res = await fetch(`${activeBase}/v1/veins`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            image: imageDataUrl,
            ...(opts.maskDataUrl ? { mask: opts.maskDataUrl } : {}),
            max_side: opts.maxSide ?? 1024,
            ...(opts.kClusters ? { k_clusters: opts.kClusters } : {}),
        }),
        signal,
    });
    if (res.status === 503) throw new SegServiceError('busy', 'The segmentation service is busy');
    if (!res.ok) throw new SegServiceError('http', `The vein service answered ${res.status}`);
    const j = await res.json();
    return {
        svg: String(j?.svg || ''),
        baseMaskPng: String(j?.base_mask_png || ''),
        veins: Array.isArray(j?.veins) ? j.veins : [],
        stats: j?.stats && typeof j.stats === 'object' ? j.stats : {},
    };
}
