-- Reduce Supabase egress across Realtime broadcasts, delta sync queries, and legacy per-angle hex duplicates.
-- Safe and idempotent to run in Supabase SQL Editor once egress restriction is lifted.

-- 1. Stop Supabase Realtime from broadcasting full `inventory` rows (~0.5 MB `spatial_points` per edit) to every connected tab.
--    The client now uses lightweight `updated_at` delta polling for inventory (without `spatial_points`).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'inventory'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.inventory;
  END IF;
EXCEPTION
  WHEN undefined_object OR insufficient_privilege THEN
    RAISE NOTICE 'Skipped dropping public.inventory from supabase_realtime: %', SQLERRM;
END $$;

-- 2. Index `updated_at` for fast delta sync pulls (startup delta sync, tab-focus delta poll, finance delta fetch).
CREATE INDEX IF NOT EXISTS idx_inventory_updated_at ON public.inventory (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_finance_updated_at ON public.finance (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_production_updated_at ON public.production (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_logistics_updated_at ON public.logistics (updated_at DESC);

-- 3. One-shot cleanup helper to strip redundant per-angle `_pixel_map_hex_0..15` duplicates from `inventory.processed_media_urls`
--    while keeping the master `_pixel_map_hex` swatch and all media URLs intact.
CREATE OR REPLACE FUNCTION public.prune_duplicate_hex_maps()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  updated_rows integer := 0;
BEGIN
  UPDATE public.inventory
     SET processed_media_urls = (
       processed_media_urls::jsonb
         - '_pixel_map_hex_0' - '_pixel_map_hex_1' - '_pixel_map_hex_2' - '_pixel_map_hex_3'
         - '_pixel_map_hex_4' - '_pixel_map_hex_5' - '_pixel_map_hex_6' - '_pixel_map_hex_7'
         - '_pixel_map_hex_8' - '_pixel_map_hex_9' - '_pixel_map_hex_10' - '_pixel_map_hex_11'
         - '_pixel_map_hex_12' - '_pixel_map_hex_13' - '_pixel_map_hex_14' - '_pixel_map_hex_15'
     )::text
   WHERE pg_input_is_valid(processed_media_urls, 'jsonb')
     AND jsonb_typeof(processed_media_urls::jsonb) = 'object'
     AND processed_media_urls::jsonb ?| ARRAY[
       '_pixel_map_hex_0', '_pixel_map_hex_1', '_pixel_map_hex_2', '_pixel_map_hex_3',
       '_pixel_map_hex_4', '_pixel_map_hex_5', '_pixel_map_hex_6', '_pixel_map_hex_7',
       '_pixel_map_hex_8', '_pixel_map_hex_9', '_pixel_map_hex_10', '_pixel_map_hex_11',
       '_pixel_map_hex_12', '_pixel_map_hex_13', '_pixel_map_hex_14', '_pixel_map_hex_15'
     ];
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  RETURN updated_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_duplicate_hex_maps() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_duplicate_hex_maps() TO service_role;

-- Optional: after applying this migration in Supabase SQL Editor, run once to reclaim DB size and sync bandwidth:
-- SELECT public.prune_duplicate_hex_maps();
