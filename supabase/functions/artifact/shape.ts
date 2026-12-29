// Row shaping shared by index.ts and its test: no imports and no server, so `deno test` can load it.
// Everything here runs only on the server.

// MXN per USD. Mirrors DEFAULT_EXCHANGE_RATE in src/lib/consts.tsx — keep in sync.
const DEFAULT_RATE = 17.0

// Retail USD from the MXN cost, for a row saved without book_retail. Mirrors calculateCodesAndPrices():
//   acquisition USD = price_mxn / rate;  landed = acq * 1.4;  retail = landed * 12
export function retailFromCost(costMxn: number): number | null {
  if (!(costMxn > 0)) return null
  const r2 = (n: number) => Math.round(n * 100) / 100
  return r2(r2(r2(costMxn / DEFAULT_RATE) * 1.4) * 12)
}

// ── Images: processed only ───────────────────────────────────────────────────
// The public page shows background-replaced photographs and nothing else — never
// a raw upload. processed_media_urls is a JSON map from each source photo to its
// processed version, mixed with "_"-prefixed metadata entries (_pixel_map_hex,
// _bitmap_url, _generated_color, _generated_type) that are not images. Keys are
// written in either the raw or the cleaned form of the source URL, so entries
// are matched to the item's photos by Drive file id — checked against the whole
// catalogue on 19 Sep 2026: all 306 processed entries match a current photo
// that way, none are stale and none are videos. generated_png_url is the
// processed hero from the older pipeline and counts as processed; it is
// de-duplicated by file id against the map.

const VIDEO_EXT = ['mov', 'mp4', 'webm', 'ogg', 'm4v', 'avi', 'mkv']
export const isVideo = (u: string) => {
  const ext = String(u || '').split(/[?#&]/)[0].split('.').pop()?.toLowerCase() || ''
  return VIDEO_EXT.includes(ext)
}
export const driveId = (u: string): string | null => {
  const m = String(u || '').match(/(?:[?&]id=|\/d\/)([A-Za-z0-9_-]{20,})/)
  return m ? m[1] : null
}
// Mirrors getCleanImageUrl in src/lib/utils.tsx for stills.
export const cleanImageUrl = (u: string): string => {
  const s = String(u || '').split('&tag=')[0].trim()
  const id = driveId(s)
  if (id && /drive\.google\.com/i.test(s)) return `https://lh3.googleusercontent.com/d/${id}`
  return s
}
export const isHttp = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u)

export function processedImages(item: Record<string, unknown>): string[] {
  let map: Record<string, unknown> = {}
  const raw = item.processed_media_urls
  if (raw && typeof raw === 'object') map = raw as Record<string, unknown>
  else if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try { map = JSON.parse(raw) || {} } catch (_e) { map = {} }
  }

  // Processed values keyed by the source photo's Drive id (or its exact key).
  const byId = new Map<string, string>()
  const byKey = new Map<string, string>()
  for (const [k, v] of Object.entries(map)) {
    if (k.startsWith('_') || !isHttp(v) || isVideo(v)) continue
    byKey.set(k, v)
    const id = driveId(k)
    if (id) byId.set(id, v)
  }

  const out: string[] = []
  const seen = new Set<string>()
  const push = (u: string) => {
    const clean = cleanImageUrl(u)
    const key = driveId(clean) || clean
    if (!clean || seen.has(key)) return
    seen.add(key)
    out.push(clean)
  }

  // In the item's own photo order, the processed version of each photo that has one.
  const sources = String(item.media_urls || '').split(/[,;]/).map(s => s.trim()).filter(Boolean)
  for (const src of sources) {
    if (isVideo(src)) continue
    const hit = byKey.get(src) || byKey.get(cleanImageUrl(src)) || (driveId(src) ? byId.get(driveId(src) as string) : undefined)
    if (hit) push(hit)
  }
  // The older pipeline's processed hero, when it is not already among them.
  if (isHttp(item.generated_png_url) && !isVideo(item.generated_png_url)) {
    if (out.length === 0) push(item.generated_png_url)
    else if (!seen.has(driveId(item.generated_png_url) || '')) push(item.generated_png_url)
  }
  return out
}

