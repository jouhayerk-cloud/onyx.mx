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
export interface DriveFileRef {
    file_id: string;
    url: string;
    bytes?: number | null;
    sha256?: string | null;
}

export interface Model3DSizeCm {
    x?: number | null;
    height?: number | null;
    z?: number | null;
}

export interface Item3DVariant {
    name: string;
    label: string;
    piece: number;
    lit: boolean;
    isMain: boolean;
    version: string | null;
}

export interface PublicModels3D {
    ar_ready: boolean;
    source: 'canoe_builder' | 'hunyuan3d' | string | null;
    viewer_url: string | null;
    web_glb_url: string | null;
    web_usdz_url: string | null;
    size_cm?: Model3DSizeCm | null;
    triangles?: number | null;
    updated_at?: string | null;
    variants?: Array<{ name: string; piece?: number; lit?: boolean; version?: string | null }> | null;
}

export interface ItemModels3D extends PublicModels3D {
    drive_folder_id?: string | null;
    drive_glb?: DriveFileRef | null;
    drive_usdz?: DriveFileRef | null;
    other_models?: any[] | null;
    main_lit?: boolean | null;
    main_name?: string | null;
    main_piece?: number | null;
}

export interface Item3DInfo {
    tag: string;
    hasModel: boolean;
    arReady: boolean;
    source: string | null;
    viewerUrl: string | null;
    webGlbUrl: string | null;
    webUsdzUrl: string | null;
    driveFolderId: string | null;
    driveGlb: DriveFileRef | null;
    driveUsdz: DriveFileRef | null;
    sizeCm: Model3DSizeCm | null;
    triangles: number | null;
    updatedAt: string | null;
    isStaticFallback: boolean;
    variants: Item3DVariant[];
}

// Explicit allow-list of items with real baked GLB/room pages in public/models/3d/ (NOT the 203 legacy procedural HTML stubs).
// Canonical RC1 room template: public/models/3d/JM82629HXA.html (EM826108OLX.html is an older Dec 15 build queued for regeneration from it).
const KNOWN_STATIC_3D_MODELS: Record<string, { source: 'canoe_builder' | 'hunyuan3d'; viewer_url: string; web_glb_url: string }> = {
    JM82629HXA: {
        source: 'canoe_builder',
        viewer_url: './models/3d/JM82629HXA.html',
        web_glb_url: './models/3d/glb/JM82629HXA_best.glb',
    },
    EM826108OLX: {
        source: 'canoe_builder',
        viewer_url: './models/3d/EM826108OLX.html',
        web_glb_url: './models/3d/glb/EM826108OLX_best.glb',
    },
};

function resolveWeb3DUrl(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '/');
    if (trimmed.startsWith('./')) return `${base}${trimmed.slice(2)}`;
    if (trimmed.startsWith('/')) return `${base}${trimmed.slice(1)}`;
    return `${base}${trimmed}`;
}

function parseModels3DObject(raw: unknown): ItemModels3D | null {
    if (!raw) return null;
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw as ItemModels3D;
    if (typeof raw === 'string' && raw.trim().startsWith('{')) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as ItemModels3D;
        } catch {
            return null;
        }
    }
    return null;
}

function parseDriveRef(raw: unknown): DriveFileRef | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const o = raw as Record<string, unknown>;
    const fileId = typeof o.file_id === 'string' ? o.file_id.trim() : '';
    const url = typeof o.url === 'string' ? o.url.trim() : (fileId ? `https://drive.google.com/uc?export=download&id=${fileId}` : '');
    if (!fileId && !url) return null;
    return {
        file_id: fileId,
        url,
        bytes: typeof o.bytes === 'number' && Number.isFinite(o.bytes) ? o.bytes : null,
        sha256: typeof o.sha256 === 'string' ? o.sha256 : null,
    };
}

const VARIANT_NAME_RE = /^[A-Z0-9-]+(?:_p(\d{1,2}))?(_lit)?$/;

