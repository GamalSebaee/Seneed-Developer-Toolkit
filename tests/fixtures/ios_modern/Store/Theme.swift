import SwiftUI

extension ShapeStyle where Self == Color {
    static var brand: Color { Color(red: 0.4, green: 0.31, blue: 0.64) }
}

extension Font {
    static let heading = Font.system(.title2, design: .rounded, weight: .bold)
}

extension Color {
    static let danger = Color(.sRGB, red: 0.7, green: 0.15, blue: 0.12, opacity: 1)
}
