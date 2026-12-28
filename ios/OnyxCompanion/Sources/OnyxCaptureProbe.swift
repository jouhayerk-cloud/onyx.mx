import ARKit
import AVFoundation
import ImageIO

/// Phone check: writes down what the cameras offer and takes one test photo of each kind, to decide how the RAW pass is built.
/// `Documents/Captures/PHONE-CHECK/<stamp>/probe.json`. Run it off the main thread and with the ARKit session paused.
final class OnyxCaptureProbe: NSObject, AVCapturePhotoCaptureDelegate {
    private let folder = OnyxCaptureFolder(tag: "PHONE-CHECK")!
    private var report: [String: Any] = [:]
    private var photos: [AVCapturePhoto] = []
    private var finished: CheckedContinuation<Error?, Never>?
    private let sensors = OnyxCaptureSensors()

    private enum Depth { case none, inPhoto, stream }

    func run() async throws {
        report["arkitFormats"] = ARWorldTrackingConfiguration.supportedVideoFormats.map { format in
            [
                "size": [format.imageResolution.width, format.imageResolution.height],
                "fps": format.framesPerSecond,
                "camera": format.captureDeviceType.rawValue,
                "recommended": format.isRecommendedForHighResolutionFrameCapturing,
                "photoSize": Self.size(format.defaultPhotoSettings.maxPhotoDimensions),
            ] as [String: Any]
        }
        // Depth inside a RAW photo comes last: iOS may end the app over it.
        try await check(.builtInWideAngleCamera, .none, name: "wide_plain")
        try await check(.builtInLiDARDepthCamera, .stream, name: "lidar_stream")
        try await check(.builtInLiDARDepthCamera, .none, name: "lidar_plain")
        try await check(.builtInLiDARDepthCamera, .inPhoto, name: "lidar_depth")
        try await check(.builtInWideAngleCamera, .inPhoto, name: "wide_depth")
        report["complete"] = true
        try folder.writeJSON(report, "probe.json")
    }

    private func check(_ type: AVCaptureDevice.DeviceType, _ depth: Depth, name: String) async throws {
        guard let device = AVCaptureDevice.default(type, for: .video, position: .back) else {
            report[name] = ["result": "camera not found"]
            return
        }
        let session = AVCaptureSession()
        let output = AVCapturePhotoOutput()
        let input = try AVCaptureDeviceInput(device: device)
        session.beginConfiguration()
        session.sessionPreset = .photo
        guard session.canAddInput(input), session.canAddOutput(output) else {
            session.commitConfiguration()
            report[name] = ["result": "camera refused"]
            return
        }
        session.addInput(input)
        session.addOutput(output)
        session.commitConfiguration()
        guard depth != .inPhoto || output.isDepthDataDeliverySupported, depth != .stream || sensors.attach(to: session, camera: device) else {
            report[name] = ["result": "no depth with photos"]
            return
        }
        output.isDepthDataDeliveryEnabled = depth == .inPhoto
        output.isAppleProRAWEnabled = output.isAppleProRAWSupported
        let sizes = device.activeFormat.supportedMaxPhotoDimensions
        if let largest = sizes.max(by: { $0.width < $1.width }) { output.maxPhotoDimensions = largest }

        session.startRunning()
        defer { session.stopRunning() }
        try await Task.sleep(for: .seconds(1.5)) // exposure settles; ARKit lets go of the camera
        // Without a live connection the capture call crashes instead of failing.
        guard session.isRunning, output.connection(with: .video)?.isActive == true else {
            report[name] = ["result": "camera did not start"]
            return
        }

        let raw = output.availableRawPhotoPixelFormatTypes
        var result: [String: Any] = [
            "result": "ok",
            "photoSizes": sizes.map(Self.size),
            "rawFormats": raw.map(OnyxCaptureFormat.code),
            "proRawSupported": output.isAppleProRAWSupported,
            "calibrationSupported": output.isCameraCalibrationDataDeliverySupported,
            "rotatesProcessedPhotos": output.isCameraSensorOrientationCompensationSupported,
        ]
        let kinds: [(String, OSType?)] = [
            ("jpeg", nil),
            ("bayer", raw.first(where: AVCapturePhotoOutput.isBayerRAWPixelFormat)),
            ("proraw", raw.first(where: AVCapturePhotoOutput.isAppleProRAWPixelFormat)),
        ]
        for (kind, format) in kinds {
            guard kind == "jpeg" || format != nil else {
                result[kind] = ["result": "not offered"]
                continue
            }
            // Saved before the shot: iOS ends the app on a forbidden combination, and then the file names it.
            result[kind] = ["result": "started, never finished"]
            report[name] = result
            try folder.writeJSON(report, "probe.json")
            result[kind] = try await shoot(output, format: format, depth: depth, largest: kind != "bayer", file: "\(name)_\(kind)")
        }
        report[name] = result
        try folder.writeJSON(report, "probe.json")
    }

