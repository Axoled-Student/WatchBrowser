# WatchBridge API v1

`window.WatchBridge` is injected at document start in the top frame only. It is available to pages on the exact configured HTTPS origin (including port). Top-level cross-origin navigation and popups are blocked. Methods are asynchronous; programming errors, unavailable services, and denied device permissions reject the returned Promise unless otherwise stated.

| Method | Input | Resolved value |
| --- | --- | --- |
| `haptic(type)` | One of `notification`, `directionUp`, `directionDown`, `success`, `failure`, `retry`, `start`, `stop`, `click` | `true` when WatchKit accepts the request. This does not imply the simulator emits physical feedback. |
| `keyboard(options?)` | Object with optional `prompt` (up to 60 characters) and `initial` (up to 256 characters) | Submitted string (up to 256 characters), or `null` if cancelled. Native watchOS input picker offers the available keyboard, dictation, or Scribble for the device and locale. Only one request can be open. |
| `location()` | None | `{latitude, longitude, altitude, heading, accuracy, mock}`. WGS84 latitude/longitude, altitude and horizontal accuracy in metres, heading in degrees from north. Unavailable altitude/heading is `null`; permission or fix failure rejects. |
| `motion()` | None | `{accelerometer, gyroscope, pressure, relativeAltitude, mock}`. Accelerometer axes in g (gravity included), gyro axes in rad/s, barometer in kPa, relative altitude in metres. Unavailable fields are `null`. |
| `device()` | None | `{batteryLevel, batteryState, mock}`. Battery level is a fraction in `[0, 1]`, or `null`; state is `charging`, `full`, `unplugged`, or `unknown`. |

`version` is `1`; `hapticTypes` is the read-only array of accepted types. HealthKit is optional and not implemented.

The simulator returns deterministic sensor values from a compile-time fallback, including a Taipei Main Station GPS fix. Simulator location set with `simctl` does not override this fixture.

## Events

`addEventListener(type, handler, options?)` and `removeEventListener(type, handler, options?)` delegate to `window`. The native **`crown`** event is a `CustomEvent` with `detail: {delta: number}`. It reports the signed, incremental native crown value, not pixels or physical degrees. Positive scrolls down by convention; the page owns the scroll sensitivity and haptic cadence.

```js
const bridge = window.WatchBridge;
if (bridge) {
  bridge.addEventListener("crown", ({ detail: { delta } }) => window.scrollBy(0, delta * 240));
  const query = await bridge.keyboard({ prompt: "Bus route" });
  if (query !== null) await bridge.haptic("success");
  const gps = await bridge.location();
}
```
