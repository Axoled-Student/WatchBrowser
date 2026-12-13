# Authoring Server-Driven WatchOS Widgets

WatchBrowser includes a native WidgetKit extension (`WatchBrowserWidgets`) that renders a JSON view tree returned by the WatchBrowser server (Cloudflare Worker or `node web/server.mjs`).

You can add new widgets, change layouts, colors, data sources, and interactive actions **by editing only the server**—no Xcode build or IPA reinstall is required.

## Quick start: add a widget in 3 steps

1. Create a new module in `web/widgets/<your-widget>.mjs` exporting `meta`, `render(params, family, ctx)`, and optionally `handleAction(action, params, ctx)`.
2. Import and add it to the `WIDGETS` array in `web/widgets/registry.mjs`.
3. Validate with `node --test web/worker.test.mjs` (every registered widget is rendered across all 4 watchOS families and validated against `web/widgets/schema.json`).

## API contract (v1)

| Endpoint | Method | Description |
|---|---|---|
| `/api/widgets/v1/catalog` | `GET` | Returns `{ version: 1, widgets: [meta...] }`. Used by the watch's dynamic widget picker (`AppEntity`). |
| `/api/widgets/v1/render?id=<id>&family=<family>&...` | `GET` | Returns a validated v1 timeline payload `{ version: 1, widgetId, family, reloadAfter, deepLink?, containerBackground?, entries: [...] }`. |
| `/api/widgets/v1/action` | `POST` | JSON body `{ widgetId, action, params? }`. Triggered by `button` / `toggle` taps; returns `{ ok: true, reload: true }`. |

### Supported watchOS families
- `accessoryCircular` — circular complication on watch faces
- `accessoryCorner` — corner complication (use `widgetLabel` for curved outer text)
- `accessoryRectangular` — rectangular complication & Smart Stack cards
- `accessoryInline` — single-line complication above the clock

## Widget module template

```js
export const meta = {
  id: "my-widget",
  name: "My Widget",
  description: "One-line summary shown in the watch widget picker.",
  families: [
    "accessoryRectangular",
    "accessoryCircular",
    "accessoryCorner",
    "accessoryInline"
  ],
  configParams: [
    { key: "label", label: "Label", default: "Hello" }
  ]
};

export async function render(params = {}, family = "accessoryRectangular", ctx = {}) {
  const now = ctx.now ? new Date(ctx.now) : new Date();
  const target = new Date(now.getTime() + 5 * 60_000);
  return {
    version: 1,
    widgetId: meta.id,
    family,
    reloadAfter: target.toISOString(),
    deepLink: "watchbrowser://open?path=/",
    entries: [
      {
        date: now.toISOString(),
        relevance: 0.8,
        view: {
          type: "vstack",
          alignment: "leading",
          spacing: 2,
          children: [
            { type: "text", text: params.label || "Hello", font: "headline", weight: "bold" },
            { type: "date", style: "timer", date: target.toISOString(), font: "title3", color: "cyan", accentable: true }
          ]
        }
      }
    ]
  };
}

export async function handleAction(action, params, ctx) {
  return { ok: true, reload: true };
}
```

## View-tree primitives (v1)

Unknown `type` values render as nothing (`EmptyView`) so newer servers degrade gracefully on older watch apps.

| `type` | Key fields | Notes |
|---|---|---|
| `vstack` | `children[]`, `alignment` (`leading`/`center`/`trailing`), `spacing` | Vertical stack |
| `hstack` | `children[]`, `alignment` (`top`/`center`/`bottom`), `spacing` | Horizontal stack |
| `zstack` | `children[]`, `alignment` | Layered stack |
| `spacer` | `minLength` | Flexible space |
| `text` | `text`, `font`, `fontSize`, `weight`, `design`, `monospacedDigit`, `lineLimit`, `minimumScaleFactor` | Text label |
| `date` | `date` (ISO 8601), `style` (`timer`/`relative`/`offset`/`time`/`date`), text modifiers | Live countdown without reloads |
| `symbol` | `name` (SF Symbol), `renderingMode` (`monochrome`/`hierarchical`/`palette`/`multicolor`), `font` | SF Symbol icon |
| `image` | `url` (HTTPS or LAN HTTP), `contentMode` (`fit`/`fill`) | Pre-fetched by provider (max 4 images, 256 KB each) |
| `gauge` | `value`, `min`, `max`, `style` (`accessoryCircular`/`accessoryCircularCapacity`/`accessoryLinear`/`accessoryLinearCapacity`), `label`, `currentValueLabel`, `minimumValueLabel`, `maximumValueLabel`, `tint` | Native watchOS gauges |
| `progress` | `value` + `min`/`max` OR `startDate` + `endDate`, `style` (`linear`/`circular`), `tint` | Supports live `timerInterval` |
| `widgetLabel` | `child`, `label` (string or node) | Curved text on corner/circular faces |
| `button` | `action`, `actionParams`, `label`, `symbol` | Interactive `Button(intent:)` -> `POST /api/widgets/v1/action` |
| `toggle` | `action`, `actionParams`, `isOn`, `label`, `symbol` | Interactive `Toggle(isOn:intent:)` |
| `link` | `destination` (URL, e.g. `watchbrowser://open?app=bus`), `child` or `label` | Opens URL / deep link |

### Common modifiers (valid on any node)
- `color`: named color (`primary`, `secondary`, `accent`, `red`, `orange`, `yellow`, `green`, `mint`, `teal`, `cyan`, `blue`, `indigo`, `purple`, `pink`, `white`, `gray`, `black`, `clear`) or `#RRGGBB` / `#RRGGBBAA`
- `padding`: number (all edges) or `{ top, bottom, leading, trailing, horizontal, vertical }`
- `frame`: `{ width, height, minWidth, maxWidth, minHeight, maxHeight, alignment }` (`maxWidth`/`maxHeight` accept `"infinity"`)
- `background`, `cornerRadius`, `opacity`
- `accentable`: `true` applies `.widgetAccentable()` for accented watch faces
- `privacySensitive`: `true` redacts on wrist-down / Always-On display

## watchOS constraints to keep in mind

- **Refresh budget**: watchOS throttles timeline reloads (roughly dozens per day). Prefer multiple pre-computed `entries` and `date` (`style: "timer"`) over short `reloadAfter` intervals.
- **Network reachability**: widgets refresh on their own schedule. Expose your self-host server over HTTPS (Cloudflare Tunnel or Tailscale Funnel) if you want refreshes away from home Wi-Fi.
- **Offline cache**: `WatchBrowserWidgets` caches the last valid render and images on disk and falls back to them automatically when offline.
- **Deep links**: set `deepLink` (e.g. `watchbrowser://open?app=bus&route=TXG4030`) so tapping the widget opens WatchBrowser directly to that view.