    private func shoot(_ output: AVCapturePhotoOutput, format: OSType?, depth: Depth, largest: Bool, file: String) async throws -> [String: Any] {
        let jpeg = [AVVideoCodecKey: AVVideoCodecType.jpeg]
        let settings = format.map { AVCapturePhotoSettings(rawPixelFormatType: $0, processedFormat: jpeg) } ?? AVCapturePhotoSettings(format: jpeg)
        // Bayer RAW accepts only speed, ProRAW anything but speed.
        settings.photoQualityPrioritization = format.map(AVCapturePhotoOutput.isBayerRAWPixelFormat) == true ? .speed : .balanced
        settings.isDepthDataDeliveryEnabled = depth == .inPhoto
        sensors.resume()
        if largest { settings.maxPhotoDimensions = output.maxPhotoDimensions }
        photos = []
        let error = await withCheckedContinuation { continuation in
            finished = continuation
            output.capturePhoto(with: settings, delegate: self)
        }
        if let error { return ["result": error.localizedDescription] }
        let files = try photos.map { photo in
            let data = photo.fileDataRepresentation()
            let name = "\(file).\(photo.isRawPhoto ? "dng" : "jpg")"
            if let data { try folder.write(data, name) }
            let apple = photo.metadata[kCGImagePropertyMakerAppleDictionary as String] as? [String: Any]
            var note: [String: Any] = [
                "file": name,
                "bytes": data?.count ?? 0,
                "size": Self.size(photo.resolvedSettings.photoDimensions),
                "orientation": photo.metadata[kCGImagePropertyOrientation as String] as? Int ?? 0,
                "hasAppleGravityNote": apple?["8"] != nil,
            ]
            if photo.isRawPhoto { note["size"] = Self.size(photo.resolvedSettings.rawPhotoDimensions) }
            if let map = photo.depthData {
                note["depth"] = [
                    "pixelFormat": OnyxCaptureFormat.code(map.depthDataType),
                    "size": OnyxCaptureFormat.size(map.depthDataMap),
                    "absolute": map.depthDataAccuracy == .absolute,
                    "lens": map.cameraCalibrationData.map { OnyxCaptureFormat.lens($0.intrinsicMatrix) } ?? [:],
                    "hasDistortionTable": map.cameraCalibrationData?.lensDistortionLookupTable != nil,
                ] as [String: Any]
            }
            if depth == .stream, let streamed = sensors.depth(for: photo) {
                try folder.write(streamed.picture.pixels, "\(file)_depth.f32")
                note["depth"] = streamed.picture.notes.merging(["secondsFromPhoto": streamed.gap]) { _, new in new }
            }
            return note
        }
        photos = []
        return ["result": "ok", "files": files]
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didCapturePhotoFor resolvedSettings: AVCaptureResolvedPhotoSettings) {
        sensors.freeze()
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        if error == nil { photos.append(photo) }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: Error?) {
        finished?.resume(returning: error)
        finished = nil
    }

    private static func size(_ dimensions: CMVideoDimensions) -> [Int32] { [dimensions.width, dimensions.height] }
}
