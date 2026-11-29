import Foundation

enum BrowserConfig {
    static let defaultURL = URL(string: "https://applewatch.598787.xyz")!
    static let overrideKey = "websiteOverride"

    static func httpsURL(_ text: String) -> URL? {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let candidate = value.contains("://") ? value : "https://\(value)"
        guard let parts = URLComponents(string: candidate),
              parts.scheme?.lowercased() == "https",
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil else { return nil }
        return parts.url
    }
}
