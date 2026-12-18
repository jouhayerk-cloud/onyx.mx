-- Shrink processed_media_urls._pixel_map_hex to a <=30x30 preview (src/lib/hexMapPreview.ts, same
-- nearest sampling). This key is synced to every device; the 208 maps at 120x120 (~115 KB each) were
-- most of the egress that locked the free plan in Dec 2026. The full grids stay in spatial_points.
-- Safety: a row is only changed when its full map is present in spatial_points, so nothing is lost.
-- updated_at moves so delta sync brings the small copy down. Not applied yet: needs Ramses's OK.
create function pg_temp.hex_map_preview(hex text, dims text, max_side int default 30)
returns table (preview text, preview_dims text) language plpgsql immutable as $$
declare cells text[]; cols int; rws int; nc int; nr int; scale numeric;
begin
  if dims is null or dims !~ '^\d+x\d+$' then return query select hex, dims; return; end if;
  cols := split_part(dims, 'x', 1)::int;
  rws := split_part(dims, 'x', 2)::int;
  cells := string_to_array(hex, ',');
  if coalesce(array_length(cells, 1), 0) <> cols * rws or greatest(cols, rws) <= max_side then
    return query select hex, dims; return;
  end if;
  scale := greatest(cols, rws)::numeric / max_side;
  nc := greatest(1, floor(cols / scale + 0.5)::int);  -- JS Math.round
  nr := greatest(1, floor(rws / scale + 0.5)::int);
  return query
    select string_agg(cells[((2 * y + 1) * rws / (2 * nr)) * cols + (2 * x + 1) * cols / (2 * nc) + 1], ',' order by y, x),
           nc || 'x' || nr
    from generate_series(0, nr - 1) y, generate_series(0, nc - 1) x;
end $$;

-- Same 4x4 -> 2x2 check as the TypeScript self-check.
do $$ begin
  assert (select preview from pg_temp.hex_map_preview(
            (select string_agg('#' || lpad(i::text, 6, '0'), ',' order by i) from generate_series(0, 15) i), '4x4', 2))
         = '#000005,#000007,#000013,#000015', 'hex_map_preview 4x4 -> 2x2';
end $$;

with src as (
  select i.id, i.processed_media_urls::jsonb as pmu, i.processed_media_urls::jsonb ->> '_pixel_map_hex' as full_hex
  from public.inventory i
  where i.processed_media_urls like '{%'
    and i.processed_media_urls::jsonb ? '_pixel_map_hex'
    and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(i.spatial_points) = 'array' then i.spatial_points else '[]'::jsonb end) e
                where e ->> 'hex_string' = i.processed_media_urls::jsonb ->> '_pixel_map_hex')
), p as (
  select s.id, s.pmu, h.preview, h.preview_dims
  from src s, pg_temp.hex_map_preview(s.full_hex, s.pmu ->> 'dimensions') h
  where h.preview_dims is distinct from (s.pmu ->> 'dimensions')
)
update public.inventory i
set processed_media_urls = jsonb_set(jsonb_set(p.pmu, '{_pixel_map_hex}', to_jsonb(p.preview)), '{dimensions}', to_jsonb(p.preview_dims))::text,
    updated_at = now()
from p
where p.id = i.id;
