import CoreGraphics
import Foundation
import SwiftUI

/// Native CoreGraphics port of the Living Onyx cube logo (`src/components/LivingLogo.tsx`).
/// Bakes the stone strata once into an 8-bit palette index map, then cycles only the 256-entry
/// RGBA palette at 30 fps — matching the web Color Aqua icon animation seamlessly.
private struct LivingOnyxLogoMap: Sendable {
    static let width = 196
    static let height = 217
    static let steps = 40

    private static let x0: Double = 48
    private static let y0: Double = 26
    private static let unitsW: Double = 158
    private static let unitsH: Double = 175
    private static let scaleK: Double = Double(width) / unitsW
    private static let tau: Double = Double.pi * 2

    private static let bayer: [Int] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

    // 32 RGB colours read down the Color Aqua icon artwork (exact match to LivingLogo.tsx).
    private static let stoneRGB: [Double] = [
        0xaf, 0x8d, 0x40, 0xa8, 0x82, 0x34, 0x74, 0x43, 0x17, 0x59, 0x2c, 0x16,
        0x40, 0x23, 0x15, 0x3b, 0x21, 0x14, 0x66, 0x3d, 0x1d, 0xa4, 0x99, 0x53,
        0xb4, 0xbc, 0x9e, 0xb8, 0xc5, 0xb0, 0xad, 0xba, 0x9f, 0xab, 0xb9, 0x9e,
        0xb8, 0xe8, 0xe5, 0xa6, 0xdd, 0xde, 0x90, 0xc8, 0xce, 0x82, 0x76, 0x67,
        0xc0, 0x8f, 0x2e, 0xd1, 0xb7, 0x7f, 0xd1, 0xaa, 0x65, 0xd4, 0x98, 0x42,
        0xf7, 0xdd, 0x9a, 0xf3, 0xd6, 0x8a, 0xe9, 0xbf, 0x67, 0xdf, 0xad, 0x65,
        0xc3, 0x81, 0x44, 0xc2, 0x88, 0x4f, 0xbb, 0x7e, 0x3d, 0x9a, 0x4d, 0x26,
        0x89, 0x4a, 0x28, 0x91, 0x5d, 0x36, 0x93, 0x6f, 0x4d, 0x96, 0x7f, 0x68,
    ]

