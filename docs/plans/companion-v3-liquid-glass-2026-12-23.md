# Companion v3: real Liquid Glass, larger widgets, Reader with text

Date: 23 December 2026. Base: `562e45515` (Companion v2, IPA run 51476990136).
Worktree: `C:\Jouhayerk\git\onyxchan-wt\ERR-DETAIL`, branch `feat/companion-v2-docks-boot-coverflow`.

## Research: can the sidebar and island use real Liquid Glass?

Yes, on the existing web elements, without rebuilding them natively.

- WebKit has a private CSS property, `-apple-visual-effect`. The value `-apple-system-glass-material` puts Apple's own SwiftUI glass (`.materialEffect(._glass(.regular))`) behind a web element. Source: `CSSProperties.json` and `WKMaterialHostingSupport.swift` in WebKit main.
- It is off unless the host app turns on the private WKPreferences switch `useSystemAppearance`. Safari and the installed PWA never match it, so only the companion changes.
- Private API: not allowed in the App Store. We sideload, so it is usable. Apple can rename it in any iOS update; `@supports` then falls back to today's CSS glass.
- Limits: it does not work together with `backdrop-filter`, it uses one corner radius (the largest), and any background painted on the element covers the glass. Light or dark follows the CSS `color-scheme` of the element.
- Not confirmed yet: behaviour on iOS 27.3. Only the phone can show it.

Rejected: a fully native SwiftUI sidebar and island. It would duplicate roles, tools, search, Chan and Inbox in Swift and need a sync bridge for each.

## Work packages (one agent each, no shared files)

| # | Package | Files |
|---|---|---|
| 0 | Red splash: byte order fix, same 262x290 picture as `LivingLogo.tsx`, logo shared with the widget (done) | `Shared/LivingOnyxLogo.swift`, `Sources/OnyxBootSplashView.swift` |
| 1 | Widget: 24 items, light and dark, vendor colours, iOS 27 extra large | `OnyxWidget/OnyxWidget.swift`, `Sources/OnyxWidgetBridge.swift`, `src/lib/companionWidget.ts` |
| 2 | Docks: status pill top centre under the Dynamic Island; camera trigger as a large half bubble | `Sources/OnyxLiquidGlassDock.swift`, `Sources/OnyxCompanionApp.swift` |
| 3 | Reader: capture button, read text, copy | `Sources/OnyxScannerBridge.swift`, `Sources/OnyxHardwareHub.swift` |
| 4 | Glass and swipes: sidebar, bubble, island, toasts | `Sources/WebContainer.swift`, `src/styles/companion-glass.css`, `src/features/core/App.tsx` (import only), `src/features/core/IslandSidebar.tsx`, `src/features/onyxIsland/OnyxIsland.tsx` |

## Decisions

- Status indicator: "top center, right at the edge, below dynamic island" is read as horizontally centred, touching the Dynamic Island's lower edge.
- Changed later the same day: the Reader reads only barcodes and QR codes, not text. It uses its own `AVCaptureSession`, because the torch froze VisionKit's scanner.
- The dock camera takes photos and videos and saves them to the iPhone's Photos. They are not attached to an item yet.
- The Reader opened from the dock no longer closes on the first barcode: it shows what it read, with Copy and Open item. Scans started by a web form (`scanOnce`, `startBatch`) keep their fast behaviour.
- The iOS 27 family is `systemExtraLargePortrait`; `systemExtraLarge` is iPad only and this app is iPhone only.
- Widgets show vendor codes only, never vendor names, and no financial field.

## Gate

1. `swiftc -frontend -parse` on every changed Swift file (syntax only; Windows has no iOS SDK).
2. `npm run typecheck` through the `node_modules` junction described in the handoff.
3. Review of the combined diff.
4. Push the branch: GitHub Actions compiles and builds the IPAs. The glass CSS reaches the phone only after the web app is deployed from `main`, because the companion loads the hosted app.
5. Check on the phone: splash colours, glass in light and dark, status pill position, half bubble, Reader copy, each widget size.
