import Observation
import Networking

@MainActor
@Observable
final class OrderListModel {
    var orders: [OrderDTO] = []
    private let client = OrdersClient()

    func load() async { orders = (try? await client.orders(page: 1)) ?? [] }
}
