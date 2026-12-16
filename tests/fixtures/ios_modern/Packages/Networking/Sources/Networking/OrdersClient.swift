import Foundation

public struct OrdersClient: Sendable {
    let api = APIClient()

    public func orders(page: Int) async throws -> [OrderDTO] {
        try await api.get("/orders", query: ["page": "\(page)"])
    }

    public func create(_ order: NewOrder) async throws -> OrderDTO {
        try await api.post("/orders", body: order)
    }

    public func cancel(id: String) async throws -> OrderDTO {
        try await api.send(.cancelOrder(id: id))
    }

    func cached(_ store: [String: OrderDTO]) -> OrderDTO? { store["/not/an/endpoint"] }
}

extension Endpoint where Response == OrderDTO {
    static func cancelOrder(id: String) -> Self {
        Endpoint(method: .post, path: "/orders/\(id)/cancel")
    }
}

public struct OrderDTO: Codable, Identifiable, Sendable {
    public let id: String
    let totalAmount: Double
    enum CodingKeys: String, CodingKey { case id, totalAmount = "total_amount" }
}

public struct NewOrder: Encodable, Sendable { let sku: String }
