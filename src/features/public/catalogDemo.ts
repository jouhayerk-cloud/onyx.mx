// Dev only (catalog.html?c=demo): invented tags, codes and drawings. No inventory data.
import type { CatalogCard, CatalogResponse } from '../../lib/catalogContract';

const blob = (fill: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><ellipse cx="50" cy="54" rx="42" ry="26" fill="${fill}"/></svg>`)}`;

const STONE: Record<string, string[]> = {
    Green: ['#3F5E48', '#5F7F62', '#8BA383', '#B9C6A8', '#6E8B6A', '#2F4A38'],
    Honey: ['#8A5A22', '#B9822F', '#D9A850', '#EBCB86', '#C6933F', '#7A4A18'],
    White: ['#D9D5CC', '#E8E4DC', '#F3F0EA', '#CFC9BD', '#EDE8DD', '#C4BDB0'],
};

let n = 0;
const card = (type: string, typeId: string, color: string, extra: Partial<CatalogCard> = {}): CatalogCard => {
    n += 1;
    return {
        tag: `ZZ999${100 + n}DEM`,
        codeSuffix: `${1000 + n * 37}QQQ`,
        type,
        colorGroup: color.toUpperCase(),
        fig: { typeId },
        shades: STONE[color],
        vendorColor: '#9CA3AF',
        title: `Demo ${color.toLowerCase()} ${type.toLowerCase()}`,
        invoiceTitle: `${color} Onyx ${type}, ${30 + n} x ${20 + n} x ${12 + n} cm`,
        kind: type,
        shape: 'Regular',
        color,
        material: 'Onyx',
        quantity: 1,
        sold: false,
        specs: { widthCm: 20 + n, heightCm: 12 + n, lengthCm: 30 + n, weightKg: 4 },
        thumb: blob(STONE[color][2]),
        ...extra,
    };
};

export const demoCatalog: Extract<CatalogResponse, { found: true }> = {
    found: true,
    title: 'Demo Winter Inventory',
    subtitle: 'Synthetic preview data',
    updatedAt: '2000-01-01T00:00:00Z',
    items: [
        card('Bowl', 'bowl', 'Green', { arReady: true, variantCount: 1, hasLit: false, sizeCm: { x: 40, height: 17, z: 32 } }),
        card('Bowl', 'bowl', 'Green', { sold: true, arReady: true, variantCount: 1, hasLit: false, sizeCm: { x: 38, height: 16, z: 30 } }),
        card('Bowl', 'bowl', 'Honey', { quantity: 4, arReady: false, variantCount: 0, hasLit: false, title: 'Demo honey bowl with a deliberately long title that has to wrap onto a second line and then stop' }),
        card('Canoe', 'canoe', 'Honey', { arReady: true, variantCount: 1, hasLit: false, sizeCm: { x: 110, height: 11, z: 22 } }),
        card('Canoe', 'canoe', 'White', { thumb: null, arReady: true, variantCount: 1, hasLit: false, sizeCm: { x: 96, height: 10, z: 20 } }),
        card('Mirror', 'mirror', 'White', { arReady: true, variantCount: 2, hasLit: true, sizeCm: { x: 85, height: 115, z: 6 } }),
        card('Table Lamp', 'table-lamp', 'Honey', { arReady: true, variantCount: 4, hasLit: true, sizeCm: { x: 24, height: 42, z: 24 } }),
        card('Table Lamp', 'table-lamp', 'White', { arReady: false, variantCount: 0, hasLit: false, codeSuffix: '', specs: { widthCm: null, heightCm: null, lengthCm: null, weightKg: null } }),
        card('Vase', 'vase', 'Green', { arReady: false, variantCount: 0, hasLit: false }),
        card('Wall Panel', 'wall-panel', 'White', { sold: true, arReady: true, variantCount: 2, hasLit: true, sizeCm: { x: 60, height: 120, z: 4 } }),
    ],
};
