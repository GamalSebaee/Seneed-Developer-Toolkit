import SwiftUI

struct OrdersView: View {
    @State private var showFilter = false

    var body: some View {
        NavigationStack {
            List(orders) { order in
                NavigationLink {
                    OrderDetailsView(order: order)
                } label: {
                    OrderRow(order: order)
                }
            }
            .navigationTitle("My orders")
            .sheet(isPresented: $showFilter) { FilterView() }
        }
    }
}

struct OrderRow: View {
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "bag")
            Text("Order").font(.heading).foregroundColor(.brand)
            Text("Late").foregroundColor(Color(red: 0.2, green: 0.4, blue: 0.6)).font(.system(size: 12, weight: .bold))
        }
        .padding(.horizontal, 16)
        .cornerRadius(12)
    }
}

struct OrderDetailsView: View {
    var body: some View {
        Text("Details").foregroundColor(.red)
    }
}

struct FilterView: View {
    var body: some View { Toggle("Late only", isOn: .constant(true)) }
}
