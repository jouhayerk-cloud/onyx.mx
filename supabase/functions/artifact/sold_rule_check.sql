-- Self-check of get_public_catalog()'s sold rule and hex-map strip over literal rows: reads no table.
-- Every row must return ok = true. The CTEs and expressions are copied from
-- supabase/migrations/20261204000000_catalogs.sql; change both together.
with recursive logistics(id, parent_id, status, inventory_ids) as (values
  ('truck', null, 'Deployed', 'whole, part:1'),
  ('crate', 'truck', 'Packed', 'nested:2,split:1'),
  ('t2', null, 'In Transit', 'split:1,'),
  ('wh', null, 'Packed', 'home:5'),
  ('loopa', 'loopb', 'Deployed', null),
  ('loopb', 'loopa', 'Packed', null)
),
inventory(id, quantity, shipped, sent_date, status, processed_media_urls, want_sold, want_pmu) as (values
  ('whole', 3, null::boolean, null::text, null::text, '{"_pixel_map_hex":"#000000","a":"b"}', true, '{"a":"b"}'::jsonb),
  ('part', 2, false, '', 'Warehouse', 'not json', false, null),
  ('nested', 2, null, null, null, '"scalar"', true, null),
  ('split', 2, null, null, null, null, true, null),
  ('home', 1, null, null, null, '[1]', false, null),
  ('flag', 1, true, null, null, '{}', true, '{}'),
  ('sent', 1, null, '2026-01-01', null, '', true, null),
  ('status', 1, null, null, 'Sold', '{}', true, '{}')
),
shipped_units as (
  select l.id::text as id, l.inventory_ids
    from logistics l
   where l.status in ('Deployed', 'In Transit')
  union
  select c.id::text, c.inventory_ids
    from logistics c
    join shipped_units p on c.parent_id = p.id
),
shipped as (
  select btrim(split_part(t.entry, ':', 1)) as item_id,
         bool_or(btrim(split_part(t.entry, ':', 2)) !~ '^[0-9]+$') as whole,
         sum(case when btrim(split_part(t.entry, ':', 2)) ~ '^[0-9]+$'
                  then btrim(split_part(t.entry, ':', 2))::numeric end) as qty
    from shipped_units u
   cross join lateral unnest(string_to_array(u.inventory_ids, ',')) as t(entry)
   group by 1
)
select i.id,
  (coalesce(i.shipped, false)
    or coalesce(btrim(i.sent_date), '') <> ''
    or coalesce(i.status = 'Sold', false)
    or coalesce(s.whole or s.qty >= greatest(coalesce(i.quantity, 1), 1), false)) = i.want_sold
  and (case when pg_input_is_valid(i.processed_media_urls, 'jsonb') then
        case when jsonb_typeof(i.processed_media_urls::jsonb) = 'object'
             then i.processed_media_urls::jsonb - '_pixel_map_hex' end
      end) is not distinct from i.want_pmu as ok
from inventory i
left join shipped s on s.item_id = i.id;
