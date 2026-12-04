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
