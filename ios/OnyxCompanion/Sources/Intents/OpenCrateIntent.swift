import AppIntents

struct OpenCrateIntent: AppIntent {
    static var title: LocalizedStringResource { "Open Crate" }
    static var description: IntentDescription {
        IntentDescription("Opens a crate in the warehouse view of Onyx Companion.")
    }
    static var openAppWhenRun: Bool { true }

    @Parameter(title: "Crate ID", requestValueDialog: "Which crate ID would you like to open?")
    var crateId: String

    static var parameterSummary: some ParameterSummary {
        Summary("Open crate \(\.$crateId)")
    }

    init() {}

    init(crateId: String) {
        self.crateId = crateId
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        OnyxRouter.shared.open(.crate(id: crateId.trimmingCharacters(in: .whitespacesAndNewlines)))
        return .result()
    }
}
