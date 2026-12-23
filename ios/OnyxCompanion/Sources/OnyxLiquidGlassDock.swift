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

private enum OnyxDockState: Equatable {
    case hidden
    case collapsed
    case expanded
}

// MARK: - Bottom-Left Local Model Status Dock

/// Collapsible Liquid Glass status indicator dock anchored to the bottom-left edge.
/// Shows real local runtime state only (omits incompatible oversized .litertlm chat models).
struct OnyxStatusIndicatorDock: View {
    @ObservedObject var modelStore: ModelStore
    @ObservedObject var hardwareHub: OnyxHardwareHub
    @State private var dockState: OnyxDockState = .collapsed
    @State private var idleTask: Task<Void, Never>?
    @Namespace private var glassNS

    var body: some View {
        if hardwareHub.isDockVisible {
            dockContainer
                .transition(.move(edge: .leading).combined(with: .opacity))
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
                .transition(.scale(scale: 0.92, anchor: .bottomLeading).combined(with: .opacity))
        case .collapsed:
            collapsedPill
                .onyxDockPillChrome(id: "status-pill", namespace: glassNS)
                .transition(.scale(scale: 0.92, anchor: .leading).combined(with: .opacity))
        case .hidden:
            hiddenGrabber
                .transition(.opacity)
        }
    }

    private var expandedDock: some View {
        HStack(alignment: .bottom, spacing: 8) {
            expandedVerticalPill
                .onyxDockPillChrome(id: "status-pill", namespace: glassNS)

            statusReadoutCard
                .onyxDockCardChrome(id: "status-detail", namespace: glassNS)
        }
    }

