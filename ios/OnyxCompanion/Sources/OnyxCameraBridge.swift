import AVFoundation
import Photos
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WebKit

/// Ensures a `WKScriptMessageHandlerWithReply` callback is invoked at most once.
private final class CameraReplyOnce: @unchecked Sendable {
    private let lock = NSLock()
    private var handler: (@Sendable (Any?, String?) -> Void)?

    init(_ handler: @escaping @Sendable (Any?, String?) -> Void) {
        self.handler = handler
    }

    func send(_ result: [String: Any]) {
        lock.lock()
        let current = handler
        handler = nil
        lock.unlock()
        current?(result, nil)
    }
}

/// Bridges JavaScript `window.webkit.messageHandlers.onyxCamera.postMessage(...)`
/// to native `UIImagePickerController`, `PHPickerViewController`, and `OnyxLocalMediaStore`.
final class OnyxCameraBridge: NSObject, WKScriptMessageHandlerWithReply {
    static let handlerName = "onyxCamera"

    override init() {
        super.init()
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @Sendable (Any?, String?) -> Void
    ) {
        let reply = CameraReplyOnce(replyHandler)

        guard let dict = message.body as? [String: Any],
              let op = dict["op"] as? String else {
            reply.send(["error": "Invalid message format: expected JSON dictionary with 'op'"])
            return
        }

        if op == "release" {
            guard let urlString = dict["url"] as? String, !urlString.isEmpty else {
                reply.send(["error": "Expected 'url' string for 'release'"])
                return
            }
            OnyxLocalMediaStore.shared.release(urlString: urlString)
            reply.send(["released": true])
            return
        }

        if op == "releaseAll" {
            OnyxLocalMediaStore.shared.releaseAll()
            reply.send(["released": true])
            return
        }

        let sourceRaw = (dict["source"] as? String ?? "camera").lowercased()
        guard let source = OnyxHardwareHub.CameraSource(rawValue: sourceRaw) else {
            reply.send(["error": "Unsupported media source '\(sourceRaw)'"])
            return
        }

        Task { @MainActor in
            switch op {
            case "capturePhoto":
                if source == .camera && !UIImagePickerController.isSourceTypeAvailable(.camera) {
                    reply.send(["error": "Camera is not available on this device"])
                    return
                }
                guard OnyxHardwareHub.shared.activeSheet == nil else {
                    reply.send(["error": "Another scanner or camera sheet is already open"])
                    return
                }

                let maxDimVal = dict["maxDimension"] as? Double
                let maxDimension = maxDimVal.flatMap { $0 > 0 ? CGFloat($0) : nil }
                let rawQuality = dict["quality"] as? Double ?? 0.85
                let quality = CGFloat(min(max(rawQuality, 0.05), 1.0))

                let request = OnyxHardwareHub.CameraRequest(
                    mode: .photo,
                    source: source,
                    maxDimension: maxDimension,
                    quality: quality,
                    maxDurationSec: nil,
                    onFinish: { payload in
                        reply.send(payload)
                    }
                )
                OnyxHardwareHub.shared.activeSheet = .camera(request)

            case "captureVideo":
                if source == .camera && !UIImagePickerController.isSourceTypeAvailable(.camera) {
                    reply.send(["error": "Camera is not available on this device"])
                    return
                }
                guard OnyxHardwareHub.shared.activeSheet == nil else {
                    reply.send(["error": "Another scanner or camera sheet is already open"])
                    return
                }

                let maxDurVal = dict["maxDurationSec"] as? Double
                let maxDurationSec = maxDurVal.flatMap { $0 > 0 ? TimeInterval($0) : nil }

                let request = OnyxHardwareHub.CameraRequest(
                    mode: .video,
                    source: source,
                    maxDimension: nil,
                    quality: 0.85,
                    maxDurationSec: maxDurationSec,
                    onFinish: { payload in
                        reply.send(payload)
                    }
                )
                OnyxHardwareHub.shared.activeSheet = .camera(request)

            default:
                reply.send(["error": "Unsupported op '\(op)'"])
            }
        }
    }
}

/// Full-screen camera or photo-library picker sheet storing captured media in `OnyxLocalMediaStore`.
struct OnyxCameraSheet: View {
    let request: OnyxHardwareHub.CameraRequest
    let onDismiss: () -> Void

    @StateObject private var session = CameraSessionState()

