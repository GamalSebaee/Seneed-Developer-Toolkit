import SwiftUI

extension Color {
    static let brand = Color("Brand")
    static let danger = Color(red: 211/255, green: 47/255, blue: 47/255)
}

extension Font {
    static let heading = Font.custom("Cairo", size: 24)
}

enum Spacing {
    static let paddingMedium: CGFloat = 16
}
