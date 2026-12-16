import AppIntents
import CoreSpotlight
import Foundation
import WebKit

/// Receives inventory item summaries from the web app (`onyxSiri` handler), saves them to Application
/// Support, and updates the Core Spotlight entity index when available.
final class OnyxSiriBridge: NSObject, WKScriptMessageHandler {
    private var task: Task<Void, Never>?

    private struct IncomingItem: Decodable {
        let id: String?
        let barcode: String?
        let shape: String?
        let shortDescription: String?
        let stone: String?
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let op = body["op"] as? String
        else { return }

        if op == "current" {
            let raw = (body["itemId"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            Task { @MainActor in
                OnyxScreenContext.shared.activeItemId = raw.isEmpty ? nil : raw
            }
            return
        }

        guard op == "index",
              let rawItems = body["items"] as? [Any],
              JSONSerialization.isValidJSONObject(rawItems),
              let data = try? JSONSerialization.data(withJSONObject: rawItems),
              let decoded = try? JSONDecoder().decode([IncomingItem].self, from: data)
        else { return }

        var seenIds = Set<String>()
        let entities: [ItemEntity] = decoded.compactMap { item in
            let id = (item.id ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !id.isEmpty, seenIds.insert(id).inserted else { return nil }
            return ItemEntity(
                id: id,
                barcode: (item.barcode ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                shape: (item.shape ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                shortDescription: (item.shortDescription ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                stone: (item.stone ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            )
        }

        task?.cancel()
        task = Task.detached(priority: .utility) {
            await Self.persistAndIndex(entities)
        }
    }

    private static func persistAndIndex(_ entities: [ItemEntity]) async {
        guard !Task.isCancelled else { return }
        let previousIds = Set(ItemIndexStore.load().map(\.id))
        ItemIndexStore.save(entities)

        #if compiler(>=6.0)
        if #available(iOS 18.0, *) {
            guard !Task.isCancelled else { return }
            let currentIds = Set(entities.map(\.id))
            let removedIds = Array(previousIds.subtracting(currentIds))
            if !removedIds.isEmpty {
                try? await CSSearchableIndex.default().deleteAppEntities(
                    identifiedBy: removedIds,
                    ofType: ItemEntity.self
                )
            }
            if !entities.isEmpty {
                try? await CSSearchableIndex.default().indexAppEntities(entities)
            }
            // Phrases with an item parameter only match entities Siri has been told about.
            OnyxShortcuts.updateAppShortcutParameters()
        }
        #endif
    }
}
