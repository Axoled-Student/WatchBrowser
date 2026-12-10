import Foundation

enum BrowserConfig {
    static let defaultURL = URL(string: "https://applewatch.598787.xyz")!
    static let overrideKey = "websiteOverride"

    static func httpsURL(_ text: String) -> URL? {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { return nil }
        let candidate: String
        if value.contains("://") {
            candidate = value
        } else {
            let hostPart = value.split(separator: "/").first.map(String.init) ?? value
            let bareHost = hostPart.split(separator: ":").first.map(String.init) ?? hostPart
            candidate = (isLocalHost(bareHost) ? "http://" : "https://") + value
        }
        guard let parts = URLComponents(string: candidate),
              let scheme = parts.scheme?.lowercased(),
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil else { return nil }
        if scheme == "https" {
            return parts.url
        }
        if scheme == "http", isLocalHost(host) {
            return parts.url
        }
        return nil
    }

    static func isLocalHost(_ rawHost: String) -> Bool {
        let host = rawHost.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        if host == "localhost" || host == "127.0.0.1" || host == "::1" || host.hasSuffix(".local") {
            return true
        }
        let octets = host.split(separator: ".").compactMap { Int($0) }
        guard octets.count == 4, octets.allSatisfy({ (0...255).contains($0) }) else { return false }
        if octets[0] == 10 { return true }
        if octets[0] == 127 { return true }
        if octets[0] == 192 && octets[1] == 168 { return true }
        if octets[0] == 172 && (16...31).contains(octets[1]) { return true }
        if octets[0] == 100 && (64...127).contains(octets[1]) { return true }
        return false
    }
}
