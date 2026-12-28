import AVFoundation
import CoreImage
import ImageIO
import simd
import UIKit

enum OnyxCaptureError: LocalizedError {
    case trackingLost
    case noDepth
    case encoding

    var errorDescription: String? {
        switch self {
        case .trackingLost: String(localized: "The phone lost its position. Take this photo again.")
        case .noDepth: String(localized: "No LiDAR depth for this photo. Take it again.")
        case .encoding: String(localized: "The photo could not be saved. Take it again.")
        }
    }
}

/// Which piece of a set a capture shows, such as 1 of 4.
struct OnyxSetPiece: Equatable, Sendable {
    static let counts = 1...12
    var number = 1
    var count = 1
}

/// Files of one 3D capture, `Documents/Captures/<TAG>/<stamp>/`. Logout keeps them; they are deleted by hand after the transfer to the PC.
struct OnyxCaptureFolder: Sendable {
    let url: URL

    /// Nil when the barcode has no character that is safe in a folder name.
    init?(tag: String) {
        guard let all = Self.all(of: tag) else { return nil }
        let stamp = DateFormatter()
        stamp.locale = Locale(identifier: "en_US_POSIX")
        stamp.dateFormat = "yyyyMMdd-HHmmss"
        url = all.appending(path: stamp.string(from: .now), directoryHint: .isDirectory)
    }

    /// Where every capture of one tag is.
    private static func all(of tag: String) -> URL? {
        let safe = tag.uppercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
        return safe.isEmpty ? nil : URL.documentsDirectory.appending(path: "Captures/\(safe)", directoryHint: .isDirectory)
    }

    /// The scan of an item that is still being added has no barcode to be filed under yet.
    static let draftPrefix = "NEW-"
    static func draftTag(_ id: UUID) -> String { draftPrefix + id.uuidString.prefix(8) }

    /// Moves the captures of a draft to the saved item, whose tag and size also go into their notes.
    static func file(draft: String, as item: ItemEntity) throws {
        let files = FileManager.default
        guard let from = all(of: draft), let to = all(of: item.barcode), files.fileExists(atPath: from.path) else { return }
        try files.createDirectory(at: to, withIntermediateDirectories: true)
        for capture in try files.contentsOfDirectory(at: from, includingPropertiesForKeys: nil) {
            for name in ["session.json", "raw.json"] {
                let file = capture.appending(path: name)
                guard files.fileExists(atPath: file.path),
                      var notes = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any] else { continue }
                notes.merge(["tag": item.barcode, "itemId": item.id, "shape": item.shape, "listedSize": item.size]) { _, new in new }
                try JSONSerialization.data(withJSONObject: notes, options: [.prettyPrinted, .sortedKeys]).write(to: file, options: .atomic)
            }
            try files.moveItem(at: capture, to: to.appending(path: capture.lastPathComponent))
        }
        try files.removeItem(at: from)
    }

    /// The next piece of a set, after the newest capture of this tag.
    static func nextPiece(of tag: String, count: Int) -> OnyxSetPiece {
        let captures = all(of: tag).flatMap { try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil) } ?? []
        for capture in captures.sorted(by: { $0.lastPathComponent > $1.lastPathComponent }) {
            guard let data = try? Data(contentsOf: capture.appending(path: "session.json")),
                  let notes = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let last = notes["piece"] as? [String: Int], let number = last["number"], let of = last["of"] else { continue }
            return OnyxSetPiece(number: number < of ? number + 1 : 1, count: of)
        }
        return OnyxSetPiece(number: 1, count: OnyxSetPiece.counts.contains(count) ? count : 1)
    }

    static func delete(draft: String) {
        guard draft.hasPrefix(draftPrefix), let url = all(of: draft) else { return }
        try? FileManager.default.removeItem(at: url)
    }

    /// Photos of the scan and the RAW pass on the phone.
    var photoCount: Int {
        ((try? FileManager.default.contentsOfDirectory(atPath: url.path)) ?? []).filter { $0.hasSuffix(".jpg") }.count
    }

    func write(_ data: Data, _ name: String) throws {
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        try data.write(to: url.appending(path: name), options: .atomic)
    }

    func append(_ data: Data, _ name: String) throws {
        let file = url.appending(path: name)
        guard FileManager.default.fileExists(atPath: file.path) else { return try write(data, name) }
        let handle = try FileHandle(forWritingTo: file)
        defer { try? handle.close() }
        try handle.seekToEnd()
        try handle.write(contentsOf: data)
    }

    /// Deletes every file of one photo, its notes first: the PC skips a photo without them.
    func remove(_ shot: String) throws {
        try FileManager.default.contentsOfDirectory(at: url, includingPropertiesForKeys: nil)
            .filter { $0.lastPathComponent.hasPrefix(shot + ".") || $0.lastPathComponent.hasPrefix(shot + "_") }
            .sorted { $0.pathExtension == "json" && $1.pathExtension != "json" }
            .forEach(FileManager.default.removeItem)
    }

    func writeJSON(_ object: [String: Any], _ name: String) throws {
        // JSONSerialization crashes on values it cannot write (NaN, for one) unless asked first.
        guard JSONSerialization.isValidJSONObject(object) else { throw OnyxCaptureError.encoding }
        try write(JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys]), name)
    }
}

extension ItemEntity {
    var captureTitle: String { barcode.hasPrefix(OnyxCaptureFolder.draftPrefix) ? String(localized: "New item") : barcode }
}

