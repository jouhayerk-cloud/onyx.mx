import SwiftUI
import UIKit

// Shared Talan palette for Siri Answer snippet views (matches OnyxWidget.swift).
// Read-only, whitelisted fields only — never include prices, costs, or vendor full names.
private enum SnippetPalette {
    static let ground = Color(red: 0x1e / 255.0, green: 0x21 / 255.0, blue: 0x20 / 255.0)
    static let slab = Color(red: 0x22 / 255.0, green: 0x26 / 255.0, blue: 0x27 / 255.0)
    static let edge = Color(red: 0xb8 / 255.0, green: 0x86 / 255.0, blue: 0x0b / 255.0).opacity(0.28)
    static let accent = Color(red: 0xd4 / 255.0, green: 0xaf / 255.0, blue: 0x37 / 255.0)
    static let well = Color.white.opacity(0.06)
    static let text = Color(red: 0xf5 / 255.0, green: 0xf5 / 255.0, blue: 0xf0 / 255.0)
    static let secondary = Color(red: 0x9d / 255.0, green: 0xa2 / 255.0, blue: 0x9b / 255.0)
}

private struct SnippetThumbnail: View {
    let rowId: String
    var size: CGFloat = 68

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(SnippetPalette.well)
            if let file = WidgetSnapshot.imageFile(for: rowId),
               let image = UIImage(contentsOfFile: file.path) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
            } else {
                Image(systemName: "cube.box")
                    .font(.system(size: size * 0.34, weight: .medium))
                    .foregroundStyle(SnippetPalette.secondary)
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(SnippetPalette.edge, lineWidth: 1)
        )
    }
}

private struct SnippetPill: View {
    let text: String
    var tint: Color = SnippetPalette.accent

    var body: some View {
        Text(text)
            .font(.system(size: 10, weight: .semibold, design: .monospaced))
            .foregroundStyle(tint)
            .lineLimit(1)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(tint.opacity(0.14), in: Capsule())
    }
}

private struct SnippetAsOfFooter: View {
    let asOf: String

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: "clock")
                .font(.system(size: 9))
            Text("As of \(asOf)")
                .font(.system(size: 10, weight: .medium))
                .lineLimit(1)
            Spacer()
            Text("ONYX")
                .font(.system(size: 9, weight: .heavy, design: .monospaced))
                .tracking(1.1)
                .foregroundStyle(SnippetPalette.accent.opacity(0.75))
        }
        .foregroundStyle(SnippetPalette.secondary)
    }
}

struct ItemAnswerSnippetView: View {
    let item: ItemEntity
    let asOf: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                SnippetThumbnail(rowId: item.rawRowId, size: 70)

                VStack(alignment: .leading, spacing: 4) {
                    Text(item.barcode.isEmpty ? item.rawRowId : item.barcode)
                        .font(.system(size: 12, weight: .heavy, design: .monospaced))
                        .foregroundStyle(SnippetPalette.accent)
                        .lineLimit(1)

                    Text([item.shape, item.shortDescription].filter { !$0.isEmpty }.joined(separator: " "))
                        .font(.system(size: 14, weight: .bold))
                        .textCase(.uppercase)
                        .foregroundStyle(SnippetPalette.text)
                        .lineLimit(2)

                    let subtitle = [item.stone, item.size].filter { !$0.isEmpty }.joined(separator: " · ")
                    if !subtitle.isEmpty {
                        Text(subtitle)
                            .font(.system(size: 12))
                            .foregroundStyle(SnippetPalette.secondary)
                            .lineLimit(1)
                    }

                    HStack(spacing: 6) {
                        if !item.status.isEmpty {
                            SnippetPill(text: item.status.uppercased())
                        }
                        if !item.crateId.isEmpty {
                            SnippetPill(text: "CRATE \(item.crateId)", tint: SnippetPalette.text.opacity(0.85))
                        }
                        if !item.vendorCode.isEmpty {
                            SnippetPill(text: item.vendorCode, tint: SnippetPalette.secondary)
                        }
                    }
                    .padding(.top, 2)
                }
                Spacer(minLength: 0)
            }

            SnippetAsOfFooter(asOf: asOf)
        }
        .padding(14)
        .background(SnippetPalette.ground, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(SnippetPalette.edge, lineWidth: 1)
        )
    }
}

