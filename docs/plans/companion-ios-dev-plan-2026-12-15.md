# Onyx Companion iOS: development plan (2026-12-15)

Owner: Ramses. Chief: Claude (this session). Builders: agy (Gemini 4) swarm in git worktrees. Reviewers: Claude.
App: `ios/OnyxCompanion` (XcodeGen, SwiftUI shell around the PWA in a WKWebView, iOS 17+, LiteRTLM 0.18.0).
Base: the uncommitted Home Screen widget work of 2026-12-15 (files listed under "Base files").

## Goals
1. **xtool local builds**: build and install the app from WSL with xtool, next to the macOS GitHub Actions build.
2. **Siri App Intents**: Siri finds items by barcode (Spotlight-indexed entities) and opens the app to an item, a crate or a view.
3. **Foundation Models chat**: Apple's on-device model as a chat engine of the existing `companion` AI provider.
4. **Widget follow-ups**: tapping a card opens that item; clear status when the App Group container is missing.

## Facts the plan rests on (research 2026-12-15)
- xtool 1.24.0 (latest stable; 2.0 is beta). Linux/WSL needs Swift 6.4 and the Xcode 27.1 .xip (downloaded by the user, signed in at developer.apple.com); `xtool setup` builds the darwin Swift SDK. Projects are SwiftPM packages with an `xtool.yml` (`version`, `bundleID`, `product`, `infoPath`, `entitlementsPath`, `iconPath`, `extensions`).
  Sources: https://github.com/xtool-org/xtool/blob/main/Documentation/xtool.docc/Installation-Linux.md, .../Appex.md, .../Control.md
