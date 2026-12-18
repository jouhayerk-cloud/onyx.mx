# Companion Siri round 2: implementation plan (15 Dec 2026)

Sources: research workflow wf_c7ae5217-8d9 (4 agents; findings checked against Apple docs, the 27.3 release notes and the code). This plan builds on round 1 (PR #3, branch feat/companion-siri-widget).

> **Read the Addendum (end of file) first: where it differs from the body, the Addendum wins.**
>
> **Status (17 Dec)**: Pre-Phase done (`ae3e144b`, `483009b3`: xcode-27 CI, EN/ES catalogs, Phase 0 spike intent). Phase 0 device test not run yet. No paid Apple account for now: Phase 3 runs only if Phase 0 shows the free-ID build gets tool intents; otherwise it waits for a paid account or spring 2027. Next work is the Supabase egress Wave 1 (`supabase-egress-and-gdrive-3d-2026-12-17.md`), then Siri Phase 1.
>
> **Phase 1 (18 Dec, branch `feat/companion-siri-phase1`, not on device yet)**: done: payload (`status`, `crateId`, `size`, `vendorCode`, `book`, top-level `syncedAt`, ids `inventory:<id>`/`production:<id>`), `LookupItemIntent`, `ItemStatusIntent`, `CountByStatusIntent`, `LatestItemsIntent` (background on iOS 26+, EN/ES strings), named index `OnyxItems`, logout `clear` op (index file, Spotlight, widget cache), App Support fallback for the widget cache. Skipped: `@Property(indexingKey:)` (needs `@Property` fields; breaks the Codable entity), `.system.open` / `.system.searchInApp` / `ShowInAppSearchResultsIntent` (the `search` route and schema work exceed the Phase 1 budget), snippet views, `openAppWhenRun` fallback (background `perform()` is already the default before iOS 26). The `current` op still sends a plain row id, so on-screen awareness needs the prefixed id (Phase 2).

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
- **Summary op**: a `finance` op pushes only per-vendor-code totals owed and paid, computed in the page from the RxDB `finance` collection (`fetchAllFinance` is being removed in egress Wave 1). No per-item cost and no cost fields.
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


---

## Addendum: Audit, iOS 27.3 Siri AI Research & Updated Execution Plan (15 Dec 2026)

### Baseline & Build Audit (as of 15 Dec 2026)
- **Round 1 merged on `origin/main`**:
  - `d0cb4b7d`: `OnyxWidget` (`group.com.onyx.companion`, 12 latest cards, 300px JPEG cache, `onyxcompanion://item/<id>`), Siri Round 1 (`ItemEntity`, `OnyxSiriBridge`, `OnyxShortcuts`, `OpenItemIntent`, `OpenViewIntent`, `OpenCrateIntent`, `OnyxRouter`, `src/lib/companionSiri.ts`), `OnyxAppleModel.swift` (`apple-on-device` via `FoundationModels`), LiteRT-LM `0.18.0` chat bridge, and xtool WSL build config (`Package.swift`, `xtool.yml`, `docs/ios/XTOOL.md`).
  - `17c6bb74`: public latest artifact feed (`supabase/functions/artifact/index.ts`) and Round 2 plan (`docs/plans/companion-siri-round2-2026-12-15.md`). PR #3 remains DRAFT targeting `review/juan117-ready`.
- **Local xtool IPA** (`ios/OnyxCompanion/xtool/OnyxCompanion.ipa`, 65.6 MB, built 2026-12-15 20:17 CST with Swift 6.4.4 / iPhoneOS 27.1 SDK): compiles `FoundationModels`, lacks `OnyxWidget.appex` and `Metadata.appintents`.
- **GitHub Actions CI IPAs** (runs `49707329364` on `main` and `49701660848` on `feat/companion-siri-widget`, 18.4 MB unsigned IPAs): built on `macos-15` with **Xcode 16.4 (`16F6`, `iPhoneOS18.5.sdk`)**. Includes `OnyxWidget.appex` and `Metadata.appintents`, **but compiled out `FoundationModels` (`apple-on-device`) and archived only 1 locale (`en`)** in `appintentsnltrainingprocessor`.
- **CI runner SDK state (`xcode-27` image `20261123.0387.2`)**: currently ships up to **Xcode 27.2 (`27B52`, `iPhoneOS27.2.sdk`)**, which compiles `FoundationModels`, `OnyxWidget`, EN/ES String Catalogs, and Phase 1–2 APIs; `siri-tools` (`@AppIntent(.tool)`, iOS 27.3 SDK) auto-activates in CI once Xcode 27.3 rolls out on `xcode-27`.

### iOS 27.3 Siri AI Updates & App Integrations Research
- **Siri AI Developer Preview (iOS 27.3 + Xcode 27.3)**:
  - `@AppIntent(.tool)` (`ToolIntent`): exposes arbitrary custom app actions beyond predefined system schemas so Siri AI dynamically discovers, reasons about, and invokes them from natural language.
  - `@AppEntity(.generable)` (`GenerableEntity`, e.g. on `TransientAppEntity`): lets Siri synthesize structured inputs (such as `InventoryFilter`) on-the-fly from conversational speech.
  - `CardSnippet` & `SnippetRepresentableEntity`: renders branded custom visual cards inside Siri's conversational UI.
  - `Skills.skillsbundle` (`SKILL.md` with frontmatter + body rules): orchestrates multi-step agentic workflows chaining multiple `@AppIntent(.tool)` actions.
- **Spotlight semantic indexing & Onscreen awareness**:
  - Custom entities indexed into Spotlight's semantic index; SwiftUI `.appEntityIdentifier(_:)` modifier and `NSUserActivity.appEntityIdentifier` link visible UI to `AppEntity` for conversational references ("this item").
- **Privacy & security guardrails**:
  - `IntentVisibility`: `@Property(..., visibility: .internal)` hides confidential fields from Siri and Shortcuts (cannot be combined with Spotlight indexing keys).
  - `authenticationPolicy`: `.alwaysAllowed`, `.requiresAuthentication`, `.requiresLocalDeviceAuthentication`.
- **Xcode 27.3 tooling**:
  - **Siri Integration Advisor** (real-time Xcode optimization hints) and **Siri Evaluations Framework** (scripted accuracy/regression testing).
- **Languages & rollout**:
  - Spanish is supported in Siri AI since 27.2. Whether Mexico / `es-MX` is included is **unconfirmed** (open question 2; test on the device).
  - Custom developer tool intents and generable entities remain limited to local Xcode dev builds and internal TestFlight during Developer Preview; App Store submissions open in **spring 2027**.

### Gaps & Code Mismatches Found Against Round 1
1. **`ios-companion.yml` pinned to `macos-15` (Xcode 16.4)**: blocks `FoundationModels` and all iOS 26/27 Round 2 APIs; must switch to `runs-on: xcode-27` with a 2-flavor matrix (`standard` vs `siri-tools` passing `SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) SIRI_TOOLS`).
2. **`OnyxSiriBridge.swift` already uses `indexAppEntities` / `deleteAppEntities`**: it calls `CSSearchableIndex.default().indexAppEntities` (not manual `CSSearchableItem`); Phase 1 delta is moving to named `CSSearchableIndex(name: "OnyxItems")`, adding `@Property(indexingKey:)` + barcode key, and `ShowInAppSearchResultsIntent`.
3. **Inline Spanish phrases in `OnyxShortcuts.swift` archived only 1 locale (`en`)**: requires `CFBundleLocalizations` (`en`, `es`) + `AppShortcuts.xcstrings` + `Localizable.xcstrings`.
4. **Prefixing `ItemEntity.id` (`inventory:<id>` / `production:<id>`)**: requires updating `installNavigateHandler`, `WidgetCard.id` matching, and `WidgetSnapshot.imageFile(for:)` (`:` sanitization).
5. **Phase 1 payload gaps**: must add `syncedAt` (for `"as of <last sync>"`) and `book` (needed by Phase 3 `InventoryFilter`; replaces hardcoded `'326'` fallback).
6. **App Group nil fallback**: add Application Support fallback for `cards.json` + thumbnails in case Sideloadly free Apple ID strips `group.com.onyx.companion`.
7. **Crate join audit**: verify `crateId` vs `logistics.inventory_ids` before Phase 2 (`CratesInventoryView.tsx` currently reads `crate.inventory_ids`).
8. **Missing `'search'` route**: add `'search'` route to `OnyxRouter` + `window.onyxNavigate` wiring `inventorySearchTermAtom` and `isInventorySearchOpenAtom`.
9. **Logout wipe**: must clear disk snapshots (`siri-items.json`, `cards.json`, `crates.json`, `finance.json`) and Spotlight index in addition to donations and session role.

### Updated Phased Execution Plan
- **Pre-Phase (0.5 d)**: Clean worktree (`feat/companion-siri-round2` from `origin/main`), upgrade `ios-companion.yml` to `xcode-27` dual-flavor matrix, wire EN/ES `.xcstrings` + `CFBundleLocalizations`.
- **Phase 0 (1 d)**: Sideload `siri-tools` IPA on iPhone 15 Pro (iOS 27.3) to gate `@AppIntent(.tool)` on free Apple ID + `es-MX`, App Group survival (`AppGroup: OK` vs `Widget: no App Group`), and `.userActivity` / `.appEntityIdentifier` over `WKWebView`.
- **Phase 1 (3–4 d)**: Background intents (`LookupItemIntent`, `ItemStatusIntent`, `CountByStatusIntent`, `LatestItemsIntent` with App Support fallback), `CSSearchableIndex(name: "OnyxItems")`, `@Property(indexingKey:)`, `.system.open` + `.system.searchInApp`, `ShowInAppSearchResultsIntent`, `syncedAt` + `book` payload, EN/ES dialogs, logout wipe.
- **Phase 2 (2–3 d)**: Audit `crateId` vs `logistics.inventory_ids`, add `crates` op (strictly allowlisted, zero money/tracking/customs/addresses/names), `CrateEntity` + `CrateContentsIntent`, `current` op (if Phase 0 #3 passed), `IntentDonationManager.donate` + logout wipe, `Transferable` on `ItemEntity` (no cost).
- **Phase 3 (3 d, gated on Phase 0 #1)**: `@AppIntent(.tool)` behind `SIRI_TOOLS` on non-primary-schema intents, `@AppEntity(.generable) InventoryFilter`, `Skills.skillsbundle/onyx-inventory-lookup/SKILL.md`, `CardSnippet` for `ItemEntity`, `AppIntentsTesting` UI tests.
- **Phase 4 (2 d, last)**: `session` op (`FINANCE_ROLES` gate), `finance` op (per-vendor-code owed/paid totals only, zero per-item costs), `authenticationPolicy = .requiresLocalDeviceAuthentication`, non-indexed, non-`.tool`, read-only UX gate.
