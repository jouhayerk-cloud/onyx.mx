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

struct LatestProvider: TimelineProvider {
    func placeholder(in context: Context) -> LatestEntry { LatestEntry(date: .now, cards: []) }

    func getSnapshot(in context: Context, completion: @escaping (LatestEntry) -> Void) {
        completion(LatestEntry(date: .now, cards: WidgetSnapshot.load()))
    }

    // The app reloads this widget whenever the inventory syncs, so one entry and no schedule.
    func getTimeline(in context: Context, completion: @escaping (Timeline<LatestEntry>) -> Void) {
        completion(Timeline(entries: [LatestEntry(date: .now, cards: WidgetSnapshot.load())], policy: .never))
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
