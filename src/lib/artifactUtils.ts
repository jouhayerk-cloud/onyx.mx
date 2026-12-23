import { supabase } from './supabase';
import { INVENTORY_SYNC_COLUMNS } from './database';
import { normalizeInventoryData, calculateCodesAndPrices, getCleanImageUrl } from './utils';
import { DEFAULT_EXCHANGE_RATE } from './consts';

export interface ResolvedArtifact {
    data: any;
    codes: any;
    images: string[];
    source?: string;
}

/**
 * RESOLVE ARTIFACT
 * Official Onyx.mx resolution logic for a single tagId/barcode.
 * Supports: Exact barcode, Regex Pattern (SU...), Production Table, Legacy ItemID.
 */
/**
 * Public tag resolution goes through the `artifact` edge function, not the
 * inventory table.
 *
 * The function runs on the service role server-side and returns a curated field
 * set — never price_mxn, acquisition or landed cost — so the database can stay
 * closed to anonymous callers while printed QR labels keep resolving. Retail is
 * computed there from the cost it declines to expose.
 */
const ARTIFACT_FN = `${import.meta.env.VITE_SUPABASE_URL || ''}/functions/v1/artifact`;

async function fetchPublicArtifact(tagId: string): Promise<any | null> {
    try {
        const res = await fetch(`${ARTIFACT_FN}?tagid=${encodeURIComponent(tagId)}&format=json`);
        if (!res.ok) return null;
        const body = await res.json();
        return body?.found ? body.data : null;
    } catch (err) {
        console.error('[artifact] public lookup failed:', err);
        return null;
    }
}

/**
 * The public record for one tag — the ONLY data the tag page renders, for every
 * visitor, signed in or not. It is assembled by the `artifact` edge function on
 * the server: processed photographs only (never a raw upload), the AI title,
 * body, classification and colours, the specs, the AQ / LD codes and USD retail.
 * Acquisition cost, landed cost and every MXN figure are never selected there,
 * so they cannot reach this page by any path — which a signed-in visitor's
 * `select('*')` through resolveArtifact used to allow.
 */
export interface PublicArtifactRecord {
    tag: string;
    vendor: string;
    workbook: string;
    quantity: number;
    name: string;
    stone: string;
    title: string | null;
    body: string | null;
    type: string[];
    colors: string[];
    specs: { widthCm: number | null; heightCm: number | null; lengthCm: number | null; weightKg: number | null };
    codes: { aq: string | null; ld: string | null };
    retailUsd: number | null;
    images: string[];
    /** Transparent header cutouts (spatial_masks), newest artifact function only. */
    cutouts?: string[];
    icon: string | null;
    cutoutUrl?: string | null;
    cleanPhotoUrl?: string | null;
    svgUrl?: string | null;
    hexMap?: string | null;
    hexPngUrl?: string | null;
    hexPngDims?: string | null;
    bandShades?: string | null;
    marketingHtml?: string | null;
    rawItem?: any;
}

