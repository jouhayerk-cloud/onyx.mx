import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Wraps Apple's FoundationModels on-device LLM behind compile-time and runtime availability checks.
enum OnyxAppleModel {
    static let modelId = "apple-on-device"

    /// Returns nil when SystemLanguageModel.default is ready, or a short reason string when unavailable.
    static func unavailableReason() -> String? {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            return unavailableReasonIOS26()
        }
        return "Requires iOS 26 or later"
        #else
        return "FoundationModels framework not available in this SDK"
        #endif
    }

    static var isAvailable: Bool {
        unavailableReason() == nil
    }

    /// Generates a single response for the given system instructions and prompt.
    static func respond(system: String?, prompt: String) async throws -> String {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            return try await respondIOS26(system: system, prompt: prompt)
        }
        throw BridgeError.modelMissing("Apple on-device model unavailable: Requires iOS 26 or later")
        #else
        throw BridgeError.modelMissing("Apple on-device model unavailable: FoundationModels framework not available in this SDK")
        #endif
    }

#if canImport(FoundationModels)
    @available(iOS 26.0, *)
    private static func unavailableReasonIOS26() -> String? {
        switch SystemLanguageModel.default.availability {
        case .available:
            return nil
        case .unavailable(let reason):
            switch reason {
            case .deviceNotEligible:
                return "Device not eligible for Apple Intelligence"
            case .appleIntelligenceNotEnabled:
                return "Apple Intelligence is disabled in Settings"
            case .modelNotReady:
                return "Apple on-device model is downloading or not ready"
            @unknown default:
                return "Apple on-device model is unavailable"
            }
        @unknown default:
            return "Apple on-device model is unavailable"
        }
    }

    @available(iOS 26.0, *)
    private static func respondIOS26(system: String?, prompt: String) async throws -> String {
        if let reason = unavailableReasonIOS26() {
            throw BridgeError.modelMissing("Apple on-device model unavailable: \(reason)")
        }
        let session: LanguageModelSession
        if let system = system, !system.isEmpty {
            session = LanguageModelSession(instructions: system)
        } else {
            session = LanguageModelSession()
        }
        let response = try await session.respond(to: prompt)
        return response.content
    }
#endif
}
