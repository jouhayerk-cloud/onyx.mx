# Live shareable Winter Inventory catalog: research

4 Dec 2026. Branch `research/live-catalog-viewer`, on `origin/main` dc663b89 (includes the sync fix e3be8442). Nothing deployed, no database writes.

## 1. Recommendation

- A `catalogs` table holds a frozen item list behind a random, revocable id.
- A `?catalogid=` mode in the `artifact` edge function returns small card records. No hex maps, no raw uploads.
- A separate Pages entry, `catalog.html?c=<id>`, shows a hairline Type menu, then a Type page, then the existing `TagPublicView`.
- Colour-bar shades (6 per item) are computed in the staff app at publish time and stored in the catalog row, so the public path never reads a hex map for them.

## 2. Data source and identity

| Option | For | Against | Verdict |
|---|---|---|---|
| Item list in the URL | No schema change | 500 tags is about 6 KB of URL; no revoke; anyone can edit the list | Reject |
| `?season=826` | Short | Guessable; publishes the whole book, with prices, to anyone | Reject |
| `catalogs` table, uuid | Short link and QR, revocable, titled, auditable | One migration | **Use** |

```sql
create table public.catalogs (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  subtitle   text,
  items      jsonb not null,   -- [{"id":"<inventory id>","shades":["#RRGGBB", ...]}] in PDF season order
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz,        -- optional, set by the publisher; null = never
  revoked_at timestamptz
);
alter table public.catalogs enable row level security;
revoke all on public.catalogs from anon;
-- publish, update and revoke: Developer and Admin only (owner decision)
create policy catalogs_manage on public.catalogs for all to authenticated
  using      (public.get_my_app_role() in ('Developer','Admin'))
  with check (public.get_my_app_role() in ('Developer','Admin'));
```

- "Season 826" is a selection shortcut at publish time, not a stored filter. Membership is frozen; the data shown is current. "Update catalog" rewrites `items` under the same id, so the link and QR keep working.
- `inventory` is the only source (the `*_826` tables are retired, `src/lib/database.ts:494`). Production rows are out of scope.
- Items without `book_barcode` cannot open a detail page: leave them out at publish and say how many were left out.

The current Inventory "share" link (`?artifact=inventory&ids=`, `UnifiedInventoryView.tsx:1681`) opens inside the signed-in app. It is not a public catalog and can stay as it is.

## 3. Endpoint

`GET /functions/v1/artifact?catalogid=<uuid>&format=json`, placed beside the `crateid` branch and returning before the tag regex. `verify_jwt` is already false for `artifact`. Unknown, revoked or expired id: 404.

```jsonc
{ "found": true, "title": "...", "subtitle": "...", "updatedAt": "...",
  "items": [{
    "tag": "EM826111MLF", "vendor": "EM",
    "shape": "...", "shortDescription": "...", "generatedType": "...", "title": "...",
    "color": "...", "material": "...", "quantity": 1, "sold": false,
    "specs": { "widthCm": 0, "heightCm": 0, "lengthCm": 0, "weightKg": 0 },
    "codeSuffix": "2008MOD",
    "thumb": "https://lh3...", "cutout": "https://lh3...",
    "shades": ["#...", "#..."]
  }] }
```

Same public-field rules as the tag record:

- Build every object field by field (as `publicArtifact` does). Never spread a database row into the response.
- Processed images only (`processedImages`, `cutoutImages`). No `media_urls` in the output.
- Prices appear only inside the tag line (owner decision, 4 Dec): no retail field, no separate code fields. The server builds `codeSuffix` = rounded retail (`onyxRound`) + AQ code; the land code is already the end of `tag`. Retail fallback for a null `book_retail` stays server side (share the existing code).
- Not sent: inventory ids, description body, `processed_media_urls`, `spatial_masks`, `spatial_points`, hex maps, vendor names.

### Reading rows without the hex maps

