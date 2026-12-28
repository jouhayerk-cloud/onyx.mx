import AppIntents

/// Opens the native Add Item sheet: Siri, Spotlight, the Action button or a Home Screen shortcut.
struct AddItemIntent: AppIntent {
    static var title: LocalizedStringResource { "Add Item" }
    static var description: IntentDescription {
        IntentDescription("Opens the form for a new inventory item in Onyx Companion.")
    }
    static var openAppWhenRun: Bool { true }

    @MainActor
    func perform() async throws -> some IntentResult {
        OnyxHardwareHub.shared.openAddItem()
        return .result()
    }
}
