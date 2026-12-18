# Onyx Companion Hardware, AR & Liquid Glass Plan (17 Dec 2026)

App target: `ios/OnyxCompanion` (iOS 17.0+, XcodeGen CI via `project.yml` on `xcode-27`, local WSL builds via `Package.swift` / `xtool.yml`).
Web host: React 19 PWA (`https://jouhayerk-cloud.github.io/onyx.mx/`) hosted inside `WKWebView` (`Sources/WebContainer.swift`).
Target hardware: iPhone 15 Pro (A17 Pro, LiDAR, iOS 26 / 27.x), Phomemo thermal BLE label printers, passive NTAG213/215/216 stickers.

## Decisions & status (Ramses, 17 Dec)
- **No paid Apple Developer account for now.** Phase E (CoreNFC + Universal Links) is parked. NFC runs on E1-A only.
- **Sticker URL**: `https://jouhayerk-cloud.github.io/onyx.mx/?tagid=<barcode>` / `?crate=<crateId>`.
- **Phase A status**: code pushed (`75e1d002`). CI run `50190283171` **passed**; **no device check yet**. Not shipped until the iPhone check passes.
- **Phase A follow-ups**: purge `onyx-local` media and native snapshots on logout (rule 4.2 says so; nothing implements it yet).
- **Next**: Supabase egress Wave 1 first, then Phase B.
- **Phase B approach (18 Dec)**: no port of `public/phomemo-designer/printer.js`. The app prints through `M110Driver` (`src/utils/PhomemoM110.ts`, used by `LabelPrintStudio`), whose only Bluetooth needs are connect + write. Native `OnyxBleBridge.swift` (`onyxBle`: `connect` / `write` / `disconnect` / `isConnected`, `bleDisconnected` event) gives it a CoreBluetooth transport when Web Bluetooth is missing. Supports the M110/M120/Q (M110S) family the app already prints to; other models (D30, PM-241, TSPL) only if the app needs them. Connects to the first printer whose name matches (no picker).

---

## 1. Free Apple ID / Sideloadly vs Paid ($99/yr) Entitlement Matrix

This matrix governs which native hardware capabilities ship on zero-cost Sideloadly / Personal Team builds vs builds signed with a Paid Apple Developer Program ($99/yr) profile.

