# Supabase Egress Assault & Google Drive 3D/AR Asset Plan (17 Dec 2026, revised 17 Dec)

Goal: eliminate Supabase excess-usage lockouts by moving heavy media (videos, 3D `.glb`/`.usdz`, geometry maps) to Google Drive and cutting Postgres egress/query bloat across sync and feature views.

## Decisions (Ramses, 17 Dec)
- **Start with Wave 1** (query/sync fixes, nothing deleted).
- **`inventory-media` bucket: stop new uploads only.** Existing files stay. Migrating and purging old files is a separate step that needs Ramses's explicit OK.
- **Sticker/QR URL**: new NFC and QR stickers carry `https://jouhayerk-cloud.github.io/onyx.mx/?tagid=<barcode>`. Already-printed Supabase `artifact?tagid=` labels keep working. Note: the public tag page (`TagPublicView` → `fetchPublicArtifactRecord`) still calls the `artifact` edge function for JSON, so a scan is still one edge call; the gain is one URL everywhere, ready for Universal Links.

## Measured sizes (17 Dec, read-only SQL)
| Data | Rows | Size |
|---|---|---|
| `inventory` (all columns) | 787 | 26 MB |
| `inventory.spatial_points` (not synced) | 676 | 17 MB |
| `inventory.processed_media_urls` (synced) | | 7.5 MB |
| `item_segmentation` (synced, `select('*')`) | 754 | 5.2 MB on disk; ~16 MB as JSON (`contour_points` 11 MB, `svg_data` 5.2 MB) |
| `processed_media_urls._pixel_map_hex` (master map, synced) | 676 | ~25 MB as JSON (~37 KB/item) |
| `processed_media_urls._pixel_map_hex_N` (old per-angle duplicates) | ~55 | ~1.2 MB |
| `inventory.spatial_masks` / `spatial_boxes_2d` / `_3d` | | 207 kB / none / none |
| `finance` | 201 | 76 kB |
| `shipments` | 1 | 210 kB |

So: every `select('*')` on inventory costs ~3x the synced columns; `processed_media_urls` and `item_segmentation` are the next real targets; finance, shipments and masks/boxes are too small to be worth changing.

---

## 1. Google Drive for 3D / AR Assets (`.glb` + `.usdz`) & Heavy Media

Current state: `public/models/3d/models_3d_manifest.json` already carries `drive_file_id` entries alongside static viewer HTMLs.

### Fetching & Caching Paths
1. **iOS Companion AR (`onyxAR` + `OnyxLocalMediaStore`)**:
   - Native `URLSession` downloads directly from `https://drive.usercontent.google.com/download?id=<FILE_ID>&export=download&confirm=t` (zero browser CORS, zero Supabase egress).
   - Cache on disk in `Library/Caches/Onyx3D/<fileId>.{usdz,glb}` so each asset downloads once.
   - Open the local `.usdz` with `QLPreviewController` + `ARQuickLookPreviewItem` (needed for `canonicalWebPageURL`); `RealityView` for Tier 2.
   - Serve cached `.glb` bytes to `WKWebView` Three.js via `onyx-local://media/<uuid>.glb` (`Access-Control-Allow-Origin: *`).
2. **External Web Browsers (outside iOS Companion)**:
   - Direct `drive.google.com/uc` downloads fail browser CORS.
   - Use Google Drive API v3 `https://www.googleapis.com/drive/v3/files/<FILE_ID>?alt=media&key=<RESTRICTED_DRIVE_API_KEY>` (public files; key restricted to HTTP referrer `jouhayerk-cloud.github.io/*` + Drive API only; cache in `CacheStorage` / IndexedDB).
   - Risk: Drive throttles popular public files ("too many users have downloaded this file"). Keep **Cloudflare R2** (10 GB free, $0 egress) as the named fallback, not "later".

### Upload Path
- **Files ≤25 MB**: existing Apps Script `SCRIPT_URL` (`action: 'uploadMedia'`).
- **Files >25 MB**: Apps Script mints a Drive Resumable Upload session URI and the client `PUT`s chunks directly to Drive.
  - **Spike first**: the browser `PUT` only passes CORS if the session was created with the page's `Origin` header. Verify Apps Script `UrlFetchApp` can send it before building Wave 2.