enum OnyxCaptureFormat {
    /// sRGB, because the 3D scripts ignore colour profiles. Pixels stay in sensor direction, as the lens numbers expect.
    static func jpeg(_ buffer: CVPixelBuffer) throws -> Data {
        guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB),
              let data = CIContext().jpegRepresentation(
                  of: CIImage(cvPixelBuffer: buffer),
                  colorSpace: sRGB,
                  options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.95]
              ) else { throw OnyxCaptureError.encoding }
        return data
    }

    /// Pixel rows without the padding CoreVideo adds at their end.
    static func packed(_ buffer: CVPixelBuffer, bytesPerPixel: Int) -> Data {
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(buffer) else { return Data() }
        let stride = CVPixelBufferGetBytesPerRow(buffer)
        return (0..<CVPixelBufferGetHeight(buffer)).reduce(into: Data()) { data, y in
            data.append(Data(bytes: base + y * stride, count: CVPixelBufferGetWidth(buffer) * bytesPerPixel))
        }
    }

    /// World points of the depth pixels the phone is sure of, one in `step` each way.
    static func points(
        _ depth: CVPixelBuffer, _ confidence: CVPixelBuffer, pose: simd_float4x4, lens: simd_float3x3, lensSize: CGSize, step: Int
    ) -> [simd_float3] {
        let (w, h) = (CVPixelBufferGetWidth(depth), CVPixelBufferGetHeight(depth))
        guard CVPixelBufferGetPixelFormatType(depth) == kCVPixelFormatType_DepthFloat32 else { return [] }
        let metres = packed(depth, bytesPerPixel: 4), sure = [UInt8](packed(confidence, bytesPerPixel: 1))
        guard metres.count == 4 * w * h, sure.count == w * h else { return [] }
        let (scaleX, scaleY) = (Float(lensSize.width) / Float(w), Float(lensSize.height) / Float(h))
        return metres.withUnsafeBytes { bytes in
            var found: [simd_float3] = []
            for y in Swift.stride(from: 0, to: h, by: step) {
                for x in Swift.stride(from: 0, to: w, by: step) where sure[y * w + x] >= 2 {
                    let z = bytes.loadUnaligned(fromByteOffset: 4 * (y * w + x), as: Float32.self)
                    guard z.isFinite, z > 0 else { continue }
                    // Pixels count down from the top, the camera's y goes up and it looks along -z.
                    let right = ((Float(x) + 0.5) * scaleX - lens[2][0]) / lens[0][0] * z
                    let up = -((Float(y) + 0.5) * scaleY - lens[2][1]) / lens[1][1] * z
                    let world = pose * simd_float4(right, up, -z, 1)
                    found.append(simd_float3(world.x, world.y, world.z))
                }
            }
            return found
        }
    }

    /// Metres at the middle of a depth picture.
    static func distance(_ depth: CVPixelBuffer) -> Float? {
        CVPixelBufferLockBaseAddress(depth, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(depth, .readOnly) }
        guard CVPixelBufferGetPixelFormatType(depth) == kCVPixelFormatType_DepthFloat32,
              let base = CVPixelBufferGetBaseAddress(depth) else { return nil }
        let row = base + CVPixelBufferGetHeight(depth) / 2 * CVPixelBufferGetBytesPerRow(depth)
        let metres = row.assumingMemoryBound(to: Float32.self)[CVPixelBufferGetWidth(depth) / 2]
        return metres.isFinite && metres > 0 ? metres : nil
    }

    /// Share of brightness samples at pure white, one pixel in 64.
    static func clipped(_ buffer: CVPixelBuffer) -> Double {
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0)?.assumingMemoryBound(to: UInt8.self) else { return 0 }
        let stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
        var (white, total) = (0, 0)
        for y in Swift.stride(from: 0, to: CVPixelBufferGetHeightOfPlane(buffer, 0), by: 8) {
            for x in Swift.stride(from: 0, to: CVPixelBufferGetWidthOfPlane(buffer, 0), by: 8) {
                if base[y * stride + x] >= 252 { white += 1 }
                total += 1
            }
        }
        return total > 0 ? Double(white) / Double(total) : 0
    }

    static func size(_ buffer: CVPixelBuffer) -> [Int] {
        [CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer)]
    }

    static func rows(_ m: simd_float4x4) -> [[Float]] {
        (0..<4).map { row in (0..<4).map { m[$0][row] } }
    }

    static func lens(_ m: simd_float3x3) -> [String: Float] {
        ["fx": m[0][0], "fy": m[1][1], "cx": m[2][0], "cy": m[2][1]]
    }

    static func cameraNotes(_ device: AVCaptureDevice) -> [String: Any] {
        let gains = device.deviceWhiteBalanceGains
        return [
            "type": device.deviceType.rawValue,
            "zoom": device.videoZoomFactor,
            "lensPosition": device.lensPosition,
            "exposureSeconds": device.exposureDuration.seconds,
            "iso": device.iso,
            "whiteBalanceGains": [gains.redGain, gains.greenGain, gains.blueGain],
            "exposureBias": device.exposureTargetBias,
            "exposureLocked": device.exposureMode != .continuousAutoExposure,
        ]
    }

    @MainActor
    static func phoneNotes() -> [String: Any] {
        let info = Bundle.main.infoDictionary
        var name = utsname()
        uname(&name)
        return [
            "app": "\(info?["CFBundleShortVersionString"] ?? "") (\(info?["CFBundleVersion"] ?? ""))",
            // Hardware name such as `iPhone16,2`.
            "phone": withUnsafeBytes(of: &name.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) },
            "ios": UIDevice.current.systemVersion,
        ]
    }

    /// Four-letter pixel format name, such as `fdep`.
    static func code(_ type: OSType) -> String {
        String(decoding: [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: type >> $0) }, as: UTF8.self)
    }

    /// Keeps only the camera notes JSON can hold.
    static func jsonSafe(_ notes: [String: Any]) -> [String: Any] {
        notes.filter { JSONSerialization.isValidJSONObject([$0.value]) }
    }
}
