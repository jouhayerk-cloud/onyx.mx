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

/// Floating vertical Liquid Glass hardware & status dock overlaid on the bottom-right edge.
struct OnyxLiquidGlassDock: View {
    private enum DockState: Equatable {
        case hidden
        case collapsed
        case expanded
    }

    @ObservedObject var modelStore: ModelStore
    @ObservedObject var hardwareHub: OnyxHardwareHub
    @State private var dockState: DockState = .collapsed
    @State private var idleTask: Task<Void, Never>?
    @Namespace private var glassNS

    var body: some View {
        if hardwareHub.isDockVisible {
            dockContainer
                .transition(.move(edge: .trailing).combined(with: .opacity))
                .onAppear {
                    scheduleAutoCollapseOrHide()
                }
                .onDisappear {
                    idleTask?.cancel()
                    idleTask = nil
                }
                .onChange(of: dockState) { _, _ in
                    scheduleAutoCollapseOrHide()
                }
                .onChange(of: hardwareHub.activeSheet != nil) { _, _ in
                    scheduleAutoCollapseOrHide()
                }
        }
    }

    @ViewBuilder
    private var dockContainer: some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 8) {
                dockContent
            }
        } else {
            dockContent
        }
    }

    @ViewBuilder
    private var dockContent: some View {
        switch dockState {
        case .expanded:
            expandedDock
                .transition(.scale(scale: 0.92, anchor: .bottomTrailing).combined(with: .opacity))
        case .collapsed:
            collapsedPill
                .onyxDockPillChrome(id: "dock-pill", namespace: glassNS)
                .transition(.scale(scale: 0.92, anchor: .trailing).combined(with: .opacity))
        case .hidden:
            hiddenGrabber
                .transition(.opacity)
        }
    }

    private var expandedDock: some View {
        HStack(alignment: .bottom, spacing: 8) {
            statusReadoutCard
                .onyxDockCardChrome(id: "dock-detail", namespace: glassNS)

            expandedVerticalPill
                .onyxDockPillChrome(id: "dock-pill", namespace: glassNS)
        }
    }

    private var statusReadoutCard: some View {
        VStack(alignment: .leading, spacing: 5) {
            statusSegment(color: statusIndicatorColor(for: modelStore.state), text: embeddingStatusText)
            statusSegment(color: statusIndicatorColor(for: modelStore.chatState), text: chatStatusText)
            statusSegment(color: appleAIStatusColor, text: appleAIStatusText)

            if hasAppGroup {
                statusSegment(color: .green, text: "AppGroup: OK")
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
    }

    private var expandedVerticalPill: some View {
        VStack(spacing: 10) {
            VStack(spacing: 5) {
                statusDot(color: statusIndicatorColor(for: modelStore.state), label: embeddingStatusText)
                statusDot(color: statusIndicatorColor(for: modelStore.chatState), label: chatStatusText)
                statusDot(color: appleAIStatusColor, label: appleAIStatusText)
            }

            Divider()
                .frame(width: 16)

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
                setDockState(.collapsed)
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .frame(width: 30, height: 28)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Collapse Controls")
        }
        .foregroundStyle(.primary)
        .padding(.horizontal, 7)
        .padding(.vertical, 10)
    }

    private var collapsedPill: some View {
        VStack(spacing: 7) {
            statusDot(color: statusIndicatorColor(for: modelStore.state), label: embeddingStatusText)
            statusDot(color: statusIndicatorColor(for: modelStore.chatState), label: chatStatusText)
            statusDot(color: appleAIStatusColor, label: appleAIStatusText)

            Image(systemName: "chevron.left")
                .font(.system(size: 10, weight: .semibold))
                .foregroundStyle(.secondary)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 10)
        .contentShape(Capsule())
        .onTapGesture {
            setDockState(.expanded)
        }
        .gesture(
            DragGesture(minimumDistance: 10)
                .onEnded { value in
                    if value.translation.width < -10 {
                        setDockState(.expanded)
                    }
                }
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Expand Onyx Companion Controls")
        .accessibilityAddTraits(.isButton)
    }

    private var hiddenGrabber: some View {
        ZStack(alignment: .trailing) {
            Color.clear
                .frame(width: 28, height: 54)

            Capsule()
                .fill(aggregateStatusColor.opacity(0.55))
                .frame(width: 5, height: 40)
                .padding(.horizontal, 4)
                .padding(.vertical, 5)
                .onyxDockPillChrome(id: "dock-pill", namespace: glassNS)
        }
        .contentShape(Rectangle())
        .onTapGesture {
            setDockState(.expanded)
        }
        .gesture(
            DragGesture(minimumDistance: 10)
                .onEnded { value in
                    if value.translation.width < -10 {
                        setDockState(.expanded)
                    }
                }
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Show Onyx Companion Controls")
        .accessibilityAddTraits(.isButton)
    }

    @MainActor
    private func setDockState(_ newState: DockState) {
        withAnimation(.spring(response: 0.32, dampingFraction: 0.82)) {
            dockState = newState
        }
    }

    @MainActor
    private func scheduleAutoCollapseOrHide() {
        idleTask?.cancel()
        idleTask = nil

        guard hardwareHub.activeSheet == nil else {
            return
        }

        let nextState: DockState
        switch dockState {
        case .expanded:
            nextState = .collapsed
        case .collapsed:
            nextState = .hidden
        case .hidden:
            return
        }

        idleTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            guard !Task.isCancelled, hardwareHub.activeSheet == nil else {
                return
            }
            withAnimation(.spring(response: 0.32, dampingFraction: 0.82)) {
                dockState = nextState
            }
            if nextState == .collapsed {
                scheduleAutoCollapseOrHide()
            }
        }
    }

    private func statusDot(color: Color, label: String) -> some View {
        Circle()
            .fill(color)
            .frame(width: 7, height: 7)
            .accessibilityLabel(label)
    }

    private func statusSegment(color: Color, text: String) -> some View {
        HStack(spacing: 6) {
            Circle()
                .fill(color)
                .frame(width: 7, height: 7)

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

    private var appleAIStatusColor: Color {
        OnyxAppleModel.isAvailable ? .green : .orange
    }

    private var appleAIStatusText: String {
        OnyxAppleModel.isAvailable ? "Apple AI: Ready" : "Apple AI: Unavailable"
    }

    private var aggregateStatusColor: Color {
        let embedReady = isReady(modelStore.state)
        let chatReady = isReady(modelStore.chatState)
        let appleReady = OnyxAppleModel.isAvailable

        if case .downloading = modelStore.state {
            return .orange
        }
        if case .downloading = modelStore.chatState {
            return .orange
        }
        if embedReady && (chatReady || appleReady) {
            return .green
        }
        if embedReady || chatReady || appleReady {
            return .orange
        }
        return .red
    }

    private func isReady(_ state: ModelStore.State) -> Bool {
        if case .ready = state {
            return true
        }
        return false
    }

    /// The real App Group container, not WidgetSnapshot.folder (that falls back to Application Support).
    private var hasAppGroup: Bool {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: WidgetSnapshot.appGroup) != nil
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

    @ViewBuilder
    func onyxDockCardChrome(id: String, namespace: Namespace.ID) -> some View {
        if #available(iOS 26.0, *) {
            self
                .glassEffect(.regular, in: .rect(cornerRadius: 16))
                .glassEffectID(id, in: namespace)
        } else {
            self
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Color.primary.opacity(0.12), lineWidth: 0.5)
                )
        }
    }
}
