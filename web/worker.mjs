import { handleWidgetAction, listWidgets, renderWidget } from "./widgets/registry.mjs";

const DEFAULT_UPSTREAM_BASE = "https://bus.avianjay.sbs";
const CITIES = ["Taipei", "NewTaipei", "Taoyuan", "Taichung", "Tainan", "Kaohsiung"];
const fixtureRoutes = [
  { routeid: "DEMO307", route_name: "307", city_code: "TPE", path_name: "板橋 ↔ 臺北", path_name_en: "Banqiao ↔ Taipei" },
  { routeid: "DEMO260", route_name: "260", city_code: "TPE", path_name: "臺北 ↔ 陽明山", path_name_en: "Taipei ↔ Yangmingshan" },
  { routeid: "DEMO262", route_name: "262", city_code: "TPE", path_name: "臺北 ↔ 中和", path_name_en: "Taipei ↔ Zhonghe" },
  { routeid: "DEMO1815", route_name: "1815", city_code: "TPE", path_name: "臺北 ↔ 金山", path_name_en: "Taipei ↔ Jinshan" }
];
const stopNames = ["Taipei Main Station", "Zhongshan Market", "MRT Shandao Temple", "Huashan Creative Park",
  "Jinan Road", "MRT Zhongxiao Xinsheng", "Zhongxiao Elementary School", "MRT Zhongxiao Fuxing",
  "Dunhua South Road", "Taipei City Hall"];
const stopNamesZh = ["臺北車站", "中山市場", "捷運善導寺站", "華山文創園區", "濟南路", "捷運忠孝新生站",
  "忠孝國小", "捷運忠孝復興站", "敦化南路", "臺北市政府"];
const fixtures = fixtureRoutes.map((route, offset) => ({
  ...route,
  paths: [0, 1].map(pathid => ({
    pathid,
    name: route.path_name.split(" ↔ ")[pathid === 0 ? 1 : 0],
    name_en: route.path_name_en.split(" ↔ ")[pathid === 0 ? 1 : 0],
    stops: stopNames.map((_, i) => {
      const nameIndex = pathid === 0 ? i : stopNames.length - 1 - i;
      return {
        stopid: `${route.routeid}-${pathid}-${i}`,
        stop_name: stopNamesZh[nameIndex], stop_name_en: stopNames[nameIndex], seq: i + 1,
        lat: 25.0478 + (offset + i) * 0.001, lon: 121.517 + i * 0.0005
      };
    })
  }))
}));

function parse(url) {
  const query = url.searchParams;
  if (url.pathname === "/api/routes") {
    const term = (query.get("query") ?? "").trim();
    if (term.length > 40) return;
    return { type: "routes", term,
      path: `/api/v1/routes?${new URLSearchParams({ query: term, limit: "12" })}`, ttl: 120 };
  }
  const cityBuses = url.pathname.match(/^\/api\/cities\/([A-Za-z]+)\/buses$/);
  if (cityBuses && CITIES.includes(cityBuses[1])) {
    const coords = ["lat", "lon"].map(key => query.get(key)?.trim());
    const [lat, lon] = coords.map(Number);
    if (!coords.every(Boolean) || !Number.isFinite(lat) || !Number.isFinite(lon) ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    return { type: "cityBuses", lat, lon, path: `/api/v1/cities/${cityBuses[1]}/buses`, ttl: 10 };
  }
  const geometry = url.pathname.match(/^\/api\/routes\/([A-Za-z0-9_.-]{1,64})\/paths\/(\d{1,6})\/points$/);
  if (geometry) {
    const [, id, pathid] = geometry;
    return { type: "geometry", id, pathid, path: `/api/v1/routes/${id}/paths/${pathid}/points`, ttl: 3600 };
  }
  const routeBuses = url.pathname.match(/^\/api\/routes\/([A-Za-z0-9_.-]{1,64})\/realtime\/buses$/);
  if (routeBuses) return { type: "routeBuses", id: routeBuses[1], path: `/api/v1/routes/${routeBuses[1]}/realtime/buses`, ttl: 10 };
  if (url.pathname === "/api/nearby") {
    const city = query.get("city") ?? "Taipei";
    const rawLat = query.get("lat");
    const rawLon = query.get("lon");
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (!CITIES.includes(city) || !rawLat?.trim() || !rawLon?.trim() ||
        !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    const params = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), radius: "500", limit: "12" });
    return { type: "nearby", city, lat, lon, path: `/api/v1/cities/${city}/stops/nearby?${params}`, ttl: 0 };
  }
  const match = url.pathname.match(/^\/api\/routes\/([A-Za-z0-9_.-]{1,64})\/(stops|realtime)$/);
  if (!match) return;
  const [, id, type] = match;
  return { id, type, path: `/api/v1/routes/${encodeURIComponent(id)}/${type}`, ttl: type === "stops" ? 120 : 5 };
}

function liveData(spec, data) {
  switch (spec.type) {
    case "geometry": return typeof data?.polyline === "string" || Array.isArray(data?.points) ? data : null;
    case "routeBuses": return Array.isArray(data) ? data : Array.isArray(data?.buses) ? data.buses : null;
    case "cityBuses": return Array.isArray(data?.buses) ? {
      stale: data.stale === true,
      buses: data.buses.filter(bus => {
        const lat = bus?.lat ?? bus?.latitude;
        const lon = bus?.lon ?? bus?.lng ?? bus?.longitude;
        return lat != null && lon != null && Math.hypot(lat - spec.lat,
          (lon - spec.lon) * Math.cos(spec.lat * Math.PI / 180)) <= 0.009;
      })
    } : null;
    default: return (spec.id ? Array.isArray(data?.paths) : Array.isArray(data)) ? data : null;
  }
}

