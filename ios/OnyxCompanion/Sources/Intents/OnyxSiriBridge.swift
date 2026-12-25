import AppIntents
import CoreSpotlight
import Foundation
import WebKit
import WidgetKit

/// Receives inventory item summaries and cloud Siri auto-config commands from the web app (`onyxSiri` handler).
final class OnyxSiriBridge: NSObject, WKScriptMessageHandlerWithReply {
    private var task: Task<Void, Never>?

    private struct IncomingItem: Decodable {
        let id: String?
        let barcode: String?
        let shape: String?
        let shortDescription: String?
        let stone: String?
        let status: String?
        let crateId: String?
        let size: String?
        let vendorCode: String?
        let book: String?
    }

    /// Named Spotlight index for inventory entities (dropped on sign-out without touching other content).
    private static let spotlightIndex = CSSearchableIndex(name: "OnyxItems")

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @Sendable (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any],
              let op = body["op"] as? String else {
            replyHandler(nil, "Invalid message format: expected JSON dictionary with 'op'")
            return
        }

        switch op {
        case "status":
            let payload: [String: Any] = [
                "ok": true,
                "cloudConfigured": OnyxSiriCloudStore.isConfigured,
                "endpoint": OnyxSiriCloudStore.endpoint,
                "indexedCount": ItemIndexStore.load().count,
                "widgetCount": WidgetSnapshot.load().count,
                "hasAppGroup": WidgetSnapshot.hasAppGroup
            ]
            replyHandler(payload, nil)
            return

        case "configureCloud":
            guard let token = body["token"] as? String else {
                replyHandler(["ok": false, "cloudConfigured": OnyxSiriCloudStore.isConfigured], "Missing 'token'")
                return
            }
            let endpoint = body["endpoint"] as? String
            let lang = body["lang"] as? String
            let saved = OnyxSiriCloudStore.save(token: token, endpoint: endpoint, language: lang)
            #if compiler(>=6.0)
            if saved, #available(iOS 18.0, *) {
                OnyxShortcuts.updateAppShortcutParameters()
            }
            #endif
            replyHandler(["ok": saved, "cloudConfigured": OnyxSiriCloudStore.isConfigured], nil)
            return

        case "clearCloud":
            OnyxSiriCloudStore.clear()
            replyHandler(["ok": true, "cloudConfigured": false], nil)
            return

        case "openShortcuts":
            Task { @MainActor in
                OnyxHardwareHub.shared.showShortcutsSheet = true
            }
            replyHandler(["ok": true], nil)
            return

        case "current":
            let raw = (body["itemId"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            Task { @MainActor in
                OnyxScreenContext.shared.activeItemId = raw.isEmpty ? nil : raw
            }
            replyHandler(["ok": true], nil)
            return

        case "clear":
            OnyxSiriCloudStore.clear()
            task?.cancel()
            task = Task.detached(priority: .utility) {
                await Self.wipe()
            }
            replyHandler(["ok": true], nil)
            return

        case "index":
            guard let rawItems = body["items"] as? [Any],
                  JSONSerialization.isValidJSONObject(rawItems),
                  let data = try? JSONSerialization.data(withJSONObject: rawItems),
                  let decoded = try? JSONDecoder().decode([IncomingItem].self, from: data) else {
                replyHandler(["ok": false], "Invalid 'items' array")
                return
            }

            var seenIds = Set<String>()
            let entities: [ItemEntity] = decoded.compactMap { item in
                let id = (item.id ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !id.isEmpty, seenIds.insert(id).inserted else { return nil }
                return ItemEntity(
                    id: id,
                    barcode: (item.barcode ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                    shape: (item.shape ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                    shortDescription: (item.shortDescription ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                    stone: (item.stone ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                    status: (item.status ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                    crateId: (item.crateId ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                    size: (item.size ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                    vendorCode: (item.vendorCode ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                    book: (item.book ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                )
            }
            let syncedAt = body["syncedAt"] as? String

            task?.cancel()
            task = Task.detached(priority: .utility) {
                await Self.persistAndIndex(entities, syncedAt: syncedAt)
            }
            replyHandler(["ok": true, "queued": entities.count], nil)
            return

        default:
            replyHandler(nil, "Unsupported onyxSiri op '\(op)'")
        }
    }

    /// Sign-out: delete the index file, the Spotlight entities, the widget cache, and cloud Siri token.
    private static func wipe() async {
        let previousIds = ItemIndexStore.load().map(\.id)
        ItemIndexStore.clear()
        WidgetSnapshot.clear()
        WidgetCenter.shared.reloadTimelines(ofKind: WidgetSnapshot.widgetKind)
        #if compiler(>=6.0)
        if #available(iOS 18.0, *) {
            if !previousIds.isEmpty {
                try? await spotlightIndex.deleteAppEntities(identifiedBy: previousIds, ofType: ItemEntity.self)
            }
            try? await spotlightIndex.deleteAllSearchableItems()
        }
        #endif
        await MainActor.run { OnyxHardwareHub.shared.notifySyncUpdated() }
    }

    private static func persistAndIndex(_ entities: [ItemEntity], syncedAt: String?) async {
        guard !Task.isCancelled else { return }
        let previousIds = Set(ItemIndexStore.load().map(\.id))
        ItemIndexStore.save(.init(syncedAt: syncedAt, items: entities))

        #if compiler(>=6.0)
        if #available(iOS 18.0, *) {
            guard !Task.isCancelled else { return }
            // One-off: entities indexed in the default index before the named index existed.
            if !UserDefaults.standard.bool(forKey: "siriIndexNamed1") {
                try? await CSSearchableIndex.default().deleteAllSearchableItems()
                UserDefaults.standard.set(true, forKey: "siriIndexNamed1")
            }
            let currentIds = Set(entities.map(\.id))
            let removedIds = Array(previousIds.subtracting(currentIds))
            if !removedIds.isEmpty {
                try? await spotlightIndex.deleteAppEntities(
                    identifiedBy: removedIds,
                    ofType: ItemEntity.self
                )
            }
            if !entities.isEmpty {
                try? await spotlightIndex.indexAppEntities(entities)
            }
            // Phrases with an item parameter only match entities Siri has been told about.
            OnyxShortcuts.updateAppShortcutParameters()
        }
        #endif
        await MainActor.run { OnyxHardwareHub.shared.notifySyncUpdated() }
    }
}
