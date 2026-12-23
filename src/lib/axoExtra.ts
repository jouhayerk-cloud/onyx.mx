import { tr } from './i18n';

/**
 * axoExtra.ts — Extra geometry classes for the axonometric icon rasteriser.
 *
 * Why this exists:
 * The base geometry classifier (geometry.ts) only recognises 8 primitive shapes:
 * box, bowl, plate, mirror, cylinder, sphere, octahedron, polyhedron.
 * Roughly 38% of inventory items (table lamps, floor lamps, tower lamps, wall panels,
 * wine racks, tables, canoe bowls, and stone tubes) fall back to a plain box or bowl.
 *
 * This module introduces 9 dedicated visual classes to give those items authentic
 * axonometric silhouettes while keeping axonometric.ts and geometry.ts untouched.
 */

export type AxoExtraClass =
    | 'lamp-table'
    | 'lamp-floor'
    | 'lamp-tower'
    | 'lamp-pendant'
    | 'hull'
    | 'panel'
    | 'wine-rack'
    | 'table'
    | 'tube'
    | 'fountain-yinyang-rect'
    | 'couch-angled'
    | 'bar-l-shaped'
    | 'sconce-set'
    | 'turtle';

export const AXO_EXTRA_CLASSES: AxoExtraClass[] = [
    'lamp-table',
    'lamp-floor',
    'lamp-tower',
    'lamp-pendant',
    'hull',
    'panel',
    'wine-rack',
    'table',
    'tube',
    'fountain-yinyang-rect',
    'couch-angled',
    'bar-l-shaped',
    'sconce-set',
    'turtle',
];

export interface AxoPoint2D {
    x: number;
    y: number;
}

/**
 * Contextual helpers passed by the axonometric rasteriser into drawExtra().
 * Fully typed with no unknown or any types.
 */
export interface AxoDrawHelpers {
    /** 3D (x, y, z) to 2D isometric (u, v) projection function from axonometric.ts */
    project: (x: number, y: number, z: number) => { u: number; v: number };
    /** Uniform canvas scale factor */
    scale: number;
    /** Canvas horizontal center offset */
    cx: number;
    /** Canvas vertical center offset */
    cy: number;
    /** Shading colour for top isometric faces (lightest) */
    colorTop: string;
    /** Shading colour for right/front isometric faces (medium) */
    colorRight: string;
    /** Shading colour for left isometric faces (darkest) */
    colorLeft: string;
    /** Stroke outline colour */
    colorOutline?: string | CanvasGradient;
    /** Stroke line width (typically 5) */
    lineWidth?: number;
    /** Hole count for wine racks (defaults to 6 if unspecified) */
    holes?: number;
    /** Wireframe / hidden-line mode flag */
    isWireframe?: boolean;
    /** Optional repetitive pattern */
    hexPattern?: CanvasPattern | null;
    /** Normalized 2D stone color grid for facet-mapped rendering */
    parsedHexList?: string[];
    /** Number of columns in parsedHexList grid */
    tCols?: number;
    /** Number of rows in parsedHexList grid */
    tRows?: number;
    /** Optional shape text override (e.g. 'cylinder', 'round', 'squared', 'cube') */
    shapeText?: string;
    /** Optional flag to render 3D bounding dimension frame */
    showBoundingCube?: boolean;
    /** Original raw dimensions passed to rasteriser (used for multi-piece sets like sconce-set) */
    rawDimensions?: { w: number; h: number; d: number };
    /** Leave out the painted strata and vein lines: the real stone shows instead (AliveAxo). */
    noVeinLines?: boolean;
}

/**
 * Normalises text by lower-casing and stripping diacritics so Spanish terms with
 * accents match cleanly against plain ASCII keys.
 */
