import ARKit
import CryptoKit
import Foundation
import QuickLook
import UIKit
import WebKit

/// Bridges `window.webkit.messageHandlers.onyxAR.postMessage(...)` to AR Quick Look.
///
/// Ops:
/// - `preview` `{ url, title?, canonicalUrl? }` -> `{ ok: true }` once Quick Look is on screen.
///   `url` is an https `.usdz` (Google Drive file links are rewritten to the direct download host).
///   The file is cached in `Caches/onyx-ar/<sha256-of-url>.usdz`, so each asset downloads once.
/// - `isSupported` -> `{ supported }` (ARKit world tracking)
///
/// Quick Look ignores transmission and emissiveIntensity; the usdz must be baked for it upstream.
final class OnyxARBridge: NSObject, WKScriptMessageHandlerWithReply, QLPreviewControllerDataSource {
    static let handlerName = "onyxAR"

    private var item: ARQuickLookPreviewItem?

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
        guard let urlString = body["url"] as? String,
              let remote = Self.directURL(urlString) else {
            throw BridgeError.invalidPayload("preview needs an https 'url'")
        }

        let file = try await cachedFile(for: remote)
        let previewItem = ARQuickLookPreviewItem(fileAt: file)
        previewItem.allowsContentScaling = true
        if let canonical = body["canonicalUrl"] as? String, let url = URL(string: canonical), url.scheme == "https" {
            previewItem.canonicalWebPageURL = url
        }
        item = previewItem

        guard let presenter = Self.topViewController() else {
            throw BridgeError.engineFailed("No view controller available to present AR Quick Look")
        }
        let controller = QLPreviewController()
        controller.dataSource = self
        presenter.present(controller, animated: true)
    }

    private func cachedFile(for remote: URL) async throws -> URL {
        let caches = try FileManager.default.url(
            for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true
        ).appendingPathComponent("onyx-ar", isDirectory: true)
        try FileManager.default.createDirectory(at: caches, withIntermediateDirectories: true)

        let hash = SHA256.hash(data: Data(remote.absoluteString.utf8)).map { String(format: "%02x", $0) }.joined()
        let target = caches.appendingPathComponent("\(hash).usdz")
        if FileManager.default.fileExists(atPath: target.path) { return target }

        let (tmp, response) = try await URLSession.shared.download(from: remote)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw BridgeError.engineFailed("AR model download failed")
        }
        // A USDZ is a zip ("PK"); Drive answers 200 with an HTML page for unshared or scan-gated files.
        let head = try FileHandle(forReadingFrom: tmp).read(upToCount: 2) ?? Data()
        guard head == Data([0x50, 0x4B]) else {
            try? FileManager.default.removeItem(at: tmp)
            throw BridgeError.engineFailed("AR model is not a USDZ file (check the Drive sharing)")
        }
        try FileManager.default.moveItem(at: tmp, to: target)
        return target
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

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { item == nil ? 0 : 1 }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        item!
    }
}
