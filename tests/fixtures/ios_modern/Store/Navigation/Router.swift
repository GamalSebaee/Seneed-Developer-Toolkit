import Observation

enum Route: Hashable {
    case order(id: String)
    case settings
}

@MainActor
@Observable
final class Router {
    var path: [Route] = []
    func open(_ route: Route) { path.append(route) }
}
