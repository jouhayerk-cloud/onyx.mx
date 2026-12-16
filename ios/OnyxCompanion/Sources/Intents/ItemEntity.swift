import AppIntents
import Foundation

/// On-disk JSON store for inventory items indexed for Siri and Spotlight.
enum ItemIndexStore {
    private static var indexFile: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("OnyxCompanion", isDirectory: true)
            .appendingPathComponent("siri-items.json")
    }

    static func load() -> [ItemEntity] {
        guard let url = indexFile,
              let data = try? Data(contentsOf: url),
              let items = try? JSONDecoder().decode([ItemEntity].self, from: data) else {
            return []
        }
        return items
    }

    static func save(_ items: [ItemEntity]) {
        guard let url = indexFile else { return }
        let fm = FileManager.default
        try? fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard let data = try? JSONEncoder().encode(items) else { return }
        try? data.write(to: url, options: .atomic)
    }
}

/// Spotlight-indexed representation of an inventory item (no cost or financial fields).
struct ItemEntity: AppEntity, Codable, Identifiable, Hashable, Sendable {
    static var typeDisplayRepresentation: TypeDisplayRepresentation { "Inventory Item" }
    static var defaultQuery: ItemEntityQuery { ItemEntityQuery() }

    let id: String
    let barcode: String
    let shape: String
    let shortDescription: String
    let stone: String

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

        let compactQuery = Self.compact(trimmed)
        var exactBarcode: [ItemEntity] = []
        var prefixOrSubBarcode: [ItemEntity] = []
        var textMatches: [ItemEntity] = []

        for item in items {
            let compactCode = Self.compact(item.barcode)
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

    private static func compact(_ value: String) -> String {
        value.lowercased().filter { !$0.isWhitespace && $0 != "-" }
    }
}
