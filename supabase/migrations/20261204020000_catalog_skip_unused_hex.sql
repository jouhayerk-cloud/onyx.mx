-- A catalog request parsed every item's hex map (23 MB for 193 items) and hit the statement timeout.
-- processed_media_urls is now read only for items without a cutout. Same function, same grants.
create or replace function public.get_public_catalog(p_code text) returns jsonb
language sql stable set search_path = '' as $$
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
               or coalesce(s.whole or s.qty >= greatest(coalesce(i.quantity, 1), 1), false)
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
$$;