struct InventoryListSnippetView: View {
    let title: String
    let items: [ItemEntity]
    let totalCount: Int
    let asOf: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(title)
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(SnippetPalette.text)
                Spacer()
                SnippetPill(text: "\(totalCount)")
            }

            if items.isEmpty {
                Text("No matching items in the synced index.")
                    .font(.system(size: 12))
                    .foregroundStyle(SnippetPalette.secondary)
                    .padding(.vertical, 6)
            } else {
                VStack(spacing: 6) {
                    ForEach(Array(items.prefix(5))) { item in
                        HStack(spacing: 8) {
                            Text(item.barcode.isEmpty ? item.rawRowId : item.barcode)
                                .font(.system(size: 11, weight: .heavy, design: .monospaced))
                                .foregroundStyle(SnippetPalette.accent)
                                .frame(minWidth: 68, alignment: .leading)
                                .lineLimit(1)

                            VStack(alignment: .leading, spacing: 1) {
                                Text([item.shape, item.shortDescription].filter { !$0.isEmpty }.joined(separator: " "))
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(SnippetPalette.text)
                                    .lineLimit(1)
                                if !item.stone.isEmpty {
                                    Text(item.stone)
                                        .font(.system(size: 10))
                                        .foregroundStyle(SnippetPalette.secondary)
                                        .lineLimit(1)
                                }
                            }

                            Spacer(minLength: 4)

                            if !item.crateId.isEmpty {
                                Text(item.crateId)
                                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(SnippetPalette.text.opacity(0.8))
                                    .lineLimit(1)
                            } else if !item.status.isEmpty {
                                Text(item.status)
                                    .font(.system(size: 10, weight: .medium))
                                    .foregroundStyle(SnippetPalette.secondary)
                                    .lineLimit(1)
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(SnippetPalette.slab, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                }

                if totalCount > min(items.count, 5) {
                    Text("+\(totalCount - min(items.count, 5)) more")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(SnippetPalette.secondary)
                }
            }

            SnippetAsOfFooter(asOf: asOf)
        }
        .padding(14)
        .background(SnippetPalette.ground, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(SnippetPalette.edge, lineWidth: 1)
        )
    }
}

struct LatestCardsSnippetView: View {
    let cards: [WidgetCard]
    let asOf: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Latest items")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(SnippetPalette.text)
                Spacer()
                SnippetPill(text: "\(cards.count)")
            }

            if cards.isEmpty {
                Text("Open Onyx Companion to sync recent items.")
                    .font(.system(size: 12))
                    .foregroundStyle(SnippetPalette.secondary)
                    .padding(.vertical, 6)
            } else {
                VStack(spacing: 6) {
                    ForEach(Array(cards.prefix(4))) { card in
                        HStack(spacing: 10) {
                            SnippetThumbnail(rowId: card.id, size: 42)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(card.barcode)
                                    .font(.system(size: 11, weight: .heavy, design: .monospaced))
                                    .foregroundStyle(SnippetPalette.accent)
                                    .lineLimit(1)
                                Text([card.shape, card.desc].filter { !$0.isEmpty }.joined(separator: " "))
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(SnippetPalette.text)
                                    .lineLimit(1)
                                let meta = [card.stone, card.size].filter { !$0.isEmpty }.joined(separator: " · ")
                                if !meta.isEmpty {
                                    Text(meta)
                                        .font(.system(size: 10))
                                        .foregroundStyle(SnippetPalette.secondary)
                                        .lineLimit(1)
                                }
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(8)
                        .background(SnippetPalette.slab, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                }
            }

            SnippetAsOfFooter(asOf: asOf)
        }
        .padding(14)
        .background(SnippetPalette.ground, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(SnippetPalette.edge, lineWidth: 1)
        )
    }
}

struct CountSummarySnippetView: View {
    let title: String
    let total: Int
    let breakdown: [(label: String, count: Int)]
    let asOf: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(SnippetPalette.secondary)
                        .textCase(.uppercase)
                    Text("\(total)")
                        .font(.system(size: 36, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(SnippetPalette.text)
                }
                Spacer()
                Image(systemName: "number")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(SnippetPalette.accent)
            }

            if !breakdown.isEmpty {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 74), spacing: 6)], spacing: 6) {
                    ForEach(Array(breakdown.prefix(8).enumerated()), id: \.offset) { _, entry in
                        HStack(spacing: 4) {
                            Text(entry.label)
                                .font(.system(size: 10, weight: .bold, design: .monospaced))
                                .foregroundStyle(SnippetPalette.secondary)
                                .lineLimit(1)
                            Spacer(minLength: 2)
                            Text("\(entry.count)")
                                .font(.system(size: 11, weight: .heavy, design: .monospaced))
                                .monospacedDigit()
                                .foregroundStyle(SnippetPalette.text)
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 5)
                        .background(SnippetPalette.slab, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    }
                }
            }

            SnippetAsOfFooter(asOf: asOf)
        }
        .padding(14)
        .background(SnippetPalette.ground, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(SnippetPalette.edge, lineWidth: 1)
        )
    }
}

struct CloudAnswerSnippetView: View {
    let title: String
    let answerText: String
    let isError: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: isError ? "exclamationmark.triangle.fill" : "waveform.and.magnifyingglass")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(isError ? Color.orange : SnippetPalette.accent)
                Text(title.isEmpty ? "Onyx Cloud" : title)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(SnippetPalette.text)
                    .lineLimit(1)
                Spacer()
                SnippetPill(text: isError ? "SETUP" : "CLOUD", tint: isError ? Color.orange : SnippetPalette.accent)
            }

            Text(answerText)
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(SnippetPalette.text.opacity(0.92))
                .fixedSize(horizontal: false, vertical: true)

            HStack {
                Text("Live answer")
                    .font(.system(size: 10, weight: .medium))
                Spacer()
                Text("ONYX CLOUD")
                    .font(.system(size: 9, weight: .heavy, design: .monospaced))
                    .tracking(1.1)
                    .foregroundStyle(SnippetPalette.accent.opacity(0.75))
            }
            .foregroundStyle(SnippetPalette.secondary)
        }
        .padding(14)
        .background(SnippetPalette.ground, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(SnippetPalette.edge, lineWidth: 1)
        )
    }
}
