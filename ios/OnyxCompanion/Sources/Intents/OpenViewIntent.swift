import AppIntents

enum OnyxAppView: String, AppEnum, CaseIterable, Sendable {
    case inventory
    case logistics
    case warehouse
    case finance
    case dashboard

    static var typeDisplayRepresentation: TypeDisplayRepresentation { "View" }

    static var caseDisplayRepresentations: [OnyxAppView: DisplayRepresentation] {
        [
            .inventory: "Inventory",
            .logistics: "Logistics",
            .warehouse: "Warehouse",
            .finance: "Finance",
            .dashboard: "Dashboard"
        ]
    }
}

struct OpenViewIntent: AppIntent {
    static var title: LocalizedStringResource { "Open View" }
    static var description: IntentDescription {
        IntentDescription("Opens a section of Onyx Companion.")
    }
    static var openAppWhenRun: Bool { true }

    @Parameter(title: "View")
    var view: OnyxAppView

    static var parameterSummary: some ParameterSummary {
        Summary("Open \(\.$view)")
    }

    init() {}

    init(view: OnyxAppView) {
        self.view = view
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        OnyxRouter.shared.open(.view(name: view.rawValue))
        return .result()
    }
}
