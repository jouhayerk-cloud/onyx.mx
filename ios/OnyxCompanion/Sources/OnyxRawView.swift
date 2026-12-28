import AVFoundation
import AVKit
import SwiftUI

/// RAW photos of one item after its LiDAR scan: per shot the untouched DNG, a normal photo, the LiDAR depth, and the
/// tilt and orientation of the phone, all from the same moment. Camera positions come from the scan.
/// Always the wide lens, so the phone never switches lens by itself.
@MainActor
final class OnyxRawModel: NSObject, ObservableObject {
    enum Format: CaseIterable {
        case bayer12, proRaw12, proRaw48

        var isBayer: Bool { self == .bayer12 }

        var title: String {
            switch self {
            case .bayer12: "RAW 12 MP"
            case .proRaw12: "ProRAW 12 MP"
            case .proRaw48: "ProRAW 48 MP"
            }
        }
    }

    enum Control: CaseIterable {
        case iso, shutter, whiteBalance, focus
    }

    /// Nil: the angle of the phone decides.
    @Published var pickedRole: OnyxScanModel.Role?
    @Published private(set) var angleDown = 90.0
    /// The new light needs a new exposure, so the lock is released until the next shot.
    @Published var isLightOn = false { didSet { hold(false) } }
    @Published var format = Format.proRaw48
    @Published var isPieceMoved = false { didSet { if !photos.isEmpty { save() } } }
    @Published var message: String?
    @Published private(set) var formats: [Format] = []
    @Published private(set) var labels: [Control: String] = [:]
    @Published private(set) var photos: [OnyxTakenPhoto] = []
    @Published private(set) var status = ""
    @Published private(set) var isTooBright = false
    @Published private(set) var isReady = false
    @Published private(set) var isBusy = false
    /// The LiDAR camera is the same wide lens with depth beside it; off, the plain wide camera.
    @Published private(set) var usesLidar = true

    let item: ItemEntity
    let session = AVCaptureSession()
    private let folder: OnyxCaptureFolder?
    private let hasScan: Bool
    private let output = AVCapturePhotoOutput()
    private let frames = RawFrameReader()
    private let sensors = OnyxCaptureSensors()
    private let startedAt = Date.now
    private var device: AVCaptureDevice?
    private var isClosed = false
    /// Never reused, also not after a photo was deleted.
    private var lastNumber = 0
    private var manual: Set<Control> = []
    /// The camera keeps only a weak reference to whoever waits for the photo.
    private var waiting: RawShot?

    init(item: ItemEntity, folder: OnyxCaptureFolder?, hasScan: Bool) {
        self.item = item
        self.folder = folder
        self.hasScan = hasScan
    }

    // MARK: - Camera

    func start() async {
        guard await AVCaptureDevice.requestAccess(for: .video) else {
            message = String(localized: "Allow camera access in Settings to scan")
            return
        }
        guard device == nil else { return }
        sensors.startMotion()
        UIApplication.shared.isIdleTimerDisabled = true
        await open()
    }

    func setLidar(_ isOn: Bool) async {
        guard !isBusy, isOn != usesLidar else { return }
        isBusy = true
        defer { isBusy = false }
        usesLidar = isOn
        await open()
    }

    private func open() async {
        let session = session
        isReady = false
        device = nil
        formats = []
        manual = []
        if session.isRunning { await Task.detached { session.stopRunning() }.value }
        if let camera = AVCaptureDevice.default(usesLidar ? .builtInLiDARDepthCamera : .builtInWideAngleCamera, for: .video, position: .back),
           configure(camera) {
            // ARKit needs a moment to let go of the camera after the scan.
            for _ in 0..<5 where !isClosed {
                await Task.detached { session.startRunning() }.value
                try? await Task.sleep(for: .milliseconds(400))
                if isLive { break }
            }
            guard !isClosed else { return stop() }
            device = camera
            let raw = output.availableRawPhotoPixelFormatTypes
            formats = Format.allCases.filter { size(for: $0) != nil && raw.contains(where: $0.isBayer ? AVCapturePhotoOutput.isBayerRAWPixelFormat : AVCapturePhotoOutput.isAppleProRAWPixelFormat) }
        }
        guard !isClosed else { return stop() }
        if usesLidar, !isLive || formats.isEmpty {
            usesLidar = false
            message = String(localized: "This phone gives no RAW photos with LiDAR. They are saved without depth.")
            return await open()
        }
        guard isLive else {
            message = String(localized: "The camera did not start. Close and try again.")
            return
        }
        if let best = formats.last, !formats.contains(format) { format = best }
        if formats.isEmpty { message = String(localized: "This camera offers no RAW photos.") }
    }

