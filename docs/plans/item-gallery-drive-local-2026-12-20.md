# Item Gallery: rendered cards, Drive storage, local full-screen gallery (20 Dec 2026)

Goal: every item gets a **rendered full card** (clean room images + deterministic text + colour + small axo icon), stored in Google Drive in a Type / Shape folder tree, shown in an online gallery and in a local full-screen gallery. Built from the Inventory selection through a new **Gallery** module.

Status: plan only. Supabase locked until **23 Dec**, so everything before Phase 3 runs on local data, fixtures or the app's local RxDB cache.

## Decisions (Ramses, 20 Dec, interview)

- **Main goal: in-app rendering and saving.** The app renders each published item to JPG files and saves them to Google Drive. A simpler, folder-and-file gallery like the public catalog + `?tagid=` links, but pre-rendered images with the item data. The local HTML viewer is secondary; Jellyfin is out of the main path.
- **Scope:** book 826 only.
- **One JPG per clean room image**, each with the item data panel. **Two exports per image**: portrait 4:5 2160x2700 (phones) and landscape 16:9 3840x2160 (TV/desktop).
- **File names:** `<tagid>_<NN>_portrait.jpg`, `<tagid>_<NN>_landscape.jpg` (NN = image index, 01..).
- **Drive tree:** `Onyx Gallery/826/<Type>/<Shape>/<tagid>/` holding the JPGs + `item.json`.
- **Publish flow:** select items in Inventory, press **Publish to Gallery**. The app renders and uploads now; the published flag + Drive file ids go to the DB once Supabase is back (23 Dec). Until then the app keeps a local publish log.
- **No clean room images:** skip and flag the item as not ready; never use raw photos.
- **Re-publish:** overwrite in place, same file names, stable links.
- **Sharing:** Drive folders "anyone with link", so the in-app online gallery can show them without sign-in.
- **Online gallery:** inside the app, shared by code (`?gallery=CODE`), like catalogs.
- **Language:** English only.
- **Data panel fields:** invoice title, Shopify title, detailed description; stone colour bar, Shopify colour dots, small axo icon; Shopify type / canonical Type chips, `character_ai` line; tagid + QR to `?tagid=` (`qrcode` already installed).

## What already exists (reuse, do not rebuild)

| Need | Already in the app |
|---|---|
| Public card layout | `src/features/public/TagPublicView.tsx` (+ `.css`, `themes.css`): title, SHAPE · TYPE · COLOR · MATERIAL subtitle, class bubbles, clean-room gallery, colour band (`tv-band`, bandShades), axo (`.tv-axo`), specs, lightbox |
| Public data | `artifact` edge function, `fetchPublicArtifactRecord(tagId)` in `src/lib/artifactUtils.ts` (public fields only, no costs, no spatial_points) |
| Deterministic title | `buildInvoiceTitle826(item)`, `src/lib/taxonomy/onyx826.ts:896` |
| AI copy fields | `inventory.shopify_title`, `detailed_description`, `character_ai`, `canonical_type`, `generated_color`, `copy_status` |
| Type taxonomy + hairlines | `src/lib/taxonomy/onyx826.ts`, `src/features/entry/hairline/variantOptions.ts`, `typeFigures/*` |
| Small axonometric icon | `src/lib/axonometric.ts` (`generateAxonometricDataUrl`), `lib/axo/axoIcon.ts`, `inventory.axo_icon_url` |
| Clean room images | `inventory.processed_media_urls` (Drive `uc?export=view&id=` URLs) |
| Image generation | `src/lib/bgReplace.ts` `generateImageOnce` (Gemini image models), `features/imageCanvas` |
| Multi-select | `selectedInventoryIdsAtom` in `UnifiedInventoryView.tsx`, `BatchActionsModal.tsx`, `lib/tagSelection.ts` |
| New module wiring | `activeViewAtom` union `src/lib/atoms.tsx:332`, switch `MainAppView.tsx:283-309`, nav `MainHeader.tsx` |
| Viewers | `components/ui/Lightbox.tsx`, `MediaViewer.tsx`, `CatalogView.tsx` (shared catalog by code) |
| Drive upload | Apps Script `SCRIPT_URL` (`src/lib/consts.tsx:6`) action `uploadMedia`; root image folder in `swarm/Onyx-mx AI_CLI/CATALOG_INFRASTRUCTURE_REFERENCE.md`; example batch uploader `swarm/artifacts/veins/upload_and_save_veins.py` |
| Card to PNG | `html2canvas` and `jszip` already installed |

