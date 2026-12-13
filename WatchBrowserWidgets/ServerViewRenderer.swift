import SwiftUI
import UIKit
import WidgetKit

struct WidgetRenderContext {
    let widgetId: String
    let serverURL: String?
    let images: [String: Data]
}

struct ServerViewRenderer: View {
    let node: WidgetNode
    let context: WidgetRenderContext

    var body: some View {
        applyCommonModifiers(to: renderBase(node), node: node)
    }

    private func renderBase(_ node: WidgetNode) -> AnyView {
        switch node.type {
        case "vstack":
            let alignment = horizontalAlignment(node.alignment)
            let spacing = node.spacing.map { CGFloat($0) }
            let children = node.children ?? []
            return AnyView(
                VStack(alignment: alignment, spacing: spacing) {
                    ForEach(Array(children.enumerated()), id: \.offset) { _, child in
                        ServerViewRenderer(node: child, context: context)
                    }
                }
            )

        case "hstack":
            let alignment = verticalAlignment(node.alignment)
            let spacing = node.spacing.map { CGFloat($0) }
            let children = node.children ?? []
            return AnyView(
                HStack(alignment: alignment, spacing: spacing) {
                    ForEach(Array(children.enumerated()), id: \.offset) { _, child in
                        ServerViewRenderer(node: child, context: context)
                    }
                }
            )

        case "zstack":
            let alignment = boxAlignment(node.alignment)
            let children = node.children ?? []
            return AnyView(
                ZStack(alignment: alignment) {
                    ForEach(Array(children.enumerated()), id: \.offset) { _, child in
                        ServerViewRenderer(node: child, context: context)
                    }
                }
            )

        case "spacer":
            return AnyView(Spacer(minLength: node.minLength.map { CGFloat($0) }))

        case "text":
            let base = Text(node.text ?? "")
            return AnyView(applyTextModifiers(to: base, node: node))

        case "date":
            let target = node.date ?? Date()
            let base = Text(target, style: dateStyle(node.style))
            return AnyView(applyTextModifiers(to: base, node: node))

        case "symbol":
            let name = node.name ?? "questionmark.circle"
            let base = Image(systemName: name)
                .symbolRenderingMode(symbolRenderingMode(node.renderingMode))
            return AnyView(applyFont(to: base, node: node))

        case "image":
            if let url = node.url, let data = context.images[url], let uiImage = UIImage(data: data) {
                let image = Image(uiImage: uiImage).resizable()
                if node.contentMode == "fill" {
                    return AnyView(image.scaledToFill().clipped())
                }
                return AnyView(image.scaledToFit())
            }
            return AnyView(Image(systemName: "photo").foregroundStyle(.secondary))

        case "gauge":
            return renderGauge(node)

        case "progress":
            return renderProgress(node)

        case "widgetLabel":
            let content = node.child.map { ServerViewRenderer(node: $0.value, context: context) }
            switch node.label {
            case .text(let title):
                return AnyView(content.widgetLabel(title))
            case .node(let labelNode):
                return AnyView(content.widgetLabel {
                    ServerViewRenderer(node: labelNode, context: context)
                })
            case nil:
                return AnyView(content)
            }

        case "button":
            let actionId = node.action ?? "tap"
            let intent = ServerActionIntent(
                widgetId: context.widgetId,
                actionId: actionId,
                serverURL: context.serverURL,
                params: node.actionParams
            )
            return AnyView(
                Button(intent: intent) {
                    renderInteractiveLabel(node)
                }
                .buttonStyle(.plain)
            )

        case "toggle":
            let actionId = node.action ?? "toggle"
            let intent = ServerActionIntent(
                widgetId: context.widgetId,
                actionId: actionId,
                serverURL: context.serverURL,
                params: node.actionParams
            )
            return AnyView(
                Toggle(isOn: node.isOn ?? false, intent: intent) {
                    renderInteractiveLabel(node)
                }
                .toggleStyle(.button)
            )

        case "link":
            if let raw = node.destination, let url = URL(string: raw) {
                return AnyView(
                    Link(destination: url) {
                        if let child = node.child?.value {
                            ServerViewRenderer(node: child, context: context)
                        } else {
                            renderInteractiveLabel(node)
                        }
                    }
                )
            }
            return AnyView(EmptyView())

        default:
            // Unknown node types degrade gracefully to nothing on older app versions.
            return AnyView(EmptyView())
        }
    }

    private func renderInteractiveLabel(_ node: WidgetNode) -> some View {
        HStack(spacing: 3) {
            if let symbol = node.symbol, !symbol.isEmpty {
                Image(systemName: symbol)
                    .font(.caption2)
            }
            if case .text(let text) = node.label, !text.isEmpty {
                Text(text)
                    .font(.caption2)
                    .fontWeight(.semibold)
            } else if case .node(let labelNode) = node.label {
                ServerViewRenderer(node: labelNode, context: context)
            } else if let text = node.text, !text.isEmpty {
                Text(text)
                    .font(.caption2)
                    .fontWeight(.semibold)
            }
        }
    }

