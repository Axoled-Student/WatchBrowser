import OSLog
import SwiftUI
import WatchKit

private let log = Logger(subsystem: "xyz.598787.watchbrowser", category: "WatchBridge")

@MainActor
final class WatchBridge: ObservableObject {
    @Published private(set) var webView: NSObject?
    @Published private(set) var error: String?
    @Published var keyboard: KeyboardRequest?
    private let sensors = WatchSensors()
    private var generation = UUID()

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
            version: 1,
            hapticTypes: Object.freeze(['notification','directionUp','directionDown','success','failure','retry','start','stop','click']),
            haptic: type => call('haptic', {type}),
            keyboard: (options = {}) => call('keyboard', options),
            location: () => call('location'),
            motion: () => call('motion'),
            device: () => call('device'),
            addEventListener: (...args) => window.addEventListener(...args),
            removeEventListener: (...args) => window.removeEventListener(...args)
          }) });
        })();
        """

    func load(_ url: URL) {
        let current = UUID()
        generation = current
        finishKeyboard(nil)
        error = nil
        webView = MakeWebContainer(url, Self.script) { [weak self] message in
            DispatchQueue.main.async {
                guard let self, self.generation == current else { return }
                self.error = message
                if let message { log.error("WebKit: \(message, privacy: .private)") }
                else { log.notice("HTTPS page loaded") }
            }
        } _: { [weak self] method, arguments, reply in
            guard let self, self.generation == current else { return reply(nil, "The page was replaced.") }
            self.receive(method, arguments: arguments, reply: reply)
        }
    }

    func activate() { sensors.start() }
    func deactivate() { sensors.stop() }

    private func receive(_ method: String, arguments: [AnyHashable: Any], reply: @escaping WatchBridgeReply) {
        switch method {
        case "haptic":
            guard let name = arguments["type"] as? String, let type = Self.haptics[name] else {
                return reply(nil, "Unsupported haptic type.")
            }
            WKInterfaceDevice.current().play(type)
            log.notice("Haptic: \(name, privacy: .public)")
            reply(true, nil)
        case "keyboard":
            guard keyboard == nil else { return reply(nil, "The keyboard is already open.") }
            let prompt = (arguments["prompt"] as? String).map { String($0.prefix(60)) } ?? "Enter text"
            let initial = (arguments["initial"] as? String).map { String($0.prefix(256)) } ?? ""
            keyboard = KeyboardRequest(prompt: prompt, initial: initial, reply: reply)
            log.notice("Native keyboard requested")
        case "location": sensors.readLocation(reply)
        case "motion": reply(sensors.readMotion(), nil)
        case "device": reply(sensors.readDevice(), nil)
        default: reply(nil, "Unknown WatchBridge method.")
        }
    }

    func finishKeyboard(_ value: String?) {
        let request = keyboard
        keyboard = nil
        request?.reply(value.map { String($0.prefix(256)) as Any } ?? NSNull(), nil)
        if request != nil { log.notice("Native keyboard completed; submitted: \(value != nil)") }
    }

    func crownDelta(_ delta: Double) {
        guard let webView, delta.isFinite, delta != 0 else { return }
        log.notice("Crown delta: \(delta)")
        SendWebEvent(webView, "window.dispatchEvent(new CustomEvent('crown', {detail:{delta:\(delta)}}))")
    }
}