function norm(s: string): string {
    return String(s ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Extracts a stated hole count (e.g. "8 holes", "6 agujeros") from inventory text.
 */
export function extractHolesCount(shapeStr: string = '', descStr: string = ''): number | undefined {
    const text = `${norm(shapeStr)} ${norm(descStr)}`;
    const m = text.match(/\b(\d+)\s*(?:holes?|agujeros?|orificios?|hoyos?)\b/);
    if (!m) return undefined;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Localised display label for each extra geometry class.
 */
export function getAxoExtraLabel(cls: AxoExtraClass): string {
    switch (cls) {
        case 'lamp-table':
            return tr('Table Lamp');
        case 'lamp-floor':
            return tr('Floor Lamp');
        case 'lamp-tower':
            return tr('Tower Lamp');
        case 'lamp-pendant':
            return tr('Pendant Lamp');
        case 'hull':
            return tr('Canoe');
        case 'panel':
            return tr('Wall Panel');
        case 'wine-rack':
            return tr('Wine Rack');
        case 'table':
            return tr('Table');
        case 'tube':
            return tr('Tube');
        case 'fountain-yinyang-rect':
            return tr('Yin-Yang Rectangular Fountain');
        case 'couch-angled':
            return tr('Angled Stone Couch');
        case 'bar-l-shaped':
            return tr('L-Shaped Bar');
        case 'sconce-set':
            return tr('Round Sconces 3 Pieces Set');
        case 'turtle':
            return tr('Turtle');
    }
}

/** Module-level store of the last classified item's normalised text */
let lastClassifiedShapeText = '';

/**
 * Classifies an inventory item from its shape and type/description strings into
 * one of the extra classes, or returns null so base classification handles it.
 */
export function classifyExtra(shape: string = '', type: string = ''): AxoExtraClass | null {
    const s = norm(shape);
    const t = norm(type);
    const text = `${s} ${t}`;
    lastClassifiedShapeText = text;

    const has = (...words: string[]) => words.some(w => text.includes(norm(w)));
    const shapeHas = (...words: string[]) => words.some(w => s.includes(norm(w)));

    // 1. Canoe / boat hull takes precedence over bowl
    if (has('canoe', 'canoa')) {
        return 'hull';
    }

    // 2. Existing core classes that MUST stay with base taxonomy
    // (mirror, bowl/basin/sink without canoe, plate, sphere/ball, sculpture)
    if (has('mirror', 'espejo')) {
        return null;
    }
    if (has('bowl', 'tazon', 'cuenco', 'basin', 'sink', 'lavabo')) {
        return null;
    }
    if (has('plate', 'plato', 'tray', 'dish')) {
        return null;
    }
    if (has('sphere', 'esfera', 'ball', 'bola', 'orb')) {
        return null;
    }
    if (has('sculpture', 'escultura') && !has('table', 'mesa', 'lamp', 'lampara')) {
        return null;
    }
    if (has('rock', 'piedra', 'boulder', 'cactus') && !has('table', 'mesa', 'lamp', 'lampara', 'panel')) {
        return null;
    }

    // 1b. Yin-Yang Rectangular Fountains (AN8261MAMO, AN8262OOOH, AN3261MAMO)
    if (
        has('an8261', 'an8262', 'an3261') ||
        has('yin yang', 'ying gang', 'yinyang', 'yinyang-rect') ||
        shapeHas('s-shaped', 's-shape', 's shape', 'yinyang', 'ying gang', 'yin yang') ||
        (has('fountain', 'fuente') && has('s-shaped', 's-shape', 's shape', 'rectangular', 'rectangulo'))
    ) {
        return 'fountain-yinyang-rect';
    }

    // 1c. Angled Stone Couch & Armchair (EM326115OOOH)
    if (
        has('em326115') ||
        (has('couch', 'sofa', 'sillon', 'chair', 'silla') || shapeHas('chair', 'couch', 'sofa', 'silla', 'sillon')) &&
        (has('v shaped', 'v-shaped', 'v shape', 'v-shape', 'couch', 'sofa', 'sillon', 'lounge', 'angled', 'forma v') || shapeHas('v shaped', 'v-shaped', 'v shape', 'v-shape', 'couch', 'sofa'))
    ) {
        return 'couch-angled';
    }

    // 1d. L-Shaped Bar (TE32626HXFX)
    if (
        has('te32626') ||
        (has('bar', 'barra') || shapeHas('bar', 'barra')) &&
        (has('l shaped', 'l-shaped', 'l shape', 'l-shape', 'esquinera', 'corner') || shapeHas('l shaped', 'l-shaped', 'l shape', 'l-shape'))
    ) {
        return 'bar-l-shaped';
    }
    if (has('bar', 'barra') && !has('table', 'mesa', 'lamp', 'panel')) {
        return 'bar-l-shaped';
    }

    // 1e. Round Sconces 3 Pieces Set (TE8265MHDD)
    if (
        has('te8265') ||
        has('sconce', 'sconces', 'arbotante', 'arbotantes', 'wall sconce', 'wall sconces')
    ) {
        return 'sconce-set';
    }

    // 1f. Carved Onyx Turtle (ML8261AN, ML8262OL, ML8263X — lamps & mini carvings)
    if (has('turtle', 'turtles', 'tortuga', 'tortugas')) {
        return 'turtle';
    }

    // 3. Lamps — check specific tower & pendant lamps FIRST so prose mentioning floor/table never hijacks them
    // Pendant lamp (any shape)
    if (has('pendant lamp', 'lampara colgante', 'pendant', 'colgante')) {
        return 'lamp-pendant';
    }

    // Tower lamp & freestanding stone pillars/columns
    if (
        has('tower lamp', 'lamp tower', 'lampara torre', 'lampara de torre') ||
        has('torre', 'pillar', 'pilar') ||
        (has('lamp', 'lampara') && has('tower', 'columna', 'column'))
    ) {
        return 'lamp-tower';
    }

    // Floor lamp
    if (
        has('floor lamp', 'lampara de pie', 'standing lamp', 'lampara de piso', 'lamp floor') ||
        (has('lamp', 'lampara') && has('floor', 'pie', 'piso', 'standing'))
    ) {
        return 'lamp-floor';
    }

    // Table lamp & generic cylinder/stone lamps
    if (
        has('table lamp', 'lampara de mesa', 'lamp table', 'lampara mesa', 'desk lamp', 'lampara de escritorio') ||
        (has('lamp', 'lampara') && has('table', 'mesa', 'escritorio')) ||
        has('lamp', 'lampara')
    ) {
        return 'lamp-table';
    }

    // 4. Wall panels and luminaries
    if (
        has(
            'wall panel',
            'panel',
            'painted wall panel',
            'luminary',
            'luminaria',
            'luminario',
            'panel de pared',
            'panel mural',
            'panel pintado',
        )
    ) {
        return 'panel';
    }

    // 5. Wine rack
    const hasHolesPattern = /\b\d+\s*(?:holes?|agujeros?|orificios?|hoyos?)\b/.test(text);
    if (
        has('wine rack', 'winerack', 'botellero', 'portabotellas', 'porta botellas', 'porta vinos', 'portavinos', 'cava') ||
        (hasHolesPattern && (has('wine', 'vino', 'bottle', 'botella', 'rack') || !has('plate', 'bowl', 'mirror'))) ||
        (has('holes', 'agujeros') && has('wine', 'vino'))
    ) {
        return 'wine-rack';
    }

    // 6. Tables (must be checked after table lamp)
    if (
        has(
            'coffee table',
            'side table',
            'dining table',
            'end table',
            'accent table',
            'mesa de centro',
            'mesa lateral',
            'mesa de comedor',
            'mesa',
            'mesita',
            'table',
        )
    ) {
        return 'table';
    }

    // 7. Stone Tube: anything the text calls a cylinder or round that is not excluded above
    if (
        shapeHas('cylinder', 'cilinder', 'round', 'cilindro', 'redondo') ||
        has('cylinder', 'cilinder', 'round', 'cilindro', 'redondo')
    ) {
        return 'tube';
    }

    return null;
}

/**
 * Projects a 3D point (x, y, z) into 2D canvas pixel coordinates.
 */
function toCanvas(helpers: AxoDrawHelpers, x: number, y: number, z: number): AxoPoint2D {
    const p = helpers.project(x, y, z);
    return {
        x: helpers.cx + p.u * helpers.scale,
        y: helpers.cy + p.v * helpers.scale,
    };
}

/**
 * Draws a filled and stroked 3D polygon face on the canvas.
 */
function drawPolygonFace(
    ctx: CanvasRenderingContext2D,
    helpers: AxoDrawHelpers,
    pts3d: Array<{ x: number; y: number; z: number }>,
    fillColor: string,
    shadeOverlay?: string,
): void {
    if (pts3d.length < 3) return;

    ctx.beginPath();
    const p0 = toCanvas(helpers, pts3d[0].x, pts3d[0].y, pts3d[0].z);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < pts3d.length; i++) {
        const pt = toCanvas(helpers, pts3d[i].x, pts3d[i].y, pts3d[i].z);
        ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();

    if (helpers.isWireframe) {
        ctx.fillStyle = 'rgba(0,0,0,0)';
        ctx.fill();
    } else if (helpers.hexPattern) {
        ctx.fillStyle = helpers.hexPattern;
        ctx.fill();
        if (shadeOverlay) {
            ctx.fillStyle = shadeOverlay;
            ctx.fill();
        }
    } else {
        ctx.fillStyle = fillColor;
        ctx.fill();
    }

    ctx.stroke();
}

/**
 * Resolves shape preference (tube, post, or cube) from text hints or class default.
 */
function resolveShapePreference(
    helpers: AxoDrawHelpers,
    defaultShape: 'tube' | 'post',
): 'tube' | 'post' | 'cube' {
    const text = norm(helpers.shapeText ?? lastClassifiedShapeText);
    if (text) {
        if (['cube', 'cubo'].some(w => text.includes(w))) {
            return 'cube';
        }
        if (['squared', 'square', 'cuadrado', 'rectangular', 'rectangulo'].some(w => text.includes(w))) {
            return 'post';
        }
        if (['cylinder', 'cilinder', 'round', 'cilindro', 'redondo'].some(w => text.includes(w))) {
            return 'tube';
        }
    }
    return defaultShape;
}

interface StoneTubeOptions {
    hasCordTop?: boolean;
    hasCordFoot?: boolean;
    hasSlit?: boolean;
    openBottom?: boolean;
}

/**
 * Stone Tube: A hollow cylinder of natural stone, open on top (thick irregular rim
 * and inner wall showing), with 3 horizontal strata lines wrapping around the body.
 */
function drawStoneTube(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
    options: StoneTubeOptions = {},
): void {
    const { W, H, D } = geo;
    const cx3d = W / 2;
    const cz3d = D / 2;
    const rx = W / 2;
    const rz = D / 2;

    const cos30 = Math.cos(Math.PI / 6);
    const sin30 = Math.sin(Math.PI / 6);

    const a = rx * cos30;
    const b = -rx * sin30;
    const c = -rz * cos30;
    const d = -rz * sin30;

    const cb = helpers.project(cx3d, 0, cz3d);
    const ct = helpers.project(cx3d, H, cz3d);

    const t1 = Math.atan2(-rz, rx);
    const t2 = Math.atan2(rz, -rx);
    const x1 = Math.cos(t1);
    const z1 = Math.sin(t1);
    const x2 = Math.cos(t2);
    const z2 = Math.sin(t2);

    const u1 = a * x1 + c * z1;
    const v1 = b * x1 + d * z1;
    const u2 = a * x2 + c * z2;
    const v2 = b * x2 + d * z2;

    const pBotRight = { x: helpers.cx + (cb.u + u1) * helpers.scale, y: helpers.cy + (cb.v + v1) * helpers.scale };
    const pBotLeft = { x: helpers.cx + (cb.u + u2) * helpers.scale, y: helpers.cy + (cb.v + v2) * helpers.scale };
    const pTopRight = { x: helpers.cx + (ct.u + u1) * helpers.scale, y: helpers.cy + (ct.v + v1) * helpers.scale };
    const pTopLeft = { x: helpers.cx + (ct.u + u2) * helpers.scale, y: helpers.cy + (ct.v + v2) * helpers.scale };

    let tFrontStart = t2;
    let tFrontEnd = t1;
    if (tFrontEnd < tFrontStart) tFrontEnd += 2 * Math.PI;

    // 1. Bottom
    if (options.openBottom) {
        // Light shines out of the open bottom for pendant lamps
        ctx.beginPath();
        for (let t = 0; t <= 2 * Math.PI + 0.05; t += 0.05) {
            const ctVal = Math.min(t, 2 * Math.PI);
            const u = a * Math.cos(ctVal) + c * Math.sin(ctVal);
            const v = b * Math.cos(ctVal) + d * Math.sin(ctVal);
            const px = helpers.cx + (cb.u + u) * helpers.scale;
            const py = helpers.cy + (cb.v + v) * helpers.scale;
            if (t === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = helpers.isWireframe ? 'rgba(0,0,0,0)' : '#FEF08A';
        ctx.fill();
        if (helpers.isWireframe) ctx.stroke();
    } else {
        ctx.beginPath();
        for (let t = 0; t <= 2 * Math.PI + 0.05; t += 0.05) {
            const ctVal = Math.min(t, 2 * Math.PI);
            const u = a * Math.cos(ctVal) + c * Math.sin(ctVal);
            const v = b * Math.cos(ctVal) + d * Math.sin(ctVal);
            const px = helpers.cx + (cb.u + u) * helpers.scale;
            const py = helpers.cy + (cb.v + v) * helpers.scale;
            if (t === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = helpers.isWireframe ? 'rgba(0,0,0,0)' : helpers.colorRight;
        ctx.fill();
        if (helpers.isWireframe) ctx.stroke();
    }

    // Bottom front arc outline
    ctx.beginPath();
    for (let t = tFrontStart; t <= tFrontEnd + 0.05; t += 0.05) {
        const ctVal = Math.min(t, tFrontEnd);
        const u = a * Math.cos(ctVal) + c * Math.sin(ctVal);
        const v = b * Math.cos(ctVal) + d * Math.sin(ctVal);
        const px = helpers.cx + (cb.u + u) * helpers.scale;
        const py = helpers.cy + (cb.v + v) * helpers.scale;
        if (t === tFrontStart) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 2. Cylinder mantle body
    ctx.beginPath();
    ctx.moveTo(pBotLeft.x, pBotLeft.y);
    for (let t = tFrontStart; t <= tFrontEnd + 0.05; t += 0.05) {
        const ctVal = Math.min(t, tFrontEnd);
        const u = a * Math.cos(ctVal) + c * Math.sin(ctVal);
        const v = b * Math.cos(ctVal) + d * Math.sin(ctVal);
        ctx.lineTo(helpers.cx + (cb.u + u) * helpers.scale, helpers.cy + (cb.v + v) * helpers.scale);
    }
    ctx.lineTo(pTopRight.x, pTopRight.y);
    ctx.lineTo(pTopLeft.x, pTopLeft.y);
    ctx.closePath();

    if (helpers.isWireframe) {
        ctx.fillStyle = 'rgba(0,0,0,0)';
    } else if (helpers.hexPattern) {
        ctx.fillStyle = helpers.hexPattern;
        ctx.fill();
        const shGrd = ctx.createLinearGradient(pBotLeft.x, 0, pBotRight.x, 0);
        shGrd.addColorStop(0, 'rgba(0,0,0,0.35)');
        shGrd.addColorStop(0.5, 'rgba(255,255,255,0.1)');
        shGrd.addColorStop(1, 'rgba(0,0,0,0.15)');
        ctx.fillStyle = shGrd;
    } else {
        const grd = ctx.createLinearGradient(pBotLeft.x, 0, pBotRight.x, 0);
        grd.addColorStop(0, helpers.colorLeft);
        grd.addColorStop(1, helpers.colorRight);
        ctx.fillStyle = grd;
    }
    ctx.fill();

    // Side mantle edge strokes
    ctx.beginPath();
    ctx.moveTo(pBotRight.x, pBotRight.y);
    ctx.lineTo(pTopRight.x, pTopRight.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pBotLeft.x, pBotLeft.y);
    ctx.lineTo(pTopLeft.x, pTopLeft.y);
    ctx.stroke();

    // 3. Three horizontal strata lines wrapping the visible mantle
    if (!helpers.isWireframe && !helpers.noVeinLines) {
        const strataHeights = [H * 0.28, H * 0.52, H * 0.76];
        const tone1 = 'rgba(255, 255, 255, 0.28)';
        const tone2 = 'rgba(0, 0, 0, 0.22)';

        for (let i = 0; i < strataHeights.length; i++) {
            const sy = strataHeights[i];
            const sc = helpers.project(cx3d, sy, cz3d);
            const tone = i % 2 === 0 ? tone1 : tone2;

            ctx.save();
            ctx.beginPath();
            for (let t = tFrontStart; t <= tFrontEnd + 0.05; t += 0.05) {
                const ctVal = Math.min(t, tFrontEnd);
                const u = a * Math.cos(ctVal) + c * Math.sin(ctVal);
                const v = b * Math.cos(ctVal) + d * Math.sin(ctVal);
                const wave = Math.sin(ctVal * 3.5 + i * 2.1) * Math.min(2.5, H * 0.015 * helpers.scale);
                const px = helpers.cx + (sc.u + u) * helpers.scale;
                const py = helpers.cy + (sc.v + v) * helpers.scale + wave;
                if (t === tFrontStart) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.lineWidth = Math.max(2, (helpers.lineWidth ?? 5) * 0.55);
            ctx.strokeStyle = tone;
            ctx.stroke();
            ctx.restore();
        }
    }

    // 4. Vertical light slit (for tower lamps)
    if (options.hasSlit) {
        const midT = (tFrontStart + tFrontEnd) / 2;
        const slitW = Math.max(2, rx * 0.18 * helpers.scale);
        const slitYBot = H * 0.16;
        const slitYTop = H * 0.84;
        const pSlitBot = helpers.project(cx3d, slitYBot, cz3d);
        const pSlitTop = helpers.project(cx3d, slitYTop, cz3d);

        const midU = a * Math.cos(midT) + c * Math.sin(midT);
        const midV = b * Math.cos(midT) + d * Math.sin(midT);

        const sxBot = helpers.cx + (pSlitBot.u + midU) * helpers.scale;
        const syBot = helpers.cy + (pSlitBot.v + midV) * helpers.scale;
        const sxTop = helpers.cx + (pSlitTop.u + midU) * helpers.scale;
        const syTop = helpers.cy + (pSlitTop.v + midV) * helpers.scale;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(sxBot - slitW / 2, syBot);
        ctx.lineTo(sxBot + slitW / 2, syBot);
        ctx.lineTo(sxTop + slitW / 2, syTop);
        ctx.lineTo(sxTop - slitW / 2, syTop);
        ctx.closePath();

        ctx.fillStyle = helpers.isWireframe ? 'rgba(0,0,0,0)' : '#FEF08A';
        ctx.fill();
        ctx.strokeStyle = helpers.colorOutline ?? '#111111';
        ctx.lineWidth = Math.max(2, (helpers.lineWidth ?? 5) * 0.6);
        ctx.stroke();
        ctx.restore();
    }

    // 5. Open top: thick rim as a ring (outer and inner ellipse), inner wall one shade darker
    // Outer top ellipse
    ctx.beginPath();
    for (let t = 0; t <= 2 * Math.PI + 0.05; t += 0.05) {
        const ctVal = Math.min(t, 2 * Math.PI);
        const u = a * Math.cos(ctVal) + c * Math.sin(ctVal);
        const v = b * Math.cos(ctVal) + d * Math.sin(ctVal);
        const px = helpers.cx + (ct.u + u) * helpers.scale;
        const py = helpers.cy + (ct.v + v) * helpers.scale;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = helpers.isWireframe ? 'rgba(0,0,0,0)' : helpers.hexPattern || helpers.colorTop;
    ctx.fill();
    ctx.stroke();

    // Inner top ellipse (thick stone rim opening)
    const rimScale = 0.72;
    ctx.beginPath();
    for (let t = 0; t <= 2 * Math.PI + 0.05; t += 0.05) {
        const ctVal = Math.min(t, 2 * Math.PI);
        const u = a * rimScale * Math.cos(ctVal) + c * rimScale * Math.sin(ctVal);
        const v = b * rimScale * Math.cos(ctVal) + d * rimScale * Math.sin(ctVal);
        const px = helpers.cx + (ct.u + u) * helpers.scale;
        const py = helpers.cy + (ct.v + v) * helpers.scale;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();

    if (helpers.isWireframe) {
        ctx.fillStyle = 'rgba(0,0,0,0)';
        ctx.fill();
    } else {
        // Inner wall one shade darker
        const innerGrd = ctx.createLinearGradient(
            helpers.cx + ct.u * helpers.scale,
            helpers.cy + (ct.v - rz * sin30 * rimScale) * helpers.scale,
            helpers.cx + ct.u * helpers.scale,
            helpers.cy + (ct.v + rz * sin30 * rimScale) * helpers.scale,
        );
        innerGrd.addColorStop(0, helpers.colorLeft);
        innerGrd.addColorStop(1, helpers.colorRight);
        ctx.fillStyle = innerGrd;
        ctx.fill();
    }
    ctx.stroke();

    // 6. Accessories (cords)
    if (options.hasCordFoot) {
        // Thin power cord leaving foot
        const footX = pBotRight.x;
        const footY = pBotRight.y;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(footX, footY);
        ctx.bezierCurveTo(footX + 16, footY + 6, footX + 26, footY + 16, footX + 42, footY + 12);
        ctx.strokeStyle = helpers.colorOutline ?? '#111111';
        ctx.lineWidth = Math.max(2, (helpers.lineWidth ?? 5) * 0.4);
        ctx.stroke();
        ctx.restore();
    }

    if (options.hasCordTop) {
        // Pendant: thin cord rises to ceiling cap at canvas top
        const pTopCenter = {
            x: helpers.cx + ct.u * helpers.scale,
            y: helpers.cy + ct.v * helpers.scale,
        };
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pTopCenter.x, pTopCenter.y);
        ctx.lineTo(pTopCenter.x, 0);
        ctx.strokeStyle = helpers.colorOutline ?? '#111111';
        ctx.lineWidth = Math.max(2, (helpers.lineWidth ?? 5) * 0.4);
        ctx.stroke();

        const capW = 20;
        const capH = 6;
        ctx.beginPath();
        ctx.rect(pTopCenter.x - capW / 2, 0, capW, capH);
        ctx.fillStyle = helpers.isWireframe ? 'rgba(0,0,0,0)' : helpers.colorRight;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }
}

interface StonePostOptions {
    isCube?: boolean;
    isChunky?: boolean;
    hasCordFoot?: boolean;
    hasSlit?: boolean;
    hasCordTop?: boolean;
    openBottom?: boolean;
}

/**
 * Stone Post / Cube: A column or cube of natural stone, open on top (thick rim
 * with an inset square), with 3 horizontal strata lines wrapping the visible faces.
 */
function drawStonePost(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
    options: StonePostOptions = {},
): void {
    let { W, H, D } = geo;

    if (options.isCube) {
        const avg = (W + H + D) / 3;
        W = avg;
        H = avg;
        D = avg;
    } else if (options.isChunky) {
        if (W < H * 0.28) W = Math.max(W, H * 0.28);
        if (D < H * 0.28) D = Math.max(D, H * 0.28);
    }

    // 1. Left face (darkest)
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: D },
            { x: 0, y: H, z: D },
            { x: 0, y: H, z: 0 },
        ],
        helpers.colorLeft,
        'rgba(0, 0, 0, 0.35)',
    );

    // 2. Right / front face (medium)
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: 0, z: 0 },
            { x: W, y: 0, z: 0 },
            { x: W, y: H, z: 0 },
            { x: 0, y: H, z: 0 },
        ],
        helpers.colorRight,
        'rgba(0, 0, 0, 0.15)',
    );

    // 3. Three horizontal strata lines wrapping the visible faces
    if (!helpers.isWireframe && !helpers.noVeinLines) {
        const strataHeights = [H * 0.28, H * 0.52, H * 0.76];
        const tone1 = 'rgba(255, 255, 255, 0.28)';
        const tone2 = 'rgba(0, 0, 0, 0.22)';

        for (let i = 0; i < strataHeights.length; i++) {
            const sy = strataHeights[i];
            const tone = i % 2 === 0 ? tone1 : tone2;
            const wave = (i % 2 === 0 ? 1 : -1) * 1.5;

            const pLeftBack = toCanvas(helpers, 0, sy, D);
            const pLeftMid = toCanvas(helpers, 0, sy, D / 2);
            const pCorner = toCanvas(helpers, 0, sy, 0);
            const pRightMid = toCanvas(helpers, W / 2, sy, 0);
            const pRightBack = toCanvas(helpers, W, sy, 0);

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(pLeftBack.x, pLeftBack.y);
            ctx.quadraticCurveTo(pLeftMid.x, pLeftMid.y + wave, pCorner.x, pCorner.y);
            ctx.quadraticCurveTo(pRightMid.x, pRightMid.y - wave, pRightBack.x, pRightBack.y);
            ctx.lineWidth = Math.max(2, (helpers.lineWidth ?? 5) * 0.55);
            ctx.strokeStyle = tone;
            ctx.stroke();
            ctx.restore();
        }
    }

    // 4. Vertical light slit on front face (for tower lamps)
    if (options.hasSlit) {
        const slitW = Math.max(2, W * 0.12);
        const slitBottom = H * 0.15;
        const slitTop = H * 0.85;
        const slitX = W * 0.5;

        const slitPts = [
            { x: slitX - slitW / 2, y: slitBottom, z: 0 },
            { x: slitX + slitW / 2, y: slitBottom, z: 0 },
            { x: slitX + slitW / 2, y: slitTop, z: 0 },
            { x: slitX - slitW / 2, y: slitTop, z: 0 },
        ];
        drawPolygonFace(
            ctx,
            helpers,
            slitPts,
            helpers.isWireframe ? 'rgba(0,0,0,0)' : '#FEF08A',
            'rgba(255, 255, 255, 0.4)',
        );
    }

    // 5. Open top: thick rim with an inset square, inner wall one shade darker
    // Outer top square
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: H, z: 0 },
            { x: W, y: H, z: 0 },
            { x: W, y: H, z: D },
            { x: 0, y: H, z: D },
        ],
        helpers.colorTop,
        'rgba(255, 255, 255, 0.15)',
    );

    // Inner top square (opening)
    const rimInsetX = W * 0.18;
    const rimInsetZ = D * 0.18;
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: rimInsetX, y: H, z: rimInsetZ },
            { x: W - rimInsetX, y: H, z: rimInsetZ },
            { x: W - rimInsetX, y: H, z: D - rimInsetZ },
            { x: rimInsetX, y: H, z: D - rimInsetZ },
        ],
        helpers.isWireframe ? 'rgba(0,0,0,0)' : helpers.colorRight,
        'rgba(0, 0, 0, 0.25)',
    );

    // 6. Accessories
    if (options.hasCordFoot) {
        // Power cord leaving foot
        const pFoot = toCanvas(helpers, 0, 0, 0);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pFoot.x, pFoot.y);
        ctx.bezierCurveTo(pFoot.x + 14, pFoot.y + 6, pFoot.x + 24, pFoot.y + 16, pFoot.x + 38, pFoot.y + 12);
        ctx.strokeStyle = helpers.colorOutline ?? '#111111';
        ctx.lineWidth = Math.max(2, (helpers.lineWidth ?? 5) * 0.4);
        ctx.stroke();
        ctx.restore();
    }

    if (options.hasCordTop) {
        // Pendant cord and ceiling cap
        const pTopCenter = toCanvas(helpers, W / 2, H, D / 2);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pTopCenter.x, pTopCenter.y);
        ctx.lineTo(pTopCenter.x, 0);
        ctx.strokeStyle = helpers.colorOutline ?? '#111111';
        ctx.lineWidth = Math.max(2, (helpers.lineWidth ?? 5) * 0.4);
        ctx.stroke();

        const capW = 20;
        const capH = 6;
        ctx.beginPath();
        ctx.rect(pTopCenter.x - capW / 2, 0, capW, capH);
        ctx.fillStyle = helpers.isWireframe ? 'rgba(0,0,0,0)' : helpers.colorRight;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }
}

