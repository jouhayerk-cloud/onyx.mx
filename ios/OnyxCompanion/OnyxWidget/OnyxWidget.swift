import AppIntents
import ImageIO
import SwiftUI
import WidgetKit

// Talan (dark) and Aqua (light) themes (src/styles/tokens.css) and the Standard inventory card (src/styles/cards.css).
private enum Talan {
    static let ground = dynamic("#161918", "#fdfcf0")
    static let slab = dynamic("#222627", "#f5fbfb")
    static let slabElevated = dynamic("#262b2c", "#ffffff")
    static let edge = dynamic(Color(hex: "#b8860b").opacity(0.22), Color(hex: "#00bcd4").opacity(0.25))
    static let well = dynamic(Color.white.opacity(0.05), ink.opacity(0.06))
    static let text = dynamic("#f5f5f0", "#0b2a33")
    static let secondary = dynamic("#9da29b", "#435159")
    static let rim = dynamic(Color.white.opacity(0.36), ink.opacity(0.18))
    static let rimSoft = dynamic(Color.white.opacity(0.10), ink.opacity(0.08))
    static let sheen = dynamic(Color.white.opacity(0.22), Color.white.opacity(0.55))
    static let shade = dynamic(Color.black.opacity(0.12), ink.opacity(0.03))
    static let shadow = dynamic(Color.black, ink.opacity(0.35))

    private static let ink = Color(hex: "#0b2a33")

    private static func dynamic(_ dark: Color, _ light: Color) -> Color {
        Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(dark) : UIColor(light) })
    }

    private static func dynamic(_ dark: String, _ light: String) -> Color {
        dynamic(Color(hex: dark), Color(hex: light))
    }
}

/// The app's live logo (Shared/LivingOnyxLogo.swift), baked once.
private enum OnyxLogo {
    static let image: CGImage? = LivingOnyxLogoMap.bake().renderFrame(elapsed: 0)
}

// Full 26-vendor color lookup matching src/lib/consts.tsx (codes only; no confidential vendor names).
private enum VendorPalette {
    static let colors: [String: String] = [
        "JM": "#6BCEBB",
        "EM": "#00AEEF",
        "CA": "#85C1E9",
        "AN": "#FFED00",
        "SU": "#B19CD9",
        "TE": "#D11C7E",
        "DH": "#8DC63F",
        "ML": "#F9A17A",
        "GE": "#F7941D",
        "FR": "#F36F21",
        "ET": "#636466",
        "AM": "#A89285",
        "BT": "#603913",
        "RF": "#00A591",
        "GS": "#FFCB05",
        "CP": "#A01E5D",
        "GM": "#E6194B",
        "MM": "#911EB4",
        "IH": "#F3FF94",
        "ON": "#4B5563",
        "SIMONA": "#E6194B",
        "JUAN": "#3C89D0",
        "R": "#737104",
        "M": "#4f2068",
        "W": "#e67e22",
        "C": "#d35400",
    ]

    static let orderedPrefixes: [String] = colors.keys.sorted { $0.count > $1.count }

    static func vendorCode(from raw: String) -> String {
        let upper = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if colors[upper] != nil { return upper }
        for prefix in orderedPrefixes where upper.hasPrefix(prefix) {
            return prefix
        }
        return String(upper.prefix(2))
    }

    static func hexColor(for codeOrBarcode: String) -> String {
        let code = vendorCode(from: codeOrBarcode)
        return colors[code] ?? "#d4af37"
    }

    /// Black or white, whichever reads on a solid fill of this colour (WCAG relative luminance).
    static func ink(on hex: String) -> Color {
        let v = UInt32(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0xCCCCCC
        func linear(_ shift: UInt32) -> Double {
            let c = Double((v >> shift) & 0xFF) / 255
            return c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        let luminance = 0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0)
        return luminance > 0.179 ? .black : .white
    }
}

struct LatestEntry: TimelineEntry {
    let date: Date
    let cards: [WidgetCard]
    let selectedIndex: Int
}

// MARK: - Interactive Widget Intents

struct StepWidgetCardIntent: AppIntent {
    static var title: LocalizedStringResource = "Switch Inventory Card"
    static var description = IntentDescription("Steps forward or backward through the latest Onyx items.")

    @Parameter(title: "Step")
    var delta: Int

    init() {
        self.delta = 1
    }

    init(delta: Int) {
        self.delta = delta
    }

    func perform() async throws -> some IntentResult {
        let cards = WidgetSnapshot.load()
        if !cards.isEmpty {
            let nextIdx = WidgetSnapshot.stepSelectedIndex(delta: delta, count: cards.count)
            await WidgetFeedFetcher.fetchThumbnailIfNeeded(for: cards[nextIdx], waitingAtMost: 1)
        }
        WidgetCenter.shared.reloadTimelines(ofKind: WidgetSnapshot.widgetKind)
        return .result()
    }
}

struct SelectWidgetCardIntent: AppIntent {
    static var title: LocalizedStringResource = "Select Inventory Card"
    static var description = IntentDescription("Jumps directly to an inventory card in the gallery.")

