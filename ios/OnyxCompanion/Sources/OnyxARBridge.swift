import ARKit
import CryptoKit
import Foundation
import QuickLook
import UIKit
import WebKit

/// Bridges `window.webkit.messageHandlers.onyxAR.postMessage(...)` to AR Quick Look.
///
/// Ops:
/// - `preview` `{ url?, tag?, name?, scriptUrl?, version?, title?, canonicalUrl?, models? }` -> `{ ok: true }` once Quick Look is on screen.
///   `url` is an https `.usdz` (Google Drive file links are rewritten to the direct download host).
///   Without `url`, the model of `tag` (and optional variant `name`) comes from the private Drive folder through the Apps Script at `scriptUrl`.
///   Passing `models: [[String: Any]]` loads multiple models into a single Quick Look carousel.
///   Each file is cached in `Caches/onyx-ar/<sha256 of source and version>.usdz`, so each version downloads once.
/// - `isSupported` -> `{ supported }` (ARKit world tracking)
///
/// Quick Look ignores transmission and emissiveIntensity; the usdz must be baked for it upstream.
final class OnyxARBridge: NSObject, WKScriptMessageHandlerWithReply, QLPreviewControllerDataSource {
    static let handlerName = "onyxAR"

    private var items: [ARQuickLookPreviewItem] = []

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @Sendable (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else {
            replyHandler(["error": "Invalid message format: expected JSON dictionary with 'op'"], nil)
            return
        }

        switch op {
        case "isSupported":
            replyHandler(["supported": ARWorldTrackingConfiguration.isSupported], nil)
        case "preview":
            Task { @MainActor in
                do {
                    try await self.preview(body)
                    replyHandler(["ok": true], nil)
                } catch {
                    replyHandler(["error": error.localizedDescription], nil)
                }
            }
        default:
            replyHandler(["error": BridgeError.unknownOp(op).localizedDescription], nil)
        }
    }

    // MARK: - Preview

    @MainActor
    private func preview(_ body: [String: Any]) async throws {
        let defaultScript = (body["scriptUrl"] as? String).flatMap(URL.init(string:))
        let canonicalURL: URL? = {
            guard let canonical = body["canonicalUrl"] as? String,
                  let url = URL(string: canonical),
                  url.scheme == "https" else { return nil }
            return url
        }()

        let entries: [[String: Any]]
        if let rawModels = body["models"] as? [[String: Any]] {
            guard !rawModels.isEmpty else {
                throw BridgeError.invalidPayload("preview 'models' array must not be empty")
            }
            entries = rawModels
        } else {
            entries = [body]
        }

        var previewItems: [ARQuickLookPreviewItem] = []
        previewItems.reserveCapacity(entries.count)

        for entry in entries {
            let file = try await resolveFile(entry: entry, defaultScript: defaultScript)
            let previewItem = ARQuickLookPreviewItem(fileAt: file)
            previewItem.allowsContentScaling = true
            let entryCanonical = (entry["canonicalUrl"] as? String).flatMap(URL.init(string:))
            if let entryCanonical = entryCanonical, entryCanonical.scheme == "https" {
                previewItem.canonicalWebPageURL = entryCanonical
            } else if let canonicalURL = canonicalURL {
                previewItem.canonicalWebPageURL = canonicalURL
            }
            previewItems.append(previewItem)
        }

        items = previewItems

        guard let presenter = Self.topViewController() else {
            throw BridgeError.engineFailed("No view controller available to present AR Quick Look")
        }
        let controller = QLPreviewController()
        controller.dataSource = self
        presenter.present(controller, animated: true)
    }

    @MainActor
    private func resolveFile(entry: [String: Any], defaultScript: URL?) async throws -> URL {
        let version = entry["version"] as? String ?? ""
        if let urlString = entry["url"] as? String, let remote = Self.directURL(urlString) {
            return try await cachedFile(key: remote.absoluteString + version) { try await Self.download(remote) }
        }
        let script = (entry["scriptUrl"] as? String).flatMap(URL.init(string:)) ?? defaultScript
        if let tag = entry["tag"] as? String, !tag.isEmpty,
           let script = script,
           script.scheme == "https", script.host == "script.google.com" {
            let rawName = (entry["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
            let name: String? = (rawName?.isEmpty == false && rawName != tag) ? rawName : nil
            return try await cachedFile(key: "drive:\(tag):\(name ?? "main"):\(version)") {
                try await Self.downloadFromDrive(tag: tag, name: name, script: script)
            }
        }
        throw BridgeError.invalidPayload("preview needs an https 'url', or a 'tag' and 'scriptUrl'")
    }

    private func cachedFile(key: String, download: () async throws -> URL) async throws -> URL {
        let caches = try FileManager.default.url(
            for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true
        ).appendingPathComponent("onyx-ar", isDirectory: true)
        try FileManager.default.createDirectory(at: caches, withIntermediateDirectories: true)

        let hash = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        let target = caches.appendingPathComponent("\(hash).usdz")
        if FileManager.default.fileExists(atPath: target.path) { return target }

        let tmp = try await download()
        // A USDZ is a zip ("PK"); Drive answers 200 with an HTML page for unshared or scan-gated files.
        let head = try FileHandle(forReadingFrom: tmp).read(upToCount: 2) ?? Data()
        guard head == Data([0x50, 0x4B]) else {
            try? FileManager.default.removeItem(at: tmp)
            throw BridgeError.engineFailed("AR model is not a USDZ file (check the Drive sharing)")
        }
        try FileManager.default.moveItem(at: tmp, to: target)
        return target
    }

    private static func download(_ remote: URL) async throws -> URL {
        let (tmp, response) = try await URLSession.shared.download(from: remote)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw BridgeError.engineFailed("AR model download failed")
        }
        return tmp
    }

    private struct DriveReply: Decodable {
        let status: String
        let base64: String?
        let message: String?
    }

    /// Action `arModel` of apps-script/Ar.gs. Off the main actor: the reply is about 15 MB of base64.
    nonisolated private static func downloadFromDrive(tag: String, name: String?, script: URL) async throws -> URL {
        var request = URLRequest(url: script)
        request.httpMethod = "POST"
        request.setValue("text/plain;charset=utf-8", forHTTPHeaderField: "Content-Type")
        var payload: [String: Any] = ["action": "arModel", "tag": tag, "kind": "usdz"]
        if let name = name, !name.isEmpty, name != tag {
            payload["name"] = name
        }
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)
        let (data, _) = try await URLSession.shared.data(for: request)
        let reply = try JSONDecoder().decode(DriveReply.self, from: data)
        guard reply.status == "success", let base64 = reply.base64, let bytes = Data(base64Encoded: base64) else {
            throw BridgeError.engineFailed(reply.message ?? "No AR model in Drive")
        }
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).usdz")
        try bytes.write(to: tmp)
        return tmp
    }

    /// https only; Google Drive file links become the direct-download URL (no CORS, no Supabase egress).
    private static func directURL(_ string: String) -> URL? {
        guard let url = URL(string: string), url.scheme == "https", url.host != nil else { return nil }
        guard url.host == "drive.google.com" else { return url }
        let parts = url.pathComponents
        var id = URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "id" })?.value
        if let i = parts.firstIndex(of: "d"), i + 1 < parts.count { id = parts[i + 1] }
        guard let fileId = id else { return nil }
        return URL(string: "https://drive.usercontent.google.com/download?id=\(fileId)&export=download&confirm=t")
    }

    @MainActor
    private static func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var top = scene?.windows.first(where: \.isKeyWindow)?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }

    // MARK: - QLPreviewControllerDataSource

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { items.count }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        items[index]
    }
}