// Transparent cutouts per photo angle, the ones the PDF catalog header floats
// (getItemCutoutPngs in src/lib/pdfExport.ts): spatial_masks.angle_N holds
// [{ cutoutUrl | mask | pngUrl }], newest first. Processed output only.
export function cutoutImages(item: Record<string, unknown>): string[] {
  let map: Record<string, unknown> = {}
  const raw = item.spatial_masks
  if (raw && typeof raw === 'object') map = raw as Record<string, unknown>
  else if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try { map = JSON.parse(raw) || {} } catch (_e) { map = {} }
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < 12 && out.length < 3; i++) {
    let e: unknown = map[`angle_${i}`]
    if (Array.isArray(e)) e = e[0]
    const o = e as Record<string, unknown> | null
    const u = typeof e === 'string' ? e : o && typeof o === 'object' ? (o.cutoutUrl || o.mask || o.pngUrl) : null
    if (!isHttp(u) || isVideo(u)) continue
    const clean = cleanImageUrl(u)
    const key = driveId(clean) || clean
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

export const num = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

// ── 3D / AR metadata: public web fields only ─────────────────────────────────
// Google Drive master IDs/links (drive_folder_id, drive_glb, drive_usdz) stay
// authenticated-only and are stripped here by allow-list.
const isSafeWebUrl = (u: unknown): u is string => {
  if (typeof u !== 'string') return false
  const s = u.trim()
  return /^https?:\/\//i.test(s) || /^\.?\/models\/3d\//i.test(s)
}

const AR_VARIANT_NAME_RE = /^[A-Z0-9-]+(?:_p\d{1,2})?(?:_lit)?$/
const SHA_PREFIX_RE = /^[0-9a-f]{12,}$/

export type PublicModelVariant = {
  name: string
  piece: number
  lit: boolean
  version: string | null
}

export type PublicModelSource =
  | 'canoe_builder'
  | 'hunyuan3d'
  | 'photo_canoe_builder'
  | 'mirror_builder'
  | 'box_builder'
  | 'table_builder'
  | 'fountain_builder'
  | 'wall_builder'
  | 'canoe_v5'
  | null

const ALLOWED_MODEL_SOURCES = new Set<string>([
  'canoe_builder',
  'hunyuan3d',
  'photo_canoe_builder',
  'mirror_builder',
  'box_builder',
  'table_builder',
  'fountain_builder',
  'wall_builder',
  'canoe_v5',
])

export type PublicModels3d = {
  ar_ready: boolean
  main_lit?: boolean
  source: PublicModelSource
  viewer_url: string | null
  web_glb_url: string | null
  web_usdz_url: string | null
  size_cm: { x: number | null; height: number | null; z: number | null } | null
  triangles: number | null
  updated_at: string | null
  variants?: PublicModelVariant[]
}

function publicModelVariants(raw: unknown): PublicModelVariant[] {
  if (!Array.isArray(raw)) return []
  const out: PublicModelVariant[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const entry = item as Record<string, unknown>
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    if (!AR_VARIANT_NAME_RE.test(name)) continue
    const rawPiece = Number(entry.piece)
    const pieceMatch = /_p(\d{1,2})(?:_lit)?$/.exec(name)
    const namePiece = pieceMatch ? Number(pieceMatch[1]) : 1
    const piece = Number.isInteger(rawPiece) && rawPiece > 0
      ? rawPiece
      : Number.isInteger(namePiece) && namePiece > 0
        ? namePiece
        : 1
    const lit = entry.lit === true || /_lit$/.test(name)
    const driveUsdz = entry.drive_usdz && typeof entry.drive_usdz === 'object' && !Array.isArray(entry.drive_usdz)
      ? (entry.drive_usdz as Record<string, unknown>)
      : null
    const rawSha = typeof driveUsdz?.sha256 === 'string' ? driveUsdz.sha256.trim().toLowerCase() : ''
    const version = SHA_PREFIX_RE.test(rawSha) ? rawSha.slice(0, 12) : null
    out.push({ name, piece, lit, version })
  }
  return out
}

export function publicModels3d(raw: unknown, arReadyFlag?: unknown): PublicModels3d | null {
  let obj: Record<string, unknown> | null = null
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>
  } else if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>
    } catch (_e) {
      obj = null
    }
  }
  if (!obj) return null

  const rawSize = obj.size_cm && typeof obj.size_cm === 'object' && !Array.isArray(obj.size_cm)
    ? (obj.size_cm as Record<string, unknown>)
    : null
  const size_cm = rawSize
    ? {
        x: num(rawSize.x),
        height: num(rawSize.height),
        z: num(rawSize.z),
      }
    : null
  const source: PublicModels3d['source'] =
    typeof obj.source === 'string' && ALLOWED_MODEL_SOURCES.has(obj.source)
      ? (obj.source as PublicModels3d['source'])
      : null
  const triangles = num(obj.triangles)
  const viewer_url = isSafeWebUrl(obj.viewer_url) ? obj.viewer_url.trim() : null
  const web_glb_url = isSafeWebUrl(obj.web_glb_url) ? obj.web_glb_url.trim() : null
  const web_usdz_url = isSafeWebUrl(obj.web_usdz_url) ? obj.web_usdz_url.trim() : null
  const updated_at = typeof obj.updated_at === 'string' && obj.updated_at.trim() ? obj.updated_at.trim() : null
  const ar_ready = typeof arReadyFlag === 'boolean' ? arReadyFlag : obj.ar_ready === true
  const main_lit = obj.main_lit === true
  const variants = publicModelVariants(obj.other_models)

  if (!viewer_url && !web_glb_url && !web_usdz_url && variants.length === 0 && ar_ready !== true) return null
  const out: PublicModels3d = {
    ar_ready,
    ...(main_lit ? { main_lit: true } : {}),
    source,
    viewer_url,
    web_glb_url,
    web_usdz_url,
    size_cm: size_cm && (size_cm.x || size_cm.height || size_cm.z) ? size_cm : null,
    triangles: triangles !== null ? Math.round(triangles) : null,
    updated_at,
  }
  return variants.length > 0 ? { ...out, variants } : out
}

