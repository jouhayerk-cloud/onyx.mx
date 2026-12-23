import AppIntents
import SwiftUI

// Read-only intents that answer from the on-disk snapshots (siri-items.json, cards.json) without opening the app.
// On iOS 26+ `supportedModes = .background`; older iOS already runs `perform()` in the background by default.
// Dialogs and snippets use only whitelisted fields (barcode, shape, description, stone, status, crate, size, vendor code).

private func answer(_ text: String) -> IntentDialog { IntentDialog(stringLiteral: text) }

private func spoken(_ item: ItemEntity) -> String {
    [item.barcode, item.shape, item.shortDescription]
        .filter { !$0.isEmpty }
        .joined(separator: " ")
}

struct LookupItemIntent: AppIntent {
    static var title: LocalizedStringResource { "Look Up Item" }
    static var description: IntentDescription {
        IntentDescription("Reads out what an inventory item is, by its barcode.")
    }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }

    @Parameter(title: "Item")
    var item: ItemEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Look up \(\.$item)")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<ItemEntity> & ProvidesDialog & ShowsSnippetView {
        let asOf = ItemIndexStore.asOf(ItemIndexStore.loadSnapshot().syncedAt)
        let stone = item.stone.isEmpty ? "" : ", \(item.stone)"
        let size = item.size.isEmpty ? "" : ", \(item.size)"
        let text = String(localized: "\(spoken(item))\(stone)\(size). As of \(asOf).")
        return .result(value: item, dialog: answer(text)) {
            ItemAnswerSnippetView(item: item, asOf: asOf)
        }
    }
}

struct ItemStatusIntent: AppIntent {
    static var title: LocalizedStringResource { "Item Status" }
    static var description: IntentDescription {
        IntentDescription("Tells the status and crate of an inventory item.")
    }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }

    @Parameter(title: "Item")
    var item: ItemEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Status of \(\.$item)")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog & ShowsSnippetView {
        let asOf = ItemIndexStore.asOf(ItemIndexStore.loadSnapshot().syncedAt)
        let status = item.status.isEmpty ? String(localized: "without a status") : item.status
        let text = item.crateId.isEmpty
            ? String(localized: "\(item.barcode) is \(status), not in a crate. As of \(asOf).")
            : String(localized: "\(item.barcode) is \(status), in crate \(item.crateId). As of \(asOf).")
        return .result(value: status, dialog: answer(text)) {
            ItemAnswerSnippetView(item: item, asOf: asOf)
        }
    }
}

struct SearchInventoryIntent: AppIntent {
    static var title: LocalizedStringResource { "Search Inventory" }
    static var description: IntentDescription {
        IntentDescription("Searches synced inventory items by barcode, shape, stone, or description.")
    }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }

    @Parameter(title: "Query", requestValueDialog: "What item, stone, or barcode would you like to search for?")
    var query: String

    static var parameterSummary: some ParameterSummary {
        Summary("Search inventory for \(\.$query)")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<[ItemEntity]> & ProvidesDialog & ShowsSnippetView {
        let result = ItemIndexStore.search(query: query, limit: 10)
        let asOf = ItemIndexStore.asOf(result.syncedAt)
        let text: String
        if result.matches.isEmpty {
            text = String(localized: "No items matched \(query). As of \(asOf).")
        } else {
            let preview = result.matches.prefix(3).map(spoken).joined(separator: "; ")
            text = String(localized: "Found \(result.total) items for \(query): \(preview). As of \(asOf).")
        }
        return .result(value: result.matches, dialog: answer(text)) {
            InventoryListSnippetView(
                title: String(localized: "Search: \(query)"),
                items: result.matches,
                totalCount: result.total,
                asOf: asOf
            )
        }
    }
}