    private var statusReadoutCard: some View {
        VStack(alignment: .leading, spacing: 5) {
            statusSegment(color: appleAIStatusColor, text: appleAIStatusText)
            statusSegment(color: statusIndicatorColor(for: modelStore.state), text: embeddingStatusText)

            if case .ready(let url) = modelStore.chatState {
                statusSegment(color: .green, text: compatibleSLMStatusText(for: url))
            }

            if WidgetSnapshot.hasAppGroup {
                statusSegment(color: .green, text: "Widget: Synced")
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .onTapGesture {
            setDockState(.collapsed)
        }
    }

    private var expandedVerticalPill: some View {
        VStack(spacing: 8) {
            statusDot(color: appleAIStatusColor, label: appleAIStatusText)
            statusDot(color: statusIndicatorColor(for: modelStore.state), label: embeddingStatusText)
            if isReady(modelStore.chatState) {
                statusDot(color: .green, label: compatibleSLMSummaryLabel)
            }

            Button {
                setDockState(.collapsed)
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 12, weight: .semibold))
                    .frame(width: 24, height: 24)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Collapse Status Indicators")
        }
        .foregroundStyle(.primary)
        .padding(.horizontal, 7)
        .padding(.vertical, 9)
    }

    private var collapsedPill: some View {
        VStack(spacing: 6) {
            statusDot(color: appleAIStatusColor, label: appleAIStatusText)
            statusDot(color: statusIndicatorColor(for: modelStore.state), label: embeddingStatusText)
            if isReady(modelStore.chatState) {
                statusDot(color: .green, label: compatibleSLMSummaryLabel)
            }

            Image(systemName: "chevron.right")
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
                    if value.translation.width > 10 {
                        setDockState(.expanded)
                    }
                }
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Expand Local Model Status")
        .accessibilityAddTraits(.isButton)
    }

    private var hiddenGrabber: some View {
        ZStack(alignment: .leading) {
            Color.clear
                .frame(width: 28, height: 52)

            Capsule()
                .fill(aggregateStatusColor.opacity(0.65))
                .frame(width: 5, height: 38)
                .padding(.horizontal, 4)
                .padding(.vertical, 5)
                .onyxDockPillChrome(id: "status-pill", namespace: glassNS)
        }
        .contentShape(Rectangle())
        .onTapGesture {
            setDockState(.expanded)
        }
        .gesture(
            DragGesture(minimumDistance: 10)
                .onEnded { value in
                    if value.translation.width > 10 {
                        setDockState(.expanded)
                    }
                }
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Show Local Model Status")
        .accessibilityAddTraits(.isButton)
    }

    @MainActor
    private func setDockState(_ newState: OnyxDockState) {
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

        let nextState: OnyxDockState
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
        if OnyxAppleModel.isAvailable {
            return "Apple AI: Ready"
        }
        let reason = OnyxAppleModel.unavailableReason() ?? "Unavailable"
        let lower = reason.lowercased()
        if lower.contains("disabled") { return "Apple AI: Disabled" }
        if lower.contains("downloading") || lower.contains("not ready") { return "Apple AI: Downloading" }
        if lower.contains("not eligible") { return "Apple AI: Unsupported" }
        if lower.contains("ios 26") { return "Apple AI: iOS 26+" }
        return "Apple AI: Off"
    }

    private var embeddingStatusText: String {
        switch modelStore.state {
        case .ready(let url):
            if let mb = modelStore.fileSizeMB(for: url) {
                return "Embed: Ready (\(mb) MB)"
            }
            return "Embed: Ready"
        case .downloading(let progress):
            return "Embed: \(Int(progress * 100))%"
        case .missing:
            return "Embed: Missing"
        }
    }

    private var compatibleSLMSummaryLabel: String {
        if case .ready(let url) = modelStore.chatState {
            return compatibleSLMStatusText(for: url)
        }
        return "SLM: None"
    }

    private func compatibleSLMStatusText(for url: URL) -> String {
        let base = url.deletingPathExtension().lastPathComponent
        let shortName = base.count > 18 ? String(base.prefix(15)) + "…" : base
        if let mb = modelStore.fileSizeMB(for: url) {
            return "SLM: \(shortName) (\(mb) MB)"
        }
        return "SLM: \(shortName)"
    }

    private var aggregateStatusColor: Color {
        let embedReady = isReady(modelStore.state)
        let chatReady = isReady(modelStore.chatState) || OnyxAppleModel.isAvailable

        if case .downloading = modelStore.state {
            return .orange
        }
        if embedReady && chatReady {
            return .green
        }
        if embedReady || chatReady {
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
}

// MARK: - Bottom-Right Camera & Reader Dock

/// Collapsible Liquid Glass camera trigger anchored to the bottom-right edge.
/// Expands to reveal both Barcode/QR Reader and Camera capture buttons.
struct OnyxCameraDock: View {
    @ObservedObject var hardwareHub: OnyxHardwareHub
    @State private var dockState: OnyxDockState = .collapsed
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
            expandedMenu
                .onyxDockCardChrome(id: "camera-pill", namespace: glassNS)
                .transition(.scale(scale: 0.9, anchor: .bottomTrailing).combined(with: .opacity))
        case .collapsed:
            collapsedCameraButton
                .onyxDockCircleChrome(id: "camera-pill", namespace: glassNS)
                .transition(.scale(scale: 0.9, anchor: .bottomTrailing).combined(with: .opacity))
        case .hidden:
            hiddenGrabber
                .transition(.opacity)
        }
    }

    private var collapsedCameraButton: some View {
        Button {
            setDockState(.expanded)
        } label: {
            Image(systemName: "camera.fill")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(.primary)
                .frame(width: 40, height: 40)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .gesture(
            DragGesture(minimumDistance: 10)
                .onEnded { value in
                    if value.translation.width < -10 {
                        setDockState(.expanded)
                    }
                }
        )
        .accessibilityLabel("Open Camera and Reader")
    }

    private var expandedMenu: some View {
        VStack(spacing: 6) {
            Button {
                setDockState(.collapsed)
                hardwareHub.openQuickScan()
            } label: {
                VStack(spacing: 3) {
                    Image(systemName: "barcode.viewfinder")
                        .font(.system(size: 17, weight: .semibold))
                    Text("Reader")
                        .font(.system(size: 10, weight: .medium))
                }
                .foregroundStyle(.primary)
                .frame(width: 50, height: 44)
                .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Open Barcode and QR Reader")

            Divider()
                .frame(width: 28)

            Button {
                setDockState(.collapsed)
                hardwareHub.openQuickCamera()
            } label: {
                VStack(spacing: 3) {
                    Image(systemName: "camera.fill")
                        .font(.system(size: 16, weight: .semibold))
                    Text("Camera")
                        .font(.system(size: 10, weight: .medium))
                }
                .foregroundStyle(.primary)
                .frame(width: 50, height: 44)
                .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Open Camera")

            Button {
                setDockState(.collapsed)
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .frame(width: 44, height: 22)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Collapse Camera Menu")
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 8)
    }

    private var hiddenGrabber: some View {
        ZStack(alignment: .trailing) {
            Color.clear
                .frame(width: 28, height: 52)

            Capsule()
                .fill(Color.primary.opacity(0.45))
                .frame(width: 5, height: 38)
                .padding(.horizontal, 4)
                .padding(.vertical, 5)
                .onyxDockPillChrome(id: "camera-pill", namespace: glassNS)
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
        .accessibilityLabel("Show Camera and Reader")
        .accessibilityAddTraits(.isButton)
    }

    @MainActor
    private func setDockState(_ newState: OnyxDockState) {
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

        let delayNs: UInt64
        let nextState: OnyxDockState
        switch dockState {
        case .expanded:
            delayNs = 4_000_000_000
            nextState = .collapsed
        case .collapsed:
            delayNs = 6_000_000_000
            nextState = .hidden
        case .hidden:
            return
        }

        idleTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: delayNs)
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
}

// MARK: - Shared Liquid Glass Chrome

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
    func onyxDockCircleChrome(id: String, namespace: Namespace.ID) -> some View {
        if #available(iOS 26.0, *) {
            self
                .glassEffect(.regular.interactive(), in: .circle)
                .glassEffectID(id, in: namespace)
        } else {
            self
                .background(.ultraThinMaterial, in: Circle())
                .overlay(
                    Circle()
                        .strokeBorder(Color.primary.opacity(0.14), lineWidth: 0.5)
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
