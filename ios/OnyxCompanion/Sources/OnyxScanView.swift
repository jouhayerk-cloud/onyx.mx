import ARKit
import AVKit
import RealityKit
import SwiftUI

/// What a finished scan gives to the Add Item form.
struct OnyxScanResult: Sendable {
    let folder: OnyxCaptureFolder
    /// The few photos that show the piece best, by file name. The files are in sensor direction.
    let best: [(name: String, orientation: UIImage.Orientation)]
    /// Hand-measured centimetres, as typed.
    let tape: OnyxScanModel.Sizes
    let isFirstPiece: Bool
    let points: [simd_float3]
    let middle: simd_float3?

    /// Long side, short side and height in centimetres. Takes up to a second.
    func measure() -> simd_float3? { middle.flatMap { OnyxPiece.find(in: points, around: $0)?.size } }
}

/// One LiDAR scan of an item: each shot saves a photo with its camera position, lens numbers, gravity and depth.
@MainActor
final class OnyxScanModel: NSObject, ObservableObject {
    enum Role: String, CaseIterable {
        case top, side, low, end, underside, back, edge, detail

        /// The view that fits how far the phone looks down: 0 level, 90 straight from above.
        init(angleDown: Double) { self = angleDown >= 65 ? .top : angleDown < 15 ? .low : .side }

        var title: String {
            switch self {
            case .top: String(localized: "Top")
            case .side: String(localized: "Side")
            case .low: String(localized: "Low")
            case .end: String(localized: "End")
            case .underside: String(localized: "Underside")
            case .back: String(localized: "Back")
            case .edge: String(localized: "Edge")
            case .detail: String(localized: "Detail")
            }
        }
    }

    /// Hand-measured centimetres, as typed.
    struct Sizes: Sendable {
        var length = ""
        var width = ""
        var height = ""
        var marker = ""
    }

    /// Nil: the angle of the phone decides.
    @Published var pickedRole: Role? { didSet { if pickedRole != nil { isAuto = false } } }
    /// Takes a photo by itself from every new side, once the first photo has shown where the piece is.
    @Published var isAuto = false { didSet { if isAuto { pickedRole = nil } } }
    @Published private(set) var angleDown = 90.0
    /// The new light needs a new exposure, so the lock is released until the next shot.
    @Published var isLightOn = false {
        didSet {
            setExposureLocked(false)
            guide.isLightOn = isLightOn
        }
    }
    @Published var sizes = Sizes()
    @Published var setPiece: OnyxSetPiece {
        didSet {
            if setPiece.number > setPiece.count { setPiece.number = setPiece.count }
            saveSizes()
        }
    }
    @Published var message: String?
    @Published private(set) var photos: [OnyxTakenPhoto] = []
    @Published private(set) var guide = OnyxScanGuide()
    /// Unwrapped, so the ring never spins back at north.
    @Published private(set) var heading: Float = 0
    /// Depth pictures recorded between the photos.
    @Published private(set) var recorded = 0
    @Published private(set) var status = ""
    @Published private(set) var isWarning = false
    @Published private(set) var isReady = false
    @Published private(set) var isBusy = false
    @Published private(set) var isExposureLocked = false

    let item: ItemEntity
    let session = ARSession()
    let folder: OnyxCaptureFolder?
    private let startedAt = Date.now
    /// Never reused, also not after a photo was deleted.
    private var lastNumber = 0
    private var distance: Float = 0.6
    private var lastPose: (pose: simd_float4x4, time: TimeInterval)?
    /// How far the picture moves during one exposure, as a share of its width.
    private var blur: Float = 0
    /// 1.5 and 6 pixels of a picture 1920 wide: up to the first a photo is sharp, up to the second still usable.
    private static let sharp: Float = 1.5 / 1920
    private static let usable: Float = 6 / 1920
    /// Since when the phone knows its position without a break.
    private var steadySince: TimeInterval?
    /// Since when the phone looks at a side without a photo.
    private var newSideSince: TimeInterval?
    private var recorder: OnyxDepthRecorder?
    private var lastRecord: (pose: simd_float4x4, time: TimeInterval)?
    /// Photos taken after the piece was turned over. From then on it lies elsewhere, so nothing is recorded by itself.
    private var turned: Set<String> = []
    /// LiDAR points of the piece and its table, for its size.
    private var points: [simd_float3] = []
    /// Where the piece is, from those points. Nil before the first photo, and for a piece against a wall.
    private var piece: OnyxPiece?
    private var isFinding = false
    /// Two thirds of the light the phone would choose: burnt-out white stone has lost its veins for good.
    private static let darker: Float = -0.7
    private var isTurned: Bool { pickedRole == .underside || !turned.isEmpty }

