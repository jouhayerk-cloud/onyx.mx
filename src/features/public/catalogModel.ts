// Pure helpers of the public catalog viewer. Check: node src/features/public/catalogModel.check.ts
import type { CatalogCard } from '../../lib/catalogContract';

/** Groups in order of first appearance: the server's item order is already the PDF Season Catalog order. */
export function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const k = key(item);
        const g = groups.get(k);
        if (g) g.push(item); else groups.set(k, [item]);
    }
    return [...groups];
}

/** The tag line split as drawFormattedTagCode (pdfExport.ts) draws it: regular, bold, regular. */
export function tagParts(tag: string, codeSuffix: string): [string, string, string] {
    let code = tag.trim();
    // A barcode that already ends in the AQ code ("...-XEF") loses it: the suffix repeats it.
    const tail = code.match(/^(.*\S)[- ]([A-Za-z]+)$/);
    if (tail && codeSuffix.endsWith(tail[2]) && /^[\d.]*$/.test(codeSuffix.slice(0, -tail[2].length))) code = tail[1].trim();
    const m = code.match(/^([A-Za-z]+-?\d{3}-?)(.*)$/) || code.match(/^([A-Za-z]+)(.*)$/);
    const [head, bold] = m ? [m[1], m[2]] : [code, ''];
    return [head, bold, codeSuffix ? (code ? '-' : '') + codeSuffix : ''];
}

