import type { ProcessableMessage } from '@a2ui/web_core';
import {
    a2uiPendingBatchesAtom,
    buildInventoryResultMessages,
    buildPaymentsSurfaceMessages,
    buildPrintableSurfaceMessages,
    buildShipmentSurfaceMessages,
    buildWelcomeOverviewMessages,
    sanitizeA2uiMessages,
} from '../../a2ui/a2uiEngine';
import {
    homeActiveStageAtom,
    homePrintFormatAtom,
    homePrintStagedIdsAtom,
} from '../../home/homeState';
import {
    inventoryAtom,
    paymentsArtifactConfigAtom,
    sentTruckIdAtom,
    visibleWorkbooksAtom,
} from '../../../lib/atoms';
import { vendors } from '../../../lib/consts';
import { NON_VENDOR_CODES } from '../../entry/entryModel';
import { tr } from '../../../lib/i18n';
import type { AgentToolPack } from '../useOnyxAgent';

export interface HomeA2uiToolContext {
    role: string;
    store: any;
    getActiveView: () => string;
}

const FINANCE_ROLES = new Set(['Developer', 'Admin', 'ClientBoss', 'ClientAccounting']);
const LOGISTICS_ROLES = new Set(['Developer', 'Admin']);

export const homeA2uiToolDefinitions = [
    {
        name: 'render_a2ui_surface',
        description:
            'Renders an interactive A2UI v1.0 surface inside the Home screen AI Canvas. Supports presets ("inventory_grid", "printable", "payments", "shipment", "overview") or explicit A2UI v1.0 messages.',
        parameters: {
            type: 'OBJECT',
            properties: {
                surface_id: { type: 'STRING', description: 'Unique surface identifier (e.g. "search-lamps").' },
                title: { type: 'STRING', description: 'Short display title for the surface tab.' },
                preset: {
                    type: 'STRING',
                    enum: ['inventory_grid', 'printable', 'payments', 'shipment', 'overview'],
                    description: 'Optional preset layout builder.',
                },
                item_ids: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Inventory item IDs or barcodes for inventory_grid / printable.' },
                format: { type: 'STRING', description: 'Printable format (grid, single, compact, compactGrid, largeColor, ribbonCanoe, letterCanoe, flatRibbon, control, phomemo50x30, phomemo50x50, xlsx_selected, xlsx_v3, xlsx_v2, csv_archive).' },
                summary: { type: 'STRING', description: 'Optional summary text shown on the surface.' },
                vendor: { type: 'STRING', description: 'Optional vendor code for payments preset.' },
                truck_id: { type: 'STRING', description: 'Optional truck ID for shipment preset.' },
                crate_id: { type: 'STRING', description: 'Optional crate ID for shipment preset.' },
                messages: {
                    type: 'ARRAY',
                    items: { type: 'OBJECT' },
                    description: 'Explicit A2UI v1.0 messages ([createSurface, updateComponents, updateDataModel]).',
                },
            },
            required: ['title'],
        },
    },
    {
        name: 'create_printable_job',
        description: 'Stages inventory items into the Home Printables Studio with the chosen PDF/Thermal/XLSX/CSV format and shows a ready-to-run print card.',
        parameters: {
            type: 'OBJECT',
            properties: {
                format: { type: 'STRING', description: 'Target printable format (compact, grid, single, compactGrid, largeColor, ribbonCanoe, letterCanoe, flatRibbon, control, phomemo50x30, phomemo50x50, xlsx_selected, xlsx_v3, xlsx_v2, csv_archive).' },
                item_ids: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Inventory IDs or barcodes to include.' },
                title: { type: 'STRING', description: 'Optional title for the print job.' },
            },
            required: ['format', 'item_ids'],
        },
    },
    {
        name: 'deploy_payments_artifact',
        description: 'Opens the Payments Artifact and renders an interactive A2UI Payments card (Developer, Admin, ClientBoss, ClientAccounting only).',
        parameters: {
            type: 'OBJECT',
            properties: {
                title: { type: 'STRING' },
                vendor: { type: 'STRING' },
                payment_ids: { type: 'ARRAY', items: { type: 'STRING' } },
                item_ids: { type: 'ARRAY', items: { type: 'STRING' } },
                summary: { type: 'STRING' },
            },
        },
    },
    {
        name: 'deploy_crates_artifact',
        description: 'Opens the Sent Truck / Crates manifest and renders an interactive A2UI Shipment card (Developer and Admin only).',
        parameters: {
            type: 'OBJECT',
            properties: {
                title: { type: 'STRING' },
                truck_id: { type: 'STRING' },
                crate_id: { type: 'STRING' },
                status: { type: 'STRING' },
                summary: { type: 'STRING' },
            },
        },
    },
] as const;

