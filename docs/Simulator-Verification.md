# Simulator verification

The Apple Watch Ultra 2 (49 mm) simulator running watchOS 27.0 opened the deployed app at `https://applewatch.598787.xyz`. Screenshots are 410 × 502. The system clock can overlay web content during scrolling even though the container has no browser chrome.

| Flow | Evidence |
| --- | --- |
| Fullscreen landing page | [Home](screenshots/01-home.png) |
| Enter and submit route 307 using native text input | [Watch keyboard](screenshots/02-native-keyboard.png) · [Search result](screenshots/03-route-search.png) |
| Load and scroll the arrival list | [Route ETAs](screenshots/04-route-eta.png) · [After Crown rotation](screenshots/05-crown-scroll.png) |
| Request nearby stops using simulator GPS | [Nearby stops](screenshots/06-nearby.png) |
| Inspect the native bridge replies | [Motion](screenshots/07-bridge-motion.png) · [Battery](screenshots/08-bridge-battery.png) · [GPS](screenshots/09-bridge-gps.png) |

ETA data was labeled **DEMO** because the upstream API returned HTTP 502. Simulated GPS used Taipei coordinates (25.0478, 121.5170); simulator sensor payloads are marked `mock`. These checks do not verify live transit data or physical sensors and haptic output.

Selected messages from the simulator unified log, subsystem `xyz.598787.watchbrowser` (watch local time):

```text
00:19:35.468  HTTPS page loaded
00:20:01.699  Native keyboard requested
00:21:17.633  Native keyboard completed; submitted: true
00:21:43.577  Haptic: success
00:21:55.554  Haptic: retry
00:24:19.732  Crown delta: 0.021429
00:24:19.769  Haptic: click
00:24:51.770  Haptic: notification
```
