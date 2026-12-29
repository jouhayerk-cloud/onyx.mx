// Static mapping from catalog type names / featured tags to lightweight local GLBs.
// Built by scripts/build_type_minis.py using Blender 5.2.

const TYPE_SLUG_MAP: Record<string, string> = {
    bowls: 'bowls',
    bowl: 'bowls',
    'floor lamps': 'floor-lamps',
    'floor lamp': 'floor-lamps',
    canoes: 'canoes',
    canoe: 'canoes',
    mirrors: 'mirrors',
    mirror: 'mirrors',
    'table lamps': 'table-lamps',
    'table lamp': 'table-lamps',
    'wall panels': 'wall-panels',
    'wall panel': 'wall-panels',
    pendants: 'pendants',
    pendant: 'pendants',
    tables: 'tables',
    table: 'tables',
    fountains: 'fountains',
    fountain: 'fountains',
    'sconce sets': 'sconce-sets',
    'sconce set': 'sconce-sets',
    sconces: 'sconce-sets',
    sconce: 'sconce-sets',
};

const FEATURED_TAGS = new Set<string>([
    'EM82653XMMN',
    'TE8261OADO',
    'TE82610MONL',
    'EM82695OHO',
    'JM8261HAH',
]);

export function getTypeMiniGlbUrl(typeName: string): string | null {
    const key = (typeName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    let slug = TYPE_SLUG_MAP[key];
    if (!slug) {
        if (key.includes('floor lamp')) slug = 'floor-lamps';
        else if (key.includes('table lamp')) slug = 'table-lamps';
        else if (key.includes('wall panel')) slug = 'wall-panels';
        else if (key.includes('sconce')) slug = 'sconce-sets';
        else if (key.includes('pendant')) slug = 'pendants';
        else if (key.includes('fountain')) slug = 'fountains';
        else if (key.includes('mirror')) slug = 'mirrors';
        else if (key.includes('canoe')) slug = 'canoes';
        else if (key.includes('bowl')) slug = 'bowls';
        else if (key.includes('table')) slug = 'tables';
    }
    if (!slug) return null;
    return `${import.meta.env.BASE_URL}models/3d/type-minis/${slug}.glb`;
}

export function getFeaturedFastGlbUrl(tag: string): string | null {
    const upper = (tag || '').trim().toUpperCase();
    if (!FEATURED_TAGS.has(upper)) return null;
    return `${import.meta.env.BASE_URL}models/3d/featured/${upper}.glb`;
}
