import JsBarcode from 'jsbarcode';
import { AR_CARD_H, AR_CARD_W, drawStoneFrame } from './arCardFrame';
import { drawStyledQr, qrModules, type QrStyle } from './styledQr';

// Printed AR card: a frame of the piece's own stone (arCardFrame.ts), its title, a QR code that opens ar.html with the
// piece's axonometric icon in the centre, its size, barcode and tag.

/** Largest width of the code; it is centred on the card. */
const CODE = 600;
/** Part of the code the icon may cover. Level H repairs up to 30 %; the rest is for dirt, blur and shadows. */
const ICON_SHARE = 0.1;

export const arCardUrl = (tag: string) => `https://jouhayerk-cloud.github.io/onyx.mx/ar.html?tagid=${encodeURIComponent(tag)}`;

export interface ArCardContent extends Pick<QrStyle, 'ink' | 'dots'> {
    /** Short tag, e.g. JM82669LAD: the QR code and the barcode. */
    tag: string;
    /** Tag line as in the catalog, e.g. JM82669LAD-3183MND. */
    tagLine: string;
    title: string;
    /** The piece's character, e.g. "honey bands, milky top". */
    character: string;
    size: string;
    /** The piece's axonometric icon on a transparent ground. */
    icon?: CanvasImageSource & { width: number; height: number };
}

