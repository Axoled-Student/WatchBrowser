import assert from "node:assert/strict";
import { mock, test } from "node:test";
import worker from "./worker.mjs";
import { createNodeServer } from "./server.mjs";
import { WIDGET_FAMILIES, validateRenderResponse } from "./widgets/registry.mjs";
import { pollETAs } from "./public/apps/eta-poll.js";
import { etaTier, findStopETA, formatETA, importYABusFavorites, readFavorites, routeBadgeLines, saveFavorites } from "./public/apps/favorites.js";

const get = (path, env = {}) => worker.fetch(new Request(`https://watch.test${path}`), env);

test("static requests are delegated to the assets binding", async () => {
  const response = await get("/", { ASSETS: { fetch: request => new Response(new URL(request.url).pathname) } });
  assert.equal(await response.text(), "/");
});

test("mock route search, directions, and ETA use matching path and stop IDs", async () => {
  const response = await get("/api/routes?query=307&demo=1");
  const routes = await response.json();
  assert.equal(routes.source, "mock");
  const [route] = routes.data;
  assert.equal(route.route_name, "307");
  assert.equal(route.path_name, "板橋 ↔ 臺北");
  const stops = (await (await get(`/api/routes/${route.routeid}/stops`)).json()).data;
  const eta = (await (await get(`/api/routes/${route.routeid}/realtime`)).json()).data;
  assert.equal(stops.paths.length, 2);
  assert.deepEqual(stops.paths[1].stops.map(x => x.stopid), eta.paths[1].stops.map(x => x.stopid));
  assert.equal(eta.paths[0].stops[0].eta, 45);
});

test("nearby validates coordinates and returns non-cacheable, distance-sorted results", async () => {
  assert.equal((await get("/api/nearby?lon=0&demo=1")).status, 400);
  assert.equal((await get("/api/nearby?lat=91&lon=121&demo=1")).status, 400);
  const response = await get("/api/nearby?lat=25.0478&lon=121.517&demo=1");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { source, data } = await response.json();
  assert.equal(source, "mock");
  assert.equal(data[0].stop_name_en, "Taipei Main Station");
  assert.equal(data[0].stop_name, "臺北車站");
  assert.equal(data[0].distance, 0);
  assert.ok(data.every((row, i) => !i || row.distance >= data[i - 1].distance));
});

test("proxy preserves successful empty results and falls back on unavailable upstream", async () => {
  const upstream = mock.method(globalThis, "fetch", async url => {
    assert.match(url, /^https:\/\/bus\.avianjay\.sbs\/api\/v1\/routes\?query=307&limit=12$/);
    return Response.json([]);
  });
  try {
    assert.deepEqual(await (await get("/api/routes?query=307")).json(), { source: "live", data: [] });
    upstream.mock.mockImplementation(async () => new Response(null, { status: 502 }));
    assert.equal((await (await get("/api/routes?query=307")).json()).source, "mock");
    assert.equal((await get("/api/routes?query=307", { DATA_MODE: "live" })).status, 502);
  } finally { upstream.mock.restore(); }
});

test("proxy preserves the real API's Chinese labels and matches stops and realtime IDs", async () => {
  const routes = [{ routeid: "TPE157463", route_name: "307莒光往撫遠街", pathid: 0, path_name: "撫遠街", city_code: "TPE" }];
  const topology = { routeid: "TPE157463", paths: [{ pathid: 0, name: "撫遠街", stops: [{ stopid: "15199", name: "萬華車站" }] }] };
  const realtime = { routeid: "TPE157463", paths: [{ pathid: 0, stops: [{ stopid: "15199", eta: 34 }] }] };
  const nearby = [{ ...routes[0], stopid: "15199", stop_name: "萬華車站", distance: 80.13 }];
  const paths = [
    ["/api/routes?query=307", "/api/v1/routes?query=307&limit=12", routes],
    ["/api/routes/TPE157463/stops", "/api/v1/routes/TPE157463/stops", topology],
    ["/api/routes/TPE157463/realtime", "/api/v1/routes/TPE157463/realtime", realtime],
    ["/api/nearby?lat=25.0478&lon=121.517", "/api/v1/cities/Taipei/stops/nearby?lat=25.04780&lon=121.51700&radius=500&limit=12", nearby]
  ];
  const upstream = mock.method(globalThis, "fetch", async url => Response.json(paths.find(([, path]) => url.endsWith(path))?.[2]));
  try {
    for (const [index, [request, endpoint, data]] of paths.entries()) {
      assert.deepEqual(await (await get(request)).json(), { source: "live", data });
      const [url, options] = upstream.mock.calls[index].arguments;
      assert.equal(url, `https://bus.avianjay.sbs${endpoint}`);
      assert.equal(options.redirect, "manual");
      if (request.endsWith("/realtime")) assert.equal(options.cf.cacheTtlByStatus["200"], 5);
    }
  } finally { upstream.mock.restore(); }
});