    private static let facePaths: [String] = [
        "M49.7,67.2L127,28L204.8,67.3L127.2,112.4ZM49.7,67.2L127,28L204.8,67.3L204.5,67.5L204.4,67.1L127.1,28.1L126.7,28.2L139.9,43.6L189.6,60.1L177,66.7L146.9,56.3L162.9,74.1L162.9,74.5L161.5,75.3L151.5,80.5L166.1,89.5L157.5,94.7L117.6,70.5L152.3,97.5L141,104.4L95.2,82.3L135.9,107.2L127.3,112.3L113.4,104.4L123.5,110L67.9,76.3L67.9,75.9L82.8,68.3L131.9,91.9L93.8,62.3L108.4,54.3L148.7,78.9L125.1,51L98.8,42.4L94,45L104,50.8L105,51.8L96.4,56.5L95.6,56.5L85,49.6L79,52.5L89,60.3L82.4,64.1L81.2,64.7L79.8,64.5L67.9,58.5L67.1,58.5L61.9,61.1L62.1,61.7L73.5,68.5L67.1,72.3L64.7,73.5L52.7,66.1ZM114.6,34.4L111,36.4L119.6,39.4L115.2,34.4ZM191.8,62.3L192.4,62.3L193.8,63.7L199.4,70.4L188,77.1L180.6,69.3L180.4,68.5ZM167.3,75.5L182,80.5L170.6,87.1L155.9,82.3L155.5,82.1L155.7,81.7Z",
        "M49.7,67.2L127.2,112.4L127.4,199L53.1,159.4ZM53.1,159.4L49.7,67.2L51.5,114.8L52.5,98.1L53.5,92.1L55.5,85.7L57.7,81.7L60.5,79.1L63.7,78.1L67.9,78.9L71.5,80.9L75.8,84.7L78.6,88.5L81.8,94.7L84.2,101.6L86.2,110.2L87.4,118.8L88,128.2L87.6,146.4L86.6,154.1L84.8,160.9L83,164.7L80.4,167.9L78,169.3L74.1,169.5L69.7,167.7L65.9,164.9L62.5,161.1L59.3,155.9L57.1,150.7L54.3,140.8L52.1,125.8L53.3,159.5L91.8,179.9L91.8,108.6L93,109L101.4,113.8L101.8,114.4L114.2,166.7L114.4,121.4L124.5,127L124.5,197.4L127.4,198.9ZM91.8,91.9L101.8,97.6L101.6,107.6L91.8,102ZM67.7,99.1L66.1,99.7L65.1,100.9L63.7,104.4L63.1,107.4L62.5,114.6L62.9,131.2L64.1,138.4L66.5,144.6L69.3,147.8L71.1,148.6L72.5,148.6L74.8,146.8L76.6,140.6L77.2,132.8L76.8,116.4L75.6,109.4L73.3,103.6L70.5,100.1ZM127.2,112.4L124.5,110.8L124.5,120.6L115,115.4L114.4,115L111.8,103.6ZM52.1,122.8L51.9,122.8L51.9,125.6L52.1,125.6ZM101.8,151.9L101.6,185.2L111,190.1Z",
        "M127.2,112.4L204.8,67.3L201.4,159.2L127.4,199ZM204.8,67.3L201.4,159.2L127.4,199L140.7,191.7L140.7,183.5L127.3,143L139.1,136.2L145.9,159.7L152.7,128L164.5,121L151.1,176.9L151.1,186.1L170.3,175.9L167.1,165.7L178,159.1L179,159.1L181.8,169.7L187.5,166.6L190.6,151.7L201.8,145L202,138.2L192.4,144L191.2,144.2L184.6,122.2L178,152.5L166.9,159.3L166.1,159.5L166.1,158.7L177.8,110.2L177.8,108.8L170.9,87.7L170.5,87.2L181.9,80.6L184.6,90.5L185,90.7L187.4,77.4L199.4,70.4L198.6,70.9L198.2,72.1L191.6,102L202.2,133.8ZM166.5,89.5L157.3,94.8ZM152.4,97.7L151.1,98.7L151.1,122.2L140.5,128.2L140.3,104.8ZM127.2,112.4L136.3,107.2L128.9,111.8ZM201.2,159.3L201.6,147.8L198.6,160.7Z",
    ]

    private static let ptA = CGPoint(x: 49.7, y: 67.2)
    private static let ptB = CGPoint(x: 127.0, y: 28.0)
    private static let ptC = CGPoint(x: 204.8, y: 67.3)
    private static let ptD = CGPoint(x: 127.2, y: 112.4)
    private static let ptE = CGPoint(x: 53.1, y: 159.4)
    private static let ptF = CGPoint(x: 127.4, y: 199.0)
    private static let ptG = CGPoint(x: 201.4, y: 159.2)

    let indices: [UInt8]

    private static func clamp(_ v: Double) -> Double { min(1, max(0, v)) }
    private static func mix(_ a: Double, _ b: Double, _ t: Double) -> Double { a + (b - a) * t }
    private static func wrapInt(_ v: Int, _ n: Int) -> Int { ((v % n) + n) % n }
    private static func wrapDouble(_ v: Double, _ n: Double) -> Double {
        let r = v.truncatingRemainder(dividingBy: n)
        return r < 0 ? r + n : r
    }

    private static func hash(_ x: Int, _ y: Int) -> UInt32 {
        var h = (UInt32(bitPattern: Int32(truncatingIfNeeded: x)) &* 374761393)
            &+ (UInt32(bitPattern: Int32(truncatingIfNeeded: y)) &* 668265263)
        h = (h ^ (h >> 13)) &* 1274126177
        return h ^ (h >> 16)
    }

