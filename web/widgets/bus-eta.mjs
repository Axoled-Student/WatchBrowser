const DEFAULT_STOP = {
  routeId: "TXG4030",
  pathId: "0",
  stopId: "21815",
  routeName: "綠3",
  stopName: "臺中高工(高工路)",
  directionName: "往臺中市議會"
};

export const meta = {
  id: "bus-eta",
  name: "公車到站",
  description: "顯示單一站牌即時到站倒數，支援所有錶面與智慧堆疊尺寸。",
  families: [
    "accessoryCircular",
    "accessoryCorner",
    "accessoryRectangular",
    "accessoryInline"
  ],
  configParams: [
    { key: "routeId", label: "路線 ID", default: DEFAULT_STOP.routeId },
    { key: "pathId", label: "方向 (0/1)", default: DEFAULT_STOP.pathId },
    { key: "stopId", label: "站牌 ID", default: DEFAULT_STOP.stopId },
    { key: "routeName", label: "路線名稱", default: DEFAULT_STOP.routeName },
    { key: "stopName", label: "站牌名稱", default: DEFAULT_STOP.stopName }
  ]
};

function findStopEta(realtimeData, pathId, stopId) {
  const paths = realtimeData?.paths;
  if (!Array.isArray(paths)) return null;
  const path = paths.find(p => String(p.pathid) === String(pathId));
  if (!path || !Array.isArray(path.stops)) return null;
  return path.stops.find(s => String(s.stopid) === String(stopId)) ?? null;
}

function etaAccentColor(seconds) {
  if (typeof seconds !== "number") return "secondary";
  if (seconds <= 60) return "red";
  if (seconds <= 180) return "orange";
  if (seconds <= 600) return "cyan";
  return "green";
}

function formatCompactMinutes(seconds, message) {
  if (typeof seconds !== "number") return message || "—";
  if (seconds <= 0) return "進站";
  if (seconds < 60) return "即將";
  return `${Math.ceil(seconds / 60)}分`;
}

function buildView(family, info, arrivalDate, seconds, isMock) {
  const { routeName, stopName, directionName } = info;
  const color = etaAccentColor(seconds);
  const compact = formatCompactMinutes(seconds, info.message);
  const hasTimer = typeof seconds === "number" && seconds > 0 && arrivalDate;
  const gaugeProgress = typeof seconds === "number"
    ? Math.max(0, Math.min(1, 1 - seconds / 900))
    : 0;

  switch (family) {
    case "accessoryInline":
      return {
        type: "hstack",
        spacing: 4,
        children: [
          { type: "symbol", name: "bus.fill" },
          hasTimer
            ? { type: "text", text: `${routeName} ${compact}` }
            : { type: "text", text: `${routeName} ${compact}` }
        ]
      };

    case "accessoryCircular":
      return {
        type: "gauge",
        style: "accessoryCircularCapacity",
        value: gaugeProgress,
        min: 0,
        max: 1,
        tint: color,
        label: routeName,
        currentValueLabel: compact,
        accentable: true
      };

    case "accessoryCorner":
      return {
        type: "widgetLabel",
        label: `${routeName} ${stopName.slice(0, 6)}`,
        child: {
          type: "text",
          text: compact,
          font: "title3",
          weight: "bold",
          color,
          accentable: true
        }
      };

    case "accessoryRectangular":
    default:
      return {
        type: "vstack",
        alignment: "leading",
        spacing: 2,
        children: [
          {
            type: "hstack",
            spacing: 4,
            children: [
              { type: "symbol", name: "bus.fill", font: "caption", color: "cyan", accentable: true },
              { type: "text", text: routeName, font: "headline", weight: "bold", lineLimit: 1 },
              { type: "spacer" },
              {
                type: "text",
                text: isMock ? "示範" : "即時",
                font: "caption2",
                color: isMock ? "orange" : "secondary"
              }
            ]
          },
          {
            type: "text",
            text: `${stopName}${directionName ? ` · ${directionName}` : ""}`,
            font: "caption2",
            color: "secondary",
            lineLimit: 1
          },
          {
            type: "hstack",
            spacing: 4,
            children: [
              hasTimer
                ? {
                    type: "date",
                    style: "timer",
                    date: arrivalDate.toISOString(),
                    font: "title3",
                    weight: "semibold",
                    design: "rounded",
                    monospacedDigit: true,
                    color,
                    accentable: true
                  }
                : {
                    type: "text",
                    text: compact,
                    font: "title3",
                    weight: "semibold",
                    color,
                    accentable: true
                  },
              { type: "spacer" },
              {
                type: "button",
                symbol: "arrow.clockwise",
                action: "refresh",
                color: "secondary"
              }
            ]
          }
        ]
      };
  }
}