Does not exist: Gallery module, Drive Type/Shape folder tree, Drive folder-by-path creation in Apps Script, any Jellyfin integration, a "Shopify colour indicator" component (colours come from `generated_color` / `color`).

## Research branches

**R1. Card spec (design).** One card, two sizes: full card (gallery page, 4:5 or 1:1 PNG) and thumbnail. Content order: hero clean-room image, image strip, deterministic title (`invoice_title`), Shopify title, body (`detailed_description`), character line (`character_ai`), Shopify classification chips (`canonical_type`, Shopify type), colour dots (Shopify colours), stone colour bar (bandShades), small axo icon, tagid + `?tagid=` QR. Attach LiquidOnyx, apple-design, taste skill, OnyxMaster. Output: spec + one coded card in the app, no standalone mockups.

**R2. Drive storage layout.** Proposed tree:
```
Onyx Gallery/
  826/
    <Type>/            canonical Type label (onyx826 labelEN, "Luminary" not "Lamp")
      <Shape>/
        <tagid>/
          <tagid>_01_portrait.jpg   2160x2700, image + data panel
          <tagid>_01_landscape.jpg  3840x2160, image + data panel
          ... one pair per clean room image (NN)
          item.json                 public fields only, vendor CODE only
  manifest.json           tagid -> folder id, file ids, updated_at
```
Research: add `ensureFolderPath` + upload-into-folder to the Apps Script, Drive quotas, public-link sharing per folder vs per file, throttling on popular files (R2/Cloudflare fallback already named in the egress plan).

**R3. Local full-screen gallery: Jellyfin vs static.** Findings (20 Dec): Jellyfin Photos libraries are weak for this. No confirmed per-photo title/description (NFO support for photos unverified), no per-item colours, Custom CSS works only in Jellyfin Web, basic photo viewer. Recommendation: a **static local gallery** (built from our own card/viewer code or PhotoSwipe, MIT, no build step) reading `manifest.json` + `item.json`, served by any local static server. Jellyfin stays optional as a mirror: because `00_card.png` carries the text in the image, a plain Jellyfin Photos library of the same folder tree still shows titles. Spike: point Jellyfin at 10 item folders and compare.

**R4. Fetch / build script for 23 Dec.** Must respect the egress plan: explicit columns (never `select('*')`, never `spatial_points`), hex preview only, images pulled from **Drive** not the Supabase bucket, one pass per book, resumable with a progress file.

**R5. In-app image generation for the gallery.** Reuse `generateImageOnce`; the gallery builder lists items missing clean room angles and queues them. Pending clean room batches (TE25, EM826 canoes) wait on agy image quota; decide whether the in-app path uses the paid Gemini key.

**R6. Public `?tagid=` design review.** Card visuals must match `TagPublicView` (same tokens, frameless tone-separated surfaces). Review the public page on mobile and desktop before freezing the card spec.

## Development plan

**Phase 0 (now, no Supabase).** `GalleryFrame.tsx`: one clean room image + data panel, two layouts (portrait 2160x2700, landscape 3840x2160), built from TagPublicView pieces, fed by `PublicArtifactRecord` or local RxDB rows. Typecheck + build; Ramses checks visually.

**Phase 1: Publish to Gallery.** Inventory selection action "Publish to Gallery" (`selectedInventoryIdsAtom`). Readiness check per item (clean room images, titles, body, colours, axo); not-ready items skipped and listed. Add view `'gallery'` (atoms, MainAppView lazy import, MainHeader nav) to show publish progress and the published list.