    private static func lattice(_ x: Int, _ y: Int) -> Double {
        Double(hash(x, y) & 65535) / 32767.5 - 1.0
    }

    private static func noise(_ x: Double, _ y: Double) -> Double {
        let i = Int(floor(x))
        let j = Int(floor(y))
        let fx = x - Double(i)
        let fy = y - Double(j)
        let u = fx * fx * (3 - 2 * fx)
        let v = fy * fy * (3 - 2 * fy)
        return mix(
            mix(lattice(i, j), lattice(i + 1, j), u),
            mix(lattice(i, j + 1), lattice(i + 1, j + 1), u),
            v
        )
    }

    private static func fbm(_ x: Double, _ y: Double) -> Double {
        noise(x, y) * 0.6 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.28 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.12
    }

    private static func strata(_ s: Double, _ q: Double) -> Double {
        q * 0.72 + 0.26 * fbm(s * 1.3 + 2, q * 1.1 + 11) + 0.014 * abs(noise(s * 13, q * 5 + 40)) + 0.005 * noise(s * 40, q * 40)
    }

    private static func pack(_ r: Double, _ g: Double, _ b: Double) -> UInt32 {
        let ri = UInt32(min(255, max(0, Int(r))))
        let gi = UInt32(min(255, max(0, Int(g))))
        let bi = UInt32(min(255, max(0, Int(b))))
        return 0xFF00_0000 | (bi << 16) | (gi << 8) | ri
    }

    private static func parseSVGPath(_ d: String) -> CGPath {
        let path = CGMutablePath()
        let chars = Array(d.utf8)
        let count = chars.count
        var i = 0
        var cmd: UInt8 = 0

        func skipSep() {
            while i < count {
                let c = chars[i]
                if c == 32 || c == 44 || c == 9 || c == 10 || c == 13 { i += 1 } else { break }
            }
        }

        func readNumber() -> Double? {
            skipSep()
            guard i < count else { return nil }
            let start = i
            if chars[i] == 45 || chars[i] == 43 { i += 1 }
            var sawDigit = false
            while i < count && chars[i] >= 48 && chars[i] <= 57 { sawDigit = true; i += 1 }
            if i < count && chars[i] == 46 {
                i += 1
                while i < count && chars[i] >= 48 && chars[i] <= 57 { sawDigit = true; i += 1 }
            }
            guard sawDigit else { i = start; return nil }
            let slice = String(decoding: chars[start..<i], as: UTF8.self)
            return Double(slice)
        }

        while i < count {
            skipSep()
            guard i < count else { break }
            let c = chars[i]
            if c == 77 || c == 76 || c == 90 || c == 122 { // M, L, Z, z
                cmd = c
                i += 1
                if c == 90 || c == 122 {
                    path.closeSubpath()
                    continue
                }
            }
            guard let x = readNumber(), let y = readNumber() else {
                if cmd == 0 { i += 1 }
                continue
            }
            let pt = CGPoint(x: x, y: y)
            if cmd == 77 {
                path.move(to: pt)
                cmd = 76 // Subsequent pairs act as L
            } else {
                path.addLine(to: pt)
            }
        }
        return path
    }

    private static func rasterizeMask(_ draw: (CGContext) -> Void) -> [UInt8] {
        var bytes = [UInt8](repeating: 0, count: width * height)
        bytes.withUnsafeMutableBytes { raw in
            guard let base = raw.baseAddress,
                  let ctx = CGContext(
                      data: base,
                      width: width,
                      height: height,
                      bitsPerComponent: 8,
                      bytesPerRow: width,
                      space: CGColorSpaceCreateDeviceGray(),
                      bitmapInfo: CGImageAlphaInfo.alphaOnly.rawValue
                  ) else {
                return
            }
            // Flip Y so SVG top-left coordinates match row 0 of bitmap memory (upright cube).
            ctx.translateBy(x: 0, y: CGFloat(height))
            ctx.scaleBy(x: 1, y: -1)
            ctx.scaleBy(x: CGFloat(scaleK), y: CGFloat(scaleK))
            ctx.translateBy(x: CGFloat(-x0), y: CGFloat(-y0))
            ctx.setFillColor(gray: 1.0, alpha: 1.0)
            ctx.setStrokeColor(gray: 1.0, alpha: 1.0)
            draw(ctx)
        }
        return bytes
    }

