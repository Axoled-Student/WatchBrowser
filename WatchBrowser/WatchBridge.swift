import OSLog
import SwiftUI
import WatchKit

private let log = Logger(subsystem: "xyz.598787.watchbrowser", category: "WatchBridge")

@MainActor
final class WatchBridge: ObservableObject {
    @Published private(set) var webView: NSObject?
    @Published private(set) var isLoading = true
    @Published private(set) var error: String?
    @Published var keyboard: KeyboardRequest?
    @Published private(set) var map: TransitMapData?
    private let sensors = WatchSensors()
    private var generation = UUID()
    private var pendingDeepLink: [String: String]?
    private var currentURL: URL?
    private var isActive = true
    private var terminatedWhileInactive = false
    private var crashRecoveryCount = 0
    private var lastCrashTime = Date.distantPast
    private var lastWakeAttempt = Date.distantPast

    struct KeyboardRequest: Identifiable {
        let id = UUID()
        let prompt: String
        let initial: String
        let reply: WatchBridgeReply
    }

    static let haptics: [String: WKHapticType] = [
        "notification": .notification, "directionUp": .directionUp, "directionDown": .directionDown,
        "success": .success, "failure": .failure, "retry": .retry, "start": .start, "stop": .stop, "click": .click
    ]

    static let script = """
        (() => {
          const call = (method, args = {}) =>
            window.webkit.messageHandlers.watchBridge.postMessage({ method, arguments: args });
          Object.defineProperty(window, 'WatchBridge', { value: Object.freeze({
            version: 2,
            hapticTypes: Object.freeze(['notification','directionUp','directionDown','success','failure','retry','start','stop','click']),
            haptic: type => call('haptic', {type}),
            keyboard: (options = {}) => call('keyboard', options),
            location: () => call('location'),
            motion: () => call('motion'),
            device: () => call('device'),
            map: (data = {}) => call('map', data),
            closeMap: () => call('closeMap'),
            firstPaint: () => call('firstPaint'),
            addEventListener: (...args) => window.addEventListener(...args),
            removeEventListener: (...args) => window.removeEventListener(...args)
          }) });
        })();
        """

    func load(_ url: URL, resetCrashCount: Bool = true) {
        let current = UUID()
        generation = current
        currentURL = url
        terminatedWhileInactive = false
        if resetCrashCount {
            crashRecoveryCount = 0
            lastCrashTime = .distantPast
        }
        finishKeyboard(nil)
        map = nil
        error = nil
        isLoading = true
        webView = MakeWebContainer(url, Self.script) { [weak self] message in
            DispatchQueue.main.async {
                guard let self, self.generation == current else { return }
                self.error = message
                if let message {
                    self.isLoading = false
                    log.error("WebKit: \(message, privacy: .private)")
                } else {
                    self.isLoading = false
                    self.flushPendingDeepLink()
                    log.notice("HTTPS page loaded")
                }
            }
        } _: { [weak self] loading in
            DispatchQueue.main.async {
                guard let self, self.generation == current else { return }
                self.isLoading = loading
            }
        } _: { [weak self] in
            DispatchQueue.main.async {
                guard let self, self.generation == current else { return }
                self.handleTermination()
            }
        } _: { [weak self] method, arguments, reply in
            guard let self, self.generation == current else { return reply(nil, "網頁已切換。") }
            self.receive(method, arguments: arguments, reply: reply)
        }
    }

    func activate() {
        isActive = true
        sensors.start()
    }

    func markInactive() {
        isActive = false
    }

    func deactivate() {
        isActive = false
        sensors.stop()
    }

    func handleWake(fallbackURL: URL) {
        isActive = true
        let now = Date()
        guard now.timeIntervalSince(lastWakeAttempt) > 0.4 else { return }
        lastWakeAttempt = now

        let target = currentURL ?? fallbackURL
        if terminatedWhileInactive || webView == nil || error != nil {
            terminatedWhileInactive = false
            log.notice("Reloading web view on wake")
            load(target)
            return
        }
        guard !isLoading, let container = webView else { return }
        let current = generation
        WakeWebContainer(container) { [weak self] needsReload in
            DispatchQueue.main.async {
                guard let self, self.generation == current else { return }
                if needsReload {
                    log.notice("Wake probe detected unresponsive or blank web view; reloading")
                    self.load(target)
                } else {
                    log.notice("Wake recovery completed")
                }
            }
        }
    }

