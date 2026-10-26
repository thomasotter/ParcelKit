import XCTest
@testable import ParcelKit

final class ParcelKitTests: XCTestCase {
    func testLoadsBrands() {
        XCTAssertGreaterThan(ParcelKit.brands.count, 300)
        XCTAssertEqual(ParcelKit.brand(id: "postnl")?.name, "PostNL")
    }

    func testRecognisesSenders() {
        XCTAssertEqual(ParcelKit.brand(forEmail: "PostNL <noreply@mail.postnl.nl>")?.id, "postnl")
        XCTAssertEqual(ParcelKit.brand(forEmail: "orders@zalando.nl")?.id, "zalando")
        XCTAssertNil(ParcelKit.brand(forEmail: "someone@example.com"))
    }

    func testFindsEveryTrackingExample() {
        for b in ParcelKit.brands {
            for p in b.tracking?.patterns ?? [] {
                let found = ParcelKit.trackingNumbers(in: "\(b.name): \(p.example)", for: b)
                XCTAssertTrue(found.contains { $0.code == p.example }, "\(b.id) misses \(p.example)")
            }
        }
    }

    func testHasImages() throws {
        #if canImport(UIKit) || canImport(AppKit)
        let postnl = try XCTUnwrap(ParcelKit.brand(id: "postnl"))
        XCTAssertNotNil(postnl.image(.mark))
        XCTAssertNotNil(postnl.image(.symbol))
        #endif
    }
}
