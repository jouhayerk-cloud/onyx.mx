-- Add safe public 3D/AR summary fields to get_public_catalog() so the public live catalog
-- can show 3D/AR availability, filters, variant counts, and a featured 3D specimen showcase
-- without ever exposing Google Drive folder IDs, file IDs, URLs, or cost columns.
-- Preserves all live optimizations (short_description, invoice_title, cutout check skipping
-- processed_media_urls parsing, shipped CTE, and is_hidden filtering).

CREATE OR REPLACE FUNCTION public.get_public_catalog(p_code text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with recursive shipped_units as (
    select l.id::text as id, l.inventory_ids
      from public.logistics l
     where l.status in ('Deployed', 'In Transit')
    union  -- not "union all": a parent_id loop must end
    select c.id::text, c.inventory_ids
      from public.logistics c
      join shipped_units p on c.parent_id = p.id
  ),
  -- inventory_ids is "id" or "id:qty", comma separated; no qty means the whole item.
  shipped as (
    select btrim(split_part(t.entry, ':', 1)) as item_id,
           bool_or(btrim(split_part(t.entry, ':', 2)) !~ '^[0-9]+$') as whole,
           sum(case when btrim(split_part(t.entry, ':', 2)) ~ '^[0-9]+$'
                    then btrim(split_part(t.entry, ':', 2))::numeric end) as qty
      from shipped_units u
     cross join lateral unnest(string_to_array(u.inventory_ids, ',')) as t(entry)
     group by 1
  )
  select jsonb_build_object(
    'title', c.title,
    'subtitle', c.subtitle,
    'updatedAt', c.updated_at,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
          'entry', e.v,
          'book_barcode', i.book_barcode,
          'short_description', i.short_description,
          'invoice_title', i.invoice_title,
          'detailed_description', i.detailed_description,
          'shape', i.shape,
          'color', i.color,
          'material', i.material,
          'quantity', i.quantity,
          'width_cm', i.width_cm,
          'height_cm', i.height_cm,
          'length_cm', i.length_cm,
          'weight_kg', i.weight_kg,
          'book_retail', i.book_retail,
          'price_mxn', case when i.book_retail is null then i.price_mxn end,
          'book_aq_code', i.book_aq_code,
          'media_urls', i.media_urls,
          'generated_png_url', i.generated_png_url,
          'spatial_masks', i.spatial_masks,
          -- Nested CASE: the cast must not run on invalid JSON, nor "-" on a JSON scalar.
          'processed_media_urls', case when not exists (
              -- Same rule as cutoutImages() in supabase/functions/artifact/shape.ts: an item with a
              -- cutout never needs this, and its hex map is too costly to parse for a whole catalog.
              select 1
                from generate_series(0, 11) as a(n)
               cross join lateral (select i.spatial_masks -> ('angle_' || a.n)) as v(j)
               cross join lateral (select case when jsonb_typeof(v.j) = 'array' then v.j -> 0 else v.j end) as f(e)
               cross join lateral (select case jsonb_typeof(f.e)
                   when 'string' then f.e #>> '{}'
                   when 'object' then coalesce(nullif(f.e ->> 'cutoutUrl', ''), nullif(f.e ->> 'mask', ''), nullif(f.e ->> 'pngUrl', ''))
                 end) as u(url)
               where u.url ~* '^https?://'
                 and split_part(split_part(split_part(u.url, '?', 1), '#', 1), '&', 1) !~* '\.(mov|mp4|webm|ogg|m4v|avi|mkv)$'
            ) then case when pg_input_is_valid(i.processed_media_urls, 'jsonb') then
              case when jsonb_typeof(i.processed_media_urls::jsonb) = 'object'
                   then i.processed_media_urls::jsonb - '_pixel_map_hex' end
            end end,
          'sold', coalesce(i.shipped, false)
               or coalesce(btrim(i.sent_date), '') <> ''
               or coalesce(i.status = 'Sold', false)
               or coalesce(s.whole or s.qty >= greatest(coalesce(i.quantity, 1), 1), false),
          'ar_ready', coalesce(i.ar_ready, false),
          'models_3d', case when i.ar_ready is true or i.models_3d is not null then jsonb_build_object(
              'ar_ready', coalesce(i.ar_ready, (i.models_3d->>'ar_ready')::boolean, false),
              'main_lit', coalesce((i.models_3d->>'main_lit')::boolean, false),
              'source', i.models_3d->>'source',
              'size_cm', i.models_3d->'size_cm',
              'triangles', i.models_3d->'triangles',
              'web_glb_url', i.models_3d->>'web_glb_url',
              'other_count', case when jsonb_typeof(i.models_3d->'other_models') = 'array'
                                  then jsonb_array_length(i.models_3d->'other_models') else 0 end,
              'has_lit', coalesce((i.models_3d->>'main_lit')::boolean, false) or exists (
                select 1
                  from jsonb_array_elements(
                    case when jsonb_typeof(i.models_3d->'other_models') = 'array'
                         then i.models_3d->'other_models' else '[]'::jsonb end
                  ) om
                 where coalesce((om->>'lit')::boolean, false)
                    or coalesce(om->>'name', '') ~ '_lit$'
              )
            ) end
        ) order by e.n)
        from jsonb_array_elements(c.items) with ordinality as e(v, n)
        join public.inventory i on i.id = e.v->>'id'
        left join shipped s on s.item_id = i.id
       where i.is_hidden is not true  -- is_hidden is the app's "remove item"
    ), '[]'::jsonb)
  )
    from public.catalogs c
   where c.code = p_code
     and c.revoked_at is null
     and (c.expires_at is null or c.expires_at > now());
$function$;

revoke all on function public.get_public_catalog(text) from public, anon, authenticated;
grant execute on function public.get_public_catalog(text) to service_role;
