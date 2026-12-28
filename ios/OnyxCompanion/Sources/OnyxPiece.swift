import simd

/// The piece on its table, found in LiDAR points of ARKit's world (metres, y up). Sizes are good to about a centimetre.
/// `capture_import.py` measures the same way on the PC; keep the two in step.
struct OnyxPiece: Sendable {
    /// Centimetres: long side, short side, height.
    let size: simd_float3
    /// World points spread over the piece, to tell whether the phone points at it.
    let spots: [simd_float3]
    /// Its outermost points in the world. A photo of the whole piece has all of them.
    let outline: [simd_float3]

    /// Too long for photos of the whole piece to show the stone well.
    var isLong: Bool { size.x > 80 }

    /// How well the phone points at the nearest part of the piece: the cosine of the angle.
    func aim(_ pose: simd_float4x4) -> Float {
        let eye = simd_make_float3(pose.columns.3), look = -simd_make_float3(pose.columns.2)
        return spots.map { simd_dot(simd_normalize($0 - eye), look) }.max() ?? -1
    }

    /// Metres to its nearest part.
    func distance(to eye: simd_float3) -> Float { spots.map { simd_distance($0, eye) }.min() ?? .infinity }

    /// True when part of the piece is outside the picture. One stray point does not count.
    func isCut(_ pose: simd_float4x4, lens: simd_float3x3, width: Float, height: Float) -> Bool {
        let eye = simd_make_float3(pose.columns.3)
        return outline.filter { point in
            let ray = point - eye
            let ahead = -simd_dot(ray, simd_make_float3(pose.columns.2))
            guard ahead > 0 else { return true }
            let x = lens[2][0] + lens[0][0] * simd_dot(ray, simd_make_float3(pose.columns.0)) / ahead
            let y = lens[2][1] - lens[1][1] * simd_dot(ray, simd_make_float3(pose.columns.1)) / ahead
            return x < 0 || y < 0 || x > width || y > height
        }.count > 1
    }

    /// How far from the middle to look, in centimetres. Pieces up to 3 m long, when the middle is right.
    private static let limit: Float = 150
    private static let side = 300

    /// Nil when nothing stands free on a table or floor.
    static func find(in points: [simd_float3], around middle: simd_float3) -> OnyxPiece? {
        let near = points.map { $0 - middle }
        guard let table = table(under: near) else { return nil }
        let over = near.compactMap { p -> simd_float3? in
            let height = 100 * (p.y - (table.x * p.x + table.y * p.z + table.z))
            let spot = simd_float3(100 * p.x, 100 * p.z, height)
            return height > 1.5 && height < 200 && abs(spot.x) < limit && abs(spot.y) < limit ? spot : nil
        }
        let piece = connected(over)
        // Something that reaches the edge of the area is a wall, or stands against one.
        guard piece.count >= 200, !piece.contains(where: { max(abs($0.x), abs($0.y)) > limit - 2 }) else { return nil }

        let sample = thin(piece, 4000)
        // The tightest box around the piece, tried every half degree.
        let turn = (0..<180).map { Float($0) * .pi / 360 }.min { box(sample, $0).x * box(sample, $0).y < box(sample, $1).x * box(sample, $1).y } ?? 0
        let sides = box(piece, turn)
        let heights = piece.map(\.z).sorted()
        let size = simd_float3(max(sides.x, sides.y), min(sides.x, sides.y), heights[heights.count - 1 - spare(heights.count)])
        let world = { (p: simd_float3) -> simd_float3 in
            let (x, z) = (p.x / 100, p.y / 100)
            return middle + simd_float3(x, p.z / 100 + table.x * x + table.y * z + table.z, z)
        }
        return OnyxPiece(size: size, spots: thin(piece, 300).map(world), outline: outline(piece, size.z).map(world))
    }

    private static func thin(_ points: [simd_float3], _ count: Int) -> [simd_float3] {
        stride(from: 0, to: points.count, by: max(points.count / count, 1)).map { points[$0] }
    }