    static func bake() -> LivingOnyxLogoMap {
        let stoneMasks = facePaths.map { d in
            let p = parseSVGPath(d)
            return rasterizeMask { ctx in
                ctx.addPath(p)
                ctx.fillPath(using: .evenOdd)
            }
        }

        let bodyPolys: [[CGPoint]] = [
            [ptA, ptB, ptC, ptD],
            [ptA, ptD, ptF, ptE],
            [ptD, ptC, ptG, ptF],
        ]
        let bodyMasks = bodyPolys.map { pts in
            rasterizeMask { ctx in
                ctx.beginPath()
                ctx.addLines(between: pts)
                ctx.closePath()
                ctx.setLineWidth(0.8)
                ctx.drawPath(using: .fillStroke)
            }
        }

        let rimMask = rasterizeMask { ctx in
            ctx.setLineWidth(1.15 / CGFloat(scaleK))
            ctx.setLineJoin(.round)
            ctx.beginPath()
            ctx.addLines(between: [ptA, ptB, ptC, ptG, ptF, ptE])
            ctx.closePath()
            ctx.strokePath()
            for p in [ptA, ptC, ptF] {
                ctx.beginPath()
                ctx.move(to: ptD)
                ctx.addLine(to: p)
                ctx.strokePath()
            }
        }

        let ax = Double(ptA.x), ay = Double(ptA.y)
        let cx = Double(ptC.x), cy = Double(ptC.y)
        let dx = Double(ptD.x), dy = Double(ptD.y)
        let ex = Double(ptE.x), ey = Double(ptE.y)
        let fx = Double(ptF.x), fy = Double(ptF.y)
        let gx = Double(ptG.x), gy = Double(ptG.y)
        let det = (ax - dx) * (cy - dy) - (ay - dy) * (cx - dx)

        var map = [UInt8](repeating: 0, count: width * height)
        for j in 0..<height {
            for i in 0..<width {
                let n = j * width + i
                let f: Int
                if bodyMasks[0][n] > 127 { f = 0 }
                else if bodyMasks[1][n] > 127 { f = 1 }
                else if bodyMasks[2][n] > 127 { f = 2 }
                else { continue }

                let x = (Double(i) + 0.5) / scaleK + x0
                let y = (Double(j) + 0.5) / scaleK + y0
                var s: Double = 0
                var q: Double = 0
                var low = false

                if f == 0 {
                    let px = x - dx
                    let py = y - dy
                    let a = clamp((px * (cy - dy) - py * (cx - dx)) / det)
                    let b = clamp(((ax - dx) * py - (ay - dy) * px) / det)
                    s = a - b
                    q = -1.15 * a * b
                } else {
                    let topX = f == 1 ? ax : cx
                    let topY = f == 1 ? ay : cy
                    let footX = f == 1 ? ex : gx
                    let footY = f == 1 ? ey : gy
                    let t = clamp((x - dx) / (mix(topX, footX, 0.5) - dx))
                    let up = mix(dy, topY, t)
                    let dn = mix(fy, footY, t)
                    q = (y - up) / max(0.001, dn - up)
                    s = f == 1 ? t : -t
                    low = q > 0.95
                }

                let dither = (Double(bayer[(j & 3) * 4 + (i & 3)]) + 0.5) / 16.0 - 0.5
                let step = wrapInt(Int(floor((strata(s, q) + 8.0) * Double(steps) + dither)), steps)
                let letter = stoneMasks[f][n] < 128
                map[n] = UInt8(1 + (f * 2 + (letter || low ? 1 : 0)) * steps + step)

                if letter && !low {
                    let neighbors = [1, -1, width, -width]
                    for o in neighbors {
                        let idx = n + o
                        if idx >= 0 && idx < map.count && stoneMasks[f][idx] > 127 && bodyMasks[f][idx] > 127 {
                            map[n] = UInt8(252 + f)
                            break
                        }
                    }
                }
                if rimMask[n] > 110 {
                    map[n] = UInt8(250 + (f == 0 ? 1 : 0))
                }
            }
        }
        return LivingOnyxLogoMap(indices: map)
    }