**Phase 2: Render + store.** For each image index: render both layouts offscreen, `html2canvas` to JPG, upload to `826/<Type>/<Shape>/<tagid>/` via Apps Script (new actions: ensure folder path, upload-or-overwrite by name, set anyone-with-link), plus `item.json`. Local publish log until 23 Dec. No uploads to the Supabase `inventory-media` bucket.

**Phase 3 (23 Dec, Supabase back): local build script.** `scripts/gallery/fetch_gallery.py --book 826 [--selection <ids>]`: read rows (explicit columns), download Drive files into `C:/Jouhayerk/Gallery/826/<Type>/<Shape>/<tagid>/`, write `manifest.json`, emit static `index.html` (grid by Type → Shape, full-screen viewer, colour-bar filter). Self-check: counts per Type match the DB, every tagid folder has `00_card.png`.

**Phase 4: Online gallery.** Same static build published from the app (`?gallery=<code>` reusing CatalogView/catalogPublish) or GitHub Pages; every card links to `https://jouhayerk-cloud.github.io/onyx.mx/?tagid=<book_barcode>`.

**Phase 5 (optional): Jellyfin mirror.** Photos library over `C:/Jouhayerk/Gallery`, Custom CSS in Onyx tones.

## Rules that apply

826 items only (825/326 read-only samples); "Luminary" never "Lamp" in AI titles; never overwrite deterministic titles or form fields; vendor codes only in exports and `item.json`; no emoji, lucide icons only; no colour boosts on hex/axo; Drive, not the Supabase bucket, for new media; no bucket purge without OK.

## Written (20 Dec), not deployed

