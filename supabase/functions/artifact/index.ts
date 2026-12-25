import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { catalogBody, cleanImageUrl, cutoutImages, isHttp, catalogCode, isVideo, num, processedImages, publicModels3d, retailFromCost } from "./shape.ts"
import { fullHexMapFor } from "../_shared/hexMapPreview.ts"

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ""
// Service role, not anon. This runs server-side only, so the key never reaches a
// browser — and it lets the database stay fully closed to anonymous callers while
// this function remains the single, curated public lookup path for printed QR tags.
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ""

const APP_URL = 'https://jouhayerk-cloud.github.io/onyx.mx/'

// Columns this function reads. Acquisition cost (price_mxn), landed cost,
// book_acquisition, vendor notes and every payment field are deliberately
// absent, so they cannot reach a response by any code path below.
//
// AQ and LD codes ARE read and published, on Ramses's instruction (19 Sep
// 2026): the public page shows the codes and USD retail, and no other price.
// Until then they were withheld because the codes encode cost — anyone who
// knows the cypher can read acquisition and landed cost back out of them.
// That trade-off is his call; this note is so nobody re-discovers it the hard
// way.
const PUBLIC_FIELDS = [
  'id', 'item_id', 'item_number', 'workbook',
  'shape', 'material', 'color', 'quantity',
  'weight_kg', 'height_cm', 'width_cm', 'length_cm',
  'short_description', 'detailed_description', 'generated_description',
  'generated_color', 'generated_type',
  'media_urls', 'processed_media_urls', 'generated_png_url', 'generated_svg_url',
  'generated_image_urls', 'axo_icon_url', 'spatial_masks',
  'models_3d', 'ar_ready',
  'status', 'book_barcode', 'book_retail', 'book_aq_code', 'book_land_code'
].join(',')

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS'
}

