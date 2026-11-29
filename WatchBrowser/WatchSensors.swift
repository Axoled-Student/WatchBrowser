import CoreLocation
import CoreMotion
import WatchKit

@MainActor
final class WatchSensors: NSObject, @preconcurrency CLLocationManagerDelegate {
    private lazy var location = CLLocationManager()
    private let motion = CMMotionManager()
    private let altimeter = CMAltimeter()
    private var altitude: CMAltitudeData?
    private var heading: CLHeading?
    private var locationReply: WatchBridgeReply?
    private var locationTimeout: Task<Void, Never>?

    func start() {
        WKInterfaceDevice.current().isBatteryMonitoringEnabled = true
        location.delegate = self
        location.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        #if !targetEnvironment(simulator)
        if motion.isDeviceMotionAvailable { motion.startDeviceMotionUpdates() }
        if CMAltimeter.isRelativeAltitudeAvailable() {
            altimeter.startRelativeAltitudeUpdates(to: .main) { [weak self] data, _ in
                self?.altitude = data
            }
        }
        #endif
    }

    func stop() {
        motion.stopDeviceMotionUpdates()
        altimeter.stopRelativeAltitudeUpdates()
        altitude = nil
        finishLocation(nil, "Location request cancelled.")
        WKInterfaceDevice.current().isBatteryMonitoringEnabled = false
    }

    func readLocation(_ reply: @escaping WatchBridgeReply) {
        guard locationReply == nil else { return reply(nil, "A location request is already running.") }
        #if targetEnvironment(simulator)
        let timeout: Duration = .seconds(4)
        #else
        let timeout: Duration = .seconds(30)
        #endif
        locationReply = reply
        locationTimeout = Task { [weak self] in
            try? await Task.sleep(for: timeout)
            guard !Task.isCancelled else { return }
            self?.locationUnavailable("Location timed out.")
        }
        requestAuthorizedLocation()
    }

    private func requestAuthorizedLocation() {
        guard locationReply != nil else { return }
        switch location.authorizationStatus {
        case .notDetermined: location.requestWhenInUseAuthorization()
        case .authorizedAlways, .authorizedWhenInUse:
            if CLLocationManager.headingAvailable() { location.startUpdatingHeading() }
            location.startUpdatingLocation()
        default: locationUnavailable("Location permission is unavailable.")
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        requestAuthorizedLocation()
    }

    func locationManager(_ manager: CLLocationManager, didUpdateHeading newHeading: CLHeading) {
        heading = newHeading
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let position = locations.last, position.horizontalAccuracy >= 0 else { return }
        let compass = heading.flatMap { $0.headingAccuracy >= 0 ? ($0.trueHeading >= 0 ? $0.trueHeading : $0.magneticHeading) : nil }
        let direction = compass ?? (position.course >= 0 ? position.course : nil)
        finishLocation([
            "latitude": position.coordinate.latitude, "longitude": position.coordinate.longitude,
            "altitude": position.verticalAccuracy >= 0 ? position.altitude as Any : NSNull(),
            "heading": direction.map { $0 as Any } ?? NSNull(),
            "accuracy": position.horizontalAccuracy, "mock": false
        ], nil)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let code = (error as? CLError)?.code
        if code == .denied {
            return locationUnavailable("Location permission is unavailable.")
        }
        #if !targetEnvironment(simulator)
        if code != .locationUnknown {
            finishLocation(nil, error.localizedDescription)
        }
        #endif
    }

    private func locationUnavailable(_ error: String) {
        #if targetEnvironment(simulator)
        finishLocation(["latitude": 25.0478, "longitude": 121.5170, "altitude": 10,
                        "heading": 90, "accuracy": 5, "mock": true], nil)
        #else
        finishLocation(nil, error)
        #endif
    }

    private func finishLocation(_ value: [String: Any]?, _ error: String?) {
        guard let reply = locationReply else { return }
        locationReply = nil
        locationTimeout?.cancel()
        locationTimeout = nil
        location.stopUpdatingLocation()
        location.stopUpdatingHeading()
        heading = nil
        reply(value, error)
    }

    func readMotion() -> [String: Any] {
        #if targetEnvironment(simulator)
        return ["accelerometer": ["x": 0.02, "y": 0.04, "z": 0.98],
                "gyroscope": ["x": 0.01, "y": 0.03, "z": 0.0],
                "pressure": 101.3, "relativeAltitude": 0.4, "mock": true]
        #else
        let sample = motion.deviceMotion
        return [
            "accelerometer": sample.map {
                ["x": $0.userAcceleration.x + $0.gravity.x,
                 "y": $0.userAcceleration.y + $0.gravity.y,
                 "z": $0.userAcceleration.z + $0.gravity.z] as Any
            } ?? NSNull(),
            "gyroscope": sample.map { ["x": $0.rotationRate.x, "y": $0.rotationRate.y, "z": $0.rotationRate.z] as Any } ?? NSNull(),
            "pressure": altitude.map { $0.pressure as Any } ?? NSNull(),
            "relativeAltitude": altitude.map { $0.relativeAltitude as Any } ?? NSNull(),
            "mock": false
        ]
        #endif
    }

    func readDevice() -> [String: Any] {
        #if targetEnvironment(simulator)
        return ["batteryLevel": 0.82, "batteryState": "unplugged", "mock": true]
        #else
        let watch = WKInterfaceDevice.current()
        let state: String
        switch watch.batteryState {
        case .charging: state = "charging"
        case .full: state = "full"
        case .unplugged: state = "unplugged"
        default: state = "unknown"
        }
        return ["batteryLevel": watch.batteryLevel >= 0 ? watch.batteryLevel as Any : NSNull(),
                "batteryState": state, "mock": false]
        #endif
    }
}