    var role: Role { pickedRole ?? Role(angleDown: angleDown) }

    init(item: ItemEntity, pieces: Int) {
        self.item = item
        setPiece = OnyxCaptureFolder.nextPiece(of: item.barcode, count: pieces)
        folder = OnyxCaptureFolder(tag: item.barcode)
        recorder = folder.map(OnyxDepthRecorder.init)
    }

    static var isSupported: Bool { ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) }

    /// Nil when nothing was photographed.
    var result: OnyxScanResult? {
        guard let folder, folder.photoCount > 0 else { return nil }
        // From above and three different sides, once with the light off and once with it on.
        var shown = Set<Int>(), best: [OnyxTakenPhoto] = []
        for light in [false, true] {
            let views = guide.views.filter { $0.isLightOn == light }
            let order = [Role.top, .side, .low].flatMap { round in views.filter { $0.round == round } }
            let last = best.count + 4
            for view in order where best.count < last {
                guard let photo = photos.first(where: { $0.id == view.id && !$0.isBlurred }) else { continue }
                let quarter = view.round == .top ? 4 : OnyxScanGuide.side(guide.heading(of: view.eye) ?? 0) / 2
                if shown.insert(quarter + (light ? 5 : 0)).inserted { best.append(photo) }
            }
        }
        return OnyxScanResult(folder: folder, best: best.map { ("\($0.id).jpg", $0.orientation) }, tape: sizes, isFirstPiece: setPiece.number == 1, points: points, middle: guide.middle)
    }

    func start() {
        guard Self.isSupported else {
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
        steadySince = nil
        session.run(configuration)
        UIApplication.shared.isIdleTimerDisabled = true
    }

    func stop() {
        // Best effort: the file written after the last shot is complete, this one only has later position corrections.
        if !photos.isEmpty { try? writeSession() }
        session.pause()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    /// `canShoot` is false while something covers the camera picture.
    func refresh(canShoot: Bool) {
        guard let frame = session.currentFrame else { return }
        let camera = frame.camera
        if let metres = frame.sceneDepth.flatMap({ OnyxCaptureFormat.distance($0.depthMap) }) { distance = metres }
        let hasJumped = measureBlur(camera, at: frame.timestamp)
        guard !isBusy else { return }
        if !isExposureLocked { darken() }
        let wasReady = isReady
        isReady = false
        isWarning = false
        if case .normal = camera.trackingState, !hasJumped, ProcessInfo.processInfo.systemUptime - frame.timestamp < 0.5 {
            steadySince = steadySince ?? frame.timestamp
        } else {
            steadySince = nil
            if wasReady { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
        }
        switch camera.trackingState {
        case .normal:
            // Right after ARKit finds its position it may still correct it, and a photo would be saved in the wrong place.
            guard let steadySince, frame.timestamp - steadySince >= 1.5 else {
                status = String(localized: "Finding the position. One moment.")
                return
            }
            isReady = folder != nil
            angleDown = Self.angleDown(camera.transform)
            let eye = Self.eye(camera.transform)
            if let now = guide.heading(of: eye) { heading += remainder(now - heading, 2 * .pi) }
            // To the nearest part of the piece; without one, to the middle of the photos.
            let aim = piece?.aim(camera.transform)
                ?? guide.middle.map { simd_dot(simd_normalize($0 - eye), simd_normalize(Self.target(camera.transform, 1) - eye)) } ?? -1
            if aim > cos(25 * .pi / 180) { record(frame) }

            let isTooClose = distance < 0.3
            let isCut = isCut(camera, eye)
            let isTooBright = OnyxCaptureFormat.clipped(frame.capturedImage) > 0.005
            let isTaken = guide.isTaken(from: eye, within: isAuto ? 30 : 12, of: piece)
            let isAimed = aim > cos((piece == nil ? 15 : 5) * .pi / 180)
            let hasSides = guide.covered(.side).count == OnyxScanGuide.sides, hasLow = guide.covered(.low).count == OnyxScanGuide.sides
            isWarning = isTooClose || isCut || isTooBright
            status = if isTooClose {
                String(localized: "Too close: move back a little")
            } else if isCut {
                String(localized: "The piece is cut off: move back")
            } else if isTooBright {
                String(localized: "Too bright: detail is lost")
            } else if isAuto, photos.isEmpty {
                String(localized: "Take the first photo yourself")
            } else if hasSides, hasLow, !isTurned {
                String(localized: "All sides have a photo")
            } else if hasSides, !isTurned, role == .side {
                String(localized: "Now once around at table height")
            } else if isTaken {
                String(localized: "Photo taken from here. Walk on.")
            } else if isAuto, !isAimed {
                String(localized: "Point at the piece")
            } else if isAuto, blur > Self.sharp {
                String(localized: "Hold still")
            } else {
                String(localized: "Angle \(Int(angleDown.rounded()))°") + " · \(Int(distance * 100)) cm"
            }
            // Polished stone always has some white highlights, so brightness only warns.
            guard isAuto, canShoot, message == nil, !photos.isEmpty, !isTurned, !isTooClose, !isCut, !isTaken, isAimed else {
                newSideSince = nil
                return
            }
            newSideSince = newSideSince ?? frame.timestamp
            // A hand that never gets quite still still gives a usable photo.
            let isPatient = frame.timestamp - (newSideSince ?? frame.timestamp) > 2
            if blur <= (isPatient ? Self.usable : Self.sharp) { capture() }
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

    private static func angleDown(_ pose: simd_float4x4) -> Double {
        Double(asin(min(max(pose.columns.2.y, -1), 1)) * 180 / .pi)
    }

    private static func eye(_ pose: simd_float4x4) -> simd_float3 {
        simd_float3(pose.columns.3.x, pose.columns.3.y, pose.columns.3.z)
    }

    /// What the camera looks at, `metres` ahead of it.
    private static func target(_ pose: simd_float4x4, _ metres: Float) -> simd_float3 {
        eye(pose) - metres * simd_float3(pose.columns.2.x, pose.columns.2.y, pose.columns.2.z)
    }

    /// At most five depth pictures a second, and only from a new place.
    private func record(_ frame: ARFrame) {
        guard !photos.isEmpty, !isTurned, recorded < 1500, let recorder,
              ProcessInfo.processInfo.thermalState.rawValue < ProcessInfo.ThermalState.serious.rawValue,
              let depth = frame.sceneDepth, let confidence = depth.confidenceMap,
              CVPixelBufferGetPixelFormatType(depth.depthMap) == kCVPixelFormatType_DepthFloat32 else { return }
        let pose = frame.camera.transform
        if let lastRecord {
            let moved = simd_distance(Self.eye(pose), Self.eye(lastRecord.pose))
            let turned = simd_dot(pose.columns.2, lastRecord.pose.columns.2)
            guard frame.timestamp - lastRecord.time >= 0.2, moved > 0.03 || turned < cos(3 * .pi / 180) else { return }
        }
        let name = String(format: "walk_%04d.z", recorded + 1)
        let notes: [String: Any] = [
            "file": name,
            "size": OnyxCaptureFormat.size(depth.depthMap),
            "timestamp": frame.timestamp,
            "pose": OnyxCaptureFormat.rows(pose),
            "lens": OnyxCaptureFormat.lens(frame.camera.intrinsics),
            "lensSize": [frame.camera.imageResolution.width, frame.camera.imageResolution.height],
        ]
        guard JSONSerialization.isValidJSONObject(notes), let line = try? JSONSerialization.data(withJSONObject: notes) else { return }
        recorded += 1
        lastRecord = (pose, frame.timestamp)
        addPoints(depth, confidence, frame.camera, step: 4)
        if recorded % 10 == 0 { findPiece() }
        // Copied here: ARKit stops when its own buffers are held.
        let picture = OnyxDepthRecorder.Picture(
            name: name,
            depth: OnyxCaptureFormat.packed(depth.depthMap, bytesPerPixel: 4),
            confidence: OnyxCaptureFormat.packed(confidence, bytesPerPixel: 1),
            notes: line
        )
        Task {
            do {
                try await recorder.save(picture)
            } catch {
                self.recorder = nil // a full phone would fail five times a second
                message = error.localizedDescription
            }
        }
    }

    private func addPoints(_ depth: ARDepthData, _ confidence: CVPixelBuffer, _ camera: ARCamera, step: Int) {
        points += OnyxCaptureFormat.points(
            depth.depthMap, confidence, pose: camera.transform, lens: camera.intrinsics, lensSize: camera.imageResolution, step: step
        )
        // At most 6 MB. The older half thins out, so the end of a long walk still counts.
        if points.count > 400_000 { points = stride(from: 0, to: points.count, by: 2).map { points[$0] } }
    }

    private func findPiece() {
        guard !isFinding, let middle = guide.middle else { return }
        isFinding = true
        let points = points
        Task {
            piece = await Task.detached(priority: .utility) {
                OnyxPiece.find(in: stride(from: 0, to: points.count, by: max(points.count / 40_000, 1)).map { points[$0] }, around: middle)
            }.value
            isFinding = false
        }
    }

    /// Close to a long piece, and for a detail, a photo is meant to show only a part.
    private func isCut(_ camera: ARCamera, _ eye: simd_float3) -> Bool {
        guard let piece, !isTurned, [.top, .side, .low].contains(role), !(piece.isLong && piece.distance(to: eye) < 1) else { return false }
        let size = camera.imageResolution
        return piece.isCut(camera.transform, lens: camera.intrinsics, width: Float(size.width), height: Float(size.height))
    }

    private func darken() {
        guard let device = ARWorldTrackingConfiguration.configurableCaptureDeviceForPrimaryCamera,
              abs(device.exposureTargetBias - Self.darker) > 0.05, device.minExposureTargetBias <= Self.darker,
              (try? device.lockForConfiguration()) != nil else { return }
        device.setExposureTargetBias(Self.darker, completionHandler: nil)
        device.unlockForConfiguration()
    }

    /// True when the position jumped, which means ARKit has just corrected it.
    private func measureBlur(_ camera: ARCamera, at time: TimeInterval) -> Bool {
        defer { lastPose = (camera.transform, time) }
        guard let last = lastPose, time > last.time else { return false }
        let target = simd_float4(Self.target(camera.transform, distance), 1)
        let spot = { (pose: simd_float4x4) -> simd_float2 in
            let point = pose.inverse * target
            return simd_float2(point.x, point.y) / point.z
        }
        let moved = simd_distance(spot(camera.transform), spot(last.pose)) * camera.intrinsics[0][0] / Float(camera.imageResolution.width)
        blur = moved * Float(camera.exposureDuration / (time - last.time))
        return time - last.time < 0.3 && simd_distance(Self.eye(camera.transform), Self.eye(last.pose)) > 0.5
    }

    func capture() {
        guard isReady, !isBusy, let folder else { return }
        isBusy = true
        setExposureLocked(true)
        let shot = lastNumber + 1
        let name = String(format: "scan_%03d", shot)
        let (pickedRole, isLightOn, turn) = (pickedRole, isLightOn, OnyxTakenPhoto.turn)
        Task {
            defer { isBusy = false }
            do {
                // Wait for a steady hand, a second at most.
                for _ in 0..<10 where blur > Self.sharp {
                    status = String(localized: "Hold still")
                    try await Task.sleep(for: .milliseconds(100))
                }
                let blur = blur
                let settings = session.configuration?.videoFormat.defaultPhotoSettings
                let frame = try await session.captureHighResolutionFrame(using: settings)
                guard case .normal = frame.camera.trackingState else { throw OnyxCaptureError.trackingLost }
                // The photo's own frame may come without depth; then the live frame's depth, with its own time and position.
                guard let depthFrame = frame.sceneDepth == nil ? session.currentFrame : frame,
                      let depth = depthFrame.sceneDepth,
                      let confidence = depth.confidenceMap else { throw OnyxCaptureError.noDepth }
                session.add(anchor: ARAnchor(name: name, transform: frame.camera.transform))
                let pose = frame.camera.transform
                let role = pickedRole ?? Role(angleDown: Self.angleDown(pose))

                let record: [String: Any] = [
                    "shot": shot,
                    "file": "\(name).jpg",
                    "role": role.rawValue,
                    "group": role == .underside ? "turned" : "upright",
                    "light": isLightOn ? "on" : "off",
                    "takenAt": Date.now.ISO8601Format(),
                    "blurShare": blur,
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
                let (jpeg, small) = try await Task.detached(priority: .userInitiated) {
                    let jpeg = try OnyxCaptureFormat.jpeg(photo)
                    return (jpeg, OnyxTakenPhoto.small(jpeg, turn: turn))
                }.value
                lastNumber = shot
                try folder.write(jpeg, "\(name).jpg")
                try folder.write(OnyxCaptureFormat.packed(depth.depthMap, bytesPerPixel: 4), "\(name)_depth.f32")
                try folder.write(OnyxCaptureFormat.packed(confidence, bytesPerPixel: 1), "\(name)_conf.u8")
                try folder.writeJSON(record, "\(name).json") // last: a shot without it is incomplete
                let isBlurred = blur > Self.usable
                let title = role.title + " · " + (isLightOn ? String(localized: "Light on") : String(localized: "Light off"))
                    + (isBlurred ? " · " + String(localized: "Blurred") : "")
                photos.append(OnyxTakenPhoto(id: name, title: title, image: small, orientation: turn, isBlurred: isBlurred))
                let metres = OnyxCaptureFormat.distance(depth.depthMap) ?? distance
                // Turned over, the piece has other sides than the ring shows.
                if role == .underside {
                    turned.insert(name)
                } else {
                    if turned.isEmpty { addPoints(depth, confidence, depthFrame.camera, step: 2) }
                    // A close-up from above must not move the middle, so only "Top" counts as one.
                    let round: Role = role == .top ? .top : role == .low || Self.angleDown(pose) < 15 ? .low : .side
                    guide.views.append(.init(id: name, eye: Self.eye(pose), target: Self.target(pose, metres), round: round, isLightOn: isLightOn))
                    findPiece()
                }
                try writeSession()
                UINotificationFeedbackGenerator().notificationOccurred(isBlurred ? .warning : .success)
            } catch {
                UINotificationFeedbackGenerator().notificationOccurred(.error)
                message = error.localizedDescription
            }
        }
    }

    func delete(_ id: String) {
        guard !isBusy, let folder else { return }
        do {
            try folder.remove(id)
            session.currentFrame?.anchors.filter { $0.name == id }.forEach(session.remove)
            photos.removeAll { $0.id == id }
            guide.views.removeAll { $0.id == id }
            turned.remove(id)
            try writeSession()
        } catch {
            message = error.localizedDescription
        }
    }

    func saveSizes() {
        guard !photos.isEmpty else { return } // the first shot writes them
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
        guard photos.isEmpty, !isBusy else { return } // it stops the scan, and the positions would start again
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
            "itemId": item.id,
            "shape": item.shape,
            "listedSize": item.size,
            "measuredCm": measured,
            "piece": ["number": setPiece.number, "of": setPiece.count],
            "startedAt": startedAt.ISO8601Format(),
            "savedAt": Date.now.ISO8601Format(),
            "shots": photos.count,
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
                "walk": "walk.jsonl: one line per walk_NNNN.z, which is raw DEFLATE of the depth as float16 metres, then the confidence as uint8",
                "blurShare": "how far the picture moved during the exposure, as a share of its width",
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

/// Full-screen LiDAR scan of the item that is open in the web app, or of the one being added.
struct OnyxScanSheet: View {
    let onDismiss: () -> Void
    private let onFinish: ((OnyxScanResult) -> Void)?

    @StateObject private var model: OnyxScanModel
    @State private var isMeasuring = false
    @State private var isAskingRaw = false
    @State private var isReviewing = false
    @State private var isRawPass = false

    init(request: OnyxHardwareHub.CaptureRequest, onDismiss: @escaping () -> Void) {
        self.onDismiss = onDismiss
        onFinish = request.onFinish
        _model = StateObject(wrappedValue: OnyxScanModel(item: request.item, pieces: request.pieces))
    }

    private func close() {
        if let onFinish, let result = model.result { onFinish(result) }
        onDismiss()
    }

    var body: some View {
        if isRawPass {
            // The scan has left the screen and stopped: ARKit and the RAW camera cannot run together.
            OnyxRawView(item: model.item, folder: model.folder, hasScan: !model.photos.isEmpty, onDismiss: close)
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
                model.refresh(canShoot: !isReviewing && !isMeasuring && !isAskingRaw)
                try? await Task.sleep(for: .milliseconds(100))
            }
        }
        .onDisappear { model.stop() }
        // The volume buttons take the photo too, which shakes the phone less.
        .onCameraCaptureEvent(isEnabled: !isReviewing) { if $0.phase == .ended { model.capture() } }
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
            let sides = OnyxScanGuide.sides - model.guide.covered(.side).count, low = OnyxScanGuide.sides - model.guide.covered(.low).count
            // A piece against a wall never gets all sides, so ask only once someone walked around it.
            if sides + low > 0, sides < 6 { Text("Still without a photo: \(sides) of 8 sides, and \(low) of 8 at table height.") }
            Text("Leave the piece exactly where it is. You cannot add scan photos afterwards.")
        }
        .sheet(isPresented: $isReviewing) { OnyxShotReview(photos: model.photos, onDelete: model.delete) }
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
                Text(verbatim: model.item.captureTitle + (model.setPiece.count > 1 ? " · \(model.setPiece.number)/\(model.setPiece.count)" : ""))
                    .font(.system(size: 16, weight: .semibold, design: .monospaced))
                Text("\(model.photos.count) photos · \(model.recorded) LiDAR")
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
                Menu("Set of pieces") {
                    Picker("Pieces in the set", selection: $model.setPiece.count) {
                        ForEach(OnyxSetPiece.counts, id: \.self) { Text(verbatim: "\($0)").tag($0) }
                    }
                    .pickerStyle(.menu)
                    if model.setPiece.count > 1 {
                        Picker("This piece", selection: $model.setPiece.number) {
                            ForEach(1...model.setPiece.count, id: \.self) { Text(verbatim: "\($0)").tag($0) }
                        }
                        .pickerStyle(.menu)
                    }
                }
                Button("Phone check") { model.checkPhone() }
                    .disabled(!model.photos.isEmpty)
            } label: {
                OnyxHudIcon("ellipsis")
            }
            .accessibilityLabel(Text("More"))
            let isForm = onFinish != nil && !model.photos.isEmpty
            Button(action: close) {
                OnyxHudIcon(isForm ? "checkmark" : "xmark")
            }
            .accessibilityLabel(isForm ? Text("Use this scan") : Text("Close"))
        }
        .disabled(model.isBusy)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .scannerHudChrome(in: Capsule())
    }

    private var bottomHUD: some View {
        VStack(spacing: 14) {
            VStack(spacing: 12) {
                OnyxHudStatus(text: model.status, isWarning: model.isWarning)

                HStack(spacing: 10) {
                    OnyxShotLabels(picked: $model.pickedRole, current: model.role, isLightOn: $model.isLightOn)
                    Button {
                        model.isAuto.toggle()
                    } label: {
                        Label("Auto", systemImage: model.isAuto ? "a.circle.fill" : "a.circle")
                            .readerButtonShape()
                            .background(.white.opacity(model.isAuto ? 0.2 : 0), in: Capsule())
                    }
                    .accessibilityLabel(Text("Automatic photos"))
                    .accessibilityAddTraits(model.isAuto ? .isSelected : [])
                }
                .minimumScaleFactor(0.75)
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
            .overlay(alignment: .leading) {
                Button {
                    isReviewing = true
                } label: {
                    OnyxSidesRing(photo: model.photos.last?.image, side: model.guide.covered(.side), low: model.guide.covered(.low), heading: model.heading)
                }
                .disabled(model.photos.isEmpty)
                .accessibilityLabel(Text("Look through the photos"))
                .accessibilityValue(Text("\(model.guide.covered(.side).count) of 8 sides, \(model.guide.covered(.low).count) of 8 at table height"))
            }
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
    /// Nil: `current` follows the angle of the phone.
    @Binding var picked: OnyxScanModel.Role?
    let current: OnyxScanModel.Role
    @Binding var isLightOn: Bool

    var body: some View {
        HStack(spacing: 10) {
            Menu {
                Picker("Photo of", selection: $picked) {
                    Text("Automatic").tag(OnyxScanModel.Role?.none)
                    ForEach(OnyxScanModel.Role.allCases, id: \.self) { role in
                        Text(verbatim: role.title).tag(Optional(role))
                    }
                }
            } label: {
                Label(current.title, systemImage: picked == nil ? "gyroscope" : "pin.fill")
                    .readerButtonShape()
            }
            .accessibilityLabel(Text("Photo of"))
            .accessibilityValue(Text(verbatim: current.title))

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

/// One line over the shutter: what the camera sees, or what to change.
struct OnyxHudStatus: View {
    let text: String
    let isWarning: Bool

    var body: some View {
        HStack(spacing: 6) {
            if isWarning { Image(systemName: "exclamationmark.triangle.fill") }
            Text(verbatim: text).monospacedDigit()
        }
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(isWarning ? .yellow : .white)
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
