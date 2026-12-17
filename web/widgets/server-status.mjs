const state = {
  pings: 0,
  enabled: true
};

export const meta = {
  id: "server-status",
  name: "伺服器狀態",
  description: "示範互動按鈕、開關、進度條與即時倒數的伺服器小工具範本。",
  families: [
    "accessoryRectangular",
    "accessoryCircular",
    "accessoryCorner",
    "accessoryInline"
  ],
  configParams: [
    { key: "title", label: "標題", default: "WatchBrowser" }
  ]
};

export async function render(params = {}, family = "accessoryRectangular", ctx = {}) {
  const now = ctx.now ? new Date(ctx.now) : new Date();
  const title = params.title || "WatchBrowser";
  const nextHour = new Date(now.getTime() + 15 * 60_000);
  const progress = (state.pings % 10) / 10;

  let view;
  if (family === "accessoryInline") {
    view = {
      type: "hstack",
      spacing: 4,
      children: [
        { type: "symbol", name: state.enabled ? "bolt.fill" : "bolt.slash" },
        { type: "text", text: `${title} #${state.pings}` }
      ]
    };
  } else if (family === "accessoryCircular") {
    view = {
      type: "gauge",
      style: "accessoryCircularCapacity",
      value: progress,
      min: 0,
      max: 1,
      tint: state.enabled ? "green" : "orange",
      label: "PING",
      currentValueLabel: String(state.pings),
      accentable: true
    };
  } else if (family === "accessoryCorner") {
    view = {
      type: "widgetLabel",
      label: title,
      child: {
        type: "symbol",
        name: state.enabled ? "checkmark.circle.fill" : "pause.circle.fill",
        font: "title3",
        color: state.enabled ? "green" : "orange",
        accentable: true
      }
    };
  } else {
    view = {
      type: "vstack",
      alignment: "leading",
      spacing: 3,
      children: [
        {
          type: "hstack",
          spacing: 4,
          children: [
            { type: "symbol", name: "server.rack", font: "caption", color: "cyan", accentable: true },
            { type: "text", text: title, font: "headline", weight: "bold", lineLimit: 1 },
            { type: "spacer" },
            { type: "text", text: `#${state.pings}`, font: "caption", design: "monospaced", color: "secondary" }
          ]
        },
        {
          type: "progress",
          startDate: now.toISOString(),
          endDate: nextHour.toISOString(),
          tint: state.enabled ? "green" : "orange"
        },
        {
          type: "hstack",
          spacing: 6,
          children: [
            {
              type: "button",
              label: "Ping",
              symbol: "bolt.fill",
              action: "ping",
              color: "cyan"
            },
            {
              type: "toggle",
              label: state.enabled ? "開" : "關",
              isOn: state.enabled,
              action: "toggle"
            }
          ]
        }
      ]
    };
  }

  return {
    version: 1,
    widgetId: meta.id,
    family,
    reloadAfter: nextHour.toISOString(),
    deepLink: "watchbrowser://open?path=/",
    entries: [
      {
        date: now.toISOString(),
        relevance: 0.4,
        view
      }
    ]
  };
}

export async function handleAction(action) {
  if (action === "ping") {
    state.pings += 1;
    return { ok: true, reload: true, pings: state.pings };
  }
  if (action === "toggle") {
    state.enabled = !state.enabled;
    return { ok: true, reload: true, enabled: state.enabled };
  }
  return { ok: true, reload: true };
}
