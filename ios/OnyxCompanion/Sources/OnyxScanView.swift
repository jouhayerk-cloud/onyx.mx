import ARKit
import RealityKit
import SwiftUI

/// One LiDAR scan of an item: each shot saves a photo with its camera position, lens numbers, gravity and depth.
@MainActor
final class OnyxScanModel: NSObject, ObservableObject {
    enum Role: String, CaseIterable {
        case top, side, low, end, underside, back, edge, detail
    }

    /// Hand-measured centimetres, as typed.
    struct Sizes {
        var length = ""
        var width = ""
        var height = ""
        var marker = ""
    }

    @Published var role = Role.top
    /// The new light needs a new exposure, so the lock is released until the next shot.
    @Published var isLightOn = false { didSet { setExposureLocked(false) } }
    @Published var sizes = Sizes()
    @Published var message: String?
    @Published private(set) var shots = 0
    @Published private(set) var status = ""
    @Published private(set) var isReady = false
    @Published private(set) var isBusy = false
    @Published private(set) var isExposureLocked = false

    let item: ItemEntity
    let session = ARSession()
    let folder: OnyxCaptureFolder?
    private let startedAt = Date.now

    init(item: ItemEntity) {
        self.item = item
        folder = OnyxCaptureFolder(tag: item.barcode)
    }

