import UIKit
import WebKit
import WidgetKit

/// Receives the newest inventory items from the web app (`onyxWidget` handler), saves them with small
/// thumbnails in the App Group container, and reloads the Home Screen widget.
final class OnyxWidgetBridge: NSObject, WKScriptMessageHandler {
    private var task: Task<Void, Never>?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Untrusted input from the page: decode strictly, drop anything malformed.
        guard let body = message.body as? [String: Any],
              let items = body["items"] as? [Any],
              JSONSerialization.isValidJSONObject(items),
              let data = try? JSONSerialization.data(withJSONObject: items),
              let cards = try? JSONDecoder().decode([WidgetCard].self, from: data)
        else { return }

        task?.cancel()
        task = Task.detached(priority: .utility) {
            await Self.save(Array(cards.prefix(24)))
        }
    }

    private static func save(_ cards: [WidgetCard]) async {
        guard let folder = WidgetSnapshot.folder, let cardsFile = WidgetSnapshot.cardsFile else { return }
        let fm = FileManager.default
        try? fm.createDirectory(at: folder, withIntermediateDirectories: true)

        for card in cards {
            // shortcut: a thumbnail is fetched once per item id, so a replaced photo shows only after the item leaves the list; key by image URL if that matters.
            guard !Task.isCancelled,
                  let file = WidgetSnapshot.imageFile(for: card.id),
                  !fm.fileExists(atPath: file.path),
                  let raw = card.imageUrl, let url = URL(string: raw), url.scheme == "https",
                  let reply = try? await URLSession.shared.data(from: url),
                  let image = UIImage(data: reply.0)
            else { continue }
            // Widgets have a small memory budget: store a ~300 px JPEG, never the original.
            let scale = min(1, 300 / max(image.size.width, image.size.height, 1))
            let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
            guard let jpeg = image.preparingThumbnail(of: size)?.jpegData(compressionQuality: 0.8) else { continue }
            try? jpeg.write(to: file, options: .atomic)
        }
        guard !Task.isCancelled, let json = try? JSONEncoder().encode(cards) else { return }
        try? json.write(to: cardsFile, options: .atomic)

        // Drop thumbnails of items that left the list.
        let keep = Set(cards.compactMap { WidgetSnapshot.imageFile(for: $0.id)?.lastPathComponent })
        for name in (try? fm.contentsOfDirectory(atPath: folder.path)) ?? [] where name.hasSuffix(".jpg") && !keep.contains(name) {
            try? fm.removeItem(at: folder.appendingPathComponent(name))
        }
        WidgetCenter.shared.reloadTimelines(ofKind: WidgetSnapshot.widgetKind)
        await MainActor.run { OnyxHardwareHub.shared.notifySyncUpdated() }
    }
}