/**
 * Table: A solid top slab on four legs.
 */
function drawTable(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const { W, H, D } = geo;
    const slabH = Math.max(2, Math.min(H * 0.14, 6));
    const legH = Math.max(1, H - slabH);
    const legSize = Math.max(2, Math.min(W * 0.08, D * 0.08, 5));
    const inset = Math.max(1, legSize * 0.3);

    // Four legs drawn in painter's order (back legs first, then front legs)
    const legBoxes = [
        { x: inset, z: D - legSize - inset }, // Back-left
        { x: W - legSize - inset, z: D - legSize - inset }, // Back-right
        { x: inset, z: inset }, // Front-left
        { x: W - legSize - inset, z: inset }, // Front-right
    ];

    for (const leg of legBoxes) {
        // Left face of leg
        drawPolygonFace(
            ctx,
            helpers,
            [
                { x: leg.x, y: 0, z: leg.z },
                { x: leg.x, y: 0, z: leg.z + legSize },
                { x: leg.x, y: legH, z: leg.z + legSize },
                { x: leg.x, y: legH, z: leg.z },
            ],
            helpers.colorLeft,
            'rgba(0, 0, 0, 0.35)',
        );
        // Right/front face of leg
        drawPolygonFace(
            ctx,
            helpers,
            [
                { x: leg.x, y: 0, z: leg.z },
                { x: leg.x + legSize, y: 0, z: leg.z },
                { x: leg.x + legSize, y: legH, z: leg.z },
                { x: leg.x, y: legH, z: leg.z },
            ],
            helpers.colorRight,
            'rgba(0, 0, 0, 0.15)',
        );
    }

    // Top slab
    // Left face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: legH, z: 0 },
            { x: 0, y: legH, z: D },
            { x: 0, y: H, z: D },
            { x: 0, y: H, z: 0 },
        ],
        helpers.colorLeft,
        'rgba(0, 0, 0, 0.35)',
    );
    // Right/front face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: legH, z: 0 },
            { x: W, y: legH, z: 0 },
            { x: W, y: H, z: 0 },
            { x: 0, y: H, z: 0 },
        ],
        helpers.colorRight,
        'rgba(0, 0, 0, 0.15)',
    );
    // Top face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: H, z: 0 },
            { x: W, y: H, z: 0 },
            { x: W, y: H, z: D },
            { x: 0, y: H, z: D },
        ],
        helpers.colorTop,
        'rgba(255, 255, 255, 0.15)',
    );
}

/**
 * Panel: A thin slab with a frame edge and vertical grooves.
 */
/**
 * "Pair" in the shape/type text: two bookmatched slabs hung side by side. The
 * record's width is per slab (invoice titles read "56 x 2 x 94 cm (each)").
 */
export function isPanelPair(text: string = ''): boolean {
    return /\b(pairs?|par|pareja|diptych|diptico|book[\s-]?match(ed)?)\b/.test(norm(text));
}

/** Free-form / irregular-border slab: the natural rind is left on the outer edges. */
export function isFreeFormPanel(text: string = ''): boolean {
    return /free\s*-?\s*form|irregular|organic|forma libre|natural edge|live edge|raw edge|borde natural/.test(norm(text));
}

/** Seam gap between the two slabs of a pair, as a fraction of one slab's width. */
export const PANEL_PAIR_GAP_RATIO = 0.04;

/** Deterministic PRNG, so the same dimensions always rasterise the same outline (the icon cache keys on them). */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Counter-clockwise outline (x right, y up) of a natural-edge slab inside [0,w] x [0,h].
 * Outer corners are chipped off at random and the edges get an inward-only wobble, so the
 * outline never leaves the bounding box the dimension frame draws. With
 * `straightRight` the right edge is the saw-cut seam of a pair and stays straight.
 */
export function freeFormOutline(w: number, h: number, straightRight: boolean): AxoPoint2D[] {
    const rand = mulberry32(Math.round(w * 131 + h * 7919));
    // Outer corners are knocked off as uneven diagonal chips, like the slabs in the photos;
    // the seam corners of a pair stay square.
    const cut = (seam: boolean) => seam ? { x: 0, y: 0 } : { x: w * (0.1 + 0.25 * rand()), y: h * (0.05 + 0.14 * rand()) };
    const seam = straightRight;
    const cBL = cut(false), cBR = cut(seam), cTR = cut(seam), cTL = cut(false);
    // Corner points CCW: each corner contributes its two cut ends.
    const ring: Array<{ x: number; y: number; nx: number; ny: number; fixed: boolean }> = [];
    const edge = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, fixed: boolean, steps: number) => {
        for (let k = 0; k < steps; k++) {
            const f = k / steps;
            ring.push({ x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, nx, ny, fixed });
        }
    };
    const D = 0.7071;
    edge(cBL.x, 0, w - cBR.x, 0, 0, 1, false, 24);                       // bottom
    edge(w - cBR.x, 0, w, cBR.y, -D, D, seam, 6);                         // BR chip
    edge(w, cBR.y, w, h - cTR.y, -1, 0, seam, 30);                         // right (seam of a pair)
    edge(w, h - cTR.y, w - cTR.x, h, -D, -D, seam, 6);                     // TR chip
    edge(w - cTR.x, h, cTL.x, h, 0, -1, false, 24);                       // top
    edge(cTL.x, h, 0, h - cTL.y, D, -D, false, 6);                         // TL chip
    edge(0, h - cTL.y, 0, cBL.y, 1, 0, false, 30);                         // left
    edge(0, cBL.y, cBL.x, 0, D, D, false, 6);                              // BL chip
    // Inward-only wobble: one or two broad lobes per side, a mid ripple, and small chips,
    // so the slab narrows and swells along its length the way natural rind does.
    const lobes = 1 + rand() * 1.5;
    const p1 = rand() * Math.PI * 2;
    const p2 = rand() * Math.PI * 2;
    const ampX = w * 0.16;
    const ampY = Math.min(w * 0.12, h * 0.08);
    const n = ring.length;
    return ring.map((p, i) => {
        if (p.fixed) return { x: p.x, y: p.y };
        const s = i / n;
        const broad = 0.5 + 0.5 * Math.sin(Math.PI * 2 * lobes * 4 * s + p1);
        const ripple = 0.5 + 0.5 * Math.sin(Math.PI * 2 * 17 * s + p2);
        const amp = Math.abs(p.nx) > Math.abs(p.ny) ? ampX : ampY;
        const d = amp * (0.65 * broad + 0.2 * ripple + 0.15 * rand());
        return { x: p.x + p.nx * d, y: p.y + p.ny * d };
    });
}

/** Fills (and optionally strokes) a polygon already in canvas pixels, with the same fill rules as drawPolygonFace. */
function fillCanvasPolygon(
    ctx: CanvasRenderingContext2D,
    helpers: AxoDrawHelpers,
    pts: AxoPoint2D[],
    fillColor: string,
    shadeOverlay: string | undefined,
    stroke: boolean,
): void {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    if (!helpers.isWireframe) {
        ctx.fillStyle = helpers.hexPattern ?? fillColor;
        ctx.fill();
        if (shadeOverlay) {
            ctx.fillStyle = shadeOverlay;
            ctx.fill();
        }
    }
    if (stroke) ctx.stroke();
}

/**
 * One slab extruded from its outline: the walls that face the viewer (-x / +y in
 * this projection), then the front face (z = 0) on top, then the back silhouette.
 */
function drawSlabFromOutline(
    ctx: CanvasRenderingContext2D,
    helpers: AxoDrawHelpers,
    outline: AxoPoint2D[],
    x0: number,
    depth: number,
): void {
    const P = (p: AxoPoint2D, z: number) => toCanvas(helpers, x0 + p.x, p.y, z);
    const n = outline.length;
    const visible: boolean[] = [];
    for (let i = 0; i < n; i++) {
        const a = outline[i];
        const b = outline[(i + 1) % n];
        const nx = b.y - a.y;      // outward normal of a CCW edge
        const ny = -(b.x - a.x);
        visible.push(-nx + ny > 0);
        if (!visible[i]) continue;
        const facesUp = ny > -nx;
        fillCanvasPolygon(ctx, helpers, [P(a, 0), P(b, 0), P(b, depth), P(a, depth)],
            facesUp ? helpers.colorTop : helpers.colorLeft,
            facesUp ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.35)', false);
    }
    fillCanvasPolygon(ctx, helpers, outline.map(p => P(p, 0)), helpers.colorRight, 'rgba(255, 255, 255, 0.05)', true);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
        if (!visible[i]) continue;
        const a = outline[i];
        const b = outline[(i + 1) % n];
        const pa = P(a, depth);
        const pb = P(b, depth);
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        // Connector where the silhouette turns from a visible wall to a hidden one.
        if (!visible[(i - 1 + n) % n]) { const f = P(a, 0); ctx.moveTo(f.x, f.y); ctx.lineTo(pa.x, pa.y); }
        if (!visible[(i + 1) % n]) { const f = P(b, 0); ctx.moveTo(f.x, f.y); ctx.lineTo(pb.x, pb.y); }
    }
    ctx.stroke();
}

/**
 * Wall panel. A single rectangular panel keeps the framed, grooved drawing; a
 * free-form / irregular-border slab gets a natural-edge outline, and a pair is
 * two slabs side by side with a seam gap, the right one the mirror image of the
 * left (bookmatched, as every pair photo shows) and the seam edges straight.
 * resolveAxoGeometry has already widened W to the whole pair.
 */
function drawPanel(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const text = helpers.shapeText ?? lastClassifiedShapeText;
    const pair = isPanelPair(text);
    const free = isFreeFormPanel(text);
    if (!pair && !free) {
        drawFramedPanel(ctx, geo, helpers);
        return;
    }
    const { W, H, D } = geo;
    const slabD = Math.max(2, Math.min(D, 8));
    const slabW = pair ? W / (2 + PANEL_PAIR_GAP_RATIO) : W;
    const outline = free
        ? freeFormOutline(slabW, H, pair)
        : [{ x: 0, y: 0 }, { x: slabW, y: 0 }, { x: slabW, y: H }, { x: 0, y: H }];
    if (pair) {
        // The right slab is farther from the viewer, so it is painted first.
        const mirrored = outline.map(p => ({ x: slabW - p.x, y: p.y })).reverse();
        drawSlabFromOutline(ctx, helpers, mirrored, slabW * (1 + PANEL_PAIR_GAP_RATIO), slabD);
    }
    drawSlabFromOutline(ctx, helpers, outline, 0, slabD);
}

function drawFramedPanel(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const { W, H, D } = geo;
    const slabD = Math.max(2, Math.min(D, 8));

    // Base slab body
    // Left face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: slabD },
            { x: 0, y: H, z: slabD },
            { x: 0, y: H, z: 0 },
        ],
        helpers.colorLeft,
        'rgba(0, 0, 0, 0.35)',
    );
    // Top face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: H, z: 0 },
            { x: W, y: H, z: 0 },
            { x: W, y: H, z: slabD },
            { x: 0, y: H, z: slabD },
        ],
        helpers.colorTop,
        'rgba(255, 255, 255, 0.15)',
    );
    // Front face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: 0, z: 0 },
            { x: W, y: 0, z: 0 },
            { x: W, y: H, z: 0 },
            { x: 0, y: H, z: 0 },
        ],
        helpers.colorRight,
        'rgba(0, 0, 0, 0.15)',
    );

    // Raised / inset frame edge on the front face (z = 0)
    const frameInset = Math.max(3, Math.min(W * 0.08, H * 0.08, 8));
    const innerPanelPts = [
        { x: frameInset, y: frameInset, z: 0 },
        { x: W - frameInset, y: frameInset, z: 0 },
        { x: W - frameInset, y: H - frameInset, z: 0 },
        { x: frameInset, y: H - frameInset, z: 0 },
    ];
    drawPolygonFace(
        ctx,
        helpers,
        innerPanelPts,
        helpers.isWireframe ? 'rgba(0,0,0,0)' : helpers.colorTop,
        'rgba(255, 255, 255, 0.2)',
    );

    // Vertical grooves inside the inner panel
    const usableW = W - 2 * frameInset;
    const numGrooves = Math.max(3, Math.min(8, Math.round(usableW / 6)));
    const grooveSpacing = usableW / (numGrooves + 1);

    for (let i = 1; i <= numGrooves; i++) {
        const gx = frameInset + i * grooveSpacing;
        const pBot = toCanvas(helpers, gx, frameInset, 0);
        const pTop = toCanvas(helpers, gx, H - frameInset, 0);

        ctx.beginPath();
        ctx.moveTo(pBot.x, pBot.y);
        ctx.lineTo(pTop.x, pTop.y);
        ctx.stroke();
    }
}

/**
 * Wine Rack: A thin block with a grid of round holes on the front face.
 */
