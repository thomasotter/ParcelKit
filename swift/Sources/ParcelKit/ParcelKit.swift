import Foundation
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

/// A carrier, shop or shipping platform.
public struct Brand: Decodable, Identifiable, Hashable, Sendable {
    public enum Kind: String, Decodable, Sendable { case carrier, shop, platform }
    public enum Variant: String, Sendable { case mark, symbol, mono }

    public struct Colors: Decodable, Hashable, Sendable {
        /// The brand colour, for dressing something in the brand.
        public let brand: String
        /// The tile's background, and the colour of the mark on it.
        public let tile: String?
        public let mark: String?
    }
    public struct TrackingPattern: Decodable, Hashable, Sendable {
        public let regex: String
        public let example: String
        /// Only digits of a common length: trust it only next to the carrier's name.
        public let weak: Bool?
        /// Its own tracking page, when it differs from the carrier's.
        public let url: String?
    }
    public struct Tracking: Decodable, Hashable, Sendable {
        public let patterns: [TrackingPattern]?
        public let url: String?
    }
    public struct Pickup: Decodable, Hashable, Sendable {
        public let name: String
        public let finder: String?
    }

    public let id: String
    public let name: String
    public let kind: [Kind]
    public let countries: [String]
    public let domains: [String]
    public let mail: [String]?
    public let aliases: [String]?
    public let group: String?
    public let parent: String?
    public let successor: String?
    public let colors: Colors?
    public let tracking: Tracking?
    public let pickup: Pickup?
    let files: [String: String]?

    public func has(_ variant: Variant) -> Bool { files?[variant.rawValue] != nil }
}

public enum ParcelKit {
    /// Every brand, in the order of the kit.
    public static let brands: [Brand] = {
        guard let url = Bundle.module.url(forResource: "brands", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([Brand].self, from: data)) ?? []
    }()
    private static let byID = Dictionary(uniqueKeysWithValues: brands.map { ($0.id, $0) })

    public static func brand(id: String) -> Brand? { byID[id] }

    /// The brand that sent a mail, from an address like "PostNL <noreply@mail.postnl.nl>" or a domain.
    public static func brand(forEmail address: String) -> Brand? {
        let trimmed = address.split(separator: ">").first.map(String.init) ?? address
        let host = trimmed.split(separator: "@").last.map { $0.trimmingCharacters(in: .whitespaces).lowercased() } ?? ""
        return brand(forHost: host, fields: [{ $0.mail ?? [] }, { $0.domains }])
    }

    /// The brand a link belongs to, such as a tracking link in a mail.
    public static func brand(forURL url: URL) -> Brand? {
        guard let host = url.host?.lowercased() else { return nil }
        return brand(forHost: host, fields: [{ $0.domains }, { $0.mail ?? [] }])
    }

    /// The brand whose domain is the host or a parent of it; the most specific match wins.
    private static func brand(forHost raw: String, fields: [(Brand) -> [String]]) -> Brand? {
        let host = raw.hasPrefix("www.") ? String(raw.dropFirst(4)) : raw
        var best: (brand: Brand, length: Int)?
        for b in brands {
            for f in fields {
                for d in f(b) where (host == d || host.hasSuffix("." + d)) && d.count > (best?.length ?? 0) {
                    best = (b, d.count)
                }
            }
        }
        return best?.brand
    }

    /// Tracking numbers in a text, optionally only for one carrier. A weak pattern only counts
    /// when the carrier is given or named in the text.
    public static func trackingNumbers(in text: String, for only: Brand? = nil) -> [(brand: Brand, code: String)] {
        let upper = text.uppercased()
        // Codes are letters and digits, some with a slash, dot or dash inside (Nacex: 0801/12345678).
        let tokens = matches(of: "[A-Z0-9][A-Z0-9./-]{6,40}[A-Z0-9]", in: upper)
        var found: [(brand: Brand, code: String)] = []
        for b in only.map({ [$0] }) ?? brands {
            for p in b.tracking?.patterns ?? [] {
                if p.weak == true, only == nil, !isNamed(b, in: text) { continue }
                guard let re = try? NSRegularExpression(pattern: p.regex) else { continue }
                for code in tokens where re.firstMatch(in: code, range: NSRange(code.startIndex..., in: code)) != nil
                    && !found.contains(where: { $0.code == code }) {
                    found.append((b, code))
                }
            }
        }
        return found
    }

    /// The public tracking page for a parcel, or nil when the carrier needs a postcode you didn't give.
    public static func trackingURL(for brand: Brand, code: String, postcode: String? = nil, country: String? = nil) -> URL? {
        let upper = code.uppercased()
        let own = brand.tracking?.patterns?.first { p in
            p.url != nil && (try? NSRegularExpression(pattern: p.regex))?.firstMatch(in: upper, range: NSRange(upper.startIndex..., in: upper)) != nil
        }?.url
        guard var t = own ?? brand.tracking?.url else { return nil }
        if t.contains("{postcode}"), (postcode ?? "").isEmpty { return nil }
        let enc = { (s: String) in s.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? s }
        t = t.replacingOccurrences(of: "{code}", with: enc(code))
            .replacingOccurrences(of: "{postcode}", with: enc((postcode ?? "").replacingOccurrences(of: " ", with: "")))
            .replacingOccurrences(of: "{country}", with: enc((country ?? "").uppercased()))
        return URL(string: t)
    }

    private static func matches(of pattern: String, in text: String) -> [String] {
        guard let re = try? NSRegularExpression(pattern: pattern) else { return [] }
        return re.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap { Range($0.range, in: text).map { String(text[$0]) } }
    }

    private static func isNamed(_ b: Brand, in text: String) -> Bool {
        ([b.name] + (b.aliases ?? [])).contains { name in
            let pattern = "(^|[^\\p{L}])" + NSRegularExpression.escapedPattern(for: name) + "([^\\p{L}]|$)"
            return (try? NSRegularExpression(pattern: pattern, options: .caseInsensitive))?
                .firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
        }
    }
}

#if canImport(UIKit)
extension Brand {
    /// The 64pt tile, symbol or mono mark (render mono as a template to tint it). The symbol falls back to the tile.
    public func image(_ variant: Variant = .mark) -> UIImage? {
        let v = variant == .symbol && !has(.symbol) ? .mark : variant
        let image = UIImage(named: "\(v.rawValue)-\(id)", in: .module, compatibleWith: nil)
        return v == .mono ? image?.withRenderingMode(.alwaysTemplate) : image
    }
}
#elseif canImport(AppKit)
extension Brand {
    /// The 64pt tile, symbol or mono mark. The symbol falls back to the tile.
    public func image(_ variant: Variant = .mark) -> NSImage? {
        let v = variant == .symbol && !has(.symbol) ? .mark : variant
        return Bundle.module.image(forResource: "\(v.rawValue)-\(id)")
    }
}
#endif
