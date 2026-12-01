import { atom } from 'jotai';
import type { ProcessableMessage } from '@a2ui/web_core';
import { ONYX_CATALOG_ID } from './onyxCatalog';
import type { A2uiSurfaceMeta, A2uiWireLogEntry } from './types';

export interface A2uiBatchEnvelope {
    id: string;
    meta: A2uiSurfaceMeta;
    messages: ProcessableMessage[];
}

export const a2uiSurfaceMetasAtom = atom<A2uiSurfaceMeta[]>([]);
export const a2uiActiveSurfaceIdAtom = atom<string>('home-overview');
export const a2uiPendingBatchesAtom = atom<A2uiBatchEnvelope[]>([]);
export const a2uiWireLogAtom = atom<A2uiWireLogEntry[]>([]);

const MAX_COMPONENTS_PER_BATCH = 80;
const MAX_PAYLOAD_BYTES = 200_000;
const MAX_WIRE_LOG = 50;

function sanitizeString(value: string): string {
    return value
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
        .replace(/javascript\s*:/gi, 'blocked:')
        .replace(/data\s*:\s*text\/html/gi, 'blocked:');
}

function sanitizeDeep(node: unknown, depth = 0): unknown {
    if (depth > 16) return null;
    if (typeof node === 'string') return sanitizeString(node);
    if (typeof node === 'number' || typeof node === 'boolean' || node === null) return node;
    if (Array.isArray(node)) return node.slice(0, 120).map((item) => sanitizeDeep(item, depth + 1));
    if (typeof node === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            out[k] = sanitizeDeep(v, depth + 1);
        }
        return out;
    }
    return undefined;
}

/**
 * Validates and sanitizes an untrusted array of A2UI v1.0 wire messages.
 * Rejects malformed envelopes, enforces component count & byte limits, and strips dangerous scripts/URLs.
 */
export function sanitizeA2uiMessages(raw: unknown): { ok: true; messages: ProcessableMessage[] } | { ok: false; error: string } {
    if (!Array.isArray(raw) || raw.length === 0) {
        return { ok: false, error: 'A2UI payload must be a non-empty array of messages.' };
    }
    let serializedLen = 0;
    try {
        serializedLen = JSON.stringify(raw).length;
    } catch {
        return { ok: false, error: 'A2UI payload is not JSON-serializable.' };
    }
    if (serializedLen > MAX_PAYLOAD_BYTES) {
        return { ok: false, error: `A2UI payload exceeds ${MAX_PAYLOAD_BYTES} bytes.` };
    }

    const sanitized: ProcessableMessage[] = [];
    let componentCount = 0;

    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const msg = sanitizeDeep(item) as Record<string, any>;
        const version = msg.version || '1.0';
        if (version !== '1.0') continue;

        if (msg.createSurface && typeof msg.createSurface.surfaceId === 'string') {
            sanitized.push({
                version: '1.0',
                createSurface: {
                    ...msg.createSurface,
                    catalogId: msg.createSurface.catalogId || ONYX_CATALOG_ID,
                },
            } as ProcessableMessage);
            continue;
        }

        if (msg.updateComponents && typeof msg.updateComponents.surfaceId === 'string' && Array.isArray(msg.updateComponents.components)) {
            const comps = msg.updateComponents.components.slice(0, MAX_COMPONENTS_PER_BATCH);
            componentCount += comps.length;
            if (componentCount > MAX_COMPONENTS_PER_BATCH) {
                return { ok: false, error: `Component limit (${MAX_COMPONENTS_PER_BATCH}) exceeded.` };
            }
            sanitized.push({
                version: '1.0',
                updateComponents: {
                    surfaceId: msg.updateComponents.surfaceId,
                    components: comps,
                },
            } as ProcessableMessage);
            continue;
        }

        if (msg.updateDataModel && typeof msg.updateDataModel.surfaceId === 'string') {
            sanitized.push({
                version: '1.0',
                updateDataModel: {
                    surfaceId: msg.updateDataModel.surfaceId,
                    path: typeof msg.updateDataModel.path === 'string' ? msg.updateDataModel.path : '/',
                    value: msg.updateDataModel.value ?? {},
                },
            } as ProcessableMessage);
            continue;
        }

        if (msg.deleteSurface && typeof msg.deleteSurface.surfaceId === 'string') {
            sanitized.push({
                version: '1.0',
                deleteSurface: {
                    surfaceId: msg.deleteSurface.surfaceId,
                },
            } as ProcessableMessage);
        }
    }

    if (sanitized.length === 0) {
        return { ok: false, error: 'No valid A2UI v1.0 messages found.' };
    }
    return { ok: true, messages: sanitized };
}

