import Foundation
import Security

/// Stores the Siri Shortcuts cloud bearer token in the iOS Keychain and queries `siri-inventory`
/// directly from background App Intents with zero manual copy-pasting.
enum OnyxSiriCloudStore {
    static let defaultEndpoint = "https://yircifkayqpuydfdqzlm.supabase.co/functions/v1/siri-inventory"
    private static let keychainService = "com.onyx.companion.siri-cloud"
    private static let keychainAccount = "bearer-token"
    private static let endpointKey = "onyx.siri.cloud.endpoint"
    private static let langKey = "onyx.siri.cloud.lang"

    struct CloudReply: Sendable {
        let spokenText: String
        let isError: Bool
    }

    static var isConfigured: Bool {
        loadToken() != nil
    }

    static var endpoint: String {
        if let saved = UserDefaults.standard.string(forKey: endpointKey),
           !saved.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return saved
        }
        return defaultEndpoint
    }

    static var language: String {
        if let saved = UserDefaults.standard.string(forKey: langKey),
           saved == "en" || saved == "es" {
            return saved
        }
        return Locale.preferredLanguages.first?.hasPrefix("es") == true ? "es" : "en"
    }

    @discardableResult
    static func save(token rawToken: String, endpoint rawEndpoint: String?, language rawLang: String?) -> Bool {
        var trimmed = rawToken.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.lowercased().hasPrefix("bearer ") {
            trimmed = String(trimmed.dropFirst(7)).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        guard !trimmed.isEmpty, let tokenData = trimmed.data(using: .utf8) else {
            return false
        }

        let resolvedEndpoint: String
        if let candidate = rawEndpoint?.trimmingCharacters(in: .whitespacesAndNewlines),
           !candidate.isEmpty,
           let url = URL(string: candidate),
           url.scheme?.lowercased() == "https" {
            resolvedEndpoint = candidate
        } else {
            resolvedEndpoint = defaultEndpoint
        }

        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount
        ]
        SecItemDelete(query as CFDictionary)

        var addItem = query
        addItem[kSecValueData as String] = tokenData
        addItem[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(addItem as CFDictionary, nil)
        guard status == errSecSuccess else {
            return false
        }

        UserDefaults.standard.set(resolvedEndpoint, forKey: endpointKey)
        if let rawLang = rawLang?.lowercased(), rawLang == "en" || rawLang == "es" {
            UserDefaults.standard.set(rawLang, forKey: langKey)
        }
        return true
    }

    static func loadToken() -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess,
              let data = result as? Data,
              let token = String(data: data, encoding: .utf8),
              !token.isEmpty else {
            return nil
        }
        return token
    }

    static func clear() {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount
        ]
        SecItemDelete(query as CFDictionary)
        UserDefaults.standard.removeObject(forKey: endpointKey)
        UserDefaults.standard.removeObject(forKey: langKey)
    }

    /// Calls `siri-inventory` with the stored Keychain bearer token. Never logs the token.
    static func query(intent: String, query queryText: String, languageOverride: String? = nil) async -> CloudReply {
        guard let token = loadToken() else {
            return CloudReply(
                spokenText: String(localized: "Siri cloud is not configured yet. Open Onyx Companion, go to Settings, MCP & Siri, and tap Auto-configure Siri."),
                isError: true
            )
        }
        guard let url = URL(string: endpoint), url.scheme?.lowercased() == "https" else {
            return CloudReply(
                spokenText: String(localized: "Onyx cloud endpoint is invalid. Re-link Siri in Settings."),
                isError: true
            )
        }

        let lang: String
        if let ov = languageOverride?.lowercased(), ov == "en" || ov == "es" {
            lang = ov
        } else {
            lang = language
        }

        let payload: [String: String] = [
            "intent": intent,
            "query": queryText,
            "lang": lang
        ]
        guard let body = try? JSONSerialization.data(withJSONObject: payload) else {
            return CloudReply(
                spokenText: String(localized: "Could not encode the Siri cloud request."),
                isError: true
            )
        }

        var request = URLRequest(url: url, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            let statusCode = (response as? HTTPURLResponse)?.statusCode ?? 0
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]

            if let spoken = (json?["spoken_text"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
               !spoken.isEmpty {
                return CloudReply(spokenText: spoken, isError: false)
            }
            if let errText = (json?["error"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
               !errText.isEmpty {
                return CloudReply(spokenText: errText, isError: true)
            }
            if statusCode == 401 || statusCode == 403 {
                return CloudReply(
                    spokenText: String(localized: "Siri token expired. Open Onyx Companion Settings and tap Re-link Siri."),
                    isError: true
                )
            }
            return CloudReply(
                spokenText: String(localized: "Onyx cloud returned status \(statusCode)."),
                isError: statusCode >= 400
            )
        } catch {
            return CloudReply(
                spokenText: String(localized: "Could not reach Onyx cloud right now."),
                isError: true
            )
        }
    }
}
