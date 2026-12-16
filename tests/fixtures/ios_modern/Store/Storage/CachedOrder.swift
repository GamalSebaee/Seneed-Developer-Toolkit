import SwiftData

@Model
final class CachedOrder {
    @Attribute(.unique) var id: String
    init(id: String) { self.id = id }
}
