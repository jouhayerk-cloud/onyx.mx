import PhotosUI
import SwiftUI
import UIKit

/// Native Add Item: the app's Add Entry as an iPhone sheet. The web app stays the source of the types, drawings,
/// suggestions, numbers and the save itself (`src/features/entry/nativeEntry.ts`); this file only shows and collects.
/// The price only goes out, as typed for the new item: stored prices and vendor names never cross to the native side.
@MainActor
final class OnyxAddItemModel: ObservableObject {
    /// Field names of the web form.
    struct Form: Codable, Equatable {
        var vendorId = ""
        var workbook = "v826"
        var itemNumber = ""
        var quantity = "1"
        var status = "Acquisition"
        var type = ""
        var shape = ""
        var material = ""
        var color = ""
        var widthCm = ""
        var heightCm = ""
        var lengthCm = ""
        var weightKg = ""
        var price = ""
        var top = ""
        var description = ""
    }

    struct Photo: Identifiable {
        /// `onyx-local://` address, which the web app uploads from.
        let id: String
        let preview: UIImage
    }

    enum Phase: Equatable {
        case loading, ready
        case failed(String)
        /// The web app has no Add Item support yet, or did not load.
        case unavailable
    }

    @Published var form = Form()
    @Published private(set) var phase = Phase.loading
    @Published private(set) var options: OnyxEntryOptions?
    @Published private(set) var details: OnyxEntryDetails?
    @Published private(set) var numbers: OnyxEntryNumbers?
    @Published private(set) var photos: [Photo] = []
    @Published private(set) var isSaving = false
    @Published private(set) var savedLabel: String?
    @Published var message: String?

    private let hub = OnyxHardwareHub.shared
    /// The new row's id, so a second Save after a lost answer cannot add the item twice.
    private(set) var draftID = UUID()
    /// What the form holds without anyone having typed.
    private var blank = Form()
    private(set) var isNumberTyped = false

    var isDirty: Bool {
        var typed = form, start = blank
        // The sheet fills these in by itself.
        (typed.vendorId, typed.workbook, typed.itemNumber) = ("", "", "")
        (start.vendorId, start.workbook, start.itemNumber) = ("", "", "")
        return typed != start || !photos.isEmpty
    }

    var canSave: Bool {
        phase == .ready && !isSaving && !form.vendorId.isEmpty && (Int(form.itemNumber) ?? 0) > 0 && numbers?.taken != true
    }

    func start() async {
        phase = .loading
        // Opened by Siri or the Action button, the sheet can be there before the web app.
        for _ in 0..<30 {
            do {
                let options: OnyxEntryOptions = try await hub.askWeb("start", [String: String]())
                self.options = options
                if options.vendors.count == 1 { form.vendorId = options.vendors[0].code }
                blank = form
                phase = .ready
                return
            } catch OnyxEntryError.notReady {
                try? await Task.sleep(for: .milliseconds(700))
                if Task.isCancelled { return }
            } catch {
                phase = .failed(error.localizedDescription)
                return
            }
        }
        phase = .unavailable
    }

    // MARK: - Answers that follow the form

    /// Drawings and suggestions for the chosen type, shape, sizes and stone.
    func refreshDetails() async {
        guard phase == .ready, !form.type.isEmpty else { details = nil; return }
        try? await Task.sleep(for: .milliseconds(details == nil ? 0 : 250)) // while typing sizes
        guard !Task.isCancelled else { return }
        do {
            let answer: OnyxEntryDetails = try await hub.askWeb("describe", form)
            guard !Task.isCancelled else { return }
            details = answer
            if !answer.needsTop { form.top = "" } else if let top = answer.top { form.top = top }
        } catch {
            message = error.localizedDescription
        }
    }

    func refreshNumbers() async {
        guard phase == .ready, !form.vendorId.isEmpty else { numbers = nil; return }
        try? await Task.sleep(for: .milliseconds(numbers == nil ? 0 : 350))
        guard !Task.isCancelled else { return }
        do {
            var asked = form
            if !isNumberTyped { asked.itemNumber = "" }
            let answer: OnyxEntryNumbers = try await hub.askWeb("numbers", asked)
            guard !Task.isCancelled else { return }
            numbers = answer
            if !isNumberTyped { form.itemNumber = String(answer.next) }
        } catch {
            message = error.localizedDescription
        }
    }

