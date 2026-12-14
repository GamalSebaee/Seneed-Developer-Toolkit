import Foundation

final class AuthorizedSession {
    private let tokenProvider: () -> String?
    init(tokenProvider: @escaping () -> String?) { self.tokenProvider = tokenProvider }

    func authorize(_ request: inout URLRequest) {
        guard let token = tokenProvider() else { return }
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    }
}
