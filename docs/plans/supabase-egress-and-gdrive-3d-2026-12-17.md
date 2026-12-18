# Supabase Egress Assault & Google Drive 3D/AR Asset Plan (17 Dec 2026)

Goal: eliminate Supabase excess-usage lockouts by moving heavy media (videos, 3D `.glb`/`.usdz`, geometry maps) to Google Drive and cutting Postgres egress/query bloat across sync and feature views.

---

## 1. Google Drive for 3D / AR Assets (`.glb` + `.usdz`) & Heavy Media

Current state: `public/models/3d/models_3d_manifest.json` already carries `drive_file_id` entries alongside static viewer HTMLs.

### Fetching & Caching Paths
1. **iOS Companion AR (`onyxAR` + `OnyxLocalMediaStore`)**:
   - Native `URLSession` downloads directly from `https://drive.usercontent.google.com/download?id=<FILE_ID>&export=download&confirm=t` (zero browser CORS, zero Supabase egress).
   - Cache on disk in `Library/Caches/Onyx3D/<fileId>.{usdz,glb}` so each asset downloads once.
   - Feed the local `.usdz` file URL directly into `.quickLookPreview($url)` / `RealityView`.
   - Serve cached `.glb` bytes to `WKWebView` Three.js via `onyx-local://media/<uuid>.glb` (`Access-Control-Allow-Origin: *`).
2. **External Web Browsers (outside iOS Companion)**:
   - Direct `drive.google.com/uc` downloads fail browser CORS.
   - Use Google Drive API v3 `https://www.googleapis.com/drive/v3/files/<FILE_ID>?alt=media&key=<RESTRICTED_DRIVE_API_KEY>` (returns `Access-Control-Allow-Origin: *` for public files; restrict key to HTTP referrer `jouhayerk-cloud.github.io/*` + read-only Drive API; cache in browser `CacheStorage` / IndexedDB).
   - Optional high-traffic CDN tier later: Cloudflare R2 (10 GB free, \$0 egress, native `model/vnd.usdz+zip` + CORS).

### Upload Path
- **Files ≤25 MB** (photos, most `.glb`/`.usdz`, short clips): upload via existing Apps Script `SCRIPT_URL` (`action: 'uploadMedia'`).
- **Files >25 MB** (4K/1080p videos, raw LiDAR scans): Apps Script mints a **Google Drive Resumable Upload session URI** (`uploadType=resumable`), and the client `PUT`s chunks directly to Google Drive — bypassing both Supabase Storage and Apps Script's ~50 MB `doPost` limit.
- **Postgres footprint**: store only `{ drive_file_id, mime, size }` (~60 bytes) in Supabase Postgres instead of hosted storage files or large inline blobs.

---

## 2. Supabase Excess-Usage Assault Audit (Ranked by Impact)

### P0 — Move Videos off Supabase Storage (`inventory-media` bucket)
- `src/lib/utils.tsx:156`: `handleFileUpload` uploads `videos/*` to `supabase.storage.from('inventory-media')`.
- `src/lib/catalogHubPipeline.ts:403`: uploads AI clips `generated_videos/*` to `supabase.storage.from('inventory-media')`.
- **Action**: Route both video uploaders to Google Drive (Apps Script / resumable upload), backfill existing `inventory-media` URLs to Drive file IDs, and empty the `inventory-media` bucket.

### P0 — Kill Remaining `inventory.select('*')` Pulling `spatial_points` (~0.5 MB/row)
- `src/features/archive/useArchive.ts:44, 120, 147`
- `src/features/archived/useArchiveItems.ts:66, 253`
- `src/features/control/DatabaseStatsPanel.tsx:122, 127`
- `src/features/core/MainHeader.tsx:2459`
- `src/features/catalog/BatchActionsModal.tsx:249`
- **Action**: Replace every `.select('*')` on `inventory` with `INVENTORY_SYNC_COLUMNS` (or explicit minimal columns), and switch `DatabaseStatsPanel.tsx` counts to `select('id', { count: 'exact', head: true })`.

### P1 — Fix Sync Egress Amplification (`syncEngine.ts`, `DataSyncProvider.tsx`, `MainHeader.tsx`)
- `src/lib/syncEngine.ts:130-160`: single shared `LAST_SYNC_KEY` never advances if ANY table times out, forcing repeated full-table re-pulls across all 5 tables. Switch to **per-table checkpoints** (`onyx_last_synced_at_<table>`).
- `src/components/DataSyncProvider.tsx:30`: `fetchAllFinance()` re-pulls the entire `finance` table (`select('*')`) on every initial load and every finance Realtime event. Switch to RxDB delta pull + explicit column projection.
- `src/features/core/MainHeader.tsx:1519, 1827, 2881`: repeated full `shipments.select('*')` fetches. Read from RxDB `shipments` or delta-pull.

### P1 — Shrink Wide JSONB Columns in Sync & Postgres
- `src/lib/database.ts:24`: `spatial_masks`, `spatial_boxes_2d`, `spatial_boxes_3d`, and `_pixel_map_hex` inside `processed_media_urls` still ride in `INVENTORY_SYNC_COLUMNS`, and `item_segmentation` syncs with `select('*')`.
- **Action**: Strip heavy geometry/mask fields from default list sync (lazy-load by `id` only when editing masks/3D) and offload new heavy hex maps / segmentation masks as JSON files on Google Drive with only `drive_file_id` in Postgres.

### P2 — Edge Functions & MCP (`supabase/functions/`)
- Audit `supabase/functions/_shared/onyxDataHandlers.ts` (29 queries) and `supabase/functions/artifact/index.ts`.
- Add `Cache-Control: public, max-age=300, s-maxage=600` on public catalog/artifact responses, enforce explicit column lists, and never return `spatial_points` or `spatial_masks`.

---

## 3. Suggested Execution Order
1. **Wave 1 (Immediate Egress Cut)**: Switch `useArchive`, `useArchiveItems`, `DatabaseStatsPanel`, `MainHeader`, `BatchActionsModal` off `inventory.select('*')`; move `syncEngine.ts` to per-table checkpoints; replace `fetchAllFinance` full re-pulls with delta sync.
2. **Wave 2 (Storage Zero-Out)**: Route `handleFileUpload` (`utils.tsx`) and `catalogHubPipeline.ts` video uploads to Google Drive + resumable upload; migrate & purge `inventory-media` bucket.
3. **Wave 3 (3D/AR Drive Cache + Thin Sync)**: Add `Library/Caches/Onyx3D` Drive fetcher to `OnyxCompanion`, browser Drive API v3 loader with `CacheStorage` for Three.js, and strip heavy mask/geometry JSONB from `INVENTORY_SYNC_COLUMNS`.