    @Parameter(title: "Index")
    var index: Int

    init() {
        self.index = 0
    }

    init(index: Int) {
        self.index = index
    }

    func perform() async throws -> some IntentResult {
        let cards = WidgetSnapshot.load()
        if !cards.isEmpty {
            let safe = ((index % cards.count) + cards.count) % cards.count
            WidgetSnapshot.setSelectedIndex(safe)
            await WidgetFeedFetcher.fetchThumbnailIfNeeded(for: cards[safe], waitingAtMost: 1)
        }
        WidgetCenter.shared.reloadTimelines(ofKind: WidgetSnapshot.widgetKind)
        return .result()
    }
}

// MARK: - Feed Fetcher (Free Apple ID fallback — zero financial fields)

private enum WidgetFeedFetcher {
    static let endpoint = URL(string: "https://yircifkayqpuydfdqzlm.supabase.co/functions/v1/artifact?latest=24&format=json")!

    private struct FeedResponse: Decodable {
        let items: [FeedItem]?
    }

    private struct FeedSpecs: Decodable {
        let widthCm: Double?
        let heightCm: Double?
        let lengthCm: Double?
    }

    private struct FeedItem: Decodable {
        let tag: String
        let vendor: String?
        let name: String?
        let stone: String?
        let specs: FeedSpecs?
        let image: String?
        let cutout: String?
    }

    private static func formatDim(_ v: Double?) -> String? {
        guard let v = v, v > 0 else { return nil }
        return v.rounded() == v ? String(Int(v)) : String(format: "%.1f", v)
    }

    private static func formatSize(_ specs: FeedSpecs?) -> String {
        guard let specs else { return "" }
        let parts = [formatDim(specs.widthCm), formatDim(specs.heightCm), formatDim(specs.lengthCm)]
            .compactMap { $0 }
        return parts.isEmpty ? "" : parts.joined(separator: "×") + " cm"
    }

    private static func sizedHttpsUrl(_ raw: String?) -> String? {
        guard let s = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              s.lowercased().hasPrefix("https://") else {
            return nil
        }
        if s.contains("lh3.googleusercontent.com/") && !s.contains("=") {
            return s + "=w300"
        }
        return s
    }

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 6
        config.timeoutIntervalForResource = 12
        return URLSession(configuration: config)
    }()

