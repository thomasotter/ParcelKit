// swift-tools-version:5.9
// ParcelKit for iOS and macOS: carriers, shops and shipping platforms with their tiles, how to
// recognise them in a mail and how to follow a parcel. Built from index.json by scripts/package.mjs.
import PackageDescription

let package = Package(
    name: "ParcelKit",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [.library(name: "ParcelKit", targets: ["ParcelKit"])],
    targets: [
        .target(name: "ParcelKit", path: "swift/Sources/ParcelKit", resources: [.process("Resources")]),
        .testTarget(name: "ParcelKitTests", dependencies: ["ParcelKit"], path: "swift/Tests/ParcelKitTests"),
    ]
)
