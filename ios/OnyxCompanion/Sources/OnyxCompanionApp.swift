import AppIntents
import SwiftUI

@main
struct OnyxCompanionApp: App {
    @StateObject private var modelStore = ModelStore.shared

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
              url.host?.lowercased() == "item",
              url.pathComponents.count == 2,
              url.pathComponents[0] == "/" else {
            return
        }
        let id = url.pathComponents[1]
        guard !id.isEmpty else { return }
        Task { @MainActor in
            OnyxRouter.shared.open(.item(id: id))
        }
    }
}

struct OnyxMainView: View {
    @ObservedObject var modelStore: ModelStore
    @ObservedObject private var screenContext = OnyxScreenContext.shared

    var body: some View {
        // True edge-to-edge: the webview ignores every safe area (including the home indicator
        // strip), and the status line floats over it as an overlay that also ignores safe areas, so
        // neither view leaves the system a gap to pad with a bare background. The status line keeps
        // its own bottom padding so its text/dots clear the home indicator without reserving space.
        ZStack(alignment: .bottom) {
            WebContainer(modelStore: modelStore)
                .ignoresSafeArea()

            statusLine
                .ignoresSafeArea(edges: .bottom)
        }
        .userActivity("com.onyx.companion.view-item", element: screenContext.activeItemId) { itemId, activity in
            activity.title = "Viewing Onyx Item"
            activity.isEligibleForSearch = true
            #if compiler(>=6.0)
            if #available(iOS 18.0, *) {
                activity.appEntityIdentifier = EntityIdentifier(for: ItemEntity.self, identifier: itemId)
            }
            #endif
        }
        .onAppear {
            modelStore.refresh()
        }
    }

    @ViewBuilder
    private var statusLine: some View {
        HStack(spacing: 12) {
            statusSegment(color: statusIndicatorColor(for: modelStore.state), text: embeddingStatusText)

            Divider()
                .frame(height: 12)

            statusSegment(color: statusIndicatorColor(for: modelStore.chatState), text: chatStatusText)

            Divider()
                .frame(height: 12)

            if WidgetSnapshot.folder != nil {
                statusSegment(color: .green, text: "AppGroup: OK")
            } else {
                statusSegment(color: .red, text: "Widget: no App Group")
            }

            Spacer()
        }
        .padding(.horizontal, 12)
        .padding(.top, 6)
        // extra bottom padding, not safe-area inset: the background must still reach the true edge
        // (fullscreen), only the text/dots need to clear the home indicator's swipe strip
        .padding(.bottom, 6 + 20)
        .background(Color(UIColor.systemBackground).opacity(0.95))
    }

    private func statusSegment(color: Color, text: String) -> some View {
        HStack(spacing: 6) {
            Circle()
                .fill(color)
                .frame(width: 8, height: 8)

            Text(text)
                .font(.system(size: 11, weight: .medium, design: .monospaced))
                .foregroundColor(.secondary)
                .lineLimit(1)
        }
    }

    private func statusIndicatorColor(for state: ModelStore.State) -> Color {
        switch state {
        case .ready:
            return .green
        case .downloading:
            return .orange
        case .missing:
            return .red
        }
    }

    private var embeddingStatusText: String {
        switch modelStore.state {
        case .ready(let url):
            return "Embed: \(url.lastPathComponent)"
        case .downloading(let progress):
            let pct = Int(progress * 100)
            return "Embed: \(pct)%"
        case .missing:
            return "Embed: Missing"
        }
    }

    private var chatStatusText: String {
        switch modelStore.chatState {
        case .ready(let url):
            return "Chat: \(url.lastPathComponent)"
        case .downloading(let progress):
            let pct = Int(progress * 100)
            return "Chat: \(pct)%"
        case .missing:
            return "Chat: Missing"
        }
    }
}
