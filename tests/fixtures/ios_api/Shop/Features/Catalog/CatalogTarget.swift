import Foundation
import Moya

enum CatalogTarget {
    case products(page: Int)
    case product(id: String)
    case updateStock(id: String, quantity: Int)
}

extension CatalogTarget: TargetType {
    var baseURL: URL { URL(string: "https://catalog.acme.test")! }

    var path: String {
        switch self {
        case .products:
            return "/api/v1/products"
        case .product(let id):
            return "/api/v1/products/\(id)"
        case .updateStock(id: let id, quantity: _):
            return "/api/v1/products/\(id)/stock"
        }
    }

    var method: Moya.Method {
        switch self {
        case .updateStock: return .put
        default: return .get
        }
    }

    var task: Task { .requestPlain }
    var headers: [String: String]? { nil }
}
