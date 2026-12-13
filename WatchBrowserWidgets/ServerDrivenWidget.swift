import SwiftUI
import WidgetKit

struct ServerWidgetEntry: TimelineEntry {
    let date: Date
    let relevance: TimelineEntryRelevance?
    let view: WidgetNode
    let deepLink: URL?
    let containerBackground: String?
    let widgetId: String
    let serverURL: String?
    let images: [String: Data]
}

struct ServerWidgetProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> ServerWidgetEntry {
        Self.fallbackEntry(
            widgetId: "bus-eta",
            family: context.family,
            title: "WatchBrowser",
            subtitle: "載入小工具中…",
            serverURL: nil
        )
    }

    func snapshot(for configuration: ServerWidgetConfigIntent, in context: Context) async -> ServerWidgetEntry {
        let widgetId = configuration.widget?.id ?? "bus-eta"
        if context.isPreview {
            return Self.fallbackEntry(
                widgetId: widgetId,
                family: context.family,
                title: configuration.widget?.name ?? "公車到站",
                subtitle: "3分 · 伺服器小工具",
                serverURL: configuration.serverURL
            )
        }
        let baseURL = WidgetClient.resolveBaseURL(override: configuration.serverURL)
        let params = WidgetClient.parseParamsQuery(configuration.paramsQuery)
        if let result = await WidgetClient.fetchRender(
            baseURL: baseURL,
            widgetId: widgetId,
            family: Self.familyName(context.family),
            params: params
        ), !(result.isStale && Self.isExpired(result.response)),
           let first = result.response.entries.first {
            return ServerWidgetEntry(
                date: first.date,
                relevance: first.relevance.map { TimelineEntryRelevance(score: Float($0)) },
                view: first.view,
                deepLink: (first.deepLink ?? result.response.deepLink).flatMap(URL.init(string:)),
                containerBackground: first.containerBackground ?? result.response.containerBackground,
                widgetId: widgetId,
                serverURL: configuration.serverURL,
                images: result.images
            )
        }
        return Self.fallbackEntry(
            widgetId: widgetId,
            family: context.family,
            title: configuration.widget?.name ?? "WatchBrowser",
            subtitle: "離線",
            serverURL: configuration.serverURL
        )
    }

    func timeline(for configuration: ServerWidgetConfigIntent, in context: Context) async -> Timeline<ServerWidgetEntry> {
        let widgetId = configuration.widget?.id ?? "bus-eta"
        let baseURL = WidgetClient.resolveBaseURL(override: configuration.serverURL)
        let params = WidgetClient.parseParamsQuery(configuration.paramsQuery)
        let family = Self.familyName(context.family)

        async let catalogTask = WidgetClient.fetchCatalog(baseURL: WidgetClient.resolveBaseURL())
        let renderResult = await WidgetClient.fetchRender(
            baseURL: baseURL,
            widgetId: widgetId,
            family: family,
            params: params
        )
        _ = await catalogTask

        if let result = renderResult {
            if result.isStale && Self.isExpired(result.response) {
                let staleFallback = Self.fallbackEntry(
                    widgetId: widgetId,
                    family: context.family,
                    title: configuration.widget?.name ?? "WatchBrowser",
                    subtitle: "資料已過期 · 離線",
                    serverURL: configuration.serverURL
                )
                return Timeline(entries: [staleFallback], policy: .after(Date().addingTimeInterval(5 * 60)))
            }
            let entries = result.response.entries.map { item in
                ServerWidgetEntry(
                    date: item.date,
                    relevance: item.relevance.map { TimelineEntryRelevance(score: Float($0)) },
                    view: item.view,
                    deepLink: (item.deepLink ?? result.response.deepLink).flatMap(URL.init(string:)),
                    containerBackground: item.containerBackground ?? result.response.containerBackground,
                    widgetId: widgetId,
                    serverURL: configuration.serverURL,
                    images: result.images
                )
            }
            let reloadDate = max(result.response.reloadAfter ?? Date().addingTimeInterval(5 * 60), Date().addingTimeInterval(60))
            return Timeline(entries: entries, policy: .after(reloadDate))
        }

        let fallback = Self.fallbackEntry(
            widgetId: widgetId,
            family: context.family,
            title: configuration.widget?.name ?? "WatchBrowser",
            subtitle: "無法連線伺服器",
            serverURL: configuration.serverURL
        )
        return Timeline(entries: [fallback], policy: .after(Date().addingTimeInterval(5 * 60)))
    }

    func recommendations() -> [AppIntentRecommendation<ServerWidgetConfigIntent>] {
        let catalog = WidgetClient.loadCachedCatalog() ?? WidgetClient.fallbackCatalog
        return catalog.map { item in
            let entity = ServerWidgetEntity(id: item.id, name: item.name, subtitle: item.description)
            return AppIntentRecommendation(
                intent: ServerWidgetConfigIntent(widget: entity),
                description: item.name
            )
        }
    }

    private static func isExpired(_ response: WidgetRenderResponse, now: Date = Date()) -> Bool {
        guard let lastEntry = response.entries.map(\.date).max() else { return true }
        return lastEntry.addingTimeInterval(15 * 60) < now
    }

    private static func familyName(_ family: WidgetFamily) -> String {
        switch family {
        case .accessoryCircular: return "accessoryCircular"
        case .accessoryCorner: return "accessoryCorner"
        case .accessoryInline: return "accessoryInline"
        case .accessoryRectangular: return "accessoryRectangular"
        @unknown default: return "accessoryRectangular"
        }
    }

    private static func fallbackEntry(
        widgetId: String,
        family: WidgetFamily,
        title: String,
        subtitle: String,
        serverURL: String?
    ) -> ServerWidgetEntry {
        let view: WidgetNode
        switch family {
        case .accessoryInline:
            view = WidgetNode(type: "text", text: "\(title) \(subtitle)")
        case .accessoryCircular:
            view = WidgetNode(
                type: "vstack",
                children: [
                    WidgetNode(type: "symbol", font: "caption", color: "cyan", name: "bus.fill", accentable: true),
                    WidgetNode(type: "text", text: title, font: "caption2", lineLimit: 1)
                ],
                alignment: "center",
                spacing: 1
            )
        case .accessoryCorner:
            view = WidgetNode(
                type: "widgetLabel",
                child: .node(WidgetNode(type: "symbol", font: "title3", color: "cyan", name: "bus.fill", accentable: true)),
                label: .text(title)
            )
        default:
            view = WidgetNode(
                type: "vstack",
                children: [
                    WidgetNode(
                        type: "hstack",
                        children: [
                            WidgetNode(type: "symbol", font: "caption", color: "cyan", name: "bus.fill", accentable: true),
                            WidgetNode(type: "text", text: title, font: "headline", weight: "bold", lineLimit: 1)
                        ],
                        spacing: 4
                    ),
                    WidgetNode(type: "text", text: subtitle, font: "caption2", color: "secondary", lineLimit: 1)
                ],
                alignment: "leading",
                spacing: 2
            )
        }
        return ServerWidgetEntry(
            date: Date(),
            relevance: nil,
            view: view,
            deepLink: URL(string: "watchbrowser://open?path=/"),
            containerBackground: nil,
            widgetId: widgetId,
            serverURL: serverURL,
            images: [:]
        )
    }
}

struct ServerWidgetEntryView: View {
    let entry: ServerWidgetEntry

    var body: some View {
        ServerViewRenderer(
            node: entry.view,
            context: WidgetRenderContext(
                widgetId: entry.widgetId,
                serverURL: entry.serverURL,
                images: entry.images
            )
        )
        .widgetURL(entry.deepLink)
        .containerBackground(for: .widget) {
            if let bg = resolveColor(entry.containerBackground) {
                bg
            } else {
                Color.clear
            }
        }
    }
}

struct ServerDrivenWidget: Widget {
    let kind: String = "WatchBrowserServerWidget"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(
            kind: kind,
            intent: ServerWidgetConfigIntent.self,
            provider: ServerWidgetProvider()
        ) { entry in
            ServerWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("伺服器小工具")
        .description("由 WatchBrowser 伺服器即時驅動的錶面與智慧堆疊小工具。")
        .supportedFamilies([
            .accessoryCircular,
            .accessoryCorner,
            .accessoryRectangular,
            .accessoryInline
        ])
    }
}
