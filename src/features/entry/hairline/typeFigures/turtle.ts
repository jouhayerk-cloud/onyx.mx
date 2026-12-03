import type { Dims, FigurePart } from '../types';
import { normalizeDims, centeredCam } from '../types';
import {
    type Cam,
    type P2,
    proj,
    hull,
    pathOf,
} from '../../../welcome/hairline/engine';

export const TURTLE_DEFAULTS: Dims = { w: 25, h: 12, d: 25 };

/** Lofted isometric solid: convex hull of bottom + top projected polygons. */
function loft(cam: Cam, bRing: P2[], z0: number, tRing: P2[], z1: number): { body: string; top: string } {
    const bottom = bRing.map(([x, y]) => proj(cam, x, y, z0));
    const top = tRing.map(([x, y]) => proj(cam, x, y, z1));
    return { body: pathOf(hull([...bottom, ...top])), top: pathOf(top) };
}

/**
 * Hairline isometric sea turtle (ML8261AN / ML8262OL / ML8263X):
 * Faces front-right (+x) in 2:1 isometric projection, painted back-to-front
 * with convex-hull opaque plates, carved carapace scute creases, and 1 bright mark.
 */
export function buildTurtleFigure(
    cam: Cam,
    dims: Dims,
    opts?: { lit?: boolean },
): FigurePart[] {
    const { w, h, d } = dims;
    const lit = opts?.lit ?? true;

    // Keep natural low-profile carved sea-turtle proportions (wide dome, sleek flippers)
    const domeH = Math.min(h * 0.65, Math.max(w, d) * 0.25);
    const baseH = Math.max(0.45, domeH * 0.22);
    const flipH = Math.max(0.35, baseH * 0.72);
    const cx = w * 0.47;
    const cy = d * 0.50;
    const rx = w * 0.29;
    const ry = d * 0.25;

    // 1. Short notched tail (back-left, -x)
    const tailRing: P2[] = [
        [cx - rx * 1.18, cy - ry * 0.14],
        [cx - rx * 0.88, cy - ry * 0.18],
        [cx - rx * 0.88, cy + ry * 0.18],
        [cx - rx * 1.18, cy + ry * 0.14],
    ];
    const tail = loft(cam, tailRing, 0, tailRing, flipH * 0.85);

    // 2. Rear flippers (tucked behind shell rim)
    const rearFarRing: P2[] = [
        [cx - rx * 0.95, cy - ry * 0.88],
        [cx - rx * 0.62, cy - ry * 0.98],
        [cx - rx * 0.52, cy - ry * 0.52],
        [cx - rx * 0.86, cy - ry * 0.44],
    ];
    const rearFar = loft(cam, rearFarRing, 0, rearFarRing, flipH);

    const rearNearRing: P2[] = [
        [cx - rx * 0.86, cy + ry * 0.44],
        [cx - rx * 0.52, cy + ry * 0.52],
        [cx - rx * 0.62, cy + ry * 0.98],
        [cx - rx * 0.95, cy + ry * 0.88],
    ];
    const rearNear = loft(cam, rearNearRing, 0, rearNearRing, flipH);

    // 3. Far crescent front flipper (-y side, behind carapace)
    const frontFarRing: P2[] = [
        [cx + rx * 0.28, cy - ry * 0.72],
        [cx + rx * 0.48, cy - ry * 1.28],
        [cx + rx * 0.20, cy - ry * 1.92],
        [cx - rx * 0.14, cy - ry * 1.80],
        [cx + rx * 0.04, cy - ry * 1.22],
        [cx - rx * 0.06, cy - ry * 0.78],
    ];
    const frontFar = loft(cam, frontFarRing, 0, frontFarRing, flipH);

    // 4. Domed oval carapace (base ring -> mid costal ring -> crown vertebral ring)
    const rimN = 12;
    const baseRing: P2[] = [];
    const midRing: P2[] = [];
    const crownRing: P2[] = [];
    for (let i = 0; i < rimN; i++) {
        const a = (i / rimN) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        baseRing.push([cx + rx * ca, cy + ry * sa]);
        midRing.push([cx + rx * 0.74 * ca, cy + ry * 0.74 * sa]);
        crownRing.push([cx + rx * 0.42 * ca, cy + ry * 0.34 * sa]);
    }
    const baseProj = baseRing.map(([x, y]) => proj(cam, x, y, baseH * 0.45));
    const midProj = midRing.map(([x, y]) => proj(cam, x, y, baseH + (domeH - baseH) * 0.58));
    const crownProj = crownRing.map(([x, y]) => proj(cam, x, y, domeH));
    const shellBody = pathOf(hull([...baseProj, ...midProj, ...crownProj]));
    const shellCrownCrease = pathOf(crownProj);

    // Scute seam creases across the carapace crown
    const scute1 = pathOf([
        proj(cam, cx - rx * 0.16, cy - ry * 0.34, domeH * 0.96),
        proj(cam, cx - rx * 0.16, cy + ry * 0.34, domeH * 0.96),
    ], false);
    const scute2 = pathOf([
        proj(cam, cx + rx * 0.16, cy - ry * 0.34, domeH * 0.96),
        proj(cam, cx + rx * 0.16, cy + ry * 0.34, domeH * 0.96),
    ], false);

    // 5. Near crescent front flipper (+y foreground)
    const frontNearRing: P2[] = [
        [cx + rx * 0.28, cy + ry * 0.72],
        [cx - rx * 0.06, cy + ry * 0.78],
        [cx + rx * 0.04, cy + ry * 1.22],
        [cx - rx * 0.14, cy + ry * 1.80],
        [cx + rx * 0.20, cy + ry * 1.92],
        [cx + rx * 0.48, cy + ry * 1.28],
    ];
    const frontNear = loft(cam, frontNearRing, 0, frontNearRing, flipH);
    const frontNearCrease = pathOf([
        proj(cam, cx + rx * 0.20, cy + ry * 0.96, flipH),
        proj(cam, cx + rx * 0.16, cy + ry * 1.70, flipH),
    ], false);

    // 6. Sculpted upward-tilted head & neck (+x front-right)
    const headBase: P2[] = [
        [cx + rx * 0.84, cy - ry * 0.24],
        [cx + rx * 1.32, cy - ry * 0.28],
        [cx + rx * 1.62, cy],
        [cx + rx * 1.32, cy + ry * 0.28],
        [cx + rx * 0.84, cy + ry * 0.24],
    ];
    const headTop: P2[] = [
        [cx + rx * 0.90, cy - ry * 0.16],
        [cx + rx * 1.28, cy - ry * 0.19],
        [cx + rx * 1.54, cy],
        [cx + rx * 1.28, cy + ry * 0.19],
        [cx + rx * 0.90, cy + ry * 0.16],
    ];
    const head = loft(cam, headBase, baseH * 0.45, headTop, baseH + (domeH - baseH) * 0.62);

    // 7. Exactly ONE bright accent mark
    const bright = lit
        ? pathOf([
            proj(cam, cx - rx * 0.14, cy - ry * 0.18, domeH),
            proj(cam, cx + rx * 0.14, cy - ry * 0.18, domeH),
            proj(cam, cx + rx * 0.14, cy + ry * 0.18, domeH),
            proj(cam, cx - rx * 0.14, cy + ry * 0.18, domeH),
        ])
        : pathOf([
            proj(cam, cx - rx * 0.04, cy - ry * 0.16, domeH),
            proj(cam, cx + rx * 0.14, cy - ry * 0.12, domeH),
            proj(cam, cx + rx * 0.08, cy - ry * 0.02, domeH),
            proj(cam, cx - rx * 0.10, cy - ry * 0.06, domeH),
        ]);

    return [
        { d: tail.body, kind: 'plate' },
        { d: rearFar.body, kind: 'plate' },
        { d: frontFar.body, kind: 'plate' },
        { d: rearNear.body, kind: 'plate' },
        { d: shellBody, kind: 'plate' },
        { d: shellCrownCrease, kind: 'crease' },
        { d: scute1, kind: 'crease' },
        { d: scute2, kind: 'crease' },
        { d: frontNear.body, kind: 'plate' },
        { d: frontNearCrease, kind: 'crease' },
        { d: head.body, kind: 'plate' },
        { d: head.top, kind: 'crease' },
        { d: bright, kind: 'bright' },
    ];
}

/** Convenience entry for standalone turtle type / mini-carving callers. */
export function buildTurtleTypeFigure(
    rawDims: Dims | null,
    opts?: { lit?: boolean },
): FigurePart[] {
    const dims = normalizeDims(rawDims, TURTLE_DEFAULTS);
    const cam = centeredCam(dims);
    return buildTurtleFigure(cam, dims, opts);
}
