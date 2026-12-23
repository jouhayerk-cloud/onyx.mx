#if SIRI_TOOLS
import AppIntents
import SwiftUI

// iOS 27.3+ Siri AI Developer Preview tool intents (`@AppIntent(.tool)`).
// Read-only against on-disk snapshots (`siri-items.json`, `cards.json`) except OpenOnyxDestinationToolIntent.
// Strictly whitelisted fields only — never expose prices, costs, or vendor full names.

private func toolAnswer(_ text: String) -> IntentDialog {
    IntentDialog(stringLiteral: text)
}

private func toolSpoken(_ item: ItemEntity) -> String {
    [item.barcode, item.shape, item.shortDescription]
        .filter { !$0.isEmpty }
        .joined(separator: " ")
}

@available(iOS 27.3, *)
@AppIntent(.tool)
struct SearchInventoryToolIntent: AppIntent {
    static var title: LocalizedStringResource { "Search Onyx Inventory" }
    static var description: IntentDescription {
        IntentDescription("Searches synced Onyx inventory items by barcode, shape, stone, status, or vendor code.")
    }

    @Parameter(title: "Query", description: "Optional text query such as barcode, description, crate, or book.")
    var query: String?

    @Parameter(title: "Status", description: "Optional status filter such as available or shipped.")
    var status: String?

    @Parameter(title: "Stone", description: "Optional stone or material name.")
    var stone: String?

    @Parameter(title: "Shape", description: "Optional shape filter.")
    var shape: String?

    @Parameter(title: "Vendor Code", description: "Optional short vendor code prefix, never a full name.")
    var vendorCode: String?

    func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
        let result = ItemIndexStore.search(
            query: query,
            status: status,
            stone: stone,
            shape: shape,
            vendorCode: vendorCode,
            limit: 10
        )
        let asOf = ItemIndexStore.asOf(result.syncedAt)
        let label = [query, shape, stone, status, vendorCode]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: " ")
        let title = label.isEmpty ? String(localized: "Inventory results") : String(localized: "Search: \(label)")

        let dialogText: String
        if result.matches.isEmpty {
            dialogText = label.isEmpty
                ? String(localized: "There are no indexed items yet. Open Onyx Companion to sync.")
                : String(localized: "No items matched \(label). As of \(asOf).")
        } else {
            let preview = result.matches.prefix(3).map(toolSpoken).joined(separator: "; ")
            dialogText = String(localized: "Found \(result.total) items: \(preview). As of \(asOf).")
        }

        return .result(dialog: toolAnswer(dialogText)) {
            InventoryListSnippetView(
                title: title,
                items: result.matches,
                totalCount: result.total,
                asOf: asOf
            )
        }
    }
}

@available(iOS 27.3, *)
@AppIntent(.tool)
struct LookupItemToolIntent: AppIntent {
    static var title: LocalizedStringResource { "Look Up Onyx Item" }
    static var description: IntentDescription {
        IntentDescription("Looks up a single Onyx inventory item by barcode or item ID.")
    }

    @Parameter(title: "Barcode or Item Query", description: "Barcode, item ID, or short name of the piece.")
    var barcodeOrQuery: String

    func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
        let match = ItemIndexStore.findBestMatch(for: barcodeOrQuery)
        let asOf = ItemIndexStore.asOf(match.syncedAt)

        guard let item = match.item else {
            return .result(dialog: toolAnswer(String(localized: "No items matched \(barcodeOrQuery). As of \(asOf)."))) {
                InventoryListSnippetView(
                    title: String(localized: "Search: \(barcodeOrQuery)"),
                    items: [],
                    totalCount: 0,
                    asOf: asOf
                )
            }
        }

        let stone = item.stone.isEmpty ? "" : ", \(item.stone)"
        let size = item.size.isEmpty ? "" : ", \(item.size)"
        let text = String(localized: "\(toolSpoken(item))\(stone)\(size). As of \(asOf).")
        return .result(dialog: toolAnswer(text)) {
            ItemAnswerSnippetView(item: item, asOf: asOf)
        }
    }
}

