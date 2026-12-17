import CryptoKit
import Foundation

enum WidgetClient {
    static let widgetServerKey = "widgetServerOverride"
    private static let maxImageBytes = 256 * 1024
    private static let maxImagesPerRender = 4

    static let fallbackCatalog: [WidgetDescriptor] = [
        WidgetDescriptor(
            id: "bus-eta",
            name: "公車到站",
            description: "顯示單一站牌即時到站倒數。",
            families: ["accessoryCircular", "accessoryCorner", "accessoryRectangular", "accessoryInline"],
            configParams: nil
        ),
        WidgetDescriptor(
            id: "next-departure",
            name: "下一班公車",
            description: "同時追蹤兩條常用路線的下一班到站倒數。",
            families: ["accessoryRectangular", "accessoryCircular", "accessoryCorner", "accessoryInline"],
            configParams: nil
        ),
        WidgetDescriptor(
            id: "server-status",
            name: "伺服器狀態",
            description: "示範互動按鈕、開關與即時倒數。",
            families: ["accessoryRectangular", "accessoryCircular", "accessoryCorner", "accessoryInline"],
            configParams: nil
        )
    ]

    private static var session: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 12
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: config)
    }()

    static func resolveBaseURL(override: String? = nil) -> URL {
        if let override, let parsed = BrowserConfig.httpsURL(override) {
            return parsed
        }
        if let savedWidget = UserDefaults.standard.string(forKey: widgetServerKey),
           let parsed = BrowserConfig.httpsURL(savedWidget) {
            return parsed
        }
        if let savedSite = UserDefaults.standard.string(forKey: BrowserConfig.overrideKey),
           let parsed = BrowserConfig.httpsURL(savedSite) {
            return parsed
        }
        return BrowserConfig.defaultURL
    }

    static func parseParamsQuery(_ raw: String?) -> [String: String] {
        guard let raw else { return [:] }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [:] }
        if trimmed.hasPrefix("{"), let data = trimmed.data(using: .utf8),
           let dict = try? JSONDecoder().decode([String: String].self, from: data) {
            return dict
        }
        var result: [String: String] = [:]
        for pair in trimmed.split(separator: "&") {
            let parts = pair.split(separator: "=", maxSplits: 1)
            guard let rawKey = parts.first else { continue }
            let key = String(rawKey).removingPercentEncoding ?? String(rawKey)
            let value = parts.count > 1 ? (String(parts[1]).removingPercentEncoding ?? String(parts[1])) : ""
            if !key.isEmpty { result[key] = value }
        }
        return result
    }

    static func fetchCatalog(baseURL: URL) async -> [WidgetDescriptor] {
        guard let endpoint = URL(string: "/api/widgets/v1/catalog", relativeTo: baseURL)?.absoluteURL else {
            return loadCachedCatalog() ?? fallbackCatalog
        }
        do {
            let (data, response) = try await session.data(from: endpoint)
            if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) {
                let decoded = try WidgetDateCodec.makeDecoder().decode(WidgetCatalogResponse.self, from: data)
                if !decoded.widgets.isEmpty {
                    saveCache(data: data, name: "catalog.json")
                    return decoded.widgets
                }
            }
        } catch {
            // Fall through to cached or default catalog
        }
        return loadCachedCatalog() ?? fallbackCatalog
    }

    static func fetchRender(
        baseURL: URL,
        widgetId: String,
        family: String,
        params: [String: String] = [:]
    ) async -> (response: WidgetRenderResponse, images: [String: Data], isStale: Bool)? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else {
            return nil
        }
        components.path = "/api/widgets/v1/render"
        var queryItems = [
            URLQueryItem(name: "id", value: widgetId),
            URLQueryItem(name: "family", value: family)
        ]
        for key in params.keys.sorted() {
            if let value = params[key], !value.isEmpty {
                queryItems.append(URLQueryItem(name: key, value: value))
            }
        }
        components.queryItems = queryItems
        guard let endpoint = components.url else { return nil }
        let cacheKey = "render_\(stableHash(endpoint.absoluteString)).json"

        do {
            let (data, response) = try await session.data(from: endpoint)
            if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) {
                let decoded = try WidgetDateCodec.makeDecoder().decode(WidgetRenderResponse.self, from: data)
                if !decoded.entries.isEmpty {
                    saveCache(data: data, name: cacheKey)
                    let images = await prefetchImages(for: decoded, baseURL: baseURL)
                    return (decoded, images, false)
                }
            }
        } catch {
            // Fall through to disk cache
        }

        if let cachedData = loadCache(name: cacheKey),
           let cached = try? WidgetDateCodec.makeDecoder().decode(WidgetRenderResponse.self, from: cachedData),
           !cached.entries.isEmpty {
            let images = loadCachedImages(for: cached)
            return (cached, images, true)
        }
        return nil
    }

    @discardableResult
    static func sendAction(
        baseURL: URL,
        widgetId: String,
        action: String,
        params: [String: String]? = nil
    ) async -> Bool {
        guard let endpoint = URL(string: "/api/widgets/v1/action", relativeTo: baseURL)?.absoluteURL else {
            return false
        }
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body = WidgetActionRequest(widgetId: widgetId, action: action, params: params)
        guard let encoded = try? JSONEncoder().encode(body) else { return false }
        request.httpBody = encoded
        do {
            let (_, response) = try await session.data(for: request)
            if let http = response as? HTTPURLResponse {
                return (200..<300).contains(http.statusCode)
            }
        } catch {
            return false
        }
        return false
    }

    private static func prefetchImages(for render: WidgetRenderResponse, baseURL: URL) async -> [String: Data] {
        var urls = Set<String>()
        for entry in render.entries {
            entry.view.collectImageURLs(into: &urls, limit: maxImagesPerRender)
        }
        guard !urls.isEmpty else { return [:] }
        var images: [String: Data] = [:]
        for raw in urls.prefix(maxImagesPerRender) {
            let cacheName = "img_\(stableHash(raw)).bin"
            guard let target = URL(string: raw, relativeTo: baseURL)?.absoluteURL,
                  let scheme = target.scheme?.lowercased(),
                  scheme == "https" || (scheme == "http" && BrowserConfig.isLocalHost(target.host ?? "")) else {
                continue
            }
            do {
                let (bytes, response) = try await session.bytes(from: target)
                guard let http = response as? HTTPURLResponse,
                      (200..<300).contains(http.statusCode) else {
                    continue
                }
                if response.expectedContentLength > Int64(maxImageBytes) {
                    continue
                }
                var data = Data()
                if response.expectedContentLength > 0 {
                    data.reserveCapacity(Int(response.expectedContentLength))
                }
                var exceeded = false
                for try await byte in bytes {
                    data.append(byte)
                    if data.count > maxImageBytes {
                        exceeded = true
                        break
                    }
                }
                if !exceeded {
                    saveCache(data: data, name: cacheName)
                    images[raw] = data
                }
            } catch {
                if let cached = loadCache(name: cacheName) {
                    images[raw] = cached
                }
            }
        }
        return images
    }

    private static func loadCachedImages(for render: WidgetRenderResponse) -> [String: Data] {
        var urls = Set<String>()
        for entry in render.entries {
            entry.view.collectImageURLs(into: &urls, limit: maxImagesPerRender)
        }
        var images: [String: Data] = [:]
        for raw in urls {
            if let data = loadCache(name: "img_\(stableHash(raw)).bin") {
                images[raw] = data
            }
        }
        return images
    }

    static func loadCachedCatalog() -> [WidgetDescriptor]? {
        guard let data = loadCache(name: "catalog.json"),
              let decoded = try? WidgetDateCodec.makeDecoder().decode(WidgetCatalogResponse.self, from: data),
              !decoded.widgets.isEmpty else {
            return nil
        }
        return decoded.widgets
    }

    private static func cacheDirectory() -> URL? {
        guard let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return nil
        }
        let dir = base.appendingPathComponent("WatchBrowserWidgets", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private static func saveCache(data: Data, name: String) {
        guard let dir = cacheDirectory() else { return }
        try? data.write(to: dir.appendingPathComponent(name), options: .atomic)
    }

    private static func loadCache(name: String) -> Data? {
        guard let dir = cacheDirectory() else { return nil }
        return try? Data(contentsOf: dir.appendingPathComponent(name))
    }

    private static func stableHash(_ input: String) -> String {
        let digest = SHA256.hash(data: Data(input.utf8))
        return digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}
