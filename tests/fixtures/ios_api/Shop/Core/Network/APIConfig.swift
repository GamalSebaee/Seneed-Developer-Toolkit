import Foundation

enum APIConfig {
    static let baseURL = URL(string: "https://api.acme.test")!
    static let ordersPath = "/api/v1/orders"
}

extension JSONDecoder {
    static let api: JSONDecoder = {
        let d = JSONDecoder()
        d.keyDecodingStrategy = .convertFromSnakeCase
        return d
    }()
}
