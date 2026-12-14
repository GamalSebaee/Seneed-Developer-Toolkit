import Foundation

enum OrderStatus: String, Codable {
    case pending, confirmed
    case shipped = "SHIPPED"
}

struct OrderDTO: Codable {
    let id: String
    let status: OrderStatus
    let totalAmount: Double
    let createdAt: Date
    let items: [OrderItemDTO]?
    var isLocal: Bool { id.hasPrefix("local-") }
}

struct OrderItemDTO: Codable {
    let productId: String
    let quantity: Int

    enum CodingKeys: String, CodingKey {
        case productId = "product_id"
        case quantity = "qty"
    }
}

struct CreateOrderRequest: Encodable {
    let customerId: String
    let items: [OrderItemDTO]
    let note: String?
}