    init(request: OnyxHardwareHub.CameraRequest, onDismiss: @escaping () -> Void) {
        self.request = request
        self.onDismiss = onDismiss
    }

    var body: some View {
        Group {
            if request.source == .camera {
                CameraPickerRepresentable(
                    request: request,
                    session: session,
                    onSave: { media in Task { await save(media) } },
                    onDismiss: onDismiss
                )
                    .ignoresSafeArea()
            } else {
                LibraryPickerRepresentable(request: request, session: session, onDismiss: onDismiss)
                    .ignoresSafeArea()
            }
        }
        .task {
            // Ask before recording: a refusal found out afterwards would lose the video.
            guard request.mode == .photosApp else { return }
            let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
            session.isPhotosDenied = status != .authorized
        }
        .alert("Allow Onyx Companion to add to Photos in Settings", isPresented: $session.isPhotosDenied) {
            Button("Close", role: .cancel) { onDismiss() }
        }
        .alert(
            "Could not save to Photos",
            isPresented: Binding(
                get: { session.unsaved != nil },
                set: { if !$0 { session.unsaved = nil } }
            ),
            presenting: session.unsaved
        ) { unsaved in
            Button("Try again") {
                Task { await save(unsaved.media) }
            }
            Button("Close", role: .cancel) { onDismiss() }
        } message: { unsaved in
            Text(verbatim: unsaved.reason)
        }
        .onDisappear {
            if !session.didFinish {
                session.didFinish = true
                request.onFinish(["cancelled": true])
            }
        }
    }

    @MainActor
    private func save(_ media: CapturedMedia) async {
        do {
            try await PHPhotoLibrary.shared().performChanges {
                switch media {
                case .photo(let image):
                    _ = PHAssetChangeRequest.creationRequestForAsset(from: image)
                case .video(let url):
                    _ = PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url)
                }
            }
            if case .video(let url) = media {
                try? FileManager.default.removeItem(at: url)
            }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onDismiss()
        } catch {
            session.unsaved = UnsavedMedia(media: media, reason: error.localizedDescription)
        }
    }
}

private enum CapturedMedia {
    case photo(UIImage)
    case video(URL)
}

private struct UnsavedMedia {
    let media: CapturedMedia
    let reason: String
}

@MainActor
private final class CameraSessionState: ObservableObject {
    @Published var isPhotosDenied = false
    @Published var unsaved: UnsavedMedia?
    var didFinish = false
}

// MARK: - Camera (UIImagePickerController)

private struct CameraPickerRepresentable: UIViewControllerRepresentable {
    let request: OnyxHardwareHub.CameraRequest
    let session: CameraSessionState
    let onSave: @MainActor (CapturedMedia) -> Void
    let onDismiss: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(request: request, session: session, onSave: onSave, onDismiss: onDismiss)
    }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        switch request.mode {
        case .photo:
            picker.mediaTypes = [UTType.image.identifier]
        case .video:
            picker.mediaTypes = [UTType.movie.identifier]
        case .photosApp:
            // Both types: the system camera shows its own Photo / Video switch.
            picker.mediaTypes = [UTType.image.identifier, UTType.movie.identifier]
            picker.videoQuality = .typeHigh
        }
        if request.mode == .video, let maxDuration = request.maxDurationSec, maxDuration > 0 {
            picker.videoMaximumDuration = maxDuration
        }
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let request: OnyxHardwareHub.CameraRequest
        private let session: CameraSessionState
        private let onSave: @MainActor (CapturedMedia) -> Void
        private let onDismiss: () -> Void
        private var didFinish = false

        init(
            request: OnyxHardwareHub.CameraRequest,
            session: CameraSessionState,
            onSave: @escaping @MainActor (CapturedMedia) -> Void,
            onDismiss: @escaping () -> Void
        ) {
            self.request = request
            self.session = session
            self.onSave = onSave
            self.onDismiss = onDismiss
            super.init()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            guard !didFinish else { return }
            didFinish = true
            Task { @MainActor in
                finishWith(["cancelled": true])
            }
        }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            guard !didFinish else { return }
            didFinish = true

            if request.mode == .photosApp {
                let video = (info[.mediaURL] as? URL).map(CapturedMedia.video)
                let photo = (info[.originalImage] as? UIImage).map(CapturedMedia.photo)
                Task { @MainActor in
                    if let media = video ?? photo {
                        onSave(media)
                    } else {
                        finishWith(["cancelled": true])
                    }
                }
            } else if request.mode == .photo {
                let image = (info[.editedImage] as? UIImage) ?? (info[.originalImage] as? UIImage)
                let maxDimension = request.maxDimension
                let quality = request.quality

                guard let image else {
                    Task { @MainActor in
                        finishWith(["error": "Failed to capture photo"])
                    }
                    return
                }

                Task.detached(priority: .userInitiated) {
                    let payload = MediaCaptureHelper.storePhoto(
                        image,
                        maxDimension: maxDimension,
                        quality: quality
                    )
                    await MainActor.run {
                        self.finishWith(payload)
                    }
                }
            } else {
                guard let mediaURL = info[.mediaURL] as? URL else {
                    Task { @MainActor in
                        finishWith(["error": "Failed to capture video"])
                    }
                    return
                }

                Task.detached(priority: .userInitiated) {
                    let payload = await MediaCaptureHelper.storeVideo(from: mediaURL)
                    await MainActor.run {
                        self.finishWith(payload)
                    }
                }
            }
        }

        @MainActor
        private func finishWith(_ payload: [String: Any]) {
            guard !session.didFinish else { return }
            session.didFinish = true
            request.onFinish(payload)
            onDismiss()
        }
    }
}