- **Apps Script:** [`apps-script/Gallery.gs`](../../apps-script/Gallery.gs), action `galleryUpload` (wired in [`Code.gs`](../../apps-script/Code.gs)). Ensures `Onyx Gallery/826/<Type>/<Shape>/<tagid>/`, validates book (826 only), tagid, file name (`<tagid>_<NN>_portrait|landscape.jpg` or `item.json`) and mime type, overwrites same-name files in place (`Drive.Files.update`, same file id), shares folder + file "anyone with link". Script lock stops duplicate folders on parallel uploads. Write roles only (`Auth.gs`). `selfTestGallery` passes. Setup and redeploy steps: [`apps-script/README.md`](../../apps-script/README.md#galleryjs-setup-ramses-once-supabase-is-back-requirerole_-needs-it).
- **DB column (Ramses: new column):** [`supabase/migrations/20261223000000_inventory_gallery_drive.sql`](../../supabase/migrations/20261223000000_inventory_gallery_drive.sql) adds `inventory.gallery_drive jsonb` (`published_at`, `folder_id`, `item_json_id`, `images[{n, portrait, landscape}]`; NULL = not published). Not applied.

## Phase 0 built (20 Dec), uncommitted

- [`src/features/gallery/galleryFrame.ts`](../../src/features/gallery/galleryFrame.ts): `toGalleryItem(row)` (local synced columns only), `galleryReadiness`, `galleryFileName`, `renderGalleryFrame(g, row, index, layout)` drawing straight onto canvas (not html2canvas: exact 4K, no CSS quirks), `canvasToJpeg`. Clean room list reuses the artifact function's `processedImages` (`supabase/functions/artifact/shape.ts`); colours, band, axo, QR reuse `pdfExport` helpers. Dark stone theme of the public page; vendor code only.
- [`src/features/gallery/GalleryView.tsx`](../../src/features/gallery/GalleryView.tsx): view `'gallery'` (Developer/Admin), opened from the Inventory selection dock ("Gallery" tile). Portrait/Landscape toggle, image stepper, readiness pill + missing list, Drive path preview, download the JPG on screen or every image in both layouts.
- Wiring: `galleryItemIdsAtom` + `'gallery'` in `activeViewAtom` (`src/lib/atoms.tsx`), lazy route in `MainAppView.tsx`, dock tile in `InventorySelectionPanel.tsx`.
- Gate: `tsc` 0 new errors (4 older ones in IslandSidebar, ShowroomView, vite.config), `npm run build` passes. Not yet looked at in a browser.

## Phases 1-2 built (20 Dec), uncommitted

- [`src/features/gallery/galleryPublish.ts`](../../src/features/gallery/galleryPublish.ts): `publishGalleryItem` renders every image in both layouts, uploads each JPG then `item.json` (public fields, vendor code, no prices) through `galleryUpload`; result kept in a local publish log (`localStorage.galleryPublishLog`, `db_saved: false`) in the `gallery_drive` shape.
- Gallery view: **Publish to Gallery (ready/total)** runs the ready items one by one, skips not-ready ones, keeps going past a failure and lists failures; a published item shows a link to its Drive folder.
- Gate: `tsc` 0 new errors, `npm run build` passes. Not run end to end: needs the Apps Script deployed (Gallery.gs + Drive API service) and Supabase back for its auth check.

## Supabase egress

- Phases 0-2 read nothing from Supabase: rows come from the local synced DB (`inventoryAtom`); images, hex PNGs and axo icons load from Drive; only videos live in the Supabase bucket and the gallery skips videos.
- Each Apps Script call checks the role with one tiny `get_my_app_role` RPC, cached 5 min per token: negligible.
- Phase 3 watch-out: writing `gallery_drive` bumps `updated_at`, so every device's delta sync pulls those rows again in full (processed_media_urls with the hex map is the heavy part). Write it once per publish batch, never per file.

## Phase 3 code (20 Dec), uncommitted

- `saveGalleryLogToDb()` in `galleryPublish.ts`: after each publish batch, one `update({ gallery_drive })` per unsaved item (no `.select()`), marks `db_saved`; a missing column leaves entries pending and they are retried on the next publish. `gallery_drive` added to `database.types.ts`.
- NOT in `INVENTORY_SYNC_COLUMN_LIST` yet: selecting a column that does not exist would break sync for everyone. Add it only after the migration is applied.

## Apps Script deploy: decided 20 Dec, wait until 23 Dec

Found 20 Dec: the live **Onyx inventory appi** project (script id `1lY_B1Eyt5FKXOhaaiWMbUmTPuQ-G2nSZoQRjTaxBoaEIG0PFL_F3JeeP`, Dec 4 version) has only `Code.gs` (147 lines) with **no `Auth.gs` and no `requireRole_`**: the auth step in `apps-script/README.md` was never deployed, so the live endpoint is open. Deploying the repo `Code.gs` now would need `Auth.gs`, whose Supabase role check fails while Supabase is locked and would break every upload and image read in the live app.

Ramses chose (20 Dec): deploy Auth + Gallery together on 23 Dec, once Supabase answers. Order on that day:
1. Confirm Supabase is back (app loads, `get_my_app_role` works).
2. Script property `SUPABASE_ANON_KEY`; add `Auth.gs`, `Gallery.gs`; replace `Code.gs` with the repo version; Services > Drive API v3.
3. Run `selfTestAuth` and `selfTestGallery`.
4. Redeploy the existing deployment as a new version (same URL; check it is the `AKfycbz7HT...` deployment in `SCRIPT_URL`).
5. App check: one photo upload, Sheets sync, one Publish to Gallery.
6. Apply migration `20261223000000_inventory_gallery_drive.sql` (Ramses OK), add `gallery_drive` to `INVENTORY_SYNC_COLUMN_LIST`, publish again to flush the pending log.

## Blocked until Supabase is back (23 Dec)

- Apps Script auth (`requireRole_`) checks every call against Supabase, so `galleryUpload` cannot run while Supabase is locked. Phase 0 (render) does not need it.
- Apply the migration (Ramses's OK), then add `gallery_drive` to `database.types.ts` and `INVENTORY_SYNC_COLUMNS`.