    func renderFrame(elapsed: Double) -> CGImage? {
        let shift = (elapsed * 4.8).truncatingRemainder(dividingBy: Double(Self.steps))
        let light = (elapsed * 9.3).truncatingRemainder(dividingBy: Double(Self.steps))
        let shade: [Double] = [1.0, 0.94, 0.80]
        let frost: [Double] = [240, 234, 228]

        var pal = [UInt32](repeating: 0, count: 256)
        for f in 0..<3 {
            let g = shade[f]
            pal[252 + f] = Self.pack(246 * g, 238 * g, 226 * g)
        }
        pal[250] = Self.pack(214, 232, 232)
        pal[251] = Self.pack(245, 252, 252)

        for k in 0..<Self.steps {
            var u = (Self.wrapDouble(Double(k) - shift, Double(Self.steps)) / Double(Self.steps)) * 2.0
            u = (u > 1.0 ? 2.0 - u : u) * 31.0
            let i = min(30, Int(floor(u)))
            let frac = u - Double(i)
            let r = Self.mix(Self.stoneRGB[i * 3], Self.stoneRGB[i * 3 + 3], frac)
            let g = Self.mix(Self.stoneRGB[i * 3 + 1], Self.stoneRGB[i * 3 + 4], frac)
            let b = Self.mix(Self.stoneRGB[i * 3 + 2], Self.stoneRGB[i * 3 + 5], frac)
            let wave = 0.5 + 0.5 * cos(((Double(k) - light) * Self.tau) / Double(Self.steps))
            let gain = 0.76 + 0.22 * wave * wave * wave

            for f in 0..<3 {
                let gf = gain * shade[f]
                let zBoost = gf + 0.1
                let zr = (r * 0.5 + frost[f] * 0.5) * zBoost
                let zg = (g * 0.5 + frost[f] * 0.5) * zBoost
                let zb = (b * 0.5 + frost[f] * 0.5) * zBoost
                pal[1 + f * 2 * Self.steps + k] = Self.pack(r * gf, g * gf, b * gf)
                pal[1 + (f * 2 + 1) * Self.steps + k] = Self.pack(zr, zg, zb)
            }
        }

        var pixels = [UInt32](repeating: 0, count: indices.count)
        for n in 0..<indices.count {
            pixels[n] = pal[Int(indices[n])]
        }

        let byteCount = pixels.count * 4
        let data = pixels.withUnsafeBufferPointer { Data(buffer: $0) }
        guard let provider = CGDataProvider(data: data as CFData) else { return nil }
        let bitmapInfo = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        return CGImage(
            width: Self.width,
            height: Self.height,
            bitsPerComponent: 8,
            bitsPerPixel: 32,
            bytesPerRow: Self.width * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: bitmapInfo,
            provider: provider,
            decode: nil,
            shouldInterpolate: true,
            intent: .defaultIntent
        )
    }
}

/// Full-screen boot animation driven by the Living Onyx stone-cycling cube logo.
struct OnyxBootSplashView: View {
    let isPageLoaded: Bool
    let onFinished: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var logoMap: LivingOnyxLogoMap?
    @State private var startDate = Date()
    @State private var appeared = false
    @State private var dismissing = false
    @State private var minDurationReached = false
    @State private var forceTimeoutReached = false
    @State private var didFinish = false

