import AppIntents
import SwiftUI
import WidgetKit

// Talan theme (src/styles/tokens.css) and the Standard inventory card (src/styles/cards.css).
private enum Talan {
    static let ground = Color(hex: "#161918")
    static let slab = Color(hex: "#222627")
    static let slabElevated = Color(hex: "#262b2c")
    static let edge = Color(hex: "#b8860b").opacity(0.22)
    static let well = Color.white.opacity(0.05)
    static let text = Color(hex: "#f5f5f0")
    static let secondary = Color(hex: "#9da29b")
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
            WidgetSnapshot.stepSelectedIndex(delta: delta, count: cards.count)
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
        }
        WidgetCenter.shared.reloadTimelines(ofKind: WidgetSnapshot.widgetKind)
        return .result()
    }
}

// MARK: - Feed Fetcher (Free Apple ID fallback — zero financial fields)

private enum WidgetFeedFetcher {
    static let endpoint = URL(string: "https://yircifkayqpuydfdqzlm.supabase.co/functions/v1/artifact?latest=12&format=json")!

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

    static func fetchAndCache() async -> [WidgetCard] {
        var req = URLRequest(url: endpoint, timeoutInterval: 10)
        req.httpMethod = "GET"
        req.setValue("application/json", forHTTPHeaderField: "Accept")

        guard let (data, response) = try? await URLSession.shared.data(for: req),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let decoded = try? JSONDecoder().decode(FeedResponse.self, from: data),
              let items = decoded.items, !items.isEmpty else {
            return WidgetSnapshot.load()
        }

        let cards: [WidgetCard] = items.prefix(12).map { item in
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

        await withTaskGroup(of: Void.self) { group in
            for card in cards {
                group.addTask {
                    guard let file = WidgetSnapshot.imageFile(for: card.id),
                          !FileManager.default.fileExists(atPath: file.path),
                          let raw = card.imageUrl,
                          let url = URL(string: raw),
                          let (imgData, _) = try? await URLSession.shared.data(from: url),
                          let image = UIImage(data: imgData) else {
                        return
                    }
                    let scale = min(1, 300 / max(image.size.width, image.size.height, 1))
                    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
                    if let jpeg = image.preparingThumbnail(of: size)?.jpegData(compressionQuality: 0.8) {
                        try? jpeg.write(to: file, options: .atomic)
                    }
                }
            }
        }

        if let json = try? JSONEncoder().encode(cards) {
            try? json.write(to: cardsFile, options: .atomic)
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
            let cards = await WidgetFeedFetcher.fetchAndCache()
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

        Task {
            let cards = await WidgetFeedFetcher.fetchAndCache()
            let idx = WidgetSnapshot.loadSelectedIndex(count: cards.count)
            completion(Timeline(entries: [LatestEntry(date: .now, cards: cards, selectedIndex: idx)], policy: .after(nextRefresh)))
        }
    }
}

// MARK: - Views

private struct VendorBadge: View {
    let code: String
    let color: Color

    var body: some View {
        HStack(spacing: 4) {
            Circle()
                .fill(color)
                .frame(width: 6, height: 6)
            Text(code)
                .font(.system(size: 9, weight: .black, design: .monospaced))
                .foregroundStyle(color)
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 2.5)
        .background(color.opacity(0.16), in: Capsule())
        .overlay(Capsule().stroke(color.opacity(0.48), lineWidth: 0.7))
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
                            colors: [Color.white.opacity(0.24), Color.clear, Color.white.opacity(0.08)],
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
                            colors: [Color.white.opacity(0.22), Color.clear, Color.black.opacity(0.12)],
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
                        colors: [Color.white.opacity(0.36), accent.opacity(0.55), Color.white.opacity(0.10)],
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

    private func accent(for card: WidgetCard) -> Color {
        Color(hex: card.vendorColor.isEmpty ? VendorPalette.hexColor(for: card.barcode) : card.vendorColor)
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
                    largeCoverFlowView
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
                LinearGradient(
                    colors: [Color.white.opacity(0.08), Color.clear, Color.black.opacity(0.22)],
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
                VendorBadge(code: code, color: color)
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
                        .foregroundStyle(color)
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

            controlStrip(activeColor: activeColor, maxDots: 7)
        }
    }

    private func sideCoverCard(index: Int, angle: Double, xOffset: CGFloat) -> some View {
        let card = entry.cards[index]
        let color = accent(for: card)
        return Button(intent: SelectWidgetCardIntent(index: index)) {
            VStack(spacing: 3) {
                CardPhoto(card: card, cornerRadius: 6)
                Text(VendorPalette.vendorCode(from: card.barcode))
                    .font(.system(size: 8, weight: .black, design: .monospaced))
                    .foregroundStyle(color)
                    .lineLimit(1)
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
                VendorBadge(code: code, color: color)

                Text(card.barcode)
                    .font(.system(size: 10, weight: .heavy, design: .monospaced))
                    .foregroundStyle(color)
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
            Rectangle()
                .fill(color)
                .frame(width: 3)
                .padding(.vertical, 8)
                .clipShape(Capsule())
                .widgetAccentable()
        }
        .onyxWidgetGlass(accent: color, cornerRadius: 12, elevated: true, isGlassMode: isGlassMode)
        .shadow(color: .black.opacity(isGlassMode ? 0.25 : 0.45), radius: 10, x: 0, y: 4)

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
        let code = VendorPalette.vendorCode(from: activeCard.barcode)
        let prevIdx = wrappedIndex(-1)
        let nextIdx = wrappedIndex(1)

        return VStack(spacing: 8) {
            HStack(spacing: 6) {
                Text("ONYX")
                    .font(.system(size: 11, weight: .bold))
                    .tracking(2.5)
                    .foregroundStyle(Talan.secondary)
                VendorBadge(code: code, color: activeColor)
                Spacer()
                Text("\(activeIndex + 1) / \(count)")
                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                    .foregroundStyle(Talan.secondary)
                if count > 1 {
                    navButton(delta: -1, size: 22, iconSize: 10, color: activeColor)
                    navButton(delta: 1, size: 22, iconSize: 10, color: activeColor)
                }
            }

            // Cover Flow 3D Photo Stage
            ZStack {
                if count > 1 {
                    largeSidePhoto(index: prevIdx, angle: 28, xOffset: -108)
                }
                if count > 2 {
                    largeSidePhoto(index: nextIdx, angle: -28, xOffset: 108)
                }

                let heroPhoto = CardPhoto(card: activeCard, cornerRadius: 12)
                    .frame(width: 158, height: 154)
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(activeColor.opacity(0.65), lineWidth: 1.4)
                    )
                    .shadow(color: activeColor.opacity(0.28), radius: 14, x: 0, y: 6)
                    .shadow(color: .black.opacity(0.5), radius: 10, x: 0, y: 6)
                    .zIndex(2)

                if let url = itemURL(for: activeCard.id) {
                    Link(destination: url) { heroPhoto }
                } else {
                    heroPhoto
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 158)

            // Styled Talan Detail Card
            styledDetailCard(card: activeCard, color: activeColor)

            // Interactive Mini Filmstrip
            if count > 1 {
                filmstrip(activeColor: activeColor)
            }
        }
    }

    private func largeSidePhoto(index: Int, angle: Double, xOffset: CGFloat) -> some View {
        let card = entry.cards[index]
        let color = accent(for: card)
        return Button(intent: SelectWidgetCardIntent(index: index)) {
            CardPhoto(card: card, cornerRadius: 10)
                .frame(width: 102, height: 124)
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
                    .foregroundStyle(color)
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
            Rectangle()
                .fill(color)
                .frame(width: 4)
                .padding(.vertical, 8)
                .clipShape(Capsule())
                .widgetAccentable()
        }
        .onyxWidgetGlass(accent: color, cornerRadius: 11, elevated: true, isGlassMode: isGlassMode)

        if let url = itemURL(for: card.id) {
            Link(destination: url) { body }
        } else {
            body
        }
    }

    private func filmstrip(activeColor: Color) -> some View {
        let visibleCount = min(5, count)
        let half = visibleCount / 2
        let indices = (0..<visibleCount).map { slot in
            wrappedIndex(slot - half)
        }

        return HStack(spacing: 6) {
            ForEach(indices, id: \.self) { idx in
                let card = entry.cards[idx]
                let isCurrent = idx == activeIndex
                let color = accent(for: card)
                Button(intent: SelectWidgetCardIntent(index: idx)) {
                    CardPhoto(card: card, cornerRadius: 6)
                        .frame(maxWidth: .infinity)
                        .frame(height: 36)
                        .onyxWidgetGlass(accent: isCurrent ? color : color.opacity(0.45), cornerRadius: 6, elevated: isCurrent, isGlassMode: isGlassMode)
                        .opacity(isCurrent ? 1.0 : 0.62)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Jump to item \(idx + 1)")
            }
        }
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
                    Capsule()
                        .fill(i == activeDot ? activeColor : Color.white.opacity(0.22))
                        .frame(width: i == activeDot ? 14 : 5, height: 4)
                        .widgetAccentable()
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
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetSnapshot.widgetKind, provider: LatestProvider()) { entry in
            LatestItemsView(entry: entry)
        }
        .configurationDisplayName("Latest items")
        .description("Interactive Cover Flow gallery of the newest Onyx pieces.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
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
