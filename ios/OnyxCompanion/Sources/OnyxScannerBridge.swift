import AVFoundation
import SwiftUI
import UIKit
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
/// to `OnyxScannerSheet` via `OnyxHardwareHub`.
final class OnyxScannerBridge: NSObject, WKScriptMessageHandlerWithReply {
    static let handlerName = "onyxScan"

    /// True before the first permission prompt too: the sheet asks for access.
    @MainActor private static var isScannerAvailable: Bool {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        return CodeScannerViewController.camera != nil && status != .denied && status != .restricted
    }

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
                    "supported": CodeScannerViewController.camera != nil,
                    "available": Self.isScannerAvailable,
                ])

            case "scanOnce":
                guard Self.isScannerAvailable else {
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
                    isReader: false,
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
                guard Self.isScannerAvailable else {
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
                    isReader: false,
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

/// Full-screen barcode/QR scanner sheet.
struct OnyxScannerSheet: View {
    let request: OnyxHardwareHub.ScannerRequest
    let onDismiss: () -> Void

    @StateObject private var session = ScannerSessionState()
    @State private var isTorchOn = false
    @State private var copied = false

    init(request: OnyxHardwareHub.ScannerRequest, onDismiss: @escaping () -> Void) {
        self.request = request
        self.onDismiss = onDismiss
    }

    var body: some View {
        ZStack(alignment: .top) {
            Color.black.ignoresSafeArea()

            CodeScannerRepresentable(
                request: request,
                session: session,
                onComplete: { items, cancelled in
                    completeScan(items: items, cancelled: cancelled, shouldDismiss: true)
                }
            )
            .ignoresSafeArea()

            if session.isCameraDenied {
                Text("Allow camera access in Settings to scan")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .padding(32)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }

            topHUD
                .padding(.top, 14)
                .padding(.horizontal, 16)

            if request.isReader && !session.isCameraDenied {
                readerOverlay
                    .padding(.horizontal, 16)
                    .padding(.bottom, 8)
                    .frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
        .onDisappear {
            completeScan(items: session.items, cancelled: true, shouldDismiss: false)
        }
    }

    private var topHUD: some View {
        HStack(spacing: 12) {
            if CodeScannerViewController.camera?.hasTorch == true && !session.isFrozen {
                Button {
                    isTorchOn = session.scanner?.setTorch(!isTorchOn) ?? false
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

        return VStack(spacing: 14) {
            VStack(spacing: 12) {
                if let code = session.code {
                    Text(verbatim: code.payload)
                        .font(.system(size: 16, design: .monospaced))
                        .textSelection(.enabled)
                        .lineLimit(5)
                        .frame(maxWidth: .infinity, alignment: .leading)

                    HStack(spacing: 10) {
                        Button {
                            copy(code.payload)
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

                        if session.isFrozen {
                            Button {
                                retake()
                            } label: {
                                Label("Retake", systemImage: "arrow.counterclockwise")
                                    .readerButtonShape()
                            }
                        }

                        Button {
                            completeScan(items: [code.entry], cancelled: false, shouldDismiss: true)
                        } label: {
                            Label("Open item", systemImage: "arrow.up.forward.app")
                                .readerButtonShape()
                        }
                    }
                } else {
                    Text("Point at a barcode or QR code")
                        .font(.system(size: 15))
                        .opacity(0.75)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity)
            // Dimming layer: clear glass alone is unreadable over a bright label.
            .background(.black.opacity(0.35), in: shape)
            .scannerHudChrome(in: shape)

            if !session.isFrozen {
                Button {
                    freeze()
                } label: {
                    OnyxShutterRing()
                }
                .disabled(session.code == nil)
                .opacity(session.code == nil ? 0.5 : 1)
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

    /// Capture: holds the picture and the code still. Stopping the session also switches the torch off.
    @MainActor
    private func freeze() {
        guard session.code != nil, !session.didFinish else { return }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        session.isFrozen = true
        isTorchOn = false
        session.scanner?.stop()
    }

    @MainActor
    private func retake() {
        session.code = nil
        session.isFrozen = false
        copied = false
        session.scanner?.start()
    }

    @MainActor
    private func completeScan(items: [[String: String]], cancelled: Bool, shouldDismiss: Bool) {
        guard !session.didFinish else { return }
        session.didFinish = true
        session.scanner?.stop()
        request.onFinish(items, cancelled)
        if shouldDismiss {
            onDismiss()
        }
    }
}

private struct ScannedCode: Equatable {
    let payload: String
    let symbology: String

    var entry: [String: String] {
        ["payload": payload, "symbology": symbology]
    }
}

@MainActor
private final class ScannerSessionState: ObservableObject {
    @Published var items: [[String: String]] = []
    /// Reader mode: the last code read. It stays on screen when the code leaves the frame.
    @Published var code: ScannedCode?
    @Published var isFrozen = false
    @Published var isCameraDenied = false
    var didFinish = false
    weak var scanner: CodeScannerViewController?
}

private struct CodeScannerRepresentable: UIViewControllerRepresentable {
    let request: OnyxHardwareHub.ScannerRequest
    let session: ScannerSessionState
    let onComplete: ([[String: String]], Bool) -> Void

    func makeUIViewController(context: Context) -> CodeScannerViewController {
        let scanner = CodeScannerViewController(request: request, session: session, onComplete: onComplete)
        session.scanner = scanner
        return scanner
    }

    func updateUIViewController(_ uiViewController: CodeScannerViewController, context: Context) {
        // Configuration is fixed for the lifetime of the presented sheet.
    }

    static func dismantleUIViewController(_ uiViewController: CodeScannerViewController, coordinator: ()) {
        uiViewController.stop()
    }
}

/// Own capture session instead of VisionKit's `DataScannerViewController`: that one hides its camera, and
/// switching the torch on from outside freezes its picture.
private final class CodeScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    /// The plain wide camera: a virtual device can switch lenses, which also freezes with the torch on.
    static let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)

    private static let types: [(name: String, type: AVMetadataObject.ObjectType)] = [
        ("qr", .qr), ("code128", .code128), ("code39", .code39), ("ean13", .ean13),
        ("ean8", .ean8), ("upce", .upce), ("dataMatrix", .dataMatrix),
    ]

    private let request: OnyxHardwareHub.ScannerRequest
    private let session: ScannerSessionState
    private let onComplete: ([[String: String]], Bool) -> Void

    private let capture = AVCaptureSession()
    private let captureQueue = DispatchQueue(label: "com.onyx.companion.scanner")
    private let preview = AVCaptureVideoPreviewLayer()
    private let highlight = CAShapeLayer()
    private var rotation: AVCaptureDevice.RotationCoordinator?
    private var rotationObserver: NSKeyValueObservation?
    private var pinchStartZoom: CGFloat = 1
    private var lastScanDates: [String: Date] = [:]

    init(
        request: OnyxHardwareHub.ScannerRequest,
        session: ScannerSessionState,
        onComplete: @escaping ([[String: String]], Bool) -> Void
    ) {
        self.request = request
        self.session = session
        self.onComplete = onComplete
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        preview.session = capture
        preview.videoGravity = .resizeAspectFill
        view.layer.addSublayer(preview)
        highlight.fillColor = UIColor.white.withAlphaComponent(0.18).cgColor
        highlight.strokeColor = UIColor.white.cgColor
        highlight.lineWidth = 3
        highlight.lineJoin = .round
        view.layer.addSublayer(highlight)
        view.addGestureRecognizer(UIPinchGestureRecognizer(target: self, action: #selector(handlePinch(_:))))

        Task { @MainActor [weak self] in
            let granted = await AVCaptureDevice.requestAccess(for: .video)
            guard let self, !self.session.didFinish else { return }
            guard granted, self.configure() else {
                self.session.isCameraDenied = true
                return
            }
            self.start()
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        preview.frame = view.bounds
        highlight.frame = view.bounds
        CATransaction.commit()
    }

    func start() {
        captureQueue.async { [capture] in
            if !capture.isRunning { capture.startRunning() }
        }
    }

    /// Keeps the last frame on screen and switches the torch off.
    func stop() {
        setTorch(false)
        captureQueue.async { [capture] in
            if capture.isRunning { capture.stopRunning() }
        }
    }

    /// Returns whether the torch is on afterwards.
    @discardableResult
    func setTorch(_ on: Bool) -> Bool {
        guard let camera = Self.camera, camera.hasTorch, (try? camera.lockForConfiguration()) != nil else {
            return false
        }
        defer { camera.unlockForConfiguration() }
        if on, camera.isTorchAvailable {
            return (try? camera.setTorchModeOn(level: AVCaptureDevice.maxAvailableTorchLevel)) != nil
        }
        if camera.torchMode != .off { camera.torchMode = .off }
        return false
    }

    private func configure() -> Bool {
        guard let camera = Self.camera, let input = try? AVCaptureDeviceInput(device: camera) else { return false }
        let output = AVCaptureMetadataOutput()

        capture.beginConfiguration()
        guard capture.canAddInput(input), capture.canAddOutput(output) else {
            capture.commitConfiguration()
            return false
        }
        capture.addInput(input)
        capture.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        // Setting a type the device lacks throws an Objective-C exception.
        output.metadataObjectTypes = requestedTypes().filter(output.availableMetadataObjectTypes.contains)
        capture.commitConfiguration()

        if (try? camera.lockForConfiguration()) != nil {
            if camera.isAutoFocusRangeRestrictionSupported { camera.autoFocusRangeRestriction = .near }
            if camera.isFocusModeSupported(.continuousAutoFocus) { camera.focusMode = .continuousAutoFocus }
            // The wide lens cannot focus up close: 2x lets a small tag fill the frame from further away.
            camera.videoZoomFactor = min(2, camera.maxAvailableVideoZoomFactor)
            camera.unlockForConfiguration()
        }

        let rotation = AVCaptureDevice.RotationCoordinator(device: camera, previewLayer: preview)
        self.rotation = rotation
        rotationObserver = rotation.observe(\.videoRotationAngleForHorizonLevelPreview, options: [.initial, .new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.applyRotation() }
        }
        return true
    }

    private func requestedTypes() -> [AVMetadataObject.ObjectType] {
        let names = Set(request.symbologies.map {
            $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().replacingOccurrences(of: "_", with: "")
        })
        let picked = Self.types.filter { names.contains($0.name.lowercased()) }
        return (picked.isEmpty ? Self.types : picked).map(\.type)
    }

    private func applyRotation() {
        guard let angle = rotation?.videoRotationAngleForHorizonLevelPreview,
              let connection = preview.connection,
              connection.isVideoRotationAngleSupported(angle) else { return }
        connection.videoRotationAngle = angle
    }

    @objc private func handlePinch(_ gesture: UIPinchGestureRecognizer) {
        guard let camera = Self.camera else { return }
        if gesture.state == .began { pinchStartZoom = camera.videoZoomFactor }
        guard (try? camera.lockForConfiguration()) != nil else { return }
        camera.videoZoomFactor = min(max(pinchStartZoom * gesture.scale, 1), min(8, camera.maxAvailableVideoZoomFactor))
        camera.unlockForConfiguration()
    }

    // The delegate queue is the main queue.
    nonisolated func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        MainActor.assumeIsolated { handle(metadataObjects) }
    }

    private func handle(_ objects: [AVMetadataObject]) {
        guard !session.didFinish, !session.isFrozen else { return }

        let center = CGPoint(x: preview.bounds.midX, y: preview.bounds.midY)
        let found = objects.compactMap { object -> (code: ScannedCode, corners: [CGPoint], distance: CGFloat)? in
            guard let shown = preview.transformedMetadataObject(for: object) as? AVMetadataMachineReadableCodeObject,
                  let payload = shown.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !payload.isEmpty else { return nil }
            let name = Self.types.first { $0.type == shown.type }?.name ?? shown.type.rawValue
            let distance = hypot(shown.bounds.midX - center.x, shown.bounds.midY - center.y)
            return (ScannedCode(payload: payload, symbology: name), shown.corners, distance)
        }
        .sorted { $0.distance < $1.distance }

        outline(found.first?.corners ?? [])

        if request.batch {
            found.forEach { addToBatch($0.code) }
        } else if let code = found.first?.code {
            if request.isReader {
                guard code != session.code else { return }
                session.code = code
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } else {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                session.items = [code.entry]
                request.onScan(code.payload, code.symbology)
                onComplete([code.entry], false)
            }
        }
    }

    /// A code counts once each time it enters the frame, not once per video frame.
    private func addToBatch(_ code: ScannedCode) {
        let now = Date()
        defer { lastScanDates[code.payload] = now }
        if let last = lastScanDates[code.payload], now.timeIntervalSince(last) < 1.8 { return }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        session.items.append(code.entry)
        request.onScan(code.payload, code.symbology)
    }

    private func outline(_ corners: [CGPoint]) {
        let path = UIBezierPath()
        if let first = corners.first {
            path.move(to: first)
            corners.dropFirst().forEach { path.addLine(to: $0) }
            path.close()
        }
        highlight.path = path.cgPath
    }
}

/// Shutter of the reader and the 3D capture.
struct OnyxShutterRing: View {
    var body: some View {
        ZStack {
            Circle()
                .strokeBorder(.white, lineWidth: 4)
                .frame(width: 72, height: 72)
            Circle()
                .fill(.white)
                .frame(width: 58, height: 58)
        }
        .contentShape(Circle())
    }
}

extension View {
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