test("auto uses the configured upstream and serves demo routes on HTTP 530", async () => {
  const upstream = mock.method(globalThis, "fetch", async () => new Response(null, { status: 530 }));
  try {
    const response = await get("/api/routes?query=307", {
      DATA_MODE: "auto",
      UPSTREAM_BASE: "https://transit.example.org/backend/"
    });
    assert.equal(upstream.mock.calls[0].arguments[0],
      "https://transit.example.org/backend/api/v1/routes?query=307&limit=12");
    assert.equal(response.status, 200);
    const { source, data } = await response.json();
    assert.equal(source, "mock");
    assert.equal(data[0].route_name, "307");
  } finally { upstream.mock.restore(); }
});

test("map endpoints use YABus geometry, direction buses and a local subset of the city snapshot", async () => {
  const geometry = { polyline: "_p~iF~ps|U_ulLnnqC" };
  const bus = { direction: 1, lat: 24.114, lon: 120.662, id: "BUS1" };
  const requests = new Map([
    ["/api/v1/routes/TXG73/paths/1/points", geometry],
    ["/api/v1/routes/TXG73/realtime/buses", { buses: [bus] }],
    ["/api/v1/cities/Taichung/buses", { stale: true, buses: [bus, { lat: 25, lon: 120 }] }]
  ]);
  const upstream = mock.method(globalThis, "fetch", url => Response.json(requests.get(new URL(url).pathname)));
  try {
    for (const [path, data] of [
      ["/api/routes/TXG73/paths/1/points", geometry],
      ["/api/routes/TXG73/realtime/buses", [bus]],
      ["/api/cities/Taichung/buses?lat=24.113&lon=120.662", { stale: true, buses: [bus] }]
    ]) {
      assert.deepEqual(await (await get(path)).json(), { source: "live", data });
    }
    assert.equal((await get("/api/cities/Taichung/buses?lat=24.113")).status, 400);
    assert.equal((await get("/api/routes/TXG73/paths/abc/points")).status, 400);
    assert.equal(upstream.mock.callCount(), 3);
  } finally { upstream.mock.restore(); }
});

test("the Taichung favorites seed once and match arrival times by direction and stop", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  saveFavorites(storage, [{ key: "route:TPE1", route: { routeid: "TPE1" } }]);
  const initial = readFavorites(storage);
  const [green, seventyThree, existing] = initial;
  assert.equal(green.key, "stop:TXG4030:0:21815");
  assert.equal(seventyThree.key, "stop:TXG73:1:21938");
  assert.equal(existing.key, "route:TPE1");
  const realtime = { paths: [
    { pathid: 0, stops: [{ stopid: "21938", eta: 3 }] },
    { pathid: 1, stops: [{ stopid: 21938, eta: 1222 }] }
  ] };
  assert.equal(formatETA(findStopETA(realtime, seventyThree.stop)), "21分");
  saveFavorites(storage, []);
  assert.deepEqual(readFavorites(storage), []);
});

