const DEFAULT_UPSTREAM_BASE = "https://bus.avianjay.sbs";
const CITIES = ["Taipei", "NewTaipei", "Taoyuan", "Taichung", "Tainan", "Kaohsiung"];
const fixtureRoutes = [
  { routeid: "DEMO307", route_name: "307", city_code: "TPE", path_name_en: "Banqiao ↔ Taipei" },
  { routeid: "DEMO260", route_name: "260", city_code: "TPE", path_name_en: "Taipei ↔ Yangmingshan" },
  { routeid: "DEMO262", route_name: "262", city_code: "TPE", path_name_en: "Taipei ↔ Zhonghe" },
  { routeid: "DEMO1815", route_name: "1815", city_code: "TPE", path_name_en: "Taipei ↔ Jinshan" }
];
const stopNames = ["Taipei Main Station", "Zhongshan Market", "MRT Shandao Temple", "Huashan Creative Park",
  "Jinan Road", "MRT Zhongxiao Xinsheng", "Zhongxiao Elementary School", "MRT Zhongxiao Fuxing",
  "Dunhua South Road", "Taipei City Hall"];
const fixtures = fixtureRoutes.map((route, offset) => ({
  ...route,
  paths: [0, 1].map(pathid => ({
    pathid,
    name: route.path_name_en.split(" ↔ ")[pathid === 0 ? 1 : 0],
    stops: (pathid === 0 ? stopNames : [...stopNames].reverse()).map((stop_name_en, i) => ({
      stopid: `${route.routeid}-${pathid}-${i}`, stop_name_en, seq: i + 1,
      lat: 25.0478 + (offset + i) * 0.001, lon: 121.517 + i * 0.0005
    }))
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
  return { id, type, path: `/api/v1/routes/${encodeURIComponent(id)}/${type}`, ttl: type === "stops" ? 120 : 10 };
}

function demo(spec) {
  if (spec.type === "routes") {
    const term = spec.term.toLowerCase();
    return fixtureRoutes.filter(row => `${row.route_name} ${row.path_name_en} ${row.routeid}`.toLowerCase().includes(term));
  }
  if (spec.type === "nearby") {
    if (spec.city !== "Taipei") return [];
    return fixtures.flatMap(route => route.paths[0].stops.map(stop => ({
      ...stop, routeid: route.routeid, route_name: route.route_name, pathid: 0, path_name: route.paths[0].name,
      distance: Math.round(111_000 * Math.hypot(stop.lat - spec.lat, 0.906 * (stop.lon - spec.lon)))
    }))).filter(stop => stop.distance <= 500).sort((a, b) => a.distance - b.distance).slice(0, 12);
  }
  const route = fixtures.find(row => row.routeid === spec.id);
  if (!route) return null;
  if (spec.type === "stops") return { routeid: route.routeid, name: route.route_name, paths: route.paths };
  return { routeid: route.routeid, paths: route.paths.map(({pathid, stops}) => ({
    pathid, stops: stops.map(({stopid}, i) => ({ stopid, eta: i === 0 ? 45 : 90 * (i + 1) }))
  })) };
}

function result(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (request.method !== "GET") return result({ error: "Use GET." }, 405);
    const spec = parse(url);
    if (!spec) return result({ error: "Unknown API request or invalid parameters." }, 400);

    // Fallback only for temporary failures, not for legitimate no-results responses.
    const forceMock = env.DATA_MODE === "mock" || url.searchParams.get("demo") === "1" || spec.id?.startsWith("DEMO");
    if (!forceMock) {
      try {
        const upstreamBase = (env.UPSTREAM_BASE?.trim() || DEFAULT_UPSTREAM_BASE).replace(/\/+$/, "");
        const response = await fetch(upstreamBase + spec.path, {
          headers: { Accept: "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(3500),
          ...(spec.ttl ? { cf: { cacheEverything: true, cacheTtlByStatus: { "200": spec.ttl, "201-599": 0 } } } : {})
        });
        if (response.ok) {
          const data = await response.json();
          if ((spec.id ? Array.isArray(data?.paths) : Array.isArray(data))) return result({ source: "live", data });
        }
        if (response.status === 404) return result({ error: "Transit item not found." }, 404);
        if (env.DATA_MODE === "live") return result({ error: "Live transit is unavailable." }, 502);
      } catch {
        if (env.DATA_MODE === "live") return result({ error: "Live transit is unavailable." }, 502);
      }
    }
    const data = demo(spec);
    return data === null ? result({ error: "Live transit is unavailable for this route." }, 502) :
      result({ source: "mock", data });
  }
};