    private static func makeThumbnailJPEG(from data: Data, maxPixelSize: CGFloat = 260) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            return nil
        }
        return UIImage(cgImage: cgImage).jpegData(compressionQuality: 0.78)
    }

    static func fetchThumbnailIfNeeded(for card: WidgetCard) async {
        guard let folder = WidgetSnapshot.folder,
              let file = WidgetSnapshot.imageFile(for: card.id),
              !FileManager.default.fileExists(atPath: file.path),
              let raw = card.imageUrl,
              let url = URL(string: raw),
              url.scheme?.lowercased() == "https",
              let (imgData, _) = try? await session.data(from: url),
              let jpeg = makeThumbnailJPEG(from: imgData, maxPixelSize: 260) else {
            return
        }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? jpeg.write(to: file, options: .atomic)
    }

    /// For taps: the card must turn at once, so a slow photo is left for the next refresh.
    static func fetchThumbnailIfNeeded(for card: WidgetCard, waitingAtMost seconds: Double) async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await fetchThumbnailIfNeeded(for: card) }
            group.addTask { try? await Task.sleep(for: .seconds(seconds)) }
            await group.next()
            group.cancelAll()
        }
    }

    static func fetchAndCache(selectedIndex: Int = 0, maxThumbnails: Int = 24) async -> [WidgetCard] {
        var req = URLRequest(url: endpoint, timeoutInterval: 8)
        req.httpMethod = "GET"
        req.setValue("application/json", forHTTPHeaderField: "Accept")

        guard let (data, response) = try? await session.data(for: req),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let decoded = try? JSONDecoder().decode(FeedResponse.self, from: data),
              let items = decoded.items, !items.isEmpty else {
            return WidgetSnapshot.load()
        }

        let cards: [WidgetCard] = items.prefix(24).map { item in
            let fullName = (item.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let tokens = fullName.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: true)
            let shape = tokens.first.map(String.init) ?? "OBJ"
            let desc = tokens.count > 1 ? String(tokens[1]) : ""
            let rawVendor = (item.vendor ?? item.tag).trimmingCharacters(in: .whitespacesAndNewlines)
            let imgUrl = sizedHttpsUrl(item.cutout) ?? sizedHttpsUrl(item.image)
            return WidgetCard(
                id: item.tag,
                barcode: item.tag,
                vendorColor: VendorPalette.hexColor(for: rawVendor),
                shape: shape,
                desc: desc,
                stone: (item.stone ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
                size: formatSize(item.specs),
                imageUrl: imgUrl
            )
        }

        guard let folder = WidgetSnapshot.folder, let cardsFile = WidgetSnapshot.cardsFile else {
            return cards
        }
        let fm = FileManager.default
        try? fm.createDirectory(at: folder, withIntermediateDirectories: true)

        // Persist cards.json immediately so WidgetKit never loses text data to image timeouts or memory limits.
        // A gallery preview has only some photos: saved, it would count as fresh and leave the rest blank.
        if maxThumbnails >= cards.count, let json = try? JSONEncoder().encode(cards) {
            try? json.write(to: cardsFile, options: .atomic)
        }

        // Every photo the grid can show, nearest to the active card first, max 3 concurrent fetches.
        // shortcut: no new batch after 10 s (WidgetKit stops slow widgets); what is missing comes with the next refresh.
        let safeSelected = ((selectedIndex % cards.count) + cards.count) % cards.count
        func distance(_ index: Int) -> Int {
            let steps = abs(index - safeSelected)
            return min(steps, cards.count - steps)
        }
        let targetCards = cards.indices.sorted { distance($0) < distance($1) }.prefix(maxThumbnails).map { cards[$0] }
        let deadline = Date().addingTimeInterval(10)
        for start in stride(from: 0, to: targetCards.count, by: 3) where Date() < deadline {
            await withTaskGroup(of: Void.self) { group in
                for card in targetCards[start..<min(start + 3, targetCards.count)] {
                    group.addTask {
                        await fetchThumbnailIfNeeded(for: card)
                    }
                }
            }
        }

        let keep = Set(cards.compactMap { WidgetSnapshot.imageFile(for: $0.id)?.lastPathComponent })
        for name in (try? fm.contentsOfDirectory(atPath: folder.path)) ?? [] where name.hasSuffix(".jpg") && !keep.contains(name) {
            try? fm.removeItem(at: folder.appendingPathComponent(name))
        }

        return cards
    }
}

// MARK: - Timeline Provider

struct LatestProvider: TimelineProvider {
    func placeholder(in context: Context) -> LatestEntry {
        LatestEntry(date: .now, cards: [], selectedIndex: 0)
    }

    func getSnapshot(in context: Context, completion: @escaping (LatestEntry) -> Void) {
        let cached = WidgetSnapshot.load()
        if !cached.isEmpty {
            completion(LatestEntry(date: .now, cards: cached, selectedIndex: WidgetSnapshot.loadSelectedIndex(count: cached.count)))
            return
        }
        Task {
            let cards = await WidgetFeedFetcher.fetchAndCache(selectedIndex: 0, maxThumbnails: context.isPreview ? 3 : 24)
            completion(LatestEntry(date: .now, cards: cards, selectedIndex: WidgetSnapshot.loadSelectedIndex(count: cards.count)))
        }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<LatestEntry>) -> Void) {
        let cached = WidgetSnapshot.load()
        let nextRefresh = Date().addingTimeInterval(1800)

        // Serve immediately from cache on interactive reloads so card flips feel instant.
        if !cached.isEmpty && (WidgetSnapshot.hasAppGroup || WidgetSnapshot.isCacheFresh(maxAge: 1800)) {
            let idx = WidgetSnapshot.loadSelectedIndex(count: cached.count)
            completion(Timeline(entries: [LatestEntry(date: .now, cards: cached, selectedIndex: idx)], policy: .after(nextRefresh)))
            return
        }

        let selectedIdx = WidgetSnapshot.loadSelectedIndex(count: max(1, cached.count))
        Task {
            let cards = await WidgetFeedFetcher.fetchAndCache(selectedIndex: selectedIdx)
            let idx = WidgetSnapshot.loadSelectedIndex(count: cards.count)
            let retryAfter = cards.isEmpty ? Date().addingTimeInterval(120) : nextRefresh
            completion(Timeline(entries: [LatestEntry(date: .now, cards: cards, selectedIndex: idx)], policy: .after(retryAfter)))
        }
    }
}

// MARK: - Views

private struct VendorBadge: View {
    @Environment(\.widgetRenderingMode) private var renderingMode
    let code: String
    let hex: String

