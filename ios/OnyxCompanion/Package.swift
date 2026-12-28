// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "OnyxCompanion",
    platforms: [
        .iOS("27.3"),
    ],
    products: [
        .library(
            name: "OnyxCompanion",
            targets: ["OnyxCompanion"]
        ),
    ],
    dependencies: [
        .package(url: "https://github.com/google-ai-edge/LiteRT-LM", exact: "0.21.0"),
    ],
    targets: [
        .target(
            name: "OnyxCompanion",
            dependencies: [
                .product(name: "LiteRTLM", package: "LiteRT-LM"),
            ],
            path: ".",
            // Exclude OnyxWidget/ and Resources/ so xtool builds only the main app target.
            // SwiftPM still picks up string catalogs under path "." as resources, and xtool has no
            // working xcstringstool, so they are excluded here; the Xcode CI build (project.yml) keeps them.
            exclude: ["Resources/Assets.xcassets", "Resources/AppShortcuts.xcstrings", "Resources/Localizable.xcstrings"],
            sources: ["Sources", "Shared"]
        ),
    ],
    swiftLanguageModes: [.v5]
)