    func typeNumber(_ text: String) {
        form.itemNumber = text.filter(\.isNumber)
        isNumberTyped = !form.itemNumber.isEmpty
    }

    func useNextNumber() {
        guard let next = numbers?.next else { return }
        isNumberTyped = false
        form.itemNumber = String(next)
        numbers = OnyxEntryNumbers(next: next, taken: false)
    }

    /// Another vendor or book counts on its own.
    func pickSeries(_ change: (inout Form) -> Void) {
        change(&form)
        isNumberTyped = false
    }

    func pickType(_ label: String) {
        guard label != form.type else { return }
        // A shape belongs to its type.
        form.type = label
        form.shape = ""
        form.top = ""
        details = nil
    }

    // MARK: - Photos

    func addPicked(_ items: [PhotosPickerItem]) async {
        var isMissing = false
        for item in items {
            guard let data = try? await item.loadTransferable(type: Data.self) else { isMissing = true; continue }
            // Written again as a plain JPEG, so its location data is gone: the app's photos can be opened by link.
            let url = await Task.detached(priority: .userInitiated) {
                UIImage(data: data).flatMap { MediaCaptureHelper.storePhoto($0, maxDimension: nil, quality: 0.9)["url"] as? String }
            }.value
            if let url { await addStored(url) } else { isMissing = true }
        }
        if isMissing { message = String(localized: "Some photos could not be read. Check the connection to iCloud and add them again.") }
    }

    func addTaken(_ payload: [String: Any]) {
        if let error = payload["error"] as? String { message = error }
        if let url = payload["url"] as? String { Task { await addStored(url) } }
    }

    private func addStored(_ url: String) async {
        guard let file = OnyxLocalMediaStore.shared.fileURL(urlString: url) else { return }
        let preview = await Task.detached(priority: .userInitiated) { () -> UIImage? in
            guard let image = UIImage(contentsOfFile: file.path) else { return nil }
            let scale = 264 / max(min(image.size.width, image.size.height), 1)
            return image.preparingThumbnail(of: CGSize(width: image.size.width * scale, height: image.size.height * scale))
        }.value
        photos.append(Photo(id: url, preview: preview ?? UIImage()))
    }

    func remove(_ photo: Photo) {
        photos.removeAll { $0.id == photo.id }
        OnyxLocalMediaStore.shared.release(urlString: photo.id)
    }

    func makeFirst(_ photo: Photo) {
        photos.removeAll { $0.id == photo.id }
        photos.insert(photo, at: 0)
    }

    func discard() {
        photos.forEach { OnyxLocalMediaStore.shared.release(urlString: $0.id) }
        photos = []
    }

    // MARK: - Save

    private struct Draft: Encodable {
        let id: String
        let form: Form
        let photos: [String]
    }

    private var draft: Draft { Draft(id: draftID.uuidString.lowercased(), form: form, photos: photos.map(\.id)) }

    func save() async {
        guard canSave else { return }
        isSaving = true
        defer { isSaving = false }
        do {
            let saved: OnyxEntrySaved = try await hub.askWeb("save", draft)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            savedLabel = saved.label
            startNext()
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            message = error.localizedDescription
            await refreshNumbers()
        }
    }

    /// Vendor, book, status, type, shape and stone stay for the next piece of the lot, as in the web form.
    private func startNext() {
        photos = []
        draftID = UUID()
        isNumberTyped = false
        let next = (Int(form.itemNumber) ?? 0) + 1
        (form.widthCm, form.heightCm, form.lengthCm, form.weightKg) = ("", "", "", "")
        (form.quantity, form.price, form.description) = ("1", "", "")
        form.itemNumber = String(next)
        numbers = OnyxEntryNumbers(next: next, taken: false)
        blank = form
    }

    /// True when the web form took the entry over.
    func continueInFullForm() async -> Bool {
        isSaving = true
        defer { isSaving = false }
        do {
            let _: OnyxEntryNothing = try await hub.askWeb("full", draft)
            return true
        } catch {
            message = error.localizedDescription
            return false
        }
    }
}