function drawWineRack(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const { W, H, D } = geo;
    const rackD = Math.max(4, Math.min(D, 20));

    // Base block
    // Left face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: rackD },
            { x: 0, y: H, z: rackD },
            { x: 0, y: H, z: 0 },
        ],
        helpers.colorLeft,
        'rgba(0, 0, 0, 0.35)',
    );
    // Top face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: H, z: 0 },
            { x: W, y: H, z: 0 },
            { x: W, y: H, z: rackD },
            { x: 0, y: H, z: rackD },
        ],
        helpers.colorTop,
        'rgba(255, 255, 255, 0.15)',
    );
    // Front face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: 0, z: 0 },
            { x: W, y: 0, z: 0 },
            { x: W, y: H, z: 0 },
            { x: 0, y: H, z: 0 },
        ],
        helpers.colorRight,
        'rgba(0, 0, 0, 0.15)',
    );

    // Grid of holes on front face (z = 0 plane)
    const count = helpers.holes && helpers.holes > 0 ? helpers.holes : 6;
    const cols = W < H * 0.5 ? (count <= 4 ? 1 : 2) : Math.max(2, Math.min(4, Math.round(Math.sqrt(count * (W / H)))));
    const rows = Math.ceil(count / cols);

    const marginW = W * 0.15;
    const marginH = H * 0.12;
    const usableW = W - 2 * marginW;
    const usableH = H - 2 * marginH;
    const colStep = cols > 1 ? usableW / (cols - 1) : 0;
    const rowStep = rows > 1 ? usableH / (rows - 1) : 0;
    const maxR = Math.min(
        colStep > 0 ? colStep * 0.36 : usableW * 0.38,
        rowStep > 0 ? rowStep * 0.36 : usableH * 0.38,
        7,
    );
    const radius = Math.max(2, maxR);

    for (let k = 0; k < count; k++) {
        const c = k % cols;
        const r = Math.floor(k / cols);
        const cxHole = cols > 1 ? marginW + c * colStep : W / 2;
        const cyHole = rows > 1 ? marginH + (rows - 1 - r) * rowStep : H / 2;

        ctx.beginPath();
        let firstPt: AxoPoint2D | null = null;
        for (let theta = 0; theta <= 2 * Math.PI + 0.05; theta += 0.1) {
            const tVal = Math.min(theta, 2 * Math.PI);
            const x = cxHole + radius * Math.cos(tVal);
            const y = cyHole + radius * Math.sin(tVal);
            const pt = toCanvas(helpers, x, y, 0);
            if (theta === 0) {
                firstPt = pt;
                ctx.moveTo(pt.x, pt.y);
            } else {
                ctx.lineTo(pt.x, pt.y);
            }
        }
        ctx.closePath();

        if (helpers.isWireframe) {
            ctx.fillStyle = 'rgba(0,0,0,0)';
            ctx.fill();
        } else if (firstPt) {
            const holeCenter = toCanvas(helpers, cxHole, cyHole, 0);
            const holeGrd = ctx.createLinearGradient(
                holeCenter.x,
                holeCenter.y - radius * helpers.scale,
                holeCenter.x,
                holeCenter.y + radius * helpers.scale,
            );
            holeGrd.addColorStop(0, '#555555');
            holeGrd.addColorStop(1, '#0A0A0A');
            ctx.fillStyle = holeGrd;
            ctx.fill();
        }
        ctx.stroke();
    }
}

/**
 * Hull: A long, low, shallow oval trough of natural onyx (canoe / canoa).
 * Follows stadium footprint (straight sides, rounded ends), leaning walls,
 * thin rim with an inner hollow, recessed floor, and soft banding.
 */
function drawHull(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const lengthW = Math.max(geo.W, 10);
    const depthD = Math.max(geo.D, 4);
    const heightH = Math.max(geo.H, 1);

    const radius = depthD / 2;
    const straightL = Math.max(0, lengthW - depthD);
    const cx0 = lengthW / 2;
    const cz0 = depthD / 2;

    // Sample stadium footprint with 56 points
    // Starting on the back straight edge (z = depthD) so visible front quads form a single contiguous interval
    const N = 56;
    const arcLen = Math.PI * radius;
    const totalPerimeter = 2 * straightL + 2 * arcLen;

    interface PerimeterPt {
        x: number;
        z: number;
        nx: number;
        nz: number;
    }

    const basePts: PerimeterPt[] = [];
    for (let i = 0; i < N; i++) {
        const s = (i / N) * totalPerimeter;
        let x = 0;
        let z = 0;
        let nx = 0;
        let nz = 0;

        if (s < straightL) {
            // 1. Back straight edge (z = depthD, x goes from cx0 + straightL / 2 down to cx0 - straightL / 2)
            const sBack = s;
            x = radius + straightL - sBack;
            z = depthD;
            nx = 0;
            nz = 1;
        } else if (s < straightL + arcLen) {
            // 2. Left semicircle (around center (radius, cz0), theta from pi/2 to 3pi/2)
            const sArc = s - straightL;
            const theta = Math.PI / 2 + (sArc / arcLen) * Math.PI;
            x = radius + radius * Math.cos(theta);
            z = cz0 + radius * Math.sin(theta);
            nx = Math.cos(theta);
            nz = Math.sin(theta);
        } else if (s < 2 * straightL + arcLen) {
            // 3. Front straight edge (z = 0, x goes from radius up to radius + straightL)
            const sFront = s - (straightL + arcLen);
            x = radius + sFront;
            z = 0;
            nx = 0;
            nz = -1;
        } else {
            // 4. Right semicircle (around center (radius + straightL, cz0), theta from -pi/2 to pi/2)
            const sArc = s - (2 * straightL + arcLen);
            const theta = -Math.PI / 2 + (sArc / arcLen) * Math.PI;
            x = radius + straightL + radius * Math.cos(theta);
            z = cz0 + radius * Math.sin(theta);
            nx = Math.cos(theta);
            nz = Math.sin(theta);
        }

        basePts.push({ x, z, nx, nz });
    }

    // Top footprint: 4% larger than base, walls lean outward slightly
    const topScale = 1.04;
    const insetRim = 0.06 * depthD;
    const insetFloor = insetRim + 0.10 * depthD;
    const floorY = heightH * 0.65; // lowered by 35% of H

    const ptsBase = basePts.map(p => ({ x: p.x, y: 0, z: p.z }));
    const ptsTop = basePts.map(p => ({
        x: cx0 + (p.x - cx0) * topScale,
        y: heightH,
        z: cz0 + (p.z - cz0) * topScale,
    }));
    const ptsInnerTop = ptsTop.map((p, idx) => ({
        x: p.x - basePts[idx].nx * insetRim,
        y: heightH,
        z: p.z - basePts[idx].nz * insetRim,
    }));
    const ptsFloor = ptsTop.map((p, idx) => ({
        x: p.x - basePts[idx].nx * insetFloor,
        y: floorY,
        z: p.z - basePts[idx].nz * insetFloor,
    }));

    // Project all point sets to 2D canvas coordinates
    const pBase2D = ptsBase.map(p => toCanvas(helpers, p.x, p.y, p.z));
    const pTop2D = ptsTop.map(p => toCanvas(helpers, p.x, p.y, p.z));
    const pInnerTop2D = ptsInnerTop.map(p => toCanvas(helpers, p.x, p.y, p.z));
    const pFloor2D = ptsFloor.map(p => toCanvas(helpers, p.x, p.y, p.z));

    // Determine visibility of each side wall quad
    const isQuadVis: boolean[] = [];
    for (let k = 0; k < N; k++) {
        const next = (k + 1) % N;
        const p0 = pBase2D[k];
        const p1 = pBase2D[next];
        const p3 = pTop2D[k];
        const cross = (p1.x - p0.x) * (p3.y - p0.y) - (p1.y - p0.y) * (p3.x - p0.x);
        isQuadVis.push(cross < -0.001);
    }

    // Identify the contiguous chain of visible quads
    let startK = -1;
    for (let k = 0; k < N; k++) {
        const prev = (k - 1 + N) % N;
        if (isQuadVis[k] && !isQuadVis[prev]) {
            startK = k;
            break;
        }
    }
    const visibleIndices: number[] = [];
    if (startK !== -1) {
        let curr = startK;
        while (isQuadVis[curr]) {
            visibleIndices.push(curr);
            curr = (curr + 1) % N;
            if (curr === startK) break;
        }
    }

    // 1. Fill visible side wall quads by normal direction
    for (const k of visibleIndices) {
        const next = (k + 1) % N;
        const p0 = pBase2D[k];
        const p1 = pBase2D[next];
        const p2 = pTop2D[next];
        const p3 = pTop2D[k];

        const midNx = (basePts[k].nx + basePts[next].nx) / 2;
        const midNz = (basePts[k].nz + basePts[next].nz) / 2;
        const isLeft = midNx < midNz;
        const fillColor = isLeft ? helpers.colorLeft : helpers.colorRight;
        const shadeOverlay = isLeft ? 'rgba(0, 0, 0, 0.35)' : 'rgba(0, 0, 0, 0.15)';

        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.closePath();

        if (helpers.isWireframe) {
            ctx.fillStyle = 'rgba(0,0,0,0)';
            ctx.fill();
        } else if (helpers.hexPattern) {
            ctx.fillStyle = helpers.hexPattern;
            ctx.fill();
            ctx.fillStyle = shadeOverlay;
            ctx.fill();
        } else {
            ctx.fillStyle = fillColor;
            ctx.fill();
            // Tiny stroke matching fill to prevent subpixel antialiasing seams
            ctx.strokeStyle = fillColor;
            ctx.lineWidth = 0.5;
            ctx.stroke();
        }
    }

    // 2. Stroke silhouette on outer body (profile sides and bottom curve on table)
    if (visibleIndices.length > 0) {
        const sK = visibleIndices[0];
        const eK = (visibleIndices[visibleIndices.length - 1] + 1) % N;

        ctx.save();
        ctx.strokeStyle = helpers.colorOutline ?? '#111111';
        ctx.lineWidth = helpers.lineWidth ?? 5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pTop2D[sK].x, pTop2D[sK].y);
        ctx.lineTo(pBase2D[sK].x, pBase2D[sK].y);
        for (let i = 0; i < visibleIndices.length; i++) {
            const nextK = (visibleIndices[i] + 1) % N;
            ctx.lineTo(pBase2D[nextK].x, pBase2D[nextK].y);
        }
        ctx.lineTo(pTop2D[eK].x, pTop2D[eK].y);
        ctx.stroke();
        ctx.restore();
    }

    // 3. One soft band line along the outside wall
    if (!helpers.isWireframe && visibleIndices.length > 0) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < visibleIndices.length; i++) {
            const k = visibleIndices[i];
            const bx = ptsBase[k].x * 0.58 + ptsTop[k].x * 0.42;
            const bz = ptsBase[k].z * 0.58 + ptsTop[k].z * 0.42;
            const pt = toCanvas(helpers, bx, heightH * 0.42, bz);
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
        }
        const eK = (visibleIndices[visibleIndices.length - 1] + 1) % N;
        const endBx = ptsBase[eK].x * 0.58 + ptsTop[eK].x * 0.42;
        const endBz = ptsBase[eK].z * 0.58 + ptsTop[eK].z * 0.42;
        const endPt = toCanvas(helpers, endBx, heightH * 0.42, endBz);
        ctx.lineTo(endPt.x, endPt.y);

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = Math.max(1.5, (helpers.lineWidth ?? 5) * 0.4);
        ctx.stroke();
        ctx.restore();
    }

    // 4. Shallow hollow interior: inner polygon filled one shade darker than colorTop
    ctx.beginPath();
    for (let k = 0; k < N; k++) {
        if (k === 0) ctx.moveTo(pInnerTop2D[k].x, pInnerTop2D[k].y);
        else ctx.lineTo(pInnerTop2D[k].x, pInnerTop2D[k].y);
    }
    ctx.closePath();

    if (helpers.isWireframe) {
        ctx.fillStyle = 'rgba(0,0,0,0)';
        ctx.fill();
    } else if (helpers.hexPattern) {
        ctx.fillStyle = helpers.hexPattern;
        ctx.fill();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
        ctx.fill();
    } else {
        // colorRight is the intermediate shade between colorTop and colorLeft
        ctx.fillStyle = helpers.colorRight;
        ctx.fill();
    }

    // 5. Floor: second inner polygon in colorLeft
    ctx.beginPath();
    for (let k = 0; k < N; k++) {
        if (k === 0) ctx.moveTo(pFloor2D[k].x, pFloor2D[k].y);
        else ctx.lineTo(pFloor2D[k].x, pFloor2D[k].y);
    }
    ctx.closePath();

    if (helpers.isWireframe) {
        ctx.fillStyle = 'rgba(0,0,0,0)';
        ctx.fill();
    } else if (helpers.hexPattern) {
        ctx.fillStyle = helpers.hexPattern;
        ctx.fill();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fill();
    } else {
        ctx.fillStyle = helpers.colorLeft;
        ctx.fill();
    }
    if (!helpers.isWireframe) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
        ctx.lineWidth = Math.max(1, (helpers.lineWidth ?? 5) * 0.3);
        ctx.stroke();
        ctx.restore();
    }

    // 6. Rim: outer top polygon minus inner polygon, filled with colorTop using even-odd rule
    ctx.beginPath();
    for (let k = 0; k < N; k++) {
        if (k === 0) ctx.moveTo(pTop2D[k].x, pTop2D[k].y);
        else ctx.lineTo(pTop2D[k].x, pTop2D[k].y);
    }
    ctx.closePath();

    for (let k = 0; k < N; k++) {
        if (k === 0) ctx.moveTo(pInnerTop2D[k].x, pInnerTop2D[k].y);
        else ctx.lineTo(pInnerTop2D[k].x, pInnerTop2D[k].y);
    }
    ctx.closePath();

    if (helpers.isWireframe) {
        ctx.fillStyle = 'rgba(0,0,0,0)';
        ctx.fill('evenodd');
    } else if (helpers.hexPattern) {
        ctx.fillStyle = helpers.hexPattern;
        ctx.fill('evenodd');
        ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.fill('evenodd');
    } else {
        ctx.fillStyle = helpers.colorTop;
        ctx.fill('evenodd');
    }

    // 7. Outline strokes on the outer and inner rim
    ctx.save();
    ctx.strokeStyle = helpers.colorOutline ?? '#111111';
    ctx.lineWidth = helpers.lineWidth ?? 5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    ctx.beginPath();
    for (let k = 0; k < N; k++) {
        if (k === 0) ctx.moveTo(pTop2D[k].x, pTop2D[k].y);
        else ctx.lineTo(pTop2D[k].x, pTop2D[k].y);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.beginPath();
    for (let k = 0; k < N; k++) {
        if (k === 0) ctx.moveTo(pInnerTop2D[k].x, pInnerTop2D[k].y);
        else ctx.lineTo(pInnerTop2D[k].x, pInnerTop2D[k].y);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.restore();
}

/**
 * Tower Lamp: A chunky stone post (or stone tube if round) with a vertical light slit on one face.
 */
function drawLampTower(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const pref = resolveShapePreference(helpers, 'post');
    if (pref === 'tube') {
        drawStoneTube(ctx, geo, helpers, { hasSlit: true });
    } else {
        drawStonePost(ctx, geo, helpers, { isChunky: true, hasSlit: true });
    }
}

/**
 * Table Lamp: A natural stone tube (round), stone cube (cube or W, H, D within 25%),
 * or stone post (squared), with a thin power cord leaving the foot.
 */
function drawLampTable(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const pref = resolveShapePreference(helpers, 'tube');
    const maxDim = Math.max(geo.W, geo.H, geo.D);
    const minDim = Math.min(geo.W, geo.H, geo.D);
    const isWithin25 = maxDim > 0 && (maxDim - minDim) / maxDim <= 0.25;

    if (pref === 'cube' || isWithin25) {
        drawStonePost(ctx, geo, helpers, { isCube: true, hasCordFoot: true });
    } else if (pref === 'post') {
        drawStonePost(ctx, geo, helpers, { hasCordFoot: true });
    } else {
        drawStoneTube(ctx, geo, helpers, { hasCordFoot: true });
    }
}

/**
 * Floor Lamp: A natural stone post (or stone tube if round) standing on the floor.
 */
function drawLampFloor(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const pref = resolveShapePreference(helpers, 'post');
    if (pref === 'tube') {
        drawStoneTube(ctx, geo, helpers);
    } else {
        drawStonePost(ctx, geo, helpers);
    }
}

/**
 * Pendant Lamp: A natural stone tube (or post if squared) hung from a thin cord
 * to the canvas top with a ceiling cap, and light shining out of the open bottom.
 */
function drawLampPendant(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const pref = resolveShapePreference(helpers, 'tube');
    if (pref === 'post' || pref === 'cube') {
        drawStonePost(ctx, geo, helpers, { hasCordTop: true, openBottom: true });
    } else {
        drawStoneTube(ctx, geo, helpers, { hasCordTop: true, openBottom: true });
    }
}

/**
 * Plain Stone Tube: A hollow cylinder of natural stone.
 */
function drawTube(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    drawStoneTube(ctx, geo, helpers);
}

/**
 * Yin-Yang Rectangular Fountain: Broad low rectangular water basin trough at base
 * with horizontal carved fluting, dual rectangular support plinths, and twin vertical
 * rectangular monolith slabs featuring dense horizontal fluted ribs and a central
 * vertical S-curve / Yin-Yang dividing fissure. (e.g. AN8261MAMO, AN8262OOOH).
 */
function drawFountainYinYangRect(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const { W, H, D } = geo;

    const yBasin = 0.18 * H;
    const yPool = 0.14 * H;
    const yPlinth = 0.22 * H;

    // 1. Broad Low Rectangular Water Basin Trough at Base (y = 0 to yBasin)
    // Outer front face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: 0, z: D },
            { x: W, y: 0, z: D },
            { x: W, y: yBasin, z: D },
            { x: 0, y: yBasin, z: D },
        ],
        helpers.colorRight,
    );
    // Outer right face
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: W, y: 0, z: 0 },
            { x: W, y: 0, z: D },
            { x: W, y: yBasin, z: D },
            { x: W, y: yBasin, z: 0 },
        ],
        helpers.colorRight,
    );

    // Front horizontal fluting grooves along basin facade
    ctx.save();
    ctx.lineWidth = Math.max(1, (helpers.lineWidth ?? 1.8) * 0.7);
    ctx.strokeStyle = helpers.colorOutline ?? '#111111';
    for (const yh of [0.04 * H, 0.08 * H, 0.12 * H, 0.16 * H]) {
        const p1 = toCanvas(helpers, 0, yh, D);
        const p2 = toCanvas(helpers, W, yh, D);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    }
    ctx.restore();

    // Top Rim of Basin
    const rimW = 0.07 * W;
    const rimD = 0.09 * D;
    // Front rim top
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: yBasin, z: D - rimD },
            { x: W, y: yBasin, z: D - rimD },
            { x: W, y: yBasin, z: D },
            { x: 0, y: yBasin, z: D },
        ],
        helpers.colorTop,
    );
    // Right rim top
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: W - rimW, y: yBasin, z: 0 },
            { x: W, y: yBasin, z: 0 },
            { x: W, y: yBasin, z: D },
            { x: W - rimW, y: yBasin, z: D },
        ],
        helpers.colorTop,
    );
    // Left rim top
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0, y: yBasin, z: 0 },
            { x: rimW, y: yBasin, z: 0 },
            { x: rimW, y: yBasin, z: D },
            { x: 0, y: yBasin, z: D },
        ],
        helpers.colorTop,
    );

    // Recessed Water Pool Surface
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: rimW, y: yPool, z: rimD },
            { x: W - rimW, y: yPool, z: rimD },
            { x: W - rimW, y: yPool, z: D - rimD },
            { x: rimW, y: yPool, z: D - rimD },
        ],
        '#67E8F9',
        'rgba(6, 182, 212, 0.4)',
    );

    // 2. Dual Plinth Blocks supporting the vertical monoliths
    const plinthZ0 = 0.35 * D, plinthZ1 = 0.65 * D;
    // Left plinth
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0.20 * W, y: yPool, z: plinthZ1 },
            { x: 0.46 * W, y: yPool, z: plinthZ1 },
            { x: 0.46 * W, y: yPlinth, z: plinthZ1 },
            { x: 0.20 * W, y: yPlinth, z: plinthZ1 },
        ],
        helpers.colorRight,
    );
    // Right plinth
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: 0.54 * W, y: yPool, z: plinthZ1 },
            { x: 0.80 * W, y: yPool, z: plinthZ1 },
            { x: 0.80 * W, y: yPlinth, z: plinthZ1 },
            { x: 0.54 * W, y: yPlinth, z: plinthZ1 },
        ],
        helpers.colorRight,
    );

    // 3. Twin Rectangular Monolith Slabs with Central Yin-Yang Seam
    const mZ0 = 0.38 * D, mZ1 = 0.62 * D;
    const mLeftX = 0.18 * W;
    const mRightX = 0.82 * W;
    const STEPS = 16;
    const yTop = 1.0 * H;

    // Seam coordinate function
    function getSeamX(u: number): number {
        return 0.50 * W + 0.085 * W * Math.sin(2 * Math.PI * u);
    }

    const gapHalf = 0.018 * W;

    // Draw Right Monolith Outer Side
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: mRightX, y: yPlinth, z: mZ0 },
            { x: mRightX, y: yPlinth, z: mZ1 },
            { x: mRightX, y: yTop, z: mZ1 },
            { x: mRightX, y: yTop, z: mZ0 },
        ],
        helpers.colorRight,
    );

    // Draw Left Monolith Outer Side
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: mLeftX, y: yPlinth, z: mZ0 },
            { x: mLeftX, y: yPlinth, z: mZ1 },
            { x: mLeftX, y: yTop, z: mZ1 },
            { x: mLeftX, y: yTop, z: mZ0 },
        ],
        helpers.colorLeft,
    );

    // Draw Front Facets for Left Monolith
    for (let i = 0; i < STEPS; i++) {
        const u0 = i / STEPS;
        const u1 = (i + 1) / STEPS;
        const y0 = yPlinth + (yTop - yPlinth) * u0;
        const y1 = yPlinth + (yTop - yPlinth) * u1;
        const sX0 = getSeamX(u0) - gapHalf;
        const sX1 = getSeamX(u1) - gapHalf;

        drawPolygonFace(
            ctx,
            helpers,
            [
                { x: mLeftX, y: y0, z: mZ1 },
                { x: sX0, y: y0, z: mZ1 },
                { x: sX1, y: y1, z: mZ1 },
                { x: mLeftX, y: y1, z: mZ1 },
            ],
            helpers.colorRight,
        );
    }

    // Draw Front Facets for Right Monolith
    for (let i = 0; i < STEPS; i++) {
        const u0 = i / STEPS;
        const u1 = (i + 1) / STEPS;
        const y0 = yPlinth + (yTop - yPlinth) * u0;
        const y1 = yPlinth + (yTop - yPlinth) * u1;
        const sX0 = getSeamX(u0) + gapHalf;
        const sX1 = getSeamX(u1) + gapHalf;

        drawPolygonFace(
            ctx,
            helpers,
            [
                { x: sX0, y: y0, z: mZ1 },
                { x: mRightX, y: y0, z: mZ1 },
                { x: mRightX, y: y1, z: mZ1 },
                { x: sX1, y: y1, z: mZ1 },
            ],
            helpers.colorRight,
        );
    }

    // Interior Yin-Yang Crevice Wall (Right wall of left monolith / Left wall of right monolith)
    for (let i = 0; i < STEPS; i++) {
        const u0 = i / STEPS;
        const u1 = (i + 1) / STEPS;
        const y0 = yPlinth + (yTop - yPlinth) * u0;
        const y1 = yPlinth + (yTop - yPlinth) * u1;
        const sX0 = getSeamX(u0) - gapHalf;
        const sX1 = getSeamX(u1) - gapHalf;

        drawPolygonFace(
            ctx,
            helpers,
            [
                { x: sX0, y: y0, z: mZ1 },
                { x: sX0, y: y0, z: mZ0 },
                { x: sX1, y: y1, z: mZ0 },
                { x: sX1, y: y1, z: mZ1 },
            ],
            helpers.colorLeft,
        );
    }

    // Top Slabs of Twin Monoliths
    const topSeamL = getSeamX(1.0) - gapHalf;
    const topSeamR = getSeamX(1.0) + gapHalf;
    // Left monolith top
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: mLeftX, y: yTop, z: mZ0 },
            { x: topSeamL, y: yTop, z: mZ0 },
            { x: topSeamL, y: yTop, z: mZ1 },
            { x: mLeftX, y: yTop, z: mZ1 },
        ],
        helpers.colorTop,
    );
    // Right monolith top
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: topSeamR, y: yTop, z: mZ0 },
            { x: mRightX, y: yTop, z: mZ0 },
            { x: mRightX, y: yTop, z: mZ1 },
            { x: topSeamR, y: yTop, z: mZ1 },
        ],
        helpers.colorTop,
    );

    // Horizontal Fluting Rib Lines across both monoliths
    ctx.save();
    ctx.lineWidth = Math.max(1, (helpers.lineWidth ?? 1.8) * 0.65);
    ctx.strokeStyle = helpers.colorOutline ?? '#111111';
    for (let i = 1; i < STEPS; i++) {
        const u = i / STEPS;
        const yh = yPlinth + (yTop - yPlinth) * u;
        const sL = getSeamX(u) - gapHalf;
        const sR = getSeamX(u) + gapHalf;

        // Left monolith rib
        const pL0 = toCanvas(helpers, mLeftX, yh, mZ1);
        const pL1 = toCanvas(helpers, sL, yh, mZ1);
        ctx.beginPath();
        ctx.moveTo(pL0.x, pL0.y);
        ctx.lineTo(pL1.x, pL1.y);
        ctx.stroke();

        // Right monolith rib
        const pR0 = toCanvas(helpers, sR, yh, mZ1);
        const pR1 = toCanvas(helpers, mRightX, yh, mZ1);
        ctx.beginPath();
        ctx.moveTo(pR0.x, pR0.y);
        ctx.lineTo(pR1.x, pR1.y);
        ctx.stroke();
    }
    ctx.restore();
}

