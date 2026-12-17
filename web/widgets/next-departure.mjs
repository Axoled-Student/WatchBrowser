const DEFAULT_STOPS = [
  { routeId: "TXG4030", pathId: "0", stopId: "21815", routeName: "綠3", stopName: "臺中高工" },
  { routeId: "TXG73", pathId: "1", stopId: "21938", routeName: "73", stopName: "臺中高工" }
];

export const meta = {
  id: "next-departure",
  name: "下一班公車",
  description: "同時追蹤兩條常用路線的下一班到站倒數，適合智慧堆疊矩形卡片。",
  families: [
    "accessoryRectangular",
    "accessoryCircular",
    "accessoryCorner",
    "accessoryInline"
  ],
  configParams: [
    { key: "stops", label: "路線列表 (routeId:pathId:stopId:name,...)", default: "" }
  ]
};

function parseStops(raw) {
  if (!raw || typeof raw !== "string") return DEFAULT_STOPS;
  const parsed = raw
    .split(",")
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const [routeId, pathId = "0", stopId = "", routeName] = part.split(":");
      if (!routeId || !stopId) return null;
      return { routeId, pathId, stopId, routeName: routeName || routeId, stopName: "" };
    })
    .filter(Boolean)
    .slice(0, 3);
  return parsed.length > 0 ? parsed : DEFAULT_STOPS;
}

function findEta(realtimeData, pathId, stopId) {
  const paths = realtimeData?.paths;
  if (!Array.isArray(paths)) return null;
  const path = paths.find(p => String(p.pathid) === String(pathId));
  if (!path || !Array.isArray(path.stops)) return null;
  const stop = path.stops.find(s => String(s.stopid) === String(stopId));
  if (!stop) return null;
  return {
    eta: typeof stop.eta === "number" ? Math.max(0, Math.round(stop.eta)) : null,
    message: stop.message ? String(stop.message) : null
  };
}

function compactEta(eta, message) {
  if (typeof eta !== "number") return message || "—";
  if (eta <= 0) return "進站中";
  if (eta < 60) return "即將";
  return `${Math.ceil(eta / 60)}分`;
}

function etaColor(eta) {
  if (typeof eta !== "number") return "secondary";
  if (eta <= 60) return "red";
  if (eta <= 180) return "orange";
  return "cyan";
}

function stateAt(item, atMs) {
  if (!item.arrivalDate) return item;
  const remainingSec = Math.round((item.arrivalDate.getTime() - atMs) / 1000);
  if (remainingSec > 0) {
    return { ...item, eta: remainingSec };
  }
  const arriving = remainingSec > -60;
  return {
    ...item,
    eta: arriving ? 0 : null,
    message: arriving ? "進站中" : "待更新",
    arrivalDate: null
  };
}

function buildView(family, stops, items) {
  const soonest = [...items].sort((a, b) => (a.eta ?? Infinity) - (b.eta ?? Infinity))[0];

  if (family === "accessoryInline") {
    return {
      type: "hstack",
      spacing: 4,
      children: [
        { type: "symbol", name: "tram.fill" },
        { type: "text", text: `${soonest.routeName} ${compactEta(soonest.eta, soonest.message)}` }
      ]
    };
  }
  if (family === "accessoryCircular") {
    return {
      type: "vstack",
      alignment: "center",
      spacing: 1,
      children: [
        { type: "text", text: soonest.routeName, font: "caption2", weight: "bold", color: "cyan", accentable: true },
        { type: "text", text: compactEta(soonest.eta, soonest.message), font: "headline", weight: "bold", color: etaColor(soonest.eta) }
      ]
    };
  }
  if (family === "accessoryCorner") {
    return {
      type: "widgetLabel",
      label: `${soonest.routeName} 下一班`,
      child: {
        type: "text",
        text: compactEta(soonest.eta, soonest.message),
        font: "title3",
        weight: "bold",
        color: etaColor(soonest.eta),
        accentable: true
      }
    };
  }
  return {
    type: "vstack",
    alignment: "leading",
    spacing: 3,
    children: [
      {
        type: "hstack",
        spacing: 4,
        children: [
          { type: "symbol", name: "clock.arrow.circlepath", font: "caption2", color: "cyan", accentable: true },
          { type: "text", text: "下一班公車", font: "caption", weight: "semibold", color: "secondary" },
          { type: "spacer" },
          { type: "text", text: stops[0]?.stopName || "", font: "caption2", color: "secondary", lineLimit: 1 }
        ]
      },
      ...items.slice(0, 2).map(item => ({
        type: "hstack",
        spacing: 6,
        children: [
          {
            type: "text",
            text: item.routeName,
            font: "headline",
            weight: "bold",
            color: "white",
            lineLimit: 1
          },
          { type: "spacer" },
          item.arrivalDate
            ? {
                type: "date",
                style: "timer",
                date: item.arrivalDate.toISOString(),
                font: "headline",
                weight: "semibold",
                design: "rounded",
                monospacedDigit: true,
                color: etaColor(item.eta),
                accentable: true
              }
            : {
                type: "text",
                text: compactEta(item.eta, item.message),
                font: "headline",
                weight: "semibold",
                color: etaColor(item.eta)
              }
        ]
      }))
    ]
  };
}

export async function render(params = {}, family = "accessoryRectangular", ctx = {}) {
  const now = ctx.now ? new Date(ctx.now) : new Date();
  const stops = parseStops(params.stops);

  const resolved = await Promise.all(
    stops.map(async (stop, idx) => {
      if (!ctx.fetchRealtime) {
        const eta = 180 + idx * 180;
        return { ...stop, eta, message: null, arrivalDate: new Date(now.getTime() + eta * 1000) };
      }
      const res = await ctx.fetchRealtime(stop.routeId);
      const result = findEta(res?.data, stop.pathId, stop.stopId);
      const eta = typeof result?.eta === "number" ? result.eta : null;
      const message = result?.message ?? (eta === null ? "無資料" : null);
      const arrivalDate = typeof eta === "number" && eta >= 0
        ? new Date(now.getTime() + eta * 1000)
        : null;
      return { ...stop, eta, message, arrivalDate };
    })
  );

  const timestamps = new Set([now.getTime()]);
  for (const item of resolved.slice(0, 2)) {
    if (item.arrivalDate) {
      const arrivalMs = item.arrivalDate.getTime();
      if (arrivalMs > now.getTime()) {
        timestamps.add(arrivalMs);
      }
      timestamps.add(arrivalMs + 60_000);
    }
  }
  const sortedTimes = [...timestamps].sort((a, b) => a - b);
  const entries = sortedTimes.map(atMs => {
    const itemsAt = resolved.map(item => stateAt(item, atMs));
    const soonest = [...itemsAt].sort((a, b) => (a.eta ?? Infinity) - (b.eta ?? Infinity))[0];
    return {
      date: new Date(atMs).toISOString(),
      relevance: typeof soonest.eta === "number" && soonest.eta <= 300 ? 0.9 : 0.6,
      view: buildView(family, stops, itemsAt)
    };
  });

  const reloadAfter = new Date(now.getTime() + 5 * 60_000).toISOString();
  return {
    version: 1,
    widgetId: meta.id,
    family,
    reloadAfter,
    deepLink: "watchbrowser://open?app=bus",
    entries
  };
}