    var body: some View {
        // Tinted/clear rendering flattens colours to one tint, so a solid fill would hide its own text.
        let solid = renderingMode == .fullColor
        let color = Color(hex: hex)
        Text(code)
            .font(.system(size: 9, weight: .black, design: .monospaced))
            .foregroundStyle(solid ? VendorPalette.ink(on: hex) : Talan.text)
            .lineLimit(1)
            .padding(.horizontal, 6)
            .padding(.vertical, 2.5)
            .background(color.opacity(solid ? 1 : 0.16), in: Capsule())
            .overlay(Capsule().stroke(solid ? Talan.rim : color.opacity(0.48), lineWidth: 0.7))
            .widgetAccentable()
    }
}

/// Vendor colour as a bar or dot, outlined so pale colours show on light and dark ones on dark.
private struct VendorMark: View {
    let color: Color

    var body: some View {
        Capsule()
            .fill(color)
            .overlay(Capsule().stroke(Talan.rim, lineWidth: 0.5))
            .widgetAccentable()
    }
}

private struct CardPhoto: View {
    let card: WidgetCard
    var cornerRadius: CGFloat = 8

    var body: some View {
        Talan.well
            .overlay {
                if let file = WidgetSnapshot.imageFile(for: card.id),
                   let image = UIImage(contentsOfFile: file.path) {
                    if #available(iOS 18.0, *) {
                        Image(uiImage: image)
                            .resizable()
                            .widgetAccentedRenderingMode(.fullColor)
                            .scaledToFill()
                    } else {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                    }
                } else {
                    Image(systemName: "photo")
                        .font(.system(size: 16, weight: .light))
                        .foregroundStyle(Talan.secondary.opacity(0.45))
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .stroke(
                        LinearGradient(
                            colors: [Talan.rim, Color.clear, Talan.rimSoft],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ),
                        lineWidth: 0.7
                    )
            )
            .accessibilityHidden(true)
    }
}

private extension View {
    /// Translucent Liquid Glass card chrome mirroring src/styles/slab-glass.css (--slab-sheen)
    /// and native iOS 26/27 Clear & Tinted widget rendering.
    @ViewBuilder
    func onyxWidgetGlass(accent: Color, cornerRadius: CGFloat, elevated: Bool, isGlassMode: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        self
            .background {
                ZStack {
                    if !isGlassMode {
                        shape.fill(.ultraThinMaterial)
                        shape.fill(Talan.slabElevated.opacity(elevated ? 0.68 : 0.52))
                    } else {
                        shape.fill(Color.white.opacity(elevated ? 0.12 : 0.06))
                    }
                    shape.fill(
                        LinearGradient(
                            colors: [isGlassMode ? Color.white.opacity(0.22) : Talan.sheen, Color.clear, Talan.shade],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                }
            }
            .clipShape(shape)
            .overlay(
                shape.stroke(
                    LinearGradient(
                        colors: isGlassMode
                            ? [Color.white.opacity(0.36), accent.opacity(0.55), Color.white.opacity(0.10)]
                            : [Talan.rim, accent.opacity(0.55), Talan.rimSoft],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ),
                    lineWidth: elevated ? 1.15 : 0.8
                )
            )
    }
}

struct LatestItemsView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var renderingMode
    let entry: LatestEntry

    private var isGlassMode: Bool {
        renderingMode != .fullColor
    }

    private var count: Int { entry.cards.count }
    private var activeIndex: Int {
        guard count > 0 else { return 0 }
        return ((entry.selectedIndex % count) + count) % count
    }

    private func wrappedIndex(_ offset: Int) -> Int {
        guard count > 0 else { return 0 }
        return ((activeIndex + offset) % count + count) % count
    }

    private func accentHex(for card: WidgetCard) -> String {
        card.vendorColor.isEmpty ? VendorPalette.hexColor(for: card.barcode) : card.vendorColor
    }

    private func accent(for card: WidgetCard) -> Color {
        Color(hex: accentHex(for: card))
    }

    private var isExtraLarge: Bool {
        if #available(iOS 27.0, *) {
            return family == .systemExtraLargePortrait
        }
        return false
    }