// MARK: - Answers of the web app

struct OnyxFigure: Decodable, Equatable {
    struct Part: Decodable, Equatable {
        let kind: String
        let d: String
    }

    let color: String
    let parts: [Part]
}

struct OnyxEntryOptions: Decodable {
    struct Vendor: Decodable { let code, color: String }
    struct Status: Decodable { let value, label: String }
    struct ItemType: Decodable {
        let label: String
        let count: Int
        let figure: OnyxFigure
    }

    let vendors: [Vendor]
    let books: [String]
    let statuses: [Status]
    let types: [ItemType]
}

struct OnyxEntryDetails: Decodable {
    struct Axis: Decodable {
        struct Option: Decodable {
            let value, label, shape: String
            let parts: [OnyxFigure.Part]
        }

        let label: String
        let value: String?
        let isDone: Bool
        let options: [Option]
    }

    struct Size: Decodable, Hashable {
        let label: String
        let widthCm, lengthCm, heightCm: Double?
    }

    let figure: OnyxFigure
    let axes: [Axis]
    let materials, colors: [String]
    let sizes: [Size]
    let needsTop: Bool
    let top: String?
}

struct OnyxEntryNumbers: Decodable {
    let next: Int
    let taken: Bool
}

struct OnyxEntrySaved: Decodable { let label: String }
struct OnyxEntryNothing: Decodable {}
struct OnyxEntryFailure: Decodable { let error: String }

enum OnyxEntryError: LocalizedError {
    case notReady
    case web(String)

    var errorDescription: String? {
        switch self {
        case .notReady: String(localized: "The app is still loading. Try again in a moment.")
        case .web(let text): text
        }
    }
}

// MARK: - Sheet

