# WatchBrowser

A personal, standalone Apple Watch web container and a Taiwan bus web app. The watch opens [applewatch.598787.xyz](https://applewatch.598787.xyz) without browser chrome. Update the hosted web UI without rebuilding the watch binary.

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

The Worker proxies four bounded GET endpoints to Yet Another Bus App's default backend, `https://bus.avianjay.sbs`. Set the Worker variable `UPSTREAM_BASE` in `web/wrangler.jsonc` and redeploy to use a compatible server implementing the same `/api/v1` endpoints and response formats. No API key is configured or needed for demo mode. The default backend returned HTTP 530 during verification, so the deployment used the automatic, visibly labeled **DEMO** fixtures (illustrative times, not transit advice). A successful upstream call is labeled **LIVE**. Use `?demo=1` on the main URL for deterministic fixtures; Worker variable `DATA_MODE` accepts `auto`, `mock`, and `live`. Nearby sends GPS coordinates and the selected city to the Worker; these requests are not cached.

```sh
node --test web/worker.test.mjs
cd web
npx wrangler@4.169.0 dev
```

See [WatchBridge API](docs/WatchBridge-API.md), [Windows hosting and sideloading](docs/Windows-Guide.md), and [simulator screenshots and logs](docs/Simulator-Verification.md).

## Device limitations

This uses private WebKit and SwiftUI hosting interfaces. Xcode has no watchOS WebKit linker stub; the binary loads the framework at runtime. Tested on the watchOS 27.0 simulator using **Apple Watch Ultra 2 (49 mm)** because that runtime rejects the original Ultra profile. The unsigned watchOS 26.0+ device build includes `arm64_32`; signing, installation, WebKit sandbox access, hardware sensors, and physical haptics on Ultra 1 are not proven by simulator tests.
