import SwiftUI
import WebKit

/// Receives UI chrome commands from the hosted web app (`onyxChrome` handler).
final class OnyxChromeBridge: NSObject, WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard let body = message.body as? [String: Any],
              let op = body["op"] as? String,
              op == "setDockVisible",
              let visible = body["visible"] as? Bool else {
            return
        }

        Task { @MainActor in
            OnyxHardwareHub.shared.isDockVisible = visible
        }
    }
}

/// Floating Liquid Glass hardware & status dock overlaid at the bottom of the companion app.
struct OnyxLiquidGlassDock: View {
    @ObservedObject var modelStore: ModelStore
    @ObservedObject var hardwareHub: OnyxHardwareHub
    @State private var isExpanded = false
    /// Bumped on every expand, so only the latest expand's timer collapses the status row.
    @State private var expandToken = 0
    @Namespace private var glassNS

    var body: some View {
        if hardwareHub.isDockVisible {
            dockContainer
                .transition(.move(edge: .bottom).combined(with: .opacity))
        }
    }

    @ViewBuilder
    private var dockContainer: some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 10) {
                dockStack
            }
        } else {
            dockStack
        }
    }

    private var dockStack: some View {
        VStack(spacing: 10) {
            if isExpanded {
                detailPill
                    .onyxDockPillChrome(id: "dock-detail", namespace: glassNS)
                    .transition(.scale(scale: 0.92, anchor: .bottom).combined(with: .opacity))
            }

            mainPill
                .onyxDockPillChrome(id: "dock-pill", namespace: glassNS)
        }
    }

    private var detailPill: some View {
        HStack(spacing: 10) {
            statusSegment(color: statusIndicatorColor(for: modelStore.state), text: embeddingStatusText)

            Divider()
                .frame(height: 12)

            statusSegment(color: statusIndicatorColor(for: modelStore.chatState), text: chatStatusText)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
    }

    private var mainPill: some View {
        HStack(spacing: 12) {
            HStack(spacing: 6) {
                statusDot(color: statusIndicatorColor(for: modelStore.state), label: embeddingStatusText)
                statusDot(color: statusIndicatorColor(for: modelStore.chatState), label: chatStatusText)
            }

            Divider()
                .frame(height: 16)

            Button {
                hardwareHub.openQuickScan()
            } label: {
                Image(systemName: "barcode.viewfinder")
                    .font(.system(size: 16, weight: .semibold))
                    .frame(width: 30, height: 30)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Quick Scan Barcode")

            Button {
                hardwareHub.openQuickCamera()
            } label: {
                Image(systemName: "camera")
                    .font(.system(size: 16, weight: .semibold))
                    .frame(width: 30, height: 30)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Quick Capture Photo")

            Button {
                setExpanded(!isExpanded)
            } label: {
                Image(systemName: isExpanded ? "chevron.down" : "chevron.up")
                    .font(.system(size: 13, weight: .semibold))
                    .frame(width: 28, height: 30)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(isExpanded ? "Collapse Status" : "Expand Status")
        }
        .foregroundStyle(.primary)
        .padding(.horizontal, 14)
        .padding(.vertical, 7)
    }

    /// The status row hides itself 4 s after opening.
    private func setExpanded(_ expanded: Bool) {
        withAnimation(.spring(response: 0.32, dampingFraction: 0.82)) {
            isExpanded = expanded
        }
        guard expanded else { return }
        expandToken += 1
        let token = expandToken
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            if token == expandToken && isExpanded { setExpanded(false) }
        }
    }

    private func statusDot(color: Color, label: String) -> some View {
        Circle()
            .fill(color)
            .frame(width: 8, height: 8)
            .accessibilityLabel(label)
    }

    private func statusSegment(color: Color, text: String) -> some View {
        HStack(spacing: 6) {
            Circle()
                .fill(color)
                .frame(width: 8, height: 8)

            Text(text)
                .font(.system(size: 11, weight: .medium, design: .monospaced))
                .foregroundStyle(.secondary)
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

private extension View {
    @ViewBuilder
    func onyxDockPillChrome(id: String, namespace: Namespace.ID) -> some View {
        if #available(iOS 26.0, *) {
            self
                .glassEffect(.regular.interactive(), in: .capsule)
                .glassEffectID(id, in: namespace)
        } else {
            self
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(
                    Capsule()
                        .strokeBorder(Color.primary.opacity(0.12), lineWidth: 0.5)
                )
        }
    }
}