A 120x120 map is 14,400 cells joined as `#RRGGBB,`: 115,201 characters (measured on a live `?tagid=` response, 119 KB in total). It is stored per angle in `spatial_points` and **also** for the hero in `processed_media_urls._pixel_map_hex` (`src/lib/ai/persist.ts:383`). The catalog needs `processed_media_urls` for the clean-room images, so a plain select pulls it for every row. All 222 v826 items average 111 KB of `processed_media_urls`, 24 MB for the book.

Strip the key inside Postgres with one function, callable by the service role only:

```sql
-- sketch; processed_media_urls is a text column, so guard against rows that are not valid JSON
select i.id, i.book_barcode, ...,
       i.processed_media_urls::jsonb - '_pixel_map_hex' as processed_media_urls,
       i.spatial_masks
from public.catalogs c
cross join lateral jsonb_array_elements(c.items) with ordinality e(v, n)
join public.inventory i on i.id::text = e.v->>'id'
where c.id = p_id and c.revoked_at is null
  and (c.expires_at is null or c.expires_at > now())
order by e.n;
```

Why shades are stored at publish time: the public `getItemBandShades` needs the hex map, or a pinned `band_shades`. Computing 500 maps in the function costs about 7 million cells of parsing, too much for an edge function CPU budget. The staff app already holds each item's hero map locally (`processed_media_urls._pixel_map_hex`, plus pinned `_band_shades`) and uses the PDF code, so it needs no extra reads. Synced rows no longer carry `spatial_points` (section 9); the hex map editor writes pins to both places (`HexColorMapEditor.tsx:638,660`). Check before phase 4 whether any older pin exists only in `spatial_points`, and read those rows by id if so. They are the one thing that can go stale; "Update catalog" refreshes them.

Send `Cache-Control: public, max-age=60` (as `artifact` does today), so revoke, expiry and Sold take effect within a minute.

### Sold label

Owner decision: sold or shipped items stay in the catalog, marked **Sold**, read live on every request. The server sends only the `sold` boolean, never status, crate or manifest data.

On 4 Dec no row was marked on the item itself (`shipped` false on all 726, `sent_date` empty, no `Sold` status), so the rule must read crates. An item is sold when any of these holds:

- `shipped` is true, `sent_date` is set, or `status` is `Sold`;
- it is listed in `inventory_ids` (`id` or `id:qty`) of a `logistics` row with status `Deployed` or `In Transit`. The app uses both words (`UnifiedInventoryView.tsx:1656,1873`); 25 rows are `Deployed` today.

Proposed for partial shipments, to confirm at phase 3: label only when the shipped quantity reaches the item's quantity. Also check at phase 3 whether crates nested under a shipped truck (`parent_id`) carry that status themselves; if not, walk the tree as the `crateid` branch does.

## 4. Routing on GitHub Pages

Follow the `crate.html` pattern:

- `catalog.html` + `src/catalogEntry.tsx`.
- Add to `build.rollupOptions.input` in `vite.config.ts`.
- Add `/\/catalog\.html/` to the workbox `navigateFallbackDenylist`, or the installed app answers with the shell.
- URL: `https://jouhayerk-cloud.github.io/onyx.mx/catalog.html?c=<uuid>`.
- Hash for position: `#type=bowl`, `#tag=EM826111MLF`. Browser back works, nothing needs a server rewrite.

Link previews: Pages is static, so every catalog gets the same Open Graph tags from `catalog.html`. A per-catalog preview would need the edge function to serve HTML to crawlers. Check first that the existing tag crawler branch really arrives as `text/html`; I did not verify it.

## 5. Hairline menu on the web

The geometry is already web-ready. The PDF's `getHairlineIconDataUrl` (`pdfExport.ts:710`) builds SVG path data (`buildTypeFigure`, then `buildMotifFigure`, then `buildFamilyFigure`) and paints it on a canvas. `ShapeFigure` (`src/features/entry/hairline/ShapeFigure.tsx`) renders the same parts as live SVG. No canvas, no PNG, no new drawing code.

To match the cover, which passes no shape (`pdfExport.ts:4771`):

```tsx
<ShapeFigure typeId={canonId} family={classifyGeometry('', canonId).geom}
             isMirror={classifyGeometry('', canonId).isMirror} {...motifFor('', canonId)} />
```