export const homeA2uiToolRisk: Record<string, 'read' | 'navigate' | 'robot' | 'write'> = {
    render_a2ui_surface: 'read',
    create_printable_job: 'navigate',
    deploy_payments_artifact: 'read',
    deploy_crates_artifact: 'read',
};

function pushA2uiBatch(
    store: any,
    surfaceId: string,
    title: string,
    source: 'agent' | 'tool',
    messages: ProcessableMessage[]
) {
    store.set(a2uiPendingBatchesAtom, (prev: any[]) => [
        ...prev,
        {
            id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            meta: { surfaceId, title, createdAt: Date.now(), source },
            messages,
        },
    ]);
    store.set(homeActiveStageAtom, 'canvas');
}

export function createHomeA2uiToolPack(ctx: HomeA2uiToolContext): AgentToolPack {
    const handlers: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {
        render_a2ui_surface: async (args) => {
            const title = String(args.title || tr('Dynamic Surface'));
            const surfaceId = String(args.surface_id || `surf-${Date.now().toString(36)}`);
            const preset = typeof args.preset === 'string' ? args.preset : undefined;

            if (Array.isArray(args.messages) && args.messages.length > 0) {
                const validated = sanitizeA2uiMessages(args.messages);
                if (validated.ok === false) {
                    return { ok: false, error: validated.error };
                }
                const firstCreate = validated.messages.find((m: any) => m.createSurface) as any;
                const resolvedId = firstCreate?.createSurface?.surfaceId || surfaceId;
                pushA2uiBatch(ctx.store, resolvedId, title, 'agent', validated.messages);
                return { ok: true, surfaceId: resolvedId, title, messageCount: validated.messages.length };
            }

            const itemIds = Array.isArray(args.item_ids) ? args.item_ids.map(String) : [];
            const summary = typeof args.summary === 'string' ? args.summary : undefined;
            let messages: ProcessableMessage[];

            if (preset === 'printable') {
                messages = buildPrintableSurfaceMessages(surfaceId, title, String(args.format || 'compact'), itemIds);
            } else if (preset === 'payments') {
                if (!FINANCE_ROLES.has(ctx.role)) {
                    return { ok: false, error: 'Payments surfaces require finance role access.' };
                }
                messages = buildPaymentsSurfaceMessages(surfaceId, title, {
                    vendor: typeof args.vendor === 'string' ? args.vendor : undefined,
                    itemIds,
                    summary,
                });
            } else if (preset === 'shipment') {
                if (!LOGISTICS_ROLES.has(ctx.role)) {
                    return { ok: false, error: 'Shipment surfaces require Admin or Developer access.' };
                }
                messages = buildShipmentSurfaceMessages(surfaceId, title, {
                    truckId: typeof args.truck_id === 'string' ? args.truck_id : undefined,
                    crateId: typeof args.crate_id === 'string' ? args.crate_id : undefined,
                    summary,
                });
            } else if (preset === 'overview') {
                const inv = (ctx.store.get(inventoryAtom) || []) as any[];
                const vis = ctx.store.get(visibleWorkbooksAtom) as any;
                const staged = (ctx.store.get(homePrintStagedIdsAtom) || []) as string[];
                const vendorCounts = new Map<string, number>();
                let totalUnits = 0;
                for (const row of inv) {
                    const d = row?.data || row;
                    totalUnits += Number(d?.quantity || 1);
                    const v = String(d?.item_id || '').split('-')[0].toUpperCase();
                    if (v && !NON_VENDOR_CODES.has(v)) {
                        vendorCounts.set(v, (vendorCounts.get(v) || 0) + 1);
                    }
                }
                const topVendors = Array.from(vendorCounts.entries())
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 8)
                    .map(([code, count]) => ({
                        code,
                        name: (vendors as Record<string, { name: string }>)[code]?.name || code,
                        count,
                    }));
                messages = buildWelcomeOverviewMessages(
                    {
                        totalItems: inv.length,
                        totalUnits,
                        vendorCount: vendorCounts.size,
                        season: vis?.v826 ? '826' : vis?.v825 ? '825' : '326',
                        stagedPrintCount: staged.length,
                    },
                    topVendors,
                    ctx.role
                );
                pushA2uiBatch(ctx.store, 'home-overview', tr('Overview'), 'agent', messages);
                return { ok: true, surfaceId: 'home-overview', title: tr('Overview') };
            } else {
                messages = buildInventoryResultMessages(surfaceId, title, itemIds, summary);
            }

            pushA2uiBatch(ctx.store, surfaceId, title, 'agent', messages);
            return { ok: true, surfaceId, title, itemCount: itemIds.length };
        },

        create_printable_job: async (args) => {
            const format = String(args.format || 'compact');
            const rawIds = Array.isArray(args.item_ids) ? args.item_ids.map(String).filter(Boolean) : [];
            const title = String(args.title || `${format} Print Job`);
            ctx.store.set(homePrintStagedIdsAtom, rawIds);
            ctx.store.set(homePrintFormatAtom, format);

            const surfaceId = `print-${Date.now().toString(36)}`;
            const messages = buildPrintableSurfaceMessages(surfaceId, title, format, rawIds);
            pushA2uiBatch(ctx.store, surfaceId, title, 'tool', messages);
            if (ctx.getActiveView() === 'welcome') {
                ctx.store.set(homeActiveStageAtom, 'print');
            }
            return { ok: true, format, count: rawIds.length, title, surfaceId };
        },

        deploy_payments_artifact: async (args) => {
            if (!FINANCE_ROLES.has(ctx.role)) {
                return { ok: false, error: 'not allowed' };
            }
            const title = String(args.title || tr('Payments Ledger'));
            const vendor = typeof args.vendor === 'string' ? args.vendor : undefined;
            const paymentIds = Array.isArray(args.payment_ids) ? args.payment_ids.map(String) : undefined;
            const itemIds = Array.isArray(args.item_ids) ? args.item_ids.map(String) : undefined;
            const summary = typeof args.summary === 'string' ? args.summary : undefined;

            ctx.store.set(paymentsArtifactConfigAtom, {
                isOpen: true,
                vendor,
                paymentIds,
                itemIds,
                title,
            });

            const surfaceId = `pay-${Date.now().toString(36)}`;
            const messages = buildPaymentsSurfaceMessages(surfaceId, title, { vendor, paymentIds, itemIds, summary });
            pushA2uiBatch(ctx.store, surfaceId, title, 'tool', messages);
            return { action: 'DEPLOY_PAYMENTS', ok: true, vendor, paymentIds, itemIds, title };
        },

        deploy_crates_artifact: async (args) => {
            if (!LOGISTICS_ROLES.has(ctx.role)) {
                return { ok: false, error: 'not allowed' };
            }
            const title = String(args.title || tr('Shipment Manifest'));
            const truckId = typeof args.truck_id === 'string' ? args.truck_id : undefined;
            const crateId = typeof args.crate_id === 'string' ? args.crate_id : undefined;
            const status = typeof args.status === 'string' ? args.status : undefined;
            const summary = typeof args.summary === 'string' ? args.summary : undefined;

            if (truckId) {
                ctx.store.set(sentTruckIdAtom, truckId);
            }

            const surfaceId = `ship-${Date.now().toString(36)}`;
            const messages = buildShipmentSurfaceMessages(surfaceId, title, { truckId, crateId, status, summary });
            pushA2uiBatch(ctx.store, surfaceId, title, 'tool', messages);
            return { action: 'DEPLOY_CRATES', ok: true, truck_id: truckId, crate_id: crateId, title };
        },
    };

    return {
        source: 'a2ui',
        definitions: [...homeA2uiToolDefinitions] as unknown[],
        handlers,
        risk: homeA2uiToolRisk,
    };
}
