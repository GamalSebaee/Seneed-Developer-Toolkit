import SwiftUI
import Networking

public struct OrderListView: View {
    @State private var model = OrderListModel()
    @Environment(Router.self) private var router
    @State private var showsFilter = false

    public init() {}

    public var body: some View {
        List(model.orders) { order in
            NavigationLink(value: Route.order(id: order.id)) { OrderRow(order: order) }
        }
        .navigationTitle("Orders")
        .toolbar { Button("Settings") { router.open(.settings) } }
        .sheet(isPresented: $showsFilter) { FilterView() }
        .task { await model.load() }
    }
}

struct OrderRow: View {
    let order: OrderDTO
    var body: some View { Text(order.id).foregroundStyle(.brand).font(.heading) }
}

struct FilterView: View { var body: some View { Text("Filter") } }

struct OrderDetailView: View {
    let id: String
    var body: some View { Text("Order details").navigationTitle("Order") }
}

#Preview { OrderListView() }
