// Static allow-list of Book v826 items that have standalone procedural Three.js HTML viewers
// in public/models/3d/<TAG>.html and do NOT yet have a baked GLB/USDZ model (ar_ready = false).
// Kept tiny (<1 KB) so catalog.html can label them without importing Three.js.

export const HTML_3D_FALLBACK_TAGS = new Set<string>([
    'EM8261XXXA',
    'EM82634XEF',
    'EM82670LO',
    'EM82671LO',
    'EM82672LO',
    'EM82680OOH',
    'EM82688MXH',
    'IH8261MA',
    'IH8263MA',
    'IH8265MA',
    'IH8267MA',
    'JM82610XED',
    'JM82617XFM',
    'JM82618XAX',
    'JM82619XED',
    'JM82620XAF',
    'JM82621XAX',
    'JM82622XED',
    'JM82623XLO',
    'JM82624XFM',
    'JM82625XOM',
    'JM82626XED',
    'JM82627XDN',
    'JM8262XOX',
    'JM8263XOX',
    'JM8264OMN',
    'JM8266OMN',
    'JM8267OLE',
]);

export function hasHtml3dFallback(tag: string | null | undefined): boolean {
    if (!tag) return false;
    return HTML_3D_FALLBACK_TAGS.has(tag.trim().toUpperCase());
}

export function html3dEmbedUrl(tag: string, theme: 'light' | 'dark'): string {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '/');
    return `${base}models/3d/${encodeURIComponent(tag.trim().toUpperCase())}.html?embed=1&theme=${theme}`;
}
