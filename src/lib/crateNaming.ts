import { findInventoryByRow } from './inventoryIndex';

export const CRATE_826_CUTOFF_ISO = '2026-10-01T00:00:00.000Z';
export const CRATE_826_CUTOFF_MS = Date.UTC(2026, 9, 1, 0, 0, 0);

export type CrateEraFilter = '826' | 'all' | 'pre826';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export interface CrateSummaryMeta {
    bruteWeight?: number;
    crateIndex?: number;
    cleanSummary: string;
}

const BW_TOKEN_RE = /\[BW:(\d+(?:\.\d+)?)\]/i;
const BW_STRIP_RE = /\[BW:\d*(?:\.\d+)?\]/gi;
const IDX_TOKEN_RE = /\[IDX:(\d+)\]/i;
const IDX_STRIP_RE = /\[IDX:\d+\]/gi;

export function parseCrateSummaryMeta(
    contentsSummary?: string | null,
    fallbackBruteKg?: number | null
): CrateSummaryMeta {
    const raw = String(contentsSummary || '');
    const bwMatch = raw.match(BW_TOKEN_RE);
    const parsedBw = bwMatch ? parseFloat(bwMatch[1]) : NaN;
    const fbBw = typeof fallbackBruteKg === 'number' ? fallbackBruteKg : parseFloat(String(fallbackBruteKg ?? ''));
    const bruteWeight = Number.isFinite(parsedBw) && parsedBw > 0
        ? parsedBw
        : (Number.isFinite(fbBw) && fbBw > 0 ? fbBw : undefined);

    const idxMatch = raw.match(IDX_TOKEN_RE);
    const parsedIdx = idxMatch ? parseInt(idxMatch[1], 10) : NaN;
    const crateIndex = Number.isInteger(parsedIdx) && parsedIdx >= 1 ? parsedIdx : undefined;

    const cleanSummary = raw
        .replace(BW_STRIP_RE, '')
        .replace(IDX_STRIP_RE, '')
        .replace(/\s{2,}/g, ' ')
        .trim();

    return { bruteWeight, crateIndex, cleanSummary };
}

