import Foundation

final class OrdersService {
    private let session: URLSession = .shared
    private let auth: AuthorizedSession
    init(auth: AuthorizedSession) { self.auth = auth }

    func fetchOrders(page: Int) async throws -> [OrderDTO] {
        var components = URLComponents(url: APIConfig.baseURL.appendingPathComponent(APIConfig.ordersPath), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "page", value: String(page))]
        var request = URLRequest(url: APIConfig.baseURL.appendingPathComponent(APIConfig.ordersPath))
        auth.authorize(&request)
        let (data, _) = try await session.data(for: request)
        return try JSONDecoder.api.decode([OrderDTO].self, from: data)
    }

    func order(id: String) async throws -> OrderDTO {
        var request = URLRequest(url: URL(string: "\(APIConfig.baseURL)/api/v1/orders/\(id)")!)
        auth.authorize(&request)
        let (data, _) = try await session.data(for: request)
        return try JSONDecoder.api.decode(OrderDTO.self, from: data)
    }

    // func legacy() { URLRequest(url: URL(string: "/api/v0/orders")!) } must not be extracted
    func createOrder(_ body: CreateOrderRequest) async throws -> OrderDTO {
        var request = URLRequest(url: APIConfig.baseURL.appendingPathComponent(APIConfig.ordersPath))
        request.httpMethod = "POST"
        request.httpBody = try JSONEncoder().encode(body)
        auth.authorize(&request)
        let (data, _) = try await session.data(for: request)
        return try JSONDecoder.api.decode(OrderDTO.self, from: data)
    }
}