- **Postgres footprint**: store `{ drive_file_id, mime, size }` (~60 bytes). TODO before Wave 2: name the column (likely an entry in `media_urls`) and list every reader that builds a public URL from it.

---

## 2. Supabase Excess-Usage Audit (Ranked by Impact, verified against code 17 Dec)

### P0 — `inventory.select('*')` pulling `spatial_points` (~0.5 MB/row)
Real call sites (the earlier list named `useArchive.ts` / `useArchiveItems.ts`, which read `archive_books` / `archive_items` / `archive_finance`, not `inventory`; those are P2):
- `src/features/pico/devices/AdminTab.tsx:293` — **whole table, all columns**. Worst offender.
- `src/features/core/MainHeader.tsx:2459` — list read by barcode/item_id.
- `src/features/control/DatabaseStatsPanel.tsx:122, 127` — hidden rows of `inventory` and `production`.
- `src/features/pico/components/PicoInventoryCardModal.tsx:40`, `src/features/onyx/onyxTools.ts:228`, `src/features/onyx/onyxQueries.ts:354`, `src/lib/artifactUtils.ts:203`, `src/features/inventory/InventoryArtifact.tsx:311`.
- Single-row reads for editing (`ImageCanvasView.tsx:120`, `ProcessView.tsx:387`, `BatchActionsModal.tsx:249`, `ai/run.ts:1992`, `inventoryCreate.ts:562`): change only where the code does not need `spatial_points`.
- **Action**: use `INVENTORY_SYNC_COLUMNS` (or explicit columns); counts use `select('id', { count: 'exact', head: true })`.

### P0 — Stop new video uploads to Supabase Storage
- `src/lib/utils.tsx:156` (`videos/*`) and `src/lib/catalogHubPipeline.ts:403` (`generated_videos/*`).
- **Action**: route new uploads to Drive. Existing bucket files untouched (see Decisions).

### P1 — Sync egress amplification
- `src/lib/syncEngine.ts:130-160`: one shared `LAST_SYNC_KEY`. It already holds back when a table fails (on purpose, so the failed table is re-pulled), but then **all five tables** re-pull from the old checkpoint. Switch to per-table checkpoints (`onyx_last_synced_at_<table>`), keeping the same "advance only on success" rule per table.
- ~~`fetchAllFinance()` to RxDB~~ and ~~`shipments` delta~~: **dropped** — `finance` is 76 kB and `shipments` 210 kB in total (measured), and the finance path is money code. Not worth the risk.
- **Printed QR labels** (`PackingModule.tsx:152, 189`, `UnifiedInventoryView.tsx:983`) encode the Supabase `artifact?tagid=` edge URL, so every scan is an edge call. Switch new labels to the GitHub Pages `?tagid=` URL (`App.tsx:100` / `MainAppView.tsx:154` already resolve it).

### P1 — Wide JSONB columns in sync
- **`item_segmentation`: done (Wave 1b)** — removed from the `syncEngine` pull. Nothing read the local RxDB copy; `segmentationStore.ts` reads Supabase directly.
- **Master hex map (`_pixel_map_hex`, ~25 MB)**: kept in the synced copy on purpose (`database.ts:12`); lists, swatches and axonometric icons read it (`utils.tsx:2091`, `axonometric.ts:418`, `run.ts:519`). **Decision (Ramses, 18 Dec): small synced preview.** Sync a 30x30 copy for lists and icons; load the full 120x120 map by `id` in the hex editor, 3D and AI paths. Backfilling the preview writes to the database: only with Ramses's OK.
- Old `_pixel_map_hex_N` duplicates (~1.2 MB): save paths already delete them; a one-off SQL cleanup is a DB write and needs Ramses's OK.
- Masks/boxes are negligible (207 kB).

### P2 — Archive views, Edge Functions & MCP
- `useArchive.ts:44, 120, 147`, `useArchiveItems.ts:66, 253`: `select('*')` on archive tables; project columns once their row shape is checked.
- `supabase/functions/_shared/onyxDataHandlers.ts`, `supabase/functions/artifact/index.ts`: `Cache-Control: public, max-age=300, s-maxage=600` on public responses, explicit column lists, never `spatial_points` / `spatial_masks`.