export function appendWireLog(
    prev: A2uiWireLogEntry[],
    entry: Omit<A2uiWireLogEntry, 'id' | 'timestamp'>
): A2uiWireLogEntry[] {
    const next: A2uiWireLogEntry = {
        ...entry,
        id: `wire-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
    };
    return [next, ...prev].slice(0, MAX_WIRE_LOG);
}

// ── Preset A2UI v1.0 Surface Builders ───────────────────────────────────

export function buildWelcomeOverviewMessages(
    stats: { totalItems: number; totalUnits: number; vendorCount: number; season: string; stagedPrintCount: number },
    topVendors: Array<{ code: string; name: string; count: number }>,
    role: string
): ProcessableMessage[] {
    const surfaceId = 'home-overview';
    const isFinance = ['Developer', 'Admin', 'ClientBoss', 'ClientAccounting'].includes(role);
    const isLogistics = ['Developer', 'Admin'].includes(role);

    const quickActions: Array<Record<string, any>> = [
        { label: 'Book 826 Lamps', prompt: 'Search Book 826 lamps and show an interactive gallery' },
        { label: 'Ribbon Labels PDF', prompt: 'Stage top 6 Book 826 items for a Ribbon Labels PDF' },
    ];
    if (isFinance) {
        quickActions.push({ label: 'Payments', prompt: 'Summarize recent vendor payments and deploy a payments card' });
    }
    if (isLogistics) {
        quickActions.push({ label: 'Crates', prompt: 'Check current packed crates and shipping status' });
    }

    return [
        {
            version: '1.0',
            createSurface: { surfaceId, catalogId: ONYX_CATALOG_ID, sendDataModel: true },
        },
        {
            version: '1.0',
            updateComponents: {
                surfaceId,
                components: [
                    {
                        id: 'root',
                        component: 'Column',
                        children: ['kpis', 'vendors', 'quickActions'],
                    },
                    {
                        id: 'kpis',
                        component: 'OnyxMetricStrip',
                        metrics: { '@path': '/metrics' },
                    },
                    {
                        id: 'vendors',
                        component: 'OnyxVendorStrip',
                        vendors: { '@path': '/vendors' },
                    },
                    {
                        id: 'quickActions',
                        component: 'OnyxActionChips',
                        actions: { '@path': '/actions' },
                    },
                ],
            },
        },
        {
            version: '1.0',
            updateDataModel: {
                surfaceId,
                path: '/',
                value: {
                    metrics: [
                        { label: 'SKUs', value: stats.totalItems.toLocaleString(), tone: 'accent' },
                        { label: 'Units', value: stats.totalUnits.toLocaleString(), tone: 'default' },
                        { label: 'Vendors', value: String(stats.vendorCount), tone: 'ok' },
                        { label: 'Staged', value: String(stats.stagedPrintCount), tone: stats.stagedPrintCount > 0 ? 'warn' : 'default' },
                    ],
                    vendors: topVendors,
                    actions: quickActions,
                },
            },
        },
    ] as ProcessableMessage[];
}

export function buildInventoryResultMessages(
    surfaceId: string,
    title: string,
    itemIds: string[],
    summary?: string
): ProcessableMessage[] {
    const cleanIds = itemIds.map(String).filter(Boolean).slice(0, 40);
    return [
        {
            version: '1.0',
            createSurface: { surfaceId, catalogId: ONYX_CATALOG_ID, sendDataModel: true },
        },
        {
            version: '1.0',
            updateComponents: {
                surfaceId,
                components: [
                    {
                        id: 'root',
                        component: 'Column',
                        children: summary ? ['title', 'summary', 'grid', 'print'] : ['title', 'grid', 'print'],
                    },
                    { id: 'title', component: 'Text', text: { '@path': '/title' }, variant: 'body' },
                    ...(summary ? [{ id: 'summary', component: 'Text', text: { '@path': '/summary' }, variant: 'caption' }] : []),
                    {
                        id: 'grid',
                        component: 'OnyxItemGrid',
                        title: { '@path': '/title' },
                        itemIds: { '@path': '/itemIds' },
                        displayMode: 'grid',
                    },
                    {
                        id: 'print',
                        component: 'OnyxPrintCard',
                        title: 'Generate PDF or Labels from Results',
                        format: 'compact',
                        description: 'Stage these matched items directly into the Home Printables Studio or render a Ribbon Labels PDF.',
                        itemIds: { '@path': '/itemIds' },
                    },
                ],
            },
        },
        {
            version: '1.0',
            updateDataModel: {
                surfaceId,
                path: '/',
                value: {
                    title: title || 'Matched Inventory',
                    summary: summary || `${cleanIds.length} items matched`,
                    itemIds: cleanIds,
                },
            },
        },
    ] as ProcessableMessage[];
}

export function buildPrintableSurfaceMessages(
    surfaceId: string,
    title: string,
    format: string,
    itemIds: string[]
): ProcessableMessage[] {
    const cleanIds = itemIds.map(String).filter(Boolean).slice(0, 60);
    return [
        {
            version: '1.0',
            createSurface: { surfaceId, catalogId: ONYX_CATALOG_ID, sendDataModel: true },
        },
        {
            version: '1.0',
            updateComponents: {
                surfaceId,
                components: [
                    { id: 'root', component: 'Column', children: ['printCard'] },
                    {
                        id: 'printCard',
                        component: 'OnyxPrintCard',
                        title: { '@path': '/title' },
                        format: { '@path': '/format' },
                        description: 'Ready to preview, download, or send to Phomemo thermal / ExcelJS / PDF renderer.',
                        itemIds: { '@path': '/itemIds' },
                    },
                ],
            },
        },
        {
            version: '1.0',
            updateDataModel: {
                surfaceId,
                path: '/',
                value: {
                    title: title || 'Printable Job',
                    format: format || 'compact',
                    itemIds: cleanIds,
                },
            },
        },
    ] as ProcessableMessage[];
}

export function buildPaymentsSurfaceMessages(
    surfaceId: string,
    title: string,
    opts: { vendor?: string; paymentIds?: string[]; itemIds?: string[]; summary?: string }
): ProcessableMessage[] {
    return [
        {
            version: '1.0',
            createSurface: { surfaceId, catalogId: ONYX_CATALOG_ID, sendDataModel: true },
        },
        {
            version: '1.0',
            updateComponents: {
                surfaceId,
                components: [
                    { id: 'root', component: 'Column', children: ['payCard'] },
                    {
                        id: 'payCard',
                        component: 'OnyxPaymentsCard',
                        title: { '@path': '/title' },
                        vendor: { '@path': '/vendor' },
                        summary: { '@path': '/summary' },
                        paymentIds: { '@path': '/paymentIds' },
                        itemIds: { '@path': '/itemIds' },
                    },
                ],
            },
        },
        {
            version: '1.0',
            updateDataModel: {
                surfaceId,
                path: '/',
                value: {
                    title: title || 'Payments Ledger',
                    vendor: opts.vendor || '',
                    summary: opts.summary || 'Open the Payments Artifact to audit dispersals and commissions.',
                    paymentIds: opts.paymentIds || [],
                    itemIds: opts.itemIds || [],
                },
            },
        },
    ] as ProcessableMessage[];
}

export function buildShipmentSurfaceMessages(
    surfaceId: string,
    title: string,
    opts: { truckId?: string; crateId?: string; status?: string; summary?: string }
): ProcessableMessage[] {
    return [
        {
            version: '1.0',
            createSurface: { surfaceId, catalogId: ONYX_CATALOG_ID, sendDataModel: true },
        },
        {
            version: '1.0',
            updateComponents: {
                surfaceId,
                components: [
                    { id: 'root', component: 'Column', children: ['shipCard'] },
                    {
                        id: 'shipCard',
                        component: 'OnyxShipmentCard',
                        title: { '@path': '/title' },
                        truckId: { '@path': '/truckId' },
                        crateId: { '@path': '/crateId' },
                        status: { '@path': '/status' },
                        summary: { '@path': '/summary' },
                    },
                ],
            },
        },
        {
            version: '1.0',
            updateDataModel: {
                surfaceId,
                path: '/',
                value: {
                    title: title || 'Logistics & Crates',
                    truckId: opts.truckId || '',
                    crateId: opts.crateId || '',
                    status: opts.status || '',
                    summary: opts.summary || 'Inspect packed crates, shipping manifests, and truck loads.',
                },
            },
        },
    ] as ProcessableMessage[];
}

/**
 * Builds the live Catalog Showcase surface (no LLM needed) — mirrors the A2UI quickstart Catalog tab.
 */
export function buildCatalogShowcaseMessages(
    sampleItemId: string | undefined,
    topVendors: Array<{ code: string; name: string; count: number }>,
    role: string
): ProcessableMessage[] {
    const surfaceId = 'catalog-showcase';
    const children = ['intro', 'metricDemo', 'vendorDemo'];
    const components: any[] = [
        { id: 'root', component: 'Column', children },
        { id: 'intro', component: 'Text', text: 'Live Onyx.mx A2UI v1.0 Catalog Showcase — every widget below is rendered from declarative A2UI JSON using Onyx Studio components.', variant: 'caption' },
        {
            id: 'metricDemo',
            component: 'OnyxMetricStrip',
            title: '1. OnyxMetricStrip',
            metrics: { '@path': '/metrics' },
        },
        {
            id: 'vendorDemo',
            component: 'OnyxVendorStrip',
            title: '2. OnyxVendorStrip (Live consts.tsx Colors)',
            vendors: { '@path': '/vendors' },
        },
    ];

    if (sampleItemId) {
        children.push('itemDemo');
        components.push({
            id: 'itemDemo',
            component: 'OnyxItemCard',
            itemId: sampleItemId,
            badge: 'Live Inventory Row',
        });
    }

    children.push('printDemo');
    components.push({
        id: 'printDemo',
        component: 'OnyxPrintCard',
        title: '4. OnyxPrintCard (PDF / Phomemo / XLSX)',
        format: 'compact',
        description: 'Triggers Onyx pdfExport, LabelPrintStudio, or ExcelJS exporters directly from an agent surface.',
        itemIds: sampleItemId ? [sampleItemId] : [],
    });

    if (['Developer', 'Admin', 'ClientBoss', 'ClientAccounting'].includes(role)) {
        children.push('payDemo');
        components.push({
            id: 'payDemo',
            component: 'OnyxPaymentsCard',
            title: '5. OnyxPaymentsCard (Role-Gated Finance)',
            summary: 'Opens PaymentsArtifact filtered by vendor or item IDs.',
        });
    }

    if (['Developer', 'Admin'].includes(role)) {
        children.push('shipDemo', 'laserDemo');
        components.push(
            {
                id: 'shipDemo',
                component: 'OnyxShipmentCard',
                title: '6. OnyxShipmentCard (Admin/Dev Logistics)',
                status: 'In Transit',
                summary: 'Opens Logistics / Crate Manifesto.',
            },
            {
                id: 'laserDemo',
                component: 'OnyxLaserCutfileCard',
                crateId: 'CRATE-DEMO-01',
                generator: 'UniversalBox',
                xMm: 600,
                yMm: 400,
                hMm: 350,
                materialThicknessMm: 6,
                burnMm: 0.1,
            }
        );
    }

    children.push('chipsDemo');
    components.push({
        id: 'chipsDemo',
        component: 'OnyxActionChips',
        title: '8. OnyxActionChips',
        actions: { '@path': '/actions' },
    });

    return [
        { version: '1.0', createSurface: { surfaceId, catalogId: ONYX_CATALOG_ID, sendDataModel: true } },
        { version: '1.0', updateComponents: { surfaceId, components } },
        {
            version: '1.0',
            updateDataModel: {
                surfaceId,
                path: '/',
                value: {
                    metrics: [
                        { label: 'Protocol', value: 'A2UI v1.0', sub: 'Guardrail Catalog', tone: 'accent' },
                        { label: 'Components', value: '9 Onyx + Basic', sub: 'Zod-validated', tone: 'ok' },
                    ],
                    vendors: topVendors.slice(0, 6),
                    actions: [
                        { label: 'Try Agent A2UI Surface', prompt: 'Build an A2UI dashboard for Book 826 top vendors', variant: 'primary' },
                        { label: 'Open Inventory', view: 'inventory' },
                    ],
                },
            },
        },
    ] as ProcessableMessage[];
}
