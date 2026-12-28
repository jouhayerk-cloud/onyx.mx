import Foundation

/// Depth pictures taken between the photos, while walking around the piece: many more points for its size.
actor OnyxDepthRecorder {
    struct Picture: Sendable {
        let name: String
        /// Float32 metres and one byte of confidence per pixel, rows without padding.
        let depth: Data
        let confidence: Data
        /// One line of JSON.
        let notes: Data
    }

    private let folder: OnyxCaptureFolder

    init(folder: OnyxCaptureFolder) { self.folder = folder }

    /// Half precision is exact to a millimetre at this distance and takes a third of the space.
    func save(_ picture: Picture) throws {
        let half = picture.depth.withUnsafeBytes { bytes in
            stride(from: 0, to: bytes.count - 3, by: 4).map { Float16(bytes.loadUnaligned(fromByteOffset: $0, as: Float32.self)) }
        }
        let pixels = half.withUnsafeBytes { Data($0) } + picture.confidence
        try folder.write(try (pixels as NSData).compressed(using: .zlib) as Data, picture.name)
        try folder.append(picture.notes + Data("\n".utf8), "walk.jsonl") // last: a picture without its line is ignored
    }
}
