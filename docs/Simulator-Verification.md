# Simulator and live API verification

The **original Apple Watch Ultra (49 mm)** simulator running **watchOS 26.5** loaded `https://applewatch.598787.xyz` through the runtime-loaded WebKit engine. The deployed Worker returned `source: "live"` for route search, route stops, realtime, and nearby. One API sample for `307莒光往撫遠街` was `港尾` at 50 seconds; Taipei nearby returned `臺北車站(鄭州)`. Arrival times are snapshots.

Screenshots are 410 × 502. The redesigned launcher and transit screens use larger type, high-contrast controls, and a reserved system-clock area.

| Flow | Evidence |
| --- | --- |
| Fullscreen launcher with 公車 first and a separate 感測器診斷 entry | [Launcher](screenshots/01-home.png) |
| Enter and submit route 307 using native text input | [Watch keyboard](screenshots/02-native-keyboard.png) · [Search result](screenshots/03-route-search.png) |
| Load live arrival statuses and show larger arrival times on route cards | [Route 307 ETAs](screenshots/04-route-eta.png) · [綠3 arrival cards](screenshots/14-route-eta-cards.png) |
| Request nearby stops using simulator GPS | [Nearby stops](screenshots/06-nearby.png) |
| Inspect the native bridge replies | [Motion](screenshots/07-bridge-motion.png) · [Battery](screenshots/08-bridge-battery.png) · [GPS](screenshots/09-bridge-gps.png) |
| See live arrival times for the two seeded stops | [Taichung favorites](screenshots/10-taichung-favorites.png) |
| Plot the 綠3 route, stops, and live buses without street tiles | [Route map](screenshots/11-route-map.png) · [Zoomed route map](screenshots/12-route-map-zoom.png) |
| Plot simulator location, stops, and live buses near Taipei Main Station | [Nearby map](screenshots/13-nearby-map.png) |

Both seeded favorites use **臺中高工(高工路)**: 綠3 toward **臺中市議會** (`TXG4030`, path `0`, stop `21815`) and 73 toward **統聯轉運站** (`TXG73`, path `1`, stop `21938`). The favorites screenshot shows live snapshots of **11分** and **20分**. Favorites, route details, and nearby route cards show arrival times in large type to the right of the route number, with the direction and stop below. The live/demo badge remains in the header.

The YABus OAuth server rejected the WatchBrowser redirect with `Invalid web redirect URI.`; the official web redirect reached the Discord authorization step without credentials. Account sync was not enabled. **我的收藏 → 備份匯入** instead imports route and boarding-stop favorites from a v2 JSON backup into local storage. Automated tests exercise this schema and the map endpoints.

Search, arrival statuses, and nearby results displayed **即時**. After allowing location access and running `xcrun simctl location <udid> set 25.0478,121.5170`, Nearby showed the Taipei coordinates and live stops; diagnostics showed **模擬資料：否** (`mock: false`). Motion and battery still use simulator fixtures. The app-owned UI is Traditional Chinese; the native system keyboard controls follow the watch's language settings.

Selected messages from the simulator unified log, subsystem `xyz.598787.watchbrowser` (watch local time):

```text
01:04:11.632  HTTPS page loaded
01:04:29.837  Haptic: click
01:05:13.431  Native keyboard completed; submitted: true
01:05:33.644  Haptic: success
```

The [Crown scrolling screenshot](screenshots/05-crown-scroll.png) is from the earlier Ultra 2/watchOS 27 run. On Ultra 1/watchOS 26.5, scrolling over the simulator's Crown bezel moved the favorites list and zoomed the map via WebKit scrolling. This produced watchOS Crown Sequencer messages, but no native WatchBridge `Crown delta:` was captured on Ultra 1. The on-screen zoom control also worked. Neither run verifies signing, installation, sensor hardware, or tactile haptics on a physical watch.