// ── Copy ─────────────────────────────────────────────────────────────────────
// AI bodies are stored as HTML for Shopify. The public record carries TEXT, so
// no stored markup is ever served to a browser: breaks become newlines, tags
// are dropped, the common entities decoded.
function htmlToText(html: unknown): string {
  if (!html) return ''
  return String(html)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

// The whole public record, and the only shape the tag page renders. Every field
// is chosen here, on the server: there is no "hide it in the UI" anywhere.
function publicArtifact(item: Record<string, unknown>) {
  const s = (v: unknown) => String(v ?? '').trim()
  const tag = s(item.book_barcode)
  const images = processedImages(item)
  let pmuObj: Record<string, unknown> = {}
  const rawPmu = item.processed_media_urls
  if (rawPmu && typeof rawPmu === 'object') {
    pmuObj = rawPmu as Record<string, unknown>
  } else if (typeof rawPmu === 'string' && rawPmu.trim().startsWith('{')) {
    try { pmuObj = JSON.parse(rawPmu) || {} } catch (_e) { pmuObj = {} }
  }
  const rawHex = typeof pmuObj['_pixel_map_hex'] === 'string' ? pmuObj['_pixel_map_hex'].trim() : ''
  const dims = typeof pmuObj['dimensions'] === 'string' ? pmuObj['dimensions'].trim() : ''
  const hexMap = rawHex
    ? (/^\d+x\d+:/.test(rawHex) ? rawHex : (dims ? `${dims}:${rawHex}` : rawHex))
    : null
  const hexPngUrl = isHttp(pmuObj['_hex_png_url']) ? cleanImageUrl(String(pmuObj['_hex_png_url'])) : null
  const hexPngDims = typeof pmuObj['_hex_png_dims'] === 'string' && pmuObj['_hex_png_dims'].trim()
    ? pmuObj['_hex_png_dims'].trim()
    : null
  const bandShades = typeof pmuObj['_band_shades'] === 'string' && pmuObj['_band_shades'].trim()
    ? pmuObj['_band_shades'].trim()
    : null
  const models3d = publicModels3d(item.models_3d, item.ar_ready)
  const arReady = models3d ? models3d.ar_ready : item.ar_ready === true

  return {
    tag,
    vendor: tag.slice(0, 2).toUpperCase(),
    workbook: s(item.workbook),
    quantity: Number(item.quantity) || 1,
    name: [s(item.shape), s(item.short_description)].filter(Boolean).join(' '),
    stone: [s(item.color), s(item.material)].filter(Boolean).join(' '),
    title: s(item.detailed_description) || null,
    body: htmlToText(item.generated_description) || null,
    type: s(item.generated_type).split('>').map(p => p.trim()).filter(Boolean),
    colors: s(item.generated_color).split(',').map(c => c.trim()).filter(Boolean),
    specs: {
      widthCm: num(item.width_cm),
      heightCm: num(item.height_cm),
      lengthCm: num(item.length_cm),
      weightKg: num(item.weight_kg),
    },
    codes: { aq: s(item.book_aq_code) || null, ld: s(item.book_land_code) || null },
    retailUsd: num(item.book_retail),
    images,
    cutouts: cutoutImages(item),
    icon: isHttp(item.axo_icon_url) ? cleanImageUrl(item.axo_icon_url) : null,
    cutoutUrl: isHttp(item.generated_png_url) ? cleanImageUrl(item.generated_png_url) : (images[0] || null),
    // Processed only: this used to serve the first raw upload from media_urls.
    cleanPhotoUrl: images[0] || null,
    svgUrl: isHttp(item.generated_svg_url) ? cleanImageUrl(item.generated_svg_url) : null,
    hexMap,
    hexPngUrl,
    hexPngDims,
    bandShades,
    arReady,
    models3d,
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const url = new URL(req.url)

  const findTag = (str: string) => {
    if (!str) return null
    const match = str.match(/(tagid[=\-:_ ]*([A-Z0-9\-]{4,20}))|(SU[0-9]{3,}[A-Z]{0,2})/i)
    if (!match) return null
    return match[2] || match[0]
  }

  const tagid = findTag(url.search) || findTag(url.pathname)
  const wantsJson = url.searchParams.get('format') === 'json'
  const userAgent = req.headers.get('user-agent') || ''
  const isCrawler = /bot|facebookexternalhit|whatsapp|slack|twitterbot|linkedinbot/i.test(userAgent)

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' }
  })

  // ── Catalog mode (?catalogid=<Label>-<code>&format=json): the public live catalog page ──
  // One service-role read that strips the hex map in Postgres; cards are built in shape.ts.
  const catalogId = url.searchParams.get('catalogid')
  if (catalogId !== null) {
    const code = catalogCode(catalogId)
    if (!code) return json({ found: false }, 404)
    const { data, error } = await supabase.rpc('get_public_catalog', { p_code: code })
    if (error) { console.error('[artifact] catalog lookup failed:', error.message); return json({ found: false }, 500) }
    const body = catalogBody(data)
    return json(body, body.found ? 200 : 404)
  }

  // ── Crate mode (?crateid=<logistics id>&format=json): the public crate catalog page ──
  // Returns every crate with only the columns crate naming needs (so the page
  // numbers crates exactly like the app and PDF), the requested crate tree with
  // its notes, its items with PUBLIC_FIELDS, and vendor stubs for items in other
  // crates. Same price policy as tags: AQ / LD codes and USD retail only.
  const crateId = url.searchParams.get('crateid')
  if (crateId) {
    const { data: crates, error } = await supabase.from('logistics').select(
      'id,status,type,inventory_ids,parent_id,updated_at,date,width_cm,length_cm,height_cm,contents_summary,description')
    if (error || !crates) { console.error('[artifact] crate lookup failed:', error?.message); return json({ found: false }, 500) }
    if (!crates.some(c => String(c.id) === crateId)) return json({ found: false }, 404)

    const tree = new Set<string>([crateId])
    for (let grew = true; grew;) {
      grew = false
      for (const c of crates) if (c.parent_id && tree.has(String(c.parent_id)) && !tree.has(String(c.id))) { tree.add(String(c.id)); grew = true }
    }
    const invIdsOf = (c: Record<string, unknown>) => String(c.inventory_ids || '').split(',').map(e => e.split(':')[0].trim()).filter(Boolean)
    const treeInv = new Set<string>(), otherInv = new Set<string>()
    for (const c of crates) for (const id of invIdsOf(c)) (tree.has(String(c.id)) ? treeInv : otherInv).add(id)
    treeInv.forEach(id => otherInv.delete(id))

    // Crates also hold `production` rows (the app merges both tables, inventory first).
    // Production carries price_unit / total / advance, so only these columns are read.
    const PROD_PUBLIC = 'id,tag_id,vendor_id,description,quantity,status'
    const none = { data: [] }
    const [full, stubs, prodFull, prodStubs] = await Promise.all([
      treeInv.size ? supabase.from('inventory').select(PUBLIC_FIELDS).in('id', [...treeInv]) : none,
      otherInv.size ? supabase.from('inventory').select('id,item_id').in('id', [...otherInv]) : none,
      treeInv.size ? supabase.from('production').select(PROD_PUBLIC).in('id', [...treeInv]) : none,
      otherInv.size ? supabase.from('production').select('id,vendor_id').in('id', [...otherInv]) : none,
    ])
    return json({
      found: true,
      crates: crates.map(c => ({
        ...c,
        // Notes and free text only for the scanned crate tree; other crates keep only their [IDX]/[BW] tokens.
        description: tree.has(String(c.id)) ? c.description : null,
        contents_summary: tree.has(String(c.id)) ? c.contents_summary : (String(c.contents_summary || '').match(/\[(IDX|BW):[^\]]*\]/g) || []).join(' '),
      })),
      items: [...(full.data || []), ...(stubs.data || []), ...(prodFull.data || []), ...(prodStubs.data || [])],
    })
  }

  // ── Latest mode (?latest=<N>&format=json): newest tagged items for the public Home Screen widget ──
  // Ramses approved a public recent-items feed (15 Dec 2026). Only items with a processed
  // image; no LD code, hex map, body, ids or raw photos. USD retail and the AQ code are public by the
  // same decision as tags: the widget prints the tag line TAGID-<retail><aq>, as the tag page does.
  if (url.searchParams.has('latest')) {
    const n = Math.min(100, Math.max(1, parseInt(url.searchParams.get('latest') || '12', 10) || 12))
    const { data: rows, error } = await supabase
      .from('inventory').select(PUBLIC_FIELDS)
      .not('book_barcode', 'is', null)
      .order('created_at', { ascending: false })
      .limit(n * 4)
    if (error || !rows) { console.error('[artifact] latest lookup failed:', error?.message); return json({ found: false }, 500) }
    const items = rows
      .map(r => publicArtifact(r as unknown as Record<string, unknown>))
      .filter(a => a.tag && a.images.length > 0)
      .slice(0, n)
      .map(a => ({
        tag: a.tag, vendor: a.vendor, name: a.name, stone: a.stone, type: a.type,
        colors: a.colors, specs: a.specs, retailUsd: a.retailUsd, aq: a.codes.aq,
        // The main PNG cutout (generated_png_url), else the processed photo.
        cutout: a.cutoutUrl,
        image: a.images[0], url: `${APP_URL}?tagid=${encodeURIComponent(a.tag)}`,
      }))
    return new Response(JSON.stringify({ found: items.length > 0, items }), {
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900, s-maxage=900' }
    })
  }

  let item: Record<string, unknown> | null = null
  let lookupError: string | null = null

  if (tagid) {
    try {
      const { data, error } = await supabase
        .from('inventory').select(PUBLIC_FIELDS)
        .eq('book_barcode', tagid).maybeSingle()
      if (error) lookupError = error.message
      item = data

      if (!item) {
        // Legacy/production fallback: parse the printed barcode structure.
        const match = tagid.match(/^([A-Z]{2})([0-9]{3})([0-9]+)([A-Z]+)$/i)
        if (match) {
          const [, , wb, n] = match
          const { data: pData, error: pErr } = await supabase
            .from('inventory').select(PUBLIC_FIELDS)
            .or(`workbook.eq.${wb},workbook.eq.V${wb},workbook.eq.v${wb}`)
            .eq('item_number', parseInt(n, 10))
          if (pErr) lookupError = pErr.message
          item = pData?.[0] ?? null
        }
      }
    } catch (e) {
      lookupError = String(e)
    }
  }

  if (lookupError) console.error('[artifact] lookup failed:', lookupError)

  // Retail is derived from price_mxn, which must never leave the server. All 497
  // items carry book_retail as of 19 Sep 2026, so this only runs for a record
  // saved without it; it reads the cost, computes retail, and returns only the
  // result, mirroring calculateCodesAndPrices():
  //   acquisition USD = price_mxn / rate;  landed = acq * 1.4;  retail = landed * 12
  if (item && (item.book_retail === null || item.book_retail === undefined)) {
    try {
      const { data: priced } = await supabase
        .from('inventory').select('price_mxn').eq('id', item.id as string).maybeSingle()
      const costMxn = Number(priced?.price_mxn ?? 0)
      const retail = retailFromCost(costMxn)
      if (retail !== null) item.book_retail = retail
    } catch (_e) { /* leave retail null rather than failing the lookup */ }
  }

  const artifact = item ? publicArtifact(item) : null

  // processed_media_urls keeps a <=30x30 preview of the hex map (egress); the tag page's 3D view
  // gets the full map, read from spatial_points for this one item. Crate and latest lists keep the preview.
  if (artifact?.hexMap && item) {
    try {
      const { data: sp } = await supabase.from('inventory').select('spatial_points').eq('id', item.id as string).maybeSingle()
      // Match on the bare cells: hexMap may carry a "COLSxROWS:" prefix, and the full map needs its own.
      const full = fullHexMapFor(sp?.spatial_points, artifact.hexMap.replace(/^\d+x\d+:/, ''))
      if (full) {
        const maps = typeof sp!.spatial_points === 'string' ? JSON.parse(sp!.spatial_points) : sp!.spatial_points
        const m = maps.find((e: Record<string, unknown>) => e?.hex_string === full)
        artifact.hexMap = `${m.cols}x${m.rows}:${full}`
      }
    } catch (_e) { /* keep the preview */ }
  }

  // ── JSON mode: what the in-app tag page calls ──────────────────────────────
  // `artifact` is the curated public record the redesigned tag page renders.
  // `data` keeps the previous shape so the app build currently deployed keeps
  // working until the next deploy — but with its gallery narrowed to the same
  // processed-only images, and without the processing map, so no build of the
  // app can show a raw upload from this response.
  if (wantsJson) {
    let legacy: Record<string, unknown> | null = null
    if (item && artifact) {
      legacy = { ...item }
      delete legacy.processed_media_urls
      delete legacy.spatial_masks
      delete legacy.book_aq_code
      delete legacy.book_land_code
      delete legacy.models_3d
      legacy.ar_ready = artifact.arReady
      if (artifact.models3d) legacy.models_3d = artifact.models3d
      legacy.media_urls = artifact.images.join(',')
      legacy.generated_png_url = null
      legacy.generated_image_urls = null
    }
    return new Response(
      JSON.stringify(item ? { found: true, data: legacy, artifact } : { found: false, data: null, artifact: null }),
      {
        status: item ? 200 : lookupError ? 500 : 404,
        headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': item || !lookupError ? 'public, max-age=60' : 'no-store' }
      }
    )
  }

  const appUrl = `${APP_URL}?tagid=${encodeURIComponent(tagid || '')}`

  if (!isCrawler) return Response.redirect(appUrl, 302)

  // ── Crawler metadata (link previews) ───────────────────────────────────────
  const esc = (s: unknown) =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;')

  const title = esc(artifact?.title || tagid || 'ONYX ARTIFACT')
  const desc = artifact
    ? esc([artifact.tag, artifact.name, artifact.stone].filter(Boolean).join(' · ').toUpperCase())
    : 'Secure Traceability Hub'

  // A processed photograph, else the axonometric icon, else the logo — never a
  // raw upload, which is what this used to take from media_urls.
  const img = artifact?.images[0] || artifact?.icon || `${APP_URL}OnyxMini.svg`

  const html = `<!DOCTYPE html><html><head>
    <meta charset="UTF-8">
    <title>${title}</title>
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${desc}">
    <meta property="og:image" content="${esc(img)}">
    <meta property="og:image:alt" content="${title}">
    <meta property="og:type" content="website">
    <meta name="twitter:card" content="summary_large_image">
    <meta http-equiv="refresh" content="0;url=${esc(appUrl)}">
  </head><body><a href="${esc(appUrl)}">Loading Artifact...</a></body></html>`

  return new Response(html, {
    headers: { ...cors, 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }
  })
})
