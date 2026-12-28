import Foundation
import WebKit

/// Stores captured or imported hardware media in a UUID-keyed temporary directory and serves it to
/// WKWebView over the custom `onyx-local://` URL scheme without base64 round-trips.
final class OnyxLocalMediaStore: NSObject, WKURLSchemeHandler, @unchecked Sendable {
    static let shared = OnyxLocalMediaStore()
    static let scheme = "onyx-local"

    enum StoreError: LocalizedError {
        case invalidExtension
        case invalidURL
        case ioFailed(String)

        var errorDescription: String? {
            switch self {
            case .invalidExtension:
                return "Invalid media file extension"
            case .invalidURL:
                return "Invalid local media URL"
            case .ioFailed(let message):
                return message
            }
        }
    }

    private struct MediaEntry {
        let fileURL: URL
        let mimeType: String
        let byteCount: Int
    }

    private let lock = NSLock()
    private var entries: [UUID: MediaEntry] = [:]
    private var stoppedTasks = Set<ObjectIdentifier>()

    private let baseDirectory: URL = FileManager.default.temporaryDirectory
        .appendingPathComponent("OnyxMedia", isDirectory: true)

    private override init() {
        super.init()
    }

    func storeData(_ data: Data, fileExtension: String, mimeType: String) throws -> (url: String, bytes: Int) {
        let ext = try sanitizeExtension(fileExtension)
        let id = UUID()
        let uuidString = id.uuidString.lowercased()
        let destURL = try destinationURL(uuidString: uuidString, ext: ext)

        do {
            try FileManager.default.createDirectory(at: baseDirectory, withIntermediateDirectories: true)
            try data.write(to: destURL, options: .atomic)
        } catch {
            throw StoreError.ioFailed(error.localizedDescription)
        }

        let entry = MediaEntry(fileURL: destURL, mimeType: mimeType, byteCount: data.count)
        lock.lock()
        entries[id] = entry
        lock.unlock()

        return (url: "\(Self.scheme)://media/\(uuidString).\(ext)", bytes: data.count)
    }

    func storeFile(copying sourceURL: URL, fileExtension: String, mimeType: String) throws -> (url: String, bytes: Int) {
        let ext = try sanitizeExtension(fileExtension)
        let id = UUID()
        let uuidString = id.uuidString.lowercased()
        let destURL = try destinationURL(uuidString: uuidString, ext: ext)

        do {
            try FileManager.default.createDirectory(at: baseDirectory, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: destURL.path) {
                try FileManager.default.removeItem(at: destURL)
            }
            try FileManager.default.copyItem(at: sourceURL, to: destURL)
            let attrs = try FileManager.default.attributesOfItem(atPath: destURL.path)
            let bytes = (attrs[.size] as? NSNumber)?.intValue ?? 0

            let entry = MediaEntry(fileURL: destURL, mimeType: mimeType, byteCount: bytes)
            lock.lock()
            entries[id] = entry
            lock.unlock()

            return (url: "\(Self.scheme)://media/\(uuidString).\(ext)", bytes: bytes)
        } catch let error as StoreError {
            throw error
        } catch {
            throw StoreError.ioFailed(error.localizedDescription)
        }
    }

    func release(urlString: String) {
        guard let url = URL(string: urlString),
              let id = extractUUID(from: url) else {
            return
        }

        lock.lock()
        let removed = entries.removeValue(forKey: id)
        lock.unlock()

        if let removed {
            try? FileManager.default.removeItem(at: removed.fileURL)
        }
    }

    func fileURL(urlString: String) -> URL? {
        guard let id = URL(string: urlString).flatMap(extractUUID) else { return nil }
        lock.lock()
        defer { lock.unlock() }
        return entries[id]?.fileURL
    }

    /// Deletes every stored media file (sign-out): nothing captured stays on the phone for the next user.
    func releaseAll() {
        lock.lock()
        entries.removeAll()
        lock.unlock()
        try? FileManager.default.removeItem(at: baseDirectory)
    }

