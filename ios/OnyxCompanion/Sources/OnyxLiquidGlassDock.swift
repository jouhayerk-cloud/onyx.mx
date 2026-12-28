import SwiftUI
import WebKit

/// Receives UI chrome commands from the hosted web app (`onyxChrome` handler).
final class OnyxChromeBridge: NSObject, WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard let body = message.body as? [String: Any],
              let op = body["op"] as? String else {
            return
        }
        let visible = body["visible"] as? Bool
        let theme = body["theme"] as? String
        let style = body["style"] as? String

        Task { @MainActor in
            switch op {
            case "setDockVisible":
                if let visible { OnyxHardwareHub.shared.isDockVisible = visible }
            case "setCameraTriggerVisible":
                if let visible { OnyxHardwareHub.shared.isCameraTriggerVisible = visible }
            case "setTheme":
                // The whole window follows the app's own theme, not the iPhone's: glass controls, status bar and keyboard.
                message.webView?.window?.overrideUserInterfaceStyle = theme == "light" ? .light : .dark
            case "haptic":
                UIImpactFeedbackGenerator(style: style == "medium" ? .medium : .light).impactOccurred()
            default:
                break
            }
        }
    }
}

private func onyxDockExpandSpring(_ reduceMotion: Bool) -> Animation? {
    reduceMotion ? nil : .spring(response: 0.42, dampingFraction: 0.74)
}

private func onyxDockCollapseSpring(_ reduceMotion: Bool) -> Animation? {
    reduceMotion ? nil : .spring(response: 0.30, dampingFraction: 1.0)
}

/// MaterialGlass press treatment: grow slightly on press with an expressive spring, no dull gray flash.
private struct OnyxGlassPressStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(!reduceMotion && configuration.isPressed ? 1.08 : 1.0)
            .animation(
                reduceMotion ? nil : .spring(response: 0.22, dampingFraction: 0.72),
                value: configuration.isPressed
            )
    }
}

// MARK: - Top-Centre Local Model Status Dock

/// Liquid Glass status dots hugging the Dynamic Island; expands down into the readout card.
/// Shows real local runtime state only (omits incompatible oversized .litertlm chat models).
struct OnyxStatusIndicatorDock: View {
    @ObservedObject var modelStore: ModelStore
    @ObservedObject var hardwareHub: OnyxHardwareHub
    @State private var isExpanded = false
    @GestureState private var isPillPressed = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var glassNS

