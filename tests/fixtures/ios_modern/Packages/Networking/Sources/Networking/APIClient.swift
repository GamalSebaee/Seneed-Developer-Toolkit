import Foundation

public struct Endpoint<Response: Decodable> {
    let method: HTTPMethod
    let path: String
    var query: [URLQueryItem] = []
    var body: (any Encodable)?
}

public actor APIClient {
    private let baseURL = URL(string: "https://api.acme.test/v2")!

    func send<T: Decodable>(_ endpoint: Endpoint<T>) async throws -> T {
        var request = URLRequest(url: baseURL.appending(path: endpoint.path))
        request.httpMethod = endpoint.method.rawValue
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, _) = try await URLSession.shared.data(for: request)
        return try JSONDecoder().decode(T.self, from: data)
    }

    func get<T: Decodable>(_ path: String, query: [String: String] = [:]) async throws -> T {
        try await send(Endpoint(method: .get, path: path))
    }

    func post<T: Decodable, B: Encodable>(_ path: String, body: B) async throws -> T {
        try await send(Endpoint(method: .post, path: path, body: body))
    }
}