/**
 * Angled Stone Couch / Armchair: Monolithic stone couch with compound angles:
 * backward-reclined backrest, inward-chamfered front base apron, outward-splayed
 * trapezoidal side flanks, sunken stone seat platform, and flat slab armrests. (EM326115OOOH).
 */
function drawCouchAngled(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const { W, H, D } = geo;

    const ySeat = 0.40 * H;
    const yArm = 0.65 * H;
    const yBack = 1.0 * H;

    // Floor base points (narrower footprint)
    const bX0 = 0.12 * W, bX1 = 0.88 * W;
    const bZ0 = 0.14 * D, bZ1 = 0.84 * D;

    // Top arm outer corners (flared outward)
    const armX0 = 0, armX1 = W;
    const armZ0 = 0.10 * D, armZ1 = 0.94 * D;

    // Seat front corners (reached by chamfered front apron)
    const sFrontZ = 0.94 * D;
    const sLeftX = 0.22 * W, sRightX = 0.78 * W;

    // 1. Inward-Chamfered Front Apron (from floor bZ1 up to seat sFrontZ)
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: bX0, y: 0, z: bZ1 },
            { x: bX1, y: 0, z: bZ1 },
            { x: sRightX, y: ySeat, z: sFrontZ },
            { x: sLeftX, y: ySeat, z: sFrontZ },
        ],
        helpers.colorRight,
    );

    // Front armrest lower chamfer panels
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: bX0, y: 0, z: bZ1 },
            { x: sLeftX, y: ySeat, z: sFrontZ },
            { x: sLeftX, y: yArm, z: sFrontZ },
            { x: armX0, y: yArm, z: armZ1 },
        ],
        helpers.colorRight,
    );
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: bX1, y: 0, z: bZ1 },
            { x: armX1, y: yArm, z: armZ1 },
            { x: sRightX, y: yArm, z: sFrontZ },
            { x: sRightX, y: ySeat, z: sFrontZ },
        ],
        helpers.colorRight,
    );

    // 2. Outward-Splayed Flanks
    // Right side flank (flares from bX1 at bottom to armX1 at armrest top)
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: bX1, y: 0, z: bZ0 },
            { x: bX1, y: 0, z: bZ1 },
            { x: armX1, y: yArm, z: armZ1 },
            { x: armX1, y: yArm, z: armZ0 },
        ],
        helpers.colorRight,
    );
    // Left side flank
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: bX0, y: 0, z: bZ0 },
            { x: bX0, y: 0, z: bZ1 },
            { x: armX0, y: yArm, z: armZ1 },
            { x: armX0, y: yArm, z: armZ0 },
        ],
        helpers.colorLeft,
    );

    // 3. Flat Slab Armrest Tops
    // Right armrest top
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: sRightX, y: yArm, z: armZ0 },
            { x: armX1, y: yArm, z: armZ0 },
            { x: armX1, y: yArm, z: armZ1 },
            { x: sRightX, y: yArm, z: sFrontZ },
        ],
        helpers.colorTop,
    );
    // Left armrest top
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: armX0, y: yArm, z: armZ0 },
            { x: sLeftX, y: yArm, z: armZ0 },
            { x: sLeftX, y: yArm, z: sFrontZ },
            { x: armX0, y: yArm, z: armZ1 },
        ],
        helpers.colorTop,
    );

    // Inner arm drops to seat
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: sRightX, y: ySeat, z: armZ0 },
            { x: sRightX, y: ySeat, z: sFrontZ },
            { x: sRightX, y: yArm, z: sFrontZ },
            { x: sRightX, y: yArm, z: armZ0 },
        ],
        helpers.colorLeft,
    );
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: sLeftX, y: ySeat, z: armZ0 },
            { x: sLeftX, y: ySeat, z: sFrontZ },
            { x: sLeftX, y: yArm, z: sFrontZ },
            { x: sLeftX, y: yArm, z: armZ0 },
        ],
        helpers.colorRight,
    );

    // 4. Sunken Seat Platform
    const backZ_bottom = 0.32 * D;
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: sLeftX, y: ySeat, z: backZ_bottom },
            { x: sRightX, y: ySeat, z: backZ_bottom },
            { x: sRightX, y: ySeat, z: sFrontZ },
            { x: sLeftX, y: ySeat, z: sFrontZ },
        ],
        helpers.colorTop,
    );

    // 5. Backward-Reclined Monolithic Backrest
    const backZ_top = 0.12 * D;
    const backX0 = 0.20 * W, backX1 = 0.80 * W;
    const backTopX0 = 0.22 * W, backTopX1 = 0.78 * W;

    // Front reclined face of backrest
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: sLeftX, y: ySeat, z: backZ_bottom },
            { x: sRightX, y: ySeat, z: backZ_bottom },
            { x: backTopX1, y: yBack, z: backZ_top },
            { x: backTopX0, y: yBack, z: backZ_top },
        ],
        helpers.colorRight,
    );

    // Right side of reclined backrest
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: sRightX, y: ySeat, z: backZ_bottom },
            { x: backTopX1, y: yBack, z: backZ_top },
            { x: backTopX1, y: yBack, z: backZ_top - 0.08 * D },
            { x: sRightX, y: ySeat, z: backZ_bottom - 0.08 * D },
        ],
        helpers.colorRight,
    );

    // Top beveled cap of backrest
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: backTopX0, y: yBack, z: backZ_top - 0.08 * D },
            { x: backTopX1, y: yBack, z: backZ_top - 0.08 * D },
            { x: backTopX1, y: yBack, z: backZ_top },
            { x: backTopX0, y: yBack, z: backZ_top },
        ],
        helpers.colorTop,
    );
}

