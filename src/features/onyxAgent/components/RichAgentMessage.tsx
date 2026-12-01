import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import { useSetAtom } from 'jotai';
import {
    inventoryArtifactConfigAtom,
    paymentsArtifactConfigAtom,
    sentTruckIdAtom,
} from '../../../lib/atoms';
import { vendors } from '../../../lib/consts';
import { tr } from '../../../lib/i18n';
import { LaserCutfileCard, type LaserCutfileCardProps } from './LaserCutfileCard';
import type { Message } from '../useOnyxAgent';
import {
    Package,
    Eye,
    CreditCard,
    Truck,
    Sparkles,
    Wrench,
    Printer,
} from 'lucide-react';

// Build vendor lookup from single source of truth (src/lib/consts.tsx)
const VENDOR_COLOR_MAP: Record<string, string> = (() => {
    const map: Record<string, string> = {};
    for (const [code, info] of Object.entries(vendors as Record<string, { name: string; color: string }>)) {
        map[code.toLowerCase()] = info.color;
        if (info.name) {
            map[info.name.toLowerCase()] = info.color;
            const firstWord = info.name.split(/\s+/)[0]?.toLowerCase();
            if (firstWord && firstWord.length >= 3 && !map[firstWord]) {
                map[firstWord] = info.color;
            }
        }
    }
    return map;
})();

const VENDOR_PATTERN = Object.keys(VENDOR_COLOR_MAP)
    .filter((k) => k.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

const TAG_REGEX = /\b(?:[A-Z]{2}\d{3,}[A-Z0-9]*|[A-Z]{2}-\d{1,5})\b/g;
const COMBINED_TOKEN_REGEX = VENDOR_PATTERN
    ? new RegExp(`(${TAG_REGEX.source}|\\b(?:${VENDOR_PATTERN})\\b)`, 'gi')
    : new RegExp(`(${TAG_REGEX.source})`, 'gi');

const clampNum = (raw: unknown, fallback: number, min: number, max: number): number => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : fallback;
};

