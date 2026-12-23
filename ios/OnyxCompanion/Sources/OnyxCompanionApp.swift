import AppIntents
import SwiftUI

@main
struct OnyxCompanionApp: App {
    @StateObject private var modelStore = ModelStore.shared

    init() {
        OnyxShortcuts.updateAppShortcutParameters()
    }

    var body: some Scene {
        WindowGroup {
            OnyxMainView(modelStore: modelStore)
                .onOpenURL { url in
                    handleOpenURL(url)
                }
        }
    }

    private func handleOpenURL(_ url: URL) {
        guard url.scheme?.lowercased() == "onyxcompanion",
              url.pathComponents.count == 2,
              url.pathComponents[0] == "/" else {
            return
        }
        let raw = url.pathComponents[1]
        let id = raw.removingPercentEncoding ?? raw
        guard !id.isEmpty else { return }

        let route: OnyxRouter.Route
        switch url.host?.lowercased() {
        case "item", "tag":
            route = .item(id: id)
        case "crate":
            route = .crate(id: id)
        default:
            return
        }

        Task { @MainActor in
            OnyxRouter.shared.open(route)
        }
    }
}

struct OnyxMainView: View {
    @ObservedObject var modelStore: ModelStore
    @ObservedObject private var screenContext = OnyxScreenContext.shared
    @ObservedObject private var hardwareHub = OnyxHardwareHub.shared
    @State private var showBootSplash = true

    var body: some View {
        // True edge-to-edge: the webview ignores every safe area (including the home indicator
        // strip), with status indicators at bottom-left and camera/reader at bottom-right.
        ZStack {
            WebContainer(modelStore: modelStore)
                .ignoresSafeArea()

            if !showBootSplash {
                OnyxStatusIndicatorDock(modelStore: modelStore, hardwareHub: hardwareHub)
                    .padding(.leading, 8)
                    .padding(.bottom, 18)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)

                OnyxCameraDock(hardwareHub: hardwareHub)
                    .padding(.trailing, 8)
                    .padding(.bottom, 18)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
            }

            if showBootSplash {
                OnyxBootSplashView(isPageLoaded: hardwareHub.isInitialPageLoaded) {
                    showBootSplash = false
                }
                .zIndex(10)
            }
        }
        .fullScreenCover(item: $hardwareHub.activeSheet) { sheet in
            switch sheet {
            case .scanner(let req):
                OnyxScannerSheet(request: req) {
                    hardwareHub.activeSheet = nil
                }
            case .camera(let req):
                OnyxCameraSheet(request: req) {
                    hardwareHub.activeSheet = nil
                }
            }
        }
        .sheet(isPresented: $hardwareHub.showShortcutsSheet) {
            OnyxShortcutsSheet()
        }
        .userActivity("com.onyx.companion.view-item", element: screenContext.activeItemId) { itemId, activity in
            activity.title = "Viewing Onyx Item"
            activity.isEligibleForSearch = true
            #if compiler(>=6.0)
            if #available(iOS 18.2, *) {
                activity.appEntityIdentifier = EntityIdentifier(for: ItemEntity.self, identifier: itemId)
            }
            #endif
        }
        .onAppear {
            modelStore.refresh()
            OnyxShortcuts.updateAppShortcutParameters()
        }
    }
}