/**
 * 90-Degree L-Shaped Bar: Two perpendicular counter wings meeting at a 90-degree corner apex,
 * with thick overhanging translucent mitered countertop, illuminated front facade panels,
 * and recessed dark toe-kick base. (TE32626HXFX).
 */
function drawBarLShaped(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const { W, H, D } = geo;

    const yPlinth = 0.10 * H;
    const yCounterBottom = 0.88 * H;
    const yTop = 1.0 * H;

    // Apex corner at (0.50 W, 0.88 D)
    const apex = { x: 0.50 * W, z: 0.88 * D };
    const leftWingEnd = { x: 0.08 * W, z: 0.36 * D };
    const rightWingEnd = { x: 0.92 * W, z: 0.36 * D };

    const cThick = 0.32 * Math.min(W, D);
    // Inner crotch corner
    const crotch = { x: 0.50 * W, z: 0.52 * D };
    const leftInnerEnd = { x: leftWingEnd.x + 0.22 * W, z: leftWingEnd.z - 0.16 * D };
    const rightInnerEnd = { x: rightWingEnd.x - 0.22 * W, z: rightWingEnd.z - 0.16 * D };

    // 1. Recessed Toe-Kick Plinth Base (y = 0 to yPlinth)
    const pInset = 0.04 * Math.min(W, D);
    const pApex = { x: apex.x, z: apex.z - pInset };
    const pLeft = { x: leftWingEnd.x + pInset * 0.7, z: leftWingEnd.z };
    const pRight = { x: rightWingEnd.x - pInset * 0.7, z: rightWingEnd.z };

    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: pLeft.x, y: 0, z: pLeft.z },
            { x: pApex.x, y: 0, z: pApex.z },
            { x: pApex.x, y: yPlinth, z: pApex.z },
            { x: pLeft.x, y: yPlinth, z: pLeft.z },
        ],
        '#0f172a',
    );
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: pApex.x, y: 0, z: pApex.z },
            { x: pRight.x, y: 0, z: pRight.z },
            { x: pRight.x, y: yPlinth, z: pRight.z },
            { x: pApex.x, y: yPlinth, z: pApex.z },
        ],
        '#1e293b',
    );

    // 2. Vertical Front Illuminated Onyx Facade Panels (yPlinth to yCounterBottom)
    // Left front panel (facing viewer left)
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: leftWingEnd.x, y: yPlinth, z: leftWingEnd.z },
            { x: apex.x, y: yPlinth, z: apex.z },
            { x: apex.x, y: yCounterBottom, z: apex.z },
            { x: leftWingEnd.x, y: yCounterBottom, z: leftWingEnd.z },
        ],
        helpers.colorLeft,
    );
    // Right front panel (facing viewer right)
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: apex.x, y: yPlinth, z: apex.z },
            { x: rightWingEnd.x, y: yPlinth, z: rightWingEnd.z },
            { x: rightWingEnd.x, y: yCounterBottom, z: rightWingEnd.z },
            { x: apex.x, y: yCounterBottom, z: apex.z },
        ],
        helpers.colorRight,
    );

    // Vertical bookmatched veining lines on front panels
    ctx.save();
    ctx.lineWidth = Math.max(1, (helpers.lineWidth ?? 1.8) * 0.6);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    for (let f = 0.2; f <= 0.8 && !helpers.noVeinLines; f += 0.2) {
        // Left panel vein
        const vxL = leftWingEnd.x + (apex.x - leftWingEnd.x) * f;
        const vzL = leftWingEnd.z + (apex.z - leftWingEnd.z) * f;
        const ptL0 = toCanvas(helpers, vxL, yPlinth, vzL);
        const ptL1 = toCanvas(helpers, vxL, yCounterBottom, vzL);
        ctx.beginPath();
        ctx.moveTo(ptL0.x, ptL0.y);
        ctx.lineTo(ptL1.x, ptL1.y);
        ctx.stroke();

        // Right panel vein
        const vxR = apex.x + (rightWingEnd.x - apex.x) * f;
        const vzR = apex.z + (rightWingEnd.z - apex.z) * f;
        const ptR0 = toCanvas(helpers, vxR, yPlinth, vzR);
        const ptR1 = toCanvas(helpers, vxR, yCounterBottom, vzR);
        ctx.beginPath();
        ctx.moveTo(ptR0.x, ptR0.y);
        ctx.lineTo(ptR1.x, ptR1.y);
        ctx.stroke();
    }
    ctx.restore();

    // End caps of wings
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: leftInnerEnd.x, y: yPlinth, z: leftInnerEnd.z },
            { x: leftWingEnd.x, y: yPlinth, z: leftWingEnd.z },
            { x: leftWingEnd.x, y: yCounterBottom, z: leftWingEnd.z },
            { x: leftInnerEnd.x, y: yCounterBottom, z: leftInnerEnd.z },
        ],
        helpers.colorLeft,
    );
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: rightWingEnd.x, y: yPlinth, z: rightWingEnd.z },
            { x: rightInnerEnd.x, y: yPlinth, z: rightInnerEnd.z },
            { x: rightInnerEnd.x, y: yCounterBottom, z: rightInnerEnd.z },
            { x: rightWingEnd.x, y: yCounterBottom, z: rightWingEnd.z },
        ],
        helpers.colorRight,
    );

    // 3. Thick Overhanging Countertop with 45° Mitered Chevron Seam (yCounterBottom to yTop)
    const oHang = 0.035 * Math.min(W, D);
    const oApex = { x: apex.x, z: apex.z + oHang };
    const oLeft = { x: leftWingEnd.x - oHang * 0.7, z: leftWingEnd.z };
    const oRight = { x: rightWingEnd.x + oHang * 0.7, z: rightWingEnd.z };

    // Countertop front drop edge (left)
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: oLeft.x, y: yCounterBottom, z: oLeft.z },
            { x: oApex.x, y: yCounterBottom, z: oApex.z },
            { x: oApex.x, y: yTop, z: oApex.z },
            { x: oLeft.x, y: yTop, z: oLeft.z },
        ],
        helpers.colorLeft,
    );
    // Countertop front drop edge (right)
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: oApex.x, y: yCounterBottom, z: oApex.z },
            { x: oRight.x, y: yCounterBottom, z: oRight.z },
            { x: oRight.x, y: yTop, z: oRight.z },
            { x: oApex.x, y: yTop, z: oApex.z },
        ],
        helpers.colorRight,
    );

    // Top surface left wing
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: leftInnerEnd.x, y: yTop, z: leftInnerEnd.z },
            { x: oLeft.x, y: yTop, z: oLeft.z },
            { x: oApex.x, y: yTop, z: oApex.z },
            { x: crotch.x, y: yTop, z: crotch.z },
        ],
        helpers.colorTop,
    );
    // Top surface right wing
    drawPolygonFace(
        ctx,
        helpers,
        [
            { x: crotch.x, y: yTop, z: crotch.z },
            { x: oApex.x, y: yTop, z: oApex.z },
            { x: oRight.x, y: yTop, z: oRight.z },
            { x: rightInnerEnd.x, y: yTop, z: rightInnerEnd.z },
        ],
        helpers.colorTop,
    );

    // 45° Mitered Chevron Seam Line on Countertop
    ctx.save();
    ctx.lineWidth = Math.max(1, (helpers.lineWidth ?? 1.8) * 0.8);
    ctx.strokeStyle = helpers.colorOutline ?? '#111111';
    const pCrotch = toCanvas(helpers, crotch.x, yTop, crotch.z);
    const pApexTop = toCanvas(helpers, oApex.x, yTop, oApex.z);
    ctx.beginPath();
    ctx.moveTo(pCrotch.x, pCrotch.y);
    ctx.lineTo(pApexTop.x, pApexTop.y);
    ctx.stroke();
    ctx.restore();
}

// ── Round Sconces 3 Pieces Set (TE8265MHDD) ─────────────────────────────────

export interface SconceDiscLayout {
    cx: number;
    cy: number;
    r: number;
    diameter: number;
}

/**
 * Interprets the three numeric dimension columns (w_cm, h_cm, d_cm) as the
 * diameters of the 3 circular wall sconces in descending order (e.g. 100, 75, 50 cm).
 */
export function extractSconceDiameters(w_cm: number, h_cm: number, d_cm: number): [number, number, number] {
    const vals = [w_cm, h_cm, d_cm]
        .filter(v => typeof v === 'number' && Number.isFinite(v) && v > 0)
        .sort((a, b) => b - a);
    if (vals.length >= 3) return [vals[0], vals[1], vals[2]];
    if (vals.length === 2) return [vals[0], vals[1], Math.max(12, Math.round(vals[1] * 0.67))];
    if (vals.length === 1) return [vals[0], Math.max(15, Math.round(vals[0] * 0.75)), Math.max(12, Math.round(vals[0] * 0.5))];
    return [100, 75, 50];
}

/**
 * Computes non-overlapping 3D wall coordinates for a staggered 3-piece circular sconce cluster:
 * large disc upper-left, medium disc upper-right, small disc lower-center.
 * All discs lie on z in [0, D] with composite bounding box [0..W] x [0..H] x [0..D].
 */
export function computeSconceSetLayout(
    d1: number,
    d2: number,
    d3: number,
): { W: number; H: number; D: number; discs: [SconceDiscLayout, SconceDiscLayout, SconceDiscLayout] } {
    const r1 = d1 / 2;
    const r2 = d2 / 2;
    const r3 = d3 / 2;
    const D = Math.max(6, Math.min(12, Math.round(d1 * 0.08)));
    const gap = Math.max(8, d1 * 0.14);

    const x1 = r1;
    const y1Raw = 0;

    // Account for isometric -0.5 * x screen lift so Disc 2 visually sits slightly below Disc 1's top
    const x2 = d1 + gap + r2;
    const y2Raw = y1Raw + (r1 - r2) - 0.5 * (x2 - x1) - 0.08 * d1;

    // Lower intersection of circles C1 (radius r1+r3+gap) and C2 (radius r2+r3+gap)
    const dx12 = x2 - x1;
    const dy12 = y2Raw - y1Raw;
    const d12 = Math.hypot(dx12, dy12) || 1;
    const ux = dx12 / d12;
    const uy = dy12 / d12;
    const req13 = r1 + r3 + gap;
    const req23 = r2 + r3 + gap;
    const a = (req13 * req13 - req23 * req23 + d12 * d12) / (2 * d12);
    const hTri = Math.sqrt(Math.max(0, req13 * req13 - a * a));
    // Pick downward normal (+uy, -ux) so Disc 3 sits tucked underneath C1 and C2
    const x3 = Math.max(r3, x1 + a * ux + hTri * uy);
    const y3Raw = y1Raw + a * uy - hTri * ux;

    const minY = Math.min(y1Raw - r1, y2Raw - r2, y3Raw - r3);

    const y1 = y1Raw - minY;
    const y2 = y2Raw - minY;
    const y3 = y3Raw - minY;

    const W = Math.max(x1 + r1, x2 + r2, x3 + r3);
    const H = Math.max(y1 + r1, y2 + r2, y3 + r3);

    return {
        W,
        H,
        D,
        discs: [
            { cx: x1, cy: y1, r: r1, diameter: d1 },
            { cx: x2, cy: y2, r: r2, diameter: d2 },
            { cx: x3, cy: y3, r: r3, diameter: d3 },
        ],
    };
}