export async function fetchPublicArtifactRecord(tagId: string): Promise<PublicArtifactRecord | null> {
    if (!tagId) return null;
    // null means "no such piece" (404). Any other failure is thrown once the fallback has also come up empty.
    let failure: unknown;
    try {
        const res = await fetch(`${ARTIFACT_FN}?tagid=${encodeURIComponent(tagId)}&format=json`);
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`artifact HTTP ${res.status}`);
        const body = await res.json();
        if (!body?.found || !body.artifact) return null;
        const artifact: PublicArtifactRecord = body.artifact;
        const data = body.data || {};
        if (!artifact.svgUrl && data.generated_svg_url) artifact.svgUrl = getCleanImageUrl(data.generated_svg_url);
        if (!artifact.cutoutUrl && data.generated_png_url) artifact.cutoutUrl = getCleanImageUrl(data.generated_png_url);
        if (!artifact.cleanPhotoUrl && data.media_urls) {
            const first = String(data.media_urls).split(/[,;]/)[0]?.trim();
            if (first) artifact.cleanPhotoUrl = getCleanImageUrl(first);
        }
        artifact.marketingHtml = data.generated_description || null;
        artifact.rawItem = data;
        return artifact;
    } catch (err) {
        console.error('[artifact] public record lookup failed:', err);
        failure = err;
    }

    try {
        const resolved = await resolveArtifact(tagId);
        if (resolved?.data) {
            const d = resolved.data;
            const tag = (d.book_barcode || d.item_id || tagId).toUpperCase();
            const wCm = parseFloat(d.width_cm || d.widthCm) || null;
            const hCm = parseFloat(d.height_cm || d.heightCm) || null;
            const lCm = parseFloat(d.length_cm || d.lengthCm) || null;
            const wtKg = parseFloat(d.weight_kg || d.weightKg) || null;
            const shape = d.shape || d.Shape || '';
            const shortDesc = d.short_description || d.shortDescription || '';
            const color = d.color || d.Color || '';
            const material = d.material || d.Material || '';
            const genColor = d.generated_color || d.generatedColor || '';
            const genType = d.generated_type || d.generatedType || '';
            const detailedDesc = d.detailed_description || d.detailedDescription || d.title || d.Title || '';
            const genDesc = d.generated_description || d.generatedDescription || d.marketing_description || '';

            let hexMapStr: string | null = null;
            let hexPngUrl: string | null = null;
            let hexPngDims: string | null = null;
            let bandShades: string | null = null;
            const rawProc = d.processed_media_urls || d.processedMediaUrls;
            if (rawProc) {
                let map: any = rawProc;
                if (typeof map === 'string' && map.trim().startsWith('{')) {
                    try { map = JSON.parse(map); } catch (e) {}
                }
                if (typeof map === 'object' && map) {
                    if (map['_pixel_map_hex']) hexMapStr = String(map['_pixel_map_hex']);
                    if (map['_hex_png_url']) hexPngUrl = String(map['_hex_png_url']);
                    if (map['_hex_png_dims']) hexPngDims = String(map['_hex_png_dims']);
                    if (map['_band_shades']) bandShades = String(map['_band_shades']);
                }
            }

            return {
                tag,
                vendor: (d.vendor || tag.slice(0, 2)).toUpperCase(),
                workbook: String(d.workbook || ''),
                quantity: Number(d.quantity) || 1,
                name: [shape, shortDesc].filter(Boolean).join(' '),
                stone: [color, material].filter(Boolean).join(' '),
                title: detailedDesc || null,
                body: genDesc || null,
                type: String(genType).split('>').map((p: string) => p.trim()).filter(Boolean),
                colors: String(genColor).split(',').map((c: string) => c.trim()).filter(Boolean),
                specs: { widthCm: wCm, heightCm: hCm, lengthCm: lCm, weightKg: wtKg },
                codes: { aq: d.book_aq_code || null, ld: d.book_land_code || null },
                retailUsd: resolved.codes?.bookRetail || null,
                images: resolved.images || [],
                icon: d.axo_icon_url || null,
                cutoutUrl: d.generated_png_url || d.generatedPngUrl || null,
                cleanPhotoUrl: resolved.images?.[0] || null,
                svgUrl: d.generated_svg_url || d.generatedSvgUrl || null,
                hexMap: hexMapStr,
                hexPngUrl,
                hexPngDims,
                bandShades,
                marketingHtml: genDesc || null,
                rawItem: d,
            };
        }
    } catch (e) {
        console.error('[artifact] fallback resolve failed:', e);
    }
    throw failure;
}