@available(iOS 27.3, *)
@AppIntent(.tool)
struct ItemStatusToolIntent: AppIntent {
    static var title: LocalizedStringResource { "Check Onyx Item Status" }
    static var description: IntentDescription {
        IntentDescription("Checks the status and crate location of an Onyx inventory item.")
    }

    @Parameter(title: "Barcode or Item Query", description: "Barcode, item ID, or short name of the piece.")
    var barcodeOrQuery: String

    func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
        let match = ItemIndexStore.findBestMatch(for: barcodeOrQuery)
        let asOf = ItemIndexStore.asOf(match.syncedAt)

        guard let item = match.item else {
            return .result(dialog: toolAnswer(String(localized: "No items matched \(barcodeOrQuery). As of \(asOf)."))) {
                InventoryListSnippetView(
                    title: String(localized: "Search: \(barcodeOrQuery)"),
                    items: [],
                    totalCount: 0,
                    asOf: asOf
                )
            }
        }

        let status = item.status.isEmpty ? String(localized: "without a status") : item.status
        let text = item.crateId.isEmpty
            ? String(localized: "\(item.barcode) is \(status), not in a crate. As of \(asOf).")
            : String(localized: "\(item.barcode) is \(status), in crate \(item.crateId). As of \(asOf).")
        return .result(dialog: toolAnswer(text)) {
            ItemAnswerSnippetView(item: item, asOf: asOf)
        }
    }
}

@available(iOS 27.3, *)
@AppIntent(.tool)
struct CountInventoryToolIntent: AppIntent {
    static var title: LocalizedStringResource { "Count Onyx Inventory" }
    static var description: IntentDescription {
        IntentDescription("Counts Onyx inventory items with optional status, shape, stone, or vendor code filters.")
    }

    @Parameter(title: "Status", description: "Optional status filter such as available or shipped.")
    var status: String?

    @Parameter(title: "Shape", description: "Optional shape filter.")
    var shape: String?

    @Parameter(title: "Stone", description: "Optional stone or material filter.")
    var stone: String?

    @Parameter(title: "Vendor Code", description: "Optional short vendor code filter.")
    var vendorCode: String?

    @Parameter(title: "Split by vendor code", default: false)
    var byVendor: Bool

    func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
        let result = ItemIndexStore.search(
            query: nil,
            status: status,
            stone: stone,
            shape: shape,
            vendorCode: vendorCode,
            limit: Int.max
        )
        let asOf = ItemIndexStore.asOf(result.syncedAt)
        let filterLabel = [status, shape, stone, vendorCode]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: " · ")

        var text = filterLabel.isEmpty
            ? String(localized: "\(result.total) items in total.")
            : String(localized: "\(result.total) items matched \(filterLabel).")
        var breakdown: [(label: String, count: Int)] = []
        if byVendor && !result.matches.isEmpty {
            let counts = Dictionary(grouping: result.matches, by: \.vendorCode).mapValues(\.count)
            breakdown = counts.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }
                .prefix(8)
                .map { (label: $0.key.isEmpty ? "?" : $0.key, count: $0.value) }
            let split = breakdown.map { "\($0.label) \($0.count)" }.joined(separator: ", ")
            text += " " + String(localized: "By vendor code: \(split).")
        }
        text += " " + String(localized: "As of \(asOf).")

        let title = filterLabel.isEmpty ? String(localized: "Total items") : filterLabel
        return .result(dialog: toolAnswer(text)) {
            CountSummarySnippetView(title: title, total: result.total, breakdown: breakdown, asOf: asOf)
        }
    }
}