function parseHexRgb(hex: string): [number, number, number] | null {
    const clean = (hex || '').trim().replace(/^#/, '');
    if (clean.length !== 6) return null;
    const n = parseInt(clean, 16);
    if (Number.isNaN(n)) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function sampleSconceRgb(
    helpers: AxoDrawHelpers,
    normU: number,
    normV: number,
    fallbackRgb: [number, number, number],
): [number, number, number] {
    const list = helpers.parsedHexList;
    if (!list || list.length === 0) return fallbackRgb;
    const cols = helpers.tCols || 60;
    const rows = helpers.tRows || 60;
    const fx = Math.max(0, Math.min(cols - 1, normU * (cols - 1)));
    const fy = Math.max(0, Math.min(rows - 1, normV * (rows - 1)));
    const c0 = Math.floor(fx);
    const r0 = Math.floor(fy);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tx = fx - c0;
    const ty = fy - r0;

    const read = (c: number, r: number): [number, number, number] => {
        const raw = list[r * cols + c] || '';
        const uc = raw.toUpperCase().replace('#', '');
        if (!uc || uc === 'FFFFFF' || uc === 'FEFEFE' || uc === 'FDFDFD' || uc === 'FCFFFF' || uc === 'FFFFF7') {
            return fallbackRgb;
        }
        return parseHexRgb(raw) ?? fallbackRgb;
    };

    const p00 = read(c0, r0);
    const p10 = read(c1, r0);
    const p01 = read(c0, r1);
    const p11 = read(c1, r1);

    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;

    return [
        Math.round(p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11),
        Math.round(p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11),
        Math.round(p00[2] * w00 + p10[2] * w10 + p01[2] * w01 + p11[2] * w11),
    ];
}

function sampleSconceColor(
    helpers: AxoDrawHelpers,
    normU: number,
    normV: number,
    fallback: string,
): string {
    const fb = parseHexRgb(fallback) ?? [208, 204, 180];
    const [r, g, b] = sampleSconceRgb(helpers, normU, normV, fb);
    return `rgb(${r},${g},${b})`;
}

/**
 * Renders a smooth bookmatched stone texture onto a tiny offscreen canvas so the
 * front disc face uses hardware bilinear filtering with zero grid seams or blocks.
 */
function buildBookmatchedDiscTextureCanvas(
    helpers: AxoDrawHelpers,
    fallbackHex: string,
    size = 80,
): HTMLCanvasElement | null {
    if (typeof document === 'undefined' || !helpers.parsedHexList?.length) return null;
    const tex = document.createElement('canvas');
    tex.width = size;
    tex.height = size;
    const tCtx = tex.getContext('2d');
    if (!tCtx) return null;

    const fb = parseHexRgb(fallbackHex) ?? [208, 204, 180];
    const imgData = tCtx.createImageData(size, size);
    const data = imgData.data;

    for (let py = 0; py < size; py++) {
        const ny = 1 - ((py + 0.5) / size) * 2;
        for (let px = 0; px < size; px++) {
            const nx = ((px + 0.5) / size) * 2 - 1;
            const u = 0.5 + Math.abs(nx) * 0.46;
            const v = 0.5 - ny * 0.46;
            const [r, g, b] = sampleSconceRgb(helpers, u, v, fb);
            const idx = (py * size + px) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 255;
        }
    }

    tCtx.putImageData(imgData, 0, 0);
    return tex;
}

function getSconceStoneFallback(helpers: AxoDrawHelpers, defaultColor: string): string {
    const list = helpers.parsedHexList;
    if (list && list.length > 0) {
        for (const c of list) {
            const uc = c.toUpperCase().replace('#', '');
            if (uc !== 'FFFFFF' && uc !== 'FEFEFE' && uc !== 'FDFDFD' && uc !== 'FCFFFF' && uc !== 'FFFFF7') {
                return c.startsWith('#') ? c : `#${c}`;
            }
        }
    }
    return defaultColor;
}

/**
 * Renders 3 circular wall-mounted onyx sconces at true proportional diameters,
 * with thin 3D cylindrical rims, bookmatched stone faces, and soft backlit wall glow.
 */
function drawSconceSet(
    ctx: CanvasRenderingContext2D,
    _geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const raw = helpers.rawDimensions;
    const [d1, d2, d3] = extractSconceDiameters(raw?.w ?? 100, raw?.h ?? 75, raw?.d ?? 50);
    const { D, discs } = computeSconceSetLayout(d1, d2, d3);

    const stoneFallback = getSconceStoneFallback(helpers, helpers.colorRight || '#D0CCB4');
    const discTex = !helpers.isWireframe ? buildBookmatchedDiscTextureCanvas(helpers, stoneFallback, 84) : null;
    // Paint back-to-front: medium (upper-right), large (upper-left), small (lower-center)
    const drawOrder: ReadonlyArray<SconceDiscLayout> = [discs[1], discs[0], discs[2]];
    const N = 52;
    const M = 28;
    const tStart = Math.PI / 4;
    const tEnd = (5 * Math.PI) / 4;

    for (const disc of drawOrder) {
        const { cx, cy, r } = disc;

        // 1. Subtle backlit wall halo behind disc (solid mode only)
        if (!helpers.isWireframe) {
            const cBack = toCanvas(helpers, cx, cy, D);
            const haloR = r * helpers.scale * 1.16;
            const halo = ctx.createRadialGradient(cBack.x, cBack.y, r * helpers.scale * 0.55, cBack.x, cBack.y, haloR);
            halo.addColorStop(0, 'rgba(255, 244, 214, 0.42)');
            halo.addColorStop(1, 'rgba(255, 244, 214, 0)');
            ctx.save();
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(cBack.x, cBack.y, haloR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 2. Thin 3D cylindrical rim (upper-left visible mantle from z = D to z = 0)
        const backMantlePts: AxoPoint2D[] = [];
        const frontMantlePts: AxoPoint2D[] = [];
        for (let i = 0; i <= M; i++) {
            const t = tStart + (i / M) * (tEnd - tStart);
            const x = cx + r * Math.cos(t);
            const y = cy + r * Math.sin(t);
            backMantlePts.push(toCanvas(helpers, x, y, D));
            frontMantlePts.push(toCanvas(helpers, x, y, 0));
        }

        if (helpers.isWireframe) {
            ctx.beginPath();
            ctx.moveTo(frontMantlePts[0].x, frontMantlePts[0].y);
            ctx.lineTo(backMantlePts[0].x, backMantlePts[0].y);
            for (let i = 1; i <= M; i++) ctx.lineTo(backMantlePts[i].x, backMantlePts[i].y);
            ctx.lineTo(frontMantlePts[M].x, frontMantlePts[M].y);
            for (let i = M - 1; i >= 0; i--) ctx.lineTo(frontMantlePts[i].x, frontMantlePts[i].y);
            ctx.closePath();
            ctx.fillStyle = 'rgba(0,0,0,0)';
            ctx.fill();
        } else {
            for (let i = 0; i < M; i++) {
                const tMid = tStart + ((i + 0.5) / M) * (tEnd - tStart);
                const u = 0.5 + 0.44 * Math.cos(tMid);
                const v = 0.5 - 0.44 * Math.sin(tMid);
                const col = helpers.parsedHexList?.length
                    ? sampleSconceColor(helpers, u, v, helpers.colorLeft || stoneFallback)
                    : (helpers.colorLeft || stoneFallback);

                ctx.beginPath();
                ctx.moveTo(frontMantlePts[i].x, frontMantlePts[i].y);
                ctx.lineTo(frontMantlePts[i + 1].x, frontMantlePts[i + 1].y);
                ctx.lineTo(backMantlePts[i + 1].x, backMantlePts[i + 1].y);
                ctx.lineTo(backMantlePts[i].x, backMantlePts[i].y);
                ctx.closePath();
                ctx.fillStyle = col;
                ctx.fill();
            }

            const shGrd = ctx.createLinearGradient(
                frontMantlePts[M].x,
                frontMantlePts[M].y,
                frontMantlePts[0].x,
                frontMantlePts[0].y,
            );
            shGrd.addColorStop(0, 'rgba(0, 0, 0, 0.24)');
            shGrd.addColorStop(1, 'rgba(255, 255, 255, 0.16)');
            ctx.beginPath();
            ctx.moveTo(frontMantlePts[0].x, frontMantlePts[0].y);
            ctx.lineTo(backMantlePts[0].x, backMantlePts[0].y);
            for (let i = 1; i <= M; i++) ctx.lineTo(backMantlePts[i].x, backMantlePts[i].y);
            ctx.lineTo(frontMantlePts[M].x, frontMantlePts[M].y);
            for (let i = M - 1; i >= 0; i--) ctx.lineTo(frontMantlePts[i].x, frontMantlePts[i].y);
            ctx.closePath();
            ctx.fillStyle = shGrd;
            ctx.fill();
        }

        // Stroke outer back edge silhouette
        ctx.beginPath();
        ctx.moveTo(frontMantlePts[0].x, frontMantlePts[0].y);
        ctx.lineTo(backMantlePts[0].x, backMantlePts[0].y);
        for (let i = 1; i <= M; i++) ctx.lineTo(backMantlePts[i].x, backMantlePts[i].y);
        ctx.lineTo(frontMantlePts[M].x, frontMantlePts[M].y);
        ctx.stroke();

        // 3. Front circular stone face at z = 0
        const frontCirclePts: AxoPoint2D[] = [];
        for (let i = 0; i < N; i++) {
            const a = (i / N) * Math.PI * 2;
            frontCirclePts.push(toCanvas(helpers, cx + r * Math.cos(a), cy + r * Math.sin(a), 0));
        }

        const traceFrontCircle = () => {
            ctx.beginPath();
            ctx.moveTo(frontCirclePts[0].x, frontCirclePts[0].y);
            for (let i = 1; i < N; i++) ctx.lineTo(frontCirclePts[i].x, frontCirclePts[i].y);
            ctx.closePath();
        };

        if (helpers.isWireframe) {
            traceFrontCircle();
            ctx.fillStyle = 'rgba(0,0,0,0)';
            ctx.fill();
            ctx.stroke();

            // Subtle bookmatched vein lines in wireframe mode
            ctx.save();
            ctx.globalAlpha = 0.45;
            ctx.lineWidth = Math.max(1, (helpers.lineWidth ?? 1.8) * 0.65);
            for (const xOff of [-0.14, 0.14]) {
                ctx.beginPath();
                const steps = 10;
                for (let k = 0; k <= steps; k++) {
                    const t = k / steps;
                    const ny = -0.82 + 1.64 * t;
                    const wave = Math.sin(t * Math.PI * 2.5) * 0.04;
                    const pt = toCanvas(helpers, cx + r * (xOff + wave), cy + r * ny, 0);
                    if (k === 0) ctx.moveTo(pt.x, pt.y);
                    else ctx.lineTo(pt.x, pt.y);
                }
                ctx.stroke();
            }
            ctx.restore();
        } else {
            ctx.save();
            traceFrontCircle();
            ctx.clip();

            if (discTex) {
                const texSize = discTex.width;
                const pO = toCanvas(helpers, cx - r, cy + r, 0);
                const pX = toCanvas(helpers, cx + r, cy + r, 0);
                const pY = toCanvas(helpers, cx - r, cy - r, 0);
                ctx.save();
                ctx.transform(
                    (pX.x - pO.x) / texSize,
                    (pX.y - pO.y) / texSize,
                    (pY.x - pO.x) / texSize,
                    (pY.y - pO.y) / texSize,
                    pO.x,
                    pO.y,
                );
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(discTex, 0, 0);
                ctx.restore();
            } else {
                traceFrontCircle();
                ctx.fillStyle = helpers.hexPattern ?? helpers.colorRight ?? stoneFallback;
                ctx.fill();
            }

            // Central vertical backlit translucent onyx core band
            const pGlowL = toCanvas(helpers, cx - r * 0.34, cy, 0);
            const pGlowR = toCanvas(helpers, cx + r * 0.34, cy, 0);
            const coreGlow = ctx.createLinearGradient(pGlowL.x, pGlowL.y, pGlowR.x, pGlowR.y);
            coreGlow.addColorStop(0, 'rgba(255, 252, 240, 0)');
            coreGlow.addColorStop(0.5, 'rgba(255, 252, 240, 0.36)');
            coreGlow.addColorStop(1, 'rgba(255, 252, 240, 0)');
            ctx.fillStyle = coreGlow;
            ctx.fillRect(
                Math.min(...frontCirclePts.map(p => p.x)) - 2,
                Math.min(...frontCirclePts.map(p => p.y)) - 2,
                Math.max(...frontCirclePts.map(p => p.x)) - Math.min(...frontCirclePts.map(p => p.x)) + 4,
                Math.max(...frontCirclePts.map(p => p.y)) - Math.min(...frontCirclePts.map(p => p.y)) + 4,
            );

            // Subtle 3D planar face lighting (upper-left warm highlight to lower-right depth shadow)
            const pTopL = toCanvas(helpers, cx - r * 0.7, cy + r * 0.7, 0);
            const pBotR = toCanvas(helpers, cx + r * 0.7, cy - r * 0.7, 0);
            const faceShade = ctx.createLinearGradient(pTopL.x, pTopL.y, pBotR.x, pBotR.y);
            faceShade.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
            faceShade.addColorStop(0.6, 'rgba(0, 0, 0, 0)');
            faceShade.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
            ctx.fillStyle = faceShade;
            ctx.fillRect(
                Math.min(...frontCirclePts.map(p => p.x)) - 2,
                Math.min(...frontCirclePts.map(p => p.y)) - 2,
                Math.max(...frontCirclePts.map(p => p.x)) - Math.min(...frontCirclePts.map(p => p.x)) + 4,
                Math.max(...frontCirclePts.map(p => p.y)) - Math.min(...frontCirclePts.map(p => p.y)) + 4,
            );

            ctx.restore();

            traceFrontCircle();
            ctx.stroke();
        }
    }
}

/**
 * Draws isometric diameter hairlines and Ø diameter callout labels directly on each
 * sconce disc instead of a misleading W x H x D cuboid frame.
 */
export function drawSconceSetDiameterCallouts(
    ctx: CanvasRenderingContext2D,
    rawDims: { w: number; h: number; d: number },
    helpers: {
        project: (x: number, y: number, z: number) => { u: number; v: number };
        scale: number;
        cx: number;
        cy: number;
        isDark?: boolean;
        wireframeColor?: string;
        pxScale?: number;
    },
    options?: {
        showDimensionLabels?: boolean;
        showMeasurementTicks?: boolean;
        hairlineColor?: string;
        unit?: string;
    },
): void {
    const pxScale = helpers.pxScale ?? 1;
    const isLight = helpers.wireframeColor === '#000000' || helpers.wireframeColor === 'black' || !helpers.isDark;
    const frontColor = options?.hairlineColor || (isLight ? 'rgba(30, 41, 59, 0.78)' : 'rgba(255, 255, 255, 0.78)');
    const tickColor = isLight ? 'rgba(15, 23, 42, 0.90)' : 'rgba(255, 255, 255, 0.92)';
    const textColor = isLight ? 'rgba(15, 23, 42, 0.98)' : 'rgba(255, 255, 255, 0.98)';
    const unit = options?.unit || 'cm';
    const isInch = unit === 'in' || unit === '"' || unit === 'inch';

    const formatDia = (cmVal: number) => {
        if (!cmVal || isNaN(cmVal)) return `Ø0 ${unit}`;
        if (isInch) {
            const inVal = cmVal / 2.54;
            const rounded = Math.round(inVal * 10) / 10;
            return `Ø${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)} ${unit}`;
        }
        return `Ø${Math.round(cmVal)} ${unit}`;
    };

    const projectToCanvas = (x: number, y: number, z: number) => {
        const p = helpers.project(x, y, z);
        return { x: helpers.cx + p.u * helpers.scale, y: helpers.cy + p.v * helpers.scale };
    };

    const [d1, d2, d3] = extractSconceDiameters(rawDims.w, rawDims.h, rawDims.d);
    const { discs } = computeSconceSetLayout(d1, d2, d3);

    const showTicks = options?.showMeasurementTicks !== false;
    const showLabels = options?.showDimensionLabels !== false;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const disc of discs) {
        const { cx, cy, r, diameter } = disc;
        const pL = projectToCanvas(cx - r, cy, 0);
        const pR = projectToCanvas(cx + r, cy, 0);
        const pC = projectToCanvas(cx, cy, 0);

        if (showTicks) {
            ctx.beginPath();
            ctx.setLineDash([4 * pxScale, 3 * pxScale]);
            ctx.lineWidth = 1.5 * pxScale;
            ctx.strokeStyle = frontColor;
            ctx.moveTo(pL.x, pL.y);
            ctx.lineTo(pR.x, pR.y);
            ctx.stroke();

            ctx.setLineDash([]);
            ctx.fillStyle = tickColor;
            for (const pt of [pL, pR]) {
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, 2.1 * pxScale, 0, Math.PI * 2);
                ctx.fill();
            }

            // Small vertical end ticks perpendicular to horizontal span
            const tickH = 5.5 * pxScale;
            ctx.beginPath();
            ctx.lineWidth = 1.6 * pxScale;
            ctx.strokeStyle = tickColor;
            ctx.moveTo(pL.x, pL.y - tickH);
            ctx.lineTo(pL.x, pL.y + tickH);
            ctx.moveTo(pR.x, pR.y - tickH);
            ctx.lineTo(pR.x, pR.y + tickH);
            ctx.stroke();
        }

        if (showLabels) {
            const label = formatDia(diameter);
            const chordLen = Math.hypot(pR.x - pL.x, pR.y - pL.y);
            let fontPx = Math.round(21 * pxScale);
            ctx.font = `700 ${fontPx}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", monospace, system-ui, sans-serif`;
            const measuredW = ctx.measureText(label).width;
            if (measuredW > chordLen * 0.84) {
                fontPx = Math.max(Math.round(14 * pxScale), Math.floor(fontPx * ((chordLen * 0.84) / measuredW)));
                ctx.font = `700 ${fontPx}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", monospace, system-ui, sans-serif`;
            }

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.strokeStyle = isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(15, 23, 42, 0.96)';
            ctx.lineWidth = 5.5 * pxScale;
            ctx.lineJoin = 'round';
            const labelY = pC.y + r * helpers.scale * 0.30;
            ctx.strokeText(label, pC.x, labelY);
            ctx.fillStyle = textColor;
            ctx.fillText(label, pC.x, labelY);
        }
    }

    ctx.restore();
}

/**
 * Carved Onyx Turtle (ML8261AN, ML8262OL, ML8263X):
 * Domed faceted carapace with hexagonal scute seams, low translucent plinth base,
 * sculpted head, swept crescent front flippers, rear paddles, and short tail.
 */
function drawTurtle(
    ctx: CanvasRenderingContext2D,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    const { W, H, D } = geo;
    const isLamp = /lamp|lampara|luminary/i.test(`${helpers.shapeText ?? ''} ${lastClassifiedShapeText}`);

    // Keep natural low-profile sea-turtle proportions inside bounding box
    const domeTop = Math.min(H * 0.36, Math.max(W, D) * 0.30);
    const baseH = Math.max(0.9, domeTop * 0.22);
    const shellH = domeTop - baseH;
    const cx = W * 0.50;
    const cz = D * 0.54;
    const rx = W * 0.285;
    const rz = D * 0.335;

    type Pt3 = { x: number; y: number; z: number };

    const shadeForNormal = (nx: number, nz: number): { fill: string; shade: string } => {
        // Directional shading matching axonometric.ts (+x/+z lighting)
        if (nx > 0.22 && nz < 0.25) {
            return { fill: helpers.colorRight, shade: 'rgba(0, 0, 0, 0.14)' };
        }
        if (nx < -0.15 || nz > 0.25) {
            return { fill: helpers.colorLeft, shade: 'rgba(0, 0, 0, 0.32)' };
        }
        return { fill: helpers.colorRight, shade: 'rgba(0, 0, 0, 0.20)' };
    };

    const drawExtrudedPart = (
        ring2d: Array<{ x: number; z: number }>,
        yBot: number,
        yTop: number,
        topPtsY?: number[],
    ) => {
        const n = ring2d.length;
        const walls: Array<{ pts: Pt3[]; depth: number; fill: string; shade: string }> = [];
        for (let i = 0; i < n; i++) {
            const a = ring2d[i];
            const b = ring2d[(i + 1) % n];
            const ytA = topPtsY ? topPtsY[i] : yTop;
            const ytB = topPtsY ? topPtsY[(i + 1) % n] : yTop;
            const mx = (a.x + b.x) * 0.5;
            const mz = (a.z + b.z) * 0.5;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            // Outward normal (assuming clockwise or CCW, use centroid sign)
            const cAvgX = ring2d.reduce((s, p) => s + p.x, 0) / n;
            const cAvgZ = ring2d.reduce((s, p) => s + p.z, 0) / n;
            const nx = mx - cAvgX;
            const nz = mz - cAvgZ;
            const len = Math.hypot(nx, nz) || 1;
            const { fill, shade } = shadeForNormal(nx / len, nz / len);
            if (dx * dx + dz * dz < 1e-6) continue;
            walls.push({
                pts: [
                    { x: a.x, y: yBot, z: a.z },
                    { x: b.x, y: yBot, z: b.z },
                    { x: b.x, y: ytB, z: b.z },
                    { x: a.x, y: ytA, z: a.z },
                ],
                depth: mx + mz,
                fill,
                shade,
            });
        }
        walls.sort((u, v) => v.depth - u.depth);
        for (const wall of walls) {
            drawPolygonFace(ctx, helpers, wall.pts, wall.fill, wall.shade);
        }
        const topPoly: Pt3[] = ring2d.map((p, i) => ({
            x: p.x,
            y: topPtsY ? topPtsY[i] : yTop,
            z: p.z,
        }));
        drawPolygonFace(ctx, helpers, topPoly, helpers.colorTop, 'rgba(255, 255, 255, 0.08)');
    };

    // 1. Rear flippers (back-left & back-right paddles) + short notched tail
    const rearRightFlipper = [
        { x: cx + W * 0.07, z: cz + D * 0.22 },
        { x: cx + W * 0.17, z: cz + D * 0.25 },
        { x: cx + W * 0.23, z: cz + D * 0.36 },
        { x: cx + W * 0.16, z: cz + D * 0.40 },
        { x: cx + W * 0.06, z: cz + D * 0.33 },
    ];
    const tailPts = [
        { x: cx - W * 0.04, z: cz + D * 0.31 },
        { x: cx + W * 0.04, z: cz + D * 0.31 },
        { x: cx + W * 0.02, z: cz + D * 0.43 },
        { x: cx - W * 0.02, z: cz + D * 0.43 },
    ];
    const rearLeftFlipper = [
        { x: cx - W * 0.07, z: cz + D * 0.22 },
        { x: cx - W * 0.06, z: cz + D * 0.33 },
        { x: cx - W * 0.16, z: cz + D * 0.40 },
        { x: cx - W * 0.23, z: cz + D * 0.36 },
        { x: cx - W * 0.17, z: cz + D * 0.25 },
    ];

    // Far-right crescent front flipper (higher x+z -> drawn before carapace)
    const frontRightFlipper = [
        { x: cx + W * 0.16, z: cz - D * 0.20 },
        { x: cx + W * 0.36, z: cz - D * 0.16 },
        { x: cx + W * 0.48, z: cz - D * 0.02 },
        { x: cx + W * 0.46, z: cz + D * 0.12 },
        { x: cx + W * 0.33, z: cz + D * 0.04 },
        { x: cx + W * 0.21, z: cz - D * 0.01 },
    ];

    // Near-left crescent front flipper (lower x+z -> drawn after carapace)
    const frontLeftFlipper = [
        { x: cx - W * 0.16, z: cz - D * 0.20 },
        { x: cx - W * 0.21, z: cz - D * 0.01 },
        { x: cx - W * 0.33, z: cz + D * 0.04 },
        { x: cx - W * 0.46, z: cz + D * 0.12 },
        { x: cx - W * 0.48, z: cz - D * 0.02 },
        { x: cx - W * 0.36, z: cz - D * 0.16 },
    ];

    const flipH = Math.max(0.8, baseH * 0.72);
    drawExtrudedPart(rearRightFlipper, 0, flipH);
    drawExtrudedPart(tailPts, 0, flipH * 0.85);
    drawExtrudedPart(rearLeftFlipper, 0, flipH);
    drawExtrudedPart(frontRightFlipper, 0, flipH);

    // 2. Low oval plastron/plinth base under the shell
    const rimN = 12;
    const baseRing2d: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < rimN; i++) {
        const a = (i / rimN) * Math.PI * 2;
        baseRing2d.push({
            x: cx + rx * 0.94 * Math.cos(a),
            z: cz + rz * 0.94 * Math.sin(a),
        });
    }
    drawExtrudedPart(baseRing2d, 0, baseH);

    // Subtle warm backlit under-shell lamp glow on lamp variants
    if (isLamp && !helpers.isWireframe) {
        const pGlow = toCanvas(helpers, cx, baseH * 0.55, cz);
        const glowR = Math.max(rx, rz) * helpers.scale * 0.55;
        const grad = ctx.createRadialGradient(pGlow.x, pGlow.y, 1, pGlow.x, pGlow.y, glowR);
        grad.addColorStop(0, 'rgba(255, 248, 210, 0.38)');
        grad.addColorStop(1, 'rgba(255, 248, 210, 0)');
        ctx.save();
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pGlow.x, pGlow.y, glowR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // 3. Domed Faceted Onyx Carapace (3 concentric rings: rim -> mid costal bevel -> hexagonal crown)
    const outerRing: Pt3[] = [];
    const midRing: Pt3[] = [];
    const crownRing: Pt3[] = [];
    for (let i = 0; i < rimN; i++) {
        const a = (i / rimN) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        outerRing.push({ x: cx + rx * ca, y: baseH, z: cz + rz * sa });
        midRing.push({ x: cx + rx * 0.72 * ca, y: baseH + shellH * 0.62, z: cz + rz * 0.72 * sa });
        crownRing.push({ x: cx + rx * 0.36 * ca, y: baseH + shellH, z: cz + rz * 0.44 * sa });
    }

    const shellFacets: Array<{ pts: Pt3[]; depth: number; fill: string; shade: string }> = [];
    const addBand = (lo: Pt3[], hi: Pt3[], upperBand: boolean) => {
        for (let i = 0; i < rimN; i++) {
            const j = (i + 1) % rimN;
            const pts = [lo[i], lo[j], hi[j], hi[i]];
            const mx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) * 0.25;
            const mz = (pts[0].z + pts[1].z + pts[2].z + pts[3].z) * 0.25;
            const nx = (mx - cx) / (rx || 1);
            const nz = (mz - cz) / (rz || 1);
            const s = shadeForNormal(nx, nz);
            shellFacets.push({
                pts,
                depth: mx + mz + (upperBand ? 0 : 0.05),
                fill: upperBand ? helpers.colorTop : s.fill,
                shade: upperBand ? 'rgba(255, 255, 255, 0.06)' : s.shade,
            });
        }
    };
    addBand(outerRing, midRing, false);
    addBand(midRing, crownRing, true);
    shellFacets.sort((u, v) => v.depth - u.depth);
    for (const f of shellFacets) {
        drawPolygonFace(ctx, helpers, f.pts, f.fill, f.shade);
    }

    // Top crown vertebral plateau
    drawPolygonFace(
        ctx,
        helpers,
        crownRing,
        helpers.colorTop,
        isLamp && !helpers.isWireframe ? 'rgba(255, 252, 232, 0.22)' : 'rgba(255, 255, 255, 0.14)',
    );

    // Hexagonal vertebral & costal scute crease lines across the carapace
    ctx.save();
    ctx.lineWidth = Math.max(1.1, (helpers.lineWidth ?? 1.8) * 0.65);
    ctx.strokeStyle = helpers.colorOutline ?? '#111111';
    const scuteZ = [cz - rz * 0.22, cz + rz * 0.08, cz + rz * 0.30];
    for (const sz of scuteZ) {
        const pL = toCanvas(helpers, cx - rx * 0.32, baseH + shellH * 0.96, sz);
        const pR = toCanvas(helpers, cx + rx * 0.32, baseH + shellH * 0.96, sz);
        ctx.beginPath();
        ctx.moveTo(pL.x, pL.y);
        ctx.lineTo(pR.x, pR.y);
        ctx.stroke();
    }
    ctx.restore();

    // 4. Near-left crescent front flipper
    drawExtrudedPart(frontLeftFlipper, 0, flipH);

    // 5. Sculpted head & upward-tilted neck facing front-right (-z)
    const headBase = [
        { x: cx - W * 0.055, z: cz - rz * 0.86 },
        { x: cx + W * 0.055, z: cz - rz * 0.86 },
        { x: cx + W * 0.080, z: cz - rz * 1.24 },
        { x: cx + W * 0.045, z: cz - rz * 1.48 },
        { x: cx - W * 0.045, z: cz - rz * 1.48 },
        { x: cx - W * 0.080, z: cz - rz * 1.24 },
    ];
    const headTopY = [
        baseH + shellH * 0.26,
        baseH + shellH * 0.26,
        baseH + shellH * 0.42,
        baseH + shellH * 0.48,
        baseH + shellH * 0.48,
        baseH + shellH * 0.42,
    ];
    drawExtrudedPart(headBase, baseH * 0.40, baseH + shellH * 0.46, headTopY);

    if (!helpers.isWireframe) {
        ctx.save();
        ctx.fillStyle = '#111827';
        const eyeR = Math.min(3.5, Math.max(1.5, W * helpers.scale * 0.014));
        for (const sx of [-1, 1]) {
            const pEye = toCanvas(helpers, cx + sx * W * 0.058, baseH + shellH * 0.43, cz - rz * 1.32);
            ctx.beginPath();
            ctx.arc(pEye.x, pEye.y, eyeR, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}

/**
 * Dispatches drawing of an extra axonometric geometry class onto a 2D canvas.
 * Follows the exact shading, stroke, and projection conventions of axonometric.ts.
 */
export function drawExtra(
    ctx: CanvasRenderingContext2D,
    cls: AxoExtraClass,
    geo: { W: number; H: number; D: number },
    helpers: AxoDrawHelpers,
): void {
    ctx.save();
    ctx.lineWidth = helpers.lineWidth ?? 5;
    ctx.strokeStyle = helpers.colorOutline ?? '#111111';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    switch (cls) {
        case 'table':
            drawTable(ctx, geo, helpers);
            break;
        case 'panel':
            drawPanel(ctx, geo, helpers);
            break;
        case 'wine-rack':
            drawWineRack(ctx, geo, helpers);
            break;
        case 'hull':
            drawHull(ctx, geo, helpers);
            break;
        case 'lamp-tower':
            drawLampTower(ctx, geo, helpers);
            break;
        case 'lamp-table':
            drawLampTable(ctx, geo, helpers);
            break;
        case 'lamp-floor':
            drawLampFloor(ctx, geo, helpers);
            break;
        case 'lamp-pendant':
            drawLampPendant(ctx, geo, helpers);
            break;
        case 'tube':
            drawTube(ctx, geo, helpers);
            break;
        case 'fountain-yinyang-rect':
            drawFountainYinYangRect(ctx, geo, helpers);
            break;
        case 'couch-angled':
            drawCouchAngled(ctx, geo, helpers);
            break;
        case 'bar-l-shaped':
            drawBarLShaped(ctx, geo, helpers);
            break;
        case 'sconce-set':
            drawSconceSet(ctx, geo, helpers);
            break;
        case 'turtle':
            drawTurtle(ctx, geo, helpers);
            break;
    }

    ctx.restore();
}