export async function resolveArtifact(tagId: string, options: { exchangeRate?: number; workbookPrefix?: string } = {}): Promise<ResolvedArtifact | null> {
    if (!tagId) return null;
    const { exchangeRate = DEFAULT_EXCHANGE_RATE, workbookPrefix = '326' } = options;

    // Unauthenticated callers (public tag scans) must use the edge function.
    // Signed-in users fall through to the direct queries below, which return the
    // full record including the cost codes the app is entitled to show.
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        const publicItem = await fetchPublicArtifact(tagId);
        if (!publicItem) return null;

        const data = normalizeInventoryData(publicItem);
        const images: string[] = [];
        if (data.generatedPngUrl) images.push(data.generatedPngUrl);
        if (data.mediaUrls) String(data.mediaUrls).split(',').forEach(u => { const t = u.trim(); if (t) images.push(t); });
        if (data.generatedImageUrls) String(data.generatedImageUrls).split(',').forEach(u => { const t = u.trim(); if (t) images.push(t); });

        return {
            data,
            // Retail arrives precomputed. Acquisition and landed codes are absent by
            // design: the cypher is public, so publishing them publishes the cost.
            codes: { bookBarcode: publicItem.book_barcode, bookRetail: publicItem.book_retail },
            images: Array.from(new Set(images.filter(Boolean))).map(url => getCleanImageUrl(url)),
            source: 'public'
        };
    }

    try {
        let fetched: { data: any; source?: string } | null = null;

        // 1. Try exact match on multiple ID columns (Barcode, Item ID, or UUID)
        const { data: directData } = await (supabase.from('inventory') as any)
            .select(INVENTORY_SYNC_COLUMNS)
            .or(`book_barcode.eq.${tagId},item_id.eq.${tagId},id.eq.${tagId}`)
            .maybeSingle();

        
        if (directData) { 
            fetched = { data: directData }; 
        } else {
            // 2. Fallback: Parse barcode style (SU + 326 + 15 + EE)
            const match = tagId.match(/^([A-Z]{2})([0-9]{3})([0-9]+)([A-Z]+)$/i);
            if (match) {
                const [_, vendorPrefix, wbStr, itemNumStr] = match;
                const { data: parsedData } = await supabase.from('inventory').select(INVENTORY_SYNC_COLUMNS)
                    .or(`workbook.eq.${wbStr},workbook.eq.V${wbStr},workbook.eq.v${wbStr}`)
                    .eq('item_number', parseInt(itemNumStr, 10))
                    .not('status', 'ilike', 'Available%');


                
                if (parsedData && parsedData.length > 0) {
                    const found = parsedData.find(d => 
                        String(d.item_id || d.id || '').toUpperCase().startsWith(vendorPrefix.toUpperCase())
                    ) || parsedData[0];
                    fetched = { data: found }; 
                }
            }
        }

        // 3. Fallback: Production table
        if (!fetched) {
            const { data: prodData } = await supabase.from('production')
                .select('*')
                .eq('tag_id', tagId)
                .maybeSingle();
            if (prodData) {
                fetched = { data: prodData, source: 'production' };
            }
        }

        // 4. Last resort: Try as item_id (legacy SU-...)
        if (!fetched) {
            const { data: legacyData } = await (supabase.from('inventory') as any)
                .select(INVENTORY_SYNC_COLUMNS)
                .eq('item_id', tagId)
                .maybeSingle();


            if (legacyData) {
                fetched = { data: legacyData };
            }
        }

        if (!fetched) return null;

        // Normalize and Calculate
        const data = normalizeInventoryData(fetched.data);
        const codes = calculateCodesAndPrices(data, exchangeRate, workbookPrefix);

        const images: string[] = [];
        if (data.generatedPngUrl) images.push(data.generatedPngUrl);
        if (data.mediaUrls) String(data.mediaUrls).split(',').forEach(u => { const t = u.trim(); if (t) images.push(t); });
        if (data.generatedImageUrls) String(data.generatedImageUrls).split(',').forEach(u => { const t = u.trim(); if (t) images.push(t); });

        const uniqueImages = Array.from(new Set(images.filter(Boolean))).map(url => getCleanImageUrl(url));
        
        return {
            ...fetched,
            data,
            codes,
            images: uniqueImages
        };

    } catch (err) {
        console.error("Artifact resolution error:", err);
        return null;
    }
}

/**
 * SEARCH ARTIFACTS
 * Global search engine for the Onyx Viewer.
 * Performs direct resolution first, then falls back to keyword searching.
 */
export async function searchArtifacts(query: string, options: { exchangeRate?: number; workbookPrefix?: string } = {}): Promise<ResolvedArtifact[]> {
    const { exchangeRate = DEFAULT_EXCHANGE_RATE, workbookPrefix = '326' } = options;
    const terms = query.split(/\s+/).filter(Boolean);
    if (!terms.length) return [];

    // Phase 1: Try Direct Resolution
    const resolved = await Promise.all(terms.map(t => resolveArtifact(t, options)));
    const validResolved = resolved.filter((r): r is ResolvedArtifact => r !== null);
    
    if (validResolved.length > 0) return validResolved;

    // Phase 2: Keyword Fallback
    try {
        const firstTerm = terms[0];
        let { data: items } = await (supabase.from('inventory') as any)
            .select(INVENTORY_SYNC_COLUMNS)
            .not('status', 'ilike', 'Available%')
            .or(`short_description.ilike.%${firstTerm}%,shape.ilike.%${firstTerm}%,material.ilike.%${firstTerm}%,color.ilike.%${firstTerm}%,workbook.ilike.%${firstTerm}%`)
            .limit(250);

        if (!items) return [];

        if (terms.length > 1) {
            items = items.filter(item => {
                const blob = [item.short_description, item.shape, item.material, item.color].filter(Boolean).join(' ').toLowerCase();
                return terms.every(t => blob.includes(t.toLowerCase()));
            });
        }

        return items.map(item => {
            const data = normalizeInventoryData(item);
            const codes = calculateCodesAndPrices(data, exchangeRate, workbookPrefix);
            const images: string[] = [];
            if (data.generatedPngUrl) images.push(data.generatedPngUrl);
            if (data.mediaUrls) String(data.mediaUrls).split(',').forEach(u => { const t = u.trim(); if (t) images.push(t); });
            if (data.generatedImageUrls) String(data.generatedImageUrls).split(',').forEach(u => { const t = u.trim(); if (t) images.push(t); });
            const uniqueImages = Array.from(new Set(images.filter(Boolean))).map(url => getCleanImageUrl(url));
            
            return { 
                data, 
                codes, 
                images: uniqueImages,
                source: 'inventory' 
            };
        });
    } catch (err) {
        console.error("Search artifacts error:", err);
        return [];
    }
}
