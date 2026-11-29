import MapKit
import SwiftUI

struct TransitMapData: Identifiable, Equatable {
    struct Place: Identifiable, Equatable {
        let id: Int
        let coordinate: CLLocationCoordinate2D
        let name: String
        var detail = ""
        var near = false

        static func == (a: Place, b: Place) -> Bool {
            a.id == b.id && a.name == b.name && a.detail == b.detail && a.near == b.near &&
                a.coordinate.latitude == b.coordinate.latitude && a.coordinate.longitude == b.coordinate.longitude
        }
    }

    let id: UUID
    let title: String
    let routes: [[CLLocationCoordinate2D]]
    let stops: [Place]
    let buses: [Place]
    let showsUser: Bool
    let origin: CLLocationCoordinate2D?

    static func == (a: TransitMapData, b: TransitMapData) -> Bool {
        a.id == b.id && a.title == b.title && a.stops == b.stops && a.buses == b.buses &&
            a.showsUser == b.showsUser && a.routes.map(\.count) == b.routes.map(\.count)
    }

    /// Returns nil when the payload has nothing to draw.
    init?(_ arguments: [AnyHashable: Any], id: UUID) {
        func coordinate(_ value: Any?) -> CLLocationCoordinate2D? {
            let pair: [Any]
            if let list = value as? [Any] { pair = list }
            else if let item = value as? [AnyHashable: Any], let lat = item["lat"], let lon = item["lon"] { pair = [lat, lon] }
            else { return nil }
            guard pair.count >= 2, let lat = (pair[0] as? NSNumber)?.doubleValue,
                  let lon = (pair[1] as? NSNumber)?.doubleValue else { return nil }
            let point = CLLocationCoordinate2D(latitude: lat, longitude: lon)
            return CLLocationCoordinate2DIsValid(point) ? point : nil
        }
        func places(_ key: String, limit: Int) -> [Place] {
            ((arguments[key] as? [Any]) ?? []).prefix(limit).enumerated().compactMap { index, value in
                guard let point = coordinate(value) else { return nil }
                let name = ((value as? [AnyHashable: Any])?["name"] as? String).map { String($0.prefix(40)) } ?? ""
                let item = value as? [AnyHashable: Any]
                return Place(id: index, coordinate: point, name: name,
                             detail: (item?["detail"] as? String).map { String($0.prefix(60)) } ?? "",
                             near: item?["near"] as? Bool ?? false)
            }
        }
        self.id = id
        title = (arguments["title"] as? String).map { String($0.prefix(40)) } ?? "地圖"
        let lines = (arguments["routes"] as? [[Any]]) ?? [(arguments["route"] as? [Any]) ?? []]
        routes = lines.prefix(8).map { $0.prefix(5000).compactMap(coordinate) }.filter { $0.count > 1 }
        stops = places("stops", limit: 300)
        buses = places("buses", limit: 100)
        showsUser = arguments["showsUser"] as? Bool ?? false
        origin = coordinate(arguments["origin"])
        if routes.isEmpty && stops.isEmpty && buses.isEmpty && !showsUser { return nil }
    }
}

struct TransitMapScreen: View {
    let data: TransitMapData
    let close: () -> Void
    @State private var camera: MapCameraPosition
    @State private var overview = false
    @State private var selected: Int?

    init(data: TransitMapData, close: @escaping () -> Void) {
        self.data = data
        self.close = close
        _camera = State(initialValue: Self.nearby(data))
    }

    private static func nearby(_ data: TransitMapData) -> MapCameraPosition {
        if let origin = data.origin {
            return .region(MKCoordinateRegion(center: origin, latitudinalMeters: 700, longitudinalMeters: 700))
        }
        return .automatic
    }

    private static let routeColor = Color(red: 0.2, green: 0.84, blue: 0.55)

    var body: some View {
        Map(position: $camera, selection: $selected) {
            ForEach(data.routes.indices, id: \.self) { index in
                MapPolyline(coordinates: data.routes[index])
                    .stroke(Self.routeColor, style: StrokeStyle(lineWidth: 5, lineCap: .round, lineJoin: .round))
            }
            ForEach(data.stops) { stop in
                Annotation(stop.name, coordinate: stop.coordinate, anchor: .center) {
                    Circle()
                        .fill(.white)
                        .stroke(Self.routeColor, lineWidth: data.stops.count > 30 ? 2 : 3)
                        .frame(width: dot(stop.id), height: dot(stop.id))
                }
                .annotationTitles(selected == stop.id ? .visible : .hidden)
                .tag(stop.id)
            }
            ForEach(data.buses.sorted { !$0.near && $1.near }) { bus in
                Annotation(bus.name, coordinate: bus.coordinate, anchor: .center) {
                    Image(systemName: "bus.fill")
                        .font(.system(size: selected == Self.busTag + bus.id ? 16 : 13, weight: .bold))
                        .foregroundStyle(.black)
                        .padding(5)
                        .background(bus.near ? Color.pink : .orange, in: Circle())
                        .overlay(Circle().stroke(.white, lineWidth: 1.5))
                }
                .annotationTitles(.hidden)
                .tag(Self.busTag + bus.id)
            }
            if data.showsUser { UserAnnotation() }
        }
        .mapStyle(.standard(pointsOfInterest: .excludingAll, showsTraffic: false))
        .mapControls { }
        .ignoresSafeArea()
        .overlay(alignment: .top) {
            if let caption {
                VStack(spacing: 0) {
                    Text(caption.0).font(.system(size: 14, weight: .semibold))
                    if !caption.1.isEmpty { Text(caption.1).font(.system(size: 12)) }
                }
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(.horizontal, 10)
                .padding(.vertical, 3)
                .background(.black.opacity(0.75), in: RoundedRectangle(cornerRadius: 12))
                .padding(.top, 2)
                .padding(.horizontal, 8)
                .allowsHitTesting(false)
            }
        }
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("關閉", systemImage: "xmark", action: close)
            }
            if data.origin != nil {
                ToolbarItem(placement: .bottomBar) {
                    Button(overview ? "回到我的位置" : "顯示全部", systemImage: overview ? "location.fill" : "map") {
                        overview.toggle()
                        withAnimation { camera = overview ? .automatic : Self.nearby(data) }
                    }
                }
            }
        }
        .navigationTitle(data.title)
    }

    private func dot(_ id: Int) -> CGFloat {
        selected == id ? 16 : data.stops.count > 30 ? 7 : 11
    }

    private static let busTag = 10_000

    private var caption: (String, String)? {
        if let selected, let bus = data.buses.first(where: { Self.busTag + $0.id == selected }) {
            return (bus.name.isEmpty ? "公車" : bus.name, bus.near && !bus.detail.isEmpty ? "\(bus.detail) · 最近" : bus.detail)
        }
        if let selected, let stop = data.stops.first(where: { $0.id == selected }), !stop.name.isEmpty {
            return (stop.name, "")
        }
        return data.buses.isEmpty ? nil : ("\(data.buses.count) 輛公車", "")
    }
}
