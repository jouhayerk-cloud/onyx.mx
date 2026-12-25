import ImageIO
import UIKit
import WebKit
import WidgetKit

/// Receives the newest inventory items from the web app (`onyxWidget` handler), persists `cards.json`
/// immediately before replying, and fetches compact thumbnails in the background.
final class OnyxWidgetBridge: NSObject, WKScriptMessageHandlerWithReply {
    private var thumbnailTask: Task<Void, Never>?
    /// Shared with OnyxSiriBridge, so a sign-out wipe always runs after the saves that came before it.
    static let diskQueue = DispatchQueue(label: "com.onyx.snapshot.disk")

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 20
        return URLSession(configuration: config)
    }()

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @Sendable (Any?, String?) -> Void
    ) {
        // Untrusted input from the page: decode strictly, drop anything malformed.
        guard let body = message.body as? [String: Any],
              let items = body["items"] as? [Any],
              JSONSerialization.isValidJSONObject(items),
              let data = try? JSONSerialization.data(withJSONObject: items),
              let decoded = try? JSONDecoder().decode([WidgetCard].self, from: data)
        else {
            replyHandler(["ok": false, "error": "Invalid widget items payload"], nil)
            return
        }

        let cards = Array(decoded.prefix(24))
        Self.diskQueue.async { [weak self] in
            let saved = Self.persistCards(cards)
            WidgetCenter.shared.reloadTimelines(ofKind: WidgetSnapshot.widgetKind)
            // WebKit's reply handler may only be called on the main thread.
            Task { @MainActor [weak self] in
                OnyxHardwareHub.shared.notifySyncUpdated()
                replyHandler(["ok": saved > 0 || cards.isEmpty, "saved": saved], nil)
                guard let self else { return }
                self.thumbnailTask?.cancel()
                self.thumbnailTask = Task.detached(priority: .utility) {
                    await Self.syncThumbnails(for: cards)
                }
            }
        }
    }

    private static func persistCards(_ cards: [WidgetCard]) -> Int {
        guard let folder = WidgetSnapshot.folder, let cardsFile = WidgetSnapshot.cardsFile else {
            return 0
        }
        let fm = FileManager.default
        do {
            try fm.createDirectory(at: folder, withIntermediateDirectories: true)
            let json = try JSONEncoder().encode(cards)
            try json.write(to: cardsFile, options: .atomic)
            return cards.count
        } catch {
            return 0
        }
    }

    private static func makeThumbnailJPEG(from data: Data, maxPixelSize: CGFloat = 280) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            return nil
        }
        return UIImage(cgImage: cgImage).jpegData(compressionQuality: 0.78)
    }

    private static func syncThumbnails(for cards: [WidgetCard]) async {
        guard let folder = WidgetSnapshot.folder else { return }
        let fm = FileManager.default
        // persistCards made the folder. Do not make it here: after a sign-out wipe the late photos must have nowhere to go.
        var wroteAny = false
        for start in stride(from: 0, to: cards.count, by: 3) {
            guard !Task.isCancelled else { return }
            let slice = cards[start..<min(start + 3, cards.count)]
            let batchWrote = await withTaskGroup(of: Bool.self) { group -> Bool in
                for card in slice {
                    group.addTask {
                        // shortcut: a thumbnail is fetched once per item id, so a replaced photo shows only after the item leaves the list; key by image URL if that matters.
                        guard !Task.isCancelled,
                              let file = WidgetSnapshot.imageFile(for: card.id),
                              !FileManager.default.fileExists(atPath: file.path),
                              let raw = card.imageUrl,
                              let url = URL(string: raw),
                              url.scheme?.lowercased() == "https",
                              let (imgData, _) = try? await Self.session.data(from: url),
                              let jpeg = Self.makeThumbnailJPEG(from: imgData, maxPixelSize: 280)
                        else { return false }
                        do {
                            try jpeg.write(to: file, options: .atomic)
                            return true
                        } catch {
                            return false
                        }
                    }
                }
                var anySaved = false
                for await saved in group where saved {
                    anySaved = true
                }
                return anySaved
            }
            if batchWrote {
                wroteAny = true
            }
        }

        guard !Task.isCancelled else { return }
        // Drop thumbnails of items that left the list.
        let keep = Set(cards.compactMap { WidgetSnapshot.imageFile(for: $0.id)?.lastPathComponent })
        for name in (try? fm.contentsOfDirectory(atPath: folder.path)) ?? [] where name.hasSuffix(".jpg") && !keep.contains(name) {
            try? fm.removeItem(at: folder.appendingPathComponent(name))
        }
        if wroteAny {
            WidgetCenter.shared.reloadTimelines(ofKind: WidgetSnapshot.widgetKind)
        }
    }
}