/** "#RRGGBB" (or the ARGB "FFRRGGBB" form), else null. Colours go into inline styles, so nothing else passes. */
export const safeHex = (c: unknown): string | null => {
    const m = typeof c === 'string' ? c.trim().match(/^(?:#|#?[0-9a-f]{2})([0-9a-f]{6})$/i) : null;
    return m ? `#${m[1]}` : null;
};

/** An item's colour bar as one hard-stop gradient, shades left to right. */
export function bandGradient(shades: readonly string[] | undefined): string {
    const list = (shades ?? []).map(safeHex).filter((c): c is string => !!c);
    if (!list.length) list.push('#CCCCCC');
    const step = 100 / list.length;
    return `linear-gradient(to right, ${list.map((c, i) => `${c} ${+(i * step).toFixed(3)}% ${+((i + 1) * step).toFixed(3)}%`).join(', ')})`;
}

/** Drive images come as full-size lh3 links: ask the CDN for a list-sized WebP. */
export const thumbSrc = (url: string) =>
    /^https:\/\/lh3\.googleusercontent\.com\/d\/[^=?]+(=[\w-]*)?$/.test(url) ? `${url.split('=')[0]}=w800-rw` : url;

/** "Shape Type Color Material W × H × L cm": the inventory list's deterministic title, repeated words once. */
export function cardSpecTitle(c: CatalogCard): string {
    const words = new Map<string, string>();
    for (const w of [c.shape, c.kind || c.type, c.color, c.material].join(' ').split(/\s+/)) {
        if (w && !words.has(w.toLowerCase())) words.set(w.toLowerCase(), w);
    }
    const dims = [c.specs?.widthCm, c.specs?.heightCm, c.specs?.lengthCm].filter(Boolean);
    return [...words.values(), dims.length ? `${dims.join(' × ')} cm` : ''].filter(Boolean).join(' ');
}

/** The cover's total: pieces (summed quantity) across the listed tags, e.g. "360 Items in 193 Types". */
export function totalLine(cards: readonly CatalogCard[]): string {
    const pieces = cards.reduce((n, c) => n + (c.quantity || 1), 0);
    return `${pieces} ${pieces === 1 ? 'Item' : 'Items'} in ${cards.length} ${cards.length === 1 ? 'Type' : 'Types'}`;
}

/** The invoice title; items without one show the AI title. */
export const cardInvoiceTitle = (c: CatalogCard) => c.invoiceTitle || c.title;

export type CatalogFilterMode = 'all' | '3d' | 'available';

/** Filters catalog cards by free-text query and quick filter pill. */
export function filterCatalogCards(cards: readonly CatalogCard[], query: string, mode: CatalogFilterMode): CatalogCard[] {
    const q = query.trim().toLowerCase();
    return cards.filter(c => {
        if (mode === '3d' && !c.arReady) return false;
        if (mode === 'available' && c.sold) return false;
        if (!q) return true;
        const hay = [c.tag, c.codeSuffix, c.title, c.invoiceTitle, c.type, c.kind, c.shape, c.color, c.material, c.colorGroup]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
        return hay.includes(q);
    });
}

const BLUE_AQUA_RE = /\b(blue|aqua|azul|turq|teal|cyan|ocean|sky|celeste|lagoon)\b/i;

const CURATED_FEATURED_PRIORITY: Record<string, number> = {
    EM82653XMMN: 5,
    TE8261OADO: 4,
    TE82610MONL: 3,
    EM82695OHO: 2,
    JM8261HAH: 1,
};

function isBlueAqua(c: CatalogCard): boolean {
    const s = [c.color, c.colorGroup, c.title, c.invoiceTitle].filter(Boolean).join(' ');
    return BLUE_AQUA_RE.test(s);
}

function maxDim(c: CatalogCard): number {
    return Math.max(c.specs?.widthCm || 0, c.specs?.heightCm || 0, c.specs?.lengthCm || 0);
}

function pickBest(
    pool: readonly CatalogCard[],
    preferBlueAqua: boolean,
    preferLargest: boolean,
): CatalogCard | undefined {
    if (!pool.length) return undefined;
    return [...pool].sort((a, b) => {
        if (Boolean(a.sold) !== Boolean(b.sold)) return a.sold ? 1 : -1;
        if (preferBlueAqua) {
            const ba = isBlueAqua(a);
            const bb = isBlueAqua(b);
            if (ba !== bb) return bb ? 1 : -1;
        }
        if (preferLargest) {
            const da = maxDim(a);
            const db = maxDim(b);
            if (da !== db) return db - da;
        }
        const pa = CURATED_FEATURED_PRIORITY[a.tag.toUpperCase()] ?? 0;
        const pb = CURATED_FEATURED_PRIORITY[b.tag.toUpperCase()] ?? 0;
        if (pa !== pb) return pb - pa;
        return a.tag.localeCompare(b.tag);
    })[0];
}

/**
 * Picks up to `limit` showcase 3D items for the cover stage:
 * 1) EM Mirror (blue/aqua), 2) TE Wall Panel (blue/aqua), 3) TE Largest Floor Lamp (blue/aqua),
 * 4) EM Bowl (blue/aqua), 5) JM Largest Canoe (largest regardless of color).
 * Fills any remaining slots with diverse arReady pieces for other catalogs.
 */
export function pickFeatured3D(cards: readonly CatalogCard[], limit = 5): CatalogCard[] {
    const ready = cards.filter(c => c.arReady && c.thumb);
    if (!ready.length) return [];

    const slots: Array<{ prefix: string; type: string; blueAqua: boolean; largest: boolean }> = [
        { prefix: 'EM', type: 'Mirrors', blueAqua: true, largest: true },
        { prefix: 'TE', type: 'Wall Panels', blueAqua: true, largest: true },
        { prefix: 'TE', type: 'Floor Lamps', blueAqua: true, largest: true },
        { prefix: 'EM', type: 'Bowls', blueAqua: true, largest: true },
        { prefix: 'JM', type: 'Canoes', blueAqua: false, largest: true },
    ];

    const picked: CatalogCard[] = [];
    const usedTags = new Set<string>();
    const seenTypes = new Set<string>();

    for (const slot of slots) {
        if (picked.length >= limit) break;
        const pool = ready.filter(
            c =>
                !usedTags.has(c.tag) &&
                c.tag.toUpperCase().startsWith(slot.prefix) &&
                c.type.toLowerCase() === slot.type.toLowerCase(),
        );
        const match = pickBest(pool, slot.blueAqua, slot.largest);
        if (match) {
            picked.push(match);
            usedTags.add(match.tag);
            seenTypes.add(match.type);
        }
    }

    if (picked.length < limit) {
        const rest = [...ready]
            .filter(c => !usedTags.has(c.tag))
            .sort((a, b) => {
                if (Boolean(a.sold) !== Boolean(b.sold)) return a.sold ? 1 : -1;
                if (Boolean(a.webGlbUrl) !== Boolean(b.webGlbUrl)) return a.webGlbUrl ? -1 : 1;
                const ba = isBlueAqua(a);
                const bb = isBlueAqua(b);
                if (ba !== bb) return bb ? 1 : -1;
                return maxDim(b) - maxDim(a);
            });
        for (const c of rest) {
            if (picked.length >= limit) break;
            if (!seenTypes.has(c.type)) {
                picked.push(c);
                usedTags.add(c.tag);
                seenTypes.add(c.type);
            }
        }
        for (const c of rest) {
            if (picked.length >= limit) break;
            if (!usedTags.has(c.tag)) {
                picked.push(c);
                usedTags.add(c.tag);
            }
        }
    }

    return picked;
}
