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

/// Files of one 3D capture, `Documents/Captures/<TAG>/<stamp>/`. Logout keeps them; they are deleted by hand after the transfer to the PC.
struct OnyxCaptureFolder: Sendable {
    let url: URL

    /// Nil when the barcode has no character that is safe in a folder name.
    init?(tag: String) {
        let safe = tag.uppercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
        guard !safe.isEmpty else { return nil }
        let stamp = DateFormatter()
        stamp.locale = Locale(identifier: "en_US_POSIX")
        stamp.dateFormat = "yyyyMMdd-HHmmss"
        url = URL.documentsDirectory.appending(path: "Captures/\(safe)/\(stamp.string(from: .now))", directoryHint: .isDirectory)
    }

    func write(_ data: Data, _ name: String) throws {
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        try data.write(to: url.appending(path: name), options: .atomic)
    }

    func writeJSON(_ object: [String: Any], _ name: String) throws {
        // JSONSerialization crashes on values it cannot write (NaN, for one) unless asked first.
        guard JSONSerialization.isValidJSONObject(object) else { throw OnyxCaptureError.encoding }
        try write(JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys]), name)
    }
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
