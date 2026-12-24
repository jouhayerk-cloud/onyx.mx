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
                    readsText: false,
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
                    readsText: false,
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
    @State private var copied = false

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

            if let still = session.still {
                Color.black
                    .overlay(Image(uiImage: still).resizable().scaledToFill())
                    .clipped()
                    .ignoresSafeArea()
                    .accessibilityHidden(true)
            }

            topHUD
                .padding(.top, 14)
                .padding(.horizontal, 16)

            if request.readsText {
                readerOverlay
                    .padding(.horizontal, 16)
                    .padding(.bottom, 8)
                    .frame(maxHeight: .infinity, alignment: .bottom)
            }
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
        .scannerHudChrome(in: Capsule())
    }

    private var readerOverlay: some View {
        let shape = RoundedRectangle(cornerRadius: 22, style: .continuous)
        let captured = session.captured
        var shown = captured ?? session.live
        if captured == nil {
            shown.lines = Array(shown.lines.prefix(4))
        }
        let text = shown.text

        return VStack(spacing: 14) {
            VStack(spacing: 12) {
                if text.isEmpty {
                    Text("Point at a label or text")
                        .font(.system(size: 15))
                        .opacity(0.75)
                } else if captured != nil {
                    ScrollView {
                        Text(verbatim: text)
                            .font(.system(size: 16, design: .monospaced))
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .frame(maxHeight: 220)
                } else {
                    Text(verbatim: text)
                        .font(.system(size: 15, design: .monospaced))
                        .lineLimit(5)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }

                HStack(spacing: 10) {
                    Button {
                        copy(text)
                    } label: {
                        Group {
                            if copied {
                                Label("Copied", systemImage: "checkmark")
                            } else {
                                Label("Copy", systemImage: "doc.on.doc")
                            }
                        }
                        .readerButtonShape()
                    }
                    .disabled(text.isEmpty)

                    if captured != nil {
                        Button {
                            retake()
                        } label: {
                            Label("Retake", systemImage: "arrow.counterclockwise")
                                .readerButtonShape()
                        }
                    }

                    if let payload = captured?.barcode {
                        Button {
                            completeScan(
                                items: [["payload": payload, "symbology": captured?.symbology ?? ""]],
                                cancelled: false,
                                shouldDismiss: true
                            )
                        } label: {
                            Label("Open item", systemImage: "arrow.up.forward.app")
                                .readerButtonShape()
                        }
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity)
            // Dimming layer: clear glass alone is unreadable over a bright label.
            .background(.black.opacity(0.35), in: shape)
            .scannerHudChrome(in: shape)

            if captured == nil {
                Button {
                    capture()
                } label: {
                    ZStack {
                        Circle()
                            .strokeBorder(.white, lineWidth: 4)
                            .frame(width: 72, height: 72)
                        Circle()
                            .fill(.white)
                            .frame(width: 58, height: 58)
                        if session.isCapturing {
                            ProgressView()
                                .tint(.black)
                        }
                    }
                    .contentShape(Circle())
                }
                .disabled(session.isCapturing)
                .accessibilityLabel(Text("Capture"))
            }
        }
        .environment(\.colorScheme, .dark)
    }

    @MainActor
    private func copy(_ text: String) {
        UIPasteboard.general.string = text
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        copied = true
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(1.5))
            copied = false
        }
    }

    @MainActor
    private func capture() {
        guard let scanner = session.activeScanner, !session.isCapturing, !session.didFinish else { return }
        session.isCapturing = true
        let symbologies = DataScannerRepresentable.mapSymbologies(request.symbologies)

        Task { @MainActor in
            defer { session.isCapturing = false }
            // A failed photo still freezes the live reading, just without a picture.
            let photo = try? await scanner.capturePhoto()
            guard !session.didFinish else { return }
            var reading = session.live
            scanner.stopScanning()
            setTorch(enabled: false)
            session.still = photo

            if let photo, let image = photo.cgImage {
                let orientation = CGImagePropertyOrientation(photo.imageOrientation)
                let result = await Task.detached(priority: .userInitiated) {
                    readStill(image, orientation: orientation, symbologies: symbologies)
                }.value
                if !result.lines.isEmpty {
                    reading.lines = result.lines
                }
                if let barcode = result.barcode, let symbology = result.symbology {
                    reading.barcode = barcode
                    reading.symbology = DataScannerRepresentable.symbologyName(for: symbology)
                }
            }
            session.captured = reading
        }
    }

    @MainActor
    private func retake() {
        session.captured = nil
        session.still = nil
        session.live = ScanReading()
        copied = false
        try? session.activeScanner?.startScanning()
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

private struct ScanReading: Equatable {
    var barcode: String?
    var symbology: String?
    var lines: [String] = []

    var text: String {
        ((barcode.map { [$0] } ?? []) + lines).joined(separator: "\n")
    }
}

/// Accurate second read of the captured photo. Blocking: call off the main thread.
private func readStill(
    _ image: CGImage,
    orientation: CGImagePropertyOrientation,
    symbologies: [VNBarcodeSymbology]
) -> (lines: [String], barcode: String?, symbology: VNBarcodeSymbology?) {
    let textRequest = VNRecognizeTextRequest()
    textRequest.recognitionLevel = .accurate
    // Tag codes must not be "corrected" into words.
    textRequest.usesLanguageCorrection = false
    textRequest.recognitionLanguages = ["en-US", "es-ES"]
    let barcodeRequest = VNDetectBarcodesRequest()
    barcodeRequest.symbologies = symbologies

    let handler = VNImageRequestHandler(cgImage: image, orientation: orientation, options: [:])
    try? handler.perform([textRequest])
    try? handler.perform([barcodeRequest])

    // Vision's origin is bottom-left, so the top line has the largest maxY.
    let lines = (textRequest.results ?? [])
        .sorted { $0.boundingBox.maxY > $1.boundingBox.maxY }
        .compactMap { $0.topCandidates(1).first?.string }
    let code = (barcodeRequest.results ?? []).first { !($0.payloadStringValue ?? "").isEmpty }
    return (
        lines,
        code?.payloadStringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
        code?.symbology
    )
}

private extension CGImagePropertyOrientation {
    init(_ orientation: UIImage.Orientation) {
        switch orientation {
        case .up: self = .up
        case .down: self = .down
        case .left: self = .left
        case .right: self = .right
        case .upMirrored: self = .upMirrored
        case .downMirrored: self = .downMirrored
        case .leftMirrored: self = .leftMirrored
        case .rightMirrored: self = .rightMirrored
        @unknown default: self = .up
        }
    }
}

@MainActor
private final class ScannerSessionState: ObservableObject {
    @Published var items: [[String: String]] = []
    @Published var live = ScanReading()
    @Published var captured: ScanReading?
    @Published var still: UIImage?
    @Published var isCapturing = false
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
            recognizedDataTypes: request.readsText
                ? [.barcode(symbologies: mapped), .text()]
                : [.barcode(symbologies: mapped)],
            qualityLevel: .balanced,
            recognizesMultipleItems: request.batch || request.readsText,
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

    static func mapSymbologies(_ names: [String]) -> [VNBarcodeSymbology] {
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

    static func symbologyName(for symbology: VNBarcodeSymbology) -> String {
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
            if request.readsText {
                updateLive(allItems)
            } else {
                process(items: addedItems)
            }
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController,
            didUpdate updatedItems: [RecognizedItem],
            allItems: [RecognizedItem]
        ) {
            if request.readsText {
                updateLive(allItems)
            }
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController,
            didRemove removedItems: [RecognizedItem],
            allItems: [RecognizedItem]
        ) {
            if request.readsText {
                updateLive(allItems)
            }
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {
            guard request.readsText else {
                process(items: [item])
                return
            }
            guard !session.didFinish, !session.isCapturing, session.captured == nil else { return }
            let picked = reading(from: [item])
            guard !picked.text.isEmpty else { return }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            session.captured = picked
            dataScanner.stopScanning()
        }

        private func updateLive(_ items: [RecognizedItem]) {
            guard !session.didFinish, session.captured == nil, session.still == nil else { return }
            let next = reading(from: items)
            // Publish only on a real change so SwiftUI does not re-render every frame.
            if next != session.live {
                session.live = next
            }
        }

        private func reading(from items: [RecognizedItem]) -> ScanReading {
            var result = ScanReading()
            var texts: [(y: CGFloat, transcript: String)] = []
            for item in items {
                switch item {
                case .barcode(let barcode):
                    let payload = barcode.payloadStringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                    if result.barcode == nil && !payload.isEmpty {
                        result.barcode = payload
                        result.symbology = DataScannerRepresentable.symbologyName(for: barcode.observation.symbology)
                    }
                case .text(let text):
                    texts.append((text.bounds.topLeft.y, text.transcript))
                @unknown default:
                    break
                }
            }
            result.lines = texts
                .sorted { $0.y < $1.y }
                .flatMap { $0.transcript.split(whereSeparator: \.isNewline).map(String.init) }
            return result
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
    func readerButtonShape() -> some View {
        self
            .font(.system(size: 15, weight: .semibold))
            .lineLimit(1)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(.white.opacity(0.16), in: Capsule())
            .contentShape(Capsule())
    }

    @ViewBuilder
    func scannerHudChrome<S: InsettableShape>(in shape: S) -> some View {
        if #available(iOS 26.0, *) {
            self
                .foregroundStyle(.white)
                .glassEffect(.clear.interactive(), in: shape)
        } else {
            self
                .foregroundStyle(.primary)
                .background(.ultraThinMaterial, in: shape)
                .overlay(
                    shape
                        .strokeBorder(Color.primary.opacity(0.12), lineWidth: 0.5)
                )
        }
    }
}
