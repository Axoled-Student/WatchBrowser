# Simulator and live API verification

The **original Apple Watch Ultra (49 mm)** simulator running **watchOS 26.5** loaded `https://applewatch.598787.xyz` through the runtime-loaded WebKit engine. The deployed Worker returned `source: "live"` for route search, route stops, realtime, and nearby. One API sample for `307莒光往撫遠街` was `港尾` at 50 seconds; Taipei nearby returned `臺北車站(鄭州)`. Arrival times are snapshots.

Screenshots are 410 × 502. The system clock can overlay web content during scrolling even though the container has no browser chrome.

| Flow | Evidence |
| --- | --- |
| Fullscreen launcher with 公車 first and a separate 感測器診斷 entry | [Launcher](screenshots/01-home.png) |
| Enter and submit route 307 using native text input | [Watch keyboard](screenshots/02-native-keyboard.png) · [Search result](screenshots/03-route-search.png) |
| Load live arrival statuses for route 307 | [Route ETAs](screenshots/04-route-eta.png) |
| Request nearby stops using simulator GPS | [Nearby stops](screenshots/06-nearby.png) |
| Inspect the native bridge replies | [Motion](screenshots/07-bridge-motion.png) · [Battery](screenshots/08-bridge-battery.png) · [GPS](screenshots/09-bridge-gps.png) |

Search, arrival statuses, and nearby results displayed **即時**. After allowing location access and running `xcrun simctl location <udid> set 25.0478,121.5170`, Nearby showed the Taipei coordinates and live stops; diagnostics showed **模擬資料：否** (`mock: false`). Motion and battery still use simulator fixtures. The app-owned UI is Traditional Chinese; the native system keyboard controls follow the watch's language settings.

Selected messages from the simulator unified log, subsystem `xyz.598787.watchbrowser` (watch local time):

```text
01:04:11.632  HTTPS page loaded
01:04:29.837  Haptic: click
01:05:13.431  Native keyboard completed; submitted: true
01:05:33.644  Haptic: success
```

The [Crown scrolling screenshot](screenshots/05-crown-scroll.png) is from the earlier Ultra 2/watchOS 27 run. Touch scrolling was exercised on the original Ultra simulator; Crown scrolling was not reverified on that profile. Neither run verifies signing, installation, sensor hardware, or tactile haptics on a physical watch.
