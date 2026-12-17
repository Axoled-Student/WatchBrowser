# WatchBrowser

A standalone Apple Watch web container with a Traditional Chinese app launcher. The watch opens [applewatch.598787.xyz](https://applewatch.598787.xyz) without browser chrome. The launcher includes 公車 (bus) and 感測器診斷 (sensor diagnostics). Update the hosted web UI without rebuilding the watch binary.

## Build and run

Requires macOS, Xcode with watchOS SDK and simulator runtime, and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

```sh
xcodegen generate
xcrun simctl list devices watchOS
xcodebuild -project WatchBrowser.xcodeproj -scheme WatchBrowser \
  -destination 'id=WATCH_SIMULATOR_UDID' -derivedDataPath .build/simulator \
  CODE_SIGNING_ALLOWED=NO build
xcrun simctl install WATCH_SIMULATOR_UDID .build/simulator/Build/Products/Debug-watchsimulator/WatchBrowser.app
xcrun simctl launch WATCH_SIMULATOR_UDID xyz.598787.watchbrowser
```

Touch and hold the bottom-right corner to edit the HTTPS URL or reset it to the default. The override survives relaunch. Do not give unfamiliar sites access to the bridge. The system may still show the watch clock; the page owns spacing within the display.

## Transit port

Based on the public transit flows and response contracts in [Yet Another Bus App](https://github.com/YetAnotherBusDeveloper/yetanotherbusapp), the watch UI supports route search, direction selection, arrival times, nearby stops, and local favorites. From a route or nearby results, select **地圖** to see stops and live bus markers. Route maps also show the route path. In the watch app the map is native Apple Maps (MapKit), opened through `WatchBridge.map()` and refreshed every five seconds; tap a stop to see its name. In a browser without the bridge it falls back to a lightweight diagram without street tiles.

The Worker proxies transit GET requests to Yet Another Bus App's default API, `https://bus.avianjay.sbs`; `https://busapp.avianjay.sbs` is its web front end. Set `UPSTREAM_BASE` in `web/wrangler.jsonc` and redeploy to use a compatible server. Live API data is labeled **即時**; fallback fixtures are labeled **示範**. Add `?demo=1` to use fixtures, or set `DATA_MODE` to `auto`, `mock`, or `live`. Nearby sends coordinates and the selected city to the Worker; its response is not cached. Maps use shared non-personal city snapshots, filtered to buses within roughly 1 km before returning them to the watch.

**我的收藏** shows arrival estimates for saved stops, including the one-time seed for **臺中高工(高工路)**: 綠3 toward 臺中市議會 and 73 toward 統聯轉運站. Remove either with its star button; it will not be seeded again on that installation. Favorites, route details, and nearby stops refresh arrival times every five seconds while visible.

### YABus account and backups

Automatic account sync is not connected. The YABus OAuth server accepts its official web app's callback but rejected the WatchBrowser URL with `Invalid web redirect URI.`; the native callback also belongs to YABus. WatchBrowser does not request or store account credentials. If you already have the v2 YABus favorites sync document or its JSON payload, **公車 → 備份匯入** can merge route and boarding-stop favorites into local storage without sending the backup anywhere. This is a one-way import, not an account login or an export tool; group labels, station-only favorites and settings are not imported.

## Adding an app

Add a module under `web/public/apps/` that exports an opener accepting a back callback. Use `section(title, back)` and the helpers in `web/public/ui.js` to render its screen. Register its Traditional Chinese name, icon, theme and opener in the `apps` array in `web/public/app.js`; pass `launcher` as the back callback. The shell handles Digital Crown scrolling unless a screen registers a handler, as the map does for zoom.

```sh
node --test web/worker.test.mjs
cd web
npx wrangler@4.169.0 dev
```

See [WatchBridge API](docs/WatchBridge-API.md), [Self-hosting on your own computer](docs/Self-Host-Guide.md), [Windows hosting and sideloading](docs/Windows-Guide.md), and [simulator screenshots and logs](docs/Simulator-Verification.md).

## Device limitations

This uses private WebKit and SwiftUI hosting interfaces. Xcode has no watchOS WebKit linker stub; the binary loads the framework at runtime. The simulator target for the original **Apple Watch Ultra (49 mm)** is watchOS **26.5**; watchOS 27 does not accept that model's simulator profile. The unsigned watchOS 26.0+ device build includes `arm64_32`; signing, installation, WebKit sandbox access, hardware sensors, and physical haptics on a physical Ultra are not proven by simulator tests.
