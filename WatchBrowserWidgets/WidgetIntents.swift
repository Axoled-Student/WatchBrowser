import AppIntents
import Foundation
import WidgetKit

struct ServerWidgetEntity: AppEntity, Sendable {
    let id: String
    let name: String
    let subtitle: String?

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        TypeDisplayRepresentation(name: "伺服器小工具")
    }

    static var defaultQuery = ServerWidgetQuery()

    var displayRepresentation: DisplayRepresentation {
        if let subtitle, !subtitle.isEmpty {
            return DisplayRepresentation(title: "\(name)", subtitle: "\(subtitle)")
        }
        return DisplayRepresentation(title: "\(name)")
    }

    static var defaultEntity: ServerWidgetEntity {
        ServerWidgetEntity(id: "bus-eta", name: "公車到站", subtitle: "顯示單一站牌即時到站倒數")
    }
}

struct ServerWidgetQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [ServerWidgetEntity] {
        let catalog = await WidgetClient.fetchCatalog(baseURL: WidgetClient.resolveBaseURL())
        let byId = Dictionary(uniqueKeysWithValues: catalog.map { ($0.id, $0) })
        return identifiers.map { id in
            if let item = byId[id] {
                return ServerWidgetEntity(id: item.id, name: item.name, subtitle: item.description)
            }
            return ServerWidgetEntity(id: id, name: id, subtitle: nil)
        }
    }

    func suggestedEntities() async throws -> [ServerWidgetEntity] {
        let catalog = await WidgetClient.fetchCatalog(baseURL: WidgetClient.resolveBaseURL())
        return catalog.map { ServerWidgetEntity(id: $0.id, name: $0.name, subtitle: $0.description) }
    }

    func defaultResult() async -> ServerWidgetEntity? {
        let catalog = await WidgetClient.fetchCatalog(baseURL: WidgetClient.resolveBaseURL())
        if let first = catalog.first {
            return ServerWidgetEntity(id: first.id, name: first.name, subtitle: first.description)
        }
        return ServerWidgetEntity.defaultEntity
    }
}

struct ServerWidgetConfigIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "選擇小工具"
    static var description = IntentDescription("從 WatchBrowser 伺服器載入小工具版面與資料。")

    @Parameter(title: "小工具")
    var widget: ServerWidgetEntity?

    @Parameter(title: "伺服器網址")
    var serverURL: String?

    @Parameter(title: "自訂參數")
    var paramsQuery: String?

    init() {}

    init(widget: ServerWidgetEntity?, serverURL: String? = nil, paramsQuery: String? = nil) {
        self.widget = widget
        self.serverURL = serverURL
        self.paramsQuery = paramsQuery
    }
}

struct ServerActionIntent: AppIntent {
    static var title: LocalizedStringResource = "執行小工具動作"
    static var description = IntentDescription("傳送互動事件至 WatchBrowser 伺服器並更新小工具。")

    @Parameter(title: "Widget ID")
    var widgetId: String

    @Parameter(title: "Action")
    var actionId: String

    @Parameter(title: "Server URL")
    var serverURL: String?

    @Parameter(title: "Params JSON")
    var paramsJSON: String?

    init() {
        self.widgetId = ""
        self.actionId = ""
    }

    init(widgetId: String, actionId: String, serverURL: String? = nil, params: [String: String]? = nil) {
        self.widgetId = widgetId
        self.actionId = actionId
        self.serverURL = serverURL
        if let params, !params.isEmpty,
           let data = try? JSONEncoder().encode(params),
           let string = String(data: data, encoding: .utf8) {
            self.paramsJSON = string
        } else {
            self.paramsJSON = nil
        }
    }

    func perform() async throws -> some IntentResult {
        let baseURL = WidgetClient.resolveBaseURL(override: serverURL)
        let decodedParams: [String: String]?
        if let paramsJSON, let data = paramsJSON.data(using: .utf8) {
            decodedParams = try? JSONDecoder().decode([String: String].self, from: data)
        } else {
            decodedParams = nil
        }
        _ = await WidgetClient.sendAction(baseURL: baseURL, widgetId: widgetId, action: actionId, params: decodedParams)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