    func start() {
        guard ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) else {
            message = String(localized: "This phone has no LiDAR.")
            return
        }
        let configuration = ARWorldTrackingConfiguration()
        configuration.frameSemantics = .sceneDepth
        configuration.planeDetection = .horizontal
        if let format = ARWorldTrackingConfiguration.recommendedVideoFormatForHighResolutionFrameCapturing {
            configuration.videoFormat = format
        }
        session.delegate = self
        session.run(configuration)
        UIApplication.shared.isIdleTimerDisabled = true
    }

    func stop() {
        // Best effort: the file written after the last shot is complete, this one only has later position corrections.
        if shots > 0 { try? writeSession() }
        session.pause()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    func refresh() {
        guard !isBusy, let camera = session.currentFrame?.camera else { return }
        isReady = false
        switch camera.trackingState {
        case .normal:
            isReady = folder != nil
            // How far the phone looks down: 0 level, 90 straight from above.
            let down = asin(min(max(camera.transform.columns.2.y, -1), 1)) * 180 / .pi
            status = String(localized: "Angle \(Int(down.rounded()))°")
        case .limited(.excessiveMotion):
            status = String(localized: "Move slower")
        case .limited(.insufficientFeatures):
            status = String(localized: "Add light around the piece")
        case .limited(.relocalizing):
            status = String(localized: "Point at the piece again")
        default:
            status = String(localized: "Move the phone slowly")
        }
    }

    func capture() {
        guard isReady, !isBusy, let folder else { return }
        isBusy = true
        setExposureLocked(true)
        let shot = shots + 1
        let name = String(format: "scan_%03d", shot)
        let (role, isLightOn) = (role, isLightOn)
        Task {
            defer { isBusy = false }
            do {
                let settings = session.configuration?.videoFormat.defaultPhotoSettings
                let frame = try await session.captureHighResolutionFrame(using: settings)
                guard case .normal = frame.camera.trackingState else { throw OnyxCaptureError.trackingLost }
                // The photo's own frame may come without depth; then the live frame's depth, with its own time and position.
                guard let depthFrame = frame.sceneDepth == nil ? session.currentFrame : frame,
                      let depth = depthFrame.sceneDepth,
                      let confidence = depth.confidenceMap else { throw OnyxCaptureError.noDepth }
                session.add(anchor: ARAnchor(name: name, transform: frame.camera.transform))

                let record: [String: Any] = [
                    "shot": shot,
                    "file": "\(name).jpg",
                    "role": role.rawValue,
                    "group": role == .underside ? "turned" : "upright",
                    "light": isLightOn ? "on" : "off",
                    "takenAt": Date.now.ISO8601Format(),
                    "timestamp": frame.timestamp,
                    "imageSize": OnyxCaptureFormat.size(frame.capturedImage),
                    "lens": OnyxCaptureFormat.lens(frame.camera.intrinsics),
                    "lensSize": [frame.camera.imageResolution.width, frame.camera.imageResolution.height],
                    "rotationApplied": 0,
                    "pose": OnyxCaptureFormat.rows(frame.camera.transform),
                    "gravity": Self.gravity(frame.camera.transform),
                    "camera": ARWorldTrackingConfiguration.configurableCaptureDeviceForPrimaryCamera.map(OnyxCaptureFormat.cameraNotes) ?? [:],
                    "exif": OnyxCaptureFormat.jsonSafe(frame.exifData),
                    "depth": [
                        "file": "\(name)_depth.f32",
                        "confidenceFile": "\(name)_conf.u8",
                        "pixelFormat": OnyxCaptureFormat.code(CVPixelBufferGetPixelFormatType(depth.depthMap)),
                        "size": OnyxCaptureFormat.size(depth.depthMap),
                        "timestamp": depthFrame.timestamp,
                        "pose": OnyxCaptureFormat.rows(depthFrame.camera.transform),
                        "lens": OnyxCaptureFormat.lens(depthFrame.camera.intrinsics),
                        "lensSize": [depthFrame.camera.imageResolution.width, depthFrame.camera.imageResolution.height],
                    ],
                ]
                let photo = frame.capturedImage
                let jpeg = try await Task.detached(priority: .userInitiated) { try OnyxCaptureFormat.jpeg(photo) }.value
                try folder.write(jpeg, "\(name).jpg")
                try folder.write(OnyxCaptureFormat.packed(depth.depthMap, bytesPerPixel: 4), "\(name)_depth.f32")
                try folder.write(OnyxCaptureFormat.packed(confidence, bytesPerPixel: 1), "\(name)_conf.u8")
                try folder.writeJSON(record, "\(name).json") // last: a shot without it is incomplete
                shots = shot
                try writeSession()
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } catch {
                UINotificationFeedbackGenerator().notificationOccurred(.error)
                message = error.localizedDescription
            }
        }
    }

    func saveSizes() {
        guard shots > 0 else { return } // the first shot writes them
        do { try writeSession() } catch { message = error.localizedDescription }
    }

    /// Exposure and white balance only. Focus stays automatic: each shot stores its own lens numbers, and a blurred photo is lost.
    func setExposureLocked(_ locked: Bool) {
        guard let device = ARWorldTrackingConfiguration.configurableCaptureDeviceForPrimaryCamera,
              (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        let exposure: AVCaptureDevice.ExposureMode = locked ? .locked : .continuousAutoExposure
        let whiteBalance: AVCaptureDevice.WhiteBalanceMode = locked ? .locked : .continuousAutoWhiteBalance
        if device.isExposureModeSupported(exposure) { device.exposureMode = exposure }
        if device.isWhiteBalanceModeSupported(whiteBalance) { device.whiteBalanceMode = whiteBalance }
        isExposureLocked = device.exposureMode == .locked
    }

    func checkPhone() {
        guard shots == 0, !isBusy else { return } // it stops the scan, and the positions would start again
        isBusy = true
        status = String(localized: "Checking the phone, about a minute")
        session.pause()
        Task {
            do {
                try await Task.detached(priority: .userInitiated) { try await OnyxCaptureProbe().run() }.value
                message = String(localized: "Phone check saved")
            } catch {
                message = error.localizedDescription
            }
            isBusy = false
            start()
        }
    }

    private static func gravity(_ pose: simd_float4x4) -> [Float] {
        let down = pose.inverse * simd_float4(0, -1, 0, 0)
        return [down.x, down.y, down.z]
    }

    private func writeSession() throws {
        guard let folder else { return }
        let anchors = session.currentFrame?.anchors ?? []
        let measured = ["length": sizes.length, "width": sizes.width, "height": sizes.height, "marker": sizes.marker]
            .compactMapValues { Double($0.replacingOccurrences(of: ",", with: ".")) }
            .filter { $0.value.isFinite && $0.value > 0 }
        try folder.writeJSON([
            "format": 1,
            "tag": item.barcode,
            "shape": item.shape,
            "listedSize": item.size,
            "measuredCm": measured,
            "startedAt": startedAt.ISO8601Format(),
            "savedAt": Date.now.ISO8601Format(),
            "shots": shots,
            "conventions": [
                "world": "ARKit: metres, y up, gravity aligned",
                "camera": "ARKit: x right, y up, looks along -z, in sensor direction",
                "pose": "camera to world, 4 rows",
                "lens": "pixels of lensSize, origin top left",
                "distortion": "not reported by ARKit",
                "depth": "float32 metres from the camera plane, little endian, rows without padding",
                "confidence": "uint8: 0 low, 1 medium, 2 high",
                "gravity": "unit vector pointing down, in camera axes",
                "refinedPoses": "ARKit's latest position for each shot; may be better than the shot's own pose",
            ],
            "planes": anchors.compactMap { $0 as? ARPlaneAnchor }.map { plane in
                [
                    "kind": "\(plane.classification)",
                    "pose": OnyxCaptureFormat.rows(plane.transform),
                    "center": [plane.center.x, plane.center.y, plane.center.z],
                    "extent": [plane.planeExtent.width, plane.planeExtent.height],
                    "extentRotation": plane.planeExtent.rotationOnYAxis,
                ] as [String: Any]
            },
            "refinedPoses": Dictionary(
                anchors.compactMap { anchor in anchor.name.map { ($0, OnyxCaptureFormat.rows(anchor.transform)) } },
                uniquingKeysWith: { _, new in new }
            ),
        ].merging(OnyxCaptureFormat.phoneNotes()) { own, _ in own }, "session.json")
    }
}

extension OnyxScanModel: ARSessionDelegate {
    /// After a call or an app switch ARKit finds its old position again; without this the later shots sit in a different space.
    nonisolated func sessionShouldAttemptRelocalization(_ session: ARSession) -> Bool { true }

    nonisolated func session(_ session: ARSession, didFailWithError error: Error) {
        let isDenied = (error as? ARError)?.code == .cameraUnauthorized
        let text = isDenied ? String(localized: "Allow camera access in Settings to scan") : error.localizedDescription
        Task { @MainActor in message = text }
    }
}

/// Full-screen LiDAR scan of the item that is open in the web app.
struct OnyxScanSheet: View {
    let onDismiss: () -> Void

    @StateObject private var model: OnyxScanModel
    @State private var isMeasuring = false
    @State private var isAskingRaw = false
    @State private var isRawPass = false

    init(request: OnyxHardwareHub.CaptureRequest, onDismiss: @escaping () -> Void) {
        self.onDismiss = onDismiss
        _model = StateObject(wrappedValue: OnyxScanModel(item: request.item))
    }

    var body: some View {
        if isRawPass {
            // The scan has left the screen and stopped: ARKit and the RAW camera cannot run together.
            OnyxRawView(item: model.item, folder: model.folder, hasScan: model.shots > 0, onDismiss: onDismiss)
        } else {
            scan
        }
    }

    private var scan: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            ScanCameraView(session: model.session)
                .ignoresSafeArea()

            VStack(spacing: 14) {
                topHUD
                Spacer()
                bottomHUD
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .environment(\.colorScheme, .dark)
        .task {
            model.start()
            while !Task.isCancelled {
                model.refresh()
                try? await Task.sleep(for: .milliseconds(250))
            }
        }
        .onDisappear { model.stop() }
        .alert("Sizes in cm", isPresented: $isMeasuring) {
            TextField("Length", text: $model.sizes.length).keyboardType(.decimalPad)
            TextField("Width", text: $model.sizes.width).keyboardType(.decimalPad)
            TextField("Height", text: $model.sizes.height).keyboardType(.decimalPad)
            TextField("Side of a printed QR code", text: $model.sizes.marker).keyboardType(.decimalPad)
            Button("Save") { model.saveSizes() }
        }
        .confirmationDialog("Finish the scan and take RAW photos?", isPresented: $isAskingRaw, titleVisibility: .visible) {
            Button("Start RAW photos") { isRawPass = true }
        } message: {
            Text("Leave the piece exactly where it is. You cannot add scan photos afterwards.")
        }
        .alert(
            model.message ?? "",
            isPresented: Binding(get: { model.message != nil }, set: { if !$0 { model.message = nil } })
        ) {
            Button("Close", role: .cancel) {}
        }
    }

    private var topHUD: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: model.item.barcode)
                    .font(.system(size: 16, weight: .semibold, design: .monospaced))
                Text("\(model.shots) photos")
                    .font(.system(size: 13))
                    .opacity(0.75)
            }
            Spacer()
            Button {
                model.setExposureLocked(!model.isExposureLocked)
            } label: {
                OnyxHudIcon(model.isExposureLocked ? "lock.fill" : "lock.open")
            }
            .accessibilityLabel(model.isExposureLocked ? Text("Unlock exposure") : Text("Lock exposure"))
            Menu {
                Button("Sizes in cm") { isMeasuring = true }
                Button("Phone check") { model.checkPhone() }
                    .disabled(model.shots > 0)
            } label: {
                OnyxHudIcon("ellipsis")
            }
            .accessibilityLabel(Text("More"))
            Button(action: onDismiss) {
                OnyxHudIcon("xmark")
            }
            .accessibilityLabel(Text("Close"))
        }
        .disabled(model.isBusy)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .scannerHudChrome(in: Capsule())
    }

    private var bottomHUD: some View {
        VStack(spacing: 14) {
            VStack(spacing: 12) {
                Text(verbatim: model.status)
                    .font(.system(size: 15, weight: .semibold))
                    .monospacedDigit()

                OnyxShotLabels(role: $model.role, isLightOn: $model.isLightOn)
            }
            .padding(14)
            .frame(maxWidth: .infinity)
            // Dimming layer: clear glass alone is unreadable over a bright piece.
            .background(.black.opacity(0.35), in: hudShape)
            .scannerHudChrome(in: hudShape)

            Button {
                model.capture()
            } label: {
                OnyxShutterRing()
            }
            .disabled(!model.isReady)
            .opacity(model.isReady && !model.isBusy ? 1 : 0.5)
            .accessibilityLabel(Text("Capture"))
            .frame(maxWidth: .infinity)
            .overlay(alignment: .trailing) {
                Button {
                    isAskingRaw = true
                } label: {
                    Text("RAW photos")
                        .font(.system(size: 15, weight: .semibold))
                        .padding(.horizontal, 14)
                        .frame(minHeight: 44)
                        .background(.black.opacity(0.35), in: Capsule())
                        .scannerHudChrome(in: Capsule())
                }
            }
        }
        .disabled(model.isBusy)
    }

    private var hudShape: RoundedRectangle { RoundedRectangle(cornerRadius: 22, style: .continuous) }
}