---

## 3. Execution Order
0. **Wave 0 — startup full pull (18 Dec, root cause of the Supabase lockout)**: `database.ts` `pullReplication` re-downloaded all five synced tables in full on every page load (~25 MB of hex JSON each time). Now a delta pull (`updated_at >= checkpoint - 5 min`) plus an ids-only list for the prune once a local copy and checkpoint exist. Committed locally on `perf/supabase-egress-wave1`.
   - **Needs Ramses's OK to apply**: `supabase/migrations/20261218000000_synced_tables_updated_at_triggers.sql`. The five synced tables have no `updated_at` trigger (checked 18 Dec), so writes that don't set `updated_at` are invisible to delta sync.
0b. **Hex preview (18 Dec, committed locally)**: new saves store a <=30x30 nearest-sampled preview in `_pixel_map_hex` (+ `dimensions`); full grid stays in `spatial_points`. Helper `src/lib/hexMapPreview.ts` (copy in `supabase/functions/_shared/`, mirror in `batch_extract_60x60_826.py`). Hex editor loads `spatial_points` by id before editing and blocks save until loaded. Artifact function serves the full map for single tag lookups.
   - **Needs Ramses's OK to apply**: `supabase/migrations/20261218010000_hex_map_preview_backfill.sql`. Dry run 18 Dec: 676 rows with a hex map, all have the full map in `spatial_points`; 239 change (120x120->30x30, 60x45->30x23, 45x60->23x30, 27x60->14x30); 23 MB -> 1.6 MB.
   - Lower-resolution icons wherever synced rows feed them (lists, axonometric icons, PDF export via `extractRawItemHexString`).
1. **Wave 1 (done locally, uncommitted, worktree `C:\Jouhayerk\git\app-wt\EGRESS1`, branch `perf/supabase-egress-wave1` from `origin/main`)**:
   - 8 list/lookup reads moved from `select('*')` to `INVENTORY_SYNC_COLUMNS` (AdminTab, MainHeader, DatabaseStatsPanel, PicoInventoryCardModal, onyxTools, onyxQueries, artifactUtils, InventoryArtifact).
   - `INVENTORY_SYNC_COLUMNS` now typed as its literal string so supabase-js keeps row types.
   - Per-table sync checkpoints in `syncEngine.ts` (shared key still seeds old installs and drives the manual poll).
   - QR links in `PackingModule.tsx` (3) and `UnifiedInventoryView.tsx` (1) moved to the GitHub Pages `?tagid=` URL.
   - Left as is: single-row edit reads (`ImageCanvasView`, `ProcessView`, `BatchActionsModal`, `ai/run.ts`, `inventoryCreate`); `ai/run.ts` uses `spatial_points`.
   - `tsc --noEmit`: no new errors (4 pre-existing in untouched files).
   - Committed locally: `c7dc43a4`; Wave 1b (`item_segmentation` pull removed) committed on top. Not pushed (Ramses: continue locally).
2. **Wave 2 (18 Dec, committed locally, worktree `C:\Jouhayerk\git\app-wt\EGRESS2`, branch `perf/supabase-egress-wave2`)**: new video uploads go to Drive, nothing written to `inventory-media` any more.
   - `handleFileUpload` (`utils.tsx`) sends videos through the Apps Script `uploadMedia` path; stored URL is the Drive `uc?export=view&id=<id>` plus `&video=1`, because a Drive link has no extension and `isVideoFile` now also accepts that marker. `catalogHubPipeline` generated clips use the same helper.
   - Size guard: videos over 25 MB throw `Video too large ...` (shown by each caller's existing error toast/list); no Supabase fallback. `shortcut:` comment marks the resumable upload as the upgrade.
   - Remaining: resumable-upload Origin spike (then lift the 25 MB cap); generated clips land in the main upload folder, not `Generated Videos` (`folderType: 'video_gen'` unused); bucket migration/purge only on Ramses's OK.
3. **Wave 3**: hex-map decision (above), 3D/AR Drive cache in `OnyxCompanion`, browser Drive API v3 loader.
