import ImageIO
import simd
import SwiftUI

/// Which sides of the piece already have a photo, from the phone's own positions.
struct OnyxScanGuide {
    static let sides = 8

    struct View {
        let id: String
        let eye: simd_float3
        /// The spot on the piece in the middle of the picture.
        let target: simd_float3
        /// Top, side or low.
        let round: OnyxScanModel.Role
        let isLightOn: Bool
    }

    var views: [View] = []
    /// Photos with the light on and off are two separate rounds.
    var isLightOn = false

    /// A photo from above looks into the middle of the piece; the others only at its near side.
    var middle: simd_float3? {
        let spots = views.filter { $0.round == .top }.map(\.target)
        let used = spots.isEmpty ? views.map(\.target) : spots
        guard !used.isEmpty else { return nil }
        let median = { (axis: Int) -> Float in
            let sorted = used.map { $0[axis] }.sorted()
            return (sorted[(sorted.count - 1) / 2] + sorted[sorted.count / 2]) / 2
        }
        return simd_float3(median(0), median(1), median(2))
    }

    /// Where the phone stands around the piece: radians, counterclockwise seen from above.
    func heading(of eye: simd_float3) -> Float? {
        middle.map { atan2(eye.x - $0.x, eye.z - $0.z) }
    }

    /// Sides with a photo from the side round, or from the low one at table height. Only the low one shows the outside well.
    func covered(_ round: OnyxScanModel.Role) -> Set<Int> {
        Set(views.filter { $0.round == round && $0.isLightOn == isLightOn }.compactMap { heading(of: $0.eye) }.map(Self.side))
    }

    static func side(_ heading: Float) -> Int {
        (Int((heading / (2 * .pi) * Float(sides)).rounded()) % sides + sides) % sides
    }

    /// True when a photo was already taken from less than `degrees` away. Close to a long piece, 30 degrees stand for 35 cm along it.
    func isTaken(from eye: simd_float3, within degrees: Float, of piece: OnyxPiece?) -> Bool {
        guard let middle else { return false }
        let look = simd_normalize(eye - middle)
        let step = piece.map { $0.isLong && $0.distance(to: eye) < 1 } == true ? 0.35 * degrees / 30 : .infinity
        return views.contains {
            $0.isLightOn == isLightOn && simd_distance($0.eye, eye) < step
                && simd_dot(simd_normalize($0.eye - middle), look) > cos(degrees * .pi / 180)
        }
    }
}

/// The last photo inside two rings of eight sides, turned so that the side in front of the phone is at the bottom.
/// Inner ring: the side round. Outer ring: the low round at table height.
struct OnyxSidesRing: View {
    let photo: UIImage?
    let side: Set<Int>
    let low: Set<Int>
    let heading: Float
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            OnyxLastPhoto(photo: photo)
            ZStack {
                ring(side).frame(width: 58, height: 58)
                ring(low).frame(width: 72, height: 72)
            }
            .rotationEffect(.radians(Double(heading)))
            .animation(reduceMotion ? nil : .linear(duration: 0.1), value: heading)
            Image(systemName: "arrowtriangle.up.fill")
                .font(.system(size: 7))
                .offset(y: 44)
        }
        .frame(width: 74, height: 74)
        .foregroundStyle(.white)
        .contentShape(Circle())
    }

    private func ring(_ covered: Set<Int>) -> some View {
        ForEach(0..<OnyxScanGuide.sides, id: \.self) { side in
            Circle()
                .trim(from: 0.015, to: 0.11)
                .stroke(.white.opacity(covered.contains(side) ? 1 : 0.3), style: StrokeStyle(lineWidth: 4, lineCap: .round))
                .rotationEffect(.degrees(67.5 - Double(side) * 360 / Double(OnyxScanGuide.sides)))
        }
    }
}

/// Round picture of the last photo; opens the review.
struct OnyxLastPhoto: View {
    let photo: UIImage?

    var body: some View {
        ZStack {
            Circle().fill(.black.opacity(0.35))
            if let photo {
                Image(uiImage: photo).resizable().scaledToFill()
            } else {
                Image(systemName: "photo").font(.system(size: 15, weight: .semibold)).foregroundStyle(.white.opacity(0.6))
            }
        }
        .frame(width: 46, height: 46)
        .clipShape(Circle())
    }
}

/// One saved photo, small, for looking through a capture on the phone.
struct OnyxTakenPhoto: Identifiable {
    /// File name without its ending, such as `scan_003`.
    let id: String
    let title: String
    let image: UIImage
    var orientation = UIImage.Orientation.right
    var isBlurred = false

    /// The files stay in sensor direction, so the picture is turned here, the way the phone is held.
    @MainActor
    static var turn: UIImage.Orientation {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        return switch scene?.effectiveGeometry.interfaceOrientation {
        case .landscapeRight: .up
        case .landscapeLeft: .down
        default: .right
        }
    }

    nonisolated static func small(_ jpeg: Data, turn: UIImage.Orientation) -> UIImage {
        let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 1000] as CFDictionary
        guard let source = CGImageSourceCreateWithData(jpeg as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else { return UIImage() }
        return UIImage(cgImage: image, scale: 1, orientation: turn)
    }
}

/// Swipe through the photos of this capture and delete the bad ones.
struct OnyxShotReview: View {
    let photos: [OnyxTakenPhoto]
    let onDelete: (String) -> Void

    @State private var shown = ""
    @State private var isAsking = false
    @Environment(\.dismiss) private var dismiss

    private var index: Int { photos.firstIndex { $0.id == shown } ?? max(photos.count - 1, 0) }

    var body: some View {
        NavigationStack {
            TabView(selection: $shown) {
                ForEach(photos) { photo in
                    Image(uiImage: photo.image)
                        .resizable()
                        .scaledToFit()
                        .accessibilityLabel(Text(verbatim: photo.title))
                        .tag(photo.id)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .navigationTitle(Text(verbatim: photos.isEmpty ? "" : photos[index].title))
            .navigationSubtitle(Text("\(index + 1) of \(photos.count)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") { dismiss() }
                }
                ToolbarItem(placement: .primaryAction) {
                    Button("Delete photo", systemImage: "trash", role: .destructive) { isAsking = true }
                        .confirmationDialog("Delete this photo?", isPresented: $isAsking, titleVisibility: .visible) {
                            Button("Delete photo", role: .destructive, action: delete)
                        }
                }
            }
        }
        .onAppear { shown = photos.last?.id ?? "" }
    }

    private func delete() {
        guard photos.indices.contains(index) else { return }
        let gone = photos[index].id
        let rest = photos.filter { $0.id != gone }
        shown = rest.isEmpty ? "" : rest[min(index, rest.count - 1)].id
        onDelete(gone)
        if rest.isEmpty { dismiss() }
    }
}
