// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "OnyxCompanion",
    platforms: [
        .iOS(.v17),
    ],
    products: [
        .library(
            name: "OnyxCompanion",
            targets: ["OnyxCompanion"]
        ),
    ],
    dependencies: [
        .package(url: "https://github.com/google-ai-edge/LiteRT-LM", exact: "0.18.0"),
    ],
    targets: [
        .target(
            name: "OnyxCompanion",
            dependencies: [
                .product(name: "LiteRTLM", package: "LiteRT-LM"),
            ],
            path: ".",
            // Exclude OnyxWidget/ and Resources/ so xtool builds only the main app target.
            sources: ["Sources", "Shared"]
        ),
    ],
    swiftLanguageModes: [.v5]
)