test("ETA cards show compact minutes and keep arrival statuses readable", () => {
  assert.equal(formatETA({ eta: 480 }), "8分");
  assert.equal(formatETA({ eta: 0 }), "進站中");
  assert.equal(formatETA({ eta: 59 }), "即將進站");
  assert.equal(formatETA({ eta: null, message: "尚未發車" }), "尚未發車");
  assert.equal(formatETA({ eta: null, message: "19:00" }), "19:00");
  assert.equal(formatETA(undefined), "—");
  assert.equal(etaTier({ eta: 0 }), "arriving");
  assert.equal(etaTier({ eta: 45 }), "soon");
  assert.equal(etaTier({ eta: 120 }), "urgent");
  assert.equal(etaTier({ eta: 480 }), "normal");
  assert.equal(etaTier({ eta: null, message: "19:00" }), "scheduled");
  assert.equal(etaTier({ eta: null, message: "尚未發車" }), "muted");
  assert.equal(etaTier(undefined), "empty");
  assert.equal(etaTier({ eta: 60 }, "mock"), "demo");
  assert.deepEqual(routeBadgeLines("綠3"), ["綠3"]);
  assert.deepEqual(routeBadgeLines("152區2"), ["152", "區2"]);
  assert.deepEqual(routeBadgeLines("市民小巴4延"), ["市民小巴", "4延"]);
});

test("ETAs poll immediately and every five seconds without overlap, pausing when hidden or exited", async () => {
  const visibility = new EventTarget();
  visibility.hidden = false;
  let tick, complete;
  const clock = {
    setInterval(callback, delay) {
      assert.equal(delay, 5_000);
      tick = callback;
      return 1;
    },
    clearInterval() { tick = undefined; }
  };
  const requests = [];
  const poll = pollETAs(signal => new Promise(resolve => {
    requests.push(signal);
    complete = resolve;
  }), visibility, clock);
  assert.equal(requests.length, 1);
  await tick();
  assert.equal(requests.length, 1);
  complete();
  await Promise.resolve();
  const next = tick();
  assert.equal(requests.length, 2);
  visibility.hidden = true;
  visibility.dispatchEvent(new Event("visibilitychange"));
  assert.equal(tick, undefined);
  assert.equal(requests[1].aborted, true);
  await poll.refresh();
  assert.equal(requests.length, 2);
  complete();
  await next;
  visibility.hidden = false;
  visibility.dispatchEvent(new Event("visibilitychange"));
  assert.equal(requests.length, 3);
  poll.stop();
  assert.equal(tick, undefined);
  assert.equal(requests[2].aborted, true);
  complete();
  await Promise.resolve();
  visibility.dispatchEvent(new Event("visibilitychange"));
  await poll.refresh();
  assert.equal(requests.length, 3);
});

test("imports YABus v2 groups locally without duplicating route and boarding favorites", () => {
  const boarding = { type: "boarding", provider: "txg", routeId: "TXG4030", routeKey: 4030,
    routeName: "綠3", pathId: 0, stopId: 21815, rawStopId: "21815", stopName: "臺中高工(高工路)" };
  const route = { type: "route", provider: "txg", routeId: "TXG73", routeKey: 73, routeName: "73" };
  const items = importYABusFavorites({ has_data: true, schema_version: 2, revision: 3,
    payload: { groups: { 通勤: [boarding, route], 常用: [boarding, { type: "station", stationId: "1" }] } } });
  assert.deepEqual(items.map(item => item.key), ["stop:TXG4030:0:21815", "route:TXG73"]);
  assert.throws(() => importYABusFavorites({ schema_version: 1, payload: { groups: {} } }));
});

