-- Item Gallery: Drive locations of an item's published gallery JPGs.
-- Plan: docs/plans/item-gallery-drive-local-2026-12-20.md (Ramses, 20 Dec 2026: new column).
-- NOT APPLIED. Apply after Supabase is back (23 Dec) with Ramses's OK.
--
-- Shape (written by the app after Apps Script `galleryUpload` succeeds):
-- {
--   "published_at": "2026-12-23T10:00:00Z",
--   "folder_id": "<Drive folder id of 826/<Type>/<Shape>/<tagid>>",
--   "item_json_id": "<Drive file id of item.json>",
--   "images": [ { "n": 1, "portrait": "<file id>", "landscape": "<file id>" } ]
-- }
-- NULL = never published. Small (~0.3 KB): safe to include in sync columns.

ALTER TABLE public.inventory
  ADD COLUMN IF NOT EXISTS gallery_drive jsonb;

COMMENT ON COLUMN public.inventory.gallery_drive IS
  'Item Gallery publish record: Drive folder/file ids of rendered portrait and landscape JPGs. NULL = not published.';