    // MARK: - WKURLSchemeHandler

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        let taskId = ObjectIdentifier(urlSchemeTask)
        defer {
            lock.lock()
            stoppedTasks.remove(taskId)
            lock.unlock()
        }

        guard let url = urlSchemeTask.request.url,
              let id = extractUUID(from: url) else {
            respondNotFound(urlSchemeTask, taskId: taskId, url: urlSchemeTask.request.url)
            return
        }

        lock.lock()
        let entry = entries[id]
        let isStopped = stoppedTasks.contains(taskId)
        lock.unlock()

        guard !isStopped else { return }

        guard let entry,
              isInsideBaseDirectory(entry.fileURL),
              let data = try? Data(contentsOf: entry.fileURL, options: .mappedIfSafe) else {
            respondNotFound(urlSchemeTask, taskId: taskId, url: url)
            return
        }

        let headers: [String: String] = [
            "Content-Type": entry.mimeType,
            "Content-Length": String(data.count),
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store",
        ]

        guard let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) else {
            respondNotFound(urlSchemeTask, taskId: taskId, url: url)
            return
        }

        guard !isTaskStopped(taskId) else { return }
        urlSchemeTask.didReceive(response)

        guard !isTaskStopped(taskId) else { return }
        urlSchemeTask.didReceive(data)

        guard !isTaskStopped(taskId) else { return }
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        let taskId = ObjectIdentifier(urlSchemeTask)
        lock.lock()
        stoppedTasks.insert(taskId)
        lock.unlock()
    }

    // MARK: - Helpers

    private func isTaskStopped(_ taskId: ObjectIdentifier) -> Bool {
        lock.lock()
        let stopped = stoppedTasks.contains(taskId)
        lock.unlock()
        return stopped
    }

    private func respondNotFound(_ task: WKURLSchemeTask, taskId: ObjectIdentifier, url: URL?) {
        guard !isTaskStopped(taskId) else { return }
        let body = Data("Not Found".utf8)
        let targetURL = url ?? URL(string: "\(Self.scheme)://media/not-found")!
        let headers: [String: String] = [
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Length": String(body.count),
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store",
        ]
        if let response = HTTPURLResponse(
            url: targetURL,
            statusCode: 404,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            task.didReceive(response)
        }
        guard !isTaskStopped(taskId) else { return }
        task.didReceive(body)
        guard !isTaskStopped(taskId) else { return }
        task.didFinish()
    }

    private func sanitizeExtension(_ raw: String) throws -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.contains("..") || trimmed.contains("/") || trimmed.contains("\\") || trimmed.contains("\0") {
            throw StoreError.invalidExtension
        }
        let stripped = trimmed.hasPrefix(".") ? String(trimmed.dropFirst()) : trimmed
        let filtered = String(stripped.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }).lowercased()
        return filtered.isEmpty ? "bin" : filtered
    }

    private func destinationURL(uuidString: String, ext: String) throws -> URL {
        let candidate = baseDirectory.appendingPathComponent("\(uuidString).\(ext)", isDirectory: false)
        guard isInsideBaseDirectory(candidate) else {
            throw StoreError.invalidExtension
        }
        return candidate
    }

    private func isInsideBaseDirectory(_ fileURL: URL) -> Bool {
        let basePath = baseDirectory.standardizedFileURL.path
        let filePath = fileURL.standardizedFileURL.path
        let prefix = basePath.hasSuffix("/") ? basePath : basePath + "/"
        return filePath.hasPrefix(prefix)
    }

    private func extractUUID(from url: URL) -> UUID? {
        guard url.scheme?.lowercased() == Self.scheme,
              url.host?.lowercased() == "media" else {
            return nil
        }
        let rawPath = url.path
        guard !rawPath.contains(".."), !rawPath.contains("\\") else {
            return nil
        }
        let components = url.pathComponents
        guard components.count == 2, components[0] == "/" else {
            return nil
        }
        let filename = components[1]
        guard !filename.isEmpty else { return nil }
        let uuidCandidate = (filename as NSString).deletingPathExtension
        return UUID(uuidString: uuidCandidate)
    }
}