test("standalone Node server serves static assets, blocks traversal, and proxies API routes", async () => {
  const server = createNodeServer({ dataMode: "mock" });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get("content-type"), /text\/html/);
    assert.equal(htmlRes.headers.get("x-content-type-options"), "nosniff");
    assert.match(htmlRes.headers.get("content-security-policy"), /style-src 'self' 'sha256-XZ0DtAHhFGw96dU8rOuBITRR39XPw7lD9ijGTNn4xTw='/);
    const html = await htmlRes.text();
    assert.match(html, /maximum-scale=1,user-scalable=no/);
    assert.match(html, /meta name="color-scheme" content="dark"/);
    assert.match(html, /html,body\{background:#000/);

    const apiRes = await fetch(`${base}/api/routes?query=307&demo=1`);
    assert.equal(apiRes.status, 200);
    const apiJson = await apiRes.json();
    assert.equal(apiJson.source, "mock");
    assert.equal(apiJson.data[0].route_name, "307");

    const catalogRes = await fetch(`${base}/api/widgets/v1/catalog`);
    assert.equal(catalogRes.status, 200);
    const catalog = await catalogRes.json();
    assert.equal(catalog.version, 1);
    assert.ok(catalog.widgets.some(w => w.id === "bus-eta"));

    const actionRes = await fetch(`${base}/api/widgets/v1/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgetId: "server-status", action: "ping" })
    });
    assert.equal(actionRes.status, 200);
    const actionJson = await actionRes.json();
    assert.equal(actionJson.ok, true);
    assert.equal(actionJson.reload, true);

    assert.equal((await fetch(`${base}/_headers`)).status, 404);
    assert.equal((await fetch(`${base}/..%2Fworker.mjs`)).status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("widgets v1 catalog, render across all 4 watchOS families, schema validation, and actions", async () => {
  const catalogRes = await get("/api/widgets/v1/catalog");
  assert.equal(catalogRes.status, 200);
  const catalog = await catalogRes.json();
  assert.equal(catalog.version, 1);
  assert.ok(catalog.widgets.length >= 3);

  for (const widget of catalog.widgets) {
    for (const family of WIDGET_FAMILIES) {
      const res = await get(`/api/widgets/v1/render?id=${widget.id}&family=${family}&demo=1`, { DATA_MODE: "mock" });
      assert.equal(res.status, 200, `${widget.id} (${family}) failed`);
      assert.equal(res.headers.get("cache-control"), "no-store");
      const payload = await res.json();
      const check = validateRenderResponse(payload);
      assert.equal(check.valid, true, `${widget.id} (${family}) invalid: ${check.errors.join(", ")}`);
      assert.equal(payload.version, 1);
      assert.equal(payload.family, family);
      assert.ok(payload.entries.length >= 1);
      if (widget.id === "bus-eta") {
        assert.match(payload.deepLink, /[?&]routeName=/);
        assert.equal(new URL(payload.deepLink).searchParams.get("routeName"), "綠3");
      }
    }
  }

  assert.equal((await get("/api/widgets/v1/render")).status, 400);
  assert.equal((await get("/api/widgets/v1/render?id=does-not-exist")).status, 404);
  assert.equal((await get("/api/widgets/v1/render?id=bus-eta&family=invalidFamily&demo=1")).status, 400);
  assert.equal((await get("/api/widgets/v1/action")).status, 405);

  const invalid = validateRenderResponse({ version: 2, entries: [] });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length >= 2);

  const postAction = await worker.fetch(new Request("https://watch.test/api/widgets/v1/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ widgetId: "bus-eta", action: "refresh" })
  }), { DATA_MODE: "mock" });
  assert.equal(postAction.status, 200);
  const postJson = await postAction.json();
  assert.equal(postJson.ok, true);
  assert.equal(postJson.reload, true);
});

test("next-departure marks arriving buses stale 60s after arrival so compact layouts advance", async () => {
  const { render } = await import("./widgets/next-departure.mjs");
  const now = "2026-12-10T10:00:00.000Z";
  const payload = await render(
    { stops: "R1:0:S1:綠3,R2:1:S2:73" },
    "accessoryInline",
    {
      now,
      fetchRealtime: async routeId => ({
        data: {
          paths: [
            {
              pathid: routeId === "R1" ? "0" : "1",
              stops: [{ stopid: routeId === "R1" ? "S1" : "S2", eta: routeId === "R1" ? 60 : 300 }]
            }
          ]
        }
      })
    }
  );
  const texts = payload.entries.map(e => ({ date: e.date, text: e.view.children[1].text }));
  assert.equal(texts[0].text, "綠3 1分");
  assert.equal(texts[1].date, "2026-12-10T10:01:00.000Z");
  assert.equal(texts[1].text, "綠3 進站中");
  assert.equal(texts[2].date, "2026-12-10T10:02:00.000Z");
  assert.equal(texts[2].text, "73 3分");
});
