import QRCode from 'qrcode';

export interface QrStyle {
    ink: string;
    /** Round dots and corners, or plain squares, which the pickiest readers prefer. */
    dots: 'round' | 'square';
    /** Modules left out, for a picture in the middle. */
    hide?: (row: number, col: number) => boolean;
}

/** Modules across, without the quiet zone. Level H, so round dots and a small centre mark still scan. */
export const qrModules = (data: string): number => QRCode.create(data, { errorCorrectionLevel: 'H' }).modules.size;

/** Draws the code on a light ground at (x, y), `px` per module. The caller leaves the 4-module quiet zone. */
export function drawStyledQr(ctx: CanvasRenderingContext2D, data: string, x: number, y: number, px: number, { ink, dots, hide }: QrStyle) {
    const { modules } = QRCode.create(data, { errorCorrectionLevel: 'H' });
    const n = modules.size;
    const eye = (r: number, c: number) => (r < 7 && (c < 7 || c >= n - 7)) || (r >= n - 7 && c < 7);
    const square = (sx: number, sy: number, w: number, radius: number, fill: string) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.roundRect(sx, sy, w, w, dots === 'round' ? radius : 0);
        ctx.fill();
    };
    ctx.fillStyle = ink;
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            if (!modules.get(r, c) || eye(r, c) || hide?.(r, c)) continue;
            if (dots === 'square') {
                ctx.fillRect(x + c * px, y + r * px, px, px);
                continue;
            }
            ctx.beginPath();
            ctx.arc(x + (c + 0.5) * px, y + (r + 0.5) * px, px * 0.46, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    for (const [er, ec] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
        const ex = x + ec * px;
        const ey = y + er * px;
        square(ex, ey, 7 * px, 2.2 * px, ink);
        square(ex + px, ey + px, 5 * px, 1.6 * px, '#ffffff');
        square(ex + 2 * px, ey + 2 * px, 3 * px, px, ink);
    }
}
