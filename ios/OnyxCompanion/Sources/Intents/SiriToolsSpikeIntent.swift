#if SIRI_TOOLS
import AppIntents

/// Minimal read-only tool intent spike gated behind `SIRI_TOOLS` for iOS 27.3+ SDK verification.
@available(iOS 27.3, *)
@AppIntent(.tool)
struct SiriToolsSpikeIntent: AppIntent {
    static var title: LocalizedStringResource { "Inventory Summary" }
    static var description: IntentDescription {
        IntentDescription("Checks how many items are indexed in Onyx Companion.")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let count = ItemIndexStore.load().count
        return .result(dialog: "Onyx has \(count) items indexed.")
    }
}
#endif
