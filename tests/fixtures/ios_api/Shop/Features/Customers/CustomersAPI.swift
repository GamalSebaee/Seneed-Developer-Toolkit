import Alamofire
import Foundation

struct CustomerDTO: Decodable {
    let id: String
    let fullName: String
    let email: String?
}

final class CustomersAPI {
    private let baseURL = "https://api.acme.test"

    func customers(search: String?) async throws -> [CustomerDTO] {
        try await AF.request("\(baseURL)/api/v1/customers", method: .get, parameters: ["search": search ?? ""])
            .validate()
            .serializingDecodable([CustomerDTO].self)
            .value
    }

    func deactivate(id: String) async throws {
        _ = try await AF.request("\(baseURL)/api/v1/customers/\(id)/deactivate", method: .post).validate().serializingData().value
    }
}