function cutfileFromParsed(parsed: any): LaserCutfileCardProps {
    const dims = parsed.dimensionsMm && typeof parsed.dimensionsMm === 'object' ? parsed.dimensionsMm : parsed;
    const generator = String(parsed.generator || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
    const crateId = String(parsed.crateId || parsed.crate_id || '').replace(/[^A-Za-z0-9 _.-]/g, '').trim().slice(0, 40);
    return {
        crateId: crateId || 'Crate',
        dimensionsMm: {
            x: clampNum(dims.x, 600, 10, 5000),
            y: clampNum(dims.y, 600, 10, 5000),
            h: clampNum(dims.h, 400, 10, 5000),
        },
        materialThicknessMm: clampNum(parsed.materialThicknessMm ?? parsed.material_thickness_mm ?? parsed.thickness, 6, 0.5, 30),
        burnMm: clampNum(parsed.burnMm ?? parsed.burn_mm ?? parsed.burn, 0.1, 0.01, 2),
        generator: generator || 'UniversalBox',
        cliCommand: '',
    };
}

function extractCutfileFromText(text: string): { cleanText: string; cutfile?: LaserCutfileCardProps } {
    if (!text) return { cleanText: '' };
    const codeBlockRegex = /```(?:json|cutfile|boxes)?\s*([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = codeBlockRegex.exec(text)) !== null) {
        try {
            const parsed = JSON.parse(match[1].trim());
            if (parsed && typeof parsed === 'object' && (parsed.generator || parsed.dimensionsMm)) {
                return { cleanText: text.replace(match[0], '').trim(), cutfile: cutfileFromParsed(parsed) };
            }
        } catch {
            // ignore non-cutfile blocks
        }
    }
    return { cleanText: text };
}

export const ColorizedText: React.FC<{
    text: string;
    onTagClick?: (tagId: string) => void;
}> = ({ text, onTagClick }) => {
    const parts = useMemo(() => text.split(COMBINED_TOKEN_REGEX), [text]);
    return (
        <>
            {parts.map((part, idx) => {
                if (!part) return null;
                if (/^(?:[A-Z]{2}\d{3,}[A-Z0-9]*|[A-Z]{2}-\d{1,5})$/i.test(part)) {
                    const prefix = part.slice(0, 2).toLowerCase();
                    const color = VENDOR_COLOR_MAP[prefix] || 'var(--ui-accent-text, #38bdf8)';
                    return (
                        <button
                            key={idx}
                            type="button"
                            onClick={() => onTagClick?.(part.toUpperCase())}
                            className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded font-mono text-[11px] font-bold underline decoration-dashed underline-offset-2 cursor-pointer"
                            style={{
                                background: 'var(--ui-well, rgba(255,255,255,0.08))',
                                color,
                                border: '1px solid var(--ui-edge, rgba(255,255,255,0.12))',
                            }}
                            title={tr('Inspect item')}
                        >
                            {part.toUpperCase()}
                        </button>
                    );
                }
                const vendorColor = VENDOR_COLOR_MAP[part.toLowerCase()];
                if (vendorColor) {
                    const label = part.length <= 2 ? part.toUpperCase() : part;
                    return (
                        <span key={idx} style={{ color: vendorColor }} className="font-bold">
                            {label}
                        </span>
                    );
                }
                return <React.Fragment key={idx}>{part}</React.Fragment>;
            })}
        </>
    );
};

export interface RichAgentMessageProps {
    message: Message;
    onInspectTag?: (tagId: string) => void;
    onFocusA2uiSurface?: (surfaceId?: string) => void;
    onOpenPrintables?: () => void;
}

export const RichAgentMessage: React.FC<RichAgentMessageProps> = ({
    message,
    onInspectTag,
    onFocusA2uiSurface,
    onOpenPrintables,
}) => {
    const setInventoryArtifact = useSetAtom(inventoryArtifactConfigAtom);
    const setPaymentsArtifact = useSetAtom(paymentsArtifactConfigAtom);
    const setSentTruckId = useSetAtom(sentTruckIdAtom);

    const handleTagClick = (tagId: string) => {
        if (onInspectTag) {
            onInspectTag(tagId);
        } else {
            setInventoryArtifact({
                isOpen: true,
                itemIds: [tagId],
                title: tagId,
                viewMode: 'modal',
                displayMode: 'gallery',
            });
        }
    };

    if (message.role === 'tool') {
        const res = message.result as any;
        const name = message.toolName || '';

        if (name === 'generate_crate_cutfile' || (res && typeof res === 'object' && res.dimensionsMm && res.crateId)) {
            return <LaserCutfileCard {...cutfileFromParsed(res)} />;
        }

        if (name === 'deploy_inventory_artifact' || res?.action === 'DEPLOY_INVENTORY' || res?.artifactType === 'inventory') {
            const rawIds = res?.ids || res?.item_ids || res?.itemIds || [];
            const itemIds = (Array.isArray(rawIds) ? rawIds : [rawIds]).filter(Boolean);
            const title = res?.title || tr('Inventory Artifact');
            return (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-white/15 bg-white/5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                        <Package size={14} className="shrink-0 text-sky-400" />
                        <span className="font-semibold truncate">{title}</span>
                        <span className="opacity-60">({itemIds.length})</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            if (onInspectTag && itemIds.length > 0) {
                                onInspectTag(String(itemIds[0]));
                            } else {
                                setInventoryArtifact({ isOpen: true, itemIds, title, viewMode: 'modal', displayMode: 'gallery' });
                            }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 font-semibold cursor-pointer"
                    >
                        <Eye size={12} />
                        <span>{tr('Inspect')}</span>
                    </button>
                </div>
            );
        }

        if (name === 'deploy_payments_artifact' || res?.action === 'DEPLOY_PAYMENTS') {
            return (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-amber-400/25 bg-amber-500/10 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                        <CreditCard size={14} className="shrink-0 text-amber-400" />
                        <span className="font-semibold truncate">{res?.title || tr('Payments Ledger')}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setPaymentsArtifact({
                            isOpen: true,
                            vendor: res?.vendor,
                            paymentIds: res?.paymentIds,
                            itemIds: res?.itemIds,
                            title: res?.title || tr('Payments Ledger'),
                        })}
                        className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 font-semibold cursor-pointer"
                    >
                        {tr('Open')}
                    </button>
                </div>
            );
        }

        if (name === 'deploy_crates_artifact' || res?.action === 'DEPLOY_CRATES') {
            return (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-orange-400/25 bg-orange-500/10 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                        <Truck size={14} className="shrink-0 text-orange-400" />
                        <span className="font-semibold truncate">{res?.title || res?.truck_id || tr('Shipment Manifest')}</span>
                    </div>
                    {res?.truck_id && (
                        <button
                            type="button"
                            onClick={() => setSentTruckId(String(res.truck_id))}
                            className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 font-semibold cursor-pointer"
                        >
                            {tr('Open')}
                        </button>
                    )}
                </div>
            );
        }

        if (name === 'render_a2ui_surface' && res?.ok) {
            return (
                <button
                    type="button"
                    onClick={() => onFocusA2uiSurface?.(res?.surfaceId)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-sky-400/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                >
                    <Sparkles size={12} />
                    <span>{tr('Rendered A2UI Surface')}: {res?.title || res?.surfaceId}</span>
                </button>
            );
        }

        if (name === 'create_printable_job' && res?.ok) {
            return (
                <button
                    type="button"
                    onClick={() => onOpenPrintables?.()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-emerald-400/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                >
                    <Printer size={12} />
                    <span>{tr('Staged Print Job')}: {res?.format} ({res?.count || 0})</span>
                </button>
            );
        }

        return (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border border-white/10 bg-white/5 opacity-75">
                <Wrench size={11} />
                <span>{name || 'tool'}</span>
            </div>
        );
    }

    if (message.role === 'user') {
        return <div className="whitespace-pre-wrap break-words"><ColorizedText text={message.text} onTagClick={handleTagClick} /></div>;
    }

    const { cleanText, cutfile } = extractCutfileFromText(message.text || '');

    return (
        <div className="flex flex-col gap-2">
            {cleanText && (
                <div className="prose prose-invert prose-sm max-w-none break-words [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1">
                    <ReactMarkdown
                        components={{
                            p: ({ children }) => (
                                <p>
                                    {React.Children.map(children, (child) =>
                                        typeof child === 'string' ? <ColorizedText text={child} onTagClick={handleTagClick} /> : child
                                    )}
                                </p>
                            ),
                            li: ({ children }) => (
                                <li>
                                    {React.Children.map(children, (child) =>
                                        typeof child === 'string' ? <ColorizedText text={child} onTagClick={handleTagClick} /> : child
                                    )}
                                </li>
                            ),
                        }}
                    >
                        {cleanText}
                    </ReactMarkdown>
                </div>
            )}
            {cutfile && <LaserCutfileCard {...cutfile} />}
        </div>
    );
};
