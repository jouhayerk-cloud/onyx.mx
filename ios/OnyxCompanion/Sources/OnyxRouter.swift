import Foundation

/// Central main-actor router that hands Siri / deep-link routes to the hosted web app.
@MainActor
public final class OnyxRouter {
    public static let shared = OnyxRouter()

    public enum Route: Equatable, Sendable {
        case item(id: String)
        case view(name: String)
        case crate(id: String)

        public var payload: [String: String] {
            switch self {
            case .item(let id):
                return ["type": "item", "id": id]
            case .view(let name):
                return ["type": "view", "id": name]
            case .crate(let id):
                return ["type": "crate", "id": id]
            }
        }
    }

    public private(set) var pendingRoute: Route?
    public var onRoute: ((Route) -> Void)?

    private init() {}

    public func open(_ route: Route) {
        pendingRoute = route
        onRoute?(route)
    }

    public func consumePendingRoute() -> Route? {
        defer { pendingRoute = nil }
        return pendingRoute
    }
}
