import Foundation

enum WidgetDateCodec {
    private static let withFractional: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    private static let standard: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()

    static func parse(_ string: String) -> Date? {
        withFractional.date(from: string) ?? standard.date(from: string)
    }

    static func makeDecoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let string = try container.decode(String.self)
            guard let date = parse(string) else {
                throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid ISO8601 date: \(string)")
            }
            return date
        }
        return decoder
    }

    static func makeEncoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        return encoder
    }
}

struct WidgetCatalogResponse: Codable, Sendable {
    let version: Int
    let widgets: [WidgetDescriptor]
}

struct WidgetDescriptor: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let name: String
    let description: String?
    let families: [String]?
    let configParams: [WidgetConfigParam]?
}

struct WidgetConfigParam: Codable, Sendable, Hashable {
    let key: String
    let label: String
    let `default`: String?
}

struct WidgetRenderResponse: Codable, Sendable {
    let version: Int
    let widgetId: String?
    let family: String?
    let reloadAfter: Date?
    let deepLink: String?
    let containerBackground: String?
    let entries: [WidgetTimelineEntryPayload]
}

struct WidgetTimelineEntryPayload: Codable, Sendable {
    let date: Date
    let relevance: Double?
    let deepLink: String?
    let containerBackground: String?
    let view: WidgetNode
}

indirect enum WidgetNodeBox: Codable, Sendable {
    case node(WidgetNode)

    var value: WidgetNode {
        switch self {
        case .node(let node): return node
        }
    }

    init(from decoder: Decoder) throws {
        self = .node(try WidgetNode(from: decoder))
    }

    func encode(to encoder: Encoder) throws {
        try value.encode(to: encoder)
    }
}