    private func handleTermination() {
        if !isActive {
            terminatedWhileInactive = true
            log.notice("WebKit content process terminated while inactive; deferring reload until wake")
            return
        }
        let now = Date()
        if now.timeIntervalSince(lastCrashTime) > 15 {
            crashRecoveryCount = 0
        }
        lastCrashTime = now
        if crashRecoveryCount < 2, let target = currentURL {
            crashRecoveryCount += 1
            log.notice("WebKit content process terminated; auto-reloading (attempt \(self.crashRecoveryCount))")
            load(target, resetCrashCount: false)
            return
        }
        isLoading = false
        error = "網頁內容已停止執行。"
        log.error("WebKit: 網頁內容已停止執行。")
    }

    private func receive(_ method: String, arguments: [AnyHashable: Any], reply: @escaping WatchBridgeReply) {
        switch method {
        case "haptic":
            guard let name = arguments["type"] as? String, let type = Self.haptics[name] else {
                return reply(nil, "不支援此觸覺回饋類型。")
            }
            WKInterfaceDevice.current().play(type)
            log.notice("Haptic: \(name, privacy: .public)")
            reply(true, nil)
        case "keyboard":
            guard keyboard == nil else { return reply(nil, "鍵盤已開啟。") }
            let prompt = (arguments["prompt"] as? String).map { String($0.prefix(60)) } ?? "輸入文字"
            let initial = (arguments["initial"] as? String).map { String($0.prefix(256)) } ?? ""
            keyboard = KeyboardRequest(prompt: prompt, initial: initial, reply: reply)
            log.notice("Native keyboard requested")
        case "location": sensors.readLocation(reply)
        case "motion": reply(sensors.readMotion(), nil)
        case "device": reply(sensors.readDevice(), nil)
        case "map":
            // A second call while the map is open updates it in place (live bus positions).
            guard let data = TransitMapData(arguments, id: map?.id ?? UUID()) else {
                return reply(nil, "沒有可顯示的地圖資料。")
            }
            if map == nil { log.notice("Native map opened") }
            map = data
            reply(true, nil)
        case "closeMap":
            closeMap()
            reply(true, nil)
        case "firstPaint":
            isLoading = false
            if let webView { RevealWebContainer(webView) }
            flushPendingDeepLink()
            reply(true, nil)
        default: reply(nil, "不支援此手錶功能。")
        }
    }

    func finishKeyboard(_ value: String?) {
        let request = keyboard
        keyboard = nil
        request?.reply(value.map { String($0.prefix(256)) as Any } ?? NSNull(), nil)
        if request != nil { log.notice("Native keyboard completed; submitted: \(value != nil)") }
    }

    func closeMap() {
        guard map != nil else { return }
        map = nil
        log.notice("Native map closed")
        if let webView { SendWebEvent(webView, "window.dispatchEvent(new CustomEvent('mapclosed'))") }
    }

    func crownDelta(_ delta: Double) {
        guard let webView, delta.isFinite, delta != 0 else { return }
        log.notice("Crown delta: \(delta)")
        SendWebEvent(webView, "window.dispatchEvent(new CustomEvent('crown', {detail:{delta:\(delta)}}))")
    }

    func handleDeepLink(_ url: URL) {
        guard url.scheme?.lowercased() == "watchbrowser",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return }
        var payload: [String: String] = [:]
        for item in components.queryItems ?? [] {
            if let value = item.value {
                payload[item.name] = value
            }
        }
        if let host = components.host, !host.isEmpty {
            payload["host"] = host
        }
        pendingDeepLink = payload
        if !isLoading {
            flushPendingDeepLink()
        }
    }

    private func flushPendingDeepLink() {
        guard let webView, let payload = pendingDeepLink,
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        pendingDeepLink = nil
        SendWebEvent(webView, "window.dispatchEvent(new CustomEvent('deeplink', {detail:\(json)}))")
    }
}
