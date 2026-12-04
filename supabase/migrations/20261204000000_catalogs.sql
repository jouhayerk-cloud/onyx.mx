-- Live shareable catalog (docs/research/live-catalog-viewer.md, sections 2 and 3).
-- Additive: one new table and two new functions. No existing table or row is changed.

create table public.catalogs (
  id         uuid primary key default gen_random_uuid(),
  -- The secret part of the public link (?catalog=<Label>-<code>): 48 random bits.
  code       text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)
             check (code ~ '^[0-9a-f]{12}$'),
  title      text not null,
  subtitle   text,
  items      jsonb not null check (jsonb_typeof(items) = 'array'),  -- CatalogRowItem[] (src/lib/catalogContract.ts), in PDF order
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz,  -- null = never
  revoked_at timestamptz
);

alter table public.catalogs enable row level security;

-- No delete for staff: a catalog is revoked, so the record of what was published stays.
revoke all on public.catalogs from anon, authenticated;
grant select, insert, update on public.catalogs to authenticated;

create policy catalogs_select on public.catalogs for select to authenticated
  using (public.get_my_app_role() in ('Developer','Admin'));
create policy catalogs_insert on public.catalogs for insert to authenticated
  with check (public.get_my_app_role() in ('Developer','Admin'));
create policy catalogs_update on public.catalogs for update to authenticated
  using (public.get_my_app_role() in ('Developer','Admin'))
  with check (public.get_my_app_role() in ('Developer','Admin'));

-- The viewer shows updated_at, so it must not depend on the publisher sending it.
create function public.touch_catalogs_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger catalogs_set_updated_at before update on public.catalogs
  for each row execute function public.touch_catalogs_updated_at();

-- The one read behind ?catalogid= (artifact edge function, service role). Null = unknown, revoked or expired.
-- One jsonb value rather than a row set, so the API row limit cannot silently cut a large catalog.
-- price_mxn is returned only where book_retail is null, for the server-side retail fallback.
create function public.get_public_catalog(p_code text) returns jsonb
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
          'processed_media_urls', case when pg_input_is_valid(i.processed_media_urls, 'jsonb') then
              case when jsonb_typeof(i.processed_media_urls::jsonb) = 'object'
                   then i.processed_media_urls::jsonb - '_pixel_map_hex' end
            end,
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

revoke all on function public.get_public_catalog(text) from public, anon, authenticated;
grant execute on function public.get_public_catalog(text) to service_role;