function demo(spec) {
  if (spec.type === "routes") {
    const term = spec.term.toLowerCase();
    return fixtureRoutes.filter(row =>
      `${row.route_name} ${row.path_name} ${row.path_name_en} ${row.routeid}`.toLowerCase().includes(term));
  }
  if (spec.type === "nearby") {
    if (spec.city !== "Taipei") return [];
    return fixtures.flatMap(route => route.paths[0].stops.map(stop => ({
      ...stop, routeid: route.routeid, route_name: route.route_name, pathid: 0, path_name: route.paths[0].name,
      distance: Math.round(111_000 * Math.hypot(stop.lat - spec.lat, 0.906 * (stop.lon - spec.lon)))
    }))).filter(stop => stop.distance <= 500).sort((a, b) => a.distance - b.distance).slice(0, 12);
  }
  if (spec.type === "cityBuses") return { stale: false, buses: [] };
  const route = fixtures.find(row => row.routeid === spec.id);
  if (!route) return null;
  if (spec.type === "stops") return { routeid: route.routeid, name: route.route_name, paths: route.paths };
  if (spec.type === "geometry") {
    const path = route.paths.find(item => String(item.pathid) === spec.pathid);
    return path ? { points: path.stops } : null;
  }
  if (spec.type === "routeBuses") return [];
  return { routeid: route.routeid, paths: route.paths.map(({pathid, stops}) => ({
    pathid, stops: stops.map(({stopid}, i) => ({ stopid, eta: i === 0 ? 45 : 90 * (i + 1) }))
  })) };
}

function result(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function resolveTransit(spec, env, forceMock) {
  if (!forceMock) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const upstreamBase = (env.UPSTREAM_BASE?.trim() || DEFAULT_UPSTREAM_BASE).replace(/\/+$/, "");
      const response = await fetch(upstreamBase + spec.path, {
        headers: { Accept: "application/json" },
        redirect: "manual",
        signal: controller.signal,
        ...(spec.ttl ? { cf: { cacheEverything: true, cacheTtlByStatus: { "200": spec.ttl, "201-599": 0 } } } : {})
      });
      if (response.ok) {
        const data = liveData(spec, await response.json());
        if (data !== null) return { status: 200, body: { source: "live", data } };
      }
      if (response.status === 404) return { status: 404, body: { error: "找不到公車資料。" } };
      console.warn("Transit upstream response unavailable", { endpoint: spec.type, status: response.status });
    } catch (error) {
      console.warn("Transit upstream request failed", { endpoint: spec.type, error: error.name });
    } finally {
      clearTimeout(timeout);
    }
    if (env.DATA_MODE === "live") return { status: 502, body: { error: "暫時無法取得即時公車資料。" } };
  }
  const data = demo(spec);
  return data === null
    ? { status: 502, body: { error: "暫時無法取得這條路線的即時資料。" } }
    : { status: 200, body: { source: "mock", data } };
}

async function handleWidgets(request, url, env) {
  if (url.pathname === "/api/widgets/v1/catalog") {
    if (request.method !== "GET") return result({ error: "請使用 GET 方法。" }, 405);
    return result({ version: 1, widgets: listWidgets() });
  }
  if (url.pathname === "/api/widgets/v1/render") {
    if (request.method !== "GET") return result({ error: "請使用 GET 方法。" }, 405);
    const id = url.searchParams.get("id")?.trim();
    if (!id) return result({ error: "Missing required query parameter: id" }, 400);
    const family = url.searchParams.get("family")?.trim() || undefined;
    const params = {};
    for (const [key, value] of url.searchParams.entries()) {
      if (key !== "id" && key !== "family" && key !== "demo") params[key] = value;
    }
    const forceDemo = env.DATA_MODE === "mock" || url.searchParams.get("demo") === "1";
    const ctx = {
      env,
      fetchRealtime: async routeId => {
        if (!/^[A-Za-z0-9_.-]{1,64}$/.test(routeId)) return null;
        const spec = { id: routeId, type: "realtime", path: `/api/v1/routes/${encodeURIComponent(routeId)}/realtime`, ttl: 5 };
        const resolved = await resolveTransit(spec, env, forceDemo || routeId.startsWith("DEMO"));
        return resolved.status === 200 ? resolved.body : null;
      }
    };
    const rendered = await renderWidget(id, family, params, ctx);
    if (rendered.error) return result({ error: rendered.error }, rendered.status);
    return result(rendered.payload, rendered.status);
  }
  if (url.pathname === "/api/widgets/v1/action") {
    if (request.method !== "POST") return result({ error: "請使用 POST 方法。" }, 405);
    let body;
    try {
      body = await request.json();
    } catch {
      return result({ error: "Invalid JSON body." }, 400);
    }
    const actionResult = await handleWidgetAction(body, { env });
    if (actionResult.error) return result({ error: actionResult.error }, actionResult.status);
    return result(actionResult.payload, actionResult.status);
  }
  return result({ error: "找不到小工具 API 路徑。" }, 404);
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (url.pathname.startsWith("/api/widgets/")) {
      return handleWidgets(request, url, env);
    }
    if (request.method !== "GET") return result({ error: "請使用 GET 方法。" }, 405);
    const spec = parse(url);
    if (!spec) return result({ error: "查詢項目或參數不正確。" }, 400);

    // Fallback only for temporary failures, not for legitimate no-results responses.
    const forceMock = env.DATA_MODE === "mock" || url.searchParams.get("demo") === "1" || spec.id?.startsWith("DEMO");
    const resolved = await resolveTransit(spec, env, forceMock);
    return result(resolved.body, resolved.status);
  }
};
