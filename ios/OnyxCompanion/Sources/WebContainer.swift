import SwiftUI
import WebKit

/// Wraps WKWebView to host the Onyx PWA with the native LiteRT-LM embedding bridge.
public struct WebContainer: UIViewRepresentable {
    /// Canonical web application URL.
    public static let appURL = URL(string: "https://jouhayerk-cloud.github.io/onyx.mx/")!

    private let modelStore: ModelStore

    public init(modelStore: ModelStore = .shared) {
        self.modelStore = modelStore
    }

    public func makeCoordinator() -> Coordinator {
        Coordinator(modelStore: modelStore)
    }

    public func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()

        // Persist localStorage, cookies, and indexedDB across app sessions
        configuration.websiteDataStore = .default()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.setURLSchemeHandler(OnyxLocalMediaStore.shared, forURLScheme: OnyxLocalMediaStore.scheme)

        // Register script message handlers with reply for asynchronous Promise resolution
        configuration.userContentController.addScriptMessageHandler(
            context.coordinator.embedBridge,
            contentWorld: .page,
            name: "onyxEmbed"
        )

        configuration.userContentController.addScriptMessageHandler(
            context.coordinator.chatBridge,
            contentWorld: .page,
            name: "onyxChat"
        )

        configuration.userContentController.addScriptMessageHandler(
            context.coordinator.widgetBridge,
            contentWorld: .page,
            name: "onyxWidget"
        )

        configuration.userContentController.addScriptMessageHandler(
            context.coordinator.siriBridge,
            contentWorld: .page,
            name: "onyxSiri"
        )

        configuration.userContentController.addScriptMessageHandler(
            context.coordinator.scannerBridge,
            contentWorld: .page,
            name: "onyxScan"
        )

        configuration.userContentController.addScriptMessageHandler(
            context.coordinator.cameraBridge,
            contentWorld: .page,
            name: "onyxCamera"
        )

        configuration.userContentController.addScriptMessageHandler(
            context.coordinator.bleBridge,
            contentWorld: .page,
            name: OnyxBleBridge.handlerName
        )

        configuration.userContentController.addScriptMessageHandler(
            context.coordinator.arBridge,
            contentWorld: .page,
            name: OnyxARBridge.handlerName
        )

        configuration.userContentController.add(
            context.coordinator.chromeBridge,
            contentWorld: .page,
            name: "onyxChrome"
        )

        // Private API for CSS -apple-visual-effect (real Liquid Glass): fine sideloaded, not App Store; without it the web CSS glass stays.
        if configuration.preferences.responds(to: NSSelectorFromString("_setUseSystemAppearance:")) {
            configuration.preferences.setValue(true, forKey: "useSystemAppearance")
        }

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        context.coordinator.attach(webView: webView)

        #if DEBUG
        if #available(iOS 16.4, *) {
            webView.isInspectable = true
        }
        #endif

        let request = URLRequest(url: Self.appURL)
        webView.load(request)

        return webView
    }

    public func updateUIView(_ uiView: WKWebView, context: Context) {
        // No dynamic view updates required
    }

    public final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let embedBridge: OnyxEmbedBridge
        let chatBridge: OnyxChatBridge
        let widgetBridge = OnyxWidgetBridge()
        let siriBridge = OnyxSiriBridge()
        let scannerBridge = OnyxScannerBridge()
        let cameraBridge = OnyxCameraBridge()
        let bleBridge = OnyxBleBridge()
        let arBridge = OnyxARBridge()
        let chromeBridge = OnyxChromeBridge()
        @MainActor private weak var webView: WKWebView?
        @MainActor private var isPageLoaded = false

        init(modelStore: ModelStore) {
            self.embedBridge = OnyxEmbedBridge(modelStore: modelStore)
            self.chatBridge = OnyxChatBridge(modelStore: modelStore)
            super.init()
        }

        @MainActor
        func attach(webView: WKWebView) {
            self.webView = webView
            chatBridge.setWebView(webView)
            OnyxHardwareHub.shared.attach(webView: webView)
            OnyxRouter.shared.onRoute = { [weak self] route in
                self?.deliverIfReady(route)
            }
        }

        public func webView(
            _ webView: WKWebView,
            requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo,
            type: WKMediaCaptureType,
            decisionHandler: @escaping (WKPermissionDecision) -> Void
        ) {
            if origin.host == WebContainer.appURL.host {
                decisionHandler(.grant)
            } else {
                decisionHandler(.prompt)
            }
        }

        public func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            Task { @MainActor [weak self] in
                self?.isPageLoaded = false
                // a reload skips the web cleanup that shows the trigger again
                OnyxHardwareHub.shared.isCameraTriggerVisible = true
            }
        }

        public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            Task { @MainActor [weak self, weak webView] in
                guard let self, let webView else { return }
                self.isPageLoaded = true
                OnyxHardwareHub.shared.markInitialPageLoaded()
                if let route = OnyxRouter.shared.consumePendingRoute() {
                    self.evaluateRoute(route, in: webView)
                }
            }
        }

        public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            Task { @MainActor in
                OnyxHardwareHub.shared.markInitialPageLoaded()
            }
        }

        public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            Task { @MainActor in
                OnyxHardwareHub.shared.markInitialPageLoaded()
            }
        }

        @MainActor
        private func deliverIfReady(_ route: OnyxRouter.Route) {
            guard isPageLoaded, let webView else { return }
            _ = OnyxRouter.shared.consumePendingRoute()
            evaluateRoute(route, in: webView)
        }

        @MainActor
        private func evaluateRoute(_ route: OnyxRouter.Route, in webView: WKWebView) {
            guard let data = try? JSONSerialization.data(withJSONObject: route.payload),
                  let json = String(data: data, encoding: .utf8) else {
                return
            }
            // Park the route for a cold launch: the web handler is installed after React mounts and claims it then.
            let js = "window.__onyxPendingRoute=\(json); window.onyxNavigate && window.onyxNavigate(\(json));"
            webView.evaluateJavaScript(js) { _, error in
                if let error = error {
                    print("[OnyxRouter] JS eval error: \(error.localizedDescription)")
                }
            }
        }
    }
}
