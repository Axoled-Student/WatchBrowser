import assert from "node:assert/strict";
import { mock, test } from "node:test";
import worker from "./worker.mjs";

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
