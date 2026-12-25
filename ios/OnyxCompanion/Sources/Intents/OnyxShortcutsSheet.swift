import AppIntents
import SwiftUI

/// Native sheet exposing Apple's official `ShortcutsLink` and `SiriTipView` so users
/// can open and use all auto-installed Onyx shortcuts with zero copy-pasting.
struct OnyxShortcutsSheet: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject private var hardwareHub = OnyxHardwareHub.shared

    @State private var indexedCount = ItemIndexStore.load().count
    @State private var widgetCount = WidgetSnapshot.load().count
    @State private var cloudConfigured = OnyxSiriCloudStore.isConfigured
    @State private var requestedAutoSync = false

    private let shortcutsList: [(icon: String, title: String, phrase: String)] = [
        ("waveform.and.magnifyingglass", "Ask Onyx", "Ask Onyx Companion"),
        ("text.magnifyingglass", "Search Inventory", "Search inventory in Onyx Companion"),
        ("number", "Count Items", "Count items in Onyx Companion"),
        ("clock", "Latest Items", "What is new in Onyx Companion"),
        ("magnifyingglass", "Look Up Item", "Look up [item] in Onyx Companion"),
        ("checkmark.seal", "Item Status", "Status of [item] in Onyx Companion"),
        ("cube.box", "Open Item", "Open [item] in Onyx Companion"),
        ("shippingbox", "Open Crate", "Open crate in Onyx Companion"),
        ("square.grid.2x2", "Open View", "Open [view] in Onyx Companion")
    ]

    var body: some View {
        NavigationStack {
            List {
                Section("Ready to use") {
                    LabeledContent("Siri & Spotlight index", value: "\(indexedCount) items")
                    LabeledContent("Home Screen Widget", value: "\(widgetCount) cards")
                    LabeledContent("Cloud Shortcuts", value: cloudConfigured ? "Auto-configured" : "Not linked")
                    Button {
                        hardwareHub.requestNativeSync()
                    } label: {
                        Label("Sync Inventory Now", systemImage: "arrow.triangle.2.circlepath")
                            .font(.subheadline.weight(.medium))
                    }
                }

                Section {
                    VStack(spacing: 12) {
                        ShortcutsLink()
                            .shortcutsLinkStyle(.dark)
                            .frame(maxWidth: .infinity)

                        SiriTipView(intent: AskOnyxCloudIntent())
                            .siriTipViewStyle(.dark)
                    }
                    .padding(.vertical, 6)
                } header: {
                    Text("One-tap Shortcuts")
                } footer: {
                    Text("All 9 Onyx shortcuts are auto-installed by iOS. Tap the button above to view, pin, or edit them in Apple Shortcuts — no copy-pasting required.")
                }

                Section("Included Shortcuts") {
                    ForEach(shortcutsList, id: \.title) { entry in
                        HStack(spacing: 12) {
                            Image(systemName: entry.icon)
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(.tint)
                                .frame(width: 24)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(entry.title)
                                    .font(.subheadline.weight(.semibold))
                                Text("\"\(entry.phrase)\"")
                                    .font(.caption.monospaced())
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                }
            }
            .navigationTitle("Onyx Shortcuts")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                        .fontWeight(.semibold)
                }
            }
        }
        .preferredColorScheme(.dark)
        .onAppear {
            refreshStatus()
            if !requestedAutoSync && (indexedCount == 0 || widgetCount == 0) {
                requestedAutoSync = true
                hardwareHub.requestNativeSync()
            }
        }
        .onChange(of: hardwareHub.syncRevision) { _, _ in
            refreshStatus()
        }
    }

    private func refreshStatus() {
        indexedCount = ItemIndexStore.load().count
        widgetCount = WidgetSnapshot.load().count
        cloudConfigured = OnyxSiriCloudStore.isConfigured
        #if compiler(>=6.0)
        if #available(iOS 18.0, *) {
            OnyxShortcuts.updateAppShortcutParameters()
        }
        #endif
    }
}