/** WCAG contrast of a "#rrggbb" ink on white. Below about 4.5 phones start to miss the code. */
export function inkContrast(hex: string): number {
    const [r, g, b] = [1, 3, 5].map(i => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/** Splits at `sep` into at most `max` lines; the last one gets an ellipsis when the text does not fit. */
export function wrapText(text: string, width: number, max: number, measure: (s: string) => number, sep = ' '): string[] {
    const lines: string[] = [];
    for (const word of text.split(sep).map(w => w.trim()).filter(Boolean)) {
        const joined = lines.length ? `${lines[lines.length - 1]}${sep}${word}` : word;
        if (lines.length && measure(joined) <= width) lines[lines.length - 1] = joined;
        else lines.push(word);
    }
    const kept = lines.slice(0, max);
    if (!kept.length) return kept;
    let last = kept[kept.length - 1];
    if (lines.length > max || measure(last) > width) {
        while (last && measure(`${last}…`) > width) last = last.slice(0, -1).trimEnd();
        kept[kept.length - 1] = `${last}…`;
    }
    return kept;
}

/** Places the icon in an n x n code: as large as ICON_SHARE allows, with one free module round its outline. */
function fitIcon(icon: NonNullable<ArCardContent['icon']>, n: number) {
    const mask = document.createElement('canvas');
    mask.width = mask.height = n;
    const ctx = mask.getContext('2d', { willReadFrequently: true })!;
    // The icon's picture has wide empty margins: find what is drawn.
    ctx.drawImage(icon, 0, 0, n, n);
    const used = (px: Uint8ClampedArray, i: number) => px[i * 4 + 3] > 8;
    let px = ctx.getImageData(0, 0, n, n).data;
    const [cols, rows] = [0, 1].map(axis => Array.from({ length: n }, (_, i) => i).filter(i =>
        Array.from({ length: n }, (_, j) => used(px, axis ? i * n + j : j * n + i)).some(Boolean)));
    if (!cols.length) return null;
    const src = { x: cols[0] / n, y: rows[0] / n, w: (cols[cols.length - 1] - cols[0] + 1) / n, h: (rows[rows.length - 1] - rows[0] + 1) / n };
    const aspect = (src.w * icon.width) / (src.h * icon.height);
    for (let long = n - 20; long > 4; long -= 0.5) {
        const [w, h] = aspect > 1 ? [long, long / aspect] : [long * aspect, long];
        const [x, y] = [(n - w) / 2, (n - h) / 2];
        ctx.clearRect(0, 0, n, n);
        ctx.drawImage(icon, src.x * icon.width, src.y * icon.height, src.w * icon.width, src.h * icon.height, x, y, w, h);
        px = ctx.getImageData(0, 0, n, n).data;
        const hidden = new Set<number>();
        for (let i = 0; i < n * n; i++) if (used(px, i)) for (const d of [0, 1, -1, n, -n]) hidden.add(i + d);
        if (hidden.size <= ICON_SHARE * n * n) return { src, x, y, w, h, hidden };
    }
    return null;
}

/** Draws the card. False when the piece has no colour map for the frame. */
export function drawArCard(canvas: HTMLCanvasElement, hexMap: string, content: ArCardContent): boolean {
    if (!drawStoneFrame(canvas, hexMap)) return false;
    const ctx = canvas.getContext('2d')!;
    const url = arCardUrl(content.tag);
    const n = qrModules(url);
    const px = Math.floor(CODE / n);
    const size = n * px;
    const mid = AR_CARD_W / 2;
    const x = Math.round(mid - size / 2);
    const y = Math.round((AR_CARD_H - size) / 2);
    const icon = content.icon && fitIcon(content.icon, n);
    drawStyledQr(ctx, url, x, y, px, { ink: content.ink, dots: content.dots, hide: (r, c) => !!icon && icon.hidden.has(r * n + c) });
    if (content.icon && icon) {
        const { src, w, h } = icon;
        const { width, height } = content.icon;
        ctx.drawImage(content.icon, src.x * width, src.y * height, src.w * width, src.h * height, x + icon.x * px, y + icon.y * px, w * px, h * px);
    }

    // One letter size for all texts.
    const font = (style: string) => { ctx.font = `${style} 46px "DM Sans", -apple-system, "Segoe UI", system-ui, sans-serif`; };
    const measure = (s: string) => ctx.measureText(s).width;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    // Above the code, from the bottom up: the character, then the title.
    let ty = y - 4 * px - 10;
    font('italic 400');
    ctx.fillStyle = '#4a4540';
    for (const l of wrapText(content.character, 840, 2, measure).reverse()) { ctx.fillText(l, mid, ty); ty -= 54; }
    font('700');
    ctx.fillStyle = '#1a1614';
    // The catalog's title joins its parts with dots: a line ends between two parts, not inside one.
    const titleLines = (width: number) => wrapText(content.title, width, 3, measure, content.title.includes(' · ') ? ' · ' : ' ');
    // Narrower while the number of lines stays the same: even lines, not one word alone on the last.
    let title = titleLines(840);
    for (let width = 820; width > 400; width -= 20) {
        const even = titleLines(width);
        if (even.length > title.length || even.some(l => l.endsWith('…'))) break;
        title = even;
    }
    for (const l of title.reverse()) { ctx.fillText(l, mid, ty); ty -= 54; }

    // Below it: the size in a dimension line, as on a drawing.
    ty = y + size + 4 * px + 18;
    font('500');
    const gap = measure(content.size) / 2 + 20;
    ctx.fillStyle = '#1a1614';
    ctx.fillText(content.size, mid, ty + 16);
    ctx.strokeStyle = content.ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (const [end, dir] of [[x, 1], [x + size, -1]]) {
        ctx.moveTo(end, ty - 12);
        ctx.lineTo(end, ty + 12);
        ctx.moveTo(end, ty);
        ctx.lineTo(mid - dir * gap, ty);
    }
    ctx.stroke();

    // Whole pixels per bar (4 are 0.27 mm at 8 x 10 cm): a fraction blurs the edges.
    const bars = document.createElement('canvas');
    JsBarcode(bars, content.tag, { format: 'CODE128', displayValue: false, margin: 0, width: 4, height: 66, lineColor: '#1a1614' });
    ctx.drawImage(bars, Math.round(mid - bars.width / 2), ty + 44);

    // Tag line in the catalog's weights: vendor and book, number and landed code (bold), retail and acquisition code.
    const [, book, item, rest] = /^([A-Z]+\d{3})?([^-]*)(.*)$/i.exec(content.tagLine)!;
    const parts = [[book || '', '400'], [item, '700'], [rest, '400']].map(([text, weight]) => { font(weight); return { text, weight, w: measure(text) }; });
    let tx = mid - parts.reduce((sum, p) => sum + p.w, 0) / 2;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1a1614';
    for (const p of parts) { font(p.weight); ctx.fillText(p.text, tx, ty + 160); tx += p.w; }
    return true;
}