// ── Catalog (?catalogid=) ────────────────────────────────────────────────────
// Shapes: CatalogCard and CatalogResponse in src/lib/catalogContract.ts (the test checks they match).

// "<Label>-<code>" or the bare code: only the part after the last "-" selects a catalog (catalogs.code).
export const catalogCode = (v: string) => /(?:^|-)([0-9a-f]{12})$/i.exec(v)?.[1].toLowerCase() ?? null

// Mirrors onyxRound in src/lib/utils.tsx.
const onyxRound = (n: number) => {
  const floor = Math.floor(n)
  return (n - floor >= 0.4) ? floor + 1 : floor
}

const text = (v: unknown) => String(v ?? '').trim()
const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
// Colours only: a vendor name written into a colour field by mistake must not get out.
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

// One row of get_public_catalog() to one public card, field by field. Never spread the row or its
// entry: both hold the id, and the row holds raw uploads and sometimes the MXN cost.
export function catalogCard(row: Record<string, unknown>) {
  const tag = text(row.book_barcode)
  if (!tag) return null  // no barcode, no tag page to open
  const entry = obj(row.entry)
  const fig = obj(entry.fig)
  const retail = num(row.book_retail ?? retailFromCost(Number(row.price_mxn ?? 0)))
  const aq = text(row.book_aq_code)
  const m3d = obj(row.models_3d)
  const arReady = row.ar_ready === true || m3d.ar_ready === true
  const rawOtherCount = Number(m3d.other_count)
  const otherLen = Array.isArray(m3d.other_models) ? m3d.other_models.length : 0
  const variantCount = arReady ? 1 + Math.max(0, Math.floor(Number.isFinite(rawOtherCount) ? rawOtherCount : otherLen)) : 0
  const hasLit = arReady && (m3d.has_lit === true || m3d.main_lit === true)
  const rawSize3d = obj(m3d.size_cm)
  const sizeX = num(rawSize3d.x)
  const sizeH = num(rawSize3d.height)
  const sizeZ = num(rawSize3d.z)
  const sizeCm = arReady && (sizeX || sizeH || sizeZ) ? { x: sizeX, height: sizeH, z: sizeZ } : null
  const webGlbUrl = arReady && isSafeWebUrl(m3d.web_glb_url) ? m3d.web_glb_url.trim() : null
  return {
    tag,
    codeSuffix: `${(retail && onyxRound(retail)) || ''}${aq === '-' ? '' : aq}`,
    type: text(entry.type),
    colorGroup: text(entry.colorGroup),
    fig: {
      typeId: text(fig.typeId),
      motif: text(fig.motif) || null,
      holes: num(fig.holes) ?? undefined,
    },
    shades: Array.isArray(entry.shades) ? entry.shades.filter(isHex) : [],
    vendorColor: isHex(entry.vendorColor) ? entry.vendorColor : '',
    title: text(row.detailed_description),
    invoiceTitle: text(row.invoice_title),
    kind: text(row.short_description),
    shape: text(row.shape),
    color: text(row.color),
    material: text(row.material),
    quantity: Number(row.quantity) || 1,
    sold: row.sold === true,
    specs: {
      widthCm: num(row.width_cm),
      heightCm: num(row.height_cm),
      lengthCm: num(row.length_cm),
      weightKg: num(row.weight_kg),
    },
    thumb: cutoutImages(row)[0] ?? processedImages(row)[0] ?? null,
    arReady,
    variantCount,
    hasLit,
    sizeCm,
    webGlbUrl,
  }
}

// get_public_catalog() result (null = unknown, revoked or expired) to the response body.
export function catalogBody(data: unknown) {
  if (!data) return { found: false as const }
  const c = obj(data)
  return {
    found: true as const,
    title: text(c.title),
    subtitle: text(c.subtitle) || null,
    updatedAt: text(c.updatedAt),
    items: (Array.isArray(c.rows) ? c.rows : []).map(r => catalogCard(obj(r))).filter(card => card !== null),
  }
}