struct OnyxAddItemSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @StateObject private var model = OnyxAddItemModel()
    @State private var detent = PresentationDetent.medium
    @State private var picked: [PhotosPickerItem] = []
    @State private var camera: OnyxHardwareHub.CameraRequest?
    @State private var isAskingDiscard = false
    /// Set when a finished choice is opened again.
    @State private var openChoice: Choice?
    @State private var search = ""
    @FocusState private var isTyping: Bool

    private enum Choice: Equatable {
        case types
        case axis(Int)
    }

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("Add item")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { toolbar }
        }
        // Half height keeps the system's Liquid Glass behind the form; full height is solid.
        .presentationDetents([.medium, .large], selection: $detent)
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(model.isDirty || model.isSaving)
        .task { await model.start() }
        .task(id: describeKey) { await model.refreshDetails() }
        .task(id: numberKey) { await model.refreshNumbers() }
        .onChange(of: isTyping) { _, isTyping in if isTyping { detent = .large } }
        .onChange(of: picked) { _, items in
            guard !items.isEmpty else { return }
            picked = []
            Task { await model.addPicked(items) }
        }
        .fullScreenCover(item: $camera) { request in
            OnyxCameraSheet(request: request) { camera = nil }
        }
        .alert(
            model.message ?? "",
            isPresented: Binding(get: { model.message != nil }, set: { if !$0 { model.message = nil } })
        ) {
            Button("Close", role: .cancel) {}
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button("Close", systemImage: "xmark") {
                if model.isDirty { isAskingDiscard = true } else { dismiss() }
            }
            .disabled(model.isSaving)
            .confirmationDialog("Discard this item?", isPresented: $isAskingDiscard, titleVisibility: .visible) {
                Button("Discard", role: .destructive) {
                    model.discard()
                    dismiss()
                }
            }
        }
        ToolbarItem(placement: .confirmationAction) {
            if model.isSaving {
                ProgressView()
            } else {
                Button("Save") {
                    isTyping = false
                    Task { await model.save() }
                }
                .disabled(!model.canSave)
            }
        }
        ToolbarItemGroup(placement: .keyboard) {
            Spacer()
            Button("Done") { isTyping = false }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .loading:
            ProgressView("Loading types")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed(let reason):
            ContentUnavailableView {
                Label("Cannot add items", systemImage: "exclamationmark.triangle")
            } description: {
                Text(verbatim: reason)
            } actions: {
                Button("Try again") { Task { await model.start() } }.buttonStyle(.glassProminent)
            }
        case .unavailable:
            ContentUnavailableView {
                Label("Not available yet", systemImage: "arrow.triangle.2.circlepath")
            } description: {
                Text("The Onyx app did not answer. It may need its next update.")
            } actions: {
                Button("Open the full form") {
                    OnyxRouter.shared.open(.view(name: "upload"))
                    dismiss()
                }
                .buttonStyle(.glassProminent)
            }
        case .ready:
            form
        }
    }

    private var form: some View {
        Form {
            if let label = model.savedLabel, !model.isDirty {
                Label("\(label) saved. Ready for the next one.", systemImage: "checkmark.circle.fill")
                    .foregroundStyle(.green)
            }
            photoSection
            typeSection
            identitySection
            detailSection
            Section {
                TextField("Vendor's note", text: $model.form.description, axis: .vertical)
                    .lineLimit(2...6)
                    .focused($isTyping)
            } footer: {
                Text("Generated texts and colour map are in the full form.")
            }
            Section {
                Button("Continue in the full form", systemImage: "arrow.up.forward.app") {
                    Task { if await model.continueInFullForm() { dismiss() } }
                }
            }
        }
        .id(model.draftID) // the next item starts at the top
        .scrollContentBackground(detent == .medium ? .hidden : .automatic)
        .scrollDismissesKeyboard(.interactively)
        .disabled(model.isSaving)
        .animation(reduceMotion ? nil : .snappy, value: openChoice)
        .animation(reduceMotion ? nil : .snappy, value: model.form.type)
    }

    // MARK: Photos

    private var photoSection: some View {
        Section("Photos") {
            if !model.photos.isEmpty {
                ScrollView(.horizontal) {
                    HStack(spacing: 10) {
                        ForEach(model.photos) { photoTile($0) }
                    }
                }
                .scrollIndicators(.hidden)
            }
            HStack(spacing: 10) {
                Button {
                    camera = OnyxHardwareHub.CameraRequest(
                        mode: .photo, source: .camera, maxDimension: nil, quality: 0.9, maxDurationSec: nil
                    ) { payload in model.addTaken(payload) }
                } label: {
                    Label("Camera", systemImage: "camera").frame(maxWidth: .infinity, minHeight: 32)
                }
                .disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))
                // Compatible: JPEG instead of HEIC, which not every step after this can open.
                PhotosPicker(selection: $picked, maxSelectionCount: 12, matching: .images, preferredItemEncoding: .compatible) {
                    Label("Library", systemImage: "photo.on.rectangle").frame(maxWidth: .infinity, minHeight: 32)
                }
            }
            .buttonStyle(.bordered)
            .buttonBorderShape(.capsule)
        }
    }

    private func photoTile(_ photo: OnyxAddItemModel.Photo) -> some View {
        let isFirst = photo.id == model.photos.first?.id
        return Menu {
            if !isFirst {
                Button("Make first", systemImage: "star") { model.makeFirst(photo) }
            }
            Button("Remove", systemImage: "trash", role: .destructive) { model.remove(photo) }
        } label: {
            Image(uiImage: photo.preview)
                .resizable()
                .scaledToFill()
                .frame(width: 88, height: 88)
                .clipShape(.rect(cornerRadius: 14))
                .overlay(alignment: .bottomLeading) {
                    if isFirst {
                        Image(systemName: "star.fill")
                            .font(.caption2)
                            .foregroundStyle(.white)
                            .padding(6)
                            .background(.black.opacity(0.55), in: Circle())
                            .padding(5)
                    }
                }
        }
        .accessibilityLabel(isFirst ? Text("First photo") : Text("Photo"))
    }

    // MARK: Type and form

    private var typeSection: some View {
        Section("Type and form") {
            if model.form.type.isEmpty || openChoice == .types {
                TextField("Find a type", text: $search)
                    .focused($isTyping)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                scroller {
                    ForEach(foundTypes, id: \.label) { type in
                        tile(type.figure, title: type.label, note: type.count.formatted(), isChosen: type.label == model.form.type) {
                            pickType(type.label)
                        }
                    }
                }
                if foundTypes.isEmpty {
                    Button("Use \"\(search.trimmingCharacters(in: .whitespaces))\" as a new type") {
                        pickType(search.trimmingCharacters(in: .whitespaces))
                    }
                }
            } else {
                HStack(spacing: 14) {
                    Button { openChoice = .types } label: {
                        OnyxHairline(figure: model.details?.figure ?? listFigure, isChosen: true)
                            .frame(width: 132, height: 106)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text("Change type"))
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: model.form.type).font(.headline)
                        if !model.form.shape.isEmpty {
                            Text(verbatim: model.form.shape).font(.subheadline).foregroundStyle(.secondary)
                        }
                        Button("Change") { openChoice = .types }
                            .font(.subheadline)
                            .frame(minHeight: 44)
                    }
                    Spacer(minLength: 0)
                }
                ForEach(Array((model.details?.axes ?? []).enumerated()), id: \.offset) { index, axis in
                    axisRow(axis, index: index)
                }
            }
        }
    }

    /// Open until something is chosen, then one line that opens it again.
    @ViewBuilder
    private func axisRow(_ axis: OnyxEntryDetails.Axis, index: Int) -> some View {
        if axis.isDone && openChoice != .axis(index) {
            Button {
                openChoice = .axis(index)
            } label: {
                LabeledContent {
                    Text(verbatim: axis.options.first { $0.value == axis.value }?.label ?? model.form.shape)
                } label: {
                    Text(verbatim: axis.label)
                }
            }
            .foregroundStyle(.primary)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                Text(verbatim: axis.label).font(.subheadline).foregroundStyle(.secondary)
                scroller {
                    ForEach(axis.options, id: \.value) { option in
                        tile(
                            OnyxFigure(color: model.details?.figure.color ?? "", parts: option.parts),
                            title: option.label, note: nil, isChosen: option.value == axis.value
                        ) {
                            model.form.shape = option.shape
                            openChoice = nil
                        }
                    }
                }
            }
        }
    }

    private func scroller(@ViewBuilder _ tiles: () -> some View) -> some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: 8, content: tiles).scrollTargetLayout()
        }
        .scrollIndicators(.hidden)
        .scrollTargetBehavior(.viewAligned)
        .frame(height: 132)
    }

    private func tile(_ figure: OnyxFigure, title: String, note: String?, isChosen: Bool, action: @escaping () -> Void) -> some View {
        Button {
            UISelectionFeedbackGenerator().selectionChanged()
            action()
        } label: {
            VStack(spacing: 3) {
                OnyxHairline(figure: figure, isChosen: isChosen).frame(width: 104, height: 83)
                Text(verbatim: title).font(.caption.weight(.semibold))
                if let note { Text(verbatim: note).font(.caption2).foregroundStyle(.secondary) }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .frame(width: 112, height: 128)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }

    private var foundTypes: [OnyxEntryOptions.ItemType] {
        let types = model.options?.types ?? []
        let words = search.split(separator: " ")
        return types.filter { type in words.allSatisfy { type.label.localizedStandardContains($0) } }
    }

    private var listFigure: OnyxFigure {
        model.options?.types.first { $0.label == model.form.type }?.figure ?? OnyxFigure(color: "", parts: [])
    }

    private func pickType(_ label: String) {
        guard !label.isEmpty else { return }
        model.pickType(label)
        search = ""
        openChoice = nil
        isTyping = false
    }

    // MARK: Identity

    private var identitySection: some View {
        Section {
            if let vendors = model.options?.vendors, vendors.count > 1 {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(vendors, id: \.code) { vendor in
                            chip(isChosen: vendor.code == model.form.vendorId) {
                                model.pickSeries { $0.vendorId = vendor.code }
                            } label: {
                                Circle().fill(Color(onyxHex: vendor.color)).frame(width: 10, height: 10)
                                Text(verbatim: vendor.code)
                            }
                        }
                    }
                }
                .scrollIndicators(.hidden)
                .accessibilityLabel(Text("Vendor"))
            } else {
                LabeledContent("Vendor") { Text(verbatim: model.form.vendorId) }
            }
            Picker("Book", selection: Binding(
                get: { model.form.workbook },
                set: { book in model.pickSeries { $0.workbook = book } }
            )) {
                ForEach(model.options?.books ?? [], id: \.self) { Text(verbatim: String($0.dropFirst())).tag($0) }
            }
            .pickerStyle(.segmented)
            LabeledContent("Number") {
                TextField("Number", text: Binding(get: { model.form.itemNumber }, set: model.typeNumber))
                    .keyboardType(.numberPad)
                    .multilineTextAlignment(.trailing)
                    .focused($isTyping)
            }
            Stepper(value: quantity, in: 1...999) {
                LabeledContent("Quantity") { Text(verbatim: model.form.quantity) }
            }
        } header: {
            Text("Vendor and number")
        } footer: {
            if model.form.vendorId.isEmpty {
                Text("Choose a vendor to get the next number.")
            } else if let numbers = model.numbers, numbers.taken {
                HStack {
                    Label("This number is taken.", systemImage: "exclamationmark.circle.fill").foregroundStyle(.red)
                    Button("Use \(numbers.next)") { model.useNextNumber() }.font(.footnote.weight(.semibold))
                }
            }
        }
    }

    private var quantity: Binding<Int> {
        Binding(get: { Int(model.form.quantity) ?? 1 }, set: { model.form.quantity = String($0) })
    }

    // MARK: Details

    private var detailSection: some View {
        Section("Details") {
            sizeRow
            let sizes = model.details?.sizes ?? []
            if !sizes.isEmpty && isSizeEmpty {
                suggestions(sizes, label: \.label) { size in
                    let text = { (value: Double?) in value.map { $0.formatted(.number.grouping(.never).locale(Locale(identifier: "en_US_POSIX"))) } ?? "" }
                    model.form.widthCm = text(size.widthCm)
                    model.form.heightCm = text(size.heightCm)
                    model.form.lengthCm = text(size.lengthCm)
                }
            }
            LabeledContent("Price MXN") {
                // Digits only: a pasted "$" would save no price at all.
                TextField("Price MXN", text: Binding(
                    get: { model.form.price },
                    set: { model.form.price = $0.filter { $0.isASCII && $0.isNumber || $0 == "." || $0 == "," } }
                ), prompt: Text(verbatim: "0"))
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.trailing)
                    .monospacedDigit()
                    .focused($isTyping)
            }
            if model.details?.needsTop == true {
                Picker("Top", selection: $model.form.top) {
                    Text("Open").tag("open")
                    Text("Closed").tag("closed")
                }
                .pickerStyle(.segmented)
            }
            textRow("Material", text: $model.form.material, choices: model.details?.materials ?? [])
            textRow("Vendor colour", text: $model.form.color, choices: model.details?.colors ?? [])
            textRow("Shape", text: $model.form.shape, choices: [])
            Picker("Status", selection: $model.form.status) {
                ForEach(model.options?.statuses ?? [], id: \.value) { Text(verbatim: $0.label).tag($0.value) }
            }
        }
    }

    private var sizeRow: some View {
        HStack(spacing: 10) {
            sizeField("Width", unit: "cm", text: $model.form.widthCm)
            sizeField("Height", unit: "cm", text: $model.form.heightCm)
            sizeField("Depth", unit: "cm", text: $model.form.lengthCm)
            sizeField("Weight", unit: "kg", text: $model.form.weightKg)
        }
    }

    private var isSizeEmpty: Bool {
        model.form.widthCm.isEmpty && model.form.heightCm.isEmpty && model.form.lengthCm.isEmpty
    }

    private func sizeField(_ title: LocalizedStringKey, unit: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
            TextField(unit, text: text)
                .keyboardType(.decimalPad)
                .focused($isTyping)
                .frame(minHeight: 32)
                .accessibilityLabel(Text(title))
                .accessibilityHint(Text(verbatim: unit))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func textRow(_ title: LocalizedStringKey, text: Binding<String>, choices: [String]) -> some View {
        LabeledContent {
            TextField(title, text: text).multilineTextAlignment(.trailing).focused($isTyping)
        } label: {
            Text(title)
        }
        if text.wrappedValue.isEmpty && !choices.isEmpty {
            suggestions(choices, label: \.self) { text.wrappedValue = $0 }
        }
    }

    private func suggestions<Value: Hashable>(_ values: [Value], label: KeyPath<Value, String>, pick: @escaping (Value) -> Void) -> some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(values, id: \.self) { value in
                    chip(isChosen: false) { pick(value) } label: { Text(verbatim: value[keyPath: label]) }
                }
            }
        }
        .scrollIndicators(.hidden)
    }

    /// Plain, not glass: glass belongs to the bars above the form, not to its rows.
    private func chip(isChosen: Bool, action: @escaping () -> Void, @ViewBuilder label: () -> some View) -> some View {
        Button(action: action) {
            HStack(spacing: 6, content: label)
                .font(.subheadline.weight(.medium))
                .padding(.horizontal, 14)
                .frame(minHeight: 44)
                .background(isChosen ? AnyShapeStyle(.tint.opacity(0.28)) : AnyShapeStyle(.quaternary), in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }

    private var describeKey: [String] {
        let form = model.form
        return [String(model.phase == .ready), form.type, form.shape, form.widthCm, form.heightCm, form.lengthCm, form.material, form.color, form.workbook]
    }

    private var numberKey: [String] {
        let form = model.form
        return [String(model.phase == .ready), model.draftID.uuidString, form.vendorId, form.workbook, model.isNumberTyped ? form.itemNumber : ""]
    }
}

// MARK: - Hairline drawing

/// The web app's hairline figure: opaque plates painted back to front, in the stone's colour.
struct OnyxHairline: View {
    let figure: OnyxFigure
    var isChosen = false
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        Canvas { context, size in
            let scale = min(size.width / 400, size.height / 320)
            context.translateBy(x: (size.width - 400 * scale) / 2, y: (size.height - 320 * scale) / 2)
            context.scaleBy(x: scale, y: scale)
            let isDark = colorScheme == .dark
            let base = isDark ? Color(onyxHex: "#101216") : Color(onyxHex: "#f8f4ec")
            let stone = Color(onyxHex: figure.color)
            let edge = isDark ? stone : stone.mix(with: Color(onyxHex: "#071d24"), by: 0.2)
            for part in figure.parts {
                let path = Path(onyxFigure: part.d)
                let line: Color
                switch part.kind {
                case "plate":
                    context.fill(path, with: .color(base.mix(with: stone, by: isChosen ? 0.22 : 0.14)))
                    line = edge
                case "face":
                    context.fill(path, with: .color(base.mix(with: stone, by: 0.26)))
                    line = edge
                case "slot":
                    context.fill(path, with: .color(isDark ? Color(onyxHex: "#06080b") : Color(onyxHex: "#e8e1cf")))
                    line = stone.mix(with: .black, by: 0.5)
                case "mark":
                    context.fill(path, with: .color(stone))
                    continue
                case "bright":
                    context.fill(path, with: .color(stone.mix(with: .white, by: 0.6)))
                    line = stone
                default:
                    line = base.mix(with: edge, by: 0.65)
                }
                let width = (isChosen && part.kind == "plate" ? 2 : 1.15) / scale
                context.stroke(path, with: .color(line), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
            }
        }
        .accessibilityHidden(true)
    }
}

extension Path {
    /// Straight lines only: `M x y`, `L x y` and `Z` are all the figures use.
    init(onyxFigure text: String) {
        self.init()
        let scanner = Scanner(string: text)
        scanner.charactersToBeSkipped = CharacterSet(charactersIn: " ,\n")
        while let command = scanner.scanCharacter() {
            if command == "Z" { closeSubpath(); continue }
            guard let x = scanner.scanDouble(), let y = scanner.scanDouble() else { return }
            if command == "M" { move(to: CGPoint(x: x, y: y)) } else { addLine(to: CGPoint(x: x, y: y)) }
        }
    }
}

extension Color {
    /// `#RRGGBB`; anything else is grey.
    init(onyxHex text: String) {
        let value = UInt32(text.drop { $0 == "#" }, radix: 16) ?? 0x8A8F98
        self.init(
            red: Double(value >> 16 & 0xFF) / 255,
            green: Double(value >> 8 & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }
}
