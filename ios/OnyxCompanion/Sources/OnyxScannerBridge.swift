import AVFoundation
import SwiftUI
import UIKit
import Vision
import VisionKit
import WebKit

/// Ensures a `WKScriptMessageHandlerWithReply` callback is invoked at most once.
private final class ScannerReplyOnce: @unchecked Sendable {
    private let lock = NSLock()
    private var handler: (@Sendable (Any?, String?) -> Void)?

    init(_ handler: @escaping @Sendable (Any?, String?) -> Void) {
        self.handler = handler
    }

    func send(_ result: [String: Any]) {
        lock.lock()
        let current = handler
        handler = nil
        lock.unlock()
        current?(result, nil)
    }
}

/// Bridges JavaScript `window.webkit.messageHandlers.onyxScan.postMessage(...)`
/// to VisionKit's `DataScannerViewController` via `OnyxHardwareHub`.
final class OnyxScannerBridge: NSObject, WKScriptMessageHandlerWithReply {
    static let handlerName = "onyxScan"

    override init() {
        super.init()
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @Sendable (Any?, String?) -> Void
    ) {
        let reply = ScannerReplyOnce(replyHandler)

        guard let dict = message.body as? [String: Any],
              let op = dict["op"] as? String else {
            reply.send(["error": "Invalid message format: expected JSON dictionary with 'op'"])
            return
        }

        let symbologies = dict["symbologies"] as? [String] ?? []

        Task { @MainActor in
            switch op {
            case "isAvailable":
                reply.send([
                    "supported": DataScannerViewController.isSupported,
                    "available": DataScannerViewController.isAvailable,
                ])

            case "scanOnce":
                guard DataScannerViewController.isSupported, DataScannerViewController.isAvailable else {
                    reply.send(["error": "Barcode scanner is not available on this device"])
                    return
                }
                guard OnyxHardwareHub.shared.activeSheet == nil else {
                    reply.send(["error": "Another scanner or camera sheet is already open"])
                    return
                }

                let request = OnyxHardwareHub.ScannerRequest(
                    batch: false,
                    symbologies: symbologies,
                    onScan: { _, _ in },
                    onFinish: { items, cancelled in
                        if !cancelled,
                           let first = items.first,
                           let payload = first["payload"],
                           let symbology = first["symbology"] {
                            reply.send([
                                "cancelled": false,
                                "payload": payload,
                                "symbology": symbology,
                            ])
                        } else {
                            reply.send(["cancelled": true])
                        }
                    }
                )
                OnyxHardwareHub.shared.activeSheet = .scanner(request)

            case "startBatch":
                guard DataScannerViewController.isSupported, DataScannerViewController.isAvailable else {
                    reply.send(["error": "Barcode scanner is not available on this device"])
                    return
                }
                guard OnyxHardwareHub.shared.activeSheet == nil else {
                    reply.send(["error": "Another scanner or camera sheet is already open"])
                    return
                }

                let request = OnyxHardwareHub.ScannerRequest(
                    batch: true,
                    symbologies: symbologies,
                    onScan: { payload, symbology in
                        Task { @MainActor in
                            OnyxHardwareHub.shared.emitEvent([
                                "type": "scan",
                                "payload": payload,
                                "symbology": symbology,
                            ])
                        }
                    },
                    onFinish: { items, cancelled in
                        reply.send([
                            "cancelled": cancelled,
                            "items": items,
                            "count": items.count,
                        ])
                    }
                )
                OnyxHardwareHub.shared.activeSheet = .scanner(request)

            default:
                reply.send(["error": "Unsupported op '\(op)'"])
            }
        }
    }
}

/// Full-screen barcode/QR scanner sheet backed by VisionKit `DataScannerViewController`.
struct OnyxScannerSheet: View {
    let request: OnyxHardwareHub.ScannerRequest
    let onDismiss: () -> Void

    @StateObject private var session = ScannerSessionState()
    @State private var isTorchOn = false
    @State private var hasTorch = AVCaptureDevice.default(for: .video)?.hasTorch ?? false

