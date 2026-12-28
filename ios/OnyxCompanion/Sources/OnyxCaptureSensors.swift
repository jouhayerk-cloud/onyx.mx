import AVFoundation
import CoreMotion

/// The last second of LiDAR pictures and motion readings, so a RAW photo can be saved with those of its own moment.
///
/// Apple puts no depth inside a ProRAW photo (WWDC21, session 10160). The LiDAR camera streams it beside the photos
/// instead: the same wide lens, with depth already lined up with its picture.
final class OnyxCaptureSensors: NSObject, AVCaptureDepthDataOutputDelegate, @unchecked Sendable {
    struct Depth {
        /// On the clock of the camera session.
        let time: CMTime
        /// Float32 metres, rows without padding; NaN where the LiDAR saw nothing.
        let pixels: Data
        let notes: [String: Any]
        /// Metres at the middle of the picture.
        let distance: Float
    }

    private let lock = NSLock()
    private let motion = CMMotionManager()
    private var depths: [Depth] = []
    private var motions: [CMDeviceMotion] = []
    private var fullAt = TimeInterval.infinity

    var gravity: CMAcceleration? { lock.withLock { motions.last?.gravity } }
    var distance: Float? { lock.withLock { depths.last?.distance } }

    // MARK: - Filling

    func startMotion() {
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        motion.deviceMotionUpdateInterval = 0.01
        motion.startDeviceMotionUpdates(using: .xArbitraryZVertical, to: queue) { [weak self] reading, _ in
            guard let self, let reading, isFilling else { return }
            lock.withLock { self.motions = self.motions.suffix(299) + [reading] }
        }
    }

    func stopMotion() { motion.stopDeviceMotionUpdates() }

    /// Adds the LiDAR stream to a session that already has `camera`. False when the camera has no depth beside its photos.
    func attach(to session: AVCaptureSession, camera: AVCaptureDevice) -> Bool {
        lock.withLock { depths = [] }
        let output = AVCaptureDepthDataOutput()
        let width = { (format: AVCaptureDevice.Format) in CMVideoFormatDescriptionGetDimensions(format.formatDescription).width }
        let formats = [camera.activeFormat] + camera.formats.filter(\.isHighestPhotoQualitySupported).sorted { width($0) > width($1) }
        guard let format = formats.first(where: { !$0.supportedDepthDataFormats.isEmpty }),
              let depth = format.supportedDepthDataFormats.max(by: { width($0) < width($1) }),
              (try? camera.lockForConfiguration()) != nil else { return false }
        defer { camera.unlockForConfiguration() }
        if format != camera.activeFormat { camera.activeFormat = format }
        guard session.canAddOutput(output) else { return false }
        session.addOutput(output)
        guard let connection = output.connection(with: .depthData), camera.activeFormat.supportedDepthDataFormats.contains(depth) else { return false }
        camera.activeDepthDataFormat = depth
        if connection.isVideoRotationAngleSupported(0) { connection.videoRotationAngle = 0 }
        output.isFilteringEnabled = false // measured values only; iOS would invent the missing ones
        output.setDelegate(self, callbackQueue: DispatchQueue(label: "onyx.capture.depth"))
        return true
    }