    private let backdrop = Color(red: 0.04, green: 0.05, blue: 0.06)
    private let aquaGlow = Color(red: 0.60, green: 0.82, blue: 0.72)
    private let goldGlow = Color(red: 0.69, green: 0.55, blue: 0.25)

    var body: some View {
        ZStack {
            backdrop.ignoresSafeArea()

            // Subtle breathing Color Aqua + gold aura behind the slab
            RadialGradient(
                colors: [
                    aquaGlow.opacity(appeared ? 0.16 : 0.02),
                    goldGlow.opacity(appeared ? 0.09 : 0.0),
                    Color.clear,
                ],
                center: .center,
                startRadius: 14,
                endRadius: 210
            )
            .ignoresSafeArea()
            .scaleEffect(appeared ? 1.04 : 0.82)
            .animation(.easeOut(duration: 0.9), value: appeared)

            VStack(spacing: 20) {
                logoContent
                    .frame(width: 144, height: 159)
                    .shadow(color: aquaGlow.opacity(0.22), radius: 24, x: 0, y: 10)

                VStack(spacing: 9) {
                    Text("ONYX")
                        .font(.system(size: 16, weight: .semibold, design: .default))
                        .tracking(7.5)
                        .foregroundStyle(Color.white.opacity(0.92))

                    Capsule()
                        .fill(
                            LinearGradient(
                                colors: [aquaGlow.opacity(0.2), goldGlow.opacity(0.75), aquaGlow.opacity(0.6)],
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                        )
                        .frame(width: appeared ? 62 : 12, height: 2)
                        .animation(.easeOut(duration: 0.8), value: appeared)
                }
            }
            .scaleEffect(dismissing ? 1.06 : (appeared ? 1.0 : 0.86))
            .opacity(dismissing ? 0.0 : (appeared ? 1.0 : 0.0))
        }
        .allowsHitTesting(!dismissing)
        .onAppear {
            startDate = Date()
            withAnimation(.spring(response: 0.65, dampingFraction: 0.82)) {
                appeared = true
            }
            Task.detached(priority: .userInitiated) {
                let baked = LivingOnyxLogoMap.bake()
                await MainActor.run {
                    self.logoMap = baked
                }
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 1_150_000_000)
                minDurationReached = true
                attemptDismissIfReady()
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 3_800_000_000)
                forceTimeoutReached = true
                attemptDismissIfReady()
            }
        }
        .onChange(of: isPageLoaded) { _, loaded in
            if loaded {
                attemptDismissIfReady()
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading Onyx Companion")
    }

    @ViewBuilder
    private var logoContent: some View {
        if let logoMap {
            if reduceMotion {
                if let cgImage = logoMap.renderFrame(elapsed: 0) {
                    Image(decorative: cgImage, scale: 1.0)
                        .resizable()
                        .interpolation(.medium)
                        .scaledToFit()
                }
            } else {
                TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { context in
                    let elapsed = max(0, context.date.timeIntervalSince(startDate))
                    if let cgImage = logoMap.renderFrame(elapsed: elapsed) {
                        Image(decorative: cgImage, scale: 1.0)
                            .resizable()
                            .interpolation(.medium)
                            .scaledToFit()
                    }
                }
            }
        } else {
            Image(systemName: "cube.fill")
                .resizable()
                .scaledToFit()
                .foregroundStyle(
                    LinearGradient(
                        colors: [aquaGlow.opacity(0.65), goldGlow.opacity(0.75)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
                .padding(24)
        }
    }

    @MainActor
    private func attemptDismissIfReady() {
        guard !didFinish else { return }
        guard (minDurationReached && isPageLoaded) || forceTimeoutReached else { return }
        didFinish = true
        withAnimation(.easeOut(duration: 0.42)) {
            dismissing = true
        }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 440_000_000)
            onFinished()
        }
    }
}
