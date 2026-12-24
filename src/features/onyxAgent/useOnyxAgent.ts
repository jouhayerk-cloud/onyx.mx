import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import {
    userAtom,
    languageAtom,
    activeViewAtom,
    inventoryAtom,
    inventoryArtifactConfigAtom,
    paymentsArtifactConfigAtom,
    sentTruckIdAtom,
} from '../../lib/atoms';
import type { InventoryItem } from '../../lib/Types';
import {
    a2uiPendingBatchesAtom,
    buildInventoryResultMessages,
    buildPaymentsSurfaceMessages,
    buildShipmentSurfaceMessages,
} from '../a2ui/a2uiEngine';
import {
    homeActiveStageAtom,
    homeInspectedIdsAtom,
    homeInspectedTitleAtom,
} from '../home/homeState';
import { getGeminiKey } from '../../lib/ai/keys';
import { requestGeminiKey } from '../../lib/ai/keyPrompt';
import { supabase } from '../../lib/supabase';
import { onyxToolDefinitions, onyxToolHandlers } from '../onyx/onyxTools';
import { mergeToolPacks } from './tools/mergeToolPacks';
import { 
    onyxAgentPhaseAtom, 
    onyxAgentActivityAtom, 
    pushActivity, 
    type AgentPhase,
    type AgentActivityKind
} from './agentState';
import { tr, trf } from '../../lib/i18n';
import { onyxAgentMessagesAtom, onyxAgentHistoryOwnerAtom, saveHistory, clearHistory, archiveChatAtom } from './agentHistory';
import { getRoute, type Route } from '../../lib/ai/routing';
import { getProviderConfig, hasProviderKey } from '../../lib/ai/providerKeys';
import { getProvider, isColibriAvailable } from '../../lib/ai/providers';
import { stripBrokenToolCalls } from '../../lib/ai/providers/companion';
import { brokenCallMark } from '../../lib/ai/providers/colibri';
import type { AiProviderImpl, ChatResult, ChatToolCall, ChatToolDef, ChatTurn, ProviderConfig } from '../../lib/ai/providers/types';
import { aiErrorMessage, classifyGeminiChatError } from '../../lib/ai/errors';
import { GEMINI_CHAT_FALLBACK_CHAIN } from '../../lib/ai/models';

export type Message = { 
    id: string; 
    role: 'user' | 'model' | 'tool'; 
    text: string; 
    t: number; 
    toolName?: string; 
    toolCallId?: string; 
    result?: unknown; 
};
export type PendingConfirm = { id: string; tool: string; args: Record<string, unknown>; summary: string; risk?: string; detail?: string };

export interface AgentToolPack {
    source: 'onyx' | 'app' | 'island' | 'print' | 'a2ui' | 'robot-direct' | 'robot-mcp';
    definitions: unknown[];
    handlers: Record<string, (args: Record<string, unknown>) => Promise<unknown>>;
    risk: Record<string, 'read' | 'navigate' | 'robot' | 'write'>;
    confirm?: Record<string, boolean>;
    describe?: (name: string, args: Record<string, unknown>) => string | undefined;
}

export interface OnyxAgentOptions {
    extraTools?: Array<Omit<AgentToolPack, 'source'> & { source?: AgentToolPack['source'] }>;
    systemPrompt?: string;
}

// ---- Non-Gemini chat route -------------------------------------------------------------------------
// The loop below reads Gemini-shaped responses and keeps its history as Gemini `contents`. For another provider these helpers
// convert the history to ChatTurn[] on the way out and the ChatResult back to a Gemini-shaped response on the way in.

const CHAT_TIMEOUT_MS = 180000;   // a local model (Ollama) can need a minute just to load and read the prompt

const COMPANION_STOP_WORDS = new Set([
    'which', 'what', 'where', 'when', 'who', 'how', 'many', 'much', 'pieces', 'piece', 'items', 'item',
    'have', 'has', 'show', 'find', 'list', 'with', 'without', 'from', 'that', 'this', 'these', 'those',
    'the', 'are', 'for', 'and', 'not', 'any', 'all', 'our', 'can', 'you', 'give', 'tell', 'some',
    'que', 'cual', 'cuales', 'piezas', 'pieza', 'articulos', 'tienen', 'tiene', 'muestra', 'busca',
    'con', 'sin', 'los', 'las', 'del', 'para', 'por', 'una', 'uno', 'hay', 'son', 'foto', 'fotos',
    'photo', 'photos', 'missing', 'today', 'hoy'
]);

const hasHttpUrl = (v: unknown): boolean => /https?:\/\//i.test(String(v ?? ''));

function itemHasPhoto(item: InventoryItem): boolean {
    const data = item.data as unknown as Record<string, unknown> | undefined;
    return (
        hasHttpUrl(item.imageUrl) ||
        hasHttpUrl(item.media_urls) ||
        hasHttpUrl(item.generated_image_urls) ||
        hasHttpUrl(data?.mediaUrls) ||
        hasHttpUrl(data?.media_urls) ||
        hasHttpUrl(data?.generated_image_urls)
    );
}

function companionItemTitle(item: InventoryItem): string {
    return String(item.short_description || item.description || item.label || 'Piece')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || 'Piece';
}

/** Single-line non-financial summary for on-device prompts (excludes barcodes, costs, vendor full names). */
function formatSafeCompanionItem(item: InventoryItem): string {
    const parts: string[] = [companionItemTitle(item)];
    if (item.color) parts.push(`color=${String(item.color).trim()}`);
    if (item.shape) parts.push(`shape=${String(item.shape).trim()}`);
    if (item.material) parts.push(`material=${String(item.material).trim()}`);
    if (item.status) parts.push(`status=${String(item.status).trim()}`);
    if (item.workbook) parts.push(`book=${String(item.workbook).trim()}`);
    parts.push(`qty=${Number(item.quantity) || 1}`);
    parts.push(`photo=${itemHasPhoto(item) ? 'yes' : 'no'}`);
    return `- ${parts.join(', ')}`;
}

