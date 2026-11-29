import SwiftUI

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
            if bridge.webView == nil || bridge.error != nil {
                VStack(spacing: 6) {
                    Text(bridge.error ?? "載入中…")
                        .font(.footnote)
                    if bridge.error != nil {
                        Button("重試") { bridge.load(url) }
                        Button("網站設定") { settings = true }
                    }
                }
                .multilineTextAlignment(.center)
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.black)
            }
            Color.clear
                .contentShape(Rectangle())
                .frame(width: 20, height: 24)
                .onLongPressGesture { settings = true }
                .accessibilityLabel("網站設定")
                .accessibilityAddTraits(.isButton)
                .accessibilityAction { settings = true }
        }
        .ignoresSafeArea(.container, edges: .all)
        .task { if bridge.webView == nil { bridge.load(url) } }
        .onChange(of: url) { _, next in bridge.load(next) }
        .onChange(of: phase, initial: true) { _, next in
            if next == .active { bridge.activate() }
            else if next == .background { bridge.deactivate() }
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
    @State var current: String
    let canReset: Bool
    let save: (String) -> Void

    var body: some View {
        ScrollView {
            Text("網站設定").font(.headline)
            TextField("HTTPS 網址", text: $current)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button("開啟") {
                guard let url = BrowserConfig.httpsURL(current) else { return }
                save(url.absoluteString)
                dismiss()
            }
            .disabled(BrowserConfig.httpsURL(current) == nil)
            if canReset {
                Button("恢復預設網址") {
                    save("")
                    dismiss()
                }
            }
            Button("取消", role: .cancel) { dismiss() }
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