@available(iOS 27.3, *)
@AppIntent(.tool)
struct LatestItemsToolIntent: AppIntent {
    static var title: LocalizedStringResource { "Latest Onyx Items" }
    static var description: IntentDescription {
        IntentDescription("Shows the newest inventory items synced in Onyx Companion.")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
        let cards = Array(WidgetSnapshot.load().prefix(5))
        let asOf = ItemIndexStore.asOf(ItemIndexStore.loadSnapshot().syncedAt)
        guard !cards.isEmpty else {
            return .result(dialog: toolAnswer(String(localized: "There are no recent items yet. Open Onyx Companion to sync."))) {
                LatestCardsSnippetView(cards: [], asOf: asOf)
            }
        }
        let list = cards
            .map { [$0.barcode, $0.shape, $0.desc].filter { !$0.isEmpty }.joined(separator: " ") }
            .joined(separator: "; ")
        return .result(dialog: toolAnswer(String(localized: "The newest items: \(list). As of \(asOf)."))) {
            LatestCardsSnippetView(cards: cards, asOf: asOf)
        }
    }
}

@available(iOS 27.3, *)
@AppIntent(.tool)
struct OpenOnyxDestinationToolIntent: AppIntent {
    static var title: LocalizedStringResource { "Open in Onyx" }
    static var description: IntentDescription {
        IntentDescription("Opens an inventory item, crate, or section inside Onyx Companion.")
    }
    static var openAppWhenRun: Bool { true }

    @Parameter(title: "View", description: "Optional app section to open.")
    var view: OnyxAppView?

    @Parameter(title: "Barcode or Item ID", description: "Optional item barcode or id to open directly.")
    var barcodeOrItemId: String?

    @Parameter(title: "Crate ID", description: "Optional crate id to open in the warehouse view.")
    var crateId: String?

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        if let rawItem = barcodeOrItemId?.trimmingCharacters(in: .whitespacesAndNewlines), !rawItem.isEmpty {
            let resolvedId = ItemIndexStore.findBestMatch(for: rawItem).item?.id ?? rawItem
            OnyxRouter.shared.open(.item(id: resolvedId))
            return .result(dialog: toolAnswer(String(localized: "Opening item \(rawItem).")))
        }
        if let rawCrate = crateId?.trimmingCharacters(in: .whitespacesAndNewlines), !rawCrate.isEmpty {
            OnyxRouter.shared.open(.crate(id: rawCrate))
            return .result(dialog: toolAnswer(String(localized: "Opening crate \(rawCrate).")))
        }
        let targetView = view ?? .inventory
        OnyxRouter.shared.open(.view(name: targetView.rawValue))
        return .result(dialog: toolAnswer(String(localized: "Opening \(targetView.rawValue) in Onyx Companion.")))
    }
}

@available(iOS 27.3, *)
@AppIntent(.tool)
struct AskOnyxCloudToolIntent: AppIntent {
    static var title: LocalizedStringResource { "Ask Onyx Cloud" }
    static var description: IntentDescription {
        IntentDescription("Queries live Onyx cloud inventory directly (search, count, or item) using your auto-configured connection.")
    }

    @Parameter(title: "Intent Kind", description: "One of: search, count, or item. Defaults to search.")
    var intentKind: String?

    @Parameter(title: "Query", description: "Search term, item code/barcode, or 'all' for counts.")
    var query: String

    func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
        let rawKind = (intentKind ?? "search").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let allowed = Set(["search", "count", "item"])
        let kind = allowed.contains(rawKind) ? rawKind : "search"
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedQuery = kind == "count" && trimmed.isEmpty
            ? (OnyxSiriCloudStore.language == "es" ? "todos" : "all")
            : trimmed

        let reply = await OnyxSiriCloudStore.query(intent: kind, query: resolvedQuery)
        return .result(dialog: toolAnswer(reply.spokenText)) {
            CloudAnswerSnippetView(
                title: trimmed.isEmpty ? "Onyx Cloud" : trimmed,
                answerText: reply.spokenText,
                isError: reply.isError
            )
        }
    }
}
#endif
