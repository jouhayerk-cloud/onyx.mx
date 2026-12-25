import Combine
import Foundation
import SwiftUI
import WebKit

/// Central coordinator for hardware sheets, floating dock visibility, and JS hardware event dispatch.
@MainActor
final class OnyxHardwareHub: ObservableObject {
    static let shared = OnyxHardwareHub()

    enum CameraMode: String {
        case photo
        case video
        /// Dock camera: photo or video, saved to the iPhone's Photos.
        case photosApp
    }

    enum CameraSource: String {
        case camera
        case library
    }

    struct ScannerRequest: Identifiable {
        let id = UUID()
        let batch: Bool
        let symbologies: [String]
        /// Reader mode: shows the code with Capture, Copy and Open item instead of closing on the first read.
        let isReader: Bool
        let onScan: (String, String) -> Void
        let onFinish: ([[String: String]], Bool) -> Void
    }

    struct CameraRequest: Identifiable {
        let id = UUID()
        let mode: CameraMode
        let source: CameraSource
        let maxDimension: CGFloat?
        let quality: CGFloat
        let maxDurationSec: TimeInterval?
        let onFinish: ([String: Any]) -> Void
    }

    enum ActiveSheet: Identifiable {
        case scanner(ScannerRequest)
        case camera(CameraRequest)

        var id: UUID {
            switch self {
            case .scanner(let request):
                return request.id
            case .camera(let request):
                return request.id
            }
        }
    }

    @Published var activeSheet: ActiveSheet?
    @Published var isDockVisible: Bool = true
    /// False while a web tools tray is open at the bottom of the screen, where the trigger rests.
    @Published var isCameraTriggerVisible: Bool = true
    @Published var showShortcutsSheet: Bool = false
    @Published var isInitialPageLoaded: Bool = false
    @Published var syncRevision: Int = 0

    private weak var webView: WKWebView?

    private init() {}

    func notifySyncUpdated() {
        syncRevision &+= 1
    }

    func requestNativeSync() {
        emitEvent(["type": "requestNativeSync"])
    }

    func markInitialPageLoaded() {
        if !isInitialPageLoaded {
            isInitialPageLoaded = true
        }
    }

    func attach(webView: WKWebView) {
        self.webView = webView
    }

    func emitEvent(_ payload: [String: Any]) {
        guard let webView,
              JSONSerialization.isValidJSONObject(payload),
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        let js = "window.__onyxHardwareEvent && window.__onyxHardwareEvent(\(json));"
        webView.evaluateJavaScript(js) { _, error in
            if let error = error {
                print("[OnyxHardwareHub] JS eval error: \(error.localizedDescription)")
            }
        }
    }

    func openQuickScan() {
        guard activeSheet == nil else { return }
        let once = OnceFlag()
        let request = ScannerRequest(
            batch: false,
            symbologies: [],
            isReader: true,
            onScan: { [weak self] payload, symbology in
                guard once.claim() else { return }
                self?.emitEvent([
                    "type": "dockScan",
                    "payload": payload,
                    "symbology": symbology,
                ])
            },
            onFinish: { [weak self] items, cancelled in
                guard !cancelled,
                      let first = items.first,
                      let payload = first["payload"],
                      once.claim() else {
                    return
                }
                self?.emitEvent([
                    "type": "dockScan",
                    "payload": payload,
                    "symbology": first["symbology"] ?? "",
                ])
            }
        )
        activeSheet = .scanner(request)
    }

    func openQuickCamera() {
        guard activeSheet == nil else { return }
        let request = CameraRequest(
            mode: .photosApp,
            source: .camera,
            maxDimension: nil,
            quality: 0.85,
            maxDurationSec: nil,
            onFinish: { _ in }
        )
        activeSheet = .camera(request)
    }
}

private final class OnceFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var claimed = false

    func claim() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard !claimed else { return false }
        claimed = true
        return true
    }
}