function parseVariants(tag: string, parsed: ItemModels3D, mainVersion: string | null): Item3DVariant[] {
    if (!tag) return [];
    const sourceList = Array.isArray(parsed.variants) && parsed.variants.length > 0
        ? parsed.variants
        : (Array.isArray(parsed.other_models) ? parsed.other_models : []);
    if (!sourceList.length) return [];

    const bySlot = new Map<string, Omit<Item3DVariant, 'label'>>();
    for (const entry of sourceList) {
        let rawName = '';
        let explicitPiece: number | undefined;
        let explicitLit: boolean | undefined;
        let version: string | null = null;

        if (typeof entry === 'string') {
            rawName = entry;
        } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
            const obj = entry as Record<string, unknown>;
            rawName = String(obj.name ?? obj.fileName ?? obj.file_name ?? obj.model ?? '');
            if (typeof obj.piece === 'number' && Number.isInteger(obj.piece) && obj.piece >= 1) {
                explicitPiece = obj.piece;
            }
            if (typeof obj.lit === 'boolean') {
                explicitLit = obj.lit;
            }
            const driveUsdzRef = obj.drive_usdz && typeof obj.drive_usdz === 'object' && !Array.isArray(obj.drive_usdz)
                ? (obj.drive_usdz as Record<string, unknown>)
                : null;
            const rawVer = obj.version ?? obj.sha256 ?? driveUsdzRef?.sha256;
            if (typeof rawVer === 'string' && rawVer.trim()) {
                version = rawVer.trim();
            }
        } else {
            continue;
        }

        const name = rawName.trim().replace(/\.(glb|usdz)$/i, '');
        const match = VARIANT_NAME_RE.exec(name);
        if (!match || name === tag) continue;

        const piece = explicitPiece ?? (match[1] ? parseInt(match[1], 10) : 1);
        const lit = explicitLit ?? Boolean(match[2]);
        if (!Number.isFinite(piece) || piece < 1 || (piece === 1 && !lit)) continue;

        const slot = `${piece}:${lit ? 1 : 0}`;
        const existing = bySlot.get(slot);
        if (!existing || (!existing.version && version)) {
            bySlot.set(slot, { name, piece, lit, isMain: false, version });
        }
    }

    if (bySlot.size === 0) return [];

    const extras = Array.from(bySlot.values()).sort((a, b) => a.piece - b.piece || Number(a.lit) - Number(b.lit));
    const mainLit = parsed.main_lit === true;
    const all: Array<Omit<Item3DVariant, 'label'>> = [
        { name: tag, piece: 1, lit: mainLit, isMain: true, version: mainVersion },
        ...extras,
    ];
    const maxPiece = Math.max(...all.map(v => v.piece));
    const hasMixedLit = all.some(v => v.lit) && all.some(v => !v.lit);

    return all.map(v => {
        let label: string;
        if (maxPiece > 1 && !hasMixedLit) {
            label = `Piece ${v.piece}`;
        } else if (maxPiece === 1 && hasMixedLit) {
            label = v.lit ? 'Lights on' : 'Lights off';
        } else {
            label = v.lit ? `Piece ${v.piece} · Lit` : `Piece ${v.piece}`;
        }
        return { ...v, label };
    });
}

/**
 * Resolves 3D/AR model metadata for either a DB inventory row (normalized or raw),
 * a PublicArtifactRecord, or an authenticated viewer item. Falls back gracefully to
 * known checked-in room viewer pages when models_3d has not been synced yet.
 */
export function getItem3DInfo(item: any): Item3DInfo | null {
    if (!item || typeof item !== 'object') return null;
    const raw = item.rawItem || item.data || item;
    const tag = String(item.tag || raw.book_barcode || item.book_barcode || raw.item_id || item.item_id || '').trim().toUpperCase();
    const parsed = parseModels3DObject(item.models3d ?? item.models_3d ?? raw.models3d ?? raw.models_3d);
    const arReadyFlag = Boolean(item.arReady ?? item.ar_ready ?? raw.arReady ?? raw.ar_ready ?? parsed?.ar_ready);

    if (parsed) {
        const viewerUrl = resolveWeb3DUrl(parsed.viewer_url);
        const webGlbUrl = resolveWeb3DUrl(parsed.web_glb_url);
        const webUsdzUrl = resolveWeb3DUrl(parsed.web_usdz_url);
        const driveGlb = parseDriveRef(parsed.drive_glb);
        const driveUsdz = parseDriveRef(parsed.drive_usdz);
        const updatedAt = typeof parsed.updated_at === 'string' ? parsed.updated_at : null;
        const variants = parseVariants(tag, parsed, driveUsdz?.sha256 ?? updatedAt);
        const hasModel = Boolean(viewerUrl || webGlbUrl || webUsdzUrl || driveGlb || driveUsdz || variants.length > 0 || arReadyFlag);
        if (hasModel) {
            return {
                tag,
                hasModel,
                arReady: arReadyFlag,
                source: typeof parsed.source === 'string' ? parsed.source : null,
                viewerUrl,
                webGlbUrl,
                webUsdzUrl,
                driveFolderId: typeof parsed.drive_folder_id === 'string' ? parsed.drive_folder_id : null,
                driveGlb,
                driveUsdz,
                sizeCm: parsed.size_cm && typeof parsed.size_cm === 'object' ? parsed.size_cm : null,
                triangles: typeof parsed.triangles === 'number' && Number.isFinite(parsed.triangles) ? parsed.triangles : null,
                updatedAt,
                isStaticFallback: false,
                variants,
            };
        }
    }

    const fallback = tag ? KNOWN_STATIC_3D_MODELS[tag] : undefined;
    if (fallback) {
        return {
            tag,
            hasModel: true,
            arReady: arReadyFlag,
            source: fallback.source,
            viewerUrl: resolveWeb3DUrl(fallback.viewer_url),
            webGlbUrl: resolveWeb3DUrl(fallback.web_glb_url),
            webUsdzUrl: null,
            driveFolderId: null,
            driveGlb: null,
            driveUsdz: null,
            sizeCm: null,
            triangles: null,
            updatedAt: null,
            isStaticFallback: true,
            variants: [],
        };
    }

    return null;
}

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
    arReady?: boolean;
    models3d?: PublicModels3D | null;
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
                arReady: Boolean(d.ar_ready ?? d.arReady),
                models3d: parseModels3DObject(d.models_3d ?? d.models3d),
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
