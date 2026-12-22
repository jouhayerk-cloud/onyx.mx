# Database load fix: segmentation per card, whole-table inventory reads

Date: 2026-12-14. Status: steps 1, 2 and the AdminTab part of 3 done (uncommitted). The list reads in 3 were left as they are:
they fetch a handful of rows, and the export and tag-ID viewer may need `spatial_points`. Steps 5 and verification still to do.

## What happened

- 14 Dec, 12:54-14:45 (Mexico City): committed memory stayed at 1.71 GB on a 1 GB (Micro, 60 connections) instance. The database stopped answering (HTTP 522) from 13:10 to 15:40.
- Bursts of 231, 311 and 467 `item_segmentation` requests in 5 minutes, from a Windows browser, each
  `GET item_segmentation?select=*&item_id=eq.<ID>&order=angle_index.asc`. The 467 burst came right before the outage.
- 13 Dec: six statement timeouts on `GET inventory?select=*` (no limit) and
  `?select=*&offset=0&limit=1000&or=(is_hidden...)`, from an iPhone.

## Causes found in code

1. **Segmentation is loaded once per card, not once per opened modal.**
   `UnifiedInventoryView.tsx` mounts `<ItemDetailsModal>` inside every card and row (lines ~1237, ~1513, ~1586), closed.
   `ItemDetailsModal.tsx:247-275` runs `loadSegmentations(itemId)` in a `useEffect` that ignores `isOpen`.
   A list of N items sends N requests. The effect also depends on `baseCutouts`, a `useMemo` on `item`, so every
   RxDB emission (each sync) sends them all again.
2. **`loadSegmentations` selects `*`** (`segmentationStore.ts:142-154`), which includes `svg_data` and `contour_points`.
   The modal only uses `cutout_png_file_id`.
3. **`item_segmentation` is in the delta sync with `select('*')`** (`syncEngine.ts:141`, `syncSelect` returns `*`
   for every table except inventory). Nothing reads the local `db.item_segmentation` collection.
4. **The inventory queries from 13 Dec do not match current code.** `main` already pulls inventory with
   `INVENTORY_SYNC_COLUMNS` in pages of 100 (commit e3be8442, 3 Dec). `limit=1000` with `select=*` is an older
   build, either a stale PWA cache on the iPhone or an un-deployed site. Still-unlimited reads in current code:
   - `features/pico/devices/AdminTab.tsx:293`: `from('inventory').select('*')`, the whole table, with no columns, filter or paging.
   - `select('*')` by id or by a list (fetches `spatial_points`, ~0.5 MB a row): `InventoryArtifact.tsx:311`,
     `MainHeader.tsx:2457`, `artifactUtils.ts:203`, `onyxQueries.ts:354`, `onyxTools.ts:228`,
     `PicoInventoryCardModal.tsx:40`.

## Changes

### 1. Segmentation: load only when the modal opens, one light request
- `ItemDetailsModal.tsx`: return early from the effect unless `isOpen`; key it on `itemId` and `isOpen`, not on the `item` object.
  Keep `baseCutouts` as the fallback.
- `segmentationStore.ts` `loadSegmentations`: select only `angle_index,cutout_png_file_id`.
  Add `loadSegmentationCutouts(itemIds: string[])` using `.in('item_id', ids)` in chunks of 100,
  for any future list view that needs cutouts (one request per 100 items instead of one per item).
- No retries. On error, log once and show `baseCutouts`.

### 2. Drop `item_segmentation` from the client sync
- `syncEngine.ts`: remove the `item_segmentation` entry from `tables`. Nothing reads the local collection; the modal reads Supabase directly.
- Keep the RxDB collection and `SyncTable` union as they are (removing a collection needs a migration; not worth it now).
- If a local reader is added later: add an `ITEM_SEGMENTATION_SYNC_COLUMNS` without `svg_data` / `contour_points` in `syncSelect`.

### 3. Inventory: no whole-table or `*` reads
- `AdminTab.tsx:293`: drop the Supabase fallback, or page it with `syncSelect('inventory')` and `SYNC_PAGE_SIZE`
  (same loop as `MainHeader.tsx:1806`). Only the columns `syncItemEmbeddingsToSupabase` reads.
- Lists by id (`InventoryArtifact.tsx:311`, `MainHeader.tsx:2457`, `artifactUtils.ts:203`): `select(INVENTORY_SYNC_COLUMNS)`.
- Single row reads keep `*` only where `spatial_points` is used (`ProcessView`, `ImageCanvasView`, `ai/run.ts`,
  `BatchActionsModal`, `inventoryCreate`). Others switch to `INVENTORY_SYNC_COLUMNS`.

### 4. No retry storms
- `deltaPull` already stops a table on first error and the run has a 120 s watchdog. Confirm no caller re-runs
  `runSync` on `error` status (only `online`, mount-with-queue and the manual badge do today). No change expected.
- Auth: the 522 `refresh_token` retries come from supabase-js auto refresh; leave them.

### 5. Old builds still in the field
- Deploy after the fix, then confirm the live bundle has no `limit=1000` and no unconditional `item_segmentation` load.
- iPhone and Windows: force the service worker to update (close all tabs, reopen) so the old build stops running.

## Verification
- `npm run build` (tsc) passes.
- Open the inventory list with 300+ items. The browser Network tab shows **0** `item_segmentation` requests until a
  card's cutout modal opens, then **1**.
- A manual sync sends no `item_segmentation` requests; inventory pages use the column list and `limit=100`.
- After deploy, Supabase edge logs show no `inventory?select=*` without `id=eq` and no `item_segmentation` bursts.

## Out of scope
- Compute upgrade (Micro to Small): owner's billing decision.
- `is_hidden` index: add only if the paged inventory query is still slow after this.
