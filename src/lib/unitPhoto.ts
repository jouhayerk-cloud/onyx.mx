/**
 * Which photo (0-based) label k of N shows. Photos are stored in groups per unit, `perUnit` long:
 * lamps [on, off] (2), canoes [top view, side, side] (3), everything else one each (1). Each label takes its
 * unit's first photo (lights-on / top view). Kept jsPDF-free so UI code can share it with the PDF labels.
 */
export function unitPhotoIndex(k: number, n: number, photoCount: number, perUnit: number): number {
    // Past the last group (fewer photos than units x group), fall back to photo order.
    if (perUnit > 1 && photoCount >= 2) {
        const first = perUnit * (k - 1);
        return first < photoCount ? first : k - 1;
    }
    return k - 1;
}

/** Photos per unit from the item's kind text (shape, short description, type): canoes 3 (2026-11-25), lamps 2, else 1. */
export function photosPerUnit(kind: string, isLamp: boolean): number {
    return /canoe/i.test(kind) ? 3 : isLamp ? 2 : 1;
}

console.assert(unitPhotoIndex(1, 2, 4, 2) === 0 && unitPhotoIndex(2, 2, 4, 2) === 2 && unitPhotoIndex(2, 2, 3, 2) === 2 && unitPhotoIndex(3, 3, 6, 2) === 4 && unitPhotoIndex(2, 2, 4, 1) === 1 && unitPhotoIndex(1, 1, 1, 2) === 0
    && unitPhotoIndex(1, 7, 21, 3) === 0 && unitPhotoIndex(2, 7, 21, 3) === 3 && unitPhotoIndex(7, 7, 21, 3) === 18 && unitPhotoIndex(3, 3, 6, 3) === 2
    && photosPerUnit('Large Canoe', false) === 3 && photosPerUnit('Table Lamp', true) === 2, 'unitPhotoIndex');

/**
 * A multi-quantity item's photos split per unit: groups[k-1] is unit k's group (canoe [top, side, side], lamp [on, off]);
 * rest is any photo past the last full unit. Null when the item is not grouped (qty 1, one photo per unit, or under 2 photos).
 */
export function unitPhotoGroups(photos: string[], qty: number, perUnit: number): { groups: string[][]; rest: string[] } | null {
    if (qty < 2 || perUnit < 2 || photos.length < 2) return null;
    const groups: string[][] = [];
    for (let k = 0; k < qty && k * perUnit < photos.length; k++) groups.push(photos.slice(k * perUnit, (k + 1) * perUnit));
    return { groups, rest: photos.slice(qty * perUnit) };
}

{
    const p = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
    const canoe = unitPhotoGroups(p(9), 3, 3), lamp = unitPhotoGroups(p(5), 2, 2), short = unitPhotoGroups(p(6), 3, 3);
    console.assert(canoe?.groups.length === 3 && canoe.groups[2].join() === 'p6,p7,p8' && canoe.rest.length === 0
        && lamp?.groups[1].join() === 'p2,p3' && lamp.rest.join() === 'p4'
        && short?.groups.length === 2 && unitPhotoGroups(p(4), 1, 2) === null && unitPhotoGroups(p(4), 3, 1) === null, 'unitPhotoGroups');
}