export function serializeCrateSummaryMeta(opts: {
    cleanSummary?: string | null;
    bruteWeight?: number | null;
    crateIndex?: number | null;
}): string {
    const base = String(opts.cleanSummary || '')
        .replace(BW_STRIP_RE, '')
        .replace(IDX_STRIP_RE, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    const parts: string[] = [];
    if (base) parts.push(base);
    if (opts.bruteWeight != null && Number.isFinite(opts.bruteWeight) && opts.bruteWeight > 0) {
        const rounded = Math.round(opts.bruteWeight * 100) / 100;
        parts.push(`[BW:${rounded}]`);
    }
    if (opts.crateIndex != null && Number.isFinite(opts.crateIndex) && opts.crateIndex >= 1) {
        parts.push(`[IDX:${Math.floor(opts.crateIndex)}]`);
    }
    return parts.join(' ').trim();
}

export function parseCrateIndex(crate: { contents_summary?: string | null } | null | undefined): number | undefined {
    return parseCrateSummaryMeta(crate?.contents_summary).crateIndex;
}

export function parseCrateBruteWeight(
    crate: { contents_summary?: string | null; brute_weight_kg?: number | null } | null | undefined
): number | undefined {
    return parseCrateSummaryMeta(crate?.contents_summary, crate?.brute_weight_kg).bruteWeight;
}

export interface DynamicCrateIdComponents {
    date: string;          // e.g. "Dec26" (empty string for Empty crates)
    vendors: string[];     // e.g. ["EM"]
    sequence: string;      // e.g. "1-826" for 826 era, "2" for pre-10/2026 legacy, short id for Empty
    seqNumber: number;     // 1-based sequence within era + vendor combination (0 for Empty)
    is826: boolean;        // true if packed on/after 2026-10-01
    isCustomIndex: boolean;// true if sequence explicitly overridden via [IDX:N]
    seasonTag: string;     // "826" if is826, "" otherwise
    formatted: string;     // e.g. "Dec26 EM1-826" (826) or "Jul26 AM2" (legacy) or short id (Empty)
}

export function getCratePackedTimeMs(crate: { updated_at?: string | null; date?: string | null } | null | undefined): number {
    const raw = crate?.updated_at || crate?.date;
    if (!raw) return 0;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : 0;
}

export function isCrate826(crate: { updated_at?: string | null; date?: string | null } | null | undefined): boolean {
    return getCratePackedTimeMs(crate) >= CRATE_826_CUTOFF_MS;
}

export function extractCrateVendors(crate: { inventory_ids?: string | null } | null | undefined, allInventory: any[]): string[] {
    if (!crate?.inventory_ids) return [];
    const vSet = new Set<string>();
    crate.inventory_ids.split(',').filter(Boolean).forEach(entry => {
        const [id] = entry.split(':');
        if (!id) return;
        const inv = findInventoryByRow(allInventory, id.trim());
        if (inv?.data) {
            const rawPrefix = (inv.data.vendor_id || inv.data.itemId || '').split('-')[0];
            if (rawPrefix) vSet.add(rawPrefix.toUpperCase());
        }
    });
    return Array.from(vSet).sort();
}

export function getDynamicCrateIdComponents(
    crate: any,
    allCrates: any[],
    allInventory: any[]
): DynamicCrateIdComponents {
    const shortId = String(crate?.id || '').slice(0, 8).toUpperCase();
    if (!crate?.inventory_ids || crate.status === 'Empty') {
        return {
            date: '',
            vendors: [],
            sequence: shortId,
            seqNumber: 0,
            is826: false,
            isCustomIndex: false,
            seasonTag: '',
            formatted: shortId
        };
    }

    const crateTimeMs = getCratePackedTimeMs(crate);
    const d = crateTimeMs > 0 ? new Date(crateTimeMs) : new Date();
    const date = `${MONTHS[d.getMonth()]}${String(d.getFullYear()).slice(-2)}`;
    const is826 = crateTimeMs >= CRATE_826_CUTOFF_MS;

    const vendors = extractCrateVendors(crate, allInventory);
    const vendorsStr = vendors.join('');

    // Partition numbering strictly by era (pre-10/2026 vs 826 on/after 10/2026) and vendor set
    // so 826 crates restart vendor numbering at 1 (e.g. Dec26 EM1-826).
    const matchingCrates = (allCrates || []).filter(c => {
        if (!c || c.status === 'Empty' || !c.inventory_ids) return false;
        if (isCrate826(c) !== is826) return false;
        return extractCrateVendors(c, allInventory).join('') === vendorsStr;
    });

    matchingCrates.sort((a, b) => {
        const tA = getCratePackedTimeMs(a);
        const tB = getCratePackedTimeMs(b);
        return tA === tB ? String(a.id).localeCompare(String(b.id)) : tA - tB;
    });

    const explicitIdx = parseCrateIndex(crate);
    let seqNumber = 1;
    let isCustomIndex = false;

    if (explicitIdx !== undefined) {
        seqNumber = explicitIdx;
        isCustomIndex = true;
    } else {
        const usedIndices = new Set<number>();
        for (const c of matchingCrates) {
            const cIdx = parseCrateIndex(c);
            if (cIdx !== undefined) usedIndices.add(cIdx);
        }
        let nextCandidate = 1;
        let foundSeq: number | null = null;
        for (const c of matchingCrates) {
            if (parseCrateIndex(c) !== undefined) continue;
            while (usedIndices.has(nextCandidate)) nextCandidate++;
            usedIndices.add(nextCandidate);
            if (c.id === crate.id) {
                foundSeq = nextCandidate;
                break;
            }
            nextCandidate++;
        }
        if (foundSeq !== null) {
            seqNumber = foundSeq;
        } else {
            while (usedIndices.has(nextCandidate)) nextCandidate++;
            seqNumber = nextCandidate;
        }
    }

    const seasonTag = is826 ? '826' : '';
    const sequence = is826 ? `${seqNumber}-826` : String(seqNumber);
    const formatted = `${date} ${vendorsStr}${sequence}`.trim();

    return {
        date,
        vendors,
        sequence,
        seqNumber,
        is826,
        isCustomIndex,
        seasonTag,
        formatted
    };
}

export function generateDynamicCrateId(crate: any, allCrates: any[], allInventory: any[]): string {
    return getDynamicCrateIdComponents(crate, allCrates, allInventory).formatted;
}

export function getSafeCrateFilename(crate: any, allCrates: any[], allInventory: any[]): string {
    return generateDynamicCrateId(crate, allCrates, allInventory).replace(/[^A-Z0-9_-]+/gi, '_');
}
