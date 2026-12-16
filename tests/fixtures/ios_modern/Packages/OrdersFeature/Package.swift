// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "OrdersFeature",
    platforms: [.iOS(.v18)],
    products: [.library(name: "OrdersFeature", targets: ["OrdersFeature"])],
    dependencies: [
        .package(url: "https://github.com/pointfreeco/swift-composable-architecture", from: "1.20.0"),
        .package(url: "https://github.com/kean/Nuke.git", from: "12.8.0"),
        .package(path: "../Networking"),
    ],
    targets: [.target(name: "OrdersFeature", dependencies: ["Networking"]), .testTarget(name: "OrdersFeatureTests", dependencies: ["OrdersFeature"])]
)
