import Combine
import Foundation

/// Tracks the currently viewed inventory item reported by the hosted web app for Siri screen context.
@MainActor
final class OnyxScreenContext: ObservableObject {
    static let shared = OnyxScreenContext()

    @Published var activeItemId: String?

    private init() {}
}