    func stop() {
        isClosed = true
        sensors.stopMotion()
        UIApplication.shared.isIdleTimerDisabled = false
        let session = session
        Task.detached { session.stopRunning() }
    }

    private func configure(_ camera: AVCaptureDevice) -> Bool {
        let video = AVCaptureVideoDataOutput()
        guard let input = try? AVCaptureDeviceInput(device: camera) else { return false }
        session.beginConfiguration()
        session.inputs.forEach(session.removeInput)
        session.outputs.forEach(session.removeOutput)
        session.sessionPreset = .photo
        // sRGB, because the 3D scripts ignore colour profiles.
        session.automaticallyConfiguresCaptureDeviceForWideColor = false
        guard session.canAddInput(input), session.canAddOutput(output) else {
            session.commitConfiguration()
            return false
        }
        session.addInput(input)
        session.addOutput(output)
        video.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
        video.setSampleBufferDelegate(frames, queue: DispatchQueue(label: "onyx.raw.frames"))
        if session.canAddOutput(video) { session.addOutput(video) }
        session.commitConfiguration()

        // The camera has its photo format only now, and what follows depends on it.
        if usesLidar, !sensors.attach(to: session, camera: camera) { return false }
        if let connection = video.connection(with: .video), connection.isCameraIntrinsicMatrixDeliverySupported {
            connection.isCameraIntrinsicMatrixDeliveryEnabled = true
        }
        output.isAppleProRAWEnabled = output.isAppleProRAWSupported
        output.maxPhotoQualityPrioritization = .quality
        if let largest = camera.activeFormat.supportedMaxPhotoDimensions.max(by: { $0.width < $1.width }) {
            output.maxPhotoDimensions = largest
        }
        // iOS would turn the normal photo but never the DNG.
        if output.isCameraSensorOrientationCompensationSupported { output.isCameraSensorOrientationCompensationEnabled = false }
        if let connection = output.connection(with: .video), connection.isVideoRotationAngleSupported(0) { connection.videoRotationAngle = 0 }
        if (try? camera.lockForConfiguration()) != nil {
            if camera.activeFormat.supportedColorSpaces.contains(.sRGB) { camera.activeColorSpace = .sRGB }
            camera.videoZoomFactor = 1 // Bayer RAW crashes the app at any other zoom
            camera.unlockForConfiguration()
        }
        return true
    }

    /// Without a live connection the capture call crashes instead of failing.
    private var isLive: Bool { session.isRunning && output.connection(with: .video)?.isActive == true }

    /// 24 MP is left out: iOS delivers it only later, after extra processing.
    private func size(for format: Format) -> CMVideoDimensions? {
        let sizes = device?.activeFormat.supportedMaxPhotoDimensions ?? []
        return format == .proRaw48 ? sizes.first { $0.width >= 8000 } : sizes.min { $0.width < $1.width }
    }

    // MARK: - Manual settings

    func level(of control: Control) -> Double {
        guard let device else { return 0 }
        switch control {
        case .iso: return Self.position(Double(device.iso), in: isoRange(device))
        case .shutter: return Self.position(device.exposureDuration.seconds, in: shutterRange(device))
        case .whiteBalance: return (kelvin(device) - Self.kelvinRange.lowerBound) / (Self.kelvinRange.upperBound - Self.kelvinRange.lowerBound)
        case .focus: return Double(device.lensPosition)
        }
    }