interface CompanionGrounding {
    context: string;
    /** Shown when the model gives no usable answer. */
    answer: string;
    matchedIds: string[];
    title: string;
    disableTools: boolean;
}

function buildCompanionGrounding(query: string, items: readonly InventoryItem[]): CompanionGrounding | null {
    const active = items.filter((i) => !i.is_hidden);
    if (active.length === 0) return null;

    const trimmed = query.trim();
    const isPhotoQuery = /\b(no\s+photos?|without\s+photos?|missing\s+photos?|sin\s+fotos?|faltan?\s+fotos?)\b/i.test(trimmed);
    const isNavOrAction = /^\s*(open|go\s+to|navigate|switch\s+to|show\s+me\s+the\s+.*\s+view|clear\s+filters?|say\s+hello|abre|ir\s+a)\b/i.test(trimmed);
    if (isNavOrAction && !isPhotoQuery) return null;

    if (isPhotoQuery) {
        const missing = active.filter((i) => !itemHasPhoto(i));
        const lines = missing.slice(0, 15).map(formatSafeCompanionItem);
        const context = [
            `Total pieces without photo: ${missing.length} out of ${active.length}`,
            missing.length === 0
                ? 'Every active piece currently has a photo.'
                : lines.join('\n') + (missing.length > 15 ? `\n...and ${missing.length - 15} more.` : '')
        ].join('\n');
        return {
            context,
            answer: [
                trf('{n} of {total} pieces have no photo.', { n: missing.length, total: active.length }),
                ...missing.slice(0, 10).map((i) => `- ${companionItemTitle(i)}`)
            ].join('\n'),
            matchedIds: missing.slice(0, 24).map((i) => String(i.id ?? i.row)).filter(Boolean),
            title: tr('Pieces without photo'),
            disableTools: true
        };
    }

    const isSummaryQuery =
        /\b(summar(y|ise|ize)|resumen|how\s+many|cu[aá]nt[oa]s|total|overview)\b/i.test(trimmed) &&
        /\b(inventory|inventario|pieces?|items?|piezas?|art[ií]culos?|today|hoy|stock)\b/i.test(trimmed);
    if (isSummaryQuery) {
        const totalUnits = active.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);
        const missingCount = active.filter((i) => !itemHasPhoto(i)).length;
        const byStatus = new Map<string, number>();
        const byBook = new Map<string, number>();
        for (const i of active) {
            const st = String(i.status || 'Unspecified').trim() || 'Unspecified';
            byStatus.set(st, (byStatus.get(st) || 0) + 1);
            const bk = String(i.workbook || 'Other').trim() || 'Other';
            byBook.set(bk, (byBook.get(bk) || 0) + 1);
        }
        const topStatuses = [...byStatus.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}: ${v}`).join(', ');
        const topBooks = [...byBook.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k}: ${v}`).join(', ');
        return {
            context: [
                `Total active records: ${active.length}`,
                `Total units: ${totalUnits}`,
                `Pieces without photo: ${missingCount}`,
                `By status: ${topStatuses}`,
                `Top workbooks: ${topBooks}`
            ].join('\n'),
            answer: trf('{n} pieces, {units} units, {missing} without a photo.', { n: active.length, units: totalUnits, missing: missingCount }),
            matchedIds: [],
            title: tr('Inventory Summary'),
            disableTools: true
        };
    }

    if (/\b(payment|payments|pago|pagos|expense|expenses|gasto|gastos|truck|crate|shipment|envio|env[ií]o|robot)\b/i.test(trimmed)) {
        return null;
    }

    const tokens = trimmed
        .toLowerCase()
        .replace(/[^a-z0-9áéíóúüñ\s-]/gi, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !COMPANION_STOP_WORDS.has(t));
    if (tokens.length === 0) return null;

    const matches = active.filter((i) => {
        const hay = `${i.short_description || ''} ${i.description || ''} ${i.color || ''} ${i.shape || ''} ${i.material || ''} ${i.status || ''} ${i.workbook || ''}`.toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
    });
    if (matches.length === 0) return null;

    const lines = matches.slice(0, 12).map(formatSafeCompanionItem);
    return {
        context: [
            `Matched ${matches.length} piece(s) out of ${active.length}`,
            lines.join('\n') + (matches.length > 12 ? `\n...and ${matches.length - 12} more.` : '')
        ].join('\n'),
        answer: [
            trf('{n} of {total} pieces match.', { n: matches.length, total: active.length }),
            ...matches.slice(0, 10).map((i) => `- ${companionItemTitle(i)}`)
        ].join('\n'),
        matchedIds: matches.slice(0, 24).map((i) => String(i.id ?? i.row)).filter(Boolean),
        title: trimmed.slice(0, 48),
        disableTools: true
    };
}

interface GeminiPart {
    text?: string;
    functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
    functionResponse?: { name?: string; id?: string; response?: { content?: unknown } };
}
interface GeminiContent { role?: string; parts?: GeminiPart[] }