// MARK: - Library (PHPickerViewController)

private struct LibraryPickerRepresentable: UIViewControllerRepresentable {
    let request: OnyxHardwareHub.CameraRequest
    let session: CameraSessionState
    let onDismiss: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(request: request, session: session, onDismiss: onDismiss)
    }

    func makeUIViewController(context: Context) -> PHPickerViewController {
        var config = PHPickerConfiguration()
        config.filter = request.mode == .video ? .videos : .images
        config.selectionLimit = 1
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: PHPickerViewController, context: Context) {}

    final class Coordinator: NSObject, PHPickerViewControllerDelegate {
        private let request: OnyxHardwareHub.CameraRequest
        private let session: CameraSessionState
        private let onDismiss: () -> Void
        private var didFinish = false

        init(
            request: OnyxHardwareHub.CameraRequest,
            session: CameraSessionState,
            onDismiss: @escaping () -> Void
        ) {
            self.request = request
            self.session = session
            self.onDismiss = onDismiss
            super.init()
        }

        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            guard !didFinish else { return }
            didFinish = true

            guard let provider = results.first?.itemProvider else {
                Task { @MainActor in
                    finishWith(["cancelled": true])
                }
                return
            }

            if request.mode == .photo {
                let maxDimension = request.maxDimension
                let quality = request.quality

                if provider.canLoadObject(ofClass: UIImage.self) {
                    provider.loadObject(ofClass: UIImage.self) { object, error in
                        guard let image = object as? UIImage else {
                            let msg = error?.localizedDescription ?? "Failed to load selected photo"
                            Task { @MainActor in
                                self.finishWith(["error": msg])
                            }
                            return
                        }
                        let payload = MediaCaptureHelper.storePhoto(
                            image,
                            maxDimension: maxDimension,
                            quality: quality
                        )
                        Task { @MainActor in
                            self.finishWith(payload)
                        }
                    }
                } else if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                    provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, error in
                        guard let data, let image = UIImage(data: data) else {
                            let msg = error?.localizedDescription ?? "Failed to decode selected photo"
                            Task { @MainActor in
                                self.finishWith(["error": msg])
                            }
                            return
                        }
                        let payload = MediaCaptureHelper.storePhoto(
                            image,
                            maxDimension: maxDimension,
                            quality: quality
                        )
                        Task { @MainActor in
                            self.finishWith(payload)
                        }
                    }
                } else {
                    Task { @MainActor in
                        finishWith(["error": "Selected item is not a supported image"])
                    }
                }
            } else {
                guard provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) else {
                    Task { @MainActor in
                        finishWith(["error": "Selected item is not a supported video"])
                    }
                    return
                }

                provider.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, error in
                    guard let url else {
                        let msg = error?.localizedDescription ?? "Failed to load selected video"
                        Task { @MainActor in
                            self.finishWith(["error": msg])
                        }
                        return
                    }

                    // PHPicker's temporary file URL is deleted once this closure returns, so copy synchronously first.
                    let ext = url.pathExtension.isEmpty ? "mov" : url.pathExtension.lowercased()
                    let stagingURL = FileManager.default.temporaryDirectory
                        .appendingPathComponent("onyx-staging-\(UUID().uuidString).\(ext)")
                    do {
                        try FileManager.default.copyItem(at: url, to: stagingURL)
                    } catch {
                        Task { @MainActor in
                            self.finishWith(["error": "Failed to stage selected video: \(error.localizedDescription)"])
                        }
                        return
                    }

                    Task.detached(priority: .userInitiated) {
                        defer { try? FileManager.default.removeItem(at: stagingURL) }
                        let payload = await MediaCaptureHelper.storeVideo(from: stagingURL)
                        await MainActor.run {
                            self.finishWith(payload)
                        }
                    }
                }
            }
        }

        @MainActor
        private func finishWith(_ payload: [String: Any]) {
            guard !session.didFinish else { return }
            session.didFinish = true
            request.onFinish(payload)
            onDismiss()
        }
    }
}

