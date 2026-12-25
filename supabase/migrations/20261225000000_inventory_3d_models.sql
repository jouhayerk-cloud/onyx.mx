-- 3D Models & AR Ready metadata for inventory items.
-- Staged migration (do NOT apply until approved).
-- Plan: C:\Jouhayerk\plans\3d-ar-db-ui-integration-2026-12-25.md
--
-- Architecture:
--   - Google Drive holds master .glb and .usdz binaries (CORS blocks Drive in web <canvas>).
--   - Static/CDN web hosting (e.g. ./models/3d/...) serves web-ready .html viewer, .glb, and .usdz.
--   - Never store GLB, USDZ, or generated videos in Supabase Storage.
--
-- Exact JSONB schema for public.inventory.models_3d (NULL = no 3D/AR model registered):
-- {
--   "ar_ready": false,                    -- boolean; true only after owner verifies item in AR on phone
--   "source": "canoe_builder",            -- "canoe_builder" | "hunyuan3d"
--   "viewer_url": "./models/3d/TAGID.html",
--   "web_glb_url": "./models/3d/glb/TAGID_best.glb",
--   "web_usdz_url": "./models/3d/usdz/TAGID.usdz",
--   "drive_folder_id": "<Drive folder id>",
--   "drive_glb": {
--     "file_id": "<Drive file id>",
--     "url": "https://drive.google.com/uc?export=download&id=<id>",
--     "bytes": 5048576,
--     "sha256": "<hex sha256>"
--   },
--   "drive_usdz": {
--     "file_id": "<Drive file id>",
--     "url": "https://drive.google.com/uc?export=download&id=<id>",
--     "bytes": 3834396,
--     "sha256": "<hex sha256>"
--   },
--   "size_cm": { "x": 110.0, "height": 11.0, "z": 22.0 },
--   "triangles": 63561,
--   "updated_at": "2026-12-25T00:00:00Z"
-- }
--
-- Public exposure policy:
--   - The `artifact` edge function strips all Drive fields (drive_folder_id, drive_glb, drive_usdz)
--     and returns ONLY: ar_ready, source, viewer_url, web_glb_url, web_usdz_url, size_cm, triangles, updated_at.
--   - Authenticated app users receive the full models_3d object including Drive master links.
--
-- Deploy order:
--   1. Apply this migration to Supabase.
--   2. Deploy supabase/functions/artifact.
--   3. Deploy updated frontend (INVENTORY_SYNC_COLUMNS and RxDB schema v21 read models_3d + ar_ready).

ALTER TABLE public.inventory
  ADD COLUMN IF NOT EXISTS models_3d jsonb DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS ar_ready boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS inventory_ar_ready_idx
  ON public.inventory (ar_ready)
  WHERE ar_ready = true;

COMMENT ON COLUMN public.inventory.models_3d IS
  '3D/AR model metadata: public web viewer/GLB/USDZ URLs, physical size_cm, triangle count, source (canoe_builder|hunyuan3d), and Drive master file records. Public edge function strips all Drive fields.';

COMMENT ON COLUMN public.inventory.ar_ready IS
  'True only after owner verifies the item USDZ in AR Quick Look on an iPhone. Mirrors models_3d.ar_ready for indexed querying.';