/** Gemini `contents` -> provider turns. Tool results pair with the preceding model turn's calls by order. */
export function geminiContentsToChatTurns(contents: readonly GeminiContent[]): ChatTurn[] {
    const turns: ChatTurn[] = [];
    let ordinal = 0;                         // 1-based position of each function call, for calls that come without an id
    let lastCalls: ChatToolCall[] = [];
    const joinText = (parts: readonly GeminiPart[]) => parts.filter(p => typeof p.text === 'string' && p.text).map(p => p.text).join('\n');

    for (const content of contents) {
        const parts = content?.parts ?? [];
        if (content?.role === 'model') {
            const toolCalls: ChatToolCall[] = [];
            for (const p of parts) {
                if (!p.functionCall) continue;
                ordinal++;
                toolCalls.push({ id: p.functionCall.id || `call_${ordinal}`, name: p.functionCall.name, args: p.functionCall.args ?? {} });
            }
            lastCalls = toolCalls;
            const text = joinText(parts);
            if (!text && toolCalls.length === 0) continue;
            const turn: ChatTurn = { role: 'assistant' };
            if (text) turn.text = text;
            if (toolCalls.length > 0) turn.toolCalls = toolCalls;
            turns.push(turn);
        } else if (content?.role === 'function') {
            let i = 0;
            for (const p of parts) {
                const fr = p.functionResponse;
                if (!fr) continue;
                const call = lastCalls[i++];
                turns.push({ role: 'tool', callId: call?.id ?? fr.id ?? `call_${++ordinal}`, name: fr.name || call?.name || '', result: fr.response?.content ?? null });
            }
        } else if (content?.role === 'user') {
            const text = joinText(parts);
            if (text) turns.push({ role: 'user', text });
        }
    }
    // a conversation has to open with the user (the 10-message window can cut it mid-exchange)
    while (turns.length > 0 && turns[0].role !== 'user') turns.shift();
    return turns;
}

/** Gemini function_declarations use upper-case schema types (OBJECT, STRING) in some packs; providers want JSON Schema. */
const lowerSchemaTypes = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(lowerSchemaTypes);
    if (node && typeof node === 'object') {
        return Object.fromEntries(Object.entries(node as Record<string, unknown>).map(
            ([k, v]) => [k, k === 'type' && typeof v === 'string' ? v.toLowerCase() : lowerSchemaTypes(v)]
        ));
    }
    return node;
};

export function geminiToolsToChatTools(defs: readonly unknown[]): ChatToolDef[] {
    const out: ChatToolDef[] = [];
    for (const d of defs) {
        const def = d as { name?: unknown; description?: unknown; parameters?: unknown };
        if (!def || typeof def.name !== 'string') continue;
        const tool: ChatToolDef = { name: def.name };
        if (typeof def.description === 'string') tool.description = def.description;
        if (def.parameters && typeof def.parameters === 'object') tool.parameters = lowerSchemaTypes(def.parameters) as object;
        out.push(tool);
    }
    return out;
}

/** ChatResult -> the response shape the agent loop already reads from Gemini. */
export function chatResultToGeminiResponse(res: ChatResult) {
    const parts: GeminiPart[] = [];
    if (res.text) parts.push({ text: res.text });
    for (const tc of res.toolCalls) {
        parts.push({ functionCall: { name: tc.name, args: tc.args ?? {}, ...(tc.id ? { id: tc.id } : {}) } });
    }
    return { candidates: [{ content: { role: 'model', parts } }] };
}

type ChatRouteSetup =
    | { ok: true; impl: AiProviderImpl; cfg: ProviderConfig }
    | { ok: false; message: string };

/** Provider, saved config and model for the agent chat, or the message to show when it cannot run. */
function resolveChatRoute(route: Route): ChatRouteSetup {
    const impl = getProvider(route.provider);
    if (!impl?.chat) return { ok: false, message: tr('This provider cannot run the agent chat') };
    if (!hasProviderKey(route.provider)) {
        if (route.provider === 'companion') {
            return { ok: false, message: tr('Onyx iOS Companion shell not detected') };
        }
        return { ok: false, message: tr('Set up the agent chat provider in Settings') };
    }
    const saved = getProviderConfig(route.provider);
    const model = route.provider === 'companion'
        ? (saved.model?.trim() || route.model?.trim() || 'auto')
        : (route.model || saved.model);
    if (!model) return { ok: false, message: tr('Pick a model for the agent chat in Settings') };
    return { ok: true, impl, cfg: { ...saved, model } };
}