    /// The outermost points in 16 directions, of the upper and of the lower part.
    private static func outline(_ piece: [simd_float3], _ height: Float) -> [simd_float3] {
        [piece.filter { $0.z > 0.75 * height }, piece.filter { $0.z < 0.25 * height }].flatMap { part -> [simd_float3] in
            guard part.count >= 100 else { return [] }
            let some = thin(part, 2000)
            return (0..<16).map { step in
                let turn = Float(step) * .pi / 8
                let out = some.sorted { cos(turn) * $0.x + sin(turn) * $0.y < cos(turn) * $1.x + sin(turn) * $1.y }
                return out[out.count - 3] // two stray points
            }
        }
    }

    private static func box(_ points: [simd_float3], _ turn: Float) -> simd_float2 {
        let (c, s) = (cos(turn), sin(turn))
        let reach = { (values: [Float]) -> Float in
            let sorted = values.sorted()
            return sorted[sorted.count - 1 - spare(sorted.count)] - sorted[spare(sorted.count)]
        }
        return simd_float2(reach(points.map { c * $0.x + s * $0.y }), reach(points.map { c * $0.y - s * $0.x }))
    }

    /// Points left out at each end. A fixed few: a share of all points would cut the pointed ends off a canoe.
    private static func spare(_ count: Int) -> Int { min(count / 200, 20) }

    /// The level surface with the most points near the piece: height = x * a + z * b + c.
    private static func table(under points: [simd_float3]) -> simd_float3? {
        let weight = { (p: simd_float3) in exp(-(p.x * p.x + p.z * p.z) / 0.25) }
        var bands = [Float](repeating: 0, count: 400) // 1 cm each, 2 m up and down
        for p in points where abs(p.y) < 1.99 { bands[Int((p.y + 2) * 100)] += weight(p) }
        guard let best = (0..<399).max(by: { bands[$0] + bands[$0 + 1] < bands[$1] + bands[$1 + 1] }), bands[best] + bands[best + 1] > 50 else { return nil }
        var plane = simd_float3(0, 0, Float(best + 1) / 100 - 2)
        for _ in 0..<5 {
            var (a, b, c, r) = (simd_double3.zero, simd_double3.zero, simd_double3.zero, simd_double3.zero)
            for p in points where abs(p.y - (plane.x * p.x + plane.y * p.z + plane.z)) < 0.01 {
                let (w, v) = (Double(weight(p)), simd_double3(Double(p.x), Double(p.z), 1))
                a += w * v.x * v
                b += w * v.y * v
                c += w * v
                r += w * Double(p.y) * v
            }
            let size = simd_dot(a, simd_cross(b, c))
            guard abs(size) > 1e-9 else { return plane }
            let next = simd_double3(simd_dot(r, simd_cross(b, c)), simd_dot(a, simd_cross(r, c)), simd_dot(a, simd_cross(b, r))) / size
            // More than 10 degrees is not a table.
            guard abs(next.x) < 0.17, abs(next.y) < 0.17 else { return plane }
            plane = simd_float3(Float(next.x), Float(next.y), Float(next.z))
        }
        return plane
    }

    /// Everything that hangs together with the thing nearest to the middle, on a 1 cm grid.
    private static func connected(_ points: [simd_float3]) -> [simd_float3] {
        let cell = { (p: simd_float3) in Int(p.x + limit) * side + Int(p.y + limit) }
        var counts = [Int](repeating: 0, count: side * side)
        for p in points { counts[cell(p)] += 1 }
        let filled = counts.filter { $0 > 0 }.sorted()
        guard !filled.isEmpty else { return [] }
        let enough = max(2, filled[filled.count / 2] / 20)
        let fromMiddle = { (c: Int) in (c / side - side / 2) * (c / side - side / 2) + (c % side - side / 2) * (c % side - side / 2) }
        guard let start = counts.indices.filter({ counts[$0] >= enough }).min(by: { fromMiddle($0) < fromMiddle($1) }) else { return [] }
        var isPiece = [Bool](repeating: false, count: counts.count)
        var open = [start]
        isPiece[start] = true
        while let c = open.popLast() {
            for x in max(c / side - 2, 0)...min(c / side + 2, side - 1) { // two cells: a small hole does not cut the piece in two
                for y in max(c % side - 2, 0)...min(c % side + 2, side - 1) where !isPiece[x * side + y] && counts[x * side + y] >= enough {
                    isPiece[x * side + y] = true
                    open.append(x * side + y)
                }
            }
        }
        return points.filter { isPiece[cell($0)] }
    }
}