indirect enum WidgetLabelContent: Codable, Sendable {
    case text(String)
    case node(WidgetNode)

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let string = try? container.decode(String.self) {
            self = .text(string)
        } else {
            self = .node(try container.decode(WidgetNode.self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .text(let string):
            try container.encode(string)
        case .node(let node):
            try container.encode(node)
        }
    }
}

struct WidgetPadding: Codable, Sendable {
    let all: Double?
    let top: Double?
    let bottom: Double?
    let leading: Double?
    let trailing: Double?
    let horizontal: Double?
    let vertical: Double?

    private enum CodingKeys: String, CodingKey {
        case top, bottom, leading, trailing, horizontal, vertical
    }

    init(from decoder: Decoder) throws {
        if let single = try? decoder.singleValueContainer(), let value = try? single.decode(Double.self) {
            all = value
            top = nil; bottom = nil; leading = nil; trailing = nil; horizontal = nil; vertical = nil
            return
        }
        let container = try decoder.container(keyedBy: CodingKeys.self)
        all = nil
        top = try container.decodeIfPresent(Double.self, forKey: .top)
        bottom = try container.decodeIfPresent(Double.self, forKey: .bottom)
        leading = try container.decodeIfPresent(Double.self, forKey: .leading)
        trailing = try container.decodeIfPresent(Double.self, forKey: .trailing)
        horizontal = try container.decodeIfPresent(Double.self, forKey: .horizontal)
        vertical = try container.decodeIfPresent(Double.self, forKey: .vertical)
    }

    func encode(to encoder: Encoder) throws {
        if let all {
            var container = encoder.singleValueContainer()
            try container.encode(all)
            return
        }
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(top, forKey: .top)
        try container.encodeIfPresent(bottom, forKey: .bottom)
        try container.encodeIfPresent(leading, forKey: .leading)
        try container.encodeIfPresent(trailing, forKey: .trailing)
        try container.encodeIfPresent(horizontal, forKey: .horizontal)
        try container.encodeIfPresent(vertical, forKey: .vertical)
    }
}

enum WidgetDimension: Codable, Sendable {
    case fixed(Double)
    case infinity

    var cgFloat: CGFloat {
        switch self {
        case .fixed(let v): return CGFloat(v)
        case .infinity: return .infinity
        }
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let number = try? container.decode(Double.self) {
            self = .fixed(number)
        } else if let text = try? container.decode(String.self), text.lowercased() == "infinity" {
            self = .infinity
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Expected number or 'infinity'")
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .fixed(let v): try container.encode(v)
        case .infinity: try container.encode("infinity")
        }
    }
}

struct WidgetFrame: Codable, Sendable {
    let width: Double?
    let height: Double?
    let minWidth: Double?
    let maxWidth: WidgetDimension?
    let minHeight: Double?
    let maxHeight: WidgetDimension?
    let alignment: String?
}

struct WidgetNode: Codable, Sendable {
    let type: String
    let children: [WidgetNode]?
    let child: WidgetNodeBox?
    let label: WidgetLabelContent?
    let text: String?
    let font: String?
    let fontSize: Double?
    let weight: String?
    let design: String?
    let monospacedDigit: Bool?
    let color: String?
    let lineLimit: Int?
    let minimumScaleFactor: Double?
    let alignment: String?
    let spacing: Double?
    let minLength: Double?
    let date: Date?
    let startDate: Date?
    let endDate: Date?
    let style: String?
    let name: String?
    let renderingMode: String?
    let url: String?
    let contentMode: String?
    let value: Double?
    let min: Double?
    let max: Double?
    let currentValueLabel: String?
    let minimumValueLabel: String?
    let maximumValueLabel: String?
    let tint: String?
    let symbol: String?
    let action: String?
    let actionParams: [String: String]?
    let isOn: Bool?
    let destination: String?
    let padding: WidgetPadding?
    let frame: WidgetFrame?
    let background: String?
    let cornerRadius: Double?
    let opacity: Double?
    let accentable: Bool?
    let privacySensitive: Bool?

    init(
        type: String,
        children: [WidgetNode]? = nil,
        child: WidgetNodeBox? = nil,
        label: WidgetLabelContent? = nil,
        text: String? = nil,
        font: String? = nil,
        fontSize: Double? = nil,
        weight: String? = nil,
        design: String? = nil,
        monospacedDigit: Bool? = nil,
        color: String? = nil,
        lineLimit: Int? = nil,
        minimumScaleFactor: Double? = nil,
        alignment: String? = nil,
        spacing: Double? = nil,
        minLength: Double? = nil,
        date: Date? = nil,
        startDate: Date? = nil,
        endDate: Date? = nil,
        style: String? = nil,
        name: String? = nil,
        renderingMode: String? = nil,
        url: String? = nil,
        contentMode: String? = nil,
        value: Double? = nil,
        min: Double? = nil,
        max: Double? = nil,
        currentValueLabel: String? = nil,
        minimumValueLabel: String? = nil,
        maximumValueLabel: String? = nil,
        tint: String? = nil,
        symbol: String? = nil,
        action: String? = nil,
        actionParams: [String: String]? = nil,
        isOn: Bool? = nil,
        destination: String? = nil,
        padding: WidgetPadding? = nil,
        frame: WidgetFrame? = nil,
        background: String? = nil,
        cornerRadius: Double? = nil,
        opacity: Double? = nil,
        accentable: Bool? = nil,
        privacySensitive: Bool? = nil
    ) {
        self.type = type
        self.children = children
        self.child = child
        self.label = label
        self.text = text
        self.font = font
        self.fontSize = fontSize
        self.weight = weight
        self.design = design
        self.monospacedDigit = monospacedDigit
        self.color = color
        self.lineLimit = lineLimit
        self.minimumScaleFactor = minimumScaleFactor
        self.alignment = alignment
        self.spacing = spacing
        self.minLength = minLength
        self.date = date
        self.startDate = startDate
        self.endDate = endDate
        self.style = style
        self.name = name
        self.renderingMode = renderingMode
        self.url = url
        self.contentMode = contentMode
        self.value = value
        self.min = min
        self.max = max
        self.currentValueLabel = currentValueLabel
        self.minimumValueLabel = minimumValueLabel
        self.maximumValueLabel = maximumValueLabel
        self.tint = tint
        self.symbol = symbol
        self.action = action
        self.actionParams = actionParams
        self.isOn = isOn
        self.destination = destination
        self.padding = padding
        self.frame = frame
        self.background = background
        self.cornerRadius = cornerRadius
        self.opacity = opacity
        self.accentable = accentable
        self.privacySensitive = privacySensitive
    }

    func collectImageURLs(into set: inout Set<String>, limit: Int = 4) {
        if set.count >= limit { return }
        if type == "image", let url, !url.isEmpty {
            set.insert(url)
        }
        if let child = child?.value {
            child.collectImageURLs(into: &set, limit: limit)
        }
        if case .node(let labelNode) = label {
            labelNode.collectImageURLs(into: &set, limit: limit)
        }
        if let children {
            for item in children where set.count < limit {
                item.collectImageURLs(into: &set, limit: limit)
            }
        }
    }
}

struct WidgetActionRequest: Codable, Sendable {
    let widgetId: String
    let action: String
    let params: [String: String]?
}

struct WidgetActionResponse: Codable, Sendable {
    let ok: Bool
    let reload: Bool?
    let message: String?
}
