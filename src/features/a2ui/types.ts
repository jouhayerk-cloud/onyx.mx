export type OnyxA2uiAction =
    | { type: 'inspect_item'; itemId: string }
    | { type: 'inspect_items'; itemIds: string[]; title?: string }
    | { type: 'stage_print'; itemIds: string[]; format?: string; title?: string }
    | { type: 'run_export'; format: string; itemIds: string[]; title?: string }
    | { type: 'filter_vendor'; vendor: string }
    | { type: 'filter_search'; query: string }
    | { type: 'navigate_view'; view: string }
    | { type: 'open_payments'; vendor?: string; paymentIds?: string[]; itemIds?: string[]; title?: string }
    | { type: 'open_crates'; truckId?: string; crateId?: string }
    | { type: 'open_public_tag'; tagId: string }
    | { type: 'send_prompt'; prompt: string };

export interface A2uiSurfaceMeta {
    surfaceId: string;
    title: string;
    createdAt: number;
    source: 'agent' | 'system' | 'tool';
    pinned?: boolean;
}

export interface A2uiWireLogEntry {
    id: string;
    timestamp: number;
    direction: 'in' | 'out';
    surfaceId?: string;
    summary: string;
    payload: unknown;
}
