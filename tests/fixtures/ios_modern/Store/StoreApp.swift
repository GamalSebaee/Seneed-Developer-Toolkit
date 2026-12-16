import SwiftUI
import SwiftData
import OrdersFeature

@main
struct StoreApp: App {
    @State private var router = Router()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(router)
        }
        .modelContainer(for: CachedOrder.self)
    }
}

struct RootView: View {
    @Environment(Router.self) private var router

    var body: some View {
        @Bindable var router = router
        TabView {
            Tab("Orders", systemImage: "bag") {
                NavigationStack(path: $router.path) {
                    OrderListView()
                        .navigationDestination(for: Route.self) { route in
                            switch route {
                            case .order(let id): OrderDetailView(id: id)
                            case .settings: SettingsView()
                            }
                        }
                }
            }
            Tab("Cart", systemImage: "cart") { CartView() }
        }
    }
}