export async function render(params = {}, family = "accessoryRectangular", ctx = {}) {
  const now = ctx.now ? new Date(ctx.now) : new Date();
  const routeId = params.routeId || DEFAULT_STOP.routeId;
  const pathId = params.pathId ?? DEFAULT_STOP.pathId;
  const stopId = params.stopId || DEFAULT_STOP.stopId;
  const routeName = params.routeName || (routeId === DEFAULT_STOP.routeId ? DEFAULT_STOP.routeName : routeId);
  const stopName = params.stopName || (stopId === DEFAULT_STOP.stopId ? DEFAULT_STOP.stopName : `站牌 ${stopId}`);
  const directionName = params.directionName || (routeId === DEFAULT_STOP.routeId ? DEFAULT_STOP.directionName : "");

  let etaSec = null;
  let message = null;
  let isMock = false;

  if (ctx.fetchRealtime) {
    const res = await ctx.fetchRealtime(routeId);
    isMock = res?.source === "mock";
    const stop = findStopEta(res?.data, pathId, stopId);
    if (stop) {
      if (typeof stop.eta === "number") etaSec = Math.max(0, Math.round(stop.eta));
      if (stop.message) message = String(stop.message);
    }
  }
  if (!ctx.fetchRealtime) {
    etaSec = 240;
    isMock = true;
  } else if (etaSec === null && !message) {
    message = "無資料";
  }

  const info = { routeId, pathId, stopId, routeName, stopName, directionName, message };
  const routeNameParam = routeName ? `&routeName=${encodeURIComponent(routeName)}` : "";
  const deepLink = `watchbrowser://open?app=bus&route=${encodeURIComponent(routeId)}&path=${encodeURIComponent(pathId)}&stop=${encodeURIComponent(stopId)}${routeNameParam}`;

  const entries = [];
  if (typeof etaSec === "number" && etaSec > 0) {
    const arrivalDate = new Date(now.getTime() + etaSec * 1000);
    // Current countdown entry
    entries.push({
      date: now.toISOString(),
      relevance: etaSec <= 300 ? 0.95 : 0.7,
      view: buildView(family, info, arrivalDate, etaSec, isMock)
    });
    // Arriving entry right at ETA
    entries.push({
      date: arrivalDate.toISOString(),
      relevance: 1.0,
      view: buildView(family, info, null, 0, isMock)
    });
    // Mark stale 60s after arrival so "進站" does not linger indefinitely
    entries.push({
      date: new Date(arrivalDate.getTime() + 60_000).toISOString(),
      relevance: 0.2,
      view: buildView(family, { ...info, message: "待更新" }, null, null, isMock)
    });
  } else {
    entries.push({
      date: now.toISOString(),
      relevance: etaSec === 0 ? 1.0 : 0.3,
      view: buildView(family, info, null, etaSec, isMock)
    });
    if (etaSec === 0) {
      entries.push({
        date: new Date(now.getTime() + 60_000).toISOString(),
        relevance: 0.2,
        view: buildView(family, { ...info, message: "待更新" }, null, null, isMock)
      });
    }
  }

  const reloadMinutes = typeof etaSec === "number" && etaSec <= 300 ? 3 : 5;
  const reloadAfter = new Date(now.getTime() + reloadMinutes * 60_000).toISOString();

  return {
    version: 1,
    widgetId: meta.id,
    family,
    reloadAfter,
    deepLink,
    entries
  };
}

export async function handleAction(action) {
  if (action === "refresh") {
    return { ok: true, reload: true, message: "已要求重新整理公車到站時間。" };
  }
  return { ok: true, reload: true };
}