    /// `level` runs from 0 to 1.
    func set(_ control: Control, to level: Double) {
        guard let device, (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        let level = min(max(level, 0), 1)
        switch control {
        case .iso, .shutter:
            guard device.isExposureModeSupported(.custom) else { return }
            // Outside the range of the format iOS ends the app.
            let isoLimits = isoRange(device)
            let iso = control == .iso ? Self.value(at: level, in: isoLimits) : Double(device.iso)
            let wanted = control == .shutter
                ? CMTime(seconds: Self.value(at: level, in: shutterRange(device)), preferredTimescale: 1_000_000)
                : device.exposureDuration
            let duration = min(max(wanted, device.activeFormat.minExposureDuration), device.activeFormat.maxExposureDuration)
            device.setExposureModeCustom(duration: duration, iso: min(max(Float(iso), device.activeFormat.minISO), device.activeFormat.maxISO))
            manual.formUnion([.iso, .shutter])
        case .whiteBalance:
            guard device.isLockingWhiteBalanceWithCustomDeviceGainsSupported else { return }
            let kelvin = Self.kelvinRange.lowerBound + level * (Self.kelvinRange.upperBound - Self.kelvinRange.lowerBound)
            let tint = device.temperatureAndTintValues(for: clamped(device.deviceWhiteBalanceGains, device)).tint
            let gains = device.deviceWhiteBalanceGains(for: .init(temperature: Float(kelvin), tint: tint))
            device.setWhiteBalanceModeLocked(with: clamped(gains, device))
            manual.insert(.whiteBalance)
        case .focus:
            guard device.isLockingFocusWithCustomLensPositionSupported else { return }
            device.setFocusModeLocked(lensPosition: Float(level))
            manual.insert(.focus)
        }
    }

    func setAutomatic() {
        manual = []
        hold(false)
        guard let device, (try? device.lockForConfiguration()) != nil else { return }
        if device.isFocusModeSupported(.continuousAutoFocus) { device.focusMode = .continuousAutoFocus }
        device.unlockForConfiguration()
    }

    /// Holds or frees the exposure and white balance the camera chose. What was set by hand stays.
    private func hold(_ isHeld: Bool) {
        guard let device, (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        let exposure: AVCaptureDevice.ExposureMode = isHeld ? .locked : .continuousAutoExposure
        let whiteBalance: AVCaptureDevice.WhiteBalanceMode = isHeld ? .locked : .continuousAutoWhiteBalance
        if !manual.contains(.iso), device.isExposureModeSupported(exposure) { device.exposureMode = exposure }
        if !manual.contains(.whiteBalance), device.isWhiteBalanceModeSupported(whiteBalance) { device.whiteBalanceMode = whiteBalance }
    }

    private static let kelvinRange = 2500.0...8000.0

    private func isoRange(_ device: AVCaptureDevice) -> ClosedRange<Double> {
        Double(device.activeFormat.minISO)...Double(device.activeFormat.maxISO)
    }

    private func shutterRange(_ device: AVCaptureDevice) -> ClosedRange<Double> {
        max(device.activeFormat.minExposureDuration.seconds, 1.0 / 8000)...device.activeFormat.maxExposureDuration.seconds
    }

    private func kelvin(_ device: AVCaptureDevice) -> Double {
        Double(device.temperatureAndTintValues(for: clamped(device.deviceWhiteBalanceGains, device)).temperature)
    }

    private func clamped(_ gains: AVCaptureDevice.WhiteBalanceGains, _ device: AVCaptureDevice) -> AVCaptureDevice.WhiteBalanceGains {
        let limit = { (gain: Float) in min(max(gain, 1), device.maxWhiteBalanceGain) }
        return .init(redGain: limit(gains.redGain), greenGain: limit(gains.greenGain), blueGain: limit(gains.blueGain))
    }

    /// ISO and shutter double from step to step, so the slider is logarithmic.
    private static func value(at level: Double, in range: ClosedRange<Double>) -> Double {
        range.lowerBound * pow(range.upperBound / range.lowerBound, level)
    }

    private static func position(_ value: Double, in range: ClosedRange<Double>) -> Double {
        min(max(log(value / range.lowerBound) / log(range.upperBound / range.lowerBound), 0), 1)
    }

    // MARK: - Live readings

    func refresh() {
        guard let device else { return }
        isReady = isLive && !formats.isEmpty && folder != nil
        isTooBright = frames.reading.clipped > 0.005
        if let gravity = sensors.gravity { angleDown = OnyxCaptureSensors.angles(gravity).down }
        let seconds = device.exposureDuration.seconds
        labels = [
            .iso: "\(Int(device.iso.rounded()))",
            .shutter: seconds >= 0.4 ? String(format: "%.1f s", seconds) : "1/\(Int((1 / max(seconds, 0.00001)).rounded()))",
            .whiteBalance: "\(Int((kelvin(device) / 50).rounded()) * 50) K",
            .focus: String(format: "%.2f", device.lensPosition),
        ]
        guard !isBusy, let gravity = sensors.gravity else { return }
        let (down, tilt) = OnyxCaptureSensors.angles(gravity)
        status = String(localized: "Angle \(Int(down.rounded()))°")
        // Seen from above there is no horizon to compare with.
        if abs(down) < 60 { status += " · " + String(localized: "Tilt \(Int(tilt.rounded()))°") }
        if usesLidar, let distance = sensors.distance, distance.isFinite { status += " · " + String(localized: "LiDAR \(Int(distance * 100)) cm") }
    }

    // MARK: - Photos

    func capture() {
        refresh()
        guard isReady, !isBusy, let folder, let device, let size = size(for: format) else { return }
        let isWanted = format.isBayer ? AVCapturePhotoOutput.isBayerRAWPixelFormat : AVCapturePhotoOutput.isAppleProRAWPixelFormat
        guard let raw = output.availableRawPhotoPixelFormatTypes.first(where: isWanted) else {
            message = String(localized: "This camera offers no RAW photos.")
            return
        }
        isBusy = true
        hold(true)
        let settings = AVCapturePhotoSettings(rawPixelFormatType: raw, processedFormat: [
            AVVideoCodecKey: AVVideoCodecType.jpeg,
            AVVideoCompressionPropertiesKey: [AVVideoQualityKey: 0.95],
        ])
        settings.photoQualityPrioritization = format.isBayer ? .speed : .quality // Bayer RAW accepts nothing else
        settings.maxPhotoDimensions = size

        let shot = lastNumber + 1
        let name = String(format: "raw_%03d", shot)
        let (role, turn) = (role, OnyxTakenPhoto.turn)
        let title = role.title + " · " + (isLightOn ? String(localized: "Light on") : String(localized: "Light off")) + " · " + format.title
        let reading = frames.reading
        var record: [String: Any] = [
            "shot": shot,
            "file": "\(name).dng",
            "preview": "\(name).jpg",
            "rawFormat": OnyxCaptureFormat.code(raw),
            "isProRaw": !format.isBayer,
            "role": role.rawValue,
            "group": role == .underside ? "turned" : "upright",
            "light": isLightOn ? "on" : "off",
            "takenAt": Date.now.ISO8601Format(),
            "undistorted": false,
            "rotationApplied": 0,
            "lens": reading.lens,
            "lensSize": reading.lensSize,
            "clippedShare": reading.clipped,
            "camera": OnyxCaptureFormat.cameraNotes(device),
        ]
        Task {
            let sensors = sensors
            let delegate = RawShot { sensors.freeze() }
            waiting = delegate
            defer { isBusy = false; waiting = nil; sensors.resume() }
            do {
                let taken = try await delegate.take(with: output, settings: settings)
                guard let dng = taken.first(where: \.isRawPhoto), let normal = taken.first(where: { !$0.isRawPhoto }) else {
                    throw OnyxCaptureError.encoding
                }
                let apple = normal.metadata[kCGImagePropertyMakerAppleDictionary as String] as? [String: Any]
                record["timestamp"] = dng.timestamp.seconds
                record["rawSize"] = [dng.resolvedSettings.rawPhotoDimensions.width, dng.resolvedSettings.rawPhotoDimensions.height]
                record["imageSize"] = [normal.resolvedSettings.photoDimensions.width, normal.resolvedSettings.photoDimensions.height]
                record["orientation"] = normal.metadata[kCGImagePropertyOrientation as String] as? Int ?? 0
                record["hasAppleGravityNote"] = apple?["8"] != nil
                record["exif"] = OnyxCaptureFormat.jsonSafe(normal.metadata[kCGImagePropertyExifDictionary as String] as? [String: Any] ?? [:])
                record.merge(sensors.motionNotes(for: dng, clock: session.synchronizationClock)) { _, new in new }
                let depth = usesLidar ? sensors.depth(for: dng) : nil
                if let depth {
                    record["depth"] = depth.picture.notes.merging(["file": "\(name)_depth.f32", "secondsFromPhoto": depth.gap]) { _, new in new }
                }
                let pixels = depth?.picture.pixels
                let small = try await Task.detached(priority: .userInitiated) {
                    if let pixels { try folder.write(pixels, "\(name)_depth.f32") }
                    // Exactly as the camera delivered them.
                    guard let raw = dng.fileDataRepresentation(), let jpeg = normal.fileDataRepresentation() else { throw OnyxCaptureError.encoding }
                    try folder.write(raw, "\(name).dng")
                    try folder.write(jpeg, "\(name).jpg")
                    return OnyxTakenPhoto.small(jpeg, turn: turn)
                }.value
                lastNumber = shot
                try folder.writeJSON(record, "\(name).json") // last: a shot without it is incomplete
                photos.append(OnyxTakenPhoto(id: name, title: title, image: small))
                save()
                // The photo is kept either way; its notes say how far off the depth is.
                if usesLidar, abs(depth?.gap ?? 1) > 0.1 { throw OnyxCaptureError.noDepth }
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } catch {
                UINotificationFeedbackGenerator().notificationOccurred(.error)
                message = error.localizedDescription
            }
        }
    }

    var role: OnyxScanModel.Role { pickedRole ?? .init(angleDown: angleDown) }

    func delete(_ id: String) {
        guard !isBusy, let folder else { return }
        do { try folder.remove(id) } catch { return message = error.localizedDescription }
        photos.removeAll { $0.id == id }
        save()
    }

    private func save() {
        guard let folder else { return }
        var notes: [String: Any] = [
            "format": 1,
            "tag": item.barcode,
            "startedAt": startedAt.ISO8601Format(),
            "savedAt": Date.now.ISO8601Format(),
            "shots": photos.count,
            "conventions": [
                "dng": "as delivered by the camera, sensor direction",
                "lens": "pixels of lensSize (the live picture), origin top left; scale by width to use it on the photo",
                "gravity": "unit vector pointing down, in camera axes: x right, y up, looks along -z, sensor direction",
                "gravityDevice": "the same vector in Core Motion device axes",
                "angleDown": "degrees the phone looks down: 0 level, 90 straight from above",
                "tilt": "degrees off the nearest upright or sideways hold",
                "attitude": "rows of Core Motion's rotation matrix, level reference axes (z up) to device axes; the same reference for all photos of this file",
                "rotationRate": "radians per second, device axes",
                "acceleration": "g without gravity, device axes",
                "depth": "float32 metres from the camera plane, little endian, rows without padding, NaN where nothing was measured, lined up with the photo",
                "distortionTable": "Apple's lens distortion magnification from the centre to the farthest corner, in pixels of the depth's lensSize",
                "secondsFromPhoto": "how much later than the photo it was measured",
                "clippedShare": "share of the live picture that is pure white",
            ],
        ]
        if hasScan { notes["pieceMovedSinceScan"] = isPieceMoved }
        notes.merge(OnyxCaptureFormat.phoneNotes()) { own, _ in own }
        do { try folder.writeJSON(notes, "raw.json") } catch { message = error.localizedDescription }
    }
}

/// One photo request; the camera calls back once per file and once at the end.
private final class RawShot: NSObject, AVCapturePhotoCaptureDelegate {
    private var photos: [AVCapturePhoto] = []
    private var failure: Error?
    private var finished: CheckedContinuation<[AVCapturePhoto], Error>?
    private let onExposed: @Sendable () -> Void

    init(onExposed: @escaping @Sendable () -> Void) { self.onExposed = onExposed }

    func photoOutput(_ output: AVCapturePhotoOutput, didCapturePhotoFor resolvedSettings: AVCaptureResolvedPhotoSettings) {
        onExposed()
    }

    func take(with output: AVCapturePhotoOutput, settings: AVCapturePhotoSettings) async throws -> [AVCapturePhoto] {
        try await withCheckedThrowingContinuation { continuation in
            finished = continuation
            output.capturePhoto(with: settings, delegate: self)
        }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        if let error { failure = error } else { photos.append(photo) }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: Error?) {
        if let error = error ?? failure { finished?.resume(throwing: error) } else { finished?.resume(returning: photos) }
        finished = nil
    }
}

/// Reads some of the live frames: how much is blown out, and the lens numbers.
private final class RawFrameReader: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    struct Reading {
        var clipped = 0.0
        var lens: [String: Float] = [:]
        var lensSize: [Int] = []
    }

    private let lock = NSLock()
    private var latest = Reading()
    private var count = 0

    var reading: Reading { lock.withLock { latest } }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        count += 1
        guard count % 10 == 0, let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        var reading = Reading(clipped: OnyxCaptureFormat.clipped(pixels), lensSize: OnyxCaptureFormat.size(pixels))
        if let matrix = CMGetAttachment(sampleBuffer, key: kCMSampleBufferAttachmentKey_CameraIntrinsicMatrix, attachmentModeOut: nil) as? Data,
           matrix.count >= MemoryLayout<matrix_float3x3>.size {
            reading.lens = OnyxCaptureFormat.lens(matrix.withUnsafeBytes { $0.loadUnaligned(as: matrix_float3x3.self) })
        }
        lock.withLock { latest = reading }
    }
}