    init(request: OnyxHardwareHub.ScannerRequest, onDismiss: @escaping () -> Void) {
        self.request = request
        self.onDismiss = onDismiss
    }

    var body: some View {
        ZStack(alignment: .top) {
            Color.black.ignoresSafeArea()

            DataScannerRepresentable(
                request: request,
                session: session,
                onComplete: { items, cancelled in
                    completeScan(items: items, cancelled: cancelled, shouldDismiss: true)
                }
            )
            .ignoresSafeArea()

            topHUD
                .padding(.top, 14)
                .padding(.horizontal, 16)
        }
        .onDisappear {
            setTorch(enabled: false)
            completeScan(items: session.items, cancelled: true, shouldDismiss: false)
        }
    }

    private var topHUD: some View {
        HStack(spacing: 12) {
            if hasTorch {
                Button {
                    toggleTorch()
                } label: {
                    Image(systemName: isTorchOn ? "flashlight.on.fill" : "flashlight.off.fill")
                        .font(.system(size: 16, weight: .semibold))
                        .frame(width: 36, height: 36)
                        .contentShape(Circle())
                }
                .accessibilityLabel(isTorchOn ? "Turn off flashlight" : "Turn on flashlight")
            }

            if request.batch {
                Divider()
                    .frame(height: 18)

                Text("\(session.items.count)")
                    .font(.system(size: 14, weight: .semibold, design: .monospaced))
                    .monospacedDigit()

                Button {
                    completeScan(items: session.items, cancelled: false, shouldDismiss: true)
                } label: {
                    Text("Done")
                        .font(.system(size: 14, weight: .semibold))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .contentShape(Capsule())
                }
            }

            Divider()
                .frame(height: 18)

            Button {
                completeScan(items: session.items, cancelled: true, shouldDismiss: true)
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .semibold))
                    .frame(width: 36, height: 36)
                    .contentShape(Circle())
            }
            .accessibilityLabel("Close scanner")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .scannerHudCapsuleChrome()
    }

    @MainActor
    private func toggleTorch() {
        let nextState = !isTorchOn
        setTorch(enabled: nextState)
    }

    @MainActor
    private func setTorch(enabled: Bool) {
        guard let device = AVCaptureDevice.default(for: .video), device.hasTorch else {
            isTorchOn = false
            return
        }
        do {
            try device.lockForConfiguration()
            defer { device.unlockForConfiguration() }
            if enabled && device.isTorchAvailable {
                try device.setTorchModeOn(level: AVCaptureDevice.maxAvailableTorchLevel)
                isTorchOn = true
            } else {
                device.torchMode = .off
                isTorchOn = false
            }
        } catch {
            isTorchOn = false
        }
    }

    @MainActor
    private func completeScan(items: [[String: String]], cancelled: Bool, shouldDismiss: Bool) {
        guard !session.didFinish else { return }
        session.didFinish = true
        session.activeScanner?.stopScanning()
        setTorch(enabled: false)
        request.onFinish(items, cancelled)
        if shouldDismiss {
            onDismiss()
        }
    }
}

@MainActor
private final class ScannerSessionState: ObservableObject {
    @Published var items: [[String: String]] = []
    var didFinish = false
    weak var activeScanner: DataScannerViewController?
}