// MARK: - Media Processing Helpers

private enum MediaCaptureHelper {
    static func storePhoto(
        _ image: UIImage,
        maxDimension: CGFloat?,
        quality: CGFloat
    ) -> [String: Any] {
        let prepared = prepareImage(image, maxDimension: maxDimension)
        guard let jpegData = prepared.jpegData(compressionQuality: quality) else {
            return ["error": "Failed to encode JPEG image"]
        }

        do {
            let stored = try OnyxLocalMediaStore.shared.storeData(
                jpegData,
                fileExtension: "jpg",
                mimeType: "image/jpeg"
            )
            let pixelWidth = prepared.cgImage?.width ?? Int((prepared.size.width * prepared.scale).rounded())
            let pixelHeight = prepared.cgImage?.height ?? Int((prepared.size.height * prepared.scale).rounded())
            return [
                "cancelled": false,
                "url": stored.url,
                "mimeType": "image/jpeg",
                "bytes": stored.bytes,
                "width": pixelWidth,
                "height": pixelHeight,
            ]
        } catch {
            return ["error": "Failed to store photo: \(error.localizedDescription)"]
        }
    }

    static func storeVideo(from sourceURL: URL) async -> [String: Any] {
        let ext = sourceURL.pathExtension.isEmpty ? "mov" : sourceURL.pathExtension.lowercased()
        let mimeType = UTType(filenameExtension: ext)?.preferredMIMEType ?? "video/quicktime"
        let dimensions = await readVideoDimensions(url: sourceURL)

        do {
            let stored = try OnyxLocalMediaStore.shared.storeFile(
                copying: sourceURL,
                fileExtension: ext,
                mimeType: mimeType
            )
            return [
                "cancelled": false,
                "url": stored.url,
                "mimeType": mimeType,
                "bytes": stored.bytes,
                "width": dimensions.width,
                "height": dimensions.height,
            ]
        } catch {
            return ["error": "Failed to store video: \(error.localizedDescription)"]
        }
    }

    private static func prepareImage(_ image: UIImage, maxDimension: CGFloat?) -> UIImage {
        let pixelWidth = CGFloat(image.cgImage?.width ?? Int((image.size.width * image.scale).rounded()))
        let pixelHeight = CGFloat(image.cgImage?.height ?? Int((image.size.height * image.scale).rounded()))
        let currentMax = max(pixelWidth, pixelHeight)

        let targetSize: CGSize
        if let maxDim = maxDimension, maxDim > 0, currentMax > maxDim {
            let scale = maxDim / currentMax
            targetSize = CGSize(
                width: max(1, (image.size.width * image.scale * scale).rounded()),
                height: max(1, (image.size.height * image.scale * scale).rounded())
            )
        } else if image.imageOrientation != .up || image.scale != 1.0 {
            targetSize = CGSize(
                width: max(1, (image.size.width * image.scale).rounded()),
                height: max(1, (image.size.height * image.scale).rounded())
            )
        } else {
            return image
        }

        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.0
        format.opaque = true
        let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
        return renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
    }

    private static func readVideoDimensions(url: URL) async -> (width: Int, height: Int) {
        let asset = AVURLAsset(url: url)
        do {
            let tracks = try await asset.loadTracks(withMediaType: .video)
            guard let track = tracks.first else { return (0, 0) }
            let naturalSize = try await track.load(.naturalSize)
            let preferredTransform = try await track.load(.preferredTransform)
            let transformed = naturalSize.applying(preferredTransform)
            return (Int(abs(transformed.width).rounded()), Int(abs(transformed.height).rounded()))
        } catch {
            return (0, 0)
        }
    }
}