// MARK: - Screen

/// Full-screen RAW camera, opened from the scan of the same item.
struct OnyxRawView: View {
    let onDismiss: () -> Void

    @StateObject private var model: OnyxRawModel
    @State private var control: OnyxRawModel.Control?
    @State private var level = 0.0
    @State private var isReviewing = false

    init(item: ItemEntity, folder: OnyxCaptureFolder?, hasScan: Bool, onDismiss: @escaping () -> Void) {
        self.onDismiss = onDismiss
        _model = StateObject(wrappedValue: OnyxRawModel(item: item, folder: folder, hasScan: hasScan))
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            RawCameraView(session: model.session, isReady: model.isReady)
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
            await model.start()
            while !Task.isCancelled {
                model.refresh()
                try? await Task.sleep(for: .milliseconds(250))
            }
        }
        .onDisappear { model.stop() }
        .onCameraCaptureEvent(isEnabled: !isReviewing) { if $0.phase == .ended { model.capture() } }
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
                Text(verbatim: model.item.captureTitle)
                    .font(.system(size: 16, weight: .semibold, design: .monospaced))
                Text("\(model.photos.count) RAW photos")
                    .font(.system(size: 13))
                    .opacity(0.75)
            }
            Spacer()
            Menu {
                Picker("File type", selection: $model.format) {
                    ForEach(model.formats, id: \.self) { Text(verbatim: $0.title).tag($0) }
                }
                Toggle("LiDAR depth", isOn: Binding(get: { model.usesLidar }, set: { isOn in Task { await model.setLidar(isOn) } }))
                Toggle("The piece was moved", isOn: $model.isPieceMoved)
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
                OnyxHudStatus(text: model.isTooBright ? String(localized: "Too bright: detail is lost") : model.status, isWarning: model.isTooBright)

                OnyxShotLabels(picked: $model.pickedRole, current: model.role, isLightOn: $model.isLightOn)

                HStack(spacing: 8) {
                    ForEach(OnyxRawModel.Control.allCases, id: \.self) { chip($0) }
                    Button {
                        control = nil
                        model.setAutomatic()
                    } label: {
                        Text("Auto").readerButtonShape()
                    }
                }

                if let control {
                    Slider(value: Binding(get: { level }, set: { level = $0; model.set(control, to: $0) }))
                        .frame(minHeight: 44)
                        .accessibilityLabel(name(control))
                        .accessibilityValue(Text(verbatim: model.labels[control] ?? ""))
                }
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
                    OnyxLastPhoto(photo: model.photos.last?.image)
                }
                .disabled(model.photos.isEmpty)
                .accessibilityLabel(Text("Look through the photos"))
            }
        }
        .disabled(model.isBusy)
    }

    private func chip(_ item: OnyxRawModel.Control) -> some View {
        Button {
            level = model.level(of: item)
            control = control == item ? nil : item
        } label: {
            VStack(spacing: 1) {
                name(item).font(.system(size: 11)).opacity(0.75)
                Text(verbatim: model.labels[item] ?? "–").font(.system(size: 13, weight: .semibold)).monospacedDigit()
            }
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(.white.opacity(control == item ? 0.34 : 0.16), in: Capsule())
            .contentShape(Capsule())
        }
        .accessibilityAddTraits(control == item ? .isSelected : [])
    }

    private func name(_ control: OnyxRawModel.Control) -> Text {
        switch control {
        case .iso: Text(verbatim: "ISO")
        case .shutter: Text("Shutter")
        case .whiteBalance: Text("Colour")
        case .focus: Text("Focus")
        }
    }

    private var hudShape: RoundedRectangle { RoundedRectangle(cornerRadius: 22, style: .continuous) }
}

private struct RawCameraView: UIViewRepresentable {
    let session: AVCaptureSession
    /// A new camera brings a new connection, which has to be turned again.
    let isReady: Bool

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.preview.session = session
        view.preview.videoGravity = .resizeAspect // the whole photo, nothing cut off
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) { uiView.setNeedsLayout() }

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }

        /// Runs on every rotation of the phone; the saved photos stay in sensor direction.
        override func layoutSubviews() {
            super.layoutSubviews()
            let angle: CGFloat = switch window?.windowScene?.effectiveGeometry.interfaceOrientation {
            case .landscapeRight: 0
            case .landscapeLeft: 180
            default: 90
            }
            guard let connection = preview.connection, connection.isVideoRotationAngleSupported(angle) else { return }
            connection.videoRotationAngle = angle
        }
    }
}
