import SwiftUI
import WidgetKit

// Talan theme (src/styles/tokens.css) and the Standard inventory card (src/styles/cards.css).
private enum Talan {
    static let ground = Color(hex: "#1e2120")
    static let slab = Color(hex: "#222627")
    static let edge = Color(hex: "#b8860b").opacity(0.2)
    static let well = Color.white.opacity(0.05)
    static let text = Color(hex: "#f5f5f0")
    static let secondary = Color(hex: "#9da29b")
}

struct LatestEntry: TimelineEntry {
    let date: Date
    let cards: [WidgetCard]
}

/// Fetches the public whitelisted latest-items feed directly inside the widget extension
/// so Free Apple ID sideloads (without App Group sharing) still render live cards and photos.
/// Deliberately omits retailUsd, aq, and any financial/cost fields.
private enum WidgetFeedFetcher {
    static let endpoint = URL(string: "https://yircifkayqpuydfdqzlm.supabase.co/functions/v1/artifact?latest=4&format=json")!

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

    private static func vendorColor(for code: String) -> String {
        switch code.uppercased() {
        case "JM": return "#d4af37"
        case "SU": return "#5ee08a"
        case "EM": return "#00aeef"
        default: return "#d4af37"
        }
    }

    private static func formatDim(_ v: Double?) -> String? {
        guard let v = v, v > 0 else { return nil }
        if v.rounded() == v {
            return String(Int(v))
        }
        return String(format: "%.1f", v)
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

        let cards: [WidgetCard] = items.prefix(4).map { item in
            let fullName = (item.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let tokens = fullName.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: true)
            let shape = tokens.first.map(String.init) ?? "OBJ"
            let desc = tokens.count > 1 ? String(tokens[1]) : ""
            let vendor = (item.vendor ?? String(item.tag.prefix(2))).trimmingCharacters(in: .whitespacesAndNewlines)
            let imgUrl = sizedHttpsUrl(item.cutout) ?? sizedHttpsUrl(item.image)
            return WidgetCard(
                id: item.tag,
                barcode: item.tag,
                vendorColor: vendorColor(for: vendor),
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

        for card in cards {
            guard let file = WidgetSnapshot.imageFile(for: card.id),
                  !fm.fileExists(atPath: file.path),
                  let raw = card.imageUrl,
                  let url = URL(string: raw),
                  let (imgData, _) = try? await URLSession.shared.data(from: url),
                  let image = UIImage(data: imgData) else {
                continue
            }
            let scale = min(1, 300 / max(image.size.width, image.size.height, 1))
            let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
            if let jpeg = image.preparingThumbnail(of: size)?.jpegData(compressionQuality: 0.8) {
                try? jpeg.write(to: file, options: .atomic)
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

struct LatestProvider: TimelineProvider {
    func placeholder(in context: Context) -> LatestEntry { LatestEntry(date: .now, cards: []) }

    func getSnapshot(in context: Context, completion: @escaping (LatestEntry) -> Void) {
        let cached = WidgetSnapshot.load()
        if !cached.isEmpty {
            completion(LatestEntry(date: .now, cards: cached))
            return
        }
        Task {
            let cards = await WidgetFeedFetcher.fetchAndCache()
            completion(LatestEntry(date: .now, cards: cards))
        }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<LatestEntry>) -> Void) {
        if WidgetSnapshot.hasAppGroup {
            let cached = WidgetSnapshot.load()
            if !cached.isEmpty {
                completion(Timeline(entries: [LatestEntry(date: .now, cards: cached)], policy: .never))
                return
            }
        }
        Task {
            let cards = await WidgetFeedFetcher.fetchAndCache()
            let nextRefresh = Date().addingTimeInterval(1800)
            completion(Timeline(entries: [LatestEntry(date: .now, cards: cards)], policy: .after(nextRefresh)))
        }
    }
}

struct InventoryCardView: View {
    let card: WidgetCard
    var showSize = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            photo
            Text(card.barcode)
                .font(.system(size: 11, weight: .heavy, design: .monospaced))
                .foregroundStyle(Color(hex: card.vendorColor))
                .lineLimit(1)
            (Text(card.shape).fontWeight(.black)
                + Text(card.desc.isEmpty ? "" : " " + card.desc).fontWeight(.bold).foregroundColor(Talan.text.opacity(0.72)))
                .font(.system(size: 12))
                .textCase(.uppercase)
                .foregroundStyle(Talan.text)
                .lineLimit(1)
            Text(card.stone.isEmpty ? "—" : card.stone)
                .font(.system(size: 11))
                .foregroundStyle(Talan.secondary)
                .lineLimit(1)
            if showSize {
                Text(card.size.isEmpty ? "—" : card.size)
                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                    .foregroundStyle(Talan.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Talan.text.opacity(0.04), in: RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(Talan.text.opacity(0.09)))
            }
        }
        .padding(6)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Talan.slab, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Talan.edge))
        .accessibilityElement(children: .combine)
    }

    // The photo takes whatever height the text leaves, cropped to fill like the Standard card.
    private var photo: some View {
        Talan.well
            .overlay {
                if let file = WidgetSnapshot.imageFile(for: card.id), let image = UIImage(contentsOfFile: file.path) {
                    Image(uiImage: image).resizable().scaledToFill()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: 6))
            .accessibilityHidden(true)
    }
}

struct LatestItemsView: View {
    @Environment(\.widgetFamily) private var family
    let entry: LatestEntry

    var body: some View {
        Group {
            if entry.cards.isEmpty {
                VStack(spacing: 4) {
                    Text("Latest items").font(.system(size: 15, weight: .semibold)).foregroundStyle(Talan.text)
                    Text("Open Onyx Companion to load them.").font(.system(size: 12)).foregroundStyle(Talan.secondary)
                }
                .multilineTextAlignment(.center)
            } else {
                switch family {
                case .systemSmall:
                    InventoryCardView(card: entry.cards[0])
                        .widgetURL(itemURL(for: entry.cards[0].id))
                case .systemMedium:
                    HStack(spacing: 8) { cards(0..<2) }
                default:
                    VStack(spacing: 8) {
                        HStack(spacing: 8) { cards(0..<2, showSize: true) }
                        HStack(spacing: 8) { cards(2..<4, showSize: true) }
                    }
                }
            }
        }
        .padding(10)
        .containerBackground(Talan.ground, for: .widget)
    }

    // A missing slot keeps its room so a short list does not stretch the other card.
    @ViewBuilder
    private func cards(_ range: Range<Int>, showSize: Bool = false) -> some View {
        ForEach(range, id: \.self) { i in
            if i < entry.cards.count {
                let card = entry.cards[i]
                if let url = itemURL(for: card.id) {
                    Link(destination: url) {
                        InventoryCardView(card: card, showSize: showSize)
                    }
                } else {
                    InventoryCardView(card: card, showSize: showSize)
                }
            } else {
                Color.clear
            }
        }
    }

    private func itemURL(for id: String) -> URL? {
        guard !id.isEmpty,
              let encoded = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            return nil
        }
        return URL(string: "onyxcompanion://item/\(encoded)")
    }
}

@main
struct OnyxLatestItemsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetSnapshot.widgetKind, provider: LatestProvider()) { entry in
            LatestItemsView(entry: entry)
        }
        .configurationDisplayName("Latest items")
        .description("The newest pieces in Onyx inventory.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
        .containerBackgroundRemovable(false)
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