    private func itemURL(for id: String) -> URL? {
        guard !id.isEmpty,
              let encoded = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            return nil
        }
        return URL(string: "onyxcompanion://item/\(encoded)")
    }

    var body: some View {
        Group {
            if entry.cards.isEmpty {
                VStack(spacing: 5) {
                    Text("Latest items")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Talan.text)
                    Text("Open Onyx Companion to load them.")
                        .font(.system(size: 12))
                        .foregroundStyle(Talan.secondary)
                }
                .multilineTextAlignment(.center)
            } else {
                switch family {
                case .systemSmall:
                    smallView
                case .systemMedium:
                    mediumCoverFlowView
                default:
                    if isExtraLarge {
                        extraLargeView
                    } else {
                        largeCoverFlowView
                    }
                }
            }
        }
        .padding(family == .systemSmall ? 9 : 11)
        .containerBackground(for: .widget) {
            widgetBackground
        }
    }

    private var widgetBackground: some View {
        let activeColor = entry.cards.isEmpty ? Color(hex: "#6BCEBB") : accent(for: entry.cards[activeIndex])
        return ZStack {
            if isGlassMode {
                Color.clear
                LinearGradient(
                    colors: [Color.white.opacity(0.08), Color.clear],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
            } else {
                Talan.ground.opacity(0.88)
                RadialGradient(
                    colors: [activeColor.opacity(0.24), Color.clear],
                    center: .top,
                    startRadius: 4,
                    endRadius: 220
                )
                // Stone wash in the live logo's colours.
                LinearGradient(
                    colors: [
                        Color(hex: "#af8d40").opacity(0.14),
                        Color(hex: "#b8c5b0").opacity(0.07),
                        Color(hex: "#a6ddde").opacity(0.11),
                        Color(hex: "#d1aa65").opacity(0.12),
                    ],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
                LinearGradient(
                    colors: [Talan.sheen.opacity(0.36), Color.clear, Talan.shade.opacity(0.7)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
            }
        }
    }

    // MARK: Small — Single Hero Card + Prev/Next

    private var smallView: some View {
        let card = entry.cards[activeIndex]
        let color = accent(for: card)
        let code = VendorPalette.vendorCode(from: card.barcode)

        return VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 4) {
                VendorBadge(code: code, hex: accentHex(for: card))
                Spacer(minLength: 2)
                if count > 1 {
                    navButton(delta: -1, size: 19, iconSize: 9, color: color)
                    navButton(delta: 1, size: 19, iconSize: 9, color: color)
                }
            }

            CardPhoto(card: card, cornerRadius: 8)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .overlay(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .stroke(color.opacity(0.35), lineWidth: 1)
                )

            VStack(alignment: .leading, spacing: 1) {
                HStack {
                    Text(card.barcode)
                        .font(.system(size: 10, weight: .heavy, design: .monospaced))
                        .foregroundStyle(Talan.text)
                        .widgetAccentable()
                        .lineLimit(1)
                    Spacer()
                    Text("\(activeIndex + 1)/\(count)")
                        .font(.system(size: 9, weight: .semibold, design: .monospaced))
                        .foregroundStyle(Talan.secondary)
                }
                (Text(card.shape).fontWeight(.black)
                    + Text(card.desc.isEmpty ? "" : " " + card.desc).fontWeight(.bold).foregroundColor(Talan.text.opacity(0.75)))
                    .font(.system(size: 11))
                    .textCase(.uppercase)
                    .foregroundStyle(Talan.text)
                    .lineLimit(1)
            }
        }
        .padding(7)
        .onyxWidgetGlass(accent: color, cornerRadius: 12, elevated: true, isGlassMode: isGlassMode)
        .widgetURL(itemURL(for: card.id))
    }

    // MARK: Medium — 3-Card Interactive Cover Flow Gallery

    private var mediumCoverFlowView: some View {
        let activeCard = entry.cards[activeIndex]
        let activeColor = accent(for: activeCard)
        let prevIdx = wrappedIndex(-1)
        let nextIdx = wrappedIndex(1)

        return VStack(spacing: 6) {
            ZStack {
                if count > 2 {
                    sideCoverCard(index: prevIdx, angle: 26, xOffset: -96)
                } else if count == 2 {
                    sideCoverCard(index: nextIdx, angle: -26, xOffset: 96)
                }

                if count > 2 {
                    sideCoverCard(index: nextIdx, angle: -26, xOffset: 96)
                }

                centerHeroCard(card: activeCard, color: activeColor)
                    .zIndex(2)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            controlStrip(activeColor: activeColor, maxDots: 12)
        }
    }

    private func sideCoverCard(index: Int, angle: Double, xOffset: CGFloat) -> some View {
        let card = entry.cards[index]
        let color = accent(for: card)
        return Button(intent: SelectWidgetCardIntent(index: index)) {
            VStack(spacing: 3) {
                CardPhoto(card: card, cornerRadius: 6)
                HStack(spacing: 3) {
                    VendorMark(color: color)
                        .frame(width: 5, height: 5)
                    Text(VendorPalette.vendorCode(from: card.barcode))
                        .font(.system(size: 8, weight: .black, design: .monospaced))
                        .foregroundStyle(Talan.text)
                        .lineLimit(1)
                }
            }
            .padding(4)
            .frame(width: 82, height: 96)
            .onyxWidgetGlass(accent: color, cornerRadius: 9, elevated: false, isGlassMode: isGlassMode)
            .rotation3DEffect(.degrees(angle), axis: (x: 0, y: 1, z: 0), perspective: 0.65)
            .scaleEffect(0.86)
            .opacity(0.68)
        }
        .buttonStyle(.plain)
        .offset(x: xOffset)
        .accessibilityLabel("Show item \(index + 1): \(card.shape) \(card.desc)")
    }

    @ViewBuilder
    private func centerHeroCard(card: WidgetCard, color: Color) -> some View {
        let code = VendorPalette.vendorCode(from: card.barcode)
        let inner = HStack(spacing: 8) {
            CardPhoto(card: card, cornerRadius: 8)
                .frame(width: 82, height: 82)
                .overlay(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .stroke(color.opacity(0.4), lineWidth: 0.9)
                )

            VStack(alignment: .leading, spacing: 3) {
                VendorBadge(code: code, hex: accentHex(for: card))

                Text(card.barcode)
                    .font(.system(size: 10, weight: .heavy, design: .monospaced))
                    .foregroundStyle(Talan.text)
                    .widgetAccentable()
                    .lineLimit(1)

                Text(card.shape)
                    .font(.system(size: 12, weight: .black))
                    .textCase(.uppercase)
                    .foregroundStyle(Talan.text)
                    .lineLimit(1)

                if !card.desc.isEmpty {
                    Text(card.desc)
                        .font(.system(size: 10, weight: .semibold))
                        .textCase(.uppercase)
                        .foregroundStyle(Talan.text.opacity(0.75))
                        .lineLimit(1)
                }

                Text(card.stone.isEmpty ? "—" : card.stone)
                    .font(.system(size: 10))
                    .foregroundStyle(Talan.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(7)
        .frame(width: 214, height: 98)
        .overlay(alignment: .leading) {
            VendorMark(color: color)
                .frame(width: 3)
                .padding(.vertical, 8)
        }
        .onyxWidgetGlass(accent: color, cornerRadius: 12, elevated: true, isGlassMode: isGlassMode)
        .shadow(color: Talan.shadow.opacity(isGlassMode ? 0.25 : 0.45), radius: 10, x: 0, y: 4)

        if let url = itemURL(for: card.id) {
            Link(destination: url) { inner }
        } else {
            inner
        }
    }

    // MARK: Large — Full Cover Flow Gallery + Styled Detail Card + Filmstrip

    private var largeCoverFlowView: some View {
        let activeCard = entry.cards[activeIndex]
        let activeColor = accent(for: activeCard)

        return VStack(spacing: 6) {
            galleryHeader

            // The stage takes what the fixed rows leave, so smaller phones do not clip.
            coverFlowStage
                .frame(maxWidth: .infinity, maxHeight: 158)

            // Styled Talan Detail Card
            styledDetailCard(card: activeCard, color: activeColor)

            // Interactive Mini Filmstrip
            if count > 1 {
                filmstrip
            }
        }
    }

    // MARK: Extra Large — Legend + Cover Flow + Detail Card + Grid

    private var extraLargeView: some View {
        let activeCard = entry.cards[activeIndex]

        return VStack(spacing: 8) {
            galleryHeader
            vendorLegend
            coverFlowStage
                .frame(maxWidth: .infinity)
                .frame(height: 158)
            styledDetailCard(card: activeCard, color: accent(for: activeCard))
            photoGrid
        }
    }

    private var galleryHeader: some View {
        let activeCard = entry.cards[activeIndex]
        let activeColor = accent(for: activeCard)

        return HStack(spacing: 6) {
            logoImage
            Text("ONYX")
                .font(.system(size: 11, weight: .bold))
                .tracking(2.5)
                .foregroundStyle(Talan.secondary)
            VendorBadge(code: VendorPalette.vendorCode(from: activeCard.barcode), hex: accentHex(for: activeCard))
            Spacer()
            Text("\(activeIndex + 1) / \(count)")
                .font(.system(size: 10, weight: .semibold, design: .monospaced))
                .foregroundStyle(Talan.secondary)
            if count > 1 {
                navButton(delta: -1, size: 22, iconSize: 10, color: activeColor)
                navButton(delta: 1, size: 22, iconSize: 10, color: activeColor)
            }
        }
    }

    @ViewBuilder
    private var logoImage: some View {
        if let cube = OnyxLogo.image {
            let image = Image(decorative: cube, scale: 1).resizable()
            Group {
                if #available(iOS 18.0, *) {
                    image.widgetAccentedRenderingMode(.fullColor).scaledToFit()
                } else {
                    image.scaledToFit()
                }
            }
            .frame(width: 18, height: 20)
        }
    }

    // Cover Flow 3D Photo Stage
    private var coverFlowStage: some View {
        let activeCard = entry.cards[activeIndex]
        let activeColor = accent(for: activeCard)

        return ZStack {
            if count > 1 {
                largeSidePhoto(index: wrappedIndex(-1), angle: 28, xOffset: -108)
            }
            if count > 2 {
                largeSidePhoto(index: wrappedIndex(1), angle: -28, xOffset: 108)
            }

            let heroPhoto = CardPhoto(card: activeCard, cornerRadius: 12)
                .frame(width: 158)
                .frame(maxHeight: 154)
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(activeColor.opacity(0.65), lineWidth: 1.4)
                )
                .shadow(color: activeColor.opacity(0.28), radius: 14, x: 0, y: 6)
                .shadow(color: Talan.shadow.opacity(0.5), radius: 10, x: 0, y: 6)
                .zIndex(2)

            if let url = itemURL(for: activeCard.id) {
                Link(destination: url) { heroPhoto }
            } else {
                heroPhoto
            }
        }
    }

    /// One line of vendor chips with counts, most items first; drops chips until it fits.
    private var vendorLegend: some View {
        let groups = Dictionary(grouping: entry.cards) { VendorPalette.vendorCode(from: $0.barcode) }
            .sorted { $0.value.count == $1.value.count ? $0.key < $1.key : $0.value.count > $1.value.count }

        return ViewThatFits(in: .horizontal) {
            ForEach(Array((1...max(1, groups.count)).reversed()), id: \.self) { limit in
                HStack(spacing: 4) {
                    ForEach(groups.prefix(limit), id: \.key) { group in
                        VendorBadge(code: "\(group.key) \(group.value.count)", hex: accentHex(for: group.value[0]))
                            .fixedSize()
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Four columns, as many rows as fit; the page follows the selected item.
    private var photoGrid: some View {
        GeometryReader { geo in
            let gap: CGFloat = 6
            let side = max(1, (geo.size.width - gap * 3) / 4)
            let rows = max(1, Int((geo.size.height + gap) / (side + gap)))
            let start = activeIndex / (rows * 4) * (rows * 4)

            VStack(spacing: gap) {
                ForEach(0..<rows, id: \.self) { row in
                    HStack(spacing: gap) {
                        ForEach(0..<4, id: \.self) { column in
                            let idx = start + row * 4 + column
                            if idx < count {
                                gridCell(index: idx)
                            } else {
                                Color.clear
                            }
                        }
                    }
                }
            }
        }
    }

    private func gridCell(index: Int) -> some View {
        let card = entry.cards[index]
        let color = accent(for: card)
        let isCurrent = index == activeIndex
        return Button(intent: SelectWidgetCardIntent(index: index)) {
            VStack(spacing: 2) {
                CardPhoto(card: card, cornerRadius: 6)
                VendorMark(color: color)
                    .frame(height: 3)
                Text(card.barcode)
                    .font(.system(size: 8, weight: .heavy, design: .monospaced))
                    .foregroundStyle(Talan.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .padding(3)
            .onyxWidgetGlass(accent: isCurrent ? color : color.opacity(0.45), cornerRadius: 8, elevated: isCurrent, isGlassMode: isGlassMode)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Show item \(index + 1): \(card.shape) \(card.desc)")
    }

    private func largeSidePhoto(index: Int, angle: Double, xOffset: CGFloat) -> some View {
        let card = entry.cards[index]
        let color = accent(for: card)
        return Button(intent: SelectWidgetCardIntent(index: index)) {
            CardPhoto(card: card, cornerRadius: 10)
                .frame(width: 102)
                .frame(maxHeight: 124)
                .onyxWidgetGlass(accent: color, cornerRadius: 10, elevated: false, isGlassMode: isGlassMode)
                .rotation3DEffect(.degrees(angle), axis: (x: 0, y: 1, z: 0), perspective: 0.6)
                .scaleEffect(0.88)
                .opacity(0.62)
        }
        .buttonStyle(.plain)
        .offset(x: xOffset)
        .accessibilityLabel("Show item \(index + 1): \(card.shape) \(card.desc)")
    }

    @ViewBuilder
    private func styledDetailCard(card: WidgetCard, color: Color) -> some View {
        let body = HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(card.barcode)
                    .font(.system(size: 11, weight: .heavy, design: .monospaced))
                    .foregroundStyle(Talan.text)
                    .widgetAccentable()
                    .lineLimit(1)

                (Text(card.shape).fontWeight(.black)
                    + Text(card.desc.isEmpty ? "" : " " + card.desc).fontWeight(.bold).foregroundColor(Talan.text.opacity(0.76)))
                    .font(.system(size: 13))
                    .textCase(.uppercase)
                    .foregroundStyle(Talan.text)
                    .lineLimit(1)

                HStack(spacing: 6) {
                    Text(card.stone.isEmpty ? "—" : card.stone)
                        .font(.system(size: 11))
                        .foregroundStyle(Talan.secondary)
                        .lineLimit(1)

                    Spacer(minLength: 4)

                    if !card.size.isEmpty {
                        Text(card.size)
                            .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                            .foregroundStyle(Talan.text)
                            .lineLimit(1)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2.5)
                            .background(color.opacity(0.16), in: RoundedRectangle(cornerRadius: 6))
                            .overlay(RoundedRectangle(cornerRadius: 6).stroke(color.opacity(0.36), lineWidth: 0.6))
                            .widgetAccentable()
                    }
                }
            }
        }
        .padding(.vertical, 8)
        .padding(.leading, 12)
        .padding(.trailing, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .leading) {
            VendorMark(color: color)
                .frame(width: 4)
                .padding(.vertical, 8)
        }
        .onyxWidgetGlass(accent: color, cornerRadius: 11, elevated: true, isGlassMode: isGlassMode)

        if let url = itemURL(for: card.id) {
            Link(destination: url) { body }
        } else {
            body
        }
    }

    /// Two rows of six; the page follows the selected item, so tapping does not reshuffle the cells.
    private var filmstrip: some View {
        let start = activeIndex / 12 * 12

        return VStack(spacing: 4) {
            ForEach(0..<(count > 6 ? 2 : 1), id: \.self) { row in
                HStack(spacing: 6) {
                    ForEach(0..<6, id: \.self) { column in
                        let idx = start + row * 6 + column
                        if idx < count {
                            filmstripCell(index: idx)
                        } else {
                            Color.clear.frame(height: 30)
                        }
                    }
                }
            }
        }
    }

    private func filmstripCell(index: Int) -> some View {
        let card = entry.cards[index]
        let isCurrent = index == activeIndex
        let color = accent(for: card)
        return Button(intent: SelectWidgetCardIntent(index: index)) {
            CardPhoto(card: card, cornerRadius: 6)
                .frame(maxWidth: .infinity)
                .frame(height: 30)
                .onyxWidgetGlass(accent: isCurrent ? color : color.opacity(0.45), cornerRadius: 6, elevated: isCurrent, isGlassMode: isGlassMode)
                .opacity(isCurrent ? 1.0 : 0.62)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Jump to item \(index + 1)")
    }

    private func controlStrip(activeColor: Color, maxDots: Int) -> some View {
        let dotCount = min(count, maxDots)
        let activeDot = count <= maxDots ? activeIndex : (activeIndex * maxDots / max(1, count))
        return HStack(spacing: 8) {
            if count > 1 {
                navButton(delta: -1, size: 22, iconSize: 10, color: activeColor)
            }
            Spacer(minLength: 4)
            HStack(spacing: 4) {
                ForEach(0..<dotCount, id: \.self) { i in
                    // With more items than dots, a dot stands for the first item of its group.
                    let item = i == activeDot ? activeIndex : (i * count + dotCount - 1) / dotCount
                    VendorMark(color: accent(for: entry.cards[item]))
                        .frame(width: i == activeDot ? 14 : 5, height: i == activeDot ? 5 : 4)
                }
            }
            Text("\(activeIndex + 1)/\(count)")
                .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                .foregroundStyle(Talan.secondary)
            Spacer(minLength: 4)
            if count > 1 {
                navButton(delta: 1, size: 22, iconSize: 10, color: activeColor)
            }
        }
    }

    private func navButton(delta: Int, size: CGFloat, iconSize: CGFloat, color: Color) -> some View {
        Button(intent: StepWidgetCardIntent(delta: delta)) {
            Image(systemName: delta < 0 ? "chevron.left" : "chevron.right")
                .font(.system(size: iconSize, weight: .bold))
                .foregroundStyle(Talan.text)
                .frame(width: size, height: size)
                .onyxWidgetGlass(accent: color, cornerRadius: size / 2, elevated: false, isGlassMode: isGlassMode)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(delta < 0 ? "Previous item" : "Next item")
    }
}

@main
struct OnyxLatestItemsWidget: Widget {
    private var families: [WidgetFamily] {
        var list: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge]
        if #available(iOS 27.0, *) {
            list.append(.systemExtraLargePortrait)
        }
        return list
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetSnapshot.widgetKind, provider: LatestProvider()) { entry in
            LatestItemsView(entry: entry)
        }
        .configurationDisplayName("Latest items")
        .description("Interactive Cover Flow gallery of the newest Onyx pieces.")
        .supportedFamilies(families)
        .contentMarginsDisabled()
    }
}

private extension Color {
    /// "#RRGGBB"; anything else falls back to the card's grey tag colour (#cccccc).
    init(hex: String) {
        let s = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard s.count == 6, let v = UInt32(s, radix: 16) else {
            self.init(white: 0.8)
            return
        }
        self.init(red: Double(v >> 16 & 0xFF) / 255, green: Double(v >> 8 & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }
}