Grouping and order must be the PDF's: `catalogTypeOf`, `seasonKeyOf` and the season sort. Today `catalogTypeOf`, `resolveCleanProductType` and `cleanSingleTypeName` are private in `pdfExport.ts`. Move those pure functions to a new `src/lib/catalogGrouping.ts` used by both. Do not import `pdfExport` into the menu.

`shapeFigure.css` assumes a dark plate and colours by type. Override `--sf-plate-base`, `--sf-c` and fills per theme under the catalog root, so the figures read as thin ink lines like the PDF cover.

### Screens (apple-design, taste, LiquidOnyx)

1. **Cover.** Title and subtitle, the two brand logos, a grid of Types (figure, name, item count), and the colour band (one stripe per item from `shades`). 2 columns on a phone, up to 6 on desktop.
**Tag line (owner decision, 4 Dec): as in the catalog PDF, one line, `TAGID-<retail><acquisition code>`**, e.g. `EM826111MLF-2008MOD`. No separate retail price anywhere in the catalog. Weights as `drawFormattedTagCode` (`pdfExport.ts:96`): vendor and book regular (`EM826`), item index and land code bold (`111MLF`), suffix regular (`-2008MOD`). Either part of the suffix is omitted when missing. The tag page's own key bolds slightly differently (retail bold, land code regular); the catalog follows the PDF.

2. **Type page.** A sticky glass bar with a horizontally scrolling rail of small figures and counts (the menu, with the current Type marked). Below it the items grouped by colour: cutout or thumbnail, tag line, title, size, colour bar. Flat rows separated by space and tone, no boxed cards. Sold items stay in place with a text **Sold** label and a slightly dimmed photo; they still count in the Type totals and open normally.
3. **Item.** `TagPublicView` over the list, with one new optional `sold` prop so the label shows there too: `tagId` from the hash, `onBack={() => history.back()}`. The list keeps its scroll position.

Rules: share the tag view's three themes and the `onyx.tagview.theme` key (move `ThemeSwitcher` and the tokens to a shared file, widen the selector to `:is(#tagview, #catalog)`); glass only on the floating bar; 44 pt targets; a text label under every figure; tabular counts; lucide icons, no emoji; reduced motion turns off the figure spring and smooth scrolling.

Not in the first version: search, filters, cart or enquiry, PDF download, offline support.

## 6. Performance

Measured on the `dist` build of 3 Dec:

- `crate.html` preloads **4.8 MB raw, 1.5 MB gzip**, although it is "standalone": it imports `lib/utils` and `crateCatalogPdf`, which drag in the app index chunk (1.77 MB), the 674 KB stylesheet, jsPDF, QR libraries and the logo chunk. Do not copy its import graph.
- `TagPublicView` itself is 17 KB, but it imports `pdfExport` (86 KB, plus jsPDF) and `rareEarthLogo` (428 KB).

So:

- `catalogEntry` imports only React, `ShapeFigure`, `catalogGrouping`, `canonicalType`, `geometry` and its CSS. No `lib/utils`, no `pdfExport`.
- `TagPublicView` is `React.lazy`, loaded on the first item open.
- Check the preload list in the built `catalog.html` as the gate. Target under 200 KB gzip before images.
- Payload estimate: 0.5 to 0.7 KB per item, so about 300 KB raw (60 KB gzip) for 500 items. One request, no paging.
- Images: `loading="lazy"`, sized lh3 URLs (`=w400`; verify on real files), `content-visibility: auto` on Type sections.
- Each item open calls `?tagid=`, which still returns that item's hex map (about 115 KB). Acceptable for one item.

Measured on 4 Dec after the restart (average / largest, characters):

| Book | Items | `processed_media_urls` | `spatial_points` |
|---|---|---|---|
| v326 | 481 | 3.6 K / 406 K | 3.4 K / 377 K |
| v825 | 23 | 0.8 K / 2.6 K | 0.8 K / 2.6 K |
| v826 | 222 | 111 K / 152 K | 342 K / **4.15 M** |

Totals for v826: 24 MB and 72 MB. The catalog payload estimate itself is still an estimate.