| Capability | Frameworks / APIs | Entitlements / Signing Required | Free Apple ID (Sideloadly / xtool) | Paid ($99/yr) | Notes & Mitigations |
|---|---|---|---|---|---|
| **`onyxScan`** | `VisionKit` (`DataScannerViewController`), `AVFoundation` (torch) | None (`NSCameraUsageDescription`) | **Works** | **Works** | Hardware-gated only by Neural Engine + camera availability (`isSupported && isAvailable`). |
| **`onyxCamera`** | `UIImagePickerController`, `PHPickerViewController`, `WKURLSchemeHandler` (`onyx-local://`), `WKUIDelegate` inline media | None (`NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSPhotoLibraryUsageDescription`) | **Works** | **Works** | `PHPickerViewController` runs out-of-process and needs no photo permission; `onyx-local://` avoids base64 IPC overhead. |
| **`onyxBle`** | `CoreBluetooth` (`CBCentralManager`, `CBPeripheral`) | None (`NSBluetoothAlwaysUsageDescription`) | **Works** | **Works** | Full GATT central role for Phomemo M/D/P/PM-241 printers works without special entitlements. |
| **`onyxAR` (Tier 1 & 2)** | `QuickLook` (`.quickLookPreview`, `.usdz`), `RealityKit` (`RealityView`), `ARKit` | None (`NSCameraUsageDescription` for Tier 2 ARKit) | **Works** | **Works** | Tier 1 Quick Look renders `.usdz` out-of-process; Tier 2 `RealityView` + `ARKit` runs on iPhone 15 Pro LiDAR. |
| **`onyxChrome`** | SwiftUI `.glassEffect(_:in:)`, `GlassEffectContainer`, `.glassEffectID` (`#available(iOS 26, *)`) + `.ultraThinMaterial` fallback | None | **Works** | **Works** | Compiles cleanly with iOS 26/27 SDKs and degrades cleanly on iOS 17–25. |
| **Custom URL Scheme** | `CFBundleURLTypes` (`onyxcompanion://item/<id>`, `tag/<barcode>`, `crate/<id>`) | None (`Info.plist` declaration only) | **Works** | **Works** | Used by widget links, Safari NFC handoff (E1-A), and Shortcuts NFC triggers (E1-B). |
| **App Group Sharing** | `com.apple.security.application-groups` (`group.com.onyx.companion`) | Provisioning profile App Group | **Unverified** (Siri Phase 0 #2 decides) | **Works** | Sideloadly re-signing may strip or prefix App Groups; widget falls back to Application Support where needed. |
| **`onyxNfc` (E1-A / E1-B)** | HTTPS NDEF stickers + Safari handoff (`?tagid=` / `?crate=`) or Shortcuts Personal Automation NFC trigger | **0 entitlements** | **Works** | **Works** | Zero-entitlement workaround for free teams (details in Section 2). |
| **`onyxNfc` (E2 CoreNFC + Universal Links)** | `CoreNFC` (`NFCNDEFReaderSession`), Associated Domains (`applinks:jouhayerk-cloud.github.io`) | `com.apple.developer.nfc.readersession.formats` + `com.apple.developer.associated-domains` | **Hard-Blocked** | **Works** | Personal Team provisioning profiles cannot authorize CoreNFC or `applinks:`; gated behind `#if NFC_ENABLED`. |

---

## 2. Detailed Capability Specifications

### 2.1 `onyxAR` — Augmented Reality Preview & Spatial Placement

Grounded in `AR/AR_Integration_Research.md` and `AR/Onyx_PBR_Specification.md`:

- **Tier 1 — Native AR Quick Look (`.quickLookPreview` + `.usdz`)**:
  - **File format & MIME**: Apple `.usdz` (`model/vnd.usdz+zip`), converted from Master GLB assets (`KHR_materials_transmission` + `KHR_materials_volume`) produced from Polycam LiDAR scans and procedural Three.js meshes (`src/features/threed/ThreeDView.tsx`).
  - **Onyx Luminary PBR Standard**:
    - `ior: 1.50` (calcite/onyx), `roughness: 0.15`, `metalness: 0.0`, `specularIntensity: 1.0`.
    - `transmission: 0.4–0.75`, `thickness: 1.5`, `attenuationDistance: 0.5`, `attenuationColor: #fff4d6`.
    - **Inverted-Albedo Emissive Logic**: `AR/material_processor.py` converts baked albedo to grayscale, inverts values, and multiplies by `emissiveColor` (`#ffaa55`, `emissiveIntensity: 2.5`) so thinner calcite veins glow warmly in Quick Look. Quick Look ignores `KHR_materials_transmission`/`volume` and has no emissive intensity: bake the 2.5x into the `emissiveColor` texture of the USDZ.
  - **Bridge & Transport (Google Drive 3D/AR Storage & Zero Supabase Egress)**:
    - Store all `.glb`, `.usdz`, and heavy video/scan assets on **Google Drive** (referenced by `drive_file_id` in `public/models/3d/models_3d_manifest.json` and ~60-byte `{ drive_file_id, mime, size }` pointers in Postgres — **zero Supabase Storage**).
    - **iOS Companion native fetch**: `OnyxARBridge` (`WKScriptMessageHandlerWithReply`) downloads `.usdz`/`.glb` directly via `URLSession` from `https://drive.usercontent.google.com/download?id=<FILE_ID>&export=download&confirm=t` (zero browser CORS, zero Supabase egress) into an LRU-capped `Library/Caches/Onyx3D/<fileId>.{usdz,glb}` cache, opens the local `.usdz` in `QLPreviewController` with an `ARQuickLookPreviewItem` (`canonicalWebPageURL`, metric dimensions, no financial fields; SwiftUI `.quickLookPreview(URL)` cannot set these), and serves cached `.glb` bytes into `WKWebView` Three.js through `OnyxLocalMediaStore` (`onyx-local://media/...` with `Access-Control-Allow-Origin: *`).
    - **External web browsers**: direct `drive.google.com/uc` hits browser CORS -> use Google Drive API v3 `https://www.googleapis.com/drive/v3/files/<FILE_ID>?alt=media&key=<RESTRICTED_DRIVE_API_KEY>` (HTTP referrer-restricted to `jouhayerk-cloud.github.io/*`, read-only Drive API, returns `Access-Control-Allow-Origin: *`, cached in `CacheStorage` / IndexedDB). Optional high-traffic CDN tier: Cloudflare R2 (10 GB free, $0 egress).
    - **Upload path**: <=25 MB via Apps Script `SCRIPT_URL` (`action: 'uploadMedia'`); >25 MB via Apps Script-minted Google Drive Resumable Upload session URI (`PUT` directly to Drive).
- **Tier 2 — `RealityView` + `ARKit` (Interactive Multi-Piece & Crate Staging)**:
  - `ARKitSession` / `WorldTrackingProvider` / `PlaneDetectionProvider` are visionOS APIs (verify against the iOS 26 SDK). On iPhone use `RealityView` + `SpatialTrackingSession` + `AnchorEntity(.plane(.horizontal / .vertical))` (iOS 18+, behind `#available(iOS 18, *)` since the target is iOS 17.0), inside a dedicated SwiftUI sheet (`OnyxRealityStageView`).
  - Supports placing multiple onyx luminaries at true metric scale (`widthCm`, `heightCm`, `lengthCm`), toggling simulated internal warm bulb emissive intensity (`0%–100%`), and measuring clearance against physical crates/pallets on the warehouse floor.

### 2.2 `onyxBle` — Native CoreBluetooth Thermal Label Printing

Replaces browser Web Bluetooth (unavailable in iOS `WKWebView`) while reusing the battle-tested protocol encoders in `public/phomemo-designer/printer.js`:

- **Native Central (`OnyxBleBridge` — `WKScriptMessageHandlerWithReply`)**:
  - Wraps `CBCentralManager` + `CBPeripheral` on a dedicated serial queue with `@MainActor` event emission via `OnyxHardwareHub.shared.emitEvent(...)`.
  - **GATT Service & Characteristic Discovery** (aligned with `public/phomemo-designer/constants.js` and `ble.js`):
    - Primary Phomemo service: `0xFF00` (with fallback discovery for `0xFFE0`, `0xAE30`, ISSC `49535343-fe7d-4ae5-8fa9-9fafd205e455`, and `0000FF00-0000-1000-8000-00805F9B34FB`).
    - Characteristics: Write `0xFF02` (auto-selecting `.withoutResponse` vs `.withResponse` from `CBCharacteristicProperties`), Notify/Read `0xFF03` and `0xFF01` (subscribing to battery/paper/cover/firmware status notifications).
    - Name prefix matching for discovery UI (`M`, `D`, `P`, `Q`, `T`, `A`, `Mr.in`, `Phomemo`, plus optional unfiltered scan).
  - **Bridge Ops**: `getState`, `scan` (streams discovered peripherals via `onyx:hardware`), `stopScan`, `connect(peripheralId)`, `disconnect`, `queryStatus` (sends `[0x1F, 0x11, X]` commands), and `write(base64Chunks | payloadBase64, chunkSize: 128, delayMs: 20, withResponse?)` with progress notifications and cancellation support.
- **TypeScript Encoder Reuse**:
  - Extract/port the pure raster & command builders from `public/phomemo-designer/printer.js` (`CMD`, `M02_CMD`, `M110_CMD`, `D_CMD`, `P12_CMD`, `TSPL`, `DEVICE_PATTERNS`, `PRINTER_WIDTHS`, `rotateRaster90CW`) into `src/lib/phomemoProtocol.ts` so both USB/WebBluetooth desktop printing and iOS `onyxBle` share one single encoder implementation.

### 2.3 `onyxNfc` — NFC Tag Reading & Writing (E1 Free Apple ID vs E2 Paid)

**Important iOS platform rule**: iOS Background NFC Tag Reading **ignores custom URL schemes** (`onyxcompanion://`); background tag reading only accepts `https://` Universal Links (plus `tel`, `mailto`, `sms`, Maps, FaceTime, and HomeKit). Furthermore, both Associated Domains (`applinks:`) and `CoreNFC` (`com.apple.developer.nfc.readersession.formats`) **require a $99/yr Paid Apple Developer Account** and are hard-blocked on Free Apple ID / Sideloadly profiles.

To ensure physical warehouse NFC stickers work immediately on Free Apple ID builds and upgrade seamlessly on Paid builds, `onyxNfc` uses a two-tier architecture:

- **E1-A — HTTPS NDEF + Companion Handoff (0 Entitlements, Works on Free Apple ID)**:
  - Encode every NFC tag as a standard NDEF URI record pointing to the hosted PWA URL:
    - Item tag: `https://jouhayerk-cloud.github.io/onyx.mx/?tagid=<barcode>`
    - Crate tag: `https://jouhayerk-cloud.github.io/onyx.mx/?crate=<crateId>`
  - When tapped on a locked/unlocked iPhone 15 Pro, iOS background NFC opens the URL in Safari, where the PWA resolves `?tagid=` / `?crate=` directly or offers a 1-tap handoff banner/button to `onyxcompanion://tag/<barcode>` or `onyxcompanion://crate/<crateId>` (registered in `CFBundleURLTypes`, which works on Free Apple ID).
- **E1-B — iOS Shortcuts Personal Automation NFC Trigger (one-off tags only)**:
  - A Shortcuts **Personal Automation -> NFC** rule fires for **one tag registered by hand** and does not read the tag's payload. Use it only for a few fixed tags (e.g. a station tag that opens Quick Scan or a specific crate), never for per-item stickers.
- **URL Routing Contract (`OnyxCompanionApp.swift` + `OnyxRouter.swift` + `companionSiri.ts`)**:
  - `handleOpenURL(_:)` supports all three hosts under `onyxcompanion://` and URL-decodes `pathComponents[1]` via `.removingPercentEncoding`:
    - `onyxcompanion://item/<id>` -> `OnyxRouter.shared.open(.item(id: id))`
    - `onyxcompanion://tag/<barcode>` -> `OnyxRouter.shared.open(.item(id: barcode))`
    - `onyxcompanion://crate/<id>` -> `OnyxRouter.shared.open(.crate(id: id))`
  - Web `window.onyxNavigate` (`src/lib/companionSiri.ts`) matches `route.type === 'item'` against both row ID and normalized compact barcode (`book_barcode` or calculated `bookBarcode`).
  - `src/lib/companionHardware.ts` exports `buildNfcTagLinks(target)` returning `{ httpsUrl, companionUrl }` for label/tag provisioning.
- **E2 — Paid $99/yr Upgrade (`#if NFC_ENABLED`)**:
  - Add `applinks:jouhayerk-cloud.github.io` in Associated Domains entitlements. Apple fetches `apple-app-site-association` from the **domain root** (`https://jouhayerk-cloud.github.io/.well-known/apple-app-site-association`), so it must live in the `jouhayerk-cloud.github.io` user-site repo, not in this repo's `public/` (served under `/onyx.mx/`). Then the **exact same** `https://jouhayerk-cloud.github.io/onyx.mx/?tagid=...` stickers launch `OnyxCompanion` directly without passing through Safari.
  - Enable `CoreNFC` (`NFCNDEFReaderSession`) behind `#if NFC_ENABLED` in `OnyxNfcBridge` (`isAvailable`, `readTag`, `writeTag`) for in-app batch NFC sticker encoding and reading.

### 2.4 `onyxCamera` — Native Camera, Photo Library & `onyx-local://` Zero-Copy Store

- **WKWebView Inline Capture**:
  - `WebContainer.swift` configures `configuration.allowsInlineMediaPlayback = true`, `configuration.mediaTypesRequiringUserActionForPlayback = []`, registers `OnyxLocalMediaStore.shared` for scheme `"onyx-local"`, and assigns `webView.uiDelegate` to handle `webView(_:requestMediaCapturePermissionFor:initiatedByFrame:type:decisionHandler:)` (granting `.grant` only for trusted `jouhayerk-cloud.github.io` origins).
- **Zero-Copy Local Media Store (`Sources/OnyxLocalMediaStore.swift`)**:
  - `final class OnyxLocalMediaStore: NSObject, WKURLSchemeHandler` (`scheme = "onyx-local"`).
  - Stores captured/imported images and videos inside `FileManager.default.temporaryDirectory.appendingPathComponent("OnyxMedia", isDirectory: true)` keyed strictly by `UUID` in an `NSLock`-guarded dictionary.
  - Rejects path traversal (`..`, `/`, `\`, extra path segments, non-UUID filenames) and validates destination paths stay inside `OnyxMedia`.
  - Serves `onyx-local://media/<uuid>.<ext>` via `HTTPURLResponse` with `Content-Type`, `Content-Length`, `Access-Control-Allow-Origin: *`, and `Cache-Control: no-store` (or HTTP `404` when unknown/invalid), safely handling `webView(_:stop:)` cancellations.
  - Web fetches `fetch(localUrl)` into a `Blob` for direct upload/preview and calls `releaseNativeMedia(localUrl)` (`op: "release"`) once uploaded so temporary files are purged promptly.
- **Native Capture Bridge (`Sources/OnyxCameraBridge.swift` + `OnyxCameraSheet`)**:
  - `capturePhoto` (`source: 'camera' | 'library'`, `maxDimension`, `quality`) and `captureVideo` (`source: 'camera' | 'library'`, `maxDurationSec`).
  - Camera mode uses `UIImagePickerController` (verifying `isSourceTypeAvailable(.camera)` first); Library mode uses `PHPickerViewController` (`selectionLimit = 1`).
  - Photos are aspect-preserving downscaled when `max(width, height) > maxDimension`, JPEG-encoded at `quality`, and stored via `OnyxLocalMediaStore.shared.storeData(...)`. Videos are copied via `storeFile(copying:...)` and uploaded to **Google Drive** (via Apps Script `uploadMedia` or Drive Resumable Upload for >25 MB files), never `supabase.storage.from('inventory-media')`.

### 2.5 `onyxScan` — VisionKit Barcode & QR Scanner

- **`Sources/OnyxScannerBridge.swift` + `OnyxScannerSheet`**:
  - Wraps `VisionKit.DataScannerViewController` inside a SwiftUI `UIViewControllerRepresentable`.
  - **Symbologies**: `qr`, `code128`, `code39`, `ean13`, `ean8`, `upce`, `dataMatrix` mapped to `VNBarcodeSymbology` (all 7 active when `symbologies` is empty).
  - **Modes**:
    - `isAvailable`: returns `{ supported: DataScannerViewController.isSupported, available: DataScannerViewController.isAvailable }`.
    - `scanOnce`: single-shot modal scan resolving `{ cancelled: false, payload, symbology }` or `{ cancelled: true }`.
    - `startBatch`: continuous multi-item scan for crate packing & floor audits, debouncing duplicate payloads for `1.8s`, firing `UINotificationFeedbackGenerator().notificationOccurred(.success)`, streaming `{ type: "scan", payload, symbology }` via `OnyxHardwareHub.shared.emitEvent(...)`, and resolving `{ cancelled, items, count }` on Done/Close.
  - **HUD Chrome**: Top floating pill overlay with Torch toggle (`AVCaptureDevice.default(for: .video)`), live batch counter + Done button, and Close (`xmark`) button; guarantees torch off and scanner stop on dismiss.

### 2.6 `onyxChrome` — SwiftUI Liquid Glass & Floating Hardware Dock

- **`Sources/OnyxHardwareHub.swift` & `OnyxCompanionApp.swift` / `WebContainer.swift`**:
  - `@MainActor final class OnyxHardwareHub: ObservableObject` holds `activeSheet: ActiveSheet?` (`.scanner(ScannerRequest)` / `.camera(CameraRequest)`), `isDockVisible: Bool = true`, weak `WKWebView` reference, `emitEvent(_:)`, `openQuickScan()`, and `openQuickCamera()`.
  - **Liquid Glass Styling**:
    - Under `#available(iOS 26.0, *)`: wrap the floating hardware dock and scanner HUD controls in `GlassEffectContainer`, applying `.glassEffect(.regular.interactive(), in: .capsule)` / `.glassEffect(.clear.interactive(), in: .capsule)` and `.glassEffectID(_:in:)` for smooth morphing transitions.
    - On iOS 17–25: fall back cleanly to `.ultraThinMaterial` inside `Capsule` with subtle hairline border matching the PWA's Liquid Onyx glass aesthetic.
  - **Quick Dock Routing**:
    - Quick Scan emits `{ type: "dockScan", payload, symbology }`; `src/lib/companionHardware.ts` extracts barcode or `?tagid=` query param, routes directly to the matching item in `inventoryAtom` / `storeInventoryAtom`, or opens Inventory search pre-filled with the scanned string.
    - Quick Camera emits `{ type: "dockCapture", result }`; dispatched as `CustomEvent('onyx:hardware', { detail })` for active item detail / intake flows.

---

## 3. Phased Delivery & Exit Gates

| Phase | Scope | Key Files | Exit Gate |
|---|---|---|---|
| **Phase A — Media, Scan, Camera, Liquid Glass Dock & NFC E1 (code pushed @ `75e1d002`; CI passed, device check pending)** | Info.plist keys, `OnyxLocalMediaStore` (`onyx-local://`), `OnyxHardwareHub`, `OnyxScannerBridge`, `OnyxCameraBridge`, `OnyxLiquidGlassDock`, `OnyxCompanionApp` dock + `item`/`tag`/`crate` URL routing, `WebContainer` scheme/inline config, `companionHardware.ts`, `companionSiri.ts` barcode lookup, `DataSyncProvider.tsx` wiring | `Info.plist`, `Info.xtool.plist`, `OnyxLocalMediaStore.swift`, `OnyxHardwareHub.swift`, `OnyxLiquidGlassDock.swift`, `OnyxScannerBridge.swift`, `OnyxCameraBridge.swift`, `OnyxCompanionApp.swift`, `WebContainer.swift`, `companionHardware.ts`, `companionSiri.ts`, `DataSyncProvider.tsx` | Plists valid XML (`[xml]` passed); `npx tsc --noEmit` zero new errors; GitHub Actions `xcode-27` IPA build (CI run `50190283171`); device check on iPhone 15 Pro via Sideloadly (Quick Scan, Batch Scan, Camera/Library `onyx-local://` fetch+release, `onyxcompanion://tag/<barcode>` routing). |
| **Priority Wave 0 — Supabase Egress Assault & Drive Migration** (see [supabase-egress-and-gdrive-3d-2026-12-17.md](./supabase-egress-and-gdrive-3d-2026-12-17.md)) | Route `videos/*` (`src/lib/utils.tsx:156`) and `generated_videos/*` (`src/lib/catalogHubPipeline.ts:403`) off `supabase.storage.from('inventory-media')` to Google Drive; replace remaining `inventory.select('*')` (`useArchive.ts`, `useArchiveItems.ts`, `DatabaseStatsPanel.tsx`, `MainHeader.tsx`, `BatchActionsModal.tsx`); per-table checkpoints in `syncEngine.ts`; delta-sync `fetchAllFinance` + `MainHeader.tsx` `shipments`; strip heavy mask/geometry JSONB from `INVENTORY_SYNC_COLUMNS` | `src/lib/utils.tsx`, `src/lib/catalogHubPipeline.ts`, `src/lib/syncEngine.ts`, `src/lib/database.ts`, `src/components/DataSyncProvider.tsx`, `src/features/archive/useArchive.ts`, `src/features/archived/useArchiveItems.ts`, `src/features/control/DatabaseStatsPanel.tsx`, `src/features/core/MainHeader.tsx`, `src/features/catalog/BatchActionsModal.tsx` | Zero uploads to `inventory-media` bucket; zero `inventory.select('*')` queries in app code; per-table sync checkpoints verified; Supabase egress & storage footprint drops sharply. |
| **Phase B — `onyxBle` Phomemo Thermal Printing (code done locally 18 Dec; device test pending)** | `OnyxBleBridge.swift` (`CBCentralManager`), native transport in `M110Driver` | `OnyxBleBridge.swift`, `WebContainer.swift`, `src/utils/PhomemoM110.ts` | Connects to Phomemo M110/M220/D30/PM-241 over BLE from `WKWebView`; prints test label with progress callback and cleanly disconnects without GATT leaks. |
| **Phase C (code done locally 18 Dec; device test pending) — `onyxAR` Tier 1 (AR Quick Look + Drive 3D Cache + Luminary PBR)** — shipped: `OnyxARBridge.swift` (QLPreviewController + ARQuickLookPreviewItem, `Caches/onyx-ar`), `WebContainer.swift`, `companionHardware.ts` `arPreview`, `ThreeDView.tsx` ArEntry; not yet: `onyx-local://` .glb bridge, Drive API loader, material_processor.py | `OnyxARBridge.swift` (`.quickLookPreview`), `Library/Caches/Onyx3D` Google Drive downloader (`drive.usercontent.google.com`) + `onyx-local://` `.glb` bridge for Three.js, browser Drive API v3 loader (`CacheStorage`), `AR/material_processor.py` inverted-albedo emissive pipeline | `OnyxARBridge.swift`, `OnyxLocalMediaStore.swift`, `src/features/threed/ThreeDView.tsx`, `src/lib/companionHardware.ts` | Tapping "View in AR" fetches `.usdz` from Google Drive (cached locally, zero Supabase egress) and opens native Quick Look with warm inverted-albedo emissive glow on iPhone 15 Pro (free Apple ID build). |
| **Phase D — `onyxAR` Tier 2 (`RealityView` + `ARKit`)** | `OnyxRealityStageView.swift` (`RealityView`, plane detection, multi-piece placement, metric scale, internal bulb dimmer) | `OnyxRealityStageView.swift`, `OnyxARBridge.swift` | Multi-piece floor/table placement at 1:1 cm scale works on LiDAR iPhone 15 Pro; memory stays bounded and AR session tears down cleanly on close. |
| **Phase E — `onyxNfc` E2 (Paid $99/yr Upgrade) — PARKED, no paid account** | `applinks:jouhayerk-cloud.github.io` AASA + entitlement, `OnyxNfcBridge.swift` (`CoreNFC` `NFCNDEFReaderSession` behind `#if NFC_ENABLED`) | `OnyxNfcBridge.swift`, `OnyxCompanion.entitlements`, `.well-known/apple-app-site-association` in the `jouhayerk-cloud.github.io` repo | Paid provisioning build launches directly into `OnyxCompanion` from background HTTPS NFC tap and writes/reads NDEF URI stickers in-app. |

---

## 4. Privacy & Security Rules (All Phases)

1. **Zero Banned Financial & Vendor Fields**:
   - **Never** transmit, render, print via default hardware snippets, encode into NFC stickers, embed in USDZ metadata, or log in native storage any of: `cost_mxn`, `freight_cost`, `insurance_value`, `book_acquisition`, `book_landed`, `book_retail`, `book_aq_code`, `book_land_code`, `payReq`, vendor full names, or `hexMap`.
   - Use only `itemId`, `barcode`, `shape`, `shortDescription`, `stone` (`color` + `material`), `size` (metric), `crateId`, and `vendorCode` across native hardware bridges.
2. **Local Media Isolation (`onyx-local://`)**:
   - Key `OnyxLocalMediaStore` strictly by `UUID`; reject all path-traversal sequences (`..`, `/`, `\`, NUL) and verify canonical paths stay under `tmp/OnyxMedia`.
   - Always respond with `Cache-Control: no-store` and purge files immediately via `release(urlString:)` after upload/consumption (and on logout).
3. **Origin & Permission Hygiene**:
   - `WKUIDelegate` inline media capture permission (`requestMediaCapturePermissionFor`) must verify the requesting frame's host matches `jouhayerk-cloud.github.io` (or explicit local dev allowlist in `#if DEBUG`) before granting access.
   - Keep `NSAllowsArbitraryLoads` set to `false` in `Info.plist` and `Info.xtool.plist`.
   - Never capture audio/video or initiate BLE writes without an explicit user action; always turn off the camera torch and stop `DataScannerViewController` / `CBCentralManager` scans on sheet dismissal.
