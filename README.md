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

Based on the public transit flows and response contracts in [Yet Another Bus App](https://github.com/YetAnotherBusDeveloper/yetanotherbusapp/tree/87dd3a45c63d35be37e523ced682c84d7b29fd7c), notably its route search, stops, realtime ETA, and nearby-stop requests. The watch front end is a new HTML/CSS/JS implementation, not a Flutter bundle or a copy of the upstream UI. It adapts those flows to direction selection, explicit refresh, local route/stop favorites, native watch input, crown scrolling, and a compact diagnostics screen. Maps, accounts, announcements, downloads, and the upstream device database are not ported.

The Worker proxies four GET endpoints to Yet Another Bus App's default API, `https://bus.avianjay.sbs`; `https://busapp.avianjay.sbs` is its web front end, not its JSON API. Set `UPSTREAM_BASE` in `web/wrangler.jsonc` and redeploy to use a compatible server. Live API data is labeled **即時**; fallback fixtures are labeled **示範** and are not transit advice. Add `?demo=1` to use fixtures, or set `DATA_MODE` to `auto`, `mock`, or `live`. Nearby sends coordinates and the selected city to the Worker; these requests are not cached.

## Adding an app

Add a module under `web/public/apps/` that exports an opener accepting a back callback. Use `section(title, back)` and the helpers in `web/public/ui.js` to render its screen. Import the module and register its Traditional Chinese name, summary, and opener in the `apps` array in `web/public/app.js`; pass `launcher` as the back callback. The shell handles Digital Crown scrolling for every app.

```sh
node --test web/worker.test.mjs
cd web
npx wrangler@4.169.0 dev
```

See [WatchBridge API](docs/WatchBridge-API.md), [Windows hosting and sideloading](docs/Windows-Guide.md), and [simulator screenshots and logs](docs/Simulator-Verification.md).

## Device limitations

This uses private WebKit and SwiftUI hosting interfaces. Xcode has no watchOS WebKit linker stub; the binary loads the framework at runtime. The simulator target for the original **Apple Watch Ultra (49 mm)** is watchOS **26.5**; watchOS 27 does not accept that model's simulator profile. The unsigned watchOS 26.0+ device build includes `arm64_32`; signing, installation, WebKit sandbox access, hardware sensors, and physical haptics on a physical Ultra are not proven by simulator tests.
