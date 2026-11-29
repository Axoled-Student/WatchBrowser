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