struct CountByStatusIntent: AppIntent {
    static var title: LocalizedStringResource { "Count Items" }
    static var description: IntentDescription {
        IntentDescription("Counts inventory items, optionally by status, with an optional split by vendor code.")
    }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }

    @Parameter(title: "Status", description: "For example available or shipped. Leave empty to count everything.")
    var status: String?

    @Parameter(title: "Split by vendor code", default: false)
    var byVendor: Bool

    static var parameterSummary: some ParameterSummary {
        Summary("Count \(\.$status) items") {
            \.$byVendor
        }
    }

    func perform() async throws -> some IntentResult & ReturnsValue<Int> & ProvidesDialog & ShowsSnippetView {
        let snapshot = ItemIndexStore.loadSnapshot()
        let wanted = (status ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let matches = wanted.isEmpty ? snapshot.items : snapshot.items.filter { $0.status.lowercased() == wanted }
        let asOf = ItemIndexStore.asOf(snapshot.syncedAt)

        var text = wanted.isEmpty
            ? String(localized: "\(matches.count) items in total.")
            : String(localized: "\(matches.count) items are \(wanted).")
        var breakdown: [(label: String, count: Int)] = []
        if byVendor && !matches.isEmpty {
            let counts = Dictionary(grouping: matches, by: \.vendorCode).mapValues(\.count)
            breakdown = counts.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }
                .prefix(8)
                .map { (label: $0.key.isEmpty ? "?" : $0.key, count: $0.value) }
            let split = breakdown.map { "\($0.label) \($0.count)" }.joined(separator: ", ")
            text += " " + String(localized: "By vendor code: \(split).")
        }
        text += " " + String(localized: "As of \(asOf).")
        let title = wanted.isEmpty ? String(localized: "Total items") : wanted
        return .result(value: matches.count, dialog: answer(text)) {
            CountSummarySnippetView(title: title, total: matches.count, breakdown: breakdown, asOf: asOf)
        }
    }
}

struct LatestItemsIntent: AppIntent {
    static var title: LocalizedStringResource { "Latest Items" }
    static var description: IntentDescription {
        IntentDescription("Reads out the newest inventory items.")
    }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }

    func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
        let cards = Array(WidgetSnapshot.load().prefix(5))
        let asOf = ItemIndexStore.asOf(ItemIndexStore.loadSnapshot().syncedAt)
        guard !cards.isEmpty else {
            return .result(dialog: answer(String(localized: "There are no recent items yet. Open Onyx Companion to sync."))) {
                LatestCardsSnippetView(cards: [], asOf: asOf)
            }
        }
        let list = cards
            .map { [$0.barcode, $0.shape, $0.desc].filter { !$0.isEmpty }.joined(separator: " ") }
            .joined(separator: "; ")
        return .result(dialog: answer(String(localized: "The newest items: \(list). As of \(asOf)."))) {
            LatestCardsSnippetView(cards: cards, asOf: asOf)
        }
    }
}

struct AskOnyxCloudIntent: AppIntent {
    static var title: LocalizedStringResource { "Ask Onyx" }
    static var description: IntentDescription {
        IntentDescription("Queries live Onyx cloud inventory (search, count, or item details) using your auto-configured connection.")
    }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }

    @Parameter(title: "Question", requestValueDialog: "What would you like to ask Onyx?")
    var query: String

    static var parameterSummary: some ParameterSummary {
        Summary("Ask Onyx \(\.$query)")
    }

    init() {}

    init(query: String) {
        self.query = query
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog & ShowsSnippetView {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()

        let countTriggers = ["count", "how many", "total", "cuántos", "cuantos", "conteo"]
        let isCount = countTriggers.contains { lower.contains($0) }

        let inferredIntent: String
        let resolvedQuery: String
        if isCount {
            inferredIntent = "count"
            resolvedQuery = OnyxSiriCloudStore.language == "es" ? "todos" : "all"
        } else if trimmed.range(of: "^[A-Za-z]{1,4}-?\\d{2,}$", options: .regularExpression) != nil {
            inferredIntent = "item"
            resolvedQuery = trimmed
        } else {
            inferredIntent = "search"
            resolvedQuery = trimmed.isEmpty ? "all" : trimmed
        }

        let reply = await OnyxSiriCloudStore.query(intent: inferredIntent, query: resolvedQuery)
        return .result(value: reply.spokenText, dialog: answer(reply.spokenText)) {
            CloudAnswerSnippetView(title: trimmed, answerText: reply.spokenText, isError: reply.isError)
        }
    }
}