private struct DataScannerRepresentable: UIViewControllerRepresentable {
    let request: OnyxHardwareHub.ScannerRequest
    let session: ScannerSessionState
    let onComplete: ([[String: String]], Bool) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(request: request, session: session, onComplete: onComplete)
    }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let mapped = Self.mapSymbologies(request.symbologies)
        let scanner = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: mapped)],
            qualityLevel: .balanced,
            recognizesMultipleItems: request.batch,
            isHighFrameRateTrackingEnabled: false,
            isPinchToZoomEnabled: true,
            isGuidanceEnabled: true,
            isHighlightingEnabled: true
        )
        scanner.delegate = context.coordinator
        session.activeScanner = scanner

        Task { @MainActor [weak scanner] in
            guard let scanner, !session.didFinish, !scanner.isScanning else { return }
            try? scanner.startScanning()
        }
        return scanner
    }

    func updateUIViewController(_ uiViewController: DataScannerViewController, context: Context) {
        // Configuration is fixed for the lifetime of the presented sheet.
    }

    static func dismantleUIViewController(_ uiViewController: DataScannerViewController, coordinator: Coordinator) {
        uiViewController.stopScanning()
        if let device = AVCaptureDevice.default(for: .video), device.hasTorch, device.torchMode != .off {
            try? device.lockForConfiguration()
            device.torchMode = .off
            device.unlockForConfiguration()
        }
    }

    private static func mapSymbologies(_ names: [String]) -> [VNBarcodeSymbology] {
        let allDefaults: [VNBarcodeSymbology] = [
            .qr, .code128, .code39, .ean13, .ean8, .upce, .dataMatrix,
        ]
        guard !names.isEmpty else { return allDefaults }

        var mapped: [VNBarcodeSymbology] = []
        for raw in names {
            switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "qr":
                mapped.append(.qr)
            case "code128":
                mapped.append(.code128)
            case "code39":
                mapped.append(.code39)
            case "ean13":
                mapped.append(.ean13)
            case "ean8":
                mapped.append(.ean8)
            case "upce":
                mapped.append(.upce)
            case "datamatrix", "data_matrix":
                mapped.append(.dataMatrix)
            default:
                break
            }
        }
        return mapped.isEmpty ? allDefaults : mapped
    }

    private static func symbologyName(for symbology: VNBarcodeSymbology) -> String {
        switch symbology {
        case .qr: return "qr"
        case .code128: return "code128"
        case .code39: return "code39"
        case .ean13: return "ean13"
        case .ean8: return "ean8"
        case .upce: return "upce"
        case .dataMatrix: return "dataMatrix"
        default: return symbology.rawValue
        }
    }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        private let request: OnyxHardwareHub.ScannerRequest
        private let session: ScannerSessionState
        private let onComplete: ([[String: String]], Bool) -> Void
        private var lastScanDates: [String: Date] = [:]

        init(
            request: OnyxHardwareHub.ScannerRequest,
            session: ScannerSessionState,
            onComplete: @escaping ([[String: String]], Bool) -> Void
        ) {
            self.request = request
            self.session = session
            self.onComplete = onComplete
            super.init()
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController,
            didAdd addedItems: [RecognizedItem],
            allItems: [RecognizedItem]
        ) {
            process(items: addedItems)
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {
            process(items: [item])
        }

        private func process(items: [RecognizedItem]) {
            guard !session.didFinish else { return }
            let now = Date()

            for item in items {
                guard case .barcode(let barcode) = item,
                      let rawPayload = barcode.payloadStringValue else {
                    continue
                }
                let payload = rawPayload.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !payload.isEmpty else { continue }

                let symbology = DataScannerRepresentable.symbologyName(for: barcode.observation.symbology)

                if request.batch {
                    if let lastDate = lastScanDates[payload], now.timeIntervalSince(lastDate) < 1.8 {
                        continue
                    }
                    lastScanDates[payload] = now
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    let entry = ["payload": payload, "symbology": symbology]
                    session.items.append(entry)
                    request.onScan(payload, symbology)
                } else {
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    let entry = ["payload": payload, "symbology": symbology]
                    session.items = [entry]
                    request.onScan(payload, symbology)
                    onComplete([entry], false)
                    return
                }
            }
        }
    }
}

private extension View {
    @ViewBuilder
    func scannerHudCapsuleChrome() -> some View {
        if #available(iOS 26.0, *) {
            self
                .foregroundStyle(.white)
                .glassEffect(.clear.interactive(), in: .capsule)
        } else {
            self
                .foregroundStyle(.primary)
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(
                    Capsule()
                        .strokeBorder(Color.primary.opacity(0.12), lineWidth: 0.5)
                )
        }
    }
}