- xtool **cannot build WidgetKit extensions yet** (issue #313: empty .appex / crash). Asset catalogs are reported unsupported on Linux. App Groups on a free team and binary xcframeworks (LiteRTLM) are unverified. Free accounts get a prefixed bundle ID (`XTL-xxxx.com...`).
  So: xtool builds the **app target only**; the widget and the full app keep building on GitHub Actions (macos-15) from `project.yml`.
- iOS 27 Siri: App Intents (`AppIntent`, `AppEntity`, `IndexedEntity`, `AppShortcutsProvider`, `OpenIntent`), App Schemas (`AppSchema`), View Annotations / `NSUserActivity` for on-screen items. No special entitlement. Siri AI acting in third-party apps is a developer preview in 27.3. Needs iPhone 15 Pro or newer (Ramses has one).
  Sources: https://developer.apple.com/videos/play/wwdc2026/240/ , https://developer.apple.com/videos/play/wwdc2026/343/
- Foundation Models (iOS 26+, rebuilt in 27): `SystemLanguageModel.default.availability`, `LanguageModelSession`, `respond(to:)`, streaming. Must check availability (device, Apple Intelligence on, model downloaded).
  Source: https://developer.apple.com/documentation/updates/foundationmodels
- Money via Siri follows `FINANCE_ROLES` (Developer, Admin, ClientBoss, ClientAccounting). App Intents in this plan never read or speak money.

## Architecture rule for every package
The web app (React, `src/`) owns data and auth. Native code never holds the Supabase session. Native <-> web only through
`WKScriptMessageHandler` names registered in `WebContainer.swift` (`onyxEmbed`, `onyxChat`, `onyxWidget`, new ones below) and
`webView.evaluateJavaScript` calls into a `window.onyx*` function the web app defines.

## Work packages
Each package edits only its own files. W1 to W3 run in parallel; W4 starts after W2 is merged (it uses W2's router).

### W1 xtool (files: new `ios/OnyxCompanion/Package.swift`, `ios/OnyxCompanion/xtool.yml`, `docs/ios/XTOOL.md`)
- SwiftPM package with one executable product `OnyxCompanion` from `Sources/` and `Shared/` (not `OnyxWidget/`), iOS 17, LiteRTLM 0.18.0 as a package dependency.
- `xtool.yml`: `version: 1`, `bundleID: com.onyx.companion`, `product: OnyxCompanion`, `infoPath: Resources/Info.plist`, `entitlementsPath` for the App Group.
- `docs/ios/XTOOL.md`: WSL setup (apt deps, Swift 6.4 via swiftly, Xcode 27.1.xip, `xtool setup`, usbipd attach, `xtool dev`), what xtool cannot build (widget), and how CI still builds the full app.
- Done: files parse; `project.yml` unchanged; XcodeGen CI build unaffected (Package.swift must not confuse `xcodegen generate`).

### W2 Siri App Intents (files: new `Sources/Intents/*.swift`, new `Sources/OnyxRouter.swift`, `WebContainer.swift`, new `src/lib/companionSiri.ts`, `src/components/DataSyncProvider.tsx` one line)
- `ItemEntity: IndexedEntity` (id = row id, title = barcode + shape + short description, subtitle = stone). Indexed into Core Spotlight from an `onyxSiri` bridge message `{op: "index", items: [...]}` sent by the web app with ALL items (barcode, id, shape, desc, stone), debounced, only changed sets.
- `OpenItemIntent` (OpenIntent, target ItemEntity), `OpenViewIntent` (AppEnum of views: inventory, logistics, warehouse, finance, dashboard), `OpenCrateIntent` (crate id string). `AppShortcutsProvider` with English and Spanish phrases.
- `OnyxRouter` (`@MainActor` singleton): holds a pending route; `WebContainer` evaluates `window.onyxNavigate?.(route)` when the page is ready or a route arrives.
- Web `window.onyxNavigate({type: "item"|"view"|"crate", id})`: sets `activeViewAtom` and selects the item (`SelectedItemRowAtom`/`SelectedItemDataAtom`) through `getDefaultStore()`.
- No money, no writes. Done: compiles in Xcode 26/27 SDK terms; tsc clean for new web files.

### W3 Foundation Models chat (files: `Sources/OnyxChatBridge.swift`, new `Sources/OnyxAppleModel.swift`, `src/features/core/AiProvidersPanel.tsx` one list entry)
- New companion model id `apple-on-device`. When the chat request's model is `apple-on-device`, `OnyxChatBridge` answers through `LanguageModelSession` (guarded by `#if canImport(FoundationModels)` and `if #available(iOS 26, *)`), else the existing LiteRT path. Same reply shape as today.
- Availability reported in the bridge's status reply (`available`, or the reason).
- Done: LiteRT path untouched; builds with SDKs that lack FoundationModels.

### W4 Widget follow-ups (after W2; files: `OnyxWidget/OnyxWidget.swift`, `Resources/Info.plist`, `Sources/OnyxCompanionApp.swift`)
- URL scheme `onyxcompanion://item/<id>`; each card is a `Link` (medium/large) or `widgetURL` (small); `onOpenURL` hands the route to `OnyxRouter`.
- If `WidgetSnapshot.folder` is nil (App Group missing, e.g. free sideload), the status line shows "Widget: no App Group".

## Gates
1. Claude review of each worktree diff (bugs, crashes, privacy, money rule) before merge into the working tree.
2. `npx tsc --noEmit` on the web side (only new errors count; 4 errors already exist in IslandSidebar, ShowroomView, vite.config).
3. Swift compile: GitHub Actions `ios-companion.yml` on a pushed branch (needs Ramses' OK to push), or locally with xtool once the Xcode 27.1 SDK is set up.
4. Ramses checks on the iPhone.

## Base files (uncommitted, copied into each worktree)
`ios/OnyxCompanion/project.yml`, `Sources/WebContainer.swift`, `Sources/OnyxWidgetBridge.swift`, `Shared/WidgetSnapshot.swift`,
`OnyxWidget/OnyxWidget.swift`, `src/lib/companionWidget.ts`, `src/components/DataSyncProvider.tsx`.
