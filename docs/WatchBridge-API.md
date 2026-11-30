# WatchBridge API v2

`window.WatchBridge` is injected at document start in the top frame only. It is available to pages on the exact configured HTTPS origin (including port). Top-level cross-origin navigation and popups are blocked. Methods are asynchronous; programming errors, unavailable services, and denied device permissions reject the returned Promise unless otherwise stated.

| Method | Input | Resolved value |
| --- | --- | --- |
| `haptic(type)` | One of `notification`, `directionUp`, `directionDown`, `success`, `failure`, `retry`, `start`, `stop`, `click` | `true` when WatchKit accepts the request. This does not imply the simulator emits physical feedback. |
| `keyboard(options?)` | Object with optional `prompt` (up to 60 characters) and `initial` (up to 256 characters) | Submitted string (up to 256 characters), or `null` if cancelled. Native watchOS input picker offers the available keyboard, dictation, or Scribble for the device and locale. Only one request can be open. |
| `map(data)` | Object with `title`, `route` (`[lat, lon]` pairs) or `routes` (several such lines), `stops` (`{lat, lon, name}`), `buses` (`{lat, lon, name, detail, near}`; `detail` shows when the bus is tapped, `near` colors it pink; the favorites map sets it on the bus arriving soonest at a favorite stop, else the closest one), `showsUser`, and optional `origin` (`[lat, lon]`; the map opens centered there, about 700 m across) | `true`. Opens native Apple Maps (MapKit) over the page, or updates the open map. Rejects if there is nothing to show. Fires a `mapclosed` window event when the user closes it. |
| `closeMap()` | None | `true`. Closes the native map. |
| `location()` | None | `{latitude, longitude, altitude, heading, accuracy, mock}`. WGS84 latitude/longitude, altitude and horizontal accuracy in metres, heading in degrees from north. Unavailable altitude/heading is `null`; permission or fix failure rejects. |
| `motion()` | None | `{accelerometer, gyroscope, pressure, relativeAltitude, mock}`. Accelerometer axes in g (gravity included), gyro axes in rad/s, barometer in kPa, relative altitude in metres. Unavailable fields are `null`. |
| `device()` | None | `{batteryLevel, batteryState, mock}`. Battery level is a fraction in `[0, 1]`, or `null`; state is `charging`, `full`, `unplugged`, or `unknown`. |

`version` is `1`; `hapticTypes` is the read-only array of accepted types. HealthKit is optional and not implemented.

Simulator location comes from CoreLocation (`mock: false`), including coordinates set with `simctl location`. If permission is denied or there is no fix after four seconds, it returns a Taipei Main Station fixture (`mock: true`). Motion and battery still return deterministic simulator fixtures.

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