    private func renderGauge(_ node: WidgetNode) -> AnyView {
        let lower = node.min ?? 0
        let upper = max(lower + 0.0001, node.max ?? 1)
        let clamped = Swift.min(Swift.max(node.value ?? lower, lower), upper)
        let tintColor = resolveColor(node.tint ?? node.color) ?? .accentColor

        let gauge = Gauge(value: clamped, in: lower...upper) {
            switch node.label {
            case .text(let title): Text(title)
            case .node(let labelNode): ServerViewRenderer(node: labelNode, context: context)
            case nil: EmptyView()
            }
        } currentValueLabel: {
            if let current = node.currentValueLabel {
                Text(current)
            }
        } minimumValueLabel: {
            if let minLabel = node.minimumValueLabel {
                Text(minLabel)
            }
        } maximumValueLabel: {
            if let maxLabel = node.maximumValueLabel {
                Text(maxLabel)
            }
        }
        .tint(tintColor)

        switch node.style {
        case "accessoryCircular":
            return AnyView(gauge.gaugeStyle(.accessoryCircular))
        case "accessoryCircularCapacity", "circular":
            return AnyView(gauge.gaugeStyle(.accessoryCircularCapacity))
        case "accessoryLinear":
            return AnyView(gauge.gaugeStyle(.accessoryLinear))
        case "accessoryLinearCapacity", "linearCapacity":
            return AnyView(gauge.gaugeStyle(.accessoryLinearCapacity))
        default:
            return AnyView(gauge.gaugeStyle(.accessoryLinearCapacity))
        }
    }

    private func renderProgress(_ node: WidgetNode) -> AnyView {
        let tintColor = resolveColor(node.tint ?? node.color) ?? .accentColor
        if let start = node.startDate, let end = node.endDate, end > start {
            let view = ProgressView(timerInterval: start...end, countsDown: true) {
                EmptyView()
            } currentValueLabel: {
                EmptyView()
            }
            .tint(tintColor)
            if node.style == "circular" {
                return AnyView(view.progressViewStyle(.circular))
            }
            return AnyView(view.progressViewStyle(.linear))
        }
        let lower = node.min ?? 0
        let upper = max(lower + 0.0001, node.max ?? 1)
        let value = Swift.min(Swift.max((node.value ?? lower) - lower, 0), upper - lower)
        let view = ProgressView(value: value, total: upper - lower).tint(tintColor)
        if node.style == "circular" {
            return AnyView(view.progressViewStyle(.circular))
        }
        return AnyView(view.progressViewStyle(.linear))
    }

    private func applyTextModifiers(to text: Text, node: WidgetNode) -> some View {
        var styled = text
        if node.monospacedDigit == true {
            styled = styled.monospacedDigit()
        }
        let base = applyFont(to: styled, node: node)
            .lineLimit(node.lineLimit)
            .minimumScaleFactor(node.minimumScaleFactor.map { CGFloat($0) } ?? 1.0)
        return base
    }

    private func applyFont<V: View>(to view: V, node: WidgetNode) -> AnyView {
        var result = AnyView(view)
        if let size = node.fontSize {
            let font = Font.system(size: CGFloat(size), weight: fontWeight(node.weight) ?? .regular, design: fontDesign(node.design))
            result = AnyView(result.font(font))
        } else if let fontName = node.font {
            let font = Font.system(namedTextStyle(fontName), design: fontDesign(node.design))
            result = AnyView(result.font(font))
        } else if let design = node.design {
            result = AnyView(result.fontDesign(fontDesign(design)))
        }
        if let weight = fontWeight(node.weight), node.fontSize == nil {
            result = AnyView(result.fontWeight(weight))
        }
        return result
    }

    private func applyCommonModifiers(to view: AnyView, node: WidgetNode) -> AnyView {
        var result = view

        if let color = resolveColor(node.color) {
            result = AnyView(result.foregroundStyle(color))
        }
        if let padding = node.padding {
            if let all = padding.all {
                result = AnyView(result.padding(CGFloat(all)))
            } else {
                if let h = padding.horizontal { result = AnyView(result.padding(.horizontal, CGFloat(h))) }
                if let v = padding.vertical { result = AnyView(result.padding(.vertical, CGFloat(v))) }
                if let t = padding.top { result = AnyView(result.padding(.top, CGFloat(t))) }
                if let b = padding.bottom { result = AnyView(result.padding(.bottom, CGFloat(b))) }
                if let l = padding.leading { result = AnyView(result.padding(.leading, CGFloat(l))) }
                if let tr = padding.trailing { result = AnyView(result.padding(.trailing, CGFloat(tr))) }
            }
        }
        if let frame = node.frame {
            let align = boxAlignment(frame.alignment)
            if frame.width != nil || frame.height != nil {
                result = AnyView(result.frame(
                    width: frame.width.map { CGFloat($0) },
                    height: frame.height.map { CGFloat($0) },
                    alignment: align
                ))
            }
            if frame.minWidth != nil || frame.maxWidth != nil || frame.minHeight != nil || frame.maxHeight != nil {
                result = AnyView(result.frame(
                    minWidth: frame.minWidth.map { CGFloat($0) },
                    maxWidth: frame.maxWidth?.cgFloat,
                    minHeight: frame.minHeight.map { CGFloat($0) },
                    maxHeight: frame.maxHeight?.cgFloat,
                    alignment: align
                ))
            }
        }
        if let bg = resolveColor(node.background) {
            let radius = CGFloat(node.cornerRadius ?? 0)
            if radius > 0 {
                result = AnyView(result.background(bg, in: RoundedRectangle(cornerRadius: radius)))
            } else {
                result = AnyView(result.background(bg))
            }
        } else if let radius = node.cornerRadius, radius > 0 {
            result = AnyView(result.clipShape(RoundedRectangle(cornerRadius: CGFloat(radius))))
        }
        if let opacity = node.opacity {
            result = AnyView(result.opacity(opacity))
        }
        if node.accentable == true {
            result = AnyView(result.widgetAccentable())
        }
        if node.privacySensitive == true {
            result = AnyView(result.privacySensitive())
        }
        return result
    }

