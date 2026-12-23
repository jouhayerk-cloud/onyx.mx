# Companion Siri round 2: implementation plan (15 Dec 2026)

Sources: research workflow wf_c7ae5217-8d9 (4 agents; findings checked against Apple docs, the 27.3 release notes and the code). This plan builds on round 1 (PR #3, branch feat/companion-siri-widget).

## What changed in iOS 27.x

| Feature | Since | Works in a sideloaded build? |
|---|---|---|
| App Intents answering with no app open (`ReturnsValue`, `ProvidesDialog`, `ShowsSnippetView`, `supportedModes = .background`) | 16 / 26 | Yes |
| `IndexedEntity` + `indexAppEntities` on a named index, `@Property(indexingKey:)` | 18 / 26 | Yes |
| System schemas `.system.open`, `.system.searchInApp` (no inventory domain exists) | 27.0 | Yes |
| Entity and property `authenticationPolicy`, `IntentVisibility(.internal)` | 27.3 | Yes, as API |
| On-screen awareness for custom entities (`NSUserActivity.appEntityIdentifier`) | 27.3 | Unknown for a WKWebView host |
| **Siri AI Developer Preview**: `@AppIntent(.tool)`, `@AppEntity(.generable)`, `CardSnippet`, app skills (`Skills.skillsbundle/<name>/SKILL.md`) | 27.3 | Development-profile or internal TestFlight builds only. Unknown whether a free-Apple-ID profile counts. App Store support is due in spring 2027. |

Rules that shape the plan:
- Any `.tool` intent removes the App Shortcuts from Siri. They stay in Spotlight and on the Action button.
- Siri AI is in Spanish since 27.2. It is not available in the EU or mainland China. Apple does not name Mexico.
- **xtool cannot ship any of this.** It does no App Intents metadata extraction and does not compile skills bundles. Build with Xcode on the macOS runner (`.github/workflows/ios-companion.yml`), then sideload that IPA.

## Constraint: native code only sees what the page pushes

Intents run with no web view. They answer from snapshots on disk: `siri-items.json` (all items: id, barcode, shape, desc, stone) and `cards.json` (the newest 12). Every new answer needs a new field or op on the `onyxSiri` bridge, pushed from `src/lib/companionSiri.ts` in `DataSyncProvider.tsx:111-112`. Each answer says "as of <last sync>".

## Phases

### Phase 0: spike (1 day, before any feature work)
1. Add a trivial `@AppIntent(.tool)` behind the Swift flag `SIRI_TOOLS`. Build it on CI, sideload it with Sideloadly to the iPhone 15 Pro on 27.3, and check whether Siri calls it without naming the app.
   - Answers the free-Apple-ID question. If it fails, Phase 3 waits for a paid account or spring 2027.
2. Check that the App Group `group.com.onyx.companion` survives the Sideloadly re-sign (the widget needs it too).
3. Prototype `.userActivity` with an `ItemEntity` identifier on the WKWebView container.

### Phase 1: answers without opening the app (all builds)
- **Payload**: extend `SiriIndexItem` (`companionSiri.ts:14-20`, decoded in `OnyxSiriBridge.swift:11-17`) with `status`, `crateId`, `size` (metric string) and `vendorCode`.
  - `vendorCode` is `itemId.split('-')[0]`, as in `companionWidget.ts:28`.
  - Key items by `inventory:`/`production:` plus the id, to avoid id collisions between the two collections.
  - Measure the file size with the full inventory.
- **Intents**, each with `supportedModes = .background` behind `#available(iOS 26, *)`, `openAppWhenRun` as the fallback on older iOS, `ProvidesDialog` and `ShowsSnippetView`:
  - `LookupItemIntent`: by spoken barcode. Strip spaces and dashes; use an `EntityStringQuery`.
  - `ItemStatusIntent`: status plus crate.
  - `CountByStatusIntent`: counted natively over the index; optional breakdown by vendor code or shape.
  - `LatestItemsIntent`: reads `cards.json` and the cached thumbnails.
- **Index**: move from manual `CSSearchableItem` to `indexAppEntities` on the named index `OnyxItems`.
  - Use `indexingKey` for desc, stone and shape, and a custom key for the barcode.
  - Add `deleteAppEntities` for sold or removed items, and `ShowInAppSearchResultsIntent` for more than 10 hits.
- **Schemas**: put `.system.open` on `OpenItemIntent` and `OpenCrateIntent`; `.system.searchInApp` drives the page search through `window.onyxNavigate`.
- **Strings**: EN and ES titles, descriptions, parameter descriptions and dialogs. Siri reads them to disambiguate.

### Phase 2: crates, context, donations (all builds)
- **Crates op**: new `crates` op on `onyxSiri`, built from `logisticsDataAtom` and joined through the inventory row's `crateId`, not `logistics.inventory_ids`.
  - Allowed fields: id, status, item count, shape counts, vendor codes.
  - Excluded: `freight_cost`, `insurance_value`, `cost_mxn`, `tracking_number`, `customs_status`, `destination_address`. Clean any names to codes.
- **Crate intents**: `CrateEntity` with `updateAppShortcutParameters`, `CrateContentsIntent` (an `EntityCollection` for large crates) and `ItemStatusIntent` joined to the crate status.
- **Current op**: the page pushes `{itemId}` / `{crateId}` when `SelectedItemRowAtom` or `selectedCrateIdAtom` change. Native sets the `NSUserActivity` entity identifier for on-screen awareness, if the Phase 0 prototype worked.
- **Donations**: `IntentDonationManager.donate` only for opens the user starts in the page. Prune donations on logout.
- **Sharing**: make `ItemEntity` `Transferable` as plain text (barcode, shape, stone, size; no cost) for "send this item to …".

### Phase 3: Siri AI preview (dev-signed builds, only if Phase 0 passed)
- **Tool intents**: mark Lookup, Status, Count, CrateContents, Open and SearchInApp as `@AppIntent(.tool)` behind `SIRI_TOOLS`.
  - This removes the App Shortcuts from Siri. Build two flavours: tools on for the sideloaded build, off for any external build.
  - Do not add `.tool` to intents already in a primary schema.
- **Filter**: a `@AppEntity(.generable) InventoryFilter` (shape, stone, status, crate code, book) that Siri fills from speech for `CountByStatusIntent`.
- **Skill**: one app skill, `onyx-inventory-lookup`. It says: barcode first, then name search, then crate; vendor codes only; never read money aloud. It is advice to Siri. The rules are enforced in code, not in the skill.
- **Card**: a `CardSnippet` for `ItemEntity` (thumbnail from the App Group cache, barcode, shape, stone, status, size).
- **Tests**: an AppIntentsTesting UI target for the lookups and the index. Later, SiriEvaluations scenarios in EN and ES, run several times because Siri's output varies.

### Phase 4: finance answers (last; FINANCE_ROLES only)
- **Session op**: the page pushes `{role, userId}` and clears it on logout or role change. Native refuses money intents unless the role is Developer, Admin, ClientBoss or ClientAccounting (`isFinanceRole`, `miscViewTools.tsx:15`).
- **Summary op**: a `finance` op pushes only per-vendor-code totals owed and paid, computed in the page from `fetchAllFinance`. No per-item cost and no cost fields.
- **Protection**: `authenticationPolicy = .requiresLocalDeviceAuthentication` on the intent and the entity. Never indexed. Not a tool intent: no money actions, read only.
- This is a UX gate, not security: say so in the code.

## Privacy rules (all phases)
- **Never** in any native payload, index, dialog or snippet: `cost_mxn`, `freight_cost`, `insurance_value`, `book_acquisition`, `book_landed`, `book_retail`, `book_aq_code`, `book_land_code`, `payReq`, vendor full names, `hexMap`.
- `.internal` visibility never goes together with indexing keys. Spotlight content is discoverable, so only whitelisted fields get indexed.
- Siri AI may process requests on the server. Inventory text in dialogs leaves the device. Keep dialogs to the whitelisted fields.

## Open questions
1. Does a Sideloadly free-ID profile enable the preview? Phase 0 answers this.
2. Is Siri AI available to the Mexico region and es-MX? Test on the device.
3. Does `appEntityIdentifier` work on a WKWebView-hosted view? Phase 0 answers this.

## Order and size
Phase 0 (1 d) → Phase 1 (3–4 d) → Phase 2 (3 d) → Phase 3 (3 d, gated) → Phase 4 (2 d).
