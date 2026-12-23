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
    private static func isContextWindowError(_ error: Error) -> Bool {
        if let genError = error as? LanguageModelSession.GenerationError,
           case .exceededContextWindowSize = genError {
            return true
        }
        let desc = error.localizedDescription.lowercased()
        return desc.contains("context") || desc.contains("window") || desc.contains("token")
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
        do {
            let response = try await session.respond(to: prompt)
            return response.content
        } catch {
            guard isContextWindowError(error) else {
                throw error
            }
            let baseSystem = (system?.isEmpty == false)
                ? system!
                : "You are Onyx Intelligence, a concise warehouse assistant."
            let minimalSystem = String(baseSystem.prefix(350))
            let trimmedPrompt = prompt.count > 1200 ? String(prompt.suffix(1200)) : prompt
            let retrySession = LanguageModelSession(instructions: minimalSystem)
            let retryResponse = try await retrySession.respond(to: trimmedPrompt)
            return retryResponse.content
        }
    }
#endif
}
