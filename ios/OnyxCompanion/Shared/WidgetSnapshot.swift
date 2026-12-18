import Foundation

/// One inventory card, as the web app sends it (src/lib/companionWidget.ts).
struct WidgetCard: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let barcode: String
    let vendorColor: String
    let shape: String
    let desc: String
    let stone: String
    let size: String
    let imageUrl: String?
}

/// The newest items, shared between the app and the widget through the App Group container.
enum WidgetSnapshot {
    static let appGroup = "group.com.onyx.companion"
    static let widgetKind = "OnyxLatestItems"

    /// The App Group container, or Application Support when a free-ID sideload stripped the group.
    static var folder: URL? {
        let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        return base?.appendingPathComponent("LatestItems", isDirectory: true)
    }

    /// Sign-out: delete the cards and thumbnails.
    static func clear() {
        if let folder { try? FileManager.default.removeItem(at: folder) }
    }

    static var cardsFile: URL? { folder?.appendingPathComponent("cards.json") }

    static func imageFile(for id: String) -> URL? {
        // ids are row ids; keep only file-safe characters
        let safe = id.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
        return folder?.appendingPathComponent("\(safe).jpg")
    }

    static func load() -> [WidgetCard] {
        guard let url = cardsFile, let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([WidgetCard].self, from: data)) ?? []
    }
}
