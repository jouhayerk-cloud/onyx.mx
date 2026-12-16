import AppIntents

struct OpenItemIntent: OpenIntent {
    static var title: LocalizedStringResource { "Open Item" }
    static var description: IntentDescription {
        IntentDescription("Opens an inventory item in Onyx Companion.")
    }
    static var openAppWhenRun: Bool { true }

    @Parameter(title: "Item")
    var target: ItemEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Open \(\.$target)")
    }

    init() {}

    init(target: ItemEntity) {
        self.target = target
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        OnyxRouter.shared.open(.item(id: target.id))
        return .result()
    }
}