export function useOnyxAgent(options: OnyxAgentOptions = {}) {
    const user = useAtomValue(userAtom);
    const appLanguage = useAtomValue(languageAtom);
    const userName = user?.name || 'Operator';
    
    const store = useStore();
    const setGlobalPhase = useSetAtom(onyxAgentPhaseAtom);
    const setActivity = useSetAtom(onyxAgentActivityAtom);
    const activity = useAtomValue(onyxAgentActivityAtom);
    const setInventoryArtifactConfig = useSetAtom(inventoryArtifactConfigAtom);
    const setPaymentsArtifactConfig = useSetAtom(paymentsArtifactConfigAtom);
    const setSentTruckId = useSetAtom(sentTruckIdAtom);
    
    // the conversation lives in an atom, so closing the drawer or compacting the island does not lose it
    const [messages, setMessages] = useAtom(onyxAgentMessagesAtom);
    const [historyOwner, setHistoryOwner] = useAtom(onyxAgentHistoryOwnerAtom);
    const userId = user?.id != null ? String(user.id) : null;
    const archiveChat = useSetAtom(archiveChatAtom);

    useEffect(() => {
        // another person logged in on this tab: start from an empty log
        if (userId && historyOwner !== userId) {
            if (historyOwner !== null || messages.length > 0) { setMessages([]); clearHistory(); }
            setHistoryOwner(userId);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId]);

    useEffect(() => {
        const h = setTimeout(() => saveHistory(userId, messages), 500);   // streaming rewrites the last message every few ms
        return () => clearTimeout(h);
    }, [messages, userId]);
    const [phase, setLocalPhase] = useState<AgentPhase>('idle');
    const [error, setError] = useState<string | null>(null);
    const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
    
    const abortControllerRef = useRef<AbortController | null>(null);
    const confirmResolverRef = useRef<((approved: boolean) => void) | null>(null);
    const pendingIdRef = useRef<string | null>(null);   // read by confirm() so a memoised caller never sees a stale pendingConfirm
    
    const setPhase = useCallback((p: AgentPhase) => {
        setLocalPhase(p);
        setGlobalPhase(p);
    }, [setGlobalPhase]);

    useEffect(() => {
        return () => {
            // unmount (navigation, StrictMode double mount): stop the run and never leave the global phase stuck on acting/speaking
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
                abortControllerRef.current = null;
            }
            if (confirmResolverRef.current) {
                confirmResolverRef.current(false);
                confirmResolverRef.current = null;
            }
            setGlobalPhase('idle');
        };
    }, [setGlobalPhase]);

    const { allDefinitions, allHandlers, allRisks, allConfirms, allDescribes } = useMemo(() => {
        const basePack: AgentToolPack = {
            source: 'onyx',
            definitions: onyxToolDefinitions,
            handlers: onyxToolHandlers,
            risk: Object.fromEntries(onyxToolDefinitions.map((d: any) => [d.name, 'read'] as const))
        };
        
        const packs: AgentToolPack[] = [basePack];
        if (options.extraTools) {
            for (const extra of options.extraTools) {
                packs.push({
                    source: extra.source || 'app',
                    definitions: extra.definitions,
                    handlers: extra.handlers,
                    risk: extra.risk,
                    confirm: extra.confirm,
                    describe: extra.describe
                });
            }
        }
        
        const merged = mergeToolPacks(packs);
        return { 
            allDefinitions: merged.definitions, 
            allHandlers: merged.handlers, 
            allRisks: merged.risk,
            allConfirms: merged.confirm,
            allDescribes: merged.describe
        };
    }, [options.extraTools]);

    const systemPrompt = useMemo(() => {
        const systemBase = `You are Onyx Intelligence, a sentient warehouse asset discovery engine. You are communicating with ${userName}. Respond in ${appLanguage === 'es' ? 'SPANISH' : 'ENGLISH'}.
TRANSLATION RULE: The core database is in English. If responding in Spanish, automatically translate item descriptions, categories, and details from the search results into natural Spanish for the user.
DOMAIN CONTEXT: Terms like 'Talan' (e.g., Green Talan) and 'Tehuacan' are common COLORS in the inventory database. If a user asks about these terms without specifying "color", treat them as color search parameters in your tool calls.
OPERATIONAL STATUSES: The database uses 'Production', 'Acquisition', 'Available', and 'Requested' for the inventory pipeline. Use these for operational discovery.
FINANCIAL STATUSES: 'PAID' items are typically those in Workbook 825 (v825) or with a pay_date. 'UNPAID' items are often those with status 'Requested' or 'Acquisition'. 
CRITICAL: Never tell the user 'PAID' or 'GREEN' are unrecognized. Instead, search using Workbook 825 or operational filters to find the relevant assets.
CRITICAL IDENTIFIER RULE: DO NOT read out 'book_barcode' (Tag IDs like DH3261HFNN) in your conversational text.
Instead, give a short, helpful verbal summary of what you found (e.g., "I've found two items from vendor GE, deploying the manifest for you now.") along with the artifact deployment.
Use Tag IDs ONLY in tool calls. 
When deploying artifacts via 'deploy_inventory_artifact', you MUST use the database 'id' field if available to ensure reliable manifest resolution. 
Real items (Fluorite) = 65. Deploy artifacts for all inventory lookups.
CRITICAL ACTION RULE: Never claim, narrate, or pretend to execute an action or tool in text (e.g. never write 'Executing search_in_app...'). You MUST call the real tool function directly. If you cannot execute a tool, state clearly that you could not run it.`;
        return options.systemPrompt ? `${systemBase}\n\n${options.systemPrompt}` : systemBase;
    }, [userName, appLanguage, options.systemPrompt]);

    // Compact prompt (<650 chars) so OnyxChatBridge.swift's 900-char base cap never drops these rules.
    // The app adds the tool-call format itself, only when tools are sent: naming it here made Apple's model invent calls.
    const companionSystemPrompt = useMemo(() => {
        return `You are Onyx Intelligence, a warehouse assistant for ${userName}. Reply in ${appLanguage === 'es' ? 'SPANISH' : 'ENGLISH'}.
STRICT RULES:
1. NEVER invent, guess, or fabricate item names, counts, vendors, prices, or JSON.
2. Answer ONLY using facts in [REAL WAREHOUSE DATA] or tool outputs. If 0 items match, say none were found.
3. Do NOT output raw JSON, code blocks, or fake status lines.
4. Never read out Tag IDs/barcodes in text.`;
    }, [userName, appLanguage]);

    const callGemini = async (apiKey: string, contents: any[], tools: any[], model: string, signal: AbortSignal) => {
        const payload = {
            contents,
            system_instruction: { parts: [{ text: systemPrompt }] },
            tools: tools.length > 0 ? [{ function_declarations: tools }] : undefined
        };
        
        if (import.meta.env.VITE_ONYX_AI_MODE === 'edge') {
            const res = await supabase.functions.invoke('onyx-ai', {
                body: { messages: payload, model }
            });
            if (signal.aborted) throw new Error('aborted');
            if (res.error) throw new Error(res.error.message || 'Edge Function Error');
            return res.data;
        } else {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify(payload),
                signal
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                const detail = errData.error?.message || res.statusText || 'Request failed';
                throw new Error(`HTTP ${res.status}: ${detail}`);
            }
            return await res.json();
        }
    };

    // Non-Gemini route: one model turn through the provider's chat(), returned in the Gemini shape the loop in send() reads.
    const callModel = async (
        impl: AiProviderImpl,
        cfg: ProviderConfig,
        contents: any[],
        tools: any[],
        signal: AbortSignal,
        overrideSystem?: string,
        overrideTools?: any[]
    ) => {
        const result = await impl.chat!(cfg, {
            system: overrideSystem ?? systemPrompt,
            turns: geminiContentsToChatTurns(contents),
            tools: geminiToolsToChatTools(overrideTools ?? tools),
            timeoutMs: CHAT_TIMEOUT_MS,
            maxTokens: 4096,
            signal
        });
        if (signal.aborted) throw new Error('aborted');
        return chatResultToGeminiResponse(result);
    };

    const stop = useCallback(() => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
        if (confirmResolverRef.current) {
            confirmResolverRef.current(false);
            confirmResolverRef.current = null;
            setPendingConfirm(null);
        }
        setPhase('idle');
    }, [setPhase]);

    const reset = useCallback(() => {
        stop();
        archiveChat(userId);
        setMessages([]);
        setError(null);
        clearHistory();
    }, [stop, archiveChat, userId]);

    const confirm = useCallback((id: string, approved: boolean) => {
        if (pendingIdRef.current === id && confirmResolverRef.current) {
            confirmResolverRef.current(approved);
            confirmResolverRef.current = null;
            pendingIdRef.current = null;
            setPendingConfirm(null);
        }
    }, []);

    const send = useCallback(async (text: string) => {
        const finalInput = text.trim();
        if (!finalInput) return;
        
        if (phase !== 'idle' && phase !== 'error') {
            console.warn("Onyx is currently processing another query.");
            return;
        }
        // a second send before React re-renders (double click) would still see phase 'idle': the abort controller marks a run in flight
        if (abortControllerRef.current && !abortControllerRef.current.signal.aborted) return;
        setError(null);

        // Gemini (the default) keeps its own caller and its own key; any other route goes through that provider's chat()
        const route = getRoute('chat');
        let effectiveViaGemini = route.provider === 'gemini';
        let fallbackNotice: string | null = null;
        let chatSetup = effectiveViaGemini ? null : resolveChatRoute(route);

        if (!effectiveViaGemini) {
            if (chatSetup && chatSetup.ok === false) {
                fallbackNotice = `${chatSetup.message}. ${tr('Falling back to Gemini for this turn.')}`;
                effectiveViaGemini = true;
            } else if (route.provider === 'colibri') {
                const isUp = await isColibriAvailable(chatSetup?.ok ? chatSetup.cfg.baseUrl : undefined);
                if (!isUp) {
                    fallbackNotice = `${tr('Colibrì is not running on this PC.')} ${tr('Falling back to Gemini for this turn.')}`;
                    effectiveViaGemini = true;
                }
            }
        }

        let apiKey = getGeminiKey();
        if (effectiveViaGemini && !apiKey && await requestGeminiKey()) apiKey = getGeminiKey();
        if (effectiveViaGemini && !apiKey) {
            setError(tr("Neural link credentials missing."));
            setPhase('error');
            setTimeout(() => setPhase('idle'), 4000);   // the message stays until the next send
            return;
        }

        const abortController = new AbortController();
        abortControllerRef.current = abortController;
        const signal = abortController.signal;

        setMessages(prev => {
            const next = [...prev, { id: Math.random().toString(36).slice(2), role: 'user' as const, text: finalInput, t: Date.now() }];
            return next;
        });
        
        setPhase('thinking');

        const currentMessages = [...messages, { id: 'temp', role: 'user' as const, text: finalInput, t: Date.now() }];
        const contents: any[] = currentMessages.slice(-10).filter(m => m.text.trim()).map(m => ({
            role: m.role === 'user' ? 'user' : 'model',
            parts: [{ text: m.text }]
        }));

        try {
            // route model first (user choice), then Settings Gemini model, then free-tier & paid Gemini fallback chain
            const savedGeminiModel = getProviderConfig('gemini').model?.trim() || undefined;
            const modelsToTry = Array.from(new Set([
                ...(route.model && route.provider === 'gemini' ? [route.model] : []),
                ...(savedGeminiModel ? [savedGeminiModel] : []),
                ...GEMINI_CHAT_FALLBACK_CHAIN,
            ]));
            let resp = null;
            let usedModel = "";

            const callGeminiWithFallback = async (contentsArg: any[], preferredModel?: string) => {
                if (!apiKey) {
                    throw new Error(tr("Neural link credentials missing."));
                }
                const chain = Array.from(new Set([
                    ...(preferredModel ? [preferredModel] : []),
                    ...modelsToTry,
                ]));
                const attemptErrors: string[] = [];
                for (const m of chain) {
                    try {
                        const result = await callGemini(apiKey, contentsArg, allDefinitions, m, signal);
                        usedModel = m;
                        return result;
                    } catch (e: any) {
                        if (e.message === 'aborted') throw e;
                        attemptErrors.push(e?.message || String(e));
                    }
                }
                throw new Error(classifyGeminiChatError(attemptErrors));
            };

            let activeCompanionTools: any[] | undefined;
            let grounding: CompanionGrounding | null = null;
            if (chatSetup?.ok && !effectiveViaGemini) {
                try {
                    if (route.provider === 'companion') {
                        grounding = buildCompanionGrounding(finalInput, store.get(inventoryAtom) || []);
                        let groundedContents = contents;
                        if (grounding) {
                            groundedContents = contents.map((c, idx) =>
                                idx === contents.length - 1
                                    ? {
                                        ...c,
                                        parts: [{
                                            text: `${finalInput}\n\n[REAL WAREHOUSE DATA — use ONLY these real records, do not invent others]\n${grounding.context}`
                                        }]
                                    }
                                    : c
                            );
                            activeCompanionTools = grounding.disableTools ? [] : allDefinitions;
                            if (grounding.matchedIds.length > 0 && store.get(activeViewAtom) === 'welcome') {
                                const surfaceId = `local-${Date.now().toString(36)}`;
                                const msgs = buildInventoryResultMessages(
                                    surfaceId,
                                    grounding.title,
                                    grounding.matchedIds
                                );
                                store.set(a2uiPendingBatchesAtom, (prev) => [
                                    ...prev,
                                    { id: `batch-${Date.now()}`, meta: { surfaceId, title: grounding.title, createdAt: Date.now(), source: 'tool' }, messages: msgs },
                                ]);
                            }
                        } else {
                            activeCompanionTools = allDefinitions;
                        }
                        resp = await callModel(chatSetup.impl, chatSetup.cfg, groundedContents, allDefinitions, signal, companionSystemPrompt, activeCompanionTools);
                    } else {
                        resp = await callModel(chatSetup.impl, chatSetup.cfg, contents, allDefinitions, signal);
                    }
                } catch (e: any) {
                    if (signal.aborted) throw e;
                    const errMsg = aiErrorMessage(e);
                    if (route.provider === 'companion' && !apiKey) {
                        throw e;
                    }
                    console.warn(`[onyxAgent] ${route.provider} call failed, falling back to Gemini:`, e);
                    const providerLabel = chatSetup.impl.info?.label || route.provider;
                    fallbackNotice = `${providerLabel}: ${errMsg}. ${tr('Falling back to Gemini for this turn.')}`;
                    effectiveViaGemini = true;
                }
            }

            if (effectiveViaGemini && !resp) {
                if (!apiKey && await requestGeminiKey()) apiKey = getGeminiKey();
                resp = await callGeminiWithFallback(contents);
            }

            let iter = 0;
            let hasReprompted = false;
            const executedTools = new Set<string>();
            // name + arguments of every call this turn: a small local model can repeat the same call in a loop
            const seenCalls = new Set<string>();

            while (iter < 6 && !signal.aborted) {
                const parts = resp.candidates?.[0]?.content?.parts || [];
                const viaCompanion = route.provider === 'companion' && !effectiveViaGemini;
                // the records are already in the prompt and no tools were sent: any call here is made up
                const textOnly = viaCompanion && grounding?.disableTools === true;
                const calls = textOnly ? [] : parts.filter((p: any) => p.functionCall);
                const textParts = parts.filter((p: any) => typeof p.text === 'string' && p.text).map((p: any) => p.text);
                let modelText: string | undefined = textParts.length > 0 ? textParts.join('\n') : undefined;

                if (calls.length === 0 && modelText && !textOnly) {
                    const unexecutedTool = allDefinitions.find((d: any) =>
                        d?.name && (!executedTools.has(d.name) || modelText!.includes(brokenCallMark(d.name).trim())) && new RegExp(`\\b${d.name}\\b`).test(modelText!)
                    );

                    if (unexecutedTool) {
                        if (!hasReprompted) {
                            hasReprompted = true;
                            if (resp.candidates?.[0]?.content) {
                                contents.push(resp.candidates[0].content);
                            }
                            contents.push({
                                role: 'user',
                                parts: [{
                                    text: `You mentioned '${(unexecutedTool as any).name}' without calling it. Do not narrate tool calls. You must invoke the tool as a function call. Tool schema:\n${JSON.stringify(unexecutedTool)}`
                                }]
                            });
                            setPhase('thinking');
                            resp = chatSetup?.ok && !effectiveViaGemini
                                ? await callModel(
                                    chatSetup.impl,
                                    chatSetup.cfg,
                                    contents,
                                    allDefinitions,
                                    signal,
                                    route.provider === 'companion' ? companionSystemPrompt : undefined,
                                    route.provider === 'companion' ? activeCompanionTools : undefined
                                )
                                : await callGeminiWithFallback(contents, usedModel || undefined);
                            continue;
                        } else {
                            modelText = tr("I could not run that.");
                        }
                    }
                }

                const brokenCall = !effectiveViaGemini && ['companion', 'colibri', 'compat', 'openai'].includes(route.provider)
                    && !!modelText?.includes('<tool_call>');
                if (brokenCall) {
                    modelText = stripBrokenToolCalls(modelText!);
                    // "Opening them now." alone would claim something that never ran
                    if (modelText && calls.length === 0 && !textOnly && executedTools.size === 0) modelText += `\n\n${tr('I could not run that.')}`;
                }
                if (!modelText && calls.length === 0 && (viaCompanion || brokenCall)) {
                    modelText = grounding?.answer
                        || (executedTools.size > 0 ? tr('The tool ran, but the model gave no answer.') : tr('I could not run that.'));
                }

                // Small local models can emit hallucinated JSON/items alongside a tool call; show text only on final turns.
                const suppressPreToolText = calls.length > 0 && !effectiveViaGemini && (route.provider === 'companion' || route.provider === 'colibri');

                if (fallbackNotice && (!suppressPreToolText && (modelText || calls.length === 0))) {
                    modelText = modelText ? `${fallbackNotice}\n\n${modelText}` : fallbackNotice;
                    fallbackNotice = null;
                }

                if (modelText && !suppressPreToolText) {
                    setPhase('speaking');
                    const msgId = Math.random().toString(36).slice(2);
                    setMessages(prev => [...prev, { id: msgId, role: 'model', text: '', t: Date.now() }]);
                    
                    const maxChunks = Math.floor(4000 / 24);
                    const chunkSize = Math.max(1, Math.ceil(modelText.length / maxChunks));
                    let currentIndex = 0;
                    
                    await new Promise<void>(resolve => {
                        const timer = setInterval(() => {
                            if (signal.aborted) {
                                clearInterval(timer);
                                resolve();
                                return;
                            }
                            currentIndex += chunkSize;
                            if (currentIndex >= modelText.length) {
                                currentIndex = modelText.length;
                                clearInterval(timer);
                            }
                            const currentSlice = modelText.substring(0, currentIndex);
                            setMessages(prev => prev.map(m => m.id === msgId ? { ...m, text: currentSlice } : m));
                            if (currentIndex === modelText.length) resolve();
                        }, 24);
                    });
                }

                if (calls.length === 0) {
                    if (!modelText && !effectiveViaGemini) throw new Error(tr('The model returned an empty answer'));
                    setPhase('idle');
                    break;
                }

                contents.push(resp.candidates[0].content);
                if (signal.aborted) break;

                const resps = [];
                for (const c of calls) {
                    if (signal.aborted) break;   // Stop pressed: do not run the remaining queued tool calls
                    setPhase('thinking');
                    const callKey = `${c.functionCall.name}:${JSON.stringify(c.functionCall.args ?? {})}`;
                    if (seenCalls.has(callKey)) {
                        // Same tool with the same arguments again: answer it without running it
                        resps.push({
                            functionResponse: {
                                name: c.functionCall.name,
                                ...(c.functionCall.id ? { id: c.functionCall.id } : {}),
                                response: { content: { ok: false, error: 'Already called with these arguments. Answer from the earlier result, or say this data is not available.' } }
                            }
                        });
                        continue;
                    }
                    seenCalls.add(callKey);
                    executedTools.add(c.functionCall.name);
                    const risk = allRisks[c.functionCall.name] || 'read';
                    const needsConfirm = risk === 'write' || allConfirms[c.functionCall.name] === true;
                    let result;
                    
                    if (needsConfirm) {
                        const approved = await new Promise<boolean>(resolve => {
                            const pendingId = Math.random().toString(36).slice(2);
                            const describer = allDescribes[c.functionCall.name];
                            const detail = describer ? describer(c.functionCall.name, c.functionCall.args) : undefined;
                            
                            setPendingConfirm({
                                id: pendingId,
                                tool: c.functionCall.name,
                                args: c.functionCall.args,
                                summary: detail || trf('{name} requires confirmation', { name: c.functionCall.name }),
                                risk: risk,
                                detail: detail
                            });
                            confirmResolverRef.current = resolve;
                            pendingIdRef.current = pendingId;
                        });
                        if (signal.aborted) break;
                        
                        if (!approved) {
                            result = { ok: false, error: 'declined by user' };
                            pushActivity(setActivity, {
                                kind: 'tool',
                                label: `Declined ${c.functionCall.name}`,
                                ok: false
                            });
                            resps.push({
                                functionResponse: {
                                    name: c.functionCall.name,
                                    ...(c.functionCall.id ? { id: c.functionCall.id } : {}),
                                    response: { content: result }
                                }
                            });
                            setMessages(prev => [...prev, {
                                id: Math.random().toString(36).slice(2),
                                role: 'tool',
                                text: JSON.stringify(result),
                                t: Date.now(),
                                toolName: c.functionCall.name,
                                toolCallId: c.functionCall.id,
                                result
                            }]);
                            continue;
                        }
                    }

                    try {
                        const handler = allHandlers[c.functionCall.name];
                        if (!handler) throw new Error(`Tool ${c.functionCall.name} not found`);
                        
                        let timer: ReturnType<typeof setTimeout> | undefined;
                        try {
                            result = await Promise.race([
                                handler(c.functionCall.args),
                                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 15000); })
                            ]);
                        } finally {
                            if (timer) clearTimeout(timer);   // do not leave a 15 s timer behind every tool call
                        }
                        
                        const risk = allRisks[c.functionCall.name] || 'read';
                        const kind = (risk === 'navigate' || risk === 'robot' || risk === 'write') ? risk : 'tool';
                        const summaryArgs = JSON.stringify(c.functionCall.args).substring(0, 30);
                        
                        pushActivity(setActivity, {
                            kind: kind as AgentActivityKind,
                            label: `${c.functionCall.name}(${summaryArgs})`,
                            ok: true
                        });
                    } catch (e: any) {
                        result = { ok: false, error: e.message };
                        pushActivity(setActivity, {
                            kind: 'error',
                            label: `${c.functionCall.name} failed`,
                            ok: false
                        });
                    }

                    if (
                        c.functionCall.name === 'deploy_inventory_artifact' ||
                        (result && typeof result === 'object' && ((result as any).action === 'DEPLOY_INVENTORY' || (result as any).artifactType === 'inventory'))
                    ) {
                        const rawIds = (result as any)?.ids || (result as any)?.item_ids || (result as any)?.itemIds || (c.functionCall.args as any)?.item_ids || (c.functionCall.args as any)?.itemIds;
                        const itemIds: (string | number)[] = Array.isArray(rawIds) ? rawIds : (rawIds != null ? [rawIds] : []);
                        const title = (result as any)?.title || (c.functionCall.args as any)?.title || tr('Inventory Artifact');
                        const rawViewMode = (result as any)?.viewMode || (c.functionCall.args as any)?.viewMode;
                        const viewMode = (rawViewMode === 'sidebar' || rawViewMode === 'embedded') ? rawViewMode : 'modal';
                        const isOnHome = store.get(activeViewAtom) === 'welcome';

                        if (isOnHome && viewMode !== 'sidebar') {
                            const strIds = itemIds.map(String).filter(Boolean);
                            store.set(homeInspectedIdsAtom, strIds);
                            store.set(homeInspectedTitleAtom, title);
                            const surfaceId = `inv-${Date.now().toString(36)}`;
                            const msgs = buildInventoryResultMessages(surfaceId, title, strIds);
                            store.set(a2uiPendingBatchesAtom, (prev) => [
                                ...prev,
                                { id: `batch-${Date.now()}`, meta: { surfaceId, title, createdAt: Date.now(), source: 'tool' }, messages: msgs },
                            ]);
                            store.set(homeActiveStageAtom, 'canvas');
                        } else {
                            setInventoryArtifactConfig({
                                isOpen: true,
                                itemIds,
                                title,
                                viewMode,
                                displayMode: 'gallery'
                            });
                        }

                        if (typeof window !== 'undefined') {
                            window.dispatchEvent(new CustomEvent('onyx:artifact-deployed', {
                                detail: { itemIds, title, viewMode }
                            }));
                        }
                    } else if (
                        c.functionCall.name === 'search_inventory' &&
                        store.get(activeViewAtom) === 'welcome' &&
                        result && typeof result === 'object' && Array.isArray((result as any).items) && (result as any).items.length > 0
                    ) {
                        const matchedIds = (result as any).items
                            .slice(0, 24)
                            .map((it: any) => String(it.id || it.tag_id || ''))
                            .filter(Boolean);
                        if (matchedIds.length > 0) {
                            const queryLabel = String((c.functionCall.args as any)?.query || (c.functionCall.args as any)?.vendor || tr('Search Results'));
                            const surfaceId = `search-${Date.now().toString(36)}`;
                            const msgs = buildInventoryResultMessages(
                                surfaceId,
                                queryLabel,
                                matchedIds,
                                `${(result as any).total_records ?? matchedIds.length} records · ${(result as any).total_quantity ?? ''} units`
                            );
                            store.set(a2uiPendingBatchesAtom, (prev) => [
                                ...prev,
                                { id: `batch-${Date.now()}`, meta: { surfaceId, title: queryLabel, createdAt: Date.now(), source: 'tool' }, messages: msgs },
                            ]);
                        }
                    } else if (
                        result && typeof result === 'object' && (result as any).action === 'DEPLOY_PAYMENTS'
                    ) {
                        const r = result as any;
                        setPaymentsArtifactConfig({
                            isOpen: true,
                            vendor: r.vendor,
                            destination: r.destination,
                            paymentIds: r.paymentIds,
                            itemIds: r.itemIds,
                            title: r.title || tr('Payments Ledger'),
                        });
                        if (store.get(activeViewAtom) === 'welcome' && c.functionCall.name !== 'deploy_payments_artifact') {
                            const surfaceId = `pay-${Date.now().toString(36)}`;
                            const msgs = buildPaymentsSurfaceMessages(surfaceId, r.title || tr('Payments Ledger'), {
                                vendor: r.vendor,
                                paymentIds: r.paymentIds,
                                itemIds: r.itemIds,
                            });
                            store.set(a2uiPendingBatchesAtom, (prev) => [
                                ...prev,
                                { id: `batch-${Date.now()}`, meta: { surfaceId, title: r.title || tr('Payments Ledger'), createdAt: Date.now(), source: 'tool' }, messages: msgs },
                            ]);
                        }
                    } else if (
                        result && typeof result === 'object' && (result as any).action === 'DEPLOY_CRATES'
                    ) {
                        const r = result as any;
                        if (r.truck_id) setSentTruckId(String(r.truck_id));
                        if (store.get(activeViewAtom) === 'welcome' && c.functionCall.name !== 'deploy_crates_artifact') {
                            const surfaceId = `ship-${Date.now().toString(36)}`;
                            const msgs = buildShipmentSurfaceMessages(surfaceId, r.title || tr('Shipment Manifest'), {
                                truckId: r.truck_id,
                                crateId: r.crate_id,
                            });
                            store.set(a2uiPendingBatchesAtom, (prev) => [
                                ...prev,
                                { id: `batch-${Date.now()}`, meta: { surfaceId, title: r.title || tr('Shipment Manifest'), createdAt: Date.now(), source: 'tool' }, messages: msgs },
                            ]);
                        }
                    }

                    resps.push({
                        functionResponse: {
                            name: c.functionCall.name,
                            ...(c.functionCall.id ? { id: c.functionCall.id } : {}),
                            response: { content: result }
                        }
                    });

                    const stringifiedResult = typeof result === 'string' ? result : JSON.stringify(result);
                    setMessages(prev => [...prev, {
                        id: Math.random().toString(36).slice(2),
                        role: 'tool',
                        text: stringifiedResult,
                        t: Date.now(),
                        toolName: c.functionCall.name,
                        toolCallId: c.functionCall.id,
                        result
                    }]);
                }
                
                contents.push({ role: 'function', parts: resps });
                
                if (!signal.aborted) {
                    setPhase('thinking');
                    if (chatSetup?.ok && !effectiveViaGemini) {
                        try {
                            resp = await callModel(
                                chatSetup.impl,
                                chatSetup.cfg,
                                contents,
                                allDefinitions,
                                signal,
                                route.provider === 'companion' ? companionSystemPrompt : undefined,
                                route.provider === 'companion' ? activeCompanionTools : undefined
                            );
                        } catch (e: any) {
                            if (signal.aborted) throw e;
                            const errMsg = aiErrorMessage(e);
                            if (route.provider === 'companion' && !apiKey) {
                                throw e;
                            }
                            console.warn(`[onyxAgent] ${route.provider} mid-turn call failed, falling back to Gemini:`, e);
                            const providerLabel = chatSetup.impl.info?.label || route.provider;
                            fallbackNotice = `${providerLabel}: ${errMsg}. ${tr('Falling back to Gemini for this turn.')}`;
                            effectiveViaGemini = true;
                            if (!apiKey && await requestGeminiKey()) apiKey = getGeminiKey();
                            resp = await callGeminiWithFallback(contents, usedModel || undefined);
                        }
                    } else {
                        resp = await callGeminiWithFallback(contents, usedModel || undefined);
                    }
                }
                iter++;
                
                if (iter >= 6 && !signal.aborted) {
                    setPhase('idle');
                }
            }
        } catch (e: any) {
            if (signal.aborted) return;
            const safeError = !effectiveViaGemini
                ? aiErrorMessage(e)
                : classifyGeminiChatError([e?.message || '']);
            setError(safeError);
            setPhase('error');
            setTimeout(() => setPhase('idle'), 4000);   // the message stays until the next send
        } finally {
            if (abortControllerRef.current === abortController) abortControllerRef.current = null;
        }
    }, [phase, messages, allDefinitions, allHandlers, allRisks, systemPrompt, setPhase, setActivity]);

    return {
        messages,
        send,
        phase,
        busy: phase !== 'idle' && phase !== 'error',
        error,
        activity,
        pendingConfirm,
        confirm,
        reset,
        stop
    };
}