    private func dateStyle(_ raw: String?) -> Text.DateStyle {
        switch raw {
        case "relative": return .relative
        case "offset": return .offset
        case "time": return .time
        case "date": return .date
        default: return .timer
        }
    }

    private func symbolRenderingMode(_ raw: String?) -> SymbolRenderingMode {
        switch raw {
        case "hierarchical": return .hierarchical
        case "palette": return .palette
        case "multicolor": return .multicolor
        default: return .monochrome
        }
    }

    private func namedTextStyle(_ raw: String) -> Font.TextStyle {
        switch raw {
        case "largeTitle": return .largeTitle
        case "title": return .title
        case "title2": return .title2
        case "title3": return .title3
        case "headline": return .headline
        case "subheadline": return .subheadline
        case "callout": return .callout
        case "footnote": return .footnote
        case "caption": return .caption
        case "caption2": return .caption2
        default: return .body
        }
    }

    private func fontWeight(_ raw: String?) -> Font.Weight? {
        switch raw {
        case "ultraLight": return .ultraLight
        case "thin": return .thin
        case "light": return .light
        case "regular": return .regular
        case "medium": return .medium
        case "semibold": return .semibold
        case "bold": return .bold
        case "heavy": return .heavy
        case "black": return .black
        default: return nil
        }
    }

    private func fontDesign(_ raw: String?) -> Font.Design {
        switch raw {
        case "rounded": return .rounded
        case "monospaced": return .monospaced
        case "serif": return .serif
        default: return .default
        }
    }

    private func horizontalAlignment(_ raw: String?) -> HorizontalAlignment {
        switch raw {
        case "leading": return .leading
        case "trailing": return .trailing
        default: return .center
        }
    }

    private func verticalAlignment(_ raw: String?) -> VerticalAlignment {
        switch raw {
        case "top": return .top
        case "bottom": return .bottom
        default: return .center
        }
    }

    private func boxAlignment(_ raw: String?) -> Alignment {
        switch raw {
        case "leading": return .leading
        case "trailing": return .trailing
        case "top": return .top
        case "bottom": return .bottom
        case "topLeading": return .topLeading
        case "topTrailing": return .topTrailing
        case "bottomLeading": return .bottomLeading
        case "bottomTrailing": return .bottomTrailing
        default: return .center
        }
    }
}

func resolveColor(_ raw: String?) -> Color? {
    guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else { return nil }
    if raw.hasPrefix("#") {
        let hex = String(raw.dropFirst())
        if hex.count == 6, let value = UInt64(hex, radix: 16) {
            let r = Double((value >> 16) & 0xFF) / 255.0
            let g = Double((value >> 8) & 0xFF) / 255.0
            let b = Double(value & 0xFF) / 255.0
            return Color(red: r, green: g, blue: b)
        }
        if hex.count == 8, let value = UInt64(hex, radix: 16) {
            let r = Double((value >> 24) & 0xFF) / 255.0
            let g = Double((value >> 16) & 0xFF) / 255.0
            let b = Double((value >> 8) & 0xFF) / 255.0
            let a = Double(value & 0xFF) / 255.0
            return Color(red: r, green: g, blue: b, opacity: a)
        }
        return nil
    }
    switch raw.lowercased() {
    case "primary": return .primary
    case "secondary": return .secondary
    case "accent": return .accentColor
    case "red": return .red
    case "orange": return .orange
    case "yellow": return .yellow
    case "green": return .green
    case "mint": return .mint
    case "teal": return .teal
    case "cyan": return .cyan
    case "blue": return .blue
    case "indigo": return .indigo
    case "purple": return .purple
    case "pink": return .pink
    case "white": return .white
    case "gray", "grey": return .gray
    case "black": return .black
    case "clear": return .clear
    default: return nil
    }
}