/// What the next photo shows, for the scan and the RAW camera.
struct OnyxShotLabels: View {
    @Binding var role: OnyxScanModel.Role
    @Binding var isLightOn: Bool

    var body: some View {
        HStack(spacing: 10) {
            Menu {
                Picker("Photo of", selection: $role) {
                    ForEach(OnyxScanModel.Role.allCases, id: \.self) { role in
                        Text(LocalizedStringKey(role.rawValue.capitalized)).tag(role)
                    }
                }
            } label: {
                Text(LocalizedStringKey(role.rawValue.capitalized))
                    .readerButtonShape()
            }
            .accessibilityLabel(Text("Photo of"))

            Button {
                isLightOn.toggle()
            } label: {
                Label(
                    isLightOn ? "Light on" : "Light off",
                    systemImage: isLightOn ? "lightbulb.fill" : "lightbulb.slash"
                )
                .readerButtonShape()
            }
        }
    }
}

/// A 44 pt icon for the camera bars.
struct OnyxHudIcon: View {
    let name: String

    init(_ name: String) { self.name = name }

    var body: some View {
        Image(systemName: name)
            .font(.system(size: 16, weight: .semibold))
            .frame(width: 44, height: 44)
            .contentShape(Circle())
    }
}

private struct ScanCameraView: UIViewRepresentable {
    let session: ARSession

    func makeUIView(context: Context) -> ARView {
        let view = ARView(frame: .zero, cameraMode: .ar, automaticallyConfigureSession: false)
        view.session = session
        // Apple's own guide: asks to move the phone until the table is found, and again when the position is lost.
        let coaching = ARCoachingOverlayView(frame: view.bounds)
        coaching.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        coaching.goal = .horizontalPlane
        coaching.session = session
        view.addSubview(coaching)
        return view
    }

    func updateUIView(_ uiView: ARView, context: Context) {}
}