## 7. Build plan

Effort is focused agent-session time, with owner review between phases.

| Phase | Work | Effort | Done when |
|---|---|---|---|
| 0 | Owner approves phases 1 to 6. Decisions (section 10) and the sync fix are done | - | |
| 1 | `catalogGrouping.ts` extracted from `pdfExport` with a small check that Types and order are unchanged | 2 h | PDF output identical, typecheck passes |
| 2 | `catalog.html`, entry, cover and Type page on fixture JSON; shared theme file | 6-8 h | Owner approves the look on iPhone and desktop |
| 3 | Migration (table, RLS, read function), `?catalogid=` mode, Sold rule | 4-5 h | Response checked field by field; no hex, no raw URL, no MXN; revoked or expired id gives 404; a shipped item shows `sold` |
| 4 | Publish from Inventory (Developer and Admin only): selection or season, title, optional expiry date, shades, copy link / QR, update, revoke | 5-6 h | A published link opens signed out; other roles see no publish action and RLS refuses them |
| 5 | Item overlay, hash routing, performance gate, crawler preview | 3 h | Preload under 200 KB gzip; back button works |
| 6 | Review, then deploy (owner: migration, function, push to `main`) | 2 h | |

Total about 22 to 27 hours. Phases 1 to 6 are **not approved yet**; nothing is built. Phases 2 and 3 can run in parallel once the response shape in section 3 is fixed.

## 8. Existing problems found while reading (not changed)

1. **`?crateid=` leaks more than the tag rules allow.** It returns inventory rows straight from the select (`artifact/index.ts:261-275`), so the browser receives `media_urls` (raw uploads), the whole `processed_media_urls` (with hex map) and `spatial_masks`. No MXN prices are selected. Fix: pass each row through the same shaping as tags.
2. **Pinned colour bars are ignored on the public tag page.** The function does not send `band_shades` or `_band_shades`, so `TagPublicView` derives bars from the raw map.
3. **Vendor names ship in the public JavaScript.** `TagPublicView` imports `vendors` from `consts.tsx`, which holds full names beside the colours (only the colour is shown). `motifFor` pulls in the same module. Fix: a names-free code-to-colour map for public entries.
4. `src/lib/seasons.ts` still describes the retired `*_826` tables.

## 9. Production outage during this research

From about 03:00 to 03:41 UTC on 4 Dec, `?tagid=` lookups hung, REST returned 522 / 546 / 504 and Postgres logged statement timeouts, while the project reported `ACTIVE_HEALTHY`. The owner restarted the project and it answered again at 03:41.

**Likely cause (not proven; I saw no CPU, memory or disk-IO metrics):** full-row inventory reads grew with the 120x120 maps. At the time, both sync paths used `select('*')` on `inventory`, so each full sync of each device moved roughly 100 MB of `spatial_points` and `processed_media_urls`, nearly all of it v826. In the six hours before the restart, most logged statement timeouts were `SELECT inventory.*` requests, the first at 22:31 UTC on 3 Dec.

**Fixed on `main` (e3be8442, by the parent session):** bulk pulls use `INVENTORY_SYNC_COLUMNS` (every column except `spatial_points`) in 100-row keyset pages. I read the diff; I did not measure the new sync size or test it.

Two things that fix leaves, both relevant here:

- `processed_media_urls` is still synced, with the hero map inside: about 24 MB for v826. Moving that copy out later would shrink sync and the catalog read, and the publish step would then read maps by id.
- The catalog function must use its own explicit read (section 3), never `select('*')`.

## 10. Owner decisions (4 Dec)

1. **Codes:** the same as the tag page and the catalog PDF: one tag line carrying USD retail and the AQ code (the land code is part of the tag id). No separate retail price, no per-catalog switch. A link therefore publishes codes that encode cost for every item in it (see the note in `artifact/index.ts`).
2. **Publish and revoke:** Developer and Admin only.
3. **Sold or shipped items:** stay visible with a Sold label; read live (section 3).
4. **Expiry:** optional date set by the publisher; never expires by default; revoke always available.