    func depthDataOutput(_ output: AVCaptureDepthDataOutput, didOutput depthData: AVDepthData, timestamp: CMTime, connection: AVCaptureConnection) {
        guard isFilling else { return }
        let map = depthData.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32).depthDataMap
        // Copied: iOS stops the stream when its own buffers are held.
        let pixels = OnyxCaptureFormat.packed(map, bytesPerPixel: 4)
        let size = OnyxCaptureFormat.size(map)
        let middle = (size[1] / 2 * size[0] + size[0] / 2) * 4
        guard pixels.count == size[0] * size[1] * 4, middle < pixels.count else { return }
        var notes: [String: Any] = [
            "pixelFormat": OnyxCaptureFormat.code(kCVPixelFormatType_DepthFloat32),
            "size": size,
            "timestamp": timestamp.seconds,
            "filtered": depthData.isDepthDataFiltered,
            "quality": depthData.depthDataQuality == .high ? "high" : "low",
            "accuracy": depthData.depthDataAccuracy == .absolute ? "absolute" : "relative",
        ]
        if let lens = depthData.cameraCalibrationData {
            notes["lens"] = OnyxCaptureFormat.lens(lens.intrinsicMatrix)
            notes["lensSize"] = [Int(lens.intrinsicMatrixReferenceDimensions.width), Int(lens.intrinsicMatrixReferenceDimensions.height)]
            notes["distortionCenter"] = [Double(lens.lensDistortionCenter.x), Double(lens.lensDistortionCenter.y)]
            notes["distortionTable"] = Self.floats(lens.lensDistortionLookupTable)
            notes["inverseDistortionTable"] = Self.floats(lens.inverseLensDistortionLookupTable)
        }
        let distance = pixels.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: middle, as: Float.self) }
        let picture = Depth(time: timestamp, pixels: pixels, notes: notes, distance: distance)
        lock.withLock { depths = depths.suffix(29) + [picture] }
    }

    private static func floats(_ data: Data?) -> [Float] {
        guard let data else { return [] }
        return data.withUnsafeBytes { bytes in
            stride(from: 0, to: bytes.count - 3, by: 4).map { bytes.loadUnaligned(fromByteOffset: $0, as: Float.self) }
        }
    }

    private var isFilling: Bool { lock.withLock { ProcessInfo.processInfo.systemUptime < fullAt } }

    // MARK: - Reading

    /// Call right after the exposure: a ProRAW photo is ready only seconds later, and its readings must still be here.
    func freeze() { lock.withLock { fullAt = ProcessInfo.processInfo.systemUptime + 0.3 } }

    func resume() { lock.withLock { fullAt = .infinity } }

    /// The LiDAR picture closest to a photo, with how many seconds lie between them.
    func depth(for photo: AVCapturePhoto) -> (picture: Depth, gap: Double)? {
        let gap = { (picture: Depth) in (picture.time - photo.timestamp).seconds }
        return lock.withLock { depths.min { abs(gap($0)) < abs(gap($1)) } }.map { ($0, gap($0)) }.flatMap { $0.1.isFinite ? $0 : nil }
    }

    /// Tilt, orientation and movement of the phone at a photo.
    func motionNotes(for photo: AVCapturePhoto, clock: CMClock?) -> [String: Any] {
        // Core Motion counts in host time.
        let host = CMClockGetHostTimeClock()
        let time = CMSyncConvertTime(photo.timestamp, from: clock ?? host, to: host).seconds
        guard time.isFinite, let reading = lock.withLock({ motions.min { abs($0.timestamp - time) < abs($1.timestamp - time) } }) else { return [:] }
        let (g, m, r, a) = (reading.gravity, reading.attitude.rotationMatrix, reading.rotationRate, reading.userAcceleration)
        let angles = Self.angles(g)
        return [
            "gravityDevice": [g.x, g.y, g.z],
            // The sensor's long side runs down the phone: camera x is minus device y, camera y is device x.
            "gravity": [-g.y, g.x, g.z],
            "angleDown": angles.down,
            "tilt": angles.tilt,
            "motion": [
                "attitude": [[m.m11, m.m12, m.m13], [m.m21, m.m22, m.m23], [m.m31, m.m32, m.m33]],
                "rotationRate": [r.x, r.y, r.z],
                "acceleration": [a.x, a.y, a.z],
                "secondsFromPhoto": reading.timestamp - time,
            ] as [String: Any],
        ]
    }

    /// Degrees. `down`: how far the phone looks down, 0 level, 90 straight from above. `tilt`: off the nearest upright or sideways hold.
    static func angles(_ gravity: CMAcceleration) -> (down: Double, tilt: Double) {
        let roll = atan2(gravity.x, -gravity.y) * 180 / .pi
        return (asin(min(max(-gravity.z, -1), 1)) * 180 / .pi, roll - (roll / 90).rounded() * 90)
    }
}
