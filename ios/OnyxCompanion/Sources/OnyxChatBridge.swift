import Foundation
import WebKit
import LiteRTLM

/// Actor managing the LiteRT-LM generative chat engine and conversation session on iOS.
/// All inference is serialised and executed asynchronously off the main thread.
actor ChatWorker {
    private let modelStore: ModelStore
    private var engine: Engine?
    private var activeModelURL: URL?
    private var initTask: Task<Engine, Error>?
    private var activeStreamTask: Task<Void, Never>?
    @MainActor private weak var webView: WKWebView?

    init(modelStore: ModelStore) {
        self.modelStore = modelStore
    }

    @MainActor func setWebView(_ webView: WKWebView) {
        self.webView = webView
    }

    /// Resolves the requested `.litertlm` chat model URL, matching exact filename, basename, or substring.
    private func resolveChatModelURL(requestedModel: String?) async -> URL? {
        let store = self.modelStore
        let available = await store.availableChatModels()

        if let raw = requestedModel?.trimmingCharacters(in: .whitespacesAndNewlines),
           !raw.isEmpty,
           raw.lowercased() != "auto" {
            let needle = raw.lowercased()
            if let exact = available.first(where: { $0.lastPathComponent.lowercased() == needle }) {
                return exact
            }
            if let byBasename = available.first(where: { $0.deletingPathExtension().lastPathComponent.lowercased() == needle }) {
                return byBasename
            }
            if let bySubstring = available.first(where: { $0.lastPathComponent.lowercased().contains(needle) }) {
                return bySubstring
            }
        }

        return await store.currentChatModelURL()
    }

    /// Lazily initializes (or reloads on model switch) the LiteRT-LM generative Engine for chat.
    private func getOrInitializeEngine(requestedModel: String? = nil) async throws -> Engine {
        guard let modelURL = await resolveChatModelURL(requestedModel: requestedModel) else {
            throw BridgeError.modelMissing("Chat model missing: copy Qwen/Gemma .litertlm to Documents/Models/chat over USB")
        }

        if let existing = engine, activeModelURL == modelURL {
            return existing
        }
        if let inFlight = initTask, activeModelURL == modelURL {
            return try await inFlight.value
        }

        if activeModelURL != modelURL {
            self.initTask?.cancel()
            self.engine = nil
            self.initTask = nil
            self.activeModelURL = nil
        }

        let cacheDirURL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)
            .first?
            .appendingPathComponent("LiteRTLM", isDirectory: true)
        if let cacheDirURL = cacheDirURL {
            try? FileManager.default.createDirectory(at: cacheDirURL, withIntermediateDirectories: true)
        }
        let cacheDirPath = cacheDirURL?.path

        let task = Task<Engine, Error> {
            // Try GPU backend first; automatically fall back to CPU backend if GPU init throws.
            let gpuConfig = try EngineConfig(
                modelPath: modelURL.path,
                backend: .gpu,
                maxNumTokens: 4096,
                cacheDir: cacheDirPath
            )
            let gpuEngine = Engine(engineConfig: gpuConfig)
            do {
                try await gpuEngine.initialize()
                return gpuEngine
            } catch let gpuError {
                let cpuConfig = try EngineConfig(
                    modelPath: modelURL.path,
                    backend: .cpu(),
                    maxNumTokens: 4096,
                    cacheDir: cacheDirPath
                )
                let cpuEngine = Engine(engineConfig: cpuConfig)
                do {
                    try await cpuEngine.initialize()
                    return cpuEngine
                } catch let cpuError {
                    throw BridgeError.engineFailed(
                        "Failed to initialize chat engine (GPU: \(gpuError.localizedDescription); CPU: \(cpuError.localizedDescription))"
                    )
                }
            }
        }

        self.activeModelURL = modelURL
        self.initTask = task
        do {
            let resolved = try await task.value
            if self.activeModelURL == modelURL {
                self.engine = resolved
                self.initTask = nil
            }
            return resolved
        } catch {
            if self.activeModelURL == modelURL {
                self.initTask = nil
                self.activeModelURL = nil
            }
            throw error
        }
    }

    private func shouldRouteToAppleModel(requestedModel: String?) async -> Bool {
        if requestedModel == OnyxAppleModel.modelId {
            return true
        }
        // "auto" stays on Apple's model: a large local model is used only when picked in Settings.
        let requested = requestedModel?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        if (requested.isEmpty || requested == "auto") && OnyxAppleModel.isAvailable {
            return true
        }
        let currentURL = await modelStore.currentChatModelURL()
        return currentURL == nil && OnyxAppleModel.isAvailable
    }

    private static func extractText(from message: Message) -> String {
        var extracted = ""
        for content in message.contents {
            if case .text(let s) = content {
                extracted += s
            }
        }
        if !extracted.isEmpty {
            return extracted
        }
        return message.toString
    }

    // MARK: - Public Operations

    func info() async throws -> [String: Any] {
        let store = self.modelStore
        let modelURL = await store.currentChatModelURL()
        let appleReason = OnyxAppleModel.unavailableReason()
        let appleAvailable = OnyxAppleModel.isAvailable

        var result: [String: Any] = [
            "ready": (modelURL != nil || appleAvailable),
            "model": modelURL?.lastPathComponent ?? (appleAvailable ? OnyxAppleModel.modelId : "None"),
            "path": modelURL?.path ?? "",
            "backend": "GPU (Metal) / CPU",
            "contextWindow": 4096,
            "version": "0.18.0",
            "appleOnDevice": appleReason ?? "available",
            "appleOnDeviceAvailable": appleAvailable
        ]
        if let appleReason = appleReason {
            result["appleOnDeviceReason"] = appleReason
        }
        return result
    }

    func listModels() async -> [String] {
        var models: [String] = []
        if OnyxAppleModel.isAvailable {
            models.append(OnyxAppleModel.modelId)
        }
        let urls = await modelStore.availableChatModels()
        models.append(contentsOf: urls.map { $0.lastPathComponent })
        return models
    }

    func generate(
        model: String? = nil,
        system: String?,
        turns: [[String: Any]],
        tools: [[String: Any]]?,
        temperature: Double?,
        maxTokens: Int?
    ) async throws -> [String: Any] {
        if await shouldRouteToAppleModel(requestedModel: model) {
            if let reason = OnyxAppleModel.unavailableReason() {
                throw BridgeError.modelMissing("Apple on-device model unavailable: \(reason)")
            }
            let (appleSystem, applePrompt) = buildAppleInput(system: system, turns: turns, tools: tools)
            let rawText = try await OnyxAppleModel.respond(system: appleSystem, prompt: applePrompt)
            let (cleanText, toolCalls) = parseToolCalls(rawText)
            return [
                "text": cleanText,
                "toolCalls": toolCalls,
                "model": OnyxAppleModel.modelId
            ]
        }

        let activeEngine = try await getOrInitializeEngine(requestedModel: model)
        let (systemInstruction, history, latestUserPrompt) = buildConversationInput(
            system: system,
            turns: turns,
            tools: tools
        )
        let systemMessage = systemInstruction.isEmpty ? nil : Message(systemInstruction, role: .system)
        let config = ConversationConfig(systemMessage: systemMessage, initialMessages: history)

        let conversation = try await activeEngine.createConversation(with: config)
        let responseMessage = try await conversation.sendMessage(Message(latestUserPrompt, role: .user))
        let rawText = Self.extractText(from: responseMessage)

        let (cleanText, toolCalls) = parseToolCalls(rawText)
        let modelName = activeModelURL?.lastPathComponent ?? "qwen2.5-1.5b-instruct"

        return [
            "text": cleanText,
            "toolCalls": toolCalls,
            "model": modelName
        ]
    }

    func startStream(
        streamId: String,
        model: String? = nil,
        system: String?,
        turns: [[String: Any]],
        tools: [[String: Any]]?,
        temperature: Double?,
        maxTokens: Int?
    ) async throws -> [String: Any] {
        // Enforce single active stream: abort preceding run if still active
        activeStreamTask?.cancel()

        if await shouldRouteToAppleModel(requestedModel: model) {
            if let reason = OnyxAppleModel.unavailableReason() {
                throw BridgeError.modelMissing("Apple on-device model unavailable: \(reason)")
            }
            let (appleSystem, applePrompt) = buildAppleInput(system: system, turns: turns, tools: tools)

            activeStreamTask = Task {
                do {
                    let rawText = try await OnyxAppleModel.respond(system: appleSystem, prompt: applePrompt)
                    if !Task.isCancelled {
                        let (cleanText, toolCalls) = self.parseToolCalls(rawText)
                        if !cleanText.isEmpty {
                            await self.dispatchToJS(event: [
                                "streamId": streamId,
                                "type": "token",
                                "text": cleanText
                            ])
                        }
                        await self.dispatchToJS(event: [
                            "streamId": streamId,
                            "type": "done",
                            "result": [
                                "text": cleanText,
                                "toolCalls": toolCalls,
                                "model": OnyxAppleModel.modelId
                            ]
                        ])
                    }
                } catch {
                    if !Task.isCancelled {
                        await self.dispatchToJS(event: [
                            "streamId": streamId,
                            "type": "error",
                            "error": error.localizedDescription
                        ])
                    }
                }
            }

            return ["started": true, "streamId": streamId]
        }

        let activeEngine = try await getOrInitializeEngine(requestedModel: model)
        let (systemInstruction, history, latestUserPrompt) = buildConversationInput(
            system: system,
            turns: turns,
            tools: tools
        )
        let modelName = activeModelURL?.lastPathComponent ?? "qwen2.5-1.5b-instruct"
        let systemMessage = systemInstruction.isEmpty ? nil : Message(systemInstruction, role: .system)
        let config = ConversationConfig(systemMessage: systemMessage, initialMessages: history)

        let conversation = try await activeEngine.createConversation(with: config)

        activeStreamTask = Task {
            do {
                let stream = conversation.sendMessageStream(Message(latestUserPrompt, role: .user))
                var accumulatedText = ""

                for try await chunk in stream {
                    if Task.isCancelled {
                        try? conversation.cancel()
                        break
                    }
                    let token = Self.extractText(from: chunk)
                    guard !token.isEmpty else { continue }
                    accumulatedText += token

                    await self.dispatchToJS(event: [
                        "streamId": streamId,
                        "type": "token",
                        "text": token
                    ])
                }

                if !Task.isCancelled {
                    let (cleanText, toolCalls) = self.parseToolCalls(accumulatedText)
                    await self.dispatchToJS(event: [
                        "streamId": streamId,
                        "type": "done",
                        "result": [
                            "text": cleanText,
                            "toolCalls": toolCalls,
                            "model": modelName
                        ]
                    ])
                }
            } catch {
                if !Task.isCancelled {
                    await self.dispatchToJS(event: [
                        "streamId": streamId,
                        "type": "error",
                        "error": error.localizedDescription
                    ])
                }
            }
        }

        return ["started": true, "streamId": streamId]
    }

    func abortStream(streamId: String) {
        activeStreamTask?.cancel()
        activeStreamTask = nil
        Task { @MainActor in
            guard let webView = self.webView else { return }
            // streamId comes from the page: JSON-encode it, never paste it into JS source.
            let event: [String: Any] = ["streamId": streamId, "type": "error", "error": "Inference aborted"]
            guard let json = ChatWorker.serializeForJS(event) else { return }
            let js = "window.__onyxStreamDispatcher && window.__onyxStreamDispatcher(\(json));"
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    // MARK: - Prompt & Tool Call Formatting

    private static let coreOnDeviceToolNames: Set<String> = [
        "navigate_to_view",
        "search_in_app",
        "search_inventory",
        "deploy_inventory_artifact",
        "open_item",
        "set_inventory_filter",
        "clear_filters",
        "get_inventory_summary",
        "search_logistics",
        "get_item_details"
    ]

    private func buildSystemInstruction(system: String?, tools: [[String: Any]]?) -> String {
        let trimmedInput = system?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let rawBase = trimmedInput.isEmpty
            ? "You are Onyx Intelligence, a sentient warehouse asset discovery assistant."
            : trimmedInput

        var compactToolLines: [String] = []
        if let tools = tools, !tools.isEmpty {
            for tool in tools {
                if compactToolLines.count >= 10 { break }
                let fn = (tool["function"] as? [String: Any]) ?? tool
                guard let name = fn["name"] as? String,
                      Self.coreOnDeviceToolNames.contains(name) else {
                    continue
                }
                let paramsObj = fn["parameters"] as? [String: Any]
                let props = paramsObj?["properties"] as? [String: Any]
                let paramList = props?.keys.sorted().joined(separator: ", ") ?? ""
                let rawDesc = ((fn["description"] as? String) ?? "")
                    .replacingOccurrences(of: "\r\n", with: " ")
                    .replacingOccurrences(of: "\n", with: " ")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                let shortDesc = rawDesc.count > 70 ? String(rawDesc.prefix(67)) + "..." : rawDesc
                compactToolLines.append("- \(name)(\(paramList)): \(shortDesc)")
            }
        }

        let hasTools = !compactToolLines.isEmpty
        let baseLimit = hasTools ? 900 : 1600
        let trimmedBase = rawBase.count > baseLimit ? String(rawBase.prefix(baseLimit)) : rawBase

        var systemInstruction = trimmedBase
        if hasTools {
            systemInstruction += "\n\nWhen calling a tool, output ONLY the <tool_call> block and never invent fake JSON or items:\n<tool_call>\n{\"name\": \"tool_name\", \"arguments\": {}}\n</tool_call>\n\nAvailable tools:\n"
            systemInstruction += compactToolLines.joined(separator: "\n")
        }

        if systemInstruction.count > 1800 {
            systemInstruction = String(systemInstruction.prefix(1800))
        }
        return systemInstruction
    }

    private func formatJSON(_ value: Any, fallback: String) -> String {
        if JSONSerialization.isValidJSONObject(value),
           let data = try? JSONSerialization.data(withJSONObject: value),
           let str = String(data: data, encoding: .utf8) {
            return str
        }
        return fallback
    }

    /// Formats system instructions and plain-text turns for LanguageModelSession without Qwen ChatML tags.
    private func buildAppleInput(
        system: String?,
        turns: [[String: Any]],
        tools: [[String: Any]]?
    ) -> (system: String, prompt: String) {
        let systemInstruction = buildSystemInstruction(system: system, tools: tools)
        let recentTurns = Array(turns.suffix(6))
        if recentTurns.count == 1, ((recentTurns[0]["role"] as? String) ?? "user") == "user" {
            let single = ((recentTurns[0]["text"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return (systemInstruction, single.isEmpty ? "Hello" : single)
        }

        var parts: [String] = []
        for turn in recentTurns {
            let role = ((turn["role"] as? String) ?? "user").lowercased()
            let text = ((turn["text"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if role == "tool" {
                let callId = (turn["callId"] as? String) ?? ""
                let resultStr = formatJSON(turn["result"] ?? "", fallback: String(describing: turn["result"] ?? ""))
                let compact = resultStr.count > 1000 ? String(resultStr.prefix(1000)) + "..." : resultStr
                parts.append("Tool (\(callId)): \(compact)")
            } else if role == "assistant" || role == "model" {
                var assistantText = text
                if let toolCalls = turn["toolCalls"] as? [[String: Any]] {
                    for tc in toolCalls {
                        let name = (tc["name"] as? String) ?? ""
                        let argsStr = formatJSON(tc["args"] ?? [:], fallback: "{}")
                        let block = "<tool_call>\n{\"name\": \"\(name)\", \"arguments\": \(argsStr)}\n</tool_call>"
                        assistantText = assistantText.isEmpty ? block : "\(assistantText)\n\(block)"
                    }
                }
                if !assistantText.isEmpty {
                    parts.append("Assistant: \(assistantText)")
                }
            } else if !text.isEmpty {
                parts.append("User: \(text)")
            }
        }

        var prompt = parts.joined(separator: "\n\n")
        if prompt.isEmpty {
            prompt = "Hello"
        } else if prompt.count > 3000 {
            prompt = String(prompt.suffix(3000))
        }
        return (systemInstruction, prompt)
    }

    /// Builds LiteRT-LM native conversation inputs (system instruction, bounded prior history, and latest user prompt)
    /// so the model's own Jinja chat template (Qwen, Gemma, etc.) is applied cleanly.
    private func buildConversationInput(
        system: String?,
        turns: [[String: Any]],
        tools: [[String: Any]]?
    ) -> (systemInstruction: String, history: [Message], latestUserPrompt: String) {
        let systemInstruction = buildSystemInstruction(system: system, tools: tools)

        var formattedTurns: [(role: Role, text: String)] = []
        for turn in turns {
            let roleRaw = ((turn["role"] as? String) ?? "user").lowercased()
            let text = ((turn["text"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

            let role: Role
            let contentText: String
            if roleRaw == "tool" {
                let callId = (turn["callId"] as? String) ?? ""
                let result = turn["result"] ?? ""
                let resultStr = formatJSON(result, fallback: String(describing: result))
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                let compactResult = resultStr.count > 1200 ? String(resultStr.prefix(1200)) + "..." : resultStr
                role = .user
                contentText = "Tool (\(callId)): \(compactResult)"
            } else if roleRaw == "assistant" || roleRaw == "model" {
                var assistantText = text
                if let toolCalls = turn["toolCalls"] as? [[String: Any]] {
                    for tc in toolCalls {
                        let name = (tc["name"] as? String) ?? ""
                        let argsStr = formatJSON(tc["args"] ?? [:], fallback: "{}")
                        let block = "<tool_call>\n{\"name\": \"\(name)\", \"arguments\": \(argsStr)}\n</tool_call>"
                        assistantText = assistantText.isEmpty ? block : "\(assistantText)\n\(block)"
                    }
                }
                role = .model
                contentText = assistantText
            } else {
                role = .user
                contentText = text
            }

            guard !contentText.isEmpty else { continue }

            // Merge consecutive turns with the same role so strict templates (e.g. Gemma) stay alternating.
            if let last = formattedTurns.last, last.role == role {
                formattedTurns[formattedTurns.count - 1].text = "\(last.text)\n\n\(contentText)"
            } else {
                formattedTurns.append((role: role, text: contentText))
            }
        }

        let recentTurns = Array(formattedTurns.suffix(6))
        guard let lastTurn = recentTurns.last else {
            return (systemInstruction, [], "Hello")
        }

        let latestUserPrompt = lastTurn.text.isEmpty ? "Hello" : lastTurn.text
        let priorTurns = recentTurns.dropLast()

        // Trim prior history so total stays <= 3,000 chars, keeping the most recent turns.
        let maxHistoryChars = 3000
        var remainingChars = maxHistoryChars
        var reversedHistory: [Message] = []

        for turn in priorTurns.reversed() {
            guard remainingChars > 0 else { break }
            if turn.text.count <= remainingChars {
                reversedHistory.append(Message(turn.text, role: turn.role))
                remainingChars -= turn.text.count
            } else if remainingChars >= 120 {
                let clipped = String(turn.text.prefix(remainingChars - 3)) + "..."
                reversedHistory.append(Message(clipped, role: turn.role))
                remainingChars = 0
            } else {
                break
            }
        }

        var history = Array(reversedHistory.reversed())
        // Ensure initial history does not start with a model turn (required by Gemma chat templates).
        while history.first?.role == .model {
            history.removeFirst()
        }

        return (systemInstruction, history, latestUserPrompt)
    }

    private func parseToolCalls(_ text: String) -> (String, [[String: Any]]) {
        var cleanText = text
        var toolCalls: [[String: Any]] = []

        let pattern = "<tool_call>\\s*([\\s\\S]*?)\\s*</tool_call>"
        guard let regex = try? NSRegularExpression(pattern: pattern, options: []) else {
            return (cleanText, toolCalls)
        }

        let nsString = text as NSString
        let matches = regex.matches(in: text, options: [], range: NSRange(location: 0, length: nsString.length))

        var ordinal = 1
        for match in matches {
            if match.numberOfRanges > 1 {
                let jsonRange = match.range(at: 1)
                let jsonStr = nsString.substring(with: jsonRange).trimmingCharacters(in: .whitespacesAndNewlines)
                if let data = jsonStr.data(using: .utf8),
                   let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                    let name = (json["name"] as? String) ?? ""
                    let args = (json["arguments"] as? [String: Any]) ?? [:]
                    let id = (json["id"] as? String) ?? "call_\(ordinal)"
                    ordinal += 1
                    toolCalls.append([
                        "id": id,
                        "name": name,
                        "args": args
                    ])
                }
            }
        }

        if !toolCalls.isEmpty {
            cleanText = regex.stringByReplacingMatches(in: cleanText, options: [], range: NSRange(location: 0, length: nsString.length), withTemplate: "").trimmingCharacters(in: .whitespacesAndNewlines)
        }

        return (cleanText, toolCalls)
    }

    private static func serializeForJS(_ object: [String: Any]) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: object),
              let raw = String(data: data, encoding: .utf8) else {
            return nil
        }
        return raw
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }

    @MainActor
    private func dispatchToJS(event: [String: Any]) {
        guard let webView = self.webView,
              let jsonStr = ChatWorker.serializeForJS(event) else {
            return
        }

        let js = "window.__onyxStreamDispatcher && window.__onyxStreamDispatcher(\(jsonStr));"
        webView.evaluateJavaScript(js) { _, error in
            if let error = error {
                print("[OnyxChatBridge] JS eval error: \(error.localizedDescription)")
            }
        }
    }
}

/// Script message handler registered under "onyxChat" conforming to WKScriptMessageHandlerWithReply.
/// Bridges JavaScript Promise calls: window.webkit.messageHandlers.onyxChat.postMessage(msg).
public final class OnyxChatBridge: NSObject, WKScriptMessageHandlerWithReply {
    /// Handler registration name
    public static let handlerName = "onyxChat"

    private let worker: ChatWorker

    public init(modelStore: ModelStore = .shared) {
        self.worker = ChatWorker(modelStore: modelStore)
        super.init()
    }

    public func setWebView(_ webView: WKWebView) {
        Task {
            await worker.setWebView(webView)
        }
    }

    public func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @Sendable (Any?, String?) -> Void
    ) {
        guard let dict = message.body as? [String: Any],
              let op = dict["op"] as? String else {
            replyHandler(nil, "Invalid message format: expected JSON dictionary with 'op'")
            return
        }

        Task {
            do {
                let result: [String: Any]

                switch op {
                case "info":
                    result = try await worker.info()

                case "models_list":
                    let list = await worker.listModels()
                    result = ["models": list]

                case "chat_generate":
                    let model = dict["model"] as? String
                    let system = dict["system"] as? String
                    let turns = (dict["turns"] as? [[String: Any]]) ?? []
                    let tools = dict["tools"] as? [[String: Any]]
                    let temperature = dict["temperature"] as? Double
                    let maxTokens = dict["maxTokens"] as? Int
                    result = try await worker.generate(
                        model: model,
                        system: system,
                        turns: turns,
                        tools: tools,
                        temperature: temperature,
                        maxTokens: maxTokens
                    )

                case "chat_stream":
                    guard let streamId = dict["streamId"] as? String else {
                        throw BridgeError.invalidPayload("Expected 'streamId' string for 'chat_stream'")
                    }
                    let model = dict["model"] as? String
                    let system = dict["system"] as? String
                    let turns = (dict["turns"] as? [[String: Any]]) ?? []
                    let tools = dict["tools"] as? [[String: Any]]
                    let temperature = dict["temperature"] as? Double
                    let maxTokens = dict["maxTokens"] as? Int
                    result = try await worker.startStream(
                        streamId: streamId,
                        model: model,
                        system: system,
                        turns: turns,
                        tools: tools,
                        temperature: temperature,
                        maxTokens: maxTokens
                    )

                case "chat_abort":
                    guard let streamId = dict["streamId"] as? String else {
                        throw BridgeError.invalidPayload("Expected 'streamId' string for 'chat_abort'")
                    }
                    await worker.abortStream(streamId: streamId)
                    result = ["aborted": true, "streamId": streamId]

                default:
                    throw BridgeError.unknownOp("Unsupported op '\(op)'")
                }

                replyHandler(result, nil)
            } catch {
                let message: String
                if let bridgeErr = error as? BridgeError {
                    message = bridgeErr.errorDescription ?? error.localizedDescription
                } else {
                    message = "engine failed: \(error.localizedDescription)"
                }
                replyHandler(nil, message)
            }
        }
    }
}
