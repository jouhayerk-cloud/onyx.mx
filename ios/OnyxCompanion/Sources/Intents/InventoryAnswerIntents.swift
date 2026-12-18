import AppIntents

// Read-only intents that answer from the on-disk snapshots (siri-items.json, cards.json) without opening the app.
// On iOS 26+ `supportedModes = .background`; older iOS already runs `perform()` in the background by default.
// Dialogs speak only whitelisted fields (barcode, shape, description, stone, status, crate, size, vendor code).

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

    func perform() async throws -> some IntentResult & ReturnsValue<ItemEntity> & ProvidesDialog {
        let asOf = ItemIndexStore.asOf(ItemIndexStore.loadSnapshot().syncedAt)
        let stone = item.stone.isEmpty ? "" : ", \(item.stone)"
        let size = item.size.isEmpty ? "" : ", \(item.size)"
        let text = String(localized: "\(spoken(item))\(stone)\(size). As of \(asOf).")
        return .result(value: item, dialog: answer(text))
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

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let asOf = ItemIndexStore.asOf(ItemIndexStore.loadSnapshot().syncedAt)
        let status = item.status.isEmpty ? String(localized: "without a status") : item.status
        let text = item.crateId.isEmpty
            ? String(localized: "\(item.barcode) is \(status), not in a crate. As of \(asOf).")
            : String(localized: "\(item.barcode) is \(status), in crate \(item.crateId). As of \(asOf).")
        return .result(value: status, dialog: answer(text))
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

    func perform() async throws -> some IntentResult & ReturnsValue<Int> & ProvidesDialog {
        let snapshot = ItemIndexStore.loadSnapshot()
        let wanted = (status ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let matches = wanted.isEmpty ? snapshot.items : snapshot.items.filter { $0.status.lowercased() == wanted }
        let asOf = ItemIndexStore.asOf(snapshot.syncedAt)

        var text = wanted.isEmpty
            ? String(localized: "\(matches.count) items in total.")
            : String(localized: "\(matches.count) items are \(wanted).")
        if byVendor && !matches.isEmpty {
            let counts = Dictionary(grouping: matches, by: \.vendorCode).mapValues(\.count)
            let split = counts.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }
                .prefix(8)
                .map { "\($0.key.isEmpty ? "?" : $0.key) \($0.value)" }
                .joined(separator: ", ")
            text += " " + String(localized: "By vendor code: \(split).")
        }
        text += " " + String(localized: "As of \(asOf).")
        return .result(value: matches.count, dialog: answer(text))
    }
}

struct LatestItemsIntent: AppIntent {
    static var title: LocalizedStringResource { "Latest Items" }
    static var description: IntentDescription {
        IntentDescription("Reads out the newest inventory items.")
    }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let cards = WidgetSnapshot.load().prefix(5)
        guard !cards.isEmpty else {
            return .result(dialog: answer(String(localized: "There are no recent items yet. Open Onyx Companion to sync.")))
        }
        let list = cards
            .map { [$0.barcode, $0.shape, $0.desc].filter { !$0.isEmpty }.joined(separator: " ") }
            .joined(separator: "; ")
        let asOf = ItemIndexStore.asOf(ItemIndexStore.loadSnapshot().syncedAt)
        return .result(dialog: answer(String(localized: "The newest items: \(list). As of \(asOf).")))
    }
}