    var body: some View {
        if hardwareHub.isDockVisible {
            dockContainer
                .transition(.move(edge: .top).combined(with: .opacity))
                .onyxAutoCollapse($isExpanded, paused: hardwareHub.activeSheet != nil, reduceMotion: reduceMotion)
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

    private var dockContent: some View {
        VStack(spacing: 0) {
            statusPill

            if isExpanded {
                statusReadoutCard
                    .onyxDockCardChrome(id: "status-detail", namespace: glassNS)
                    .transition(.scale(scale: 0.92, anchor: .top).combined(with: .opacity))
            }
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
            setExpanded(false)
        }
        .simultaneousGesture(
            DragGesture(minimumDistance: 6)
                .onChanged { value in
                    if value.translation.height <= -6 { setExpanded(false) }
                }
        )
    }

    private var statusPill: some View {
        HStack(spacing: 5) {
            statusDot(color: appleAIStatusColor, label: appleAIStatusText)
            statusDot(color: statusIndicatorColor(for: modelStore.state), label: embeddingStatusText)
            if isReady(modelStore.chatState) {
                statusDot(color: .green, label: compatibleSLMSummaryLabel)
            }
        }
        .padding(.horizontal, 8)
        .frame(height: 14)
        .onyxDockPillChrome(id: "status-pill", namespace: glassNS)
        .scaleEffect(!reduceMotion && isPillPressed ? 1.08 : 1.0)
        .animation(
            reduceMotion ? nil : .spring(response: 0.22, dampingFraction: 0.72),
            value: isPillPressed
        )
        // Invisible hit area below the pill, kept short so the web header stays tappable.
        .padding(.horizontal, 12)
        .frame(height: isExpanded ? 20 : 30, alignment: .top)
        .contentShape(Rectangle())
        // Exclusive: a short swipe also counts as a tap, which would toggle the pill straight back.
        .gesture(
            DragGesture(minimumDistance: 6)
                .onChanged { value in
                    if value.translation.height >= 6 {
                        setExpanded(true)
                    } else if value.translation.height <= -6 {
                        setExpanded(false)
                    }
                }
                .exclusively(before: TapGesture().onEnded { setExpanded(!isExpanded) })
        )
        .simultaneousGesture(
            DragGesture(minimumDistance: 0)
                .updating($isPillPressed) { _, state, _ in
                    state = true
                }
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(isExpanded ? "Collapse Local Model Status" : "Expand Local Model Status")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { setExpanded(!isExpanded) }
    }

    private func setExpanded(_ expanded: Bool) {
        withAnimation(expanded ? onyxDockExpandSpring(reduceMotion) : onyxDockCollapseSpring(reduceMotion)) {
            isExpanded = expanded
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

    private func isReady(_ state: ModelStore.State) -> Bool {
        if case .ready = state {
            return true
        }
        return false
    }
}

// MARK: - Bottom-Right Camera & Reader Dock

/// Liquid Glass half bubble peeking from the right edge, mirroring the web sidebar's bubble.
/// Expands with MaterialGlass GlassFabMenu motion: Reader and Camera bead out as separate floating
/// glass capsules while the anchor droplet morphs into an accented circular close button.
struct OnyxCameraDock: View {
    @ObservedObject var hardwareHub: OnyxHardwareHub
    @State private var isExpanded = false
    /// The item open in the web app when the menu was opened; nil hides 3D capture.
    @State private var captureItem: ItemEntity?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var glassNS

    var body: some View {
        if hardwareHub.isDockVisible && hardwareHub.isCameraTriggerVisible {
            dockContainer
                .transition(.move(edge: .trailing).combined(with: .opacity))
                .onyxAutoCollapse($isExpanded, paused: hardwareHub.activeSheet != nil, reduceMotion: reduceMotion)
        }
    }

    @ViewBuilder
    private var dockContainer: some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 10) {
                dockContent
            }
        } else {
            dockContent
        }
    }

    @ViewBuilder
    private var dockContent: some View {
        if isExpanded {
            expandedMenu
                .highPriorityGesture(
                    DragGesture(minimumDistance: 10)
                        .onEnded { value in
                            if value.translation.width > 10 {
                                setExpanded(false)
                            }
                        }
                )
                .padding(.trailing, 8)
        } else {
            collapsedBubble
                .transition(.scale(scale: 0.86, anchor: .bottomTrailing).combined(with: .opacity))
        }
    }

    private var collapsedBubble: some View {
        // 76 pt circle, 28 pt of it past the edge; the icon centres in the visible 48 pt.
        Image(systemName: "camera.fill")
            .font(.system(size: 24, weight: .semibold))
            .foregroundStyle(.primary)
            .offset(x: -14)
            .frame(width: 76, height: 76)
            .onyxDockCircleChrome(id: "camera-fab", namespace: glassNS)
            // 116 wide minus the 28 off-screen leaves an 88x100 hit area.
            .frame(width: 116, height: 100, alignment: .trailing)
            .contentShape(Rectangle())
            .onTapGesture {
                open()
            }
            .simultaneousGesture(
                DragGesture(minimumDistance: 6)
                    .onChanged { value in
                        if value.translation.width <= -6 {
                            open()
                        }
                    }
            )
            .offset(x: 28)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Open Add Item, Camera and Reader")
            .accessibilityAddTraits(.isButton)
    }

    private var expandedMenu: some View {
        VStack(alignment: .trailing, spacing: 10) {
            menuCapsule(
                id: "camera-add",
                icon: "plus",
                title: String(localized: "Add item"),
                accessibilityLabel: String(localized: "Add item"),
                staggerDelay: isExpanded ? (captureItem == nil ? 0.08 : 0.12) : 0
            ) {
                setExpanded(false)
                hardwareHub.openAddItem()
            }

            if let captureItem {
                menuCapsule(
                    id: "camera-scan",
                    icon: "cube.transparent",
                    title: "3D capture",
                    accessibilityLabel: "Open 3D Capture",
                    staggerDelay: isExpanded ? 0.08 : 0
                ) {
                    setExpanded(false)
                    hardwareHub.openCapture(captureItem)
                }
            }

            menuCapsule(
                id: "camera-reader",
                icon: "barcode.viewfinder",
                title: "Reader",
                accessibilityLabel: "Open Barcode and QR Reader",
                staggerDelay: isExpanded ? 0.04 : 0
            ) {
                setExpanded(false)
                hardwareHub.openQuickScan()
            }

            menuCapsule(
                id: "camera-capture",
                icon: "camera.fill",
                title: "Camera",
                accessibilityLabel: "Open Camera",
                staggerDelay: 0
            ) {
                setExpanded(false)
                hardwareHub.openQuickCamera()
            }

            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                setExpanded(false)
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundStyle(.primary)
                    .frame(width: 56, height: 56)
                    .contentShape(Circle())
            }
            .buttonStyle(OnyxGlassPressStyle())
            .onyxDockAccentCircleChrome(id: "camera-fab", namespace: glassNS)
            .accessibilityLabel("Collapse Camera Menu")
        }
        .padding(.bottom, 6)
    }

    private func menuCapsule(
        id: String,
        icon: String,
        title: String,
        accessibilityLabel: String,
        staggerDelay: Double = 0,
        action: @escaping () -> Void
    ) -> some View {
        let baseTransition = AnyTransition.scale(scale: 0.55, anchor: .bottomTrailing).combined(with: .opacity)
        let capsuleTransition: AnyTransition = (!reduceMotion && staggerDelay > 0)
            ? baseTransition.animation(onyxDockExpandSpring(false)?.delay(staggerDelay))
            : baseTransition

        return Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.system(size: 18, weight: .semibold))
                Text(title)
                    .font(.system(size: 15, weight: .semibold))
            }
            .foregroundStyle(.primary)
            .padding(.horizontal, 18)
            .frame(height: 52)
            .contentShape(Capsule())
        }
        .buttonStyle(OnyxGlassPressStyle())
        .onyxDockPillChrome(id: id, namespace: glassNS)
        .transition(capsuleTransition)
        .accessibilityLabel(accessibilityLabel)
    }

    private func open() {
        guard !isExpanded else { return }
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        let id = OnyxScreenContext.shared.activeItemId
        captureItem = id == nil ? nil : ItemIndexStore.load().first { $0.id == id && OnyxCaptureFolder(tag: $0.barcode) != nil }
        setExpanded(true)
    }

    private func setExpanded(_ expanded: Bool) {
        withAnimation(expanded ? onyxDockExpandSpring(reduceMotion) : onyxDockCollapseSpring(reduceMotion)) {
            isExpanded = expanded
        }
    }
}

// MARK: - Shared Liquid Glass Chrome

private extension View {
    /// Collapses an expanded dock after 4 s; the timer pauses while a sheet is up.
    func onyxAutoCollapse(_ isExpanded: Binding<Bool>, paused: Bool, reduceMotion: Bool) -> some View {
        task(id: [isExpanded.wrappedValue, paused]) {
            guard isExpanded.wrappedValue, !paused else { return }
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled else { return }
            withAnimation(onyxDockCollapseSpring(reduceMotion)) {
                isExpanded.wrappedValue = false
            }
        }
    }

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
    func onyxDockAccentCircleChrome(id: String, namespace: Namespace.ID) -> some View {
        if #available(iOS 26.0, *) {
            self
                .glassEffect(.regular.tint(Color.accentColor.opacity(0.28)).interactive(), in: .circle)
                .glassEffectID(id, in: namespace)
        } else {
            self
                .background(.ultraThinMaterial, in: Circle())
                .background(Color.accentColor.opacity(0.18), in: Circle())
                .overlay(
                    Circle()
                        .strokeBorder(Color.accentColor.opacity(0.42), lineWidth: 0.75)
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
