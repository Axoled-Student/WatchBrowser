import SwiftUI
import WidgetKit

@main
struct WatchBrowserApp: App {
    var body: some Scene {
        WindowGroup {
            BrowserScreen()
                .persistentSystemOverlays(.hidden)
        }
    }
}

private struct BrowserScreen: View {
    @StateObject private var bridge = WatchBridge()
    @AppStorage(BrowserConfig.overrideKey) private var override = ""
    @Environment(\.scenePhase) private var phase
    @Environment(\.isLuminanceReduced) private var isLuminanceReduced
    @State private var settings = false
    @State private var crown = 0.0
    @FocusState private var crownFocused: Bool

    private var url: URL { BrowserConfig.httpsURL(override) ?? BrowserConfig.defaultURL }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            Color.black
            if let webView = bridge.webView {
                HostedWebView(webView: webView)
                    .id(ObjectIdentifier(webView))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .focusable()
                    .focused($crownFocused)
                    .digitalCrownRotation($crown, from: -10_000, through: 10_000, by: 1,
                                          sensitivity: .medium, isContinuous: true, isHapticFeedbackEnabled: false)
                    .onChange(of: crown) { old, new in bridge.crownDelta(new - old) }
            }
            if bridge.webView == nil || bridge.isLoading || bridge.error != nil {
                VStack(spacing: 8) {
                    if let error = bridge.error {
                        Text(error)
                            .font(.footnote)
                        Button("重試") { bridge.load(url) }
                        Button("網站設定") { settings = true }
                    } else {
                        ProgressView()
                            .tint(.white)
                        Text(url.host ?? "載入中…")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .minimumScaleFactor(0.75)
                        Text("載入中…")
                            .font(.caption2)
                            .foregroundStyle(.tertiary)
                    }
                }
                .multilineTextAlignment(.center)
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.black)
            }
            Button {
                settings = true
            } label: {
                Image(systemName: "gearshape.fill")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.white.opacity(0.6))
                    .frame(width: 26, height: 26)
                    .background(.black.opacity(0.45), in: Circle())
            }
            .buttonStyle(.plain)
            .padding(.trailing, 8)
            .padding(.bottom, 8)
            .onLongPressGesture { settings = true }
            .accessibilityLabel("網站設定")
        }
        .ignoresSafeArea(.container, edges: .all)
        .task { if bridge.webView == nil { bridge.load(url) } }
        .onOpenURL { deepLink in bridge.handleDeepLink(deepLink) }
        .onChange(of: url) { _, next in bridge.load(next) }
        .onChange(of: phase, initial: true) { previous, next in
            if next == .active {
                bridge.activate()
                if previous != .active && bridge.webView != nil {
                    bridge.handleWake(fallbackURL: url)
                    crownFocused = true
                }
            } else if next == .background {
                bridge.deactivate()
            } else if next == .inactive {
                bridge.markInactive()
            }
        }
        .onChange(of: isLuminanceReduced) { wasReduced, reduced in
            if reduced {
                bridge.markInactive()
            } else if wasReduced && phase == .active {
                bridge.handleWake(fallbackURL: url)
                crownFocused = true
            }
        }
        .onChange(of: bridge.webView, initial: true) { _, view in
            if view != nil { crownFocused = true }
        }
        .sheet(isPresented: $settings, onDismiss: { crownFocused = true }) {
            WebsiteSettings(current: url.absoluteString, canReset: !override.isEmpty) { override = $0 }
        }
        .sheet(item: Binding(get: { bridge.keyboard }, set: { if $0 == nil { bridge.finishKeyboard(nil) } }),
               onDismiss: { crownFocused = true }) { request in
            KeyboardScreen(request: request, finish: bridge.finishKeyboard)
        }
        .sheet(isPresented: Binding(get: { bridge.map != nil }, set: { if !$0 { bridge.closeMap() } }),
               onDismiss: { crownFocused = true }) {
            if let map = bridge.map {
                NavigationStack { TransitMapScreen(data: map, close: bridge.closeMap) }
            }
        }
    }
}

private struct HostedWebView: _UIViewRepresentable {
    let webView: NSObject

    func makeUIView(context: Context) -> NSObject { webView }
    func updateUIView(_ uiView: NSObject, context: Context) {}
}

private struct WebsiteSettings: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage(WidgetClient.widgetServerKey) private var widgetOverride = ""
    @State var current: String
    @State private var widgetStatus: String?
    @State private var testingWidgets = false
    let canReset: Bool
    let save: (String) -> Void

    private var effectiveWidgetURL: URL {
        BrowserConfig.httpsURL(widgetOverride) ?? BrowserConfig.httpsURL(current) ?? BrowserConfig.defaultURL
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Text("網站設定").font(.headline)
                TextField("https://... 或 http://192.168.x.x:8787", text: $current)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                Button("開啟") {
                    guard let url = BrowserConfig.httpsURL(current) else { return }
                    save(url.absoluteString)
                    WidgetCenter.shared.reloadAllTimelines()
                    dismiss()
                }
                .disabled(BrowserConfig.httpsURL(current) == nil)
                if canReset {
                    Button("恢復預設網址") {
                        save("")
                        WidgetCenter.shared.reloadAllTimelines()
                        dismiss()
                    }
                }

                Divider().padding(.vertical, 4)
                Text("小工具 (Widgets)").font(.headline)
                TextField("留空則使用網站網址", text: $widgetOverride)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                Button(testingWidgets ? "測試中…" : "測試小工具連線") {
                    testingWidgets = true
                    widgetStatus = nil
                    let target = effectiveWidgetURL
                    Task {
                        let catalog = await WidgetClient.fetchCatalog(baseURL: target)
                        let firstId = catalog.first?.id ?? "bus-eta"
                        let rendered = await WidgetClient.fetchRender(
                            baseURL: target,
                            widgetId: firstId,
                            family: "accessoryRectangular"
                        )
                        await MainActor.run {
                            testingWidgets = false
                            if let rendered, !rendered.isStale {
                                widgetStatus = "連線成功：\(catalog.count) 個小工具（\(firstId) \(rendered.response.entries.count) 筆）"
                            } else if rendered != nil {
                                widgetStatus = "使用快取（離線）"
                            } else {
                                widgetStatus = "無法連線至 \(target.host ?? target.absoluteString)"
                            }
                        }
                    }
                }
                .disabled(testingWidgets)
                if let widgetStatus {
                    Text(widgetStatus)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                Button("重新整理小工具") {
                    WidgetCenter.shared.reloadAllTimelines()
                    widgetStatus = "已要求系統重新整理小工具"
                }

                Button("取消", role: .cancel) { dismiss() }
            }
        }
    }
}

private struct KeyboardScreen: View {
    let request: WatchBridge.KeyboardRequest
    let finish: (String?) -> Void
    @State private var text = ""

    var body: some View {
        ScrollView {
            Text(request.prompt).font(.headline)
            TextField("請輸入文字", text: $text)
                .autocorrectionDisabled()
                .onSubmit { finish(text) }
            Button("送出") { finish(text) }
            Button("取消", role: .cancel) { finish(nil) }
        }
        .onAppear { text = request.initial }
    }
}
