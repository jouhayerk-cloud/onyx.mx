import AppIntents
import Foundation

/// On-disk JSON store for inventory items indexed for Siri and Spotlight.
enum ItemIndexStore {
    /// What the page last pushed: the items plus the time of that push (ISO 8601), for "as of" dialogs.
    struct Snapshot: Codable {
        var syncedAt: String?
        var items: [ItemEntity]
    }

    private static var indexFile: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("OnyxCompanion", isDirectory: true)
            .appendingPathComponent("siri-items.json")
    }

    static func loadSnapshot() -> Snapshot {
        guard let url = indexFile,
              let data = try? Data(contentsOf: url),
              let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data) else {
            return Snapshot(syncedAt: nil, items: [])
        }
        return snapshot
    }

    static func load() -> [ItemEntity] { loadSnapshot().items }

    static func save(_ snapshot: Snapshot) {
        guard let url = indexFile else { return }
        let fm = FileManager.default
        try? fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard let data = try? JSONEncoder().encode(snapshot) else { return }
        try? data.write(to: url, options: .atomic)
    }

    static func clear() {
        if let url = indexFile { try? FileManager.default.removeItem(at: url) }
    }

    /// Lowercased with spaces and dashes removed, so a spoken "A B 12-3" matches "AB123".
    static func compact(_ value: String) -> String {
        value.lowercased().filter { !$0.isWhitespace && $0 != "-" }
    }

    /// "as of <time>" text for dialogs.
    static func asOf(_ syncedAt: String?) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let raw = syncedAt, let date = formatter.date(from: raw) else {
            return String(localized: "an unknown time")
        }
        return date.formatted(date: .abbreviated, time: .shortened)
    }
}

/// Spotlight-indexed representation of an inventory item (no cost or financial fields).
struct ItemEntity: AppEntity, Codable, Identifiable, Hashable, Sendable {
    static var typeDisplayRepresentation: TypeDisplayRepresentation { "Inventory Item" }
    static var defaultQuery: ItemEntityQuery { ItemEntityQuery() }

    /// `inventory:<row>` or `production:<row>`.
    let id: String
    let barcode: String
    let shape: String
    let shortDescription: String
    let stone: String
    let status: String
    let crateId: String
    let size: String
    let vendorCode: String
    let book: String

    var displayRepresentation: DisplayRepresentation {
        let titleText = [barcode, shape, shortDescription]
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: " ")
        let resolvedTitle = titleText.isEmpty ? id : titleText
        let trimmedStone = stone.trimmingCharacters(in: .whitespacesAndNewlines)

        if trimmedStone.isEmpty {
            return DisplayRepresentation(title: "\(resolvedTitle)")
        }
        return DisplayRepresentation(title: "\(resolvedTitle)", subtitle: "\(trimmedStone)")
    }
}

#if compiler(>=6.0)
@available(iOS 18.0, *)
extension ItemEntity: IndexedEntity {}
#endif

struct ItemEntityQuery: EntityStringQuery {
    func entities(for identifiers: [ItemEntity.ID]) async throws -> [ItemEntity] {
        let wanted = Set(identifiers)
        return ItemIndexStore.load().filter { wanted.contains($0.id) }
    }

    func entities(matching string: String) async throws -> [ItemEntity] {
        let items = ItemIndexStore.load()
        let trimmed = string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return Array(items.prefix(20))
        }

        let compactQuery = ItemIndexStore.compact(trimmed)
        var exactBarcode: [ItemEntity] = []
        var prefixOrSubBarcode: [ItemEntity] = []
        var textMatches: [ItemEntity] = []

        for item in items {
            let compactCode = ItemIndexStore.compact(item.barcode)
            if !compactQuery.isEmpty && compactCode == compactQuery {
                exactBarcode.append(item)
            } else if !compactQuery.isEmpty && compactCode.contains(compactQuery) {
                prefixOrSubBarcode.append(item)
            } else if item.shape.localizedCaseInsensitiveContains(trimmed)
                || item.shortDescription.localizedCaseInsensitiveContains(trimmed)
                || item.stone.localizedCaseInsensitiveContains(trimmed)
                || item.id.localizedCaseInsensitiveContains(trimmed) {
                textMatches.append(item)
            }
        }

        return Array((exactBarcode + prefixOrSubBarcode + textMatches).prefix(50))
    }

    func suggestedEntities() async throws -> [ItemEntity] {
        Array(ItemIndexStore.load().prefix(20))
    }
}
